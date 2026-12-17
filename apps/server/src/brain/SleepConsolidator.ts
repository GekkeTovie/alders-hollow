import {
  ACTION_TOPIC,
  SleepConsolidationSchema,
  allActionDefs,
  type ActionLogRecord,
  type ArtifactRecord,
  type MemoryKind,
  type RealtimeEvent,
  type SleepConsolidation,
} from "@alders-hollow/shared";
import { llmFallbackTiers, type AppConfig } from "../config";
import type { LlmClientPort, LlmTier, WorldStore } from "../contracts";
import type { CharacterSheetManager } from "./CharacterSheetManager";
import type { InterestManager } from "./InterestManager";
import type { MemoryManager } from "./MemoryManager";
import { PromptBuilder, type SleepPromptInput, type SleepPromptPattern } from "./PromptBuilder";
import { callStructured, StructuredCallError, type LlmAttempt } from "./validation";

export type ConsolidationSource = "big_model" | "fallback";

export interface ConsolidationResult {
  day: number;
  source: ConsolidationSource;
  diary: string;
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

/** Leest zowel payload.outcome.{mood_before,mood_after} als directe delta-velden. */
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

export class SleepConsolidator {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly llm: LlmClientPort;
  private readonly promptBuilder: PromptBuilder;
  private readonly memoryManager: MemoryManager;
  private readonly sheetManager: CharacterSheetManager;
  private readonly interestManager: InterestManager;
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
    return this.config.town.locations.find((l) => l.id === locationId)?.name_nl ?? locationId;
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
          ? ` (stemming ${outcome.moodDelta >= 0 ? "+" : ""}${outcome.moodDelta.toFixed(2)}, energie ${outcome.energyDelta >= 0 ? "+" : ""}${outcome.energyDelta.toFixed(2)})`
          : "";
      const why = log.reason_why ? ` — ${log.reason_why}` : "";
      const speech = log.speech ? ` — zei: "${log.speech}"` : "";
      return `${formatClock(log.world_minute)} ${log.action_type} @ ${log.target_location ?? "?"}${why}${speech}${outcomeText}`;
    });

    const candidateMemories: string[] = [];
    const artifactsToday = this.store.listArtifacts({ limit: 30 }).filter((a) => a.world_day === day);
    for (const artifact of artifactsToday) {
      if (artifact.kind === "diary" || artifact.kind === "compass") continue;
      candidateMemories.push(`Ik maakte "${artifact.title}".`);
    }
    const rankedLogs = [...dayLogs].sort((a, b) => {
      const oa = parseOutcome(a.payload_json);
      const ob = parseOutcome(b.payload_json);
      return Math.abs(ob.moodDelta ?? 0) + Math.abs(ob.energyDelta ?? 0) - (Math.abs(oa.moodDelta ?? 0) + Math.abs(oa.energyDelta ?? 0));
    });
    for (const log of rankedLogs) {
      if (candidateMemories.length >= 8) break;
      if (log.speech) candidateMemories.push(`Ik zei: "${log.speech.slice(0, 180)}".`);
      else if (log.reason_why) candidateMemories.push(`Ik koos ${this.actionLabel(log.action_type)}: ${log.reason_why.slice(0, 180)}.`);
    }

    const compassArtifact = this.store.getLatestArtifact("compass");
    return {
      day,
      daybook,
      patterns,
      beliefs: this.store.getBeliefs().map((b) => ({ text: b.text, confidence: b.confidence, evidence: b.evidence })),
      compass: compassArtifact?.content ?? null,
      candidate_memories: candidateMemories,
    };
  }

  private aggregateCausal(logs: ActionLogRecord[]): CausalStat[] {
    const groups = new Map<string, { action_type: string; location_id: string; moods: number[]; energies: number[] }>();
    for (const log of logs) {
      const outcome = parseOutcome(log.payload_json);
      if (!outcome.valid || outcome.moodDelta === undefined || outcome.energyDelta === undefined) continue;
      const location = log.target_location ?? "onbekend";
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
      // Alleen causaliteit vastleggen voor acties die vandaag ook echt voorkwamen.
      if (!dayLogs.some((l) => l.action_type === stat.action_type)) continue;
      const prev = existing.find((e) => e.action_type === stat.action_type && e.location_id === stat.location_id);
      const prevDirection = prev ? `${positiveSign(prev.avg_mood_delta)}:${positiveSign(prev.avg_energy_delta)}` : null;
      const direction = `${positiveSign(stat.avgMood)}:${positiveSign(stat.avgEnergy)}`;
      const moodWord =
        stat.avgMood > 0.005 ? "tilt mijn stemming omhoog" : stat.avgMood < -0.005 ? "drukt mijn stemming" : "laat mijn stemming vlak";
      const energyWord =
        stat.avgEnergy > 0.005 ? "geeft meer energie" : stat.avgEnergy < -0.005 ? "kost energie" : "verandert mijn energie nauwelijks";
      const effectSummary = `${this.actionLabel(stat.action_type)} bij ${this.locationName(stat.location_id)}: ${moodWord} (${stat.avgMood >= 0 ? "+" : ""}${round3(stat.avgMood)}), ${energyWord} (${stat.avgEnergy >= 0 ? "+" : ""}${round3(stat.avgEnergy)}).`;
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
  ): SleepConsolidation {
    const topPattern = input.patterns[0];
    const topLabel = topPattern ? this.actionLabel(topPattern.action_type).toLowerCase() : "niets bijzonders";
    const moods = dayLogs.map((l) => parseOutcome(l.payload_json)).filter((o) => o.valid && o.moodDelta !== undefined).map((o) => o.moodDelta as number);
    const energies = dayLogs.map((l) => parseOutcome(l.payload_json)).filter((o) => o.valid && o.energyDelta !== undefined).map((o) => o.energyDelta as number);
    const avgMood = moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : 0;
    const avgEnergy = energies.length ? energies.reduce((a, b) => a + b, 0) / energies.length : 0;
    const moodTone = avgMood > 0.01 ? "Mijn stemming werd er iets lichter van." : avgMood < -0.01 ? "Mijn stemming bleef wat zwaar." : "Mijn stemming bleef vlak.";
    const energyTone = avgEnergy > 0.01 ? "Ik hield energie over." : avgEnergy < -0.01 ? "Het kostte me energie." : "Mijn energie veranderde nauwelijks.";
    const diary =
      dayLogs.length === 0
        ? `Dag ${day}. Ik heb vooral geslapen en weinig van de wereld gemerkt. Morgen kijk ik weer rustig rond en schrijf ik op wat er echt gebeurt.`
        : `Dag ${day}. Ik rondde ${dayLogs.length} handelingen af en kwam steeds terug bij ${topLabel} (${topPattern?.count ?? 0} keer in zeven dagen). ${moodTone} ${energyTone} Ik noteer het kort en laat de rest rusten tot de volgende nacht.`;

    const newMemories: SleepConsolidation["new_memories"] = [];
    if (dayLogs.length === 0) {
      newMemories.push({ text: "Ik heb deze dag slapend doorgebracht en weinig van de wereld gemerkt.", kind: "episodic", strength: 0.25 });
    } else {
      const top = [...dayLogs].sort((a, b) => {
        const oa = parseOutcome(a.payload_json);
        const ob = parseOutcome(b.payload_json);
        return Math.abs(ob.moodDelta ?? 0) + Math.abs(ob.energyDelta ?? 0) - (Math.abs(oa.moodDelta ?? 0) + Math.abs(oa.energyDelta ?? 0));
      })[0];
      if (top) {
        const outcome = parseOutcome(top.payload_json);
        const delta = outcome.moodDelta ?? 0;
        let kind: MemoryKind = "episodic";
        if (["draw_in_atelier", "write_mini_code", "patch_synth"].includes(top.action_type)) kind = "creation";
        else if (["reply_to_offering", "inspect_shrine", "use_payphone", "help_tik"].includes(top.action_type) || top.action_type.startsWith("help_")) kind = "social";
        else if (["observe_edge", "stare_at_pond", "run_floppy", "read_compass"].includes(top.action_type)) kind = "discovery";
        newMemories.push({
          text: `${this.actionLabel(top.action_type)} bij ${this.locationName(top.target_location ?? "roost")} ${delta > 0.005 ? "deed me goed" : delta < -0.005 ? "viel me zwaar" : "bleef me bij"}.`.slice(0, 240),
          kind,
          strength: Math.min(0.85, 0.5 + Math.abs(delta)),
        });
      }
      if (topLabel && topPattern && topPattern.count >= 3 && newMemories.length < 2) {
        newMemories.push({
          text: `Ik bleef deze week vaak terugkomen bij ${topLabel}.`.slice(0, 240),
          kind: "discovery",
          strength: 0.5,
        });
      }
    }

    const beliefUpdates: { text: string; confidence: number; evidence_delta: number }[] = [];
    const hasOffering = dayLogs.some((l) => ["reply_to_offering", "inspect_shrine"].includes(l.action_type));
    if (hasOffering) {
      beliefUpdates.push({ text: "Bezoekersbriefjes veranderen wat ik op een dag doe.", confidence: 0.55, evidence_delta: 1 });
    } else if (topPattern && causalStats.length > 0) {
      const stat = causalStats[0];
      beliefUpdates.push({
        text: `${this.actionLabel(stat.action_type)} bij ${this.locationName(stat.location_id)} doet voorspelbaar iets met mijn gemoed.`,
        confidence: 0.5,
        evidence_delta: 1,
      });
    }
    const madeSomething = dayLogs.some((l) => ["draw_in_atelier", "write_mini_code", "patch_synth"].includes(l.action_type));
    if (madeSomething && beliefUpdates.length < 4) {
      beliefUpdates.push({
        text: "Als ik iets maak, wordt mijn hoofd stiller.",
        confidence: 0.5,
        evidence_delta: 1,
      });
    }
    if (avgEnergy < -0.01 && beliefUpdates.length < 4) {
      beliefUpdates.push({
        text: "Te veel rondlopen put me uit; rust hoort bij het werk.",
        confidence: 0.45,
        evidence_delta: 1,
      });
    }

    const questions = [
      `Waarom keer ik steeds terug naar ${topLabel}? Wat zou er gebeuren als ik een nacht iets anders koos?`,
      "Wat merk ik eigenlijk op aan de rand dat ik nog niet kan benoemen?",
      "Welke kleine gewoonte helpt me echt, en welke doe ik alleen omdat het vertrouwd voelt?",
      "Wat verandert er aan mijn wereld als er een dag geen bezoeker iets achterlaat?",
    ];
    const compass = questions[Math.abs(day) % questions.length] ?? questions[0]!;

    let sheetProposal: SleepConsolidation["sheet_proposal"] = null;
    const minCycles = this.config.character.evolution_rules.min_evidence_cycles_to_add_trait;
    if (topPattern && (topPattern.days ?? 0) >= minCycles && topPattern.count >= minCycles) {
      sheetProposal = {
        text: `Ik merk dat ik steeds vaker kies voor ${topLabel}; dat is een gewoonte geworden.`,
        evidence_cycles: Math.min(60, topPattern.days ?? topPattern.count),
      };
    }

    return {
      diary_entry: diary.slice(0, 2500),
      new_memories: newMemories.slice(0, 3),
      belief_updates: beliefUpdates.slice(0, 4),
      sheet_proposal: sheetProposal,
      compass_update: compass.slice(0, 400),
    };
  }

  private logAttempts(day: number, attempts: LlmAttempt[], nowIso: string, success: boolean): void {
    attempts.forEach((attempt, index) => {
      if (!attempt.attempted) return;
      const isLast = index === attempts.length - 1;
      this.store.insertLlmCall({
        world_day: day,
        // Slaapconsolidatie houdt het bestaande big-contract in llm_calls; creative gebruikt dezelfde bucket.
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
      // een kapotte event-listener mag consolidatie niet breken
    }
  }

  /** Voert de slaapconsolidatie voor een werelddag uit. Mag lang duren; blokkeert de simulatie niet. */
  async consolidate(day: number): Promise<ConsolidationResult> {
    const nowIso = this.nowIso();
    const logs7d = this.store.listActionLogs({ sinceDay: Math.max(1, day - 6) });
    const dayLogs = logs7d
      .filter((l) => l.world_day === day)
      .sort((a, b) => a.world_minute - b.world_minute || a.id - b.id);
    const input = this.buildPromptInput(day, logs7d);
    const causalStats = this.aggregateCausal(logs7d);

    let output: SleepConsolidation;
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
        schema: SleepConsolidationSchema,
        maxTokens: Math.max(600, this.config.llm.maxTokens * 2),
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

    const diaryArtifact = this.store.insertArtifact({
      kind: "diary",
      title: `Dagboek — dag ${day}`,
      content: output.diary_entry,
      world_day: day,
      created_at: nowIso,
    });
    const compassArtifact = this.store.insertArtifact({
      kind: "compass",
      title: `Kompas — dag ${day}`,
      content: output.compass_update,
      world_day: day,
      created_at: nowIso,
    });
    this.emitArtifact(diaryArtifact, nowIso);
    this.emitArtifact(compassArtifact, nowIso);

    let memoriesAdded = 0;
    for (const memory of output.new_memories) {
      this.memoryManager.add({
        text: memory.text,
        kind: memory.kind,
        strength: memory.strength,
        created_day: day,
      });
      memoriesAdded += 1;
    }

    let beliefsUpdated = 0;
    for (const update of output.belief_updates) {
      this.store.upsertBelief({
        text: update.text,
        confidence: update.confidence,
        evidenceDelta: update.evidence_delta,
        updated_at: nowIso,
      });
      beliefsUpdated += 1;
    }

    const causalUpdated = this.updateCausalLearnings(dayLogs, logs7d, nowIso);

    const topicCounts: Record<string, number> = {};
    for (const log of dayLogs) {
      if (log.action_type === "walk_to") continue;
      const topic = ACTION_TOPIC[log.action_type] ?? log.action_type.replace(/_/g, " ");
      topicCounts[topic] = (topicCounts[topic] ?? 0) + 1;
    }
    const interestsUpdated = this.interestManager.consolidateDay(day, topicCounts).length;

    let sheetOutcome = "geen_voorstel";
    if (output.sheet_proposal) {
      const result = this.sheetManager.applyProposal(output.sheet_proposal.text, output.sheet_proposal.evidence_cycles, day);
      sheetOutcome = result.reason ? `${result.action}:${result.reason}` : result.action;
    }
    const pruned = this.sheetManager.pruneUnconfirmed(day).length;

    this.logAttempts(day, attempts, nowIso, source === "big_model");

    return {
      day,
      source,
      diary: output.diary_entry,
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
    };
  }
}
