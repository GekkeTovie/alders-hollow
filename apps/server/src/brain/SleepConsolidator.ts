import {
  allActionDefs,
  type ActionLogRecord,
  type ArtifactRecord,
  type DaytimeSleepConsolidation,
  type MemoryPartition,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { llmFallbackTiers, type AppConfig } from "../config";
import type { LlmClientPort, LlmTier, V21Store, WorldStore, ZoneUnlockRecord } from "../contracts";
import type { CharacterSheetManager } from "./CharacterSheetManager";
import { LearningBrowserEngine, loadLearningBrowserConfig, type LearningNote } from "./LearningBrowserEngine";
import { HobbySkillManager } from "./HobbySkillManager";
import type { InterestManager } from "./InterestManager";
import { LEGACY_KIND_BY_PARTITION, type MemoryManager } from "./MemoryManager";
import { PromptBuilder, type SleepPromptInput, type SleepPromptPattern } from "./PromptBuilder";
import { callStructured, EnglishSleepConsolidationSchema, StructuredCallError, type LlmAttempt } from "./validation";
import { ZoneUnlockManager } from "./ZoneUnlockManager";

export type ConsolidationSource = "big_model" | "fallback";

export interface ConsolidationResult {
  day: number;
  source: ConsolidationSource;
  diary: string;
  /** Deterministic dream line written into the diary at rest. */
  dream: string;
  compass: string;
  diaryArtifactId: number;
  compassArtifactId: number;
  memoriesAdded: number;
  beliefsUpdated: number;
  causalUpdated: number;
  interestsUpdated: number;
  sheetOutcome: string;
  pruned: number;
  attempts: LlmAttempt[];
  crossPollination?: string | null;
  zonesUnlocked?: ZoneUnlockRecord[];
}

export interface SleepConsolidatorDeps {
  config: AppConfig;
  store: WorldStore;
  llm: LlmClientPort;
  promptBuilder: PromptBuilder;
  memoryManager: MemoryManager;
  sheetManager: CharacterSheetManager;
  interestManager: InterestManager;
  nowMs?: () => number;
  onEvent?: (event: RealtimeEvent) => void;
}

interface Outcome {
  moodBefore?: number;
  moodAfter?: number;
  energyBefore?: number;
  energyAfter?: number;
  moodDelta?: number;
  energyDelta?: number;
  valid: boolean;
}

interface CausalStat {
  action_type: string;
  location_id: string;
  samples: number;
  avgMood: number;
  avgEnergy: number;
  moodConsistency: number;
  energyConsistency: number;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function formatClock(minute: number): string {
  const total = Math.max(0, Math.floor(minute)) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function safeJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function numberOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Reads both payload.outcome.{mood_before,mood_after} and direct delta fields. */
export function parseOutcome(payloadJson: string | null): Outcome {
  const payload = safeJson(payloadJson);
  if (!payload) return { valid: false };
  const nested = payload.outcome && typeof payload.outcome === "object" ? (payload.outcome as Record<string, unknown>) : payload;
  const moodBefore = numberOf(nested.mood_before ?? nested.moodBefore);
  const moodAfter = numberOf(nested.mood_after ?? nested.moodAfter);
  const energyBefore = numberOf(nested.energy_before ?? nested.energyBefore);
  const energyAfter = numberOf(nested.energy_after ?? nested.energyAfter);
  let moodDelta = numberOf(nested.mood_delta ?? nested.moodDelta);
  let energyDelta = numberOf(nested.energy_delta ?? nested.energyDelta);
  if (moodDelta === undefined && moodBefore !== undefined && moodAfter !== undefined) moodDelta = moodAfter - moodBefore;
  if (energyDelta === undefined && energyBefore !== undefined && energyAfter !== undefined) energyDelta = energyAfter - energyBefore;
  const valid = moodDelta !== undefined && energyDelta !== undefined;
  return { moodBefore, moodAfter, energyBefore, energyAfter, moodDelta, energyDelta, valid };
}

function positiveSign(value: number): number {
  if (value > 0.0001) return 1;
  if (value < -0.0001) return -1;
  return 0;
}

function signConsistency(values: number[], avg: number): number {
  const target = Math.sign(avg);
  if (target === 0 || values.length === 0) return 0;
  const matching = values.filter((v) => Math.sign(v) === target).length;
  return matching / values.length;
}

const CREATION_ACTIONS = new Set([
  "draw_in_atelier",
  "draw_small_sketch",
  "ink_sketch",
  "mix_pigment",
  "study_small_detail",
  "sign_drawing",
  "play_kalimba",
  "play_glockenspiel",
  "play_handpan",
  "play_ocarina",
  "play_frame_drum",
  "compose_small_song",
  "record_melody",
  "tune_instrument",
  "write_mini_code",
  "patch_synth",
  "sketch_atelier",
  "code_terminal",
  "livecode_strudel",
  "paint_wall_glyph",
  "brew_potion",
  "craft_at_station",
]);
const SOCIAL_ACTIONS = new Set([
  "reply_to_offering",
  "inspect_shrine",
  "inspect_altar",
  "reply_offering",
  "use_payphone",
  "use_phone_booth",
  "help_tik",
  "interact_tik",
  "reply_spark",
  "visit_wish_npc",
]);
const DISCOVERY_ACTIONS = new Set([
  "observe_edge",
  "explore_edge",
  "stare_at_pond",
  "run_floppy",
  "read_compass",
  "research_web",
  "read_newsstand",
  "visit_museum",
  "watch_pendulum",
  "scavenge_yard",
  "inspect_inventory",
]);

function partitionForAction(actionType: string): MemoryPartition {
  if (CREATION_ACTIONS.has(actionType)) return "creation";
  if (SOCIAL_ACTIONS.has(actionType)) return "social";
  if (actionType === "submit_maker_request" || actionType.startsWith("maker_")) return "maker_interaction";
  if (DISCOVERY_ACTIONS.has(actionType)) return "discovery";
  return "episodic";
}

export function topicForAction(actionType: string): string {
  const map: Record<string, string> = {
    draw_in_atelier: "drawing",
    draw_small_sketch: "drawing",
    ink_sketch: "drawing",
    mix_pigment: "drawing",
    study_small_detail: "drawing",
    sign_drawing: "drawing",
    play_kalimba: "sound experiments",
    play_glockenspiel: "sound experiments",
    play_handpan: "sound experiments",
    play_ocarina: "sound experiments",
    play_frame_drum: "sound experiments",
    compose_small_song: "sound experiments",
    record_melody: "sound experiments",
    tune_instrument: "sound experiments",
    sketch_atelier: "drawing",
    write_mini_code: "code alchemy",
    code_terminal: "code alchemy",
    patch_synth: "sound experiments",
    livecode_strudel: "sound experiments",
    brew_potion: "alchemy",
    craft_at_station: "crafting",
    research_web: "research",
    read_newsstand: "news and zines",
    visit_museum: "micro-history",
    watch_pendulum: "quiet observation",
    paint_wall_glyph: "glyphs and signs",
    reply_offering: "visitor notes",
    reply_to_offering: "visitor notes",
    inspect_altar: "visitor notes",
    inspect_shrine: "visitor notes",
    interact_tik: "tik",
    reply_spark: "spark",
    scavenge_yard: "scavenging",
    explore_edge: "boundaries",
    observe_edge: "boundaries",
    visit_wish_npc: "wishes",
    post_bounty: "bounties",
    stare_at_pond: "pond",
    run_floppy: "code alchemy",
    play_piano: "sound experiments",
    use_payphone: "phone calls",
    mix_ink: "drawing",
    tend_garden: "garden",
    browse_stall: "market",
    read_archive: "reading",
    listen_owls: "quiet observation",
    observe_sky: "astronomy",
    rest_at_roost: "rest",
  };
  return map[actionType] ?? actionType.replace(/_/g, " ");
}

function safeStrength(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0.3, Math.min(0.95, round3(value)));
}

export class SleepConsolidator {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly llm: LlmClientPort;
  private readonly promptBuilder: PromptBuilder;
  private readonly memoryManager: MemoryManager;
  private readonly sheetManager: CharacterSheetManager;
  private readonly interestManager: InterestManager;
  private readonly hobby: HobbySkillManager;
  private readonly zoneUnlocks: ZoneUnlockManager;
  private readonly learning: LearningBrowserEngine;
  private readonly nowMs: () => number;
  private readonly onEvent?: (event: RealtimeEvent) => void;

  constructor(deps: SleepConsolidatorDeps) {
    this.config = deps.config;
    this.store = deps.store;
    this.llm = deps.llm;
    this.promptBuilder = deps.promptBuilder;
    this.memoryManager = deps.memoryManager;
    this.sheetManager = deps.sheetManager;
    this.interestManager = deps.interestManager;
    this.hobby = new HobbySkillManager(deps.store, { nowMs: deps.nowMs });
    this.zoneUnlocks = new ZoneUnlockManager(deps.config, deps.store, { nowMs: deps.nowMs });
    this.learning = new LearningBrowserEngine(deps.store, loadLearningBrowserConfig(deps.config.rootDir), deps.nowMs);
    this.nowMs = deps.nowMs ?? (() => Date.now());
    this.onEvent = deps.onEvent;
  }

  private nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }

  actionLabel(actionType: string): string {
    const helpAction = Object.values(this.config.help.actions).find((action) => action.action_id === actionType);
    if (helpAction) return helpAction.label_nl;
    return allActionDefs(this.config.town).find((a) => a.id === actionType)?.label ?? actionType.replace(/_/g, " ");
  }

  locationName(locationId: string): string {
    if (!locationId || locationId === "unknown") return "somewhere in the Hollow";
    return this.config.town.locations.find((l) => l.id === locationId)?.name_nl ?? locationId.replace(/_/g, " ");
  }

  /** Learning notes not yet folded into Alder's memories, diary and beliefs. */
  private pendingLearningNotes(limit = 3): LearningNote[] {
    const raw = this.store.getKv("learning_notes_consolidated_through");
    const through = Math.max(0, Math.floor(Number(raw ?? 0) || 0));
    return this.learning
      .listNotes(30)
      .filter((note) => note.id > through)
      .sort((a, b) => a.id - b.id)
      .slice(0, Math.max(1, limit));
  }

  private learningLine(note: LearningNote): string {
    const fact = (note.facts[0] ?? note.summary ?? note.topic).replace(/\s+/g, " ").trim();
    return `From "${note.title}" (${note.domain}): ${fact}`.slice(0, 220);
  }

  /** One short, neutral dream sentence built only from the day's real logs and fresh reading notes. */
  buildDream(day: number, dayLogs: ActionLogRecord[], learningNotes: LearningNote[]): string {
    const lastNote = learningNotes[learningNotes.length - 1];
    const lastLog = dayLogs[dayLogs.length - 1];
    const pick = Math.abs(Math.trunc(day));
    if (lastLog) {
      const where = this.locationName(lastLog.target_location ?? "roost");
      const what = this.actionLabel(lastLog.action_type).toLowerCase();
      const options = [
        `I dreamed I was back at ${where}, and ${what} kept going long after the day had ended.`,
        `I dreamed the paths around ${where} folded like paper while ${what} waited at the end.`,
        lastNote
          ? `I dreamed I was reading "${lastNote.title}" at ${where}, and the words moved like moths.`
          : `I dreamed of ${where} in the rain, and ${what} turned into a slow, steady rhythm.`,
      ];
      return options[pick % options.length]!.slice(0, 240);
    }
    if (lastNote) return `I dreamed I was reading "${lastNote.title}", and the words moved like moths.`.slice(0, 240);
    return "I dreamed of the dark between the stars over the Hollow and heard nothing but quiet.".slice(0, 240);
  }

  private buildPromptInput(day: number, logs: ActionLogRecord[]): SleepPromptInput {
    const dayLogs = logs
      .filter((l) => l.world_day === day)
      .sort((a, b) => a.world_minute - b.world_minute || a.id - b.id);
    const recentLogs = logs.filter((l) => l.world_day <= day && l.world_day >= day - 6);

    const countByAction = new Map<string, { count: number; days: Set<number> }>();
    for (const log of recentLogs) {
      const entry = countByAction.get(log.action_type) ?? { count: 0, days: new Set<number>() };
      entry.count += 1;
      entry.days.add(log.world_day);
      countByAction.set(log.action_type, entry);
    }
    const patterns: SleepPromptPattern[] = [...countByAction.entries()]
      .map(([action_type, v]) => ({ action_type, count: v.count, days: v.days.size }))
      .sort((a, b) => b.count - a.count || a.action_type.localeCompare(b.action_type));

    const daybook = dayLogs.slice(-60).map((log) => {
      const outcome = parseOutcome(log.payload_json);
      const outcomeText =
        outcome.valid && outcome.moodDelta !== undefined && outcome.energyDelta !== undefined
          ? ` (mood ${outcome.moodDelta >= 0 ? "+" : ""}${outcome.moodDelta.toFixed(2)}, energy ${outcome.energyDelta >= 0 ? "+" : ""}${outcome.energyDelta.toFixed(2)})`
          : "";
      const why = log.reason_why ? ` — ${log.reason_why}` : "";
      const speech = log.speech ? ` — said: "${log.speech}"` : "";
      return `${formatClock(log.world_minute)} ${log.action_type} @ ${log.target_location ?? "?"}${why}${speech}${outcomeText}`;
    });

    const candidateMemories: string[] = [];
    const artifactsToday = this.store.listArtifacts({ limit: 30 }).filter((a) => a.world_day === day);
    for (const artifact of artifactsToday) {
      if (artifact.kind === "diary" || artifact.kind === "compass") continue;
      candidateMemories.push(`I made "${artifact.title}".`);
    }
    const rankedLogs = [...dayLogs].sort((a, b) => {
      const oa = parseOutcome(a.payload_json);
      const ob = parseOutcome(b.payload_json);
      return (
        Math.abs(ob.moodDelta ?? 0) +
        Math.abs(ob.energyDelta ?? 0) -
        (Math.abs(oa.moodDelta ?? 0) + Math.abs(oa.energyDelta ?? 0))
      );
    });
    for (const log of rankedLogs) {
      if (candidateMemories.length >= 8) break;
      if (log.speech) candidateMemories.push(`I said: "${log.speech.slice(0, 180)}".`);
      else if (log.reason_why) candidateMemories.push(`I chose ${this.actionLabel(log.action_type)}: ${log.reason_why.slice(0, 180)}.`);
    }

    const compassArtifact = this.store.getLatestArtifact("compass");
    const interests = this.store
      .getInterests()
      .filter((interest) => interest.stage !== "faded")
      .slice(0, 6)
      .map((interest) => `${interest.topic} (${interest.stage}, momentum ${round3(interest.momentum)})`);
    const hobbyCritiques = this.hobby
      .list()
      .filter((skill) => Boolean(skill.last_self_critique?.trim()))
      .slice(0, 4)
      .map((skill) => `${skill.topic}: ${skill.last_self_critique}`);
    const recentCreations = artifactsToday
      .filter((artifact) => artifact.kind !== "diary" && artifact.kind !== "compass")
      .slice(-4)
      .map((artifact) => `${artifact.kind}: ${artifact.title}`);
    let interestSparks: { id: string; topic: string; spark: string }[] = [];
    try {
      const seenSparks = new Set<string>();
      for (const line of interests) {
        const topic = line.replace(/\s*\(.*$/, "").trim();
        const entry = this.interestManager.libraryEntry(topic);
        if (!entry || !entry.spark || seenSparks.has(entry.id)) continue;
        seenSparks.add(entry.id);
        interestSparks.push({ id: entry.id, topic: entry.topic, spark: entry.spark });
        if (interestSparks.length >= 2) break;
      }
      if (interestSparks.length < 2) {
        const activeTopics = this.store
          .getInterests()
          .filter((interest) => interest.stage !== "faded")
          .map((interest) => interest.topic);
        for (const candidate of this.interestManager.suggest(2, day, activeTopics)) {
          if (interestSparks.length >= 2) break;
          if (seenSparks.has(candidate.id)) continue;
          const entry = this.interestManager.libraryEntry(candidate.id);
          if (!entry?.spark) continue;
          seenSparks.add(entry.id);
          interestSparks.push({ id: entry.id, topic: entry.topic, spark: entry.spark });
        }
      }
    } catch {
      interestSparks = [];
    }
    return {
      day,
      daybook,
      patterns,
      beliefs: this.store.getBeliefs().map((b) => ({ text: b.text, confidence: b.confidence, evidence: b.evidence })),
      compass: compassArtifact?.content ?? null,
      candidate_memories: candidateMemories,
      active_interests: interests,
      interest_sparks: interestSparks,
      hobby_critiques: hobbyCritiques,
      recent_creations: recentCreations,
      learning_notes: this.pendingLearningNotes(3).map((note) => this.learningLine(note)),
    };
  }

  private aggregateCausal(logs: ActionLogRecord[]): CausalStat[] {
    const groups = new Map<string, { action_type: string; location_id: string; moods: number[]; energies: number[] }>();
    for (const log of logs) {
      const outcome = parseOutcome(log.payload_json);
      if (!outcome.valid || outcome.moodDelta === undefined || outcome.energyDelta === undefined) continue;
      const location = log.target_location ?? "unknown";
      const key = `${log.action_type}|${location}`;
      const group = groups.get(key) ?? { action_type: log.action_type, location_id: location, moods: [], energies: [] };
      group.moods.push(outcome.moodDelta);
      group.energies.push(outcome.energyDelta);
      groups.set(key, group);
    }
    const stats: CausalStat[] = [];
    for (const group of groups.values()) {
      if (group.moods.length < 2) continue;
      const avgMood = group.moods.reduce((a, b) => a + b, 0) / group.moods.length;
      const avgEnergy = group.energies.reduce((a, b) => a + b, 0) / group.energies.length;
      const moodConsistency = signConsistency(group.moods, avgMood);
      const energyConsistency = signConsistency(group.energies, avgEnergy);
      const moodBears = Math.abs(avgMood) >= 0.005 && moodConsistency >= 0.65;
      const energyBears = Math.abs(avgEnergy) >= 0.005 && energyConsistency >= 0.65;
      if (!moodBears && !energyBears) continue;
      stats.push({
        action_type: group.action_type,
        location_id: group.location_id,
        samples: group.moods.length,
        avgMood,
        avgEnergy,
        moodConsistency,
        energyConsistency,
      });
    }
    return stats;
  }

  private updateCausalLearnings(dayLogs: ActionLogRecord[], logs7d: ActionLogRecord[], nowIso: string): number {
    const stats = this.aggregateCausal(logs7d);
    let updated = 0;
    const existing = this.store.getCausalLearnings();
    for (const stat of stats) {
      if (!dayLogs.some((l) => l.action_type === stat.action_type)) continue;
      const prev = existing.find((e) => e.action_type === stat.action_type && e.location_id === stat.location_id);
      const prevDirection = prev ? `${positiveSign(prev.avg_mood_delta)}:${positiveSign(prev.avg_energy_delta)}` : null;
      const direction = `${positiveSign(stat.avgMood)}:${positiveSign(stat.avgEnergy)}`;
      const moodWord =
        stat.avgMood > 0.005
          ? "lifts Alder's mood"
          : stat.avgMood < -0.005
            ? "weighs on Alder's mood"
            : "leaves Alder's mood flat";
      const energyWord =
        stat.avgEnergy > 0.005
          ? "adds energy"
          : stat.avgEnergy < -0.005
            ? "costs energy"
            : "barely changes Alder's energy";
      const effectSummary = `${this.actionLabel(stat.action_type)} at ${this.locationName(stat.location_id)}: ${moodWord} (${stat.avgMood >= 0 ? "+" : ""}${round3(stat.avgMood)}), ${energyWord} (${stat.avgEnergy >= 0 ? "+" : ""}${round3(stat.avgEnergy)}).`;
      this.store.upsertCausalLearning({
        action_type: stat.action_type,
        location_id: stat.location_id,
        effect_summary: effectSummary,
        avg_mood_delta: round3(stat.avgMood),
        avg_energy_delta: round3(stat.avgEnergy),
        borne_out_count: prev && prevDirection === direction ? prev.borne_out_count + 1 : 1,
        updated_at: nowIso,
      });
      updated += 1;
    }
    return updated;
  }

  private fallbackOutput(
    day: number,
    dayLogs: ActionLogRecord[],
    input: SleepPromptInput,
    causalStats: CausalStat[],
  ): DaytimeSleepConsolidation {
    const topPattern = input.patterns[0];
    const topLabel = topPattern ? this.actionLabel(topPattern.action_type).toLowerCase() : "nothing in particular";
    const moods = dayLogs
      .map((l) => parseOutcome(l.payload_json))
      .filter((o) => o.valid && o.moodDelta !== undefined)
      .map((o) => o.moodDelta as number);
    const energies = dayLogs
      .map((l) => parseOutcome(l.payload_json))
      .filter((o) => o.valid && o.energyDelta !== undefined)
      .map((o) => o.energyDelta as number);
    const avgMood = moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : 0;
    const avgEnergy = energies.length ? energies.reduce((a, b) => a + b, 0) / energies.length : 0;
    const moodTone = avgMood > 0.01 ? "It lifted my mood a little." : avgMood < -0.01 ? "My mood stayed somewhat heavy." : "My mood stayed level.";
    const energyTone = avgEnergy > 0.01 ? "I kept some energy in reserve." : avgEnergy < -0.01 ? "It cost me energy." : "My energy barely changed.";
    const diary =
      dayLogs.length === 0
        ? `Day ${day}. I slept through most of it and noticed little of the world. I will look around quietly again and note what actually happens.`
        : `Day ${day}. I completed ${dayLogs.length} actions and kept returning to ${topLabel} (${topPattern?.count ?? 0} times across seven days). ${moodTone} ${energyTone} I write it down briefly and let the rest rest until the next night.`;

    const newMemories: DaytimeSleepConsolidation["new_memories"] = [];
    if (dayLogs.length === 0) {
      newMemories.push({
        partition: "episodic",
        text: "I slept through this cycle and noticed little of the world.",
        strength: 0.3,
      });
    } else {
      const top = [...dayLogs].sort((a, b) => {
        const oa = parseOutcome(a.payload_json);
        const ob = parseOutcome(b.payload_json);
        return (
          Math.abs(ob.moodDelta ?? 0) +
          Math.abs(ob.energyDelta ?? 0) -
          (Math.abs(oa.moodDelta ?? 0) + Math.abs(oa.energyDelta ?? 0))
        );
      })[0];
      if (top) {
        const outcome = parseOutcome(top.payload_json);
        const delta = outcome.moodDelta ?? 0;
        const partition = partitionForAction(top.action_type);
        newMemories.push({
          partition,
          text: `${this.actionLabel(top.action_type)} at ${this.locationName(top.target_location ?? "roost")} ${
            delta > 0.005 ? "did me good" : delta < -0.005 ? "weighed on me" : "stayed with me"
          }.`.slice(0, 240),
          strength: safeStrength(0.5 + Math.abs(delta)),
        });
      }
      if (topLabel && topPattern && topPattern.count >= 3 && newMemories.length < 2) {
        newMemories.push({
          partition: "discovery",
          text: `I kept returning to ${topLabel} this week.`.slice(0, 240),
          strength: 0.5,
        });
      }
    }
    if (newMemories.length === 0) {
      newMemories.push({ partition: "episodic", text: `Day ${day} passed quietly in the Hollow.`, strength: 0.4 });
    }

    const beliefUpdates: DaytimeSleepConsolidation["belief_updates"] = [];
    const hasOffering = dayLogs.some((l) => ["reply_to_offering", "inspect_shrine", "inspect_altar", "reply_offering"].includes(l.action_type));
    if (hasOffering) {
      beliefUpdates.push({ text: "Visitor notes change what I do in a day.", confidence: 0.55, evidence_delta: 1 });
    } else if (topPattern && causalStats.length > 0) {
      const stat = causalStats[0];
      beliefUpdates.push({
        text: `${this.actionLabel(stat.action_type)} at ${this.locationName(stat.location_id)} predictably shifts my mood.`,
        confidence: 0.5,
        evidence_delta: 1,
      });
    }
    const madeSomething = dayLogs.some((l) => CREATION_ACTIONS.has(l.action_type));
    if (madeSomething && beliefUpdates.length < 4) {
      beliefUpdates.push({ text: "When I make something, my head grows quieter.", confidence: 0.5, evidence_delta: 1 });
    }
    if (avgEnergy < -0.01 && beliefUpdates.length < 4) {
      beliefUpdates.push({ text: "Too much roaming drains me; rest belongs to the work.", confidence: 0.45, evidence_delta: 1 });
    }
    if (beliefUpdates.length < 2) {
      beliefUpdates.push({ text: "The Hollow teaches me something new every night.", confidence: 0.45, evidence_delta: 1 });
    }

    const questions = [
      `Why do I keep returning to ${topLabel}? What would happen if I chose something else for one night?`,
      "What do I notice at the edge that I still cannot name?",
      "Which small habit truly helps me, and which do I keep only because it feels familiar?",
      "How does my world change when no visitor leaves anything for a day?",
    ];
    const compass = questions[Math.abs(day) % questions.length] ?? questions[0]!;

    let sheetProposal: DaytimeSleepConsolidation["sheet_proposal"] = null;
    const minCycles = this.config.character.evolution_rules.min_evidence_cycles_to_add_trait;
    if (topPattern && (topPattern.days ?? 0) >= minCycles && topPattern.count >= minCycles) {
      sheetProposal = {
        text: `I notice I increasingly choose ${topLabel}; it has become a habit.`,
        evidence_cycles: Math.min(60, Math.max(minCycles, topPattern.days ?? topPattern.count)),
      };
    }

    let crossPollination: DaytimeSleepConsolidation["cross_pollination"] = null;
    const interests = (input.active_interests ?? []).map((line) => line.replace(/\s*\(.*$/, "").trim()).filter(Boolean);
    if (interests.length >= 2 && day % 2 === 0) {
      const [a, b] = interests;
      crossPollination = {
        title: `${a} x ${b}`,
        hypothesis: `Combining ${a} with ${b} might reveal a small pattern neither shows alone.`,
        first_experiment: `Spend one short session testing one concrete crossover between ${a} and ${b}.`,
        source_interests: [a.slice(0, 80), b.slice(0, 80)],
      };
    }

    return {
      diary_entry: diary.slice(0, 2500),
      new_memories: newMemories.slice(0, 3),
      belief_updates: beliefUpdates.slice(0, 4),
      sheet_proposal: sheetProposal,
      cross_pollination: crossPollination,
      compass_update: compass.slice(0, 400),
    };
  }

  private logAttempts(day: number, attempts: LlmAttempt[], nowIso: string, success: boolean): void {
    attempts.forEach((attempt, index) => {
      if (!attempt.attempted) return;
      const isLast = index === attempts.length - 1;
      this.store.insertLlmCall({
        world_day: day,
        tier: "big",
        model_name: attempt.model_name,
        prompt_tokens: attempt.prompt_tokens,
        completion_tokens: attempt.completion_tokens,
        latency_ms: attempt.latency_ms,
        ok: isLast ? success : attempt.ok,
        outcome: isLast && success ? "consolidated" : attempt.outcome,
        created_at: nowIso,
      });
    });
  }

  private emitArtifact(artifact: ArtifactRecord, nowIso: string): void {
    try {
      this.onEvent?.({ type: "artifact", at: nowIso, data: artifact });
    } catch {
      // a failing event listener must not break consolidation
    }
  }

  /**
   * Runs daytime sleep consolidation for a world day. Idempotent per sleep cycle:
   * a second call for the same day returns the existing diary result without
   * calling the LLM, adding memories, or touching sheet/beliefs.
   */
  async consolidate(day: number): Promise<ConsolidationResult> {
    const nowIso = this.nowIso();
    const existingDiary = this.store
      .listArtifacts({ kind: "diary", limit: 120 })
      .find((artifact) => artifact.world_day === day);
    if (existingDiary) {
      const existingCompass = this.store
        .listArtifacts({ kind: "compass", limit: 120 })
        .find((artifact) => artifact.world_day === day);
      return {
        day,
        source: "fallback",
        diary: existingDiary.content,
        dream: "",
        compass: existingCompass?.content ?? "",
        diaryArtifactId: existingDiary.id,
        compassArtifactId: existingCompass?.id ?? 0,
        memoriesAdded: 0,
        beliefsUpdated: 0,
        causalUpdated: 0,
        interestsUpdated: 0,
        sheetOutcome: "already_consolidated",
        pruned: 0,
        attempts: [],
        crossPollination: null,
        zonesUnlocked: [],
      };
    }

    const logs7d = this.store.listActionLogs({ sinceDay: Math.max(1, day - 6) });
    const dayLogs = logs7d
      .filter((l) => l.world_day === day)
      .sort((a, b) => a.world_minute - b.world_minute || a.id - b.id);
    const input = this.buildPromptInput(day, logs7d);
    const causalStats = this.aggregateCausal(logs7d);

    let output: DaytimeSleepConsolidation;
    let source: ConsolidationSource = "fallback";
    let attempts: LlmAttempt[] = [];

    const messages = this.promptBuilder.buildSleepMessages(input);
    const creativeConfigured = Boolean(this.config.llm.creative.configured);
    const tier: LlmTier = creativeConfigured ? "creative" : "big";
    const fallbackTiers = creativeConfigured ? llmFallbackTiers(this.config, "creative") : [];
    try {
      const structured = await callStructured(this.llm, {
        tier,
        fallbackTiers,
        messages,
        schema: EnglishSleepConsolidationSchema,
        maxTokens: 350,
        temperature: 0.65,
        label: "sleep",
      });
      output = structured.value;
      attempts = structured.attempts;
      source = "big_model";
    } catch (error) {
      if (error instanceof StructuredCallError) attempts = error.attempts;
      output = this.fallbackOutput(day, dayLogs, input, causalStats);
      source = "fallback";
    }

    const learningNotes = this.pendingLearningNotes(3);
    const learningDiaryLines: string[] = [];
    let learningMemoriesAdded = 0;
    let learningBeliefsUpdated = 0;
    for (const note of learningNotes) {
      const fact = (note.facts[0] ?? note.summary ?? note.topic).replace(/\s+/g, " ").trim();
      const line = this.learningLine(note);
      learningDiaryLines.push(line);
      const stored = this.memoryManager.add({
        text: `From "${note.title}" (${note.domain}): ${fact}`.slice(0, 240),
        kind: "discovery",
        partition: "discovery",
        strength: 0.6,
        created_day: day,
        created_at: nowIso,
        meta_json: JSON.stringify({
          source: "learning",
          note_id: note.id,
          title: note.title,
          url: note.url,
          domain: note.domain,
          fetched_at: note.fetched_at,
        }),
      });
      if (stored.id > 0) learningMemoriesAdded += 1;
      this.store.upsertBelief({
        text: `I read "${note.title}" (${note.domain}): ${fact}`.slice(0, 240),
        confidence: 0.5,
        evidenceDelta: 1,
        updated_at: nowIso,
      });
      learningBeliefsUpdated += 1;
    }
    const dream = this.buildDream(day, dayLogs, learningNotes);
    const diaryParts = [output.diary_entry];
    if (learningDiaryLines.length) diaryParts.push(`From my reading:\n${learningDiaryLines.join("\n")}`);
    diaryParts.push(`Dream:\n${dream}`);
    const diaryContent = diaryParts.join("\n\n").slice(0, 4000);
    if (learningNotes.length > 0) {
      const lastId = learningNotes[learningNotes.length - 1]!.id;
      this.store.setKv("learning_notes_consolidated_through", String(lastId));
    }
    const diaryArtifact = this.store.insertArtifact({
      kind: "diary",
      title: `Diary — Day ${day}`,
      content: diaryContent,
      world_day: day,
      created_at: nowIso,
    });
    const compassArtifact = this.store.insertArtifact({
      kind: "compass",
      title: `Compass — Day ${day}`,
      content: output.compass_update,
      world_day: day,
      created_at: nowIso,
    });
    this.emitArtifact(diaryArtifact, nowIso);
    this.emitArtifact(compassArtifact, nowIso);

    let memoriesAdded = learningMemoriesAdded;
    for (const memory of output.new_memories) {
      const stored = this.memoryManager.add({
        text: memory.text,
        kind: LEGACY_KIND_BY_PARTITION[memory.partition],
        partition: memory.partition,
        strength: safeStrength(memory.strength),
        created_day: day,
      });
      if (stored.id > 0) memoriesAdded += 1;
    }

    let beliefsUpdated = learningBeliefsUpdated;
    for (const update of output.belief_updates) {
      this.store.upsertBelief({
        text: update.text,
        confidence: update.confidence,
        evidenceDelta: update.evidence_delta ?? 1,
        updated_at: nowIso,
      });
      beliefsUpdated += 1;
    }

    const causalUpdated = this.updateCausalLearnings(dayLogs, logs7d, nowIso);

    const topicCounts: Record<string, number> = {};
    const structuralActions = new Set([
      "walk_to",
      "walk_to_room",
      "walk_to_prop",
      "enter_building",
      "exit_building",
      "sleep_roost",
      "rest_at_roost",
      "zone_unlocked",
    ]);
    for (const log of dayLogs) {
      if (structuralActions.has(log.action_type)) continue;
      let topic = topicForAction(log.action_type);
      if (log.action_type === "interact_with_prop" || log.action_type === "interact_prop") {
        topic = "interior work";
      } else if (log.action_type === "use_item") {
        try {
          const payload = JSON.parse(log.payload_json ?? "{}") as { used_item_slug?: unknown };
          if (payload.used_item_slug === "parchment_paper") topic = "glyphs and signs";
          else topic = "study";
        } catch {
          topic = "study";
        }
      }
      topicCounts[topic] = (topicCounts[topic] ?? 0) + 1;
    }
    const interestsUpdated = this.interestManager.consolidateDay(day, topicCounts).length;
    try {
      for (const [topic, count] of Object.entries(topicCounts)) {
        if (count > 0) this.hobby.addXp(topic, Math.min(10, count * 2));
      }
    } catch {
      // hobby growth is best effort
    }

    let zonesUnlocked: ZoneUnlockRecord[] = [];
    try {
      zonesUnlocked = this.zoneUnlocks.evaluate(day, nowIso);
    } catch {
      // zone unlock checks are best effort and must not lose the consolidation
    }

    let sheetOutcome = "none";
    if (output.sheet_proposal) {
      const result = this.sheetManager.applyProposal(
        output.sheet_proposal.text,
        output.sheet_proposal.evidence_cycles,
        day,
      );
      sheetOutcome = result.reason ? `${result.action}:${result.reason}` : result.action;
    }
    const pruned = this.sheetManager.pruneUnconfirmed(day).length;

    let crossPollination: string | null = null;
    if (output.cross_pollination) {
      crossPollination = output.cross_pollination.title;
      try {
        const store = this.store as Partial<V21Store>;
        store.insertBrainThread?.({
          kind: "intention",
          title: output.cross_pollination.title,
          summary: `${output.cross_pollination.hypothesis} First experiment: ${output.cross_pollination.first_experiment}`,
          status: "open",
          priority: 1,
          created_day: day,
          updated_at: nowIso,
        });
      } catch {
        // a failed thread insert must not lose the consolidation
      }
    }

    this.logAttempts(day, attempts, nowIso, source === "big_model");

    return {
      day,
      source,
      diary: diaryContent,
      dream,
      compass: output.compass_update,
      diaryArtifactId: diaryArtifact.id,
      compassArtifactId: compassArtifact.id,
      memoriesAdded,
      beliefsUpdated,
      causalUpdated,
      interestsUpdated,
      sheetOutcome,
      pruned,
      attempts,
      crossPollination,
      zonesUnlocked,
    };
  }
}
