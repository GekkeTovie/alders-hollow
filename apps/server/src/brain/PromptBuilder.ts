import {
  V21_ACTION_IDS,
  V21_LLM_DISCIPLINE,
  resolveCharacterVoice,
  type CharacterCoreWithExtensions,
  type CharacterSheetLine,
  type SheetSection,
  type TownLayout,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type {
  ChatMessage,
  DecisionContext,
  HobbySkillRecord,
  MakerRequestRecordV21,
  V21Store,
  WorldStore,
} from "../contracts";
import { AlchemyEngine } from "./AlchemyEngine";
import { HobbySkillManager } from "./HobbySkillManager";
import { InterestManager } from "./InterestManager";
import { LearningPathManager, loadLearningPath } from "./LearningPathManager";
import { LearningBrowserEngine, loadLearningBrowserConfig } from "./LearningBrowserEngine";
import { MakerProtocolManager, makerToneForEscalation } from "./MakerProtocolManager";
import { cooldownCyclesForRealTime } from "../sim/TimeSystem";
import { englishFeeling, englishWeather, promptNeeds, rhythmStateForMinute, urgentMissingNeeds } from "./rhythm";

export interface SleepPromptPattern {
  action_type: string;
  count: number;
  days?: number;
}

export interface SleepPromptInput {
  day: number;
  daybook: string[];
  patterns: SleepPromptPattern[];
  beliefs: { text: string; confidence: number; evidence: number }[];
  compass: string | null;
  candidate_memories: string[];
  active_interests?: string[];
  hobby_critiques?: string[];
  recent_creations?: string[];
  /** 1-2 compact library sparks for cross-pollination (no long details in the first prompt). */
  interest_sparks?: { id: string; topic: string; spark: string }[];
  /** Fresh web learning notes with their source title, ready to be folded into the diary and beliefs. */
  learning_notes?: string[];
}

export interface PromptBuilderOptions {
  /** Legacy injection kept for backwards compatibility; v2.1 Maker state lives in SQLite. */
  makerRequests?: unknown;
  alchemyConfig?: ConstructorParameters<typeof AlchemyEngine>[0]["alchemyConfig"];
}

const SECTION_ORDER: SheetSection[] = ["core", "drives", "quirks", "fears", "self_added"];
const SECTION_LABEL: Record<SheetSection, string> = {
  core: "Core",
  drives: "Drives",
  quirks: "Quirks",
  fears: "Fears",
  self_added: "Adaptive traits",
};

const CANONICAL_LOCATIONS: { id: string; name: string; room: boolean }[] = [
  { id: "roost", name: "The Roost", room: true },
  { id: "atelier", name: "Alchemy Atelier", room: true },
  { id: "terminal_cafe", name: "The Old Terminal / Internet Cafe", room: true },
  { id: "sound_corner", name: "Sound Corner", room: true },
  { id: "pendulum_chamber", name: "The Pendulum Chamber", room: true },
  { id: "museum_newsstand", name: "Micro-Museum & Newsstand", room: true },
  { id: "ruins_archive", name: "The Ruins / Old Cellar", room: true },
  { id: "offering_altar", name: "Offering Altar", room: false },
  { id: "phone_booth", name: "Phone Booth", room: false },
  { id: "pond", name: "The Pond & Waterwheel", room: false },
  { id: "scrap_yard", name: "Scrap & Herb Yard", room: false },
  { id: "vending_contraption", name: "The Vending Contraption", room: false },
  { id: "the_edge", name: "The Edge / Lookout", room: false },
  { id: "mystery_monument", name: "The Unexplained Mystery Monument", room: false },
];

const CANONICAL_ROOMS = CANONICAL_LOCATIONS.filter((l) => l.room).map((l) => l.id);
const CANONICAL_NAMES: Record<string, string> = Object.fromEntries(CANONICAL_LOCATIONS.map((l) => [l.id, l.name]));

export const STATIC_SYSTEM_PREFIX =
  "You are Alder, a nocturnal alchemy owl in Alder's Hollow. Think, speak and write in crisp English; never Dutch or actions outside available_actions. Check your last 3 creations: never repeat a motif or medium twice in a row. Respond ONLY with valid JSON matching the schema.";

const DECISION_SCHEMA_TEXT =
  '{"feeling_words":"<=12 words","thought":"<=25 words","moves":[{"action":"id","target":"place/room/prop id|null","params":{},"why":"short","speech":"line|null"}],"lookup":["m:12"],"interest_choice":null,"maker_request":null}';

const SLEEP_SCHEMA_TEXT = `{
  "diary_entry": "English first-person reflection on the completed nocturnal cycle, 2-6 dry sentences",
  "new_memories": [
    { "partition": "episodic | social | creation | discovery | maker_interaction", "text": "short English memory", "strength": 0.3 }
  ],
  "belief_updates": [
    { "text": "English belief in Alder's own words", "confidence": 0.5, "evidence_delta": 1 }
  ],
  "sheet_proposal": null,
  "cross_pollination": {
    "title": "short English experiment title",
    "hypothesis": "what might happen when two interests meet",
    "first_experiment": "small concrete first step",
    "source_interests": ["interest one", "interest two"]
  },
  "compass_update": "1-3 open questions in English"
}`;

const ACTION_GUIDE =
  "Ids from available_actions (walk_to_room, walk_to, roam). Params: brew_potion(ingredients,station); craft_at_station(station,ingredients); smith_item(slug); craft_rune(recipe); sell_item/buy_item(slug); interact_prop(prop_id); reply_offering(id); submit_maker_request(fields); draw_* {motif,drawing_plan?}; play_*/compose_small_song {instrument,with?,bpm,mood,motif,idea}.";

/** Actions that are only listed when the engine has a valid, permitted use for them. */
const CRAFTING_TRADE_ACTION_IDS = [
  "smith_item",
  "repair_item",
  "equip_item",
  "unequip_item",
  "spar",
  "craft_rune",
  "enchant_item",
  "disenchant_item",
  "transfer_rune",
  "sell_item",
  "buy_item",
] as const;

const CRAFTING_TRADE_RULES = [
  "You may gather, brew, smith, enchant and trade. The engine decides all outcomes; you choose what to attempt and why.",
  "Prefer actions that use items you already own. Do not wait for gifts to make something new.",
  "Sell only items you made or no longer need. Keep at least one tool and one weapon if you have them.",
  "Never invent item names, effects or prices in your decision JSON. Use only the listed action IDs and slugs from available_actions.",
];

const LEGACY_LOCATION_TO_CANONICAL: Record<string, string> = {
  terminal: "terminal_cafe",
  shrine: "offering_altar",
  payphone: "phone_booth",
  lookout: "the_edge",
  night_market: "vending_contraption",
  kitchen_garden: "scrap_yard",
  archive: "ruins_archive",
  watchtower: "pendulum_chamber",
  dark_grove: "dark_grove",
};

const DUTCH_TEXT_MARKER = /\b(ik|het|een|niet|van|voor|maar|zijn|wordt|naar|ook|nog|wel|geen|mijn|jouw|denkt|voelt|zou|wil|kan|ben|bent|waren|heeft|hebben|dit|deze|die|wat|wie|hoe|waar|waarom|wanneer|weer|mij|hem|haar|ons|onze|jullie|hun|door|over|tot|kon|moet|mag|aan|uit|schets|klankpatch|dagboek|kompas|bezoeker|tekening|gedachte|herinnering|overtuiging|stilte|maan|vijver|hemel|lantaarn|briefje|altaar|toren)\b|[à-ÿ]/i;

function englishPromptValue(text: string | null | undefined, max: number, fallback: string | null = null): string | null {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  if (DUTCH_TEXT_MARKER.test(clean)) return fallback;
  return trimText(clean, max);
}

function canonicalPlace(id: string | null | undefined): string | null {
  if (!id) return null;
  const clean = id.trim().toLowerCase();
  return LEGACY_LOCATION_TO_CANONICAL[clean] ?? clean;
}

function trimText(text: string, max: number): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function round3(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 1000) / 1000;
}

function motifOfArtifact(artifact: { kind: string; title: string; content: string }): string {
  if (artifact.kind === "drawing") {
    try {
      const parsed = JSON.parse(artifact.content) as { motif?: unknown };
      if (typeof parsed.motif === "string" && parsed.motif.trim()) return parsed.motif.trim();
    } catch {
      // legacy title fallback
    }
  }
  return artifact.title.replace(/^(Sketch|Sound patch|Schets|Klankpatch):\s*/i, "").trim();
}

function v21(store: WorldStore): Partial<V21Store> {
  return store as Partial<V21Store>;
}

export class PromptBuilder {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly maker: MakerProtocolManager;
  private readonly hobby: HobbySkillManager;
  private readonly interests: InterestManager;
  private readonly learning: LearningPathManager;

  private readonly learningBrowser: LearningBrowserEngine;

  constructor(config: AppConfig, store: WorldStore, _options: PromptBuilderOptions = {}) {
    this.learningBrowser = new LearningBrowserEngine(store, loadLearningBrowserConfig(config.rootDir));
    this.config = config;
    this.store = store;
    const extended = config.character as CharacterCoreWithExtensions;
    this.maker = new MakerProtocolManager(store, {
      cooldownCycles: Math.max(0, Math.floor(extended.maker_protocol?.cooldown_cycles ?? 5)),
      maxOpenRequests: extended.maker_protocol?.max_open_requests ?? 2,
    });
    this.hobby = new HobbySkillManager(store);
    this.interests = new InterestManager(store, { library: config.interestLibrary ?? [] });
    this.learning = new LearningPathManager(store, loadLearningPath(config.rootDir));
  }

  private voice(): { mode: string; label: string; guidance: string } {
    return resolveCharacterVoice((this.config.character as CharacterCoreWithExtensions).character_voice);
  }

  private activeSheetLines(): CharacterSheetLine[] {
    let lines = this.store.getSheetLines({ activeOnly: true });
    if (lines.length === 0) {
      const now = new Date().toISOString();
      let id = 0;
      lines = [];
      for (const section of ["core", "drives", "quirks", "fears"] as const) {
        for (const text of this.config.character.character_sheet_locked[section]) {
          id += 1;
          lines.push({
            id,
            section,
            text,
            locked: 1,
            evidence_nights: 0,
            last_confirmed_day: null,
            created_at: now,
            active: 1,
          });
        }
      }
    }
    return lines;
  }

  /**
   * Render the sheet for the routine prompt. The full personality sheet lives in
   * character-core.json / SQLite (and the UI); the local prompt gets a compact
   * version of every active line so the 2200-token budget keeps room for the map.
   */
  private renderSheet(lines: CharacterSheetLine[]): string {
    const parts: string[] = [];
    for (const section of SECTION_ORDER) {
      const group = lines.filter((l) => l.section === section && l.active === 1);
      if (group.length === 0) continue;
      parts.push(`## ${SECTION_LABEL[section]}`);
      for (const line of group) parts.push(`- ${line.text}`);
    }
    return parts.join("\n");
  }

  /** Static KV-cache friendly system prefix: no timestamps, no dynamic context values. */
  decisionSystemPrompt(): string {
    const sheet = this.renderSheet(this.activeSheetLines());
    const extended = this.config.character as CharacterCoreWithExtensions;
    const makerConfig = extended.maker_protocol;
    const latentSparks = extended.curiosity_engine?.interest_evolution.latent_sparks ?? [];
    const antiRepetitionRule = extended.curiosity_engine?.anti_repetition.rule ?? "Never repeat the same motif or medium twice in a row.";
    const boredomResponse = extended.curiosity_engine?.anti_repetition.boredom_response ?? "Name boredom dryly and pivot to a new tool, place, or latent spark.";
    const voice = this.voice();
    return [
      STATIC_SYSTEM_PREFIX,
      "",
      `## Voice (${voice.label})`,
      voice.guidance,
      "Tone only; never rules, prices or stats.",
      "## CRAFTING & TRADE",
      ...CRAFTING_TRADE_RULES,
      "## Sheet",
      sheet,
      "## Rhythm & sleep",
      "Awake 16:00-09:00; sleep 09:00-16:00 in roost; near dawn return, speech=null.",
      "",
      "## Tempo",
      "Slow; pause after each; rest if rest_due; learning_path; focus {focus_minutes 10-60, focus_goal}; urgent needs interrupt.",
      "",
      "## Free roaming",
      "No fixed routine: pick place/action from map; use 1-2 props, leave.",
      "",
      "## Places",
      `${CANONICAL_LOCATIONS.map((l) => l.id).join(", ")}.`,
      "## Actions (ids in available_actions)",
      ACTION_GUIDE,
      "## Interests",
      "interest_library: choose one via interest_choice; avoid repeating a medium; lookup i:<id> for facts.",
      "hereActions: do one now (draw_* stamp/marker/stipple; play_*/compose_small_song with/bpm/motif), not walk_to/study_interest.",
      "",
      "## Craft, repetition & Maker",
      `Check recent_creations and reflectie. ${antiRepetitionRule} If saturated: ${boredomResponse}`,
      `Address ${makerConfig?.address_as ?? "the Maker"} dryly. If maker.can_submit: maker_request {request_type,title,channel bounty_board,reason_boredom,first_experiment,world_fit}; pin via post_bounty. React to maker.recent_answers.`,
      "Latent sparks: reflectie.latent_sparks.",
      "At 0 brew_left/craft_left/new_left_today: stop and say so.",
      "",
      "## Output",
      "Respond ONLY with one compact JSON object in English (never Dutch), no markdown: ",
      DECISION_SCHEMA_TEXT,
      "moves 1-3; why short; speech optional, null near sleep. lookup max 3 (m:12, i:interest_id).",
    ].join("\n");
  }

  private recentCreations(limit = 3): { kind: string; title: string }[] {
    return this.store
      .listArtifacts({ limit: 16 })
      .filter((artifact) => artifact.kind === "drawing" || artifact.kind === "code" || artifact.kind === "music_patch")
      .slice(0, limit)
      .map((artifact) => ({
        kind: artifact.kind,
        title: englishPromptValue(artifact.title, 60, "Untitled creation") ?? "Untitled creation",
      }));
  }

  private buildReflectie(): Record<string, unknown> {
    const artifacts = this.store
      .listArtifacts({ limit: 16 })
      .filter((artifact) => artifact.kind === "drawing" || artifact.kind === "code" || artifact.kind === "music_patch");
    const recent = artifacts.slice(0, 3).map((artifact) => ({
      kind: artifact.kind,
      title: trimText(artifact.title, 60),
      ...(artifact.kind === "drawing" ? { motif: trimText(motifOfArtifact(artifact), 40) } : {}),
    }));
    const threshold = (this.config.character as CharacterCoreWithExtensions).curiosity_engine?.anti_repetition.saturation_threshold ?? 3;
    let saturated = false;
    let repetition: string | null = null;
    if (recent.length >= 2) {
      const kinds = recent.map((r) => r.kind);
      if (kinds.every((k) => k === kinds[0])) {
        saturated = recent.length >= Math.min(threshold, 3);
        repetition = `same medium (${kinds[0]}) repeated`;
      }
      const motifs = recent
        .map((r) => ("motif" in r && typeof r.motif === "string" ? r.motif : ""))
        .filter(Boolean);
      if (motifs.length >= 2 && new Set(motifs).size < motifs.length) {
        saturated = true;
        repetition = `same motif (${motifs[0]}) repeated`;
      }
    }
    const sparks = ((this.config.character as CharacterCoreWithExtensions).curiosity_engine?.interest_evolution.latent_sparks ?? []).slice(0, 6);
    const guidance = saturated
      ? "Pivot to a new concept or latent spark, or submit a concrete Maker request if maker.can_submit is true."
      : "No saturation detected; follow curiosity without repeating the last medium.";
    return { last_three: recent.slice(0, 1), saturated, repetition, guidance, latent_sparks: sparks.slice(0, 2) };
  }

  /** Compact interest candidates (id + short summary only; long details need a lookup i:<id>). */
  private buildInterestLibrary(context: DecisionContext): { id: string; summary: string }[] {
    try {
      const existing = this.store
        .getInterests()
        .filter((interest) => interest.stage !== "faded")
        .map((interest) => interest.topic);
      return this.interests.suggest(4, context.world_day, existing).map((candidate) => ({
        id: candidate.id,
        summary: englishPromptValue(candidate.summary, 70, "An interest worth following.") ?? "An interest worth following.",
      }));
    } catch {
      return [];
    }
  }

  private buildMakerView(cycle: number): Record<string, unknown> {
    try {
      const status = this.maker.status(cycle);
      const pending = this.maker.pending(cycle).slice(0, status.meta.max_open_requests);
      const answers = this.maker
        .list({ limit: 12 })
        .filter((request) => request.status === "granted" || request.status === "declined")
        .slice(0, 2)
        .map((request) => ({
          id: request.id,
          title: trimText(request.title, 50),
          request_type: request.request_type,
          status: request.status,
          maker_note: trimText(request.maker_note, 140),
          first_experiment: trimText(request.first_experiment, 120),
          tone: makerToneForEscalation(request.escalation_level),
        }));
      const pendingView = pending.map((request: MakerRequestRecordV21) => ({
        id: request.id,
        title: trimText(request.title, 50),
        request_type: request.request_type,
        channel: request.channel,
        escalation_level: request.escalation_level,
        tone: makerToneForEscalation(request.escalation_level),
      }));
      return {
        can_submit: status.can_submit,
        open: status.pending_count,
        max_open: status.meta.max_open_requests,
        cooldown_remaining_cycles: status.cooldown_remaining_cycles,
        pending_requests: pendingView,
        recent_answers: answers,
      };
    } catch {
      return {
        can_submit: false,
        open: 0,
        max_open: 2,
        cooldown_remaining_cycles: 0,
        pending_requests: [],
        recent_answers: [],
      };
    }
  }

  private inventorySnapshot() {
    const store = v21(this.store);
    const inventory = store.listInventory?.() ?? [];
    const satchel = inventory.filter((item) => item.storage_slot === "satchel");
    const consumables: Record<string, number> = {};
    for (const row of satchel) {
      if (row.item.category === "ingredient") consumables[row.item_slug] = (consumables[row.item_slug] ?? 0) + row.quantity;
    }
    const summary = satchel.slice(0, 6).map((row) => `${trimText(row.item.name, 28)} x${row.quantity}`);
    const effects =
      store
        .listActiveEffects?.()
        ?.slice(0, 4)
        .map((effect) => `${trimText(effect.label, 40)} (${effect.effect_key})`) ?? [];
    const recipes = store.listAlchemyRecipes?.().length ?? 0;
    return { consumables, summary, effects, known_recipes_count: recipes };
  }

  private compactMemoryList(context: DecisionContext): unknown[] {
    const stored = this.store.getMemories({ limit: 5 }).filter((memory) => !memory.archived);
    if (Array.isArray(context.retrieved_memories) && context.retrieved_memories.length > 0) {
      return context.retrieved_memories.slice(0, 2).map((m) => ({
        ref: m.ref,
        kind: m.kind,
        text: englishPromptValue(m.summary, 110, "A remembered moment in the Hollow."),
        strength: round2(m.strength),
      }));
    }
    if (stored.length > 0) {
      return stored.map((m) => ({
        kind: m.kind,
        text: englishPromptValue(m.text, 110, "A remembered moment in the Hollow."),
        strength: round2(m.strength),
        recalled: m.recalled,
      }));
    }
    return context.top_memories.slice(0, 2).map((m) => ({
      kind: m.kind,
      text: englishPromptValue(m.text, 110, "A remembered moment in the Hollow."),
      strength: round2(m.strength),
    }));
  }

  private openThreads(limit = 4): { kind: string; title: string; summary: string }[] {
    const threads = v21(this.store).listBrainThreads?.({ status: ["open", "active"], limit }) ?? [];
    return threads.slice(0, limit).map((thread) => ({
      kind: thread.kind,
      title: englishPromptValue(thread.title, 50, "Open thread") ?? "Open thread",
      summary: englishPromptValue(thread.summary, 80, "") ?? "",
    }));
  }

  private activeObsessions(limit = 3): { topic: string; stage: string; recall_score: number }[] {
    const interests = this.store.getInterests() as Array<{
      topic: string;
      stage: string;
      momentum: number;
      recall_score?: number;
    }>;
    return interests
      .filter((interest) => interest.stage !== "faded")
      .map((interest) => ({
        topic: englishPromptValue(interest.topic, 50, "") ?? "",
        stage: interest.stage,
        recall_score: round2(interest.recall_score ?? interest.momentum),
      }))
      .filter((interest) => interest.topic.length > 0 && (interest.recall_score >= 2.5 || interest.stage === "hobby" || interest.stage === "mastery"))
      .sort((a, b) => b.recall_score - a.recall_score)
      .slice(0, limit);
  }

  private hobbyCritique(): string | null {
    const skills: HobbySkillRecord[] = this.hobby.list();
    if (!skills.some((skill) => Boolean(skill.last_self_critique?.trim()))) return null;
    const latest = this.hobby.latestCritique();
    if (!latest) return null;
    const topic = englishPromptValue(latest.topic, 40, "craft") ?? "craft";
    const critique = englishPromptValue(latest.last_self_critique, 120, "");
    return critique ? `${topic}: ${critique}` : null;
  }

  /** Compact open-world map: places, waypoints, room props and the current spot. */
  private buildMapView(context: DecisionContext): Record<string, unknown> {
    const open = context.reachable_nodes ? new Set(context.reachable_nodes) : null;
    const isOpenNode = (id: string): boolean => (open ? open.has(id) : true);
    const activeProps = context.active_requests?.length ?? 0;
    const flipped = context.companion.mode === "flipped";
    const locations = this.config.town.locations
      .filter((loc) => isOpenNode(loc.id))
      .map((loc) => {
        const ids = loc.actions
          .filter((a) => !(a.requires_pending_offering && activeProps <= 0))
          .filter((a) => !(a.requires_companion_flipped && !flipped))
          .map((a) => a.id)
          .slice(0, 1);
        return `${loc.id}:${ids.join(",")}`;
      });
    const waypoints = (this.config.town.waypoints ?? [])
      .map((wp) => wp.id)
      .filter((id) => isOpenNode(id));
    const interiors = (context.interiors ?? []).map((room) => ({
      id: room.building_id,
      props: room.props
        .flatMap((prop) => prop.interactions.map((item) => `${prop.id}:${item.action}`))
        .slice(0, 1),
    }));
    return {
      now: {
        location: canonicalPlace(context.location) ?? context.location,
        position: context.position ? [round2(context.position.x), round2(context.position.z)] : null,
        inside: context.interior?.building_id ?? null,
      },
      locations,
      waypoints,
      interiors: interiors.map((room) => `${room.id}: ${room.props.join(", ")}`),
    };
  }

  private buildPayload(context: DecisionContext): Record<string, unknown> {
    const rhythm = rhythmStateForMinute(this.config.character.rhythm, context.world_minute);
    const needs = promptNeeds(context.needs);
    const missing = urgentMissingNeeds(context.needs, this.config.needs);
    const inv = this.inventorySnapshot();
    const pendingOfferings =
      typeof this.store.countPendingOfferings === "function" ? this.store.countPendingOfferings() : context.active_requests.length;
    const propsFromInterior = context.interior
      ? (context.interiors ?? [])
          .find((room) => room.building_id === context.interior?.building_id)
          ?.props.map((prop) => prop.name_nl) ?? []
      : [];
    const map = this.buildMapView(context);
    const offered = context.available_actions ?? [];
    const craftingTradeIds = Array.from(
      new Set(
        offered
          .map((entry) => entry.action)
          .filter((id) => (CRAFTING_TRADE_ACTION_IDS as readonly string[]).includes(id)),
      ),
    );
    const craftingTradeOffers = offered
      .filter((entry) => (CRAFTING_TRADE_ACTION_IDS as readonly string[]).includes(entry.action))
      .slice(0, 12)
      .map((entry) => ({
        action: entry.action,
        ...(entry.params && Object.keys(entry.params).length > 0 ? { params: entry.params } : {}),
      }));
    const currentPlaceId = canonicalPlace(context.location) ?? "roost";
    const creativeFirst = [
      "compose_small_song",
      "record_melody",
      "draw_in_atelier",
      "draw_small_sketch",
      "ink_sketch",
      "play_piano",
      "patch_synth",
      "tune_strings",
      "hum_with_synth",
      "write_lullaby",
      "tap_rhythm",
      "play_kalimba",
      "play_glockenspiel",
      "play_handpan",
      "play_ocarina",
      "play_frame_drum",
      "tune_instrument",
    ];
    const placeActions = Array.from(
      new Set(
        offered
          .filter((entry) => entry.kind !== "global" && (entry.target ? canonicalPlace(entry.target) : null) === currentPlaceId)
          .map((entry) => entry.action),
      ),
    ).sort((a, b) => {
      const ia = creativeFirst.indexOf(a);
      const ib = creativeFirst.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });
    const hereActions = placeActions.filter((id) => creativeFirst.includes(id)).slice(0, 8);
    const creativeNudge =
      hereActions.length === 0 && Number(needs.expression ?? 0) >= 0.85
        ? "Expression is high: walk_to atelier and do draw_in_atelier (stamp/marker), or sound_corner for play_*/compose_small_song (with = second instrument)."
        : hereActions.includes("compose_small_song") || hereActions.includes("record_melody")
          ? "Duet: set with to a second instrument (piano, kalimba, handpan, ocarina, frame_drum, glockenspiel, harp) or tik so Tik follows."
          : hereActions.includes("draw_in_atelier") || hereActions.includes("draw_small_sketch")
            ? "Drawing: use tool stamp (sym moon/owl/leaf/lantern/star) or marker/stipple in params."
            : null;
    const availableActions = [
      ...new Set<string>([
        "walk_to_room",
        "walk_to",
        "roam",
        "enter_building",
        "walk_to_prop",
        "interact_prop",
        "interact_with_prop",
        "exit_building",
        "reply_offering",
        "submit_maker_request",
        "sleep_roost",
        "inspect_inventory",
        "use_item",
        "eat_drink_item",
        "brew_potion",
        "craft_at_station",
        "place_item_display",
        "give_item_tik",
        "scavenge_yard",
        "use_vending",
        "paint_wall_glyph",
        "post_bounty",
        ...craftingTradeIds,
      ]),
    ];

    const nearby = [...propsFromInterior, ...context.nearby]
      .filter(Boolean)
      .map((name) => {
        const raw = String(name);
        const loc = this.config.town.locations.find((l) => l.id === raw) ?? this.config.town.locations.find((l) => l.id === canonicalPlace(raw));
        const wp = this.config.town.waypoints.find((w) => w.id === raw);
        const label = loc?.name_nl ?? wp?.name_nl ?? canonicalPlace(raw) ?? raw;
        return englishPromptValue(label, 28, "nearby place") ?? "nearby place";
      })
      .slice(0, 5);
    const recentMoves = context.recent_moves.slice(0, 2).map((move) => ({
      action: move.action_type,
      target: canonicalPlace(move.target_location),
      why: englishPromptValue(move.why, 70, null),
    }));
    const recentEvents = (context.recent_events ?? [])
      .slice(0, 5)
      .map((event) => englishPromptValue(event.text, 100, "") ?? "")
      .filter((text) => text.length > 0);
    const recentCreations = (context.recent_creations ?? this.recentCreations(3))
      .slice(0, 1)
      .map((creation) => ({
        kind: creation.kind,
        title: englishPromptValue(creation.title, 60, "Untitled creation") ?? "Untitled creation",
      }));
    const memories = this.compactMemoryList(context);
    const causal = context.causal_hints.slice(0, 1).map((hint) => ({
      action: hint.action_type,
      location: canonicalPlace(hint.location_id),
      effect: englishPromptValue(hint.effect_summary, 90, "A quiet effect noted in earlier cycles."),
      avg_mood: round3(hint.avg_mood_delta),
      avg_energy: round3(hint.avg_energy_delta),
      confirmed: hint.borne_out_count,
    }));
    const threads = this.openThreads(1);
    const obsessions = this.activeObsessions(1);
    const interestLibrary = this.buildInterestLibrary(context);
    const webLearning = this.learningBrowser.buildPromptView();
    const critique = this.hobbyCritique();
    const sparkNudge = englishPromptValue(this.store.getKv("spark_nudge"), 140, null);
    const compass = englishPromptValue(context.current_compass, 180, null);
    const currentLocation = canonicalPlace(context.location) ?? "roost";
    const roomOrOutdoor = context.interior ? canonicalPlace(context.interior.building_id) ?? "outdoor" : "outdoor";
    const weatherCtx = context as DecisionContext & { weather_kind?: string; temperature_c?: number };
    const weatherRaw = String(weatherCtx.weather_kind ?? context.weather ?? "")
      .trim()
      .toLowerCase();
    const weatherWet = /rain|drizzle|storm|thunder/.test(weatherRaw);
    const weatherMist = /mist|fog/.test(weatherRaw);
    const weatherTemp =
      typeof weatherCtx.temperature_c === "number" && Number.isFinite(weatherCtx.temperature_c)
        ? weatherCtx.temperature_c
        : null;
    const weatherCold =
      weatherTemp !== null ? weatherTemp < 8 : /mist|fog|overcast/.test(weatherRaw) && (context.world_minute < 8 * 60 || context.world_minute >= 19 * 60);
    const weatherGuidance =
      weatherWet || weatherMist || weatherCold
        ? "Rain, mist or cold: prefer indoors or The Roost when it fits, and name the weather in your thought."
        : null;
    const topFacts = (context.retrieved_facts ?? []).slice(0, 5).map((fact) => ({
      ref: fact.ref,
      kind: fact.kind,
      summary: englishPromptValue(fact.summary, 100, "") ?? "",
    }));
    const recentThoughts = (context.recent_thoughts ?? []).slice(0, 3).map((line) => englishPromptValue(line, 120, "") ?? "").filter(Boolean);
    const recentSpeech = (context.recent_speech ?? []).slice(0, 3).map((line) => englishPromptValue(line, 120, "") ?? "").filter(Boolean);

    const payload: Record<string, unknown> = {
      world_day: context.world_day,
      world_time: `${context.clock} (${rhythm.label}; ${rhythm.minutes_until_sleep}m to sleep)`,
      weather_feel: englishWeather(weatherCtx.weather_kind ?? context.weather),
      ...(weatherGuidance ? { weather_guidance: weatherGuidance } : {}),
      ...(weatherTemp !== null ? { temperature_c: weatherTemp } : {}),
      current_location: currentLocation,
      indoor_room_or_outdoor: roomOrOutdoor,
      ...(context.interior ? { indoor_hint: "You are inside: call exit_building first, then town actions like play_*/draw_*." } : {}),
      nearby_props: nearby,
      ...(hereActions.length > 0 ? { hereActions } : {}),
      ...(creativeNudge ? { creative_nudge: creativeNudge } : {}),
      tik_status: `${context.companion.mode} at ${canonicalPlace(context.companion.location) ?? "unknown"}`,
      pending_offerings_count: pendingOfferings,
      active_requests: (context.active_requests ?? []).slice(0, 1).map((request) => ({
        offering_id: request.id,
        visitor_name: englishPromptValue(request.visitor_name, 30, "A visitor") ?? "A visitor",
        message: englishPromptValue(request.message, 120, "A visitor left a note at the altar."),
      })),
      spark_nudge: sparkNudge,
      consumables: inv.consumables,
      inventory_summary: inv.summary,
      active_effects: inv.effects,
      known_recipes_count: inv.known_recipes_count,
      ...(context.crafting_limits
        ? {
            crafting_limits: {
              brew_left: Math.max(0, context.crafting_limits.max_brewed_per_day - context.crafting_limits.brewed_today),
              craft_left: Math.max(0, context.crafting_limits.max_crafted_per_day - context.crafting_limits.crafted_today),
              new_left_today: Math.max(
                0,
                Math.min(
                  context.crafting_limits.max_new_items_per_day - context.crafting_limits.new_items_today,
                  context.crafting_limits.max_total_items - context.crafting_limits.total_items,
                ),
              ),
            },
          }
        : {}),
      needs,
      mood: round2(context.mood),
      energy: round2(context.energy),
      recent_moves: recentMoves,
      ...(recentEvents.length > 0 ? { recent_events: recentEvents } : {}),
      ...(recentThoughts.length > 0 ? { recent_thoughts: recentThoughts } : {}),
      ...(recentSpeech.length > 0 ? { recent_speech: recentSpeech } : {}),
      recent_creations: recentCreations,
      top_memories: memories,
      ...(topFacts.length > 0 ? { top_facts: topFacts } : {}),
      causal_hints: causal,
      open_threads: threads,
      active_obsessions: obsessions,
      interest_library: interestLibrary,
      ...(webLearning ? { web_learning: webLearning } : {}),
      hobby_last_critique: critique,
      ...(context.tempo
        ? {
            tempo: `${context.tempo.profile}${context.tempo.rest_due ? "; rest_due" : ""}${
              context.tempo.focus_session
                ? `; focus=${context.tempo.focus_session.domain} ${Math.ceil(context.tempo.focus_session.remaining_sec / 60)}m`
                : ""
            }`,
          }
        : {}),
      ...(context.affordances ? { affordances: context.affordances.filter((a) => a.available).slice(0, 10) } : {}),
      learning_path: this.learning.promptView(),
      available_actions: availableActions,
      ...(craftingTradeIds.length > 0 || context.crafting_trade
        ? {
            crafting_trade: {
              ...(context.crafting_trade ?? {}),
              offers: craftingTradeOffers,
            },
          }
        : {}),
      map,
      reframe: {
        feeling: englishFeeling(context.feeling_words),
        urgent_need: missing.length > 0 ? missing.slice(0, 2).map((m) => m.speech).filter(Boolean).join(" ") : null,
      },
      reflectie: this.buildReflectie(),
      maker: this.buildMakerView(context.world_day),
      compass,
    };
    if (context.looked_up_details && context.looked_up_details.length > 0) {
      payload.looked_up_details = context.looked_up_details.slice(0, 3).map((detail) => ({
        ref: detail.ref,
        kind: detail.kind,
        detail: englishPromptValue(detail.detail, detail.kind === "interest" ? 700 : 260, "No additional detail."),
      }));
    }
    return payload;
  }

  /** Trim optional arrays progressively until the routine prompt fits the 2200-token budget. */
  private fitBudget(system: string, payload: Record<string, unknown>): ChatMessage[] {
    const budget = V21_LLM_DISCIPLINE.max_routine_input_tokens - 10;
    const craftingTradeIds = (Array.isArray(payload.available_actions) ? (payload.available_actions as string[]) : []).filter(
      (id) => (CRAFTING_TRADE_ACTION_IDS as readonly string[]).includes(id),
    );
    const build = () => [
      { role: "system" as const, content: system },
      { role: "user" as const, content: JSON.stringify(payload) },
    ];
    const steps: Array<() => void> = [
      () => {
        if (payload.crafting_trade && typeof payload.crafting_trade === "object") {
          const trade = payload.crafting_trade as Record<string, unknown>;
          if (Array.isArray(trade.offers)) trade.offers = (trade.offers as unknown[]).slice(0, 4);
        }
        if (typeof payload.web_learning === "string" && payload.web_learning.length > 280) {
          payload.web_learning = `${payload.web_learning.slice(0, 279).replace(/\s+\S*$/, "")}.`;
        }
        delete payload.affordances;
        delete payload.self_efficacy;
        delete payload.learning_path;
        delete payload.tempo;
        if (Array.isArray(payload.interest_library)) {
          payload.interest_library = (payload.interest_library as unknown[]).slice(0, 2);
        }
        if (Array.isArray(payload.open_threads)) payload.open_threads = [];
        if (Array.isArray(payload.active_obsessions)) payload.active_obsessions = [];
        if (Array.isArray(payload.recent_creations)) payload.recent_creations = [];
        if (Array.isArray(payload.top_memories)) payload.top_memories = (payload.top_memories as unknown[]).slice(0, 1);
        if (Array.isArray(payload.causal_hints)) payload.causal_hints = (payload.causal_hints as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_moves)) payload.recent_moves = (payload.recent_moves as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_events)) payload.recent_events = (payload.recent_events as unknown[]).slice(0, 2);
        delete payload.spark_nudge;
        delete payload.hobby_last_critique;
        delete payload.inventory_summary;
        delete payload.active_effects;
        delete payload.nearby_props;
      },
      () => {
        if (Array.isArray(payload.recent_events)) payload.recent_events = (payload.recent_events as unknown[]).slice(0, 1);
      },
      () => {
        // Keep the action list compact before dropping memory, reflection or Maker context.
        payload.available_actions = [
          "walk_to_room",
          "walk_to",
          "roam",
          "enter_building",
          "exit_building",
          "walk_to_prop",
          "interact_prop",
          "interact_with_prop",
          "reply_offering",
          "submit_maker_request",
          "sleep_roost",
          "inspect_inventory",
          "use_item",
          "eat_drink_item",
          "brew_potion",
          "craft_at_station",
          ...craftingTradeIds,
        ];
        if (payload.crafting_trade && typeof payload.crafting_trade === "object") {
          const trade = payload.crafting_trade as Record<string, unknown>;
          if (Array.isArray(trade.offers)) trade.offers = (trade.offers as unknown[]).slice(0, 2);
        }
        if (Array.isArray(payload.interest_library)) payload.interest_library = (payload.interest_library as unknown[]).slice(0, 2);
      },
      () => {
        if (Array.isArray(payload.interest_library)) payload.interest_library = (payload.interest_library as unknown[]).slice(0, 1);
      },
      () => {
        if (Array.isArray(payload.interest_library)) {
          payload.interest_library = (payload.interest_library as unknown[]).slice(0, 3);
        }
        if (Array.isArray(payload.top_memories)) payload.top_memories = (payload.top_memories as unknown[]).slice(0, 4);
        if (Array.isArray(payload.recent_creations)) payload.recent_creations = (payload.recent_creations as unknown[]).slice(0, 2);
      },
      () => {
        if (Array.isArray(payload.open_threads)) payload.open_threads = [];
        if (Array.isArray(payload.active_obsessions)) payload.active_obsessions = (payload.active_obsessions as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_creations)) payload.recent_creations = (payload.recent_creations as unknown[]).slice(0, 1);
      },
      () => {
        if (payload.reflectie && typeof payload.reflectie === "object") {
          const r = payload.reflectie as Record<string, unknown>;
          if (Array.isArray(r.last_three)) r.last_three = (r.last_three as unknown[]).slice(0, 1);
        }
        if (Array.isArray(payload.recent_thoughts)) payload.recent_thoughts = (payload.recent_thoughts as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_speech)) payload.recent_speech = (payload.recent_speech as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_moves)) payload.recent_moves = (payload.recent_moves as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_events)) payload.recent_events = (payload.recent_events as unknown[]).slice(0, 1);
      },
      () => {
        const map = payload.map as Record<string, unknown> | undefined;
        if (map && Array.isArray(map.locations)) {
          map.locations = (map.locations as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(",");
            return `${line.slice(0, colon + 2)} ${items.slice(0, 4).join(",")}`;
          });
        }
        if (map && Array.isArray(map.interiors)) {
          map.interiors = (map.interiors as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(", ");
            return `${line.slice(0, colon + 2)}${items.slice(0, 5).join(", ")}`;
          });
        }
      },
      () => {
        if (Array.isArray(payload.top_memories)) payload.top_memories = (payload.top_memories as unknown[]).slice(0, 3);
        if (Array.isArray(payload.top_facts)) payload.top_facts = (payload.top_facts as unknown[]).slice(0, 3);
      },
      () => {
        if (Array.isArray(payload.recent_thoughts)) payload.recent_thoughts = (payload.recent_thoughts as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_speech)) payload.recent_speech = (payload.recent_speech as unknown[]).slice(0, 2);
      },
      () => {
        if (Array.isArray(payload.causal_hints)) payload.causal_hints = (payload.causal_hints as unknown[]).slice(0, 2);
      },
      () => {
        if (Array.isArray(payload.active_requests)) payload.active_requests = (payload.active_requests as unknown[]).slice(0, 1);
      },
      () => {
        if (Array.isArray(payload.recent_moves)) payload.recent_moves = (payload.recent_moves as unknown[]).slice(0, 3);
      },
      () => {
        if (Array.isArray(payload.open_threads)) payload.open_threads = (payload.open_threads as unknown[]).slice(0, 2);
      },
      () => {
        if (Array.isArray(payload.inventory_summary)) payload.inventory_summary = (payload.inventory_summary as unknown[]).slice(0, 4);
      },
      () => {
        if (Array.isArray(payload.nearby_props)) payload.nearby_props = (payload.nearby_props as unknown[]).slice(0, 3);
      },
      () => {
        if (Array.isArray(payload.active_effects)) payload.active_effects = (payload.active_effects as unknown[]).slice(0, 2);
      },
      () => {
        if (Array.isArray(payload.recent_creations)) payload.recent_creations = (payload.recent_creations as unknown[]).slice(0, 2);
        if (Array.isArray(payload.active_requests)) payload.active_requests = (payload.active_requests as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_moves)) payload.recent_moves = (payload.recent_moves as unknown[]).slice(0, 3);
        if (Array.isArray(payload.open_threads)) payload.open_threads = (payload.open_threads as unknown[]).slice(0, 1);
        if (Array.isArray(payload.active_obsessions)) payload.active_obsessions = (payload.active_obsessions as unknown[]).slice(0, 2);
      },
      () => {
        const map = payload.map as Record<string, unknown> | undefined;
        if (map && Array.isArray(map.locations)) {
          map.locations = (map.locations as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(",");
            return `${line.slice(0, colon + 2)} ${items.slice(0, 3).join(",")}`;
          });
        }
        if (map && Array.isArray(map.interiors)) {
          map.interiors = (map.interiors as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(", ");
            return `${line.slice(0, colon + 2)}${items.slice(0, 3).join(", ")}`;
          });
        }
      },
      () => {
        if (Array.isArray(payload.active_requests)) payload.active_requests = (payload.active_requests as unknown[]).slice(0, 1);
        if (Array.isArray(payload.active_obsessions)) payload.active_obsessions = (payload.active_obsessions as unknown[]).slice(0, 1);
        if (Array.isArray(payload.open_threads)) payload.open_threads = [];
      },
      () => {
        if (Array.isArray(payload.top_memories)) payload.top_memories = (payload.top_memories as unknown[]).slice(0, 2);
        if (Array.isArray(payload.causal_hints)) payload.causal_hints = (payload.causal_hints as unknown[]).slice(0, 1);
        const map = payload.map as Record<string, unknown> | undefined;
        if (map && Array.isArray(map.locations)) {
          map.locations = (map.locations as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(",");
            return `${line.slice(0, colon + 2)} ${items.slice(0, 2).join(",")}`;
          });
        }
        if (map && Array.isArray(map.interiors)) {
          map.interiors = (map.interiors as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(", ");
            return `${line.slice(0, colon + 2)}${items.slice(0, 2).join(", ")}`;
          });
        }
      },
      () => {
        const map = payload.map as Record<string, unknown> | undefined;
        if (map && Array.isArray(map.locations)) {
          map.locations = (map.locations as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(",");
            return `${line.slice(0, colon + 2)} ${items.slice(0, 1).join(",")}`;
          });
        }
        if (map && Array.isArray(map.interiors)) {
          map.interiors = (map.interiors as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(", ");
            return `${line.slice(0, colon + 2)}${items.slice(0, 1).join(", ")}`;
          });
        }
        if (Array.isArray(payload.top_memories)) payload.top_memories = (payload.top_memories as unknown[]).slice(0, 1);
        if (Array.isArray(payload.top_facts)) payload.top_facts = (payload.top_facts as unknown[]).slice(0, 1);
        if (Array.isArray(payload.recent_moves)) payload.recent_moves = (payload.recent_moves as unknown[]).slice(0, 2);
        if (payload.reflectie && typeof payload.reflectie === "object") {
          const r = payload.reflectie as Record<string, unknown>;
          delete r.guidance;
          if (Array.isArray(r.latent_sparks)) r.latent_sparks = (r.latent_sparks as unknown[]).slice(0, 1);
        }
        if (Array.isArray(payload.inventory_summary)) payload.inventory_summary = (payload.inventory_summary as unknown[]).slice(0, 2);
        if (Array.isArray(payload.nearby_props)) payload.nearby_props = (payload.nearby_props as unknown[]).slice(0, 2);
      },
      () => {
        payload.available_actions = [
          "walk_to_room",
          "walk_to",
          "roam",
          "enter_building",
          "exit_building",
          "interact_with_prop",
          "interact_prop",
          "brew_potion",
          "sleep_roost",
          ...craftingTradeIds,
        ];
        if (payload.crafting_trade && typeof payload.crafting_trade === "object") {
          const trade = payload.crafting_trade as Record<string, unknown>;
          if (Array.isArray(trade.offers)) trade.offers = (trade.offers as unknown[]).slice(0, 4);
        }
        delete payload.consumables;
        delete payload.spark_nudge;
        delete payload.hobby_last_critique;
      },
      () => {
        const map = payload.map as Record<string, unknown> | undefined;
        if (map && Array.isArray(map.locations)) {
          map.locations = (map.locations as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(",");
            return `${line.slice(0, colon + 2)} ${items.slice(0, 2).join(",")}`;
          });
        }
        if (map && Array.isArray(map.interiors)) {
          map.interiors = (map.interiors as string[]).map((line) => {
            const colon = line.indexOf(": ");
            if (colon < 0) return line;
            const items = line.slice(colon + 2).split(", ");
            return `${line.slice(0, colon + 2)}${items.slice(0, 2).join(", ")}`;
          });
        }
        if (Array.isArray(payload.top_memories)) payload.top_memories = (payload.top_memories as unknown[]).slice(0, 2);
        if (Array.isArray(payload.causal_hints)) payload.causal_hints = (payload.causal_hints as unknown[]).slice(0, 1);
        if (Array.isArray(payload.interest_library)) payload.interest_library = (payload.interest_library as unknown[]).slice(0, 2);
        if (payload.reflectie && typeof payload.reflectie === "object") {
          const r = payload.reflectie as Record<string, unknown>;
          if (Array.isArray(r.last_three)) r.last_three = (r.last_three as unknown[]).slice(0, 1);
        }
      },
      () => {
        if (payload.crafting_trade && typeof payload.crafting_trade === "object") {
          const trade = payload.crafting_trade as Record<string, unknown>;
          if (Array.isArray(trade.offers)) trade.offers = (trade.offers as unknown[]).slice(0, 2);
        }
        delete payload.recent_moves;
        delete payload.causal_hints;
        if (Array.isArray(payload.open_threads)) payload.open_threads = [];
        if (Array.isArray(payload.active_obsessions)) payload.active_obsessions = [];
        if (Array.isArray(payload.inventory_summary)) payload.inventory_summary = [];
        if (Array.isArray(payload.nearby_props)) payload.nearby_props = [];
        if (Array.isArray(payload.active_effects)) payload.active_effects = [];
      },
      () => {
        if (Array.isArray(payload.recent_moves)) payload.recent_moves = (payload.recent_moves as unknown[]).slice(0, 1);
        if (Array.isArray(payload.top_memories)) payload.top_memories = (payload.top_memories as unknown[]).slice(0, 1);
        if (Array.isArray(payload.nearby_props)) payload.nearby_props = [];
        if (Array.isArray(payload.inventory_summary)) payload.inventory_summary = [];
      },
      () => {
        if (Array.isArray(payload.active_requests)) payload.active_requests = (payload.active_requests as unknown[]).slice(0, 1);
        if (Array.isArray(payload.active_effects)) payload.active_effects = [];
        if (Array.isArray(payload.open_threads)) payload.open_threads = [];
        if (Array.isArray(payload.active_obsessions)) payload.active_obsessions = [];
        if (Array.isArray(payload.recent_creations)) payload.recent_creations = [];
        if (payload.reflectie && typeof payload.reflectie === "object") {
          const r = payload.reflectie as Record<string, unknown>;
          delete r.latent_sparks;
          delete r.last_three;
        }
        delete payload.consumables;
        if (payload.maker && typeof payload.maker === "object") {
          const maker = payload.maker as Record<string, unknown>;
          maker.pending_requests = [];
          maker.recent_answers = [];
        }
      },
      () => {
        for (const key of ["spark_nudge", "hobby_last_critique", "compass", "inventory_summary", "active_effects", "nearby_props"]) {
          const value = payload[key];
          if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) delete payload[key];
        }
      },
      () => {
        if (payload.reframe && typeof payload.reframe === "object") {
          delete (payload.reframe as Record<string, unknown>).urgent_need;
        }
      },
      () => {
        // Keep the map (places, waypoints, interiors) as long as possible: drop history and extras first.
        delete payload.recent_moves;
        delete payload.recent_events;
        delete payload.top_memories;
        delete payload.causal_hints;
        if (Array.isArray(payload.active_requests)) payload.active_requests = (payload.active_requests as unknown[]).slice(0, 1);
        delete payload.recent_creations;
        delete payload.open_threads;
        delete payload.active_obsessions;
        delete payload.inventory_summary;
        delete payload.nearby_props;
        delete payload.active_effects;
        delete payload.known_recipes_count;
        if (payload.maker && typeof payload.maker === "object") {
          const maker = payload.maker as Record<string, unknown>;
          delete maker.cooldown_remaining_cycles;
          maker.pending_requests = [];
          maker.recent_answers = [];
        }
        delete payload.reflectie;
        delete payload.reframe;
        delete payload.compass;
      },
      () => {
        const map = payload.map as Record<string, unknown> | undefined;
        if (map) {
          delete map.waypoints;
          map.interiors = [];
          if (Array.isArray(map.locations)) {
            map.locations = (map.locations as string[]).map((line) => line.split(": ")[0]);
          }
        }
      },
      () => {
        payload.available_actions = [
          "walk_to_room",
          "walk_to",
          "roam",
          "enter_building",
          "exit_building",
          "interact_prop",
          "speak_aloud",
          "rest_at_roost",
          "inspect_inventory",
          "eat_drink_item",
          "brew_potion",
          "craft_at_station",
          "sleep_roost",
          ...craftingTradeIds,
        ];
        if (payload.crafting_trade && typeof payload.crafting_trade === "object") {
          delete (payload.crafting_trade as Record<string, unknown>).offers;
        }
        if (Array.isArray(payload.interest_library)) payload.interest_library = (payload.interest_library as unknown[]).slice(0, 2);
        if (Array.isArray(payload.affordances)) payload.affordances = (payload.affordances as unknown[]).slice(0, 4);
        if (payload.learning_path && typeof payload.learning_path === "object") {
          const lp = payload.learning_path as Record<string, unknown>;
          if (Array.isArray(lp.tracks)) lp.tracks = (lp.tracks as unknown[]).slice(0, 1);
        }
        if (Array.isArray(payload.open_threads)) payload.open_threads = [];
        if (Array.isArray(payload.recent_creations)) payload.recent_creations = (payload.recent_creations as unknown[]).slice(0, 1);
        if (Array.isArray(payload.causal_hints)) payload.causal_hints = (payload.causal_hints as unknown[]).slice(0, 1);
        if (Array.isArray(payload.active_requests)) payload.active_requests = (payload.active_requests as unknown[]).slice(0, 1);
      },
      () => {
        const map = payload.map as Record<string, unknown> | undefined;
        if (map) map.locations = [];
        if (Array.isArray(payload.recent_moves)) payload.recent_moves = [];
        if (payload.reflectie && typeof payload.reflectie === "object") {
          delete (payload.reflectie as Record<string, unknown>).guidance;
        }
      },
      () => {
        delete payload.looked_up_details;
        delete payload.affordances;
        delete payload.self_efficacy;
      },
      () => {
        // Last resort only: keep compact library candidates and learned words whenever possible.
        delete payload.interest_library;
      },
      () => {
        delete payload.web_learning;
      },
    ];
    let messages = build();
    for (let si = 0; si < steps.length; si += 1) {
      if (this.estimateTokens(messages) <= budget) break;
      steps[si]!();
      messages = build();
    }
    return messages;
  }

  /** Compact user prompt with dynamic context in the v2.1 English contract shape. */
  buildDecisionMessages(context: DecisionContext): ChatMessage[] {
    const system = this.decisionSystemPrompt();
    const payload = this.buildPayload(context);
    return this.fitBudget(system, payload);
  }

  sleepSystemPrompt(): string {
    const sheet = this.renderSheet(this.activeSheetLines());
    const voice = this.voice();
    return [
      STATIC_SYSTEM_PREFIX,
      "",
      `## Voice (${voice.label})`,
      voice.guidance,
      "Write about smithing, runes, Embers and Echo in this voice; never change facts, prices or outcomes.",
      "",
      "## Daytime sleep consolidation",
      "You are asleep in The Roost during the 09:00-16:00 daytime sleep cycle. This consolidation call runs exactly once for the completed nocturnal cycle.",
      "",
      "## Character sheet",
      sheet,
      "",
      "## Rules",
      "- Write every field in English. Never Dutch. No markdown or prose outside the JSON object.",
      "- diary_entry: 2-6 dry first-person sentences about what Alder actually did and noticed in the completed cycle.",
      "- new_memories: 1-3 memories, each with partition episodic | social | creation | discovery | maker_interaction, English text, strength between 0.3 and 0.95.",
      "- belief_updates: 0-4 beliefs with confidence 0-1 and a small non-negative evidence_delta.",
      "- sheet_proposal: usually null; only when the same pattern is confirmed in at least 6 cycles, use { text, evidence_cycles } with evidence_cycles >= 6.",
      "- cross_pollination: optional but encouraged when two active interests can meet: { title, hypothesis, first_experiment, source_interests: [interest, interest] }.",
      "- interest_sparks (if present) are optional library hints for a fresh crossover; do not copy them verbatim.",
      "- compass_update: 1-3 open questions about Alder's world in his own words.",
      "- Use only what is present in the daybook, patterns, memories, interests, critiques and learning_notes. Do not invent events.",
      "- When you mention a web fact from learning_notes, name its source title and domain in the same sentence.",
      "- Make memories specific and worth keeping: the mind holds only 50 slots across five hard partitions.",
      "- Respond ONLY with one compact JSON object matching the schema, all values in English, no markdown.",
      "",
      "## JSON schema",
      SLEEP_SCHEMA_TEXT,
    ].join("\n");
  }

  buildSleepMessages(input: SleepPromptInput): ChatMessage[] {
    const system = this.sleepSystemPrompt();
    const payload: Record<string, unknown> = {
      day: input.day,
      daybook: input.daybook.slice(0, 36).map((line) => trimText(line, 190)),
      patterns: input.patterns
        .filter((p) => p.count >= 6 || (p.days ?? 0) >= 6)
        .slice(0, 8)
        .map((p) => ({ action: p.action_type, count: p.count, days: p.days ?? null })),
      beliefs: input.beliefs.slice(0, 6).map((b) => ({
        text: trimText(b.text, 130),
        confidence: round3(b.confidence),
        evidence: b.evidence,
      })),
      compass: input.compass ? trimText(input.compass, 260) : null,
      candidate_memories: input.candidate_memories.slice(0, 8).map((m) => trimText(m, 160)),
      active_interests: (input.active_interests ?? []).slice(0, 6),
      interest_sparks: (input.interest_sparks ?? []).slice(0, 2).map((s) => ({ id: s.id, spark: trimText(s.spark, 100) })),
      hobby_critiques: (input.hobby_critiques ?? []).slice(0, 4).map((c) => trimText(c, 140)),
      recent_creations: (input.recent_creations ?? []).slice(0, 4),
      learning_notes: (input.learning_notes ?? []).slice(0, 3).map((line) => trimText(line, 150)),
    };
    const build = () => [
      { role: "system" as const, content: system },
      { role: "user" as const, content: JSON.stringify(payload) },
    ];
    let messages = build();
    const budget = V21_LLM_DISCIPLINE.max_routine_input_tokens - 40;
    if (this.estimateTokens(messages) > budget) {
      payload.daybook = (payload.daybook as string[]).slice(0, 20).map((line) => trimText(line, 140));
      payload.candidate_memories = (payload.candidate_memories as string[]).slice(0, 5);
      delete payload.interest_sparks;
      messages = build();
    }
    if (this.estimateTokens(messages) > budget) {
      payload.daybook = (payload.daybook as string[]).slice(0, 10);
      payload.beliefs = (payload.beliefs as unknown[]).slice(0, 3);
      payload.patterns = (payload.patterns as unknown[]).slice(0, 4);
      messages = build();
    }
    if (this.estimateTokens(messages) > budget) {
      delete payload.active_interests;
      delete payload.recent_creations;
      delete payload.hobby_critiques;
      payload.daybook = (payload.daybook as string[]).slice(0, 6);
      messages = build();
    }
    return messages;
  }

  /** Rough token estimate (4 characters per token) including message overhead. */
  estimateTokens(messages: ChatMessage[]): number {
    return messages.reduce((sum, m) => sum + Math.ceil(m.content.length / 4) + 6, 0);
  }
}

