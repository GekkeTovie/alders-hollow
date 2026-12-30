import {
  CARE_ID,
  CraftingStationSchema,
  careEffects,
  careValuesFromStored,
  surfaceHeightAt,
  ItemSlugSchema,
  NEED_KEYS,
  WALK_TO,
  MICRO_NPCS,
  MICRO_NPC_REACTION_MS,
  MICRO_NPC_REACT_RADIUS,
  microNpcPosition,
  findActionDef,
  locationOfAction,
  type ActionDef,
  type ActiveEffect,
  type CompanionState,
  type CraftingStation,
  type EffectModifiers,
  type InventorySource,
  type ItemCatalogEntry,
  type StorageSlot,
  type Decision,
  type DecisionMove,
  type DecisionSource,
  type HelpActionConfig,
  type HelpActionRecord,
  type HelpKind,
  type InteriorRoomDef,
  type NeedKey,
  type Needs,
  type NowResponse,
  type OfferingRecord,
  type PersistedAgentState,
  type RealtimeEvent,
  type RealtimeEventType,
  type TownLocation,
  type Vec3,
  type MicroNpcView,
  type IdleMicroBehavior,
  type TempoPlan,
  type TempoRuntimeState,
} from "@alders-hollow/shared";
import { MakerProtocolManager } from "../brain/MakerProtocolManager";
import { MemoryManager } from "../brain/MemoryManager";
import type { AppConfig } from "../config";
import type {
  ActionLogInput,
  ApplyDecisionResult,
  AvailableAction,
  DecisionContext,
  DecisionMeta,
  EngineCallbacks,
  TriggerReason,
  WorldEnginePort,
  PropEventKind,
  PropEventOptions,
  WorldEvent,
  WorldEventKind,
  WorldStore,
  VisitorPointResult,
} from "../contracts";
import { Autopilot } from "./Autopilot";
import {
  createArtifactDraft,
  generateFloppyContent,
  isCompanionDuetPartner,
  normalizeInstrument,
  seedForArtifact,
  type CreativeArtifactKind,
} from "./ArtifactGenerator";
import { CompanionNpc } from "./CompanionNpc";
import { NIGHT_QUEST_DONE_KV, nightQuestForDay } from "./NightQuest";
import { YardPotService } from "./YardPotService";
import { MusicReservations, type MusicReservationSnapshot } from "./MusicReservations";
import {
  actionRelief,
  applyActionNeedDeltas,
  applyNeedDecay,
  applyNeedDeltas,
  bonusForRelief,
  buildNeedMeta,
  clamp,
  cloneNeeds,
  computeEnergy,
  computeMood,
  describeFeeling,
  initialNeeds,
  isLegacyDutchText,
  missingNeeds,
  pickReaction,
  stableHash,
} from "./NeedsSystem";
import { Pathfinder } from "./Pathfinder";
import { ProfessionManager } from "./ProfessionManager";
import { InteriorSystem, type InteriorState } from "./InteriorSystem";
import { SeededRng } from "./rng";
import { TempoController } from "./TempoController";
import { buildBountyBoardPayload } from "./v21/BountyBoard";
import { brainMriTickFromPayload, buildBrainMri } from "./v21/BrainMri";
import { InventoryEngine, visualFxForItem } from "./v21/InventoryEngine";
import { MovementSystem, type Point2D } from "./v21/Movement";
import { V21Repository } from "./v21/V21Repository";
import { EconomyEngine } from "./EconomyEngine";
import { BankEngine } from "./BankEngine";
import { LearningBrowserEngine, loadLearningBrowserConfig } from "../brain/LearningBrowserEngine";
import { WorldPropsState } from "./WorldPropsState";
import { LetterBoardService } from "./LetterBoardService";
import { ResidentWants } from "./ResidentWants";
import { WorldSpaceManager } from "./v21/WorldSpaceManager";
import { canonicalLocationId, canonicalRoomId } from "./v21/db";
import { FOOD_DRINK_SLUGS, SCAVENGE_SLUGS, TRINKET_SLUGS } from "./v21/seedCatalog";
import { formatClock, normalizeMinute, worldMinuteAbsolute, TimeSystem } from "./TimeSystem";

const WALK_SPEED_UNITS_PER_SEC = 2.6;
const IDLE_DECISION_MAX_DELAY_MS = 2100;
const IDLE_DECISION_ACTIVITY_SPAN_MS = 1100;
/** Fallback/autopilot moves stay shorter so Alder drifts around instead of camping in one spot. */
const PACE_DURATION_SCALE = 0.75;
const PACE_MAX_DURATION_SEC = 60;
const PACE_MIN_DURATION_SEC = 4;
const RUNTIME_KV_KEY = "engine_runtime";
/** Echte, korte gesprekken aan de telefooncel: iemand aan de rand van de wereld belt terug. */
const PAYPHONE_CALLS = [
  {
    caller: "the ferry office on the far shore",
    line: "Hello? The ferry office. The last crossing waits for no owl.",
    transcript: [
      "A crackle, then a voice from the far shore.",
      "\"Ferry office. The last crossing leaves at dawn. Tell the owl at the edge we kept a seat.\"",
      "The line clicks. Somewhere water moves against wood.",
    ],
  },
  {
    caller: "the lighthouse keeper",
    line: "Lighthouse here. The fog is low tonight; keep your lantern lit.",
    transcript: [
      "Three short rings, then a voice half drowned in static.",
      "\"Lighthouse here. The fog is low tonight. Keep your lantern lit, little alchemist.\"",
      "A soft hum stays on the line after the keeper hangs up.",
    ],
  },
  {
    caller: "the clockmaker across the marsh",
    line: "Clockmaker's shop. Is the hour running slow there too?",
    transcript: [
      "The receiver is warm, as if someone called long before it rang.",
      "\"Clockmaker's shop. Is the hour running slow there too? Mine lost a minute in the rain.\"",
      "Gears turn behind the voice, patient and out of time.",
    ],
  },
  {
    caller: "a night librarian in the old archive",
    line: "Archive desk. I found a page with your name on it. Shall I read it aloud?",
    transcript: [
      "Paper rustles at the other end of the line.",
      "\"Archive desk. I found a page with your name on it. Shall I read it aloud? No? Then I will keep it safe.\"",
      "The line closes with the sound of a drawer sliding shut.",
    ],
  },
  {
    caller: "the weather station on the ridge",
    line: "Station on the ridge. Drizzle until morning, then clear sky.",
    transcript: [
      "A tinny bell, then a brisk voice under the wind.",
      "\"Station on the ridge. Drizzle until morning, then clear sky. Keep the paper dry.\"",
      "Wind buffets the horn once before the call ends.",
    ],
  },
] as const;

function pickPayphoneCall(seedParts: Array<string | number>) {
  return PAYPHONE_CALLS[stableHash(seedParts) % PAYPHONE_CALLS.length]!;
}
const MAX_QUEUE_LENGTH = 6;
const INVENTORY_ACTIONS = new Set<string>([
  "inspect_inventory",
  "use_item",
  "eat_drink_item",
  "brew_potion",
  "craft_at_station",
  "smith_item",
  "repair_item",
  "equip_item",
  "unequip_item",
  "spar",
  "craft_rune",
  "enchant_item",
  "disenchant_item",
  "transfer_rune",
  "place_item_display",
  "give_item_tik",
  "scavenge_yard",
  "use_vending",
  "shake_vending",
  "sell_item",
  "buy_item",
]);
const INVENTORY_ACTIONS_ALLOWED_INSIDE = new Set<string>([
  "inspect_inventory",
  "use_item",
  "eat_drink_item",
  "place_item_display",
  "give_item_tik",
  "equip_item",
  "unequip_item",
  "enchant_item",
  "disenchant_item",
  "transfer_rune",
]);
const ACTION_TOAST_ICONS: Record<string, string> = {
  walk_to: "walk",
  inspect_inventory: "satchel",
  use_item: "flask",
  eat_drink_item: "cup",
  brew_potion: "flask",
  craft_at_station: "hammer",
  smith_item: "hammer",
  repair_item: "hammer",
  equip_item: "satchel",
  unequip_item: "satchel",
  spar: "hammer",
  craft_rune: "flask",
  enchant_item: "spark",
  disenchant_item: "spark",
  transfer_rune: "spark",
  place_item_display: "shelf",
  post_bounty: "scroll",
  submit_maker_request: "scroll",
  give_item_tik: "heart",
  scavenge_yard: "leaf",
  use_vending: "vending",
  shake_vending: "vending",
  sell_item: "coin",
  buy_item: "coin",
};

/** Canonieke v2.1-locaties naar de waypoint-graaf van de engine. */
const CANONICAL_LOCATION_ALIASES: Record<string, string> = {
  roost: "roost",
  atelier: "atelier",
  terminal_cafe: "terminal",
  sound_corner: "sound_corner",
  pendulum_chamber: "watchtower",
  museum_newsstand: "museum_newsstand",
  watchtower: "watchtower",
  dark_grove: "dark_grove",
  ruins_archive: "archive",
  offering_altar: "shrine",
  phone_booth: "payphone",
  pond: "pond",
  scrap_yard: "kitchen_garden",
  vending_contraption: "night_market",
  the_edge: "lookout",
  mystery_monument: "lookout",
  old_bridge: "old_bridge",
};

/** Canonieke v2.1-acties die de engine direct accepteert. */
const CANONICAL_ACTION_ALIASES: Record<string, { action: string; target?: string }> = {
  sketch_atelier: { action: "draw_in_atelier", target: "atelier" },
  code_terminal: { action: "write_mini_code", target: "terminal" },
  livecode_strudel: { action: "patch_synth", target: "sound_corner" },
  research_web: { action: "read_archive", target: "archive" },
  inspect_altar: { action: "inspect_shrine", target: "shrine" },
  reply_offering: { action: "reply_to_offering", target: "shrine" },
  use_phone_booth: { action: "use_payphone", target: "payphone" },
  watch_pendulum: { action: "listen_owls", target: "dark_grove" },
  read_newsstand: { action: "read_archive", target: "archive" },
  visit_museum: { action: "observe_sky", target: "watchtower" },
  paint_wall_glyph: { action: "draw_blueprint", target: "atelier" },
  interact_tik: { action: "help_tik" },
  reply_spark: { action: "check_signal", target: "terminal" },
  visit_wish_npc: { action: "stare_at_pond", target: "pond" },
  ride_lift: { action: "descend_slowly", target: "watchtower" },
  explore_edge: { action: "observe_edge", target: "lookout" },
  sleep_roost: { action: "rest_at_roost", target: "roost" },
};

export interface WorldEngineOptions {
  nowMs?: number;
  tickMs?: number;
  seed?: number;
  /** Enable deterministic resident wants (production entrypoint turns this on). */
  residentWants?: boolean;
}

interface PlannedMove {
  action: string;
  target: string | null;
  params: Record<string, unknown>;
  why: string;
  speech: string | null;
  source: DecisionSource;
  meta: DecisionMeta;
  /** True for fallback/autopilot moves: shorten action stays (pacing). */
  paced?: boolean;
  help?: { id: string; kind: HelpKind };
}

interface ActiveAction {
  move: PlannedMove;
  startedAtMs: number;
  endsAtMs: number;
}

interface WalkingState {
  move: PlannedMove;
  targetLocation: string;
  path: string[];
  forAction: PlannedMove | null;
  auto: boolean;
  totalDistance: number;
  traveled: number;
  startedAtMs: number;
  endsAtMs: number;
  moodBefore: number;
  energyBefore: number;
  /** Vrije route (collision-resolved) van huidige positie naar het doel. */
  route?: { x: number; z: number }[] | null;
  routeIndex?: number;
  targetPoint?: Point2D | null;
  stuckMs?: number;
  stuckRetries?: number;
  lastX?: number;
  lastZ?: number;
}

interface InteriorWalkState {
  move: PlannedMove;
  target: { x: number; z: number };
  forAction: PlannedMove | null;
  path: { x: number; z: number }[];
  route?: { x: number; z: number }[] | null;
  routeIndex?: number;
  stuckMs?: number;
  stuckRetries?: number;
  lastX?: number;
  lastZ?: number;
  totalDistance: number;
  startedAtMs: number;
  endsAtMs: number;
}

interface EnginePauseState {
  startedAtMs: number;
  untilMs: number;
  micro: IdleMicroBehavior;
  afterAction: string;
  category: string;
  isRest: boolean;
}

interface EngineFocusState {
  domain: string;
  label: string;
  goal: string;
  locationId: string | null;
  startedAtMs: number;
  endsAtMs: number;
  plannedMinutes: number;
  actionsCompleted: number;
  nextIndex: number;
}

interface EngineFocusOutcome {
  domain: string;
  label: string;
  goal: string;
  planned_minutes: number;
  started_at: string;
  ended_at: string;
  actual_sec: number;
  actions_completed: number;
  ended_reason: "completed" | "interrupted";
  interrupted_by: string | null;
  interrupted_label: string | null;
}

interface EngineRuntimeState {
  v: 1;
  tickCount: number;
  rngState: number;
  queue: PlannedMove[];
  active: ActiveAction | null;
  walking: WalkingState | null;
  recentEventBonus: number;
  sleepCycleDay: number | null;
  sleepNotifiedCycleDay: number | null;
  lastDateKey?: string | null;
  interior?: (InteriorState & { x: number; z: number }) | null;
  interiorWalk?: InteriorWalkState | null;
  recentThoughts?: string[];
  recentSpeech?: string[];
  tempo?: TempoRuntimeState;
  pause?: EnginePauseState | null;
  focus?: EngineFocusState | null;
}

type NormalizeResult =
  | { ok: true; move: Omit<PlannedMove, "source" | "meta"> }
  | { ok: false; reason: string };

function isoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}

function parseIsoMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function shortestAngle(target: number, current: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function routeDistance(route: { x: number; z: number }[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i += 1) {
    total += Math.hypot(route[i]!.x - route[i - 1]!.x, route[i]!.z - route[i - 1]!.z);
  }
  return total;
}

function positionOnRoute(route: { x: number; z: number }[], traveled: number): Vec3 {
  let remaining = Math.max(0, traveled);
  for (let i = 1; i < route.length; i += 1) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (remaining <= segLen || i === route.length - 1) {
      const t = segLen > 0 ? Math.min(1, remaining / segLen) : 1;
      return { x: a.x + (b.x - a.x) * t, y: 0, z: a.z + (b.z - a.z) * t };
    }
    remaining -= segLen;
  }
  const last = route[route.length - 1]!;
  return { x: last.x, y: 0, z: last.z };
}

function isConcreteRequest(message: string): boolean {
  if (message.includes("?")) return true;
  return /\b(kun je|kan je|wil je|maak|teken|schrijf|probeer|graag|verzoek|help|bouw|speel|zoek|laat|stuur)\b/i.test(message);
}

/**
 * Deterministische 1Hz-wereldmotor voor Alder's Hollow.
 * Geen LLM-calls in de tick: alleen tijdsverloop, needs, beweging, acties, Tik en validatie.
 */
const PLAY_MUSIC_ACTION = /^play_(kalimba|glockenspiel|handpan|ocarina|frame_drum|piano|harp)$/;
const COMPOSE_MUSIC_ACTIONS = new Set(["compose_small_song", "record_melody", "write_lullaby"]);
const READ_LETTER_BOARD_ACTION = "read_letter_board";

function effectiveMusicAction(move: { action: string; params?: Record<string, unknown> }): string {
  if (move.action === "interact_with_prop" && typeof move.params?.interaction === "string") {
    return move.params.interaction;
  }
  return move.action;
}

function isMusicActionId(action: string): boolean {
  return PLAY_MUSIC_ACTION.test(action) || COMPOSE_MUSIC_ACTIONS.has(action) || action === "patch_synth";
}

function musicBpm(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 84;
  return Math.round(Math.max(50, Math.min(110, value)));
}

export class WorldEngine implements WorldEnginePort {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly residentWants: ResidentWants;
  private readonly residentWantsEnabled: boolean;
  private readonly time: TimeSystem;
  private readonly pathfinder: Pathfinder;
  private readonly interiors: InteriorSystem;
  private readonly autopilot: Autopilot;
  private readonly letterBoard: LetterBoardService;
  private readonly tickMs: number;
  private readonly wallClock: boolean;
  private readonly speechTtlMs: number;
  private readonly locations = new Map<string, TownLocation>();
  private readonly roostId: string;

  private callbacks: Partial<EngineCallbacks> = {};
  private timer: ReturnType<typeof setInterval> | null = null;

  private simNowMs: number;
  private lastClockAtMs: number;
  private day = 1;
  private minute = 1080;
  private sleeping = false;
  private location = "roost";
  /** Laatste echte locatie (niet een waypoint), o.a. voor $alder-hulpdoelen. */
  private lastLocation = "roost";
  private position: Vec3 = { x: 0, y: 0, z: -12 };
  private needs: Needs = {
    rest: 0.85,
    curiosity: 0.55,
    social: 0.7,
    expression: 0.65,
    quiet: 0.8,
    food: 0.7,
    stimulation: 0.55,
  };
  private mood = 0;
  private energy = 0;
  private feelingWords = "";
  private thought = "";
  private recentThoughts: string[] = [];
  private recentSpeech: string[] = [];
  private speech: string | null = null;
  private speechExpiresAtMs: number | null = null;
  private weatherMod = 0;
  private lastWeatherKind: string | null = null;
  private worldEvents: WorldEvent[] = [];
  private nightQuestDoneDay: number | null = null;
  /** Short neutral micro-NPC reactions to a nearby visitor point, keyed by micro-NPC id. */
  private microNpcReactions = new Map<string, { text: string; untilMs: number; yaw: number }>();
  private lastDateKey: string | null = null;
  private shortageKeys = new Set<NeedKey>();

  private currentAction: string | null = null;
  private actionStartedAtMs: number | null = null;
  private actionEndsAtMs: number | null = null;
  private active: ActiveAction | null = null;
  private walking: WalkingState | null = null;
  private interior: (InteriorState & { x: number; z: number }) | null = null;
  private interiorWalk: InteriorWalkState | null = null;
  private queue: PlannedMove[] = [];

  private awaitingDecision = false;
  private lastDecisionRequestMs = 0;
  private idleSinceMs = 0;
  private recentEventBonus = 0;
  private ticks = 0;
  private sleepCycleDay: number | null = null;
  private sleepNotifiedCycleDay: number | null = null;

  private readonly rng: SeededRng;
  private readonly tempo: TempoController;
  private tempoState: TempoRuntimeState;
  private pause: EnginePauseState | null = null;
  private focus: EngineFocusState | null = null;
  private lastFocusOutcome: EngineFocusOutcome | null = null;
  private lastPlan: TempoPlan | null = null;
  private readonly companion: CompanionNpc;
  private readonly inventory: InventoryEngine;
  private readonly professions: ProfessionManager;
  private readonly economy: EconomyEngine;
  private readonly bank: BankEngine;
  private readonly learningBrowser: LearningBrowserEngine;
  private readonly worldProps: WorldPropsState;
  private readonly yardPots: YardPotService;
  private readonly repo: V21Repository;
  private readonly worldSpace: WorldSpaceManager;
  private readonly makerProtocol: MakerProtocolManager;
  private readonly memoryManager: MemoryManager;
  private readonly companionGiftSim = new SeededRng(0x71c6a17f);
  private readonly musicReservations = new MusicReservations();
  private activeMusic: {
    action: string;
    instrument: string;
    duet: boolean;
    with: string | null;
    follower: string | null;
    follower_offset_ms: number;
    bpm: number;
    started_at_ms: number;
    ends_at_ms: number;
  } | null = null;
  private readonly movement: MovementSystem;
  private lastSavedRoom: string | null | undefined = undefined;
  private motionTimer: ReturnType<typeof setInterval> | null = null;
  private lastMotionAt = 0;
  private actorPositionsSeq = 0;
  private alderYaw = 0;

  constructor(config: AppConfig, store: WorldStore, options: WorldEngineOptions = {}) {
    this.config = config;
    this.store = store;
    // Het v2.1 nachtritme (16:00-09:00, schalen 4.7/30) staat in character-core.json.
    this.time = new TimeSystem(config.character.rhythm, config.weather);
    this.pathfinder = new Pathfinder(config.town);
    this.interiors = new InteriorSystem(config);
    this.movement = new MovementSystem(config, this.interiors.listRooms());
    this.autopilot = new Autopilot(config);
    this.tempo = new TempoController(config.pacing);
    this.tempoState = this.tempo.initialState();
    this.tickMs = Math.max(1, options.tickMs ?? config.tickMs);
    this.wallClock = options.nowMs === undefined;
    this.speechTtlMs = Math.max(1000, (config.character.speech_ttl_sec ?? 25) * 1000);
    this.simNowMs = options.nowMs ?? Date.now();
    this.lastClockAtMs = this.simNowMs;
    this.rng = new SeededRng(options.seed ?? 0x51f15e);
    this.worldSpace = new WorldSpaceManager(config.worldSpace, store, config.town.bounds);
    this.inventory = new InventoryEngine(store, {
      publicWebDir: config.publicWebDir,
      now: () => this.isoNow(),
      limits: config.craftingLimits,
      recipes: config.crafting?.recipes ?? [],
      runes: config.runes?.recipes ?? [],
      space: this.worldSpace,
    });
    this.professions = new ProfessionManager(store, config.professions);
    this.economy = new EconomyEngine(store, this.inventory, {
      recipes: config.crafting?.recipes ?? [],
      runes: config.runes?.recipes ?? [],
    });
    this.bank = new BankEngine(store, this.economy, config.bank, this.inventory);
    this.learningBrowser = new LearningBrowserEngine(store, loadLearningBrowserConfig(config.rootDir));
    this.worldProps = new WorldPropsState(store, config, { nowMs: () => Date.now() });
    this.yardPots = new YardPotService(this.worldProps, { nowMs: () => this.simNowMs });
    this.letterBoard = new LetterBoardService(this.worldProps, { nowMs: () => this.simNowMs });
    this.repo = new V21Repository(store);
    this.residentWants = new ResidentWants(config, store, this.repo);
    this.residentWantsEnabled = options.residentWants === true;
    const makerCfg = (config.character as unknown as {
      maker_protocol?: { cooldown_cycles?: number; max_open_requests?: number };
    }).maker_protocol;
    this.makerProtocol = new MakerProtocolManager(store, {
      cooldownCycles: makerCfg?.cooldown_cycles ?? 5,
      maxOpenRequests: makerCfg?.max_open_requests ?? 2,
    });
    this.memoryManager = new MemoryManager(store, config.character.evolution_rules.max_long_term_memories, {
      nowMs: () => this.simNowMs,
    });
    this.memoryManager.reconcileLimits();

    for (const loc of config.town.locations) this.locations.set(loc.id, loc);
    this.roostId = this.locations.has("roost") ? "roost" : config.town.spawn_location;

    this.restoreOrInit();
    this.lastWeatherKind = this.currentWeather().kind;
    this.inventory.ensureSeedCatalog(this.day, this.isoNow());
    this.refreshRuneStepBonus();
    this.companion = new CompanionNpc(config, () => this.rng.next(), this.store.getCompanionState(), {
      movement: this.movement,
      worldMinuteNow: worldMinuteAbsolute(this.day, this.minute),
    });
    this.persistState();
  }

  /* ------------------------------- v2.1 helpers ------------------------------- */

  private isInventoryAction(action: string): boolean {
    return INVENTORY_ACTIONS.has(action);
  }

  private currentWeather() {
    return this.time.weatherFor(this.day, this.minute);
  }

  /** One path for neutral world events: store a short fact and optionally ask for a decision. */
  recordWorldEvent(kind: WorldEventKind, text: string, trigger?: TriggerReason): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 180);
    if (!clean) return;
    this.worldEvents = [
      ...this.worldEvents,
      { kind, text: clean, world_day: this.day, world_minute: Math.round(this.minute) },
    ].slice(-8);
    if (trigger) this.requestDecision(trigger);
  }

  /**
   * Visitor prop action (workbench, nest, notebook, care): a neutral world event for the brain,
   * one visible feed/action-log line and a small memory. Does not trigger an LLM decision.
   */
  recordPropEvent(kind: PropEventKind, text: string, options: PropEventOptions = {}): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 180);
    if (!clean) return;
    this.recordWorldEvent(kind, clean);
    const nowIso = this.isoNow();
    const partition = options.partition ?? "social";
    const meta = { event: kind, visitor_id: options.visitor_id ?? null, ...(options.meta ?? {}) };
    const payload = JSON.stringify({ text: clean, ...meta });
    this.store.insertActionLog({
      world_day: this.day,
      world_minute: this.minute,
      action_type: "visitor_prop_action",
      target_location: options.location ?? null,
      payload_json: payload,
      reason_why: clean,
      speech: null,
      decision_source: "fallback",
      created_at: nowIso,
    });
    // Direct insert: the competitive memory add can refuse a fresh event when every slot in the
    // partition is held by memories with high recall counts. A visitor prop action must still be
    // kept at least once, so it goes straight into the matching partition; normal pruning and
    // reconciliation still apply to it afterwards like any other memory.
    try {
      this.store.insertMemory({
        text: clean,
        kind: partition,
        partition,
        strength: 0.6,
        created_day: this.day,
        created_at: nowIso,
        meta_json: JSON.stringify({ type: "visitor_prop_action", ...meta }),
      });
    } catch {
      // A failed memory write must never break the visitor action or its feed line.
    }
  }

  /** A visitor points at a world point: neutral event plus a look/walk reaction when Alder is idle. */
  receiveVisitorPoint(input: { x: number; z: number; visitor_id?: string | null }): VisitorPointResult {
    const x = Number(input.x);
    const z = Number(input.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, error: "outside_bounds" };
    const bounds = this.config.town.bounds;
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
      return { ok: false, error: "outside_bounds" };
    }
    const zone = (this.config.town.zones ?? []).find(
      (entry) =>
        entry.unlocked !== true &&
        entry.radius > 0 &&
        Math.hypot(x - entry.center.x, z - entry.center.z) <= entry.radius,
    );
    if (zone) return { ok: false, error: "locked_zone" };
    const place = [...this.locations.values()]
      .map((loc) => ({ id: loc.id, name: loc.name_nl, d: Math.hypot(x - loc.position.x, z - loc.position.z) }))
      .sort((a, b) => a.d - b.d)[0];
    const placeName = place && place.d <= 10 ? place.id : null;
    const where = placeName ? `near ${placeName}` : `at (${Math.round(x)}, ${Math.round(z)})`;
    // Alder looks at the spot when he is free; the triggered decision may make him walk there.
    if (!this.sleeping && !this.interior && this.isIdle && !this.pause) {
      const dx = x - this.position.x;
      const dz = z - this.position.z;
      if (Math.hypot(dx, dz) > 0.05) {
        this.alderYaw = Math.atan2(dx, dz);
        this.emitActorPositions();
      }
    }
    this.reactMicroNpcsAt(x, z);
    this.recordWorldEvent("visitor_point", `A visitor pointed ${where}.`, "visitor_point");
    return { ok: true, text: `A visitor pointed ${where}.`, place: placeName ?? undefined, trigger: "visitor_point" };
  }

  private inventoryStationFor(action: string, params: Record<string, unknown>): CraftingStation | null {
    if (action === "brew_potion") {
      const parsed = CraftingStationSchema.safeParse(params.station);
      return parsed.success ? parsed.data : "atelier";
    }
    if (action === "craft_at_station") {
      const parsed = CraftingStationSchema.safeParse(params.station);
      return parsed.success ? parsed.data : null;
    }
    return null;
  }

  /** Bestaande (of canonieke) locatie voor een inventaris-actie, of null voor een lokale actie. */
  private v21ActionDestination(action: string, params: Record<string, unknown>): string | null {
    const firstExisting = (candidates: string[]): string | null => {
      for (const candidate of candidates) {
        if (this.pathfinder.hasNode(candidate)) return candidate;
      }
      return null;
    };
    if (action === "brew_potion") return firstExisting(["atelier"]);
    if (action === "craft_at_station") {
      const station = this.inventoryStationFor(action, params) ?? "atelier";
      if (station === "atelier") return firstExisting(["atelier"]);
      if (station === "roost") return firstExisting(["roost"]);
      if (station === "sound_corner") return firstExisting(["sound_corner"]);
      return firstExisting(["terminal", "terminal_cafe"]);
    }
    if (action === "smith_item" || action === "repair_item") return firstExisting(["smithy", "atelier"]);
    if (action === "spar") return firstExisting(["smithy", "atelier"]);
    if (["craft_rune", "enchant_item", "disenchant_item", "transfer_rune"].includes(action)) {
      return firstExisting(["atelier"]);
    }
    if (action === "scavenge_yard") return firstExisting(["scrap_yard", "kitchen_garden"]);
    if (action === "use_vending" || action === "shake_vending") {
      return firstExisting(["vending_contraption", "night_market"]);
    }
    if (action === "sell_item" || action === "buy_item") {
      return firstExisting(["night_market", "vending_contraption"]);
    }
    if (action === "give_item_tik") {
      const companionLocation = this.companion.getState().location;
      return this.pathfinder.hasNode(companionLocation) ? companionLocation : null;
    }
    return null;
  }

  private letterBoardActionDef(): ActionDef {
    return {
      id: READ_LETTER_BOARD_ACTION,
      label: "Read the letters on the board",
      duration_sec: 8,
      need_deltas: { curiosity: 0.07, social: 0.05, quiet: 0.04 },
      reactions_nl: [
        "A letter from a visitor. I read it slowly.",
        "The board has a note for me; I take it in.",
        "Someone left words on the Roost board. I read them.",
      ],
    };
  }

  private waitingLetterCount(): number {
    const view = this.letterBoard.view();
    return view.ok ? view.board.count : 0;
  }

  private v21ActionDef(action: string): ActionDef | null {
    if (!this.isInventoryAction(action)) return null;
    const defs: Record<string, ActionDef> = {
      inspect_inventory: {
        id: "inspect_inventory",
        label: "Inspect satchel and grimoire",
        duration_sec: 4,
        need_deltas: { curiosity: 0.04, quiet: 0.03 },
        reactions_nl: ["Counting what the satchel holds.", "The grimoire remembers every brew."],
      },
      use_item: {
        id: "use_item",
        label: "Use an item",
        duration_sec: 5,
        need_deltas: { curiosity: 0.03, expression: 0.03 },
        reactions_nl: ["A small experiment.", "Letting the item do its work."],
      },
      eat_drink_item: {
        id: "eat_drink_item",
        label: "Eat or drink an item",
        duration_sec: 5,
        need_deltas: {},
        reactions_nl: ["A slow bite and a moment of calm.", "Better than an empty satchel."],
      },
      brew_potion: {
        id: "brew_potion",
        label: "Brew a potion",
        duration_sec: 14,
        need_deltas: { expression: 0.08, curiosity: 0.1 },
        reactions_nl: ["Measuring twice, pouring once.", "The flask warms in my grip."],
      },
      craft_at_station: {
        id: "craft_at_station",
        label: "Craft at a station",
        duration_sec: 12,
        need_deltas: { expression: 0.06, curiosity: 0.06 },
        reactions_nl: ["Small parts, careful hands.", "Something useful takes shape."],
      },
      smith_item: {
        id: "smith_item",
        label: "Forge an item at the smithy",
        duration_sec: 90,
        need_deltas: { expression: 0.1, quiet: 0.05 },
        reactions_nl: ["Heat, hammer, quench, temper. The metal obeys, for now.", "A steady rhythm on the anvil; the dark leans in to watch.", "Sparks fly and the shape appears, slightly smug about it."],
      },
      repair_item: {
        id: "repair_item",
        label: "Repair a forged item",
        duration_sec: 20,
        need_deltas: { expression: 0.05, quiet: 0.05 },
        reactions_nl: ["A little metal and patience brings it back.", "The edge is true again.", "Mended, and ready for work."],
      },
      equip_item: {
        id: "equip_item",
        label: "Equip an item",
        duration_sec: 5,
        need_deltas: { expression: 0.03, quiet: 0.02 },
        reactions_nl: ["A good fit.", "Ready to use."],
      },
      unequip_item: {
        id: "unequip_item",
        label: "Unequip an item",
        duration_sec: 5,
        need_deltas: { quiet: 0.03, expression: 0.02 },
        reactions_nl: ["Back in the satchel.", "A rest for the tool."],
      },
      spar: {
        id: "spar",
        label: "Spar with a practice dummy",
        duration_sec: 25,
        need_deltas: { expression: 0.1, rest: -0.03, quiet: 0.03 },
        reactions_nl: ["A few clean swings in the yard.", "The weapon feels balanced in my grip.", "Training, not fighting."],
      },
      craft_rune: {
        id: "craft_rune",
        label: "Carve a rune at the rune table",
        duration_sec: 30,
        need_deltas: { expression: 0.08, curiosity: 0.08, rest: -0.02 },
        reactions_nl: ["Steady lines into pale stone; the glyph is listening.", "The rune takes its groove and mutters in mineral.", "Dust, a clean cut, and one fewer silence to explain."],
      },
      enchant_item: {
        id: "enchant_item",
        label: "Set a rune into an item",
        duration_sec: 20,
        need_deltas: { expression: 0.06, curiosity: 0.06, rest: -0.02 },
        reactions_nl: ["The rune sinks into the setting.", "A small click as the slot closes.", "Hold the line steady."],
      },
      disenchant_item: {
        id: "disenchant_item",
        label: "Remove a rune from an item",
        duration_sec: 15,
        need_deltas: { quiet: 0.05, curiosity: 0.04 },
        reactions_nl: ["The rune lets go slowly.", "A careful lift from the slot.", "The setting opens again."],
      },
      transfer_rune: {
        id: "transfer_rune",
        label: "Move a rune to another item",
        duration_sec: 25,
        need_deltas: { expression: 0.06, quiet: 0.04, rest: -0.02 },
        reactions_nl: ["From one groove to another.", "The rune travels in my hand.", "A careful swap of homes."],
      },
      place_item_display: {
        id: "place_item_display",
        label: "Place an item on display",
        duration_sec: 4,
        need_deltas: { expression: 0.03, quiet: 0.03 },
        reactions_nl: ["A good spot for it.", "There. Let it be seen."],
      },
      give_item_tik: {
        id: "give_item_tik",
        label: "Give an item to Tik",
        duration_sec: 5,
        need_deltas: { social: 0.08 },
        reactions_nl: ["Tik turns it over with care.", "A small gift for a small friend."],
      },
      scavenge_yard: {
        id: "scavenge_yard",
        label: "Scavenge the scrap and herb yard",
        duration_sec: 10,
        need_deltas: { curiosity: 0.06, expression: 0.04 },
        reactions_nl: ["Something useful among the scraps.", "The yard always keeps a few secrets."],
      },
      use_vending: {
        id: "use_vending",
        label: "Use the vending contraption",
        duration_sec: 6,
        need_deltas: { stimulation: 0.08, curiosity: 0.04 },
        reactions_nl: ["Coins in, something out.", "The machine whirs and decides."],
      },
      shake_vending: {
        id: "shake_vending",
        label: "Shake the vending contraption",
        duration_sec: 6,
        need_deltas: { stimulation: 0.04 },
        reactions_nl: ["A firm nudge. The machine protests.", "Shaking it never fails to rattle something."],
      },
      sell_item: {
        id: "sell_item",
        label: "Sell an item to Echo at the night market",
        duration_sec: 10,
        need_deltas: { social: 0.03, expression: 0.03 },
        reactions_nl: ["Echo turns the piece over and names a price from the dark.", "Embers change hands at the night stall; the lanterns pretend not to count.", "A fair deal under the lanterns, which is a strange place for fair."],
      },
      buy_item: {
        id: "buy_item",
        label: "Buy a material from Echo at the night market",
        duration_sec: 10,
        need_deltas: { curiosity: 0.03, quiet: 0.02 },
        reactions_nl: ["Echo weighs the material and names a price in Embers.", "A small purchase for the workbench and its midnight debts.", "Materials tucked safely in the satchel, next to darker plans."],
      },
    };
    return defs[action] ?? null;
  }

  private parseSlug(value: unknown): string | null {
    const parsed = ItemSlugSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  }

  private validateInventoryParams(action: string, params: Record<string, unknown>): string | null {
    if (!this.inventory.available) return "Inventaris is niet beschikbaar";
    const slug = this.parseSlug(params.item_slug);
    if (action === "use_item" || action === "eat_drink_item" || action === "give_item_tik") {
      if (!slug) return `${action} requires params.item_slug`;
      const item = this.inventory.getCatalogItem(slug);
      if (!item) return `Onbekend item: ${slug}`;
      if (this.inventory.getQuantity(slug, "satchel") <= 0) return `Niet in de tas: ${slug}`;
      if (action === "eat_drink_item" && !["food_drink", "potion_concoction"].includes(item.category)) {
        return `${item.name} is niet om te eten of te drinken`;
      }
      if (action === "use_item" && item.category === "food_drink") {
        return "Gebruik eat_drink_item voor eten en drinken";
      }
      return null;
    }
    if (action === "place_item_display") {
      if (!slug) return "place_item_display requires params.item_slug";
      if (!this.inventory.getCatalogItem(slug)) return `Onbekend item: ${slug}`;
      if (this.inventory.getQuantity(slug, "satchel") <= 0) return `Niet in de tas: ${slug}`;
      const slot = params.storage_slot;
      if (typeof slot !== "string" || !["roost_shelf", "atelier_bench", "world_placed"].includes(slot)) {
        return "place_item_display requires params.storage_slot (roost_shelf | atelier_bench | world_placed)";
      }
      if (!this.worldSpace.canPlace(slot)) return `Geen displayruimte meer op ${slot}`;
      return null;
    }
    if (action === "smith_item") {
      const recipeSlug = typeof params.recipe_slug === "string" ? params.recipe_slug.trim() : "";
      if (!recipeSlug) return "smith_item requires params.recipe_slug";
      const recipe = this.inventory.getSmithRecipe(recipeSlug);
      if (!recipe) return `Unknown smithing recipe: ${recipeSlug}`;
      const level = this.professions.level("smithing");
      if (level < recipe.min_level) return `${recipe.slug} needs smithing level ${recipe.min_level}`;
      const needed: string[] = [];
      for (const entry of recipe.inputs ?? []) {
        for (let i = 0; i < Math.max(1, Math.floor(entry.qty)); i += 1) needed.push(entry.slug);
      }
      if (!this.inventory.hasIngredients(needed)) return "Not enough materials for this recipe";
      return null;
    }
    if (action === "repair_item") {
      if (!slug) return "repair_item requires params.item_slug";
      const recipe = this.inventory.getSmithRecipes().find((r) => r.output_slug === slug || r.slug === slug);
      if (!recipe) return `This item cannot be repaired: ${slug}`;
      if (this.inventory.getQuantity(slug, "satchel") <= 0) return `Not in the satchel: ${slug}`;
      return null;
    }
    if (action === "equip_item") {
      if (!slug) return "equip_item requires params.item_slug";
      const item = this.inventory.getCatalogItem(slug);
      if (!item) return `Unknown item: ${slug}`;
      if (!["weapon", "armor", "tool"].includes(item.item_kind ?? "")) return `${item.name} cannot be equipped`;
      if (this.inventory.getQuantity(slug, "satchel") <= 0) return `Not in the satchel: ${slug}`;
      return null;
    }
    if (action === "unequip_item") {
      if (!slug) return "unequip_item requires params.item_slug";
      return null;
    }
    if (action === "craft_rune") {
      const recipeSlug = typeof params.recipe === "string" ? params.recipe.trim() : typeof params.recipe_slug === "string" ? params.recipe_slug.trim() : "";
      if (!recipeSlug) return "craft_rune requires params.recipe";
      const recipe = this.inventory.getRuneRecipe(recipeSlug);
      if (!recipe) return `Unknown rune recipe: ${recipeSlug}`;
      const level = this.professions.level("runecrafting");
      const minLevel = recipe.tier === 1 ? 1 : recipe.tier === 2 ? 2 : 4;
      if (level < minLevel) return `${recipe.slug} needs runecrafting level ${minLevel}`;
      const needed: string[] = [];
      for (const entry of recipe.inputs ?? []) {
        for (let i = 0; i < Math.max(1, Math.floor(entry.qty)); i += 1) needed.push(entry.slug);
      }
      if (!this.inventory.hasIngredients(needed)) return "Not enough materials to carve this rune";
      return null;
    }
    if (action === "enchant_item") {
      if (!slug) return "enchant_item requires params.item_slug";
      const runeSlug = this.parseSlug(params.rune_slug);
      if (!runeSlug) return "enchant_item requires params.rune_slug";
      const item = this.inventory.getCatalogItem(slug);
      if (!item) return `Unknown item: ${slug}`;
      const rune = this.inventory.getCatalogItem(runeSlug);
      if (!rune || rune.item_kind !== "rune") return `${runeSlug} is not a rune`;
      if (this.inventory.getQuantity(runeSlug, "satchel") <= 0) return `Not in the satchel: ${runeSlug}`;
      if (this.inventory.getQuantity(slug, "satchel") <= 0) return `Not in the satchel: ${slug}`;
      if (!["weapon", "armor", "tool"].includes(item.item_kind ?? "")) return `${item.name} cannot hold a rune`;
      return null;
    }
    if (action === "disenchant_item") {
      if (!slug) return "disenchant_item requires params.item_slug";
      if (this.inventory.getQuantity(slug, "satchel") <= 0) return `Not in the satchel: ${slug}`;
      if (typeof params.slot !== "number" || !Number.isInteger(params.slot) || params.slot < 0 || params.slot > 1) {
        return "disenchant_item requires params.slot (0 or 1)";
      }
      return null;
    }
    if (action === "transfer_rune") {
      const fromSlug = this.parseSlug(params.from_slug);
      const toSlug = this.parseSlug(params.to_slug);
      if (!fromSlug || !toSlug) return "transfer_rune requires params.from_slug and params.to_slug";
      if (fromSlug === toSlug) return "transfer_rune needs two different items";
      if (this.inventory.getQuantity(fromSlug, "satchel") <= 0) return `Not in the satchel: ${fromSlug}`;
      if (this.inventory.getQuantity(toSlug, "satchel") <= 0) return `Not in the satchel: ${toSlug}`;
      if (typeof params.slot !== "number" || !Number.isInteger(params.slot) || params.slot < 0 || params.slot > 1) {
        return "transfer_rune requires params.slot (0 or 1)";
      }
      return null;
    }
    if (action === "brew_potion") {
      const ingredients = params.ingredients;
      if (!Array.isArray(ingredients) || ingredients.length < 2 || ingredients.length > 3) {
        return "brew_potion requires params.ingredients with 2-3 item slugs";
      }
      const slugs: string[] = [];
      for (const value of ingredients) {
        const parsed = this.parseSlug(value);
        if (!parsed) return "brew_potion ingredients must be valid item slugs";
        if (!this.inventory.getCatalogItem(parsed)) return `Onbekend ingrediënt: ${parsed}`;
        slugs.push(parsed);
      }
      if (params.station !== undefined && !CraftingStationSchema.safeParse(params.station).success) {
        return "brew_potion params.station must be a crafting station";
      }
      if (!this.inventory.hasIngredients(slugs)) return "Niet genoeg ingrediënten in de tas";
      return null;
    }
    if (action === "craft_at_station") {
      const station = CraftingStationSchema.safeParse(params.station);
      if (!station.success) return "craft_at_station requires params.station";
      const ingredients = params.ingredients;
      if (!Array.isArray(ingredients) || ingredients.length < 1 || ingredients.length > 3) {
        return "craft_at_station requires params.ingredients with 1-3 item slugs";
      }
      const slugs: string[] = [];
      for (const value of ingredients) {
        const parsed = this.parseSlug(value);
        if (!parsed) return "craft_at_station ingredients must be valid item slugs";
        if (!this.inventory.getCatalogItem(parsed)) return `Onbekend ingrediënt: ${parsed}`;
        slugs.push(parsed);
      }
      if (!this.inventory.hasIngredients(slugs)) return "Niet genoeg ingrediënten in de tas";
      return null;
    }
    if (action === "sell_item" || action === "buy_item") {
      if (!this.echoIsOpen()) return "Echo only trades at the night market after dark.";
      if (!slug) return `${action} requires params.item_slug`;
      const item = this.inventory.getCatalogItem(slug);
      if (!item) return `Unknown item: ${slug}`;
      if (action === "sell_item") {
        if (!["potion", "weapon", "armor", "tool", "rune"].includes(item.item_kind ?? "")) {
          return "Echo only buys crafted goods";
        }
        if (this.inventory.getQuantity(slug, "satchel") <= 0) return `Not in the satchel: ${slug}`;
      } else if (item.item_kind !== "material" || item.category !== "ingredient") {
        return "Echo only sells raw materials";
      }
      return null;
    }
    return null;
  }

  private hasEffectModifiers(modifiers: EffectModifiers): boolean {
    if (modifiers.need_deltas && Object.keys(modifiers.need_deltas).length > 0) return true;
    return [modifiers.mood_delta, modifiers.energy_delta, modifiers.creativity_boost, modifiers.focus_boost].some(
      (value) => typeof value === "number" && Math.abs(value) > 0.0001,
    );
  }

  private applyEffectModifiers(modifiers: EffectModifiers, factor = 1): void {
    const deltas: Partial<Record<NeedKey, number>> = {};
    for (const [key, value] of Object.entries(modifiers.need_deltas ?? {})) {
      if ((NEED_KEYS as readonly string[]).includes(key) && typeof value === "number" && Number.isFinite(value)) {
        deltas[key as NeedKey] = value * factor;
      }
    }
    this.needs = applyNeedDeltas(this.needs, deltas);
    const moodDelta = modifiers.mood_delta ?? 0;
    const creative = (modifiers.creativity_boost ?? 0) + (modifiers.focus_boost ?? 0);
    this.recentEventBonus = clamp(
      this.recentEventBonus + moodDelta * factor + creative * 0.05 * factor,
      -0.2,
      0.25,
    );
    if (typeof modifiers.energy_delta === "number" && Number.isFinite(modifiers.energy_delta)) {
      this.needs = applyNeedDeltas(this.needs, { rest: modifiers.energy_delta * factor * 0.5 });
    }
  }

  private startItemEffect(
    item: ItemCatalogEntry,
    modifiers: EffectModifiers,
    minutes: number,
    nowIso: string,
  ): ActiveEffect | null {
    const scale = Math.max(0.1, this.time.needDecayScaleFor(this.sleeping));
    const durationMs = Math.max(5000, (minutes * 60_000) / scale);
    const startedAt = nowIso;
    const expiresAt = isoFromMs(this.simNowMs + durationMs);
    const visual = visualFxForItem(item);
    const effect = this.inventory.startEffect({
      effect_key: `item_${item.slug}`.slice(0, 80),
      source_item_slug: item.slug,
      label: `Effect: ${item.name}`.slice(0, 120),
      modifiers,
      visual_fx: visual,
      started_at: startedAt,
      expires_at: expiresAt,
    });
    if (!effect) return null;
    this.emit("effect_started", {
      effect_key: effect.effect_key,
      source_item_slug: effect.source_item_slug,
      label: effect.label,
      visual_fx: effect.visual_fx,
      started_at: effect.started_at,
      expires_at: effect.expires_at,
    });
    return effect;
  }

  private emitInventoryUpdated(
    reason: "acquired" | "consumed" | "brewed" | "crafted" | "placed" | "gifted",
    slug: string,
    quantity: number,
    storageSlot: StorageSlot,
    source: InventorySource | null,
  ): void {
    this.emit("inventory_updated", {
      reason,
      item_slug: slug,
      quantity,
      storage_slot: storageSlot,
      source,
    });
  }

  private tickActiveEffects(deltaSeconds: number): void {
    if (!this.inventory.available) return;
    const now = this.isoNow();
    const effects = this.inventory.listActiveEffects(now);
    if (effects.length === 0) return;
    if (!this.sleeping) {
      const factor = Math.max(0, deltaSeconds * 0.0002);
      for (const effect of effects) {
        if (factor <= 0) continue;
        const mods = effect.modifiers;
        const deltas: Partial<Record<NeedKey, number>> = {};
        for (const [key, value] of Object.entries(mods.need_deltas ?? {})) {
          if ((NEED_KEYS as readonly string[]).includes(key) && typeof value === "number") {
            deltas[key as NeedKey] = value * factor;
          }
        }
        this.needs = applyNeedDeltas(this.needs, deltas);
        if (typeof mods.mood_delta === "number") {
          this.recentEventBonus = clamp(this.recentEventBonus + mods.mood_delta * factor * 2, -0.2, 0.25);
        }
      }
    }
    this.inventory.pruneExpiredEffects(now);
  }

  private emitWorldTick(): void {
    const companion = this.companion.getState();
    const weather = this.currentWeather();
    this.emit("world_tick", {
      alder: {
        position: { ...this.position },
        location_id: canonicalLocationId(this.location),
        room_id: this.interior ? canonicalRoomId(this.interior.building_id) : null,
        action: this.currentAction,
        speech: this.speech,
        sleeping: this.sleeping,
      },
      tik: {
        position: { ...companion.position },
        location_id: canonicalLocationId(companion.location),
        mode: companion.mode,
      },
      time: {
        world_day: this.day,
        world_minute: this.minute,
        clock: formatClock(this.minute),
        phase: this.sleeping ? "sleep" : "active",
      },
      weather: {
        weather: weather.label,
        weather_kind: weather.kind,
        weather_prev: weather.prevKind,
        weather_blend: weather.blend,
        temperature_c: weather.temperatureC,
        mood_modifier: this.weatherMod,
      },
    });
  }

  /** Hoge-frequentie positie-update voor vloeiende weergave van Alder en Tik (6-7 Hz). */
  private emitActorPositions(): void {
    const companion = this.companion.getState();
    const roomId = this.interior ? canonicalRoomId(this.interior.building_id) : null;
    const alderPosition = this.interior
      ? { x: round3(this.interior.x), y: 0, z: round3(this.interior.z) }
      : { x: round3(this.position.x), y: round3(this.position.y), z: round3(this.position.z) };
    this.emit("actor_positions", {
      sequence: ++this.actorPositionsSeq,
      alder: {
        position: alderPosition,
        yaw: round3(this.alderYaw),
        location_id: canonicalLocationId(this.location),
        room_id: roomId,
        action: this.currentAction,
        interaction_action:
          this.active && typeof this.active.move.params?.interaction === "string"
            ? this.active.move.params.interaction
            : null,
        moving: Boolean(this.walking || this.interiorWalk),
        interior: this.interior
          ? {
              building_id: this.interior.building_id,
              room_id: roomId,
              x: round3(this.interior.x),
              z: round3(this.interior.z),
            }
          : null,
      },
      tik: {
        position: {
          x: round3(companion.position.x),
          y: round3(companion.position.y),
          z: round3(companion.position.z),
        },
        yaw: round3(this.companion.getYaw()),
        location_id: canonicalLocationId(companion.location),
        mode: companion.mode,
        moving: this.companion.isMoving(),
      },
    });
  }

  /** Publieke momentopname van beide acteurs (voor tests/diagnose). */
  getActorPositions(): {
    alder: { x: number; y: number; z: number; yaw: number; room_id: string | null };
    tik: { x: number; y: number; z: number; yaw: number; mode: string; moving: boolean };
  } {
    const companion = this.companion.getState();
    const pos = this.interior
      ? { x: this.interior.x, y: 0, z: this.interior.z }
      : { x: this.position.x, y: this.position.y, z: this.position.z };
    return {
      alder: {
        ...pos,
        yaw: this.alderYaw,
        room_id: this.interior ? canonicalRoomId(this.interior.building_id) : null,
      },
      tik: {
        ...companion.position,
        yaw: this.companion.getYaw(),
        mode: companion.mode,
        moving: this.companion.isMoving(),
      },
    };
  }

  private emitBrainMriTick(): void {
    try {
      const at = this.isoNow();
      const payload = buildBrainMri(this.store, this.getNow(at), at);
      this.emit("brain_mri_tick", brainMriTickFromPayload(payload, payload.callout.source));
    } catch {
      // Een MRI-tick mag de simulatie nooit breken.
    }
  }

  private giveCompanionGift(): { item_name: string; item_slug: string; found_location: string; gifted_at: string } | null {
    if (!this.inventory.available) return null;
    const at = this.isoNow();
    const index = Math.floor(this.companionGiftSim.next() * TRINKET_SLUGS.length) % TRINKET_SLUGS.length;
    const slug = TRINKET_SLUGS[index] ?? TRINKET_SLUGS[0];
    const added = this.inventory.addItem({
      slug,
      quantity: 1,
      storage_slot: "satchel",
      source: "tik_gift",
      source_note: "A little gift from Tik",
      day: this.day,
      nowIso: at,
    });
    if (!added) return null;
    const foundLocation = canonicalLocationId(this.companion.getState().location);
    this.repo.recordCompanionGift({
      item_name: added.item.name,
      found_location: foundLocation,
      gifted_at: at,
      alder_reaction: null,
    });
    const data = {
      item_name: added.item.name,
      item_slug: slug,
      found_location: foundLocation,
      gifted_at: at,
    };
    this.emit("companion_gift", data);
    this.emitInventoryUpdated("gifted", slug, 1, "satchel", "tik_gift");
    return data;
  }

  forceCompanionGift(): { item_name: string; item_slug: string; found_location: string; gifted_at: string } | null {
    return this.giveCompanionGift();
  }

  private maybeCompanionGift(): void {
    if (this.sleeping || !this.inventory.available) return;
    const scale = this.time.needDecayScaleFor(false);
    const worldMinutesPerTick = (scale * this.tickMs) / 60_000;
    const probability = Math.min(1, (0.35 * worldMinutesPerTick) / 60);
    if (this.companionGiftSim.next() < probability) this.giveCompanionGift();
  }

  /**
   * Rare nightly side quest: fires once on its world day during the active night, at the fixed
   * quest minute. Leaves one action log line, one episodic memory and one neutral world event.
   */
  private maybeRunNightQuest(): void {
    if (this.sleeping || this.nightQuestDoneDay === this.day) return;
    const quest = nightQuestForDay(this.day);
    if (!quest) return;
    if (this.minute < quest.minute) return;
    this.nightQuestDoneDay = this.day;
    this.store.setKv(NIGHT_QUEST_DONE_KV, String(this.day));
    const nowIso = this.isoNow();
    const meta = {
      type: "night_side_quest",
      quest_id: quest.id,
      title: quest.label,
      location_id: quest.location_id,
      world_day: this.day,
      world_minute: Math.round(this.minute),
    };
    this.store.insertActionLog({
      world_day: this.day,
      world_minute: this.minute,
      action_type: "night_side_quest",
      target_location: quest.location_id,
      payload_json: JSON.stringify(meta),
      reason_why: quest.label,
      speech: null,
      decision_source: "fallback",
      created_at: nowIso,
    });
    this.memoryManager.add({
      text: quest.memory,
      kind: "episodic",
      partition: "episodic",
      strength: 0.6,
      created_day: this.day,
      created_at: nowIso,
      meta_json: JSON.stringify(meta),
    });
    this.thought = quest.thought;
    this.rememberThought(quest.thought);
    this.recordWorldEvent("night_side_quest", quest.event_text);
  }

  private visitorGiftSlug(payload: Record<string, unknown>, note: string): string {
    const direct = this.parseSlug(payload.item_slug);
    if (direct && this.inventory.getCatalogItem(direct)) return direct;
    const text = `${typeof payload.item_nl === "string" ? payload.item_nl : ""} ${note}`.toLowerCase();
    const matches: Array<[RegExp, string]> = [
      [/parchment|perkament|runen|glyf|rune|glyph|papier/, "parchment_paper"],
      [/feather|veer/, "stray_feather"],
      [/bead|kraal/, "glass_bead"],
      [/button|knoop/, "brass_button"],
      [/ticket|kaartje|bewijs/, "old_ticket"],
      [/tea|thee/, "herbal_tea"],
      [/sweet|snoep/, "sour_sweets"],
      [/pastry|gebak|honing/, "honey_pastry"],
      [/elixir|elixer/, "moon_elixir"],
      [/moss|mos/, "moss"],
      [/ink|inkt/, "ink"],
      [/stone|steen/, "strange_stone"],
      [/mushroom|paddenstoel/, "moon_cap_mushroom"],
      [/leaf|blad/, "dried_leaf"],
      [/wire|draad/, "copper_wire"],
      [/glass|glas/, "glass_shard"],
      [/dew|dauw/, "night_dew"],
      [/powder|poeder/, "glow_powder"],
    ];
    for (const [pattern, slug] of matches) {
      if (pattern.test(text)) return slug;
    }
    return "parchment_paper";
  }

  private applyV21Action(move: PlannedMove, nowIso: string, extras: Record<string, unknown>): string | null {
    if (!this.inventory.available) return null;
    const action = move.action;
    const params = move.params ?? {};
    if (action === "sell_item" || action === "buy_item") {
      if (!this.echoIsOpen()) {
        this.thought = "Echo only trades at the night market after dark.";
        extras.profession_skip = true;
        return this.thought;
      }
      const slug = this.parseSlug(params.item_slug);
      if (!slug) {
        extras.profession_skip = true;
        return null;
      }
      const qtyRaw = typeof params.quantity === "number" ? params.quantity : 1;
      const quantity = Math.max(1, Math.floor(qtyRaw));
      const tradeLevel = this.professions.level("trading");
      const name = this.inventory.getCatalogItem(slug)?.name ?? slug;
      if (action === "sell_item") {
        const result = this.economy.sellItem({ item_slug: slug, quantity, day: this.day, nowIso, tradeLevel });
        if (!result.ok) {
          this.thought = result.message;
          extras.profession_skip = true;
          extras.economy_error = result.error;
          return result.message;
        }
        for (const entry of result.entries) {
          this.emit("economy_updated", {
            balance: entry.balance_after,
            delta: entry.amount,
            kind: entry.kind,
            item_slug: entry.item_slug,
          });
        }
        this.emitInventoryUpdated("consumed", slug, result.quantity, "satchel", null);
        extras.economy_kind = "sale";
        extras.item_slug = slug;
        extras.quantity = result.quantity;
        extras.unit_prices = result.unit_prices;
        extras.payout = result.payout;
        extras.fee = result.fee;
        extras.balance = result.balance;
        extras.in_demand = result.demand;
        extras.echo = result.echo;
        extras.profession_xp_override = result.demand ? 6 : 3;
        return `Sold ${result.quantity} x ${name} to Echo for ${result.payout} Embers.`;
      }
      const result = this.economy.buyItem({ item_slug: slug, quantity, day: this.day, nowIso, tradeLevel });
      if (!result.ok) {
        this.thought = result.message;
        extras.profession_skip = true;
        extras.economy_error = result.error;
        return result.message;
      }
      for (const entry of result.entries) {
        this.emit("economy_updated", {
          balance: entry.balance_after,
          delta: entry.amount,
          kind: entry.kind,
          item_slug: entry.item_slug,
        });
      }
      this.emitInventoryUpdated("acquired", slug, result.quantity, "satchel", "scavenged");
      extras.economy_kind = "purchase";
      extras.item_slug = slug;
      extras.quantity = result.quantity;
      extras.unit_prices = [result.unit_price];
      extras.total = result.total;
      extras.balance = result.balance;
      extras.echo = result.echo;
      extras.profession_xp_override = 3;
      return `Bought ${result.quantity} x ${name} from Echo for ${result.total} Embers.`;
    }
    if (action === "inspect_inventory") {
      const snap = this.inventory.listInventory(nowIso);
      const count = snap.satchel.reduce((sum, row) => sum + row.quantity, 0);
      extras.inventory_item_count = count;
      extras.known_recipes_count = snap.known_recipes_count;
      return `The satchel holds ${count} item${count === 1 ? "" : "s"} and ${snap.known_recipes_count} known recipe${snap.known_recipes_count === 1 ? "" : "s"}.`;
    }
    if (action === "use_item" || action === "eat_drink_item") {
      const slug = this.parseSlug(params.item_slug);
      if (!slug) return null;
      const item = this.inventory.getCatalogItem(slug);
      if (!item) return null;
      if (!this.inventory.removeQuantity(slug, 1, "satchel")) return null;
      this.emitInventoryUpdated("consumed", slug, 1, "satchel", null);
      const modifiers: EffectModifiers = this.hasEffectModifiers(item.effects)
        ? item.effects
        : { need_deltas: { curiosity: 0.08, quiet: 0.04 }, mood_delta: 0.03 };
      const isEat = action === "eat_drink_item";
      this.applyEffectModifiers(modifiers, isEat ? 0.8 : 0.6);
      const minutes = item.category === "potion_concoction" ? 45 : item.category === "food_drink" ? 20 : 30;
      this.startItemEffect(item, modifiers, minutes, nowIso);
      extras.used_item_slug = slug;
      if (!isEat && slug === "parchment_paper") {
        const glyphMotifs = [
          "a tide-run of three hooked glyphs",
          "a spiral ward for quiet sleep",
          "a hinged rune that opens like a door",
          "a rain-count of seven small strokes",
          "a lantern sigil with a moth at its centre",
          "a knot of river-runes around an owl feather",
          "a compass glyph pointing at no fixed north",
        ];
        const recentDrawings = this.store.listArtifacts({ kind: "drawing", limit: 12 });
        const usedMotifs = recentDrawings.map((artifact) => artifact.title.replace(/^(Rune sheet|Sketch|Schets):\s*/i, "").toLowerCase());
        for (const motif of glyphMotifs) {
          const recentList = usedMotifs.filter((title) => title.includes(motif.toLowerCase()));
          if (recentList.length === 0) {
            usedMotifs.push(motif.toLowerCase());
          }
        }
        const fresh = glyphMotifs.filter((motif) => !recentDrawings.some((artifact) => artifact.title.toLowerCase().includes(motif.toLowerCase())));
        const pool = fresh.length > 0 ? fresh : glyphMotifs;
        const motif = pool[stableHash([this.day, Math.round(this.minute), this.ticks, "parchment"]) % pool.length]!;
        const avoidMotifs = recentDrawings
          .map((artifact) => {
            try {
              const parsed = JSON.parse(artifact.content) as { motif?: unknown };
              return typeof parsed.motif === "string" ? parsed.motif : artifact.title;
            } catch {
              return artifact.title;
            }
          })
          .slice(0, 10);
        const draft = createArtifactDraft("drawing", {
          seed: seedForArtifact([this.day, Math.round(this.minute * 100), this.ticks, "parchment_paper"]),
          palette: this.config.town.palette,
          params: { motif, provenance_at: new Date(this.simNowMs).toISOString() },
          thought: this.thought,
          speech: null,
          avoidMotifs,
        });
        const artifact = this.store.insertArtifact({
          kind: draft.kind,
          title: `Rune sheet: ${motif}`,
          content: draft.content,
          world_day: this.day,
          created_at: nowIso,
        });
        extras.artifact_id = artifact.id;
        extras.artifact_kind = artifact.kind;
        extras.glyph_motif = motif;
        this.emit("artifact", { artifact });
        if (this.repo.available) {
          const wall = this.repo.assignWallSlot(artifact.id);
          extras.wall_slot = wall.wall_slot;
          extras.archived_to_ruins = wall.archived_to_ruins;
          this.emit("wall_art_updated", {
            artifact_id: artifact.id,
            wall_slot: wall.wall_slot,
            title: artifact.title,
            image_url: null,
            archived_to_ruins: wall.archived_to_ruins,
          });
          this.recordWorldEvent("new_art", "A new drawing was hung on the archive wall.", "new_art");
        }
        const lines = [
          `I ink ${motif} onto the parchment and study the lines.`,
          `The parchment takes ${motif}; the runes sit still and wait.`,
          `Ink on parchment: I copy ${motif} and check the spacing.`,
          `I turn the parchment into a glyph study: ${motif}.`,
        ];
        const line = pickReaction(lines, [this.day, Math.round(this.minute), this.ticks, "parchment_use"]);
        const unused = this.uniqueSpeech(line);
        return unused ?? line;
      }
      return isEat ? `Alder takes ${item.name}.` : `Alder uses ${item.name}.`;
    }
    if (action === "smith_item") {
      const recipeSlug = typeof params.recipe_slug === "string" ? params.recipe_slug.trim() : "";
      const limit = this.inventory.checkCraftLimit("craft", this.day);
      if (limit.limit_code) {
        const message = limit.message ?? "I have made enough new things for today.";
        extras.limit_hit = limit.limit_code;
        extras.limit_message = message;
        extras.crafting_limits = limit;
        this.thought = message;
        return message;
      }
      const level = this.professions.level("smithing");
      const result = this.inventory.smithAtForge({
        recipe_slug: recipeSlug,
        day: this.day,
        nowIso,
        seed: stableHash([this.day, Math.round(this.minute * 100), this.ticks, "smith", recipeSlug]),
        level,
        bonuses: {
          qualityShift: this.professions.bonus("smithing", "quality_shift_per_level"),
          successChance: this.professions.bonus("smithing", "success_chance_per_level") * 0.5,
        },
      });
      if (!result) return "The forge will not take this piece today.";
      const counts = new Map<string, number>();
      for (const slug of result.consumed) counts.set(slug, (counts.get(slug) ?? 0) + 1);
      for (const [slug, quantity] of counts) this.emitInventoryUpdated("consumed", slug, quantity, "satchel", null);
      extras.smith_success = result.success;
      extras.smith_item_exists = result.item_exists;
      extras.smith_downgraded = result.downgraded;
      extras.smith_failure_kind = result.failure_kind;
      extras.smith_quality = result.quality;
      extras.smith_recipe_slug = result.recipe.slug;
      extras.smith_durability = result.durability;
      extras.smith_max_durability = result.max_durability;
      extras.smith_stats = result.stats;
      extras.smith_enchant_slots = result.enchant_slots;
      extras.result_item_slug = result.output_slug ?? result.byproduct_slug ?? null;
      extras.result_item_name = result.name;
      extras.byproduct_slug = result.byproduct_slug;
      extras.refunded_materials = result.refunded;
      extras.profession_xp_override = result.xp;
      if (result.item_exists && result.output_slug) {
        this.emitInventoryUpdated("crafted", result.output_slug, 1, "satchel", "crafted");
        return result.downgraded
          ? `Forged ${result.name}, but the quality slipped (${result.quality}).`
          : `Forged ${result.name} (${result.quality}).`;
      }
      if (result.byproduct_slug) this.emitInventoryUpdated("crafted", result.byproduct_slug, 1, "satchel", "crafted");
      return result.failure_kind === "lost_materials"
        ? "The forge ruins the piece; half the materials are lost."
        : "The metal bends wrong; a piece of scrap is left.";
    }
    if (action === "repair_item") {
      const slug = this.parseSlug(params.item_slug);
      if (!slug) return "Which item should I repair?";
      const repaired = this.inventory.repairItem({ item_slug: slug, day: this.day, nowIso });
      if (!repaired) return "Repair. It needs a material and a worn item.";
      this.emitInventoryUpdated("consumed", repaired.material_slug, 1, "satchel", null);
      this.emitInventoryUpdated("crafted", repaired.item_slug, 1, "satchel", "crafted");
      extras.repair_item_slug = repaired.item_slug;
      extras.repair_material_slug = repaired.material_slug;
      extras.repair_durability_before = repaired.durability_before;
      extras.repair_durability_after = repaired.durability_after;
      extras.repair_max_durability = repaired.max_durability;
      return `Repaired ${repaired.name} to ${repaired.durability_after}/${repaired.max_durability}.`;
    }
    if (action === "equip_item") {
      const slug = this.parseSlug(params.item_slug);
      if (!slug) return "Which item should I equip?";
      const equipped = this.inventory.equipItem({ item_slug: slug, day: this.day, nowIso });
      if (!equipped || !equipped.equipped_slot) return "That item cannot be equipped right now.";
      extras.equipped_slot = equipped.equipped_slot;
      extras.equipped_item_slug = equipped.item_slug;
      extras.equipped_stats = this.inventory.equippedStats();
      this.refreshRuneStepBonus();
      return `Equipped ${equipped.item.name} (${equipped.equipped_slot}).`;
    }
    if (action === "unequip_item") {
      const slug = typeof params.item_slug === "string" ? this.parseSlug(params.item_slug) : null;
      const slot = typeof params.slot === "string" ? params.slot : undefined;
      const removed = this.inventory.unequipItem({ item_slug: slug ?? undefined, slot, nowIso });
      if (!removed) return "Nothing equipped there.";
      extras.unequipped_item_slug = removed.item_slug;
      extras.equipped_stats = this.inventory.equippedStats();
      this.refreshRuneStepBonus();
      return `Put ${removed.item.name} back in the satchel.`;
    }
    if (action === "spar") {
      const stats = this.inventory.equippedStats();
      const equipped = this.inventory.equippedItems();
      const weapon = equipped.find((i) => i.equipped_slot === "weapon" && (i.durability === null || (i.durability ?? 0) > 0));
      const armor = equipped.find((i) => i.equipped_slot === "armor" && (i.durability === null || (i.durability ?? 0) > 0));
      const damage = Math.max(1, Math.round(3 + (stats.damage ?? 0) * 0.5));
      const wardScale = armor ? this.inventory.runeEffectScale("armor_protection") : 0;
      const wardBonus = wardScale > 0 ? Math.max(1, Math.round(wardScale)) : 0;
      const protection = Math.max(0, Math.round(stats.protection ?? 0) + wardBonus);
      const harm = Math.max(0, 2 - Math.round(protection * 0.4));
      extras.spar_ward_bonus = wardBonus;
      extras.spar_damage = damage;
      extras.spar_protection = protection;
      extras.spar_harm = harm;
      extras.spar_weapon_slug = weapon?.item_slug ?? null;
      extras.spar_armor_slug = armor?.item_slug ?? null;
      return damage > 4
        ? `A strong swing with ${weapon?.item.name ?? "bare claws"}; the dummy rocks back.`
        : "A few practice swings at the dummy.";
    }
    if (action === "brew_potion") {
      const rawIngredients = Array.isArray(params.ingredients) ? params.ingredients : [];
      const ingredients: string[] = [];
      for (const entry of rawIngredients) {
        const slug = this.parseSlug(entry);
        if (!slug) return null;
        ingredients.push(slug);
      }
      const station = this.inventoryStationFor(action, params) ?? "atelier";
      const limit = this.inventory.checkCraftLimit("brew", this.day);
      if (limit.limit_code) {
        const message = limit.message ?? "I have brewed enough for today.";
        extras.limit_hit = limit.limit_code;
        extras.limit_message = message;
        extras.crafting_limits = limit;
        this.thought = message;
        return message;
      }
      const alchemyLevel = this.professions.level("alchemy");
      const result = this.inventory.brewPotion({
        ingredients,
        station,
        day: this.day,
        nowIso,
        seed: stableHash([this.day, Math.round(this.minute * 100), this.ticks, "brew"]),
        alchemyLevel,
        bonuses: {
          successChance:
            this.professions.bonus("alchemy", "success_chance_per_level") +
            0.1 * this.inventory.runeEffectScale("alchemy_success"),
          qualityShift: this.professions.bonus("alchemy", "quality_shift_per_level"),
          byproductChance: this.professions.bonus("alchemy", "byproduct_chance_per_level"),
        },
      });
      if (!result) return "The mixture refuses to settle.";
      const counts = new Map<string, number>();
      for (const slug of ingredients) counts.set(slug, (counts.get(slug) ?? 0) + 1);
      for (const [slug, quantity] of counts) this.emitInventoryUpdated("consumed", slug, quantity, "satchel", null);
      extras.brew_success = result.success;
      extras.brew_quality = result.quality;
      extras.brew_output_kind = result.output_kind;
      extras.brew_miss_slug = result.miss_slug;
      extras.brew_byproduct_slug = result.byproduct_slug;
      extras.brew_effect_key = result.effect_key;
      extras.brew_duration_minutes = result.duration_minutes;
      if (result.success && result.recipe) {
        this.emitInventoryUpdated("brewed", result.recipe.result_item_slug, 1, "satchel", "brewed");
        extras.recipe_id = result.recipe.id;
        extras.result_item_slug = result.recipe.result_item_slug;
        extras.result_item_name = result.name;
        extras.newly_discovered = result.newly_discovered;
        if (result.byproduct_slug) {
          this.emitInventoryUpdated("brewed", result.byproduct_slug, 1, "satchel", "brewed");
        }
        return result.newly_discovered ? `A new recipe: ${result.name}.` : `Brewed ${result.name} again.`;
      }
      const missSlug = result.miss_slug ?? result.byproduct_slug ?? result.catalog_item?.slug ?? "soot_puff";
      this.emitInventoryUpdated("brewed", missSlug, 1, "satchel", "brewed");
      extras.result_item_slug = missSlug;
      extras.result_item_name = result.name;
      extras.newly_discovered = false;
      return result.output_kind === "miss"
        ? `The brew fizzles into ${result.name}.`
        : `The brew fails, but leaves ${result.name}.`;
    }
    if (action === "craft_at_station") {
      const station = this.inventoryStationFor(action, params);
      if (!station) return null;
      const rawIngredients = Array.isArray(params.ingredients) ? params.ingredients : [];
      const ingredients: string[] = [];
      for (const entry of rawIngredients) {
        const slug = this.parseSlug(entry);
        if (!slug) return null;
        ingredients.push(slug);
      }
      const limit = this.inventory.checkCraftLimit("craft", this.day);
      if (limit.limit_code) {
        const message = limit.message ?? "I have made enough new things for today.";
        extras.limit_hit = limit.limit_code;
        extras.limit_message = message;
        extras.crafting_limits = limit;
        this.thought = message;
        return message;
      }
      const result = this.inventory.craftAtStation({ station, ingredients, day: this.day, nowIso });
      if (!result) return "The parts do not fit together yet.";
      const counts = new Map<string, number>();
      for (const slug of ingredients) counts.set(slug, (counts.get(slug) ?? 0) + 1);
      for (const [slug, quantity] of counts) this.emitInventoryUpdated("consumed", slug, quantity, "satchel", null);
      const resultSlug = result.recipe?.result_item_slug ?? result.catalog_item?.slug ?? null;
      if (!resultSlug) return "The parts do not fit together yet.";
      this.emitInventoryUpdated("crafted", resultSlug, 1, "satchel", "crafted");
      extras.recipe_id = result.recipe?.id ?? 0;
      extras.result_item_slug = resultSlug;
      extras.result_item_name = result.name;
      return `Crafted ${result.name}.`;
    }
    if (action === "craft_rune") {
      const recipeSlug = typeof params.recipe === "string" ? params.recipe.trim() : typeof params.recipe_slug === "string" ? params.recipe_slug.trim() : "";
      const limit = this.inventory.checkCraftLimit("craft", this.day);
      if (limit.limit_code) {
        const message = limit.message ?? "I have made enough new things for today.";
        extras.limit_hit = limit.limit_code;
        extras.limit_message = message;
        extras.crafting_limits = limit;
        this.thought = message;
        return message;
      }
      const level = this.professions.level("runecrafting");
      const result = this.inventory.craftRune({ recipe_slug: recipeSlug, day: this.day, nowIso, level });
      if (!result) return "The rune will not take shape today.";
      const counts = new Map<string, number>();
      for (const slug of result.consumed) counts.set(slug, (counts.get(slug) ?? 0) + 1);
      for (const [slug, quantity] of counts) this.emitInventoryUpdated("consumed", slug, quantity, "satchel", null);
      this.emitInventoryUpdated("crafted", result.output_slug, 1, "satchel", "crafted");
      extras.result_item_slug = result.output_slug;
      extras.result_item_name = result.name;
      extras.result_item_quality = "common";
      extras.newly_discovered = true;
      extras.profession_xp_override = 8;
      return `Carved ${result.name}.`;
    }
    if (action === "enchant_item") {
      const slug = this.parseSlug(params.item_slug);
      const runeSlug = this.parseSlug(params.rune_slug);
      if (!slug || !runeSlug) return "Which item and rune should I use?";
      const slot = typeof params.slot === "number" ? params.slot : undefined;
      const level = this.professions.level("runecrafting");
      const result = this.inventory.enchantItem({
        item_slug: slug,
        rune_slug: runeSlug as never,
        slot,
        day: this.day,
        nowIso,
        seed: stableHash([this.day, Math.round(this.minute * 100), this.ticks, "enchant", slug, runeSlug]),
        level,
        bonuses: {
          stability: level >= 5 ? 0.05 : 0,
        },
      });
      if (!result) return "The rune will not fit there.";
      this.emitInventoryUpdated("consumed", runeSlug, 1, "satchel", null);
      this.emitInventoryUpdated("crafted", slug, 1, "satchel", "crafted");
      extras.enchant_outcome = result.outcome.kind;
      extras.enchant_stable = result.outcome.stable;
      extras.enchant_effect_scale = result.outcome.effect_scale;
      extras.enchant_tier = result.outcome.tier;
      extras.enchant_slot = result.slot;
      extras.enchant_durability_loss = result.outcome.durability_loss;
      extras.enchantments = result.enchantments;
      extras.result_item_slug = slug;
      extras.result_item_name = result.name;
      extras.profession_xp_override = result.outcome.kind === "stable" || result.outcome.kind === "weak" ? 8 : 1;
      this.refreshRuneStepBonus();
      if (result.outcome.kind === "weak") return `The rune sticks halfway: ${result.name} glows weakly.`;
      if (result.outcome.kind === "discharge") return `The rune flashes and goes dark on ${result.name}.`;
      if (result.outcome.kind === "break") return `The rune cracks on ${result.name}.`;
      return `Set ${runeSlug} into ${result.name}.`;
    }
    if (action === "disenchant_item") {
      const slug = this.parseSlug(params.item_slug);
      const slot = typeof params.slot === "number" ? params.slot : -1;
      if (!slug || slot < 0) return "Which rune should I remove?";
      const result = this.inventory.disenchantItem({
        item_slug: slug,
        slot,
        day: this.day,
        nowIso,
        seed: stableHash([this.day, Math.round(this.minute * 100), this.ticks, "disenchant", slug, slot]),
      });
      if (!result) return "There is no rune in that slot.";
      this.emitInventoryUpdated("crafted", slug, 1, "satchel", "crafted");
      this.emitInventoryUpdated("acquired", result.returned_slug, 1, "satchel", "crafted");
      extras.disenchant_outcome = result.outcome;
      extras.disenchant_rune_slug = result.rune_slug;
      extras.disenchant_returned_slug = result.returned_slug;
      extras.enchantments = result.enchantments;
      extras.profession_xp_override = 4;
      this.refreshRuneStepBonus();
      return result.outcome === "rune_returned"
        ? `Removed ${result.rune_slug} intact.`
        : `The rune crumbles into rune dust.`;
    }
    if (action === "transfer_rune") {
      const fromSlug = this.parseSlug(params.from_slug);
      const toSlug = this.parseSlug(params.to_slug);
      const slot = typeof params.slot === "number" ? params.slot : -1;
      if (!fromSlug || !toSlug || slot < 0) return "Which rune should move where?";
      const result = this.inventory.transferRune({
        from_slug: fromSlug,
        to_slug: toSlug,
        slot,
        day: this.day,
        nowIso,
        seed: stableHash([this.day, Math.round(this.minute * 100), this.ticks, "transfer", fromSlug, toSlug, slot]),
        level: this.professions.level("runecrafting"),
        bonuses: { stability: this.professions.level("runecrafting") >= 5 ? 0.05 : 0 },
      });
      if (!result) return "The rune will not move there.";
      extras.transfer_outcome = result.result.kind === "transferred" ? "transferred" : "lost";
      extras.transfer_rune_slug = result.rune_slug;
      extras.transfer_from_slug = fromSlug;
      extras.transfer_to_slug = toSlug;
      extras.transfer_target_enchantments = result.target_enchantments;
      extras.profession_xp_override = result.result.kind === "transferred" ? 8 : 1;
      this.refreshRuneStepBonus();
      return result.result.kind === "transferred"
        ? `Moved ${result.rune_slug} to the other item.`
        : `The rune is lost in the move.`;
    }
    if (action === "place_item_display") {
      const slug = this.parseSlug(params.item_slug);
      const slot = params.storage_slot;
      if (!slug || typeof slot !== "string" || !["roost_shelf", "atelier_bench", "world_placed"].includes(slot)) {
        return null;
      }
      const targetSlot = slot as "roost_shelf" | "atelier_bench" | "world_placed";
      const expansionsBefore = this.worldSpace.expansions;
      const placed = this.inventory.placeItem(
        slug,
        targetSlot,
        this.day,
        nowIso,
        targetSlot === "world_placed" ? { x: this.position.x, y: this.position.y, z: this.position.z } : null,
      );
      if (!placed) return null;
      this.emitInventoryUpdated("placed", slug, 1, targetSlot, placed.source ?? null);
      extras.placed_item_slug = slug;
      extras.placed_slot = targetSlot;
      extras.placed_pos = placed.placed_pos ?? null;
      extras.station_space = this.worldSpace.stationInfo(targetSlot);
      if (this.worldSpace.expansions > expansionsBefore) {
        const spaceState = this.worldSpace.getState();
        extras.world_expanded = true;
        extras.world_space = spaceState;
        this.emit("world_space_updated", spaceState);
      }
      return `Placed ${placed.item.name} on the ${targetSlot.replace(/_/g, " ")}.`;
    }
    if (action === "give_item_tik") {
      const slug = this.parseSlug(params.item_slug);
      if (!slug) return null;
      const item = this.inventory.getCatalogItem(slug);
      if (!item) return null;
      if (!this.inventory.removeQuantity(slug, 1, "satchel")) return null;
      this.emitInventoryUpdated("gifted", slug, 1, "satchel", "tik_gift");
      this.recentEventBonus = clamp(this.recentEventBonus + 0.05, -0.2, 0.25);
      extras.given_item_slug = slug;
      return `Alder hands ${item.name} to Tik.`;
    }
    if (action === "scavenge_yard") {
      const stock = this.inventory.getCraftingLimits(this.day);
      if (stock.room_stock <= 0) {
        const message = this.config.craftingLimits.messages.stock_full_gather ?? "My satchel is full; I cannot carry another thing tonight.";
        extras.limit_hit = "stock_full";
        extras.limit_message = message;
        extras.crafting_limits = stock;
        this.thought = message;
        return message;
      }
      const hash = stableHash([this.day, Math.floor(this.minute), this.ticks, "scavenge"]);
      const slug = SCAVENGE_SLUGS[hash % SCAVENGE_SLUGS.length] ?? SCAVENGE_SLUGS[0];
      const added = this.inventory.addItem({
        slug,
        quantity: 1,
        storage_slot: "satchel",
        source: "scavenged",
        source_note: "Found in the scrap and herb yard",
        day: this.day,
        nowIso,
      });
      if (!added) return null;
      this.emitInventoryUpdated("acquired", slug, 1, "satchel", "scavenged");
      extras.scavenged_item_slug = slug;
      return `Found ${added.item.name} in the yard.`;
    }
    if (action === "use_vending") {
      const stock = this.inventory.getCraftingLimits(this.day);
      if (stock.room_stock <= 0) {
        const message = this.config.craftingLimits.messages.stock_full_gather ?? "My satchel is full; I cannot carry another thing tonight.";
        extras.limit_hit = "stock_full";
        extras.limit_message = message;
        extras.crafting_limits = stock;
        this.thought = message;
        return message;
      }
      const hash = stableHash([this.day, Math.floor(this.minute), this.ticks, "vending"]);
      if (hash % 10 < 3) {
        const slug = FOOD_DRINK_SLUGS[hash % FOOD_DRINK_SLUGS.length] ?? FOOD_DRINK_SLUGS[0];
        this.repo.recordVendingEvent({
          item_key: slug,
          buyer_type: "alder",
          buyer_name: "Alder",
          stuck: true,
          shaken_count: 0,
          resolved: false,
          nowIso,
        });
        this.emit("vending_jam", {
          item_slug: slug,
          buyer_type: "alder",
          buyer_name: "Alder",
          stuck: true,
          shaken_count: 0,
          message: "The vending contraption grinds and jams.",
        });
        extras.vending_outcome = "jam";
        return "The vending contraption grinds and jams.";
      }
      const slug = FOOD_DRINK_SLUGS[hash % FOOD_DRINK_SLUGS.length] ?? FOOD_DRINK_SLUGS[0];
      const added = this.inventory.addItem({
        slug,
        quantity: 1,
        storage_slot: "satchel",
        source: "vending",
        source_note: "Dropped by the vending contraption",
        day: this.day,
        nowIso,
      });
      if (!added) return null;
      this.repo.recordVendingEvent({
        item_key: slug,
        buyer_type: "alder",
        buyer_name: "Alder",
        stuck: false,
        shaken_count: 0,
        resolved: true,
        nowIso,
      });
      this.emitInventoryUpdated("acquired", slug, 1, "satchel", "vending");
      extras.vending_outcome = "drop";
      extras.vending_item_slug = slug;
      return `The vending contraption drops ${added.item.name}.`;
    }
    if (action === "shake_vending") {
      const hash = stableHash([this.day, Math.floor(this.minute), this.ticks, "shake"]);
      const latest = this.repo.latestStuckAlderVendingEvent();
      let itemKey: string;
      let count: number;
      if (latest) {
        itemKey = latest.item_key;
        count = this.repo.shakeVendingEvent(latest.id);
      } else {
        itemKey = FOOD_DRINK_SLUGS[hash % FOOD_DRINK_SLUGS.length] ?? FOOD_DRINK_SLUGS[0];
        this.repo.recordVendingEvent({
          item_key: itemKey,
          buyer_type: "alder",
          buyer_name: "Alder",
          stuck: true,
          shaken_count: 0,
          resolved: false,
          nowIso,
        });
        count = 1;
      }
      this.emit("vending_jam", {
        item_slug: itemKey,
        buyer_type: "alder",
        buyer_name: "Alder",
        stuck: true,
        shaken_count: count,
        message:
          count >= 3
            ? "The contraption rattles but still holds the item."
            : "Alder shakes the vending contraption.",
      });
      extras.vending_shake = count;
      return count >= 3 ? "The contraption rattles but still holds the item." : "Alder shakes the vending contraption.";
    }
    return null;
  }

  /* ----------------------------- setup & restore ----------------------------- */

  private restoreOrInit(): void {
    const saved = this.store.getAgentState();
    let savedEndsAtMs: number | null = null;
    const nightQuestDone = Number(this.store.getKv(NIGHT_QUEST_DONE_KV) ?? 0);
    this.nightQuestDoneDay = Number.isFinite(nightQuestDone) && nightQuestDone > 0 ? Math.floor(nightQuestDone) : null;

    if (saved) {
      this.day = Math.max(1, Math.floor(saved.world_day));
      this.minute = normalizeMinute(saved.world_minute);
      this.sleeping = Boolean(saved.is_sleeping);
      this.location =
        this.pathfinder.hasNode(saved.current_location) && this.pathfinder.isNodeOpen(saved.current_location)
          ? saved.current_location
          : this.config.town.spawn_location;
      this.position = { x: saved.pos_x, y: saved.pos_y, z: saved.pos_z };
      const fallbackNeeds = initialNeeds(this.config.needs);
      this.needs = {
        rest: clamp(saved.need_rest, 0, 1),
        curiosity: clamp(saved.need_curiosity, 0, 1),
        social: clamp(saved.need_social, 0, 1),
        expression: clamp(saved.need_expression, 0, 1),
        quiet: clamp(saved.need_quiet, 0, 1),
        food: clamp(Number.isFinite(saved.need_food) ? saved.need_food : fallbackNeeds.food, 0, 1),
        stimulation: clamp(
          Number.isFinite(saved.need_stimulation) ? saved.need_stimulation : fallbackNeeds.stimulation,
          0,
          1,
        ),
      };
      this.thought = saved.thought ?? "";
      this.speech = saved.speech ?? null;
      this.speechExpiresAtMs = parseIsoMs(saved.speech_expires_at);
      this.feelingWords = saved.feeling_words ?? "";
      this.weatherMod = saved.weather_mood_modifier ?? 0;
      this.currentAction = saved.current_action ?? null;
      this.actionStartedAtMs = parseIsoMs(saved.action_started_at);
      savedEndsAtMs = parseIsoMs(saved.action_ends_at);
      this.actionEndsAtMs = savedEndsAtMs;
    } else {
      this.day = 1;
      const sync = this.time.syncToLocal(this.simNowMs);
      this.minute = sync.minute;
      this.lastDateKey = sync.dateKey;
      this.sleeping = this.time.isSleepMinute(this.minute);
      this.location = this.config.town.spawn_location;
      const spawnLoc = this.pathfinder.getLocation(this.location);
      this.position = {
        x: spawnLoc.position.x,
        y: this.sleeping ? 0 : round3(surfaceHeightAt(this.config.town, spawnLoc.position.x, spawnLoc.position.z)),
        z: spawnLoc.position.z,
      };
      this.needs = initialNeeds(this.config.needs);
      this.thought = "";
      this.speech = null;
      this.speechExpiresAtMs = null;
      this.feelingWords = "";
      this.currentAction = this.sleeping ? "rest_at_roost" : null;
      this.actionStartedAtMs = null;
      this.actionEndsAtMs = null;
      if (this.sleeping) this.sleepCycleDay = this.day;
    }

    // Runtime (wachtrij, wandeling, RNG, slapcyclus) uit kv.
    const rawRuntime = this.store.getKv(RUNTIME_KV_KEY);
    if (rawRuntime) {
      try {
        const rt = JSON.parse(rawRuntime) as Partial<EngineRuntimeState>;
        if (rt && rt.v === 1) {
          if (Number.isFinite(rt.tickCount)) this.ticks = Math.max(0, Math.floor(rt.tickCount as number));
          if (Number.isFinite(rt.rngState)) this.rng.state = rt.rngState as number;
          if (Array.isArray(rt.queue)) this.queue = rt.queue as PlannedMove[];
          if (rt.active && isRecord(rt.active) && isRecord((rt.active as ActiveAction).move)) {
            const a = rt.active as ActiveAction;
            if (Number.isFinite(a.startedAtMs) && Number.isFinite(a.endsAtMs)) this.active = a;
          }
          if (rt.walking && isRecord(rt.walking) && Array.isArray((rt.walking as WalkingState).path)) {
            this.walking = rt.walking as WalkingState;
          }
          if (Number.isFinite(rt.recentEventBonus)) this.recentEventBonus = rt.recentEventBonus as number;
          if (rt.sleepCycleDay === null || Number.isFinite(rt.sleepCycleDay)) this.sleepCycleDay = (rt.sleepCycleDay as number | null) ?? null;
          if (rt.sleepNotifiedCycleDay === null || Number.isFinite(rt.sleepNotifiedCycleDay)) {
            this.sleepNotifiedCycleDay = (rt.sleepNotifiedCycleDay as number | null) ?? null;
          }
          if (Array.isArray(rt.recentThoughts)) {
            this.recentThoughts = rt.recentThoughts.filter((item): item is string => typeof item === "string").slice(0, 4);
          }
          if (Array.isArray(rt.recentSpeech)) {
            this.recentSpeech = rt.recentSpeech.filter((item): item is string => typeof item === "string").slice(0, 6);
          }
          if (rt.tempo && isRecord(rt.tempo) && Array.isArray((rt.tempo as TempoRuntimeState).action_timestamps_ms)) {
            this.tempoState = { ...this.tempo.initialState(), ...(rt.tempo as TempoRuntimeState) };
          }
          if (rt.pause && isRecord(rt.pause) && Number.isFinite((rt.pause as EnginePauseState).untilMs)) {
            this.pause = rt.pause as EnginePauseState;
          }
          if (rt.focus && isRecord(rt.focus)) {
            const f = rt.focus as Partial<EngineFocusState>;
            if (
              typeof f.domain === "string" &&
              this.tempo.focusDomain(f.domain) &&
              typeof f.goal === "string" &&
              Number.isFinite(f.startedAtMs) &&
              Number.isFinite(f.endsAtMs) &&
              Number.isFinite(f.plannedMinutes) &&
              Number.isFinite(f.actionsCompleted) &&
              Number.isFinite(f.nextIndex)
            ) {
              this.focus = {
                domain: f.domain,
                label: typeof f.label === "string" ? f.label : (this.tempo.focusDomain(f.domain)?.label ?? f.domain),
                goal: f.goal,
                locationId: typeof f.locationId === "string" ? f.locationId : null,
                startedAtMs: f.startedAtMs as number,
                endsAtMs: f.endsAtMs as number,
                plannedMinutes: f.plannedMinutes as number,
                actionsCompleted: f.actionsCompleted as number,
                nextIndex: f.nextIndex as number,
              };
            }
          }
          if (typeof rt.lastDateKey === "string" && rt.lastDateKey.length > 0) this.lastDateKey = rt.lastDateKey;
          if (
            rt.interior === null ||
            (isRecord(rt.interior) && typeof (rt.interior as { building_id?: unknown }).building_id === "string")
          ) {
            this.interior = (rt.interior as (InteriorState & { x: number; z: number }) | null) ?? null;
            if (this.interior && !this.interiors.hasInterior(this.interior.building_id)) this.interior = null;
          }
          if (
            rt.interiorWalk === null ||
            (isRecord(rt.interiorWalk) && Array.isArray((rt.interiorWalk as InteriorWalkState).path))
          ) {
            this.interiorWalk = (rt.interiorWalk as InteriorWalkState | null) ?? null;
          }
        }
      } catch {
        // Corrupte runtime negeren; de agent_state blijft leidend.
      }
    }

    // Oude opgeslagen posities kunnen y=0 hebben; zet Alder op de echte vloerhoogte.
    this.position = {
      x: this.position.x,
      y: this.interior ? 0 : round3(surfaceHeightAt(this.config.town, this.position.x, this.position.z)),
      z: this.position.z,
    };

    // In productie (zonder vaste nowMs) hervat de wereldklok op de bewaarde dag en
    // minuut en loopt daarna door op day_length_sec. Niet gelijkzetten met de lokale
    // klok: anders springt de wereldtijd bij de omschakeling of een herstart.
    if (saved && this.wallClock) {
      this.simNowMs = Date.now();
      this.lastClockAtMs = this.simNowMs;
      this.sleeping = this.time.isSleepMinute(this.minute);
      this.lastDateKey = null;
    }

    // Herstel tijden/acties consistent met slaapstatus en agent_state.
    if (this.focus && (this.sleeping || this.simNowMs >= this.focus.endsAtMs)) this.focus = null;
    if (this.sleeping) {
      this.queue = [];
      this.releaseActiveMusic();
      this.active = null;
      this.walking = null;
      this.interior = null;
      this.interiorWalk = null;
      this.currentAction = "rest_at_roost";
      this.actionStartedAtMs = null;
      this.actionEndsAtMs = null;
      this.location = this.roostId;
      const roost = this.pathfinder.getLocation(this.roostId);
      this.position = {
        x: roost.position.x,
        y: round3(surfaceHeightAt(this.config.town, roost.position.x, roost.position.z)),
        z: roost.position.z,
      };
      if (this.sleepCycleDay === null) this.sleepCycleDay = this.day;
    } else {
      if (this.walking) {
        this.currentAction = WALK_TO;
        this.actionStartedAtMs = this.walking.startedAtMs;
        this.actionEndsAtMs = this.walking.endsAtMs;
        this.active = null;
      } else if (this.active) {
        this.currentAction = this.active.move.action;
        this.actionStartedAtMs = this.active.startedAtMs;
        this.actionEndsAtMs = this.active.endsAtMs;
      } else if (this.currentAction && this.currentAction !== WALK_TO && savedEndsAtMs !== null) {
        const locId = locationOfAction(this.config.town, this.currentAction) ?? this.location;
        const def = findActionDef(this.config.town, this.currentAction);
        const move: PlannedMove = {
          action: this.currentAction,
          target: locId,
          params: {},
          why: "Recovered after restart.",
          speech: this.speech,
          source: "queued",
          meta: { source: "queued" },
        };
        this.active = {
          move,
          startedAtMs: this.actionStartedAtMs ?? this.simNowMs,
          endsAtMs: savedEndsAtMs,
        };
        this.currentAction = def ? def.id : this.currentAction;
      } else {
        // Geen lopende actie (of onafgemaakte wandeling zonder runtime).
        this.currentAction = null;
        this.actionStartedAtMs = null;
        this.actionEndsAtMs = null;
        this.active = null;
        this.walking = null;
      }
    }

    if (this.pathfinder.isLocationOpen(this.location)) {
      this.lastLocation = this.location;
    } else if (!this.pathfinder.isLocationOpen(this.lastLocation)) {
      this.lastLocation = this.pathfinder.closestOpenLocation(this.position) || this.roostId;
    }

    const weather = this.time.weatherFor(this.day, this.minute);
    this.weatherMod = weather.modifier;
    this.recomputeVitals();
    // Clear legacy Dutch state from before the English prompt on startup / restore.
    if (!this.feelingWords || isLegacyDutchText(this.feelingWords)) {
      this.feelingWords = describeFeeling(this.mood, this.energy);
    }
    if (!this.thought || isLegacyDutchText(this.thought)) this.thought = this.defaultThought();
    if (this.speech && (isLegacyDutchText(this.speech) || (this.speechExpiresAtMs !== null && this.simNowMs >= this.speechExpiresAtMs))) {
      this.speech = null;
      this.speechExpiresAtMs = null;
    }
    if (this.recentThoughts.length === 0 && this.thought) this.recentThoughts = [this.thought];
    this.shortageKeys = new Set(missingNeeds(this.needs, this.config.needs).map((need) => need.key));
    this.awaitingDecision = false;
    this.lastDecisionRequestMs = this.simNowMs;
    this.idleSinceMs = this.simNowMs;
  }

  private normalizeLine(text: string | null | undefined): string {
    return String(text ?? "").trim().toLowerCase().replace(/[\s.!?,;:]+/g, " ").trim();
  }

  private rememberThought(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    const norm = this.normalizeLine(clean);
    this.recentThoughts = [clean, ...this.recentThoughts.filter((item) => this.normalizeLine(item) !== norm)].slice(0, 4);
  }

  private rememberSpeech(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    const norm = this.normalizeLine(clean);
    this.recentSpeech = [clean, ...this.recentSpeech.filter((item) => this.normalizeLine(item) !== norm)].slice(0, 6);
  }

  /** Block the exact same thought twice in a row (or anywhere in the recent window). */
  private uniqueThought(text: string): string {
    const clean = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    const candidate = clean || this.defaultThought();
    const recent = new Set(this.recentThoughts.map((item) => this.normalizeLine(item)));
    if (!recent.has(this.normalizeLine(candidate))) return candidate;
    const alternatives = [
      "The night shifts, and I adjust with it.",
      "A small change in the air; I follow it.",
      "I take the next step and see where it leads.",
      "The Hollow keeps moving; so do I.",
      this.defaultThought(),
    ];
    const start = Math.floor(Math.abs(this.ticks + this.day * 7 + this.minute)) % alternatives.length;
    for (let i = 0; i < alternatives.length; i += 1) {
      const option = alternatives[(start + i) % alternatives.length]!;
      if (!recent.has(this.normalizeLine(option))) return option;
    }
    return this.defaultThought();
  }

  /** Replace a repeated spoken line with a neutral, unused variant. */
  private uniqueSpeech(text: string | null | undefined): string | null {
    const clean = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!clean) return null;
    if (isLegacyDutchText(clean)) return null;
    const recent = new Set(this.recentSpeech.map((item) => this.normalizeLine(item)));
    if (!recent.has(this.normalizeLine(clean))) return clean;
    const alternatives = [
      "A small pause, then the next step.",
      "I keep my voice low and move on.",
      "One thing at a time.",
      "The night is long enough for this.",
    ];
    const start = Math.floor(Math.abs(this.ticks + this.minute)) % alternatives.length;
    for (let i = 0; i < alternatives.length; i += 1) {
      const option = alternatives[(start + i) % alternatives.length]!;
      if (!recent.has(this.normalizeLine(option))) return option;
    }
    return null;
  }

  /** Zet (of wist) de spraakbubbel met een geldigheidsduur; oude tekst blijft nooit hangen. */
  private setSpeech(text: string | null, action?: string | null): void {
    const clean = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!clean) {
      this.speech = null;
      this.speechExpiresAtMs = null;
      return;
    }
    this.recentSpeech = [clean, ...this.recentSpeech.filter((item) => this.normalizeLine(item) !== this.normalizeLine(clean))].slice(0, 6);
    this.speech = clean;
    this.speechExpiresAtMs = this.simNowMs + this.speechTtlMs;
    this.emit("speech", {
      text: clean,
      action: action ?? this.currentAction,
      world_day: this.day,
      world_minute: this.minute,
      expires_at: isoFromMs(this.speechExpiresAtMs),
    });
  }

  /* --------------------------------- callbacks --------------------------------- */

  setCallbacks(callbacks: Partial<EngineCallbacks>): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
    if (this.sleeping) this.notifySleepIfNeeded();
  }

  private echoIsOpen(): boolean {
    const start = this.config.weather?.night_start_minute ?? 1200;
    const end = this.config.weather?.night_end_minute ?? 360;
    return this.minute >= start || this.minute < end;
  }

  private isoNow(): string {
    return isoFromMs(this.simNowMs);
  }

  private emit<T>(type: RealtimeEventType, data: T): void {
    if (!this.callbacks.onEvent) return;
    const event: RealtimeEvent<T> = { type, at: this.isoNow(), data };
    try {
      this.callbacks.onEvent(event);
    } catch {
      // Een kapotte listener mag de simulatie nooit stoppen.
    }
  }

  private emitState(): void {
    if (!this.callbacks.onEvent) return;
    this.emit("state", this.getNow());
  }

  private notifySleepIfNeeded(): void {
    if (!this.sleeping || this.sleepCycleDay === null) return;
    if (this.sleepNotifiedCycleDay === this.sleepCycleDay) return;
    if (!this.callbacks.onSleepBegan) return;
    this.sleepNotifiedCycleDay = this.sleepCycleDay;
    try {
      this.callbacks.onSleepBegan(this.sleepCycleDay);
    } catch {
      // Consolidatie-fouten mogen de wereldklok niet breken.
    }
  }

  /* ---------------------------------- timing ---------------------------------- */

  private recomputeVitals(): void {
    this.mood = computeMood(this.needs, this.recentEventBonus, this.weatherMod, this.config.needs);
    this.energy = computeEnergy(this.needs);
  }

  private refreshWeather(): void {
    this.weatherMod = this.currentWeather().modifier;
  }

  /** English, weather-aware fallback thought (also used to replace legacy Dutch state). */
  private defaultThought(): string {
    if (this.sleeping) return "The nest is warm. I close my eyes until dusk.";
    const weather = this.currentWeather();
    const wet = weather.kind === "rain" || weather.kind === "drizzle" || weather.kind === "thunderstorm";
    if (weather.kind === "thunderstorm") return "Thunder rolls over the Hollow. I keep to the lamps for now.";
    if (wet) return "Rain ticks on the roof. I stay near the warm lamps.";
    if (weather.kind === "mist") return "Mist hangs between the lanterns. I walk slowly and stay close to the doors.";
    if (weather.temperatureC < 8) return "The air bites cold tonight. I seek a warm room and quiet work.";
    return "The night is quiet. I listen to what moves.";
  }

  start(): void {
    if (this.timer) return;
    this.notifySleepIfNeeded();
    if (!this.sleeping && this.isIdle && !this.awaitingDecision) {
      if (!this.maybeStartHelp()) this.requestDecision("startup");
    }
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (error) {
        console.error("[WorldEngine] tick mislukt:", error instanceof Error ? error.message : String(error));
      }
    }, this.tickMs);
    const handle = this.timer as unknown as { unref?: () => void };
    if (typeof handle.unref === "function") handle.unref();
    // Posities van Alder en Tik lopen op ~6-7 Hz door, los van de 1 Hz wereldtick.
    if (!this.motionTimer) {
      this.lastMotionAt = Date.now();
      this.motionTimer = setInterval(() => {
        const now = Date.now();
        const dtMs = Math.max(1, Math.min(500, now - this.lastMotionAt));
        this.lastMotionAt = now;
        try {
          this.stepMotion(dtMs);
          this.emitActorPositions();
        } catch (error) {
          console.error("[WorldEngine] beweging mislukt:", error instanceof Error ? error.message : String(error));
        }
      }, 150);
      const motionHandle = this.motionTimer as unknown as { unref?: () => void };
      if (typeof motionHandle.unref === "function") motionHandle.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.motionTimer) {
      clearInterval(this.motionTimer);
      this.motionTimer = null;
    }
    this.persistState();
  }

  tick(): void {
    this.runTick(true);
  }

  advance(seconds: number, options: { persistEvery?: number } = {}): void {
    const total = Math.max(0, Math.floor(seconds));
    const persistEvery = options.persistEvery ?? 1;
    for (let i = 1; i <= total; i += 1) {
      const shouldPersist = persistEvery > 0 ? i % persistEvery === 0 : false;
      this.runTick(shouldPersist);
    }
    // persistEvery === 0 betekent: alleen in het geheugen (voor versnelde tests); anders altijd eindstand opslaan.
    if (persistEvery !== 0) this.persistState();
  }

  private runTick(persist: boolean): void {
    this.ticks += 1;

    // 1. Wereldklok. In productie loopt de klok door op het tempo uit day_length_sec
    // (echte verstreken tijd tussen ticks); in tests met een vaste nowMs schuift de
    // simulatieklok met tickMs op.
    if (this.wallClock) {
      const now = Date.now();
      const elapsedMs = Math.max(0, now - this.lastClockAtMs);
      this.lastClockAtMs = now;
      this.simNowMs = now;
      const advanced = this.time.advance(this.day, this.minute, elapsedMs, this.sleeping);
      this.day = advanced.day;
      this.minute = normalizeMinute(advanced.minute);
    } else {
      this.simNowMs += this.tickMs;
      const advanced = this.time.advance(this.day, this.minute, this.tickMs, this.sleeping);
      this.day = advanced.day;
      this.minute = normalizeMinute(advanced.minute);
    }

    const shouldSleep = this.time.isSleepMinute(this.minute);
    if (shouldSleep && !this.sleeping) this.enterSleep();
    else if (!shouldSleep && this.sleeping) this.enterWake();

    // 2. Needs, weer, recent_event_bonus en gevoelens (vervulling: 0=tekort, 1=vol).
    // Behoeftes dalen per echte seconde met de bestaande v2.1-schaal; de wereldklok
    // loopt 3× sneller, dus per wereldminuut dalen ze 3× langzamer (balans per uur gelijk).
    const needScale = this.time.needDecayScaleFor(this.sleeping);
    const deltaSeconds = (needScale * this.tickMs) / 1000;
    this.needs = applyNeedDecay(this.needs, deltaSeconds, this.sleeping, this.config.needs);
    this.refreshWeather();
    const weatherKind = this.currentWeather().kind;
    if (this.lastWeatherKind !== null && weatherKind !== this.lastWeatherKind) {
      const label = weatherKind.replace(/_/g, " ");
      this.recordWorldEvent("weather_shift", `The weather changed to ${label}.`, "weather_shift");
    }
    this.lastWeatherKind = weatherKind;
    this.recentEventBonus *= Math.pow(0.9985, this.tickMs / 1000);
    this.recomputeVitals();
    this.tickActiveEffects(deltaSeconds);

    // Spraak verloopt vanzelf; een oude zin blijft nooit hangen.
    if (this.speech && this.speechExpiresAtMs !== null && this.simNowMs >= this.speechExpiresAtMs) {
      this.speech = null;
      this.speechExpiresAtMs = null;
    }

    // Tekorten die net onder de drempel zakken krijgen een korte uitspraak.
    if (this.sleeping) {
      this.shortageKeys.clear();
    } else {
      const missingNow = missingNeeds(this.needs, this.config.needs);
      const fresh = missingNow.filter((need) => !this.shortageKeys.has(need.key));
      this.shortageKeys = new Set(missingNow.map((need) => need.key));
      if (fresh.length > 0) {
        const chosen = [...fresh].sort((a, b) => a.value - b.value || a.key.localeCompare(b.key))[0]!;
        this.setSpeech(chosen.speech, "need_shortage");
      }
    }

    // 3. Tik zwerft en kan omrollen (of de motion-timer doet dit op 6-7 Hz).
    const motionActive = this.motionTimer !== null;
    if (!motionActive) {
      this.handleCompanionTick(this.companion.tick(this.day, this.minute, this.tickMs));
    }
    if (!this.sleeping) {
      this.maybeRunNightQuest();
      this.maybeCompanionGift();
    }
    if (this.residentWantsEnabled && !this.sleeping) this.tickResidentWants(deltaSeconds);
    if (this.focus) this.updateFocus(this.simNowMs);

    // 4. Beweging, actievoortgang en idle-detectie.
    if (!this.sleeping) {
      if (!motionActive) {
        if (this.walking) {
          this.advanceWalking(this.tickMs);
        } else if (this.interiorWalk) {
          this.advanceInteriorWalk(this.tickMs);
        }
      }
      if (!this.sleeping && !this.walking && !this.interiorWalk && this.active && this.simNowMs >= this.active.endsAtMs) {
        this.completeAction();
      }
      if (!this.sleeping && this.pause && this.simNowMs >= this.pause.untilMs) {
        this.finishPause();
      }
      if (!this.sleeping) this.maybeSweepYardPots();
      if (!this.sleeping && !this.pause) this.handleIdle(this.simNowMs);
    } else {
      this.idleSinceMs = this.simNowMs;
    }

    this.emitWorldTick();
    this.emitActorPositions();
    if (this.ticks % 8 === 0) this.emitBrainMriTick();
    if (persist) this.persistState();
    this.emitState();
  }

  private handleCompanionTick(result: { flippedNow: boolean; recoveredNow: boolean; state: CompanionState }): void {
    if (result.flippedNow) {
      this.emit("companion", { companion: result.state, reason: "flipped" });
      if (!this.sleeping) this.triggerCompanionFlipped();
    }
    if (result.recoveredNow) {
      this.emit("companion", { companion: result.state, reason: "recovered" });
    }
  }

  /** Bewegingsdeel van de simulatie: draait op 6-7 Hz naast de 1 Hz wereldtick. */
  private stepMotion(dtMs: number): void {
    this.handleCompanionTick(this.companion.tick(this.day, this.minute, dtMs));
    if (this.sleeping) return;
    if (this.walking) this.advanceWalking(dtMs);
    else if (this.interiorWalk) this.advanceInteriorWalk(dtMs);
  }

  /** Deterministische bewegingsstap met hoge frequentie (voor tests en tooling). */
  advanceMotion(dtMs: number): void {
    this.stepMotion(dtMs);
    this.emitActorPositions();
  }

  private enterSleep(): void {
    if (this.focus) this.endFocus("interrupted", "sleep", "sleep", this.simNowMs);
    // Een lopende hulpactie wordt onderbroken door de ochtend en blijft in de wachtrij.
    const interruptedHelp = this.active?.move.help?.id ?? this.walking?.forAction?.help?.id ?? null;
    if (interruptedHelp) {
      try {
        this.store.updateHelpAction(interruptedHelp, { status: "queued", start_tick: null });
      } catch {
        // mag de slaap niet breken
      }
    }
    this.sleeping = true;
    this.queue = [];
    this.releaseActiveMusic();
    this.active = null;
    this.walking = null;
    this.interior = null;
    this.interiorWalk = null;
    this.location = this.roostId;
    this.lastLocation = this.roostId;
    const roost = this.pathfinder.getLocation(this.roostId);
    this.position = {
      x: roost.position.x,
      y: round3(surfaceHeightAt(this.config.town, roost.position.x, roost.position.z)),
      z: roost.position.z,
    };
    this.currentAction = "rest_at_roost";
    this.actionStartedAtMs = this.simNowMs;
    this.actionEndsAtMs = null;
    this.awaitingDecision = false;
    this.sleepCycleDay = this.day;
    this.thought = "Morning has come. I withdraw into The Roost.";
    this.rememberThought(this.thought);
    this.speech = null;
    this.speechExpiresAtMs = null;
    this.shortageKeys.clear();
    this.recomputeVitals();
    this.feelingWords = describeFeeling(this.mood, this.energy);
    this.emit("sleep", { sleeping: true, day: this.day, cycle_day: this.day, clock: formatClock(this.minute) });
    this.notifySleepIfNeeded();
  }

  private enterWake(): void {
    this.sleeping = false;
    this.queue = [];
    this.releaseActiveMusic();
    this.active = null;
    this.walking = null;
    this.interior = null;
    this.interiorWalk = null;
    this.currentAction = null;
    this.actionStartedAtMs = null;
    this.actionEndsAtMs = null;
    this.location = this.roostId;
    this.lastLocation = this.roostId;
    const roost = this.pathfinder.getLocation(this.roostId);
    this.position = { ...roost.position };
    this.thought = "The afternoon tips over. The last light begins.";
    this.rememberThought(this.thought);
    this.speech = null;
    this.speechExpiresAtMs = null;
    this.shortageKeys.clear();
    this.recomputeVitals();
    this.feelingWords = describeFeeling(this.mood, this.energy);
    this.idleSinceMs = this.simNowMs;
    this.awaitingDecision = false;
    this.emit("sleep", { sleeping: false, day: this.day, clock: formatClock(this.minute) });
    if (!this.maybeStartHelp()) this.requestDecision("startup");
  }

  private tickResidentWants(deltaSeconds: number): void {
    const nowIso = this.isoNow();
    const worldMinute = worldMinuteAbsolute(this.day, this.minute);
    const updates = this.residentWants.tickNpcResidents(this.day, worldMinute, nowIso, deltaSeconds);
    if (updates.length > 0) {
      this.emit("resident_wants_updated", {
        wants: updates.map((entry) => entry.want),
        residents: this.residentWants.summarizeResidents(this.needs),
      });
    }
  }

  /**
   * Try to put Alder's deterministic want plan on the real action queue. Returns true when a
   * plan (or a fair blocked reaction) handled this decision, so no LLM beat is needed for that step.
   */
  private tryStartAlderWantPlan(): boolean {
    if (!this.residentWantsEnabled || !this.residentWants.available) return false;
    if (this.sleeping || this.focus) return false;
    if (this.active || this.walking || this.interiorWalk || this.queue.length > 0) return false;
    const nowIso = this.isoNow();
    const worldMinute = worldMinuteAbsolute(this.day, this.minute);
    let want = this.repo.activeResidentWant("alder");
    if (!want) {
      want = this.residentWants.createAlderWant(this.needs, this.day, worldMinute, nowIso);
      if (!want) return false;
    }
    if (!this.residentWants.isZoneOpen(want.zone_id)) {
      const blocked = this.residentWants.blockAlderWant(want.id, "zone_locked", nowIso);
      if (blocked) {
        this.emit("resident_wants_updated", {
          wants: [blocked],
          residents: this.residentWants.summarizeResidents(this.needs),
        });
      }
      return true;
    }
    const remaining = want.plan.slice(want.current_step).slice(0, 3);
    if (remaining.length === 0) {
      this.residentWants.completeAlderStep(want.id, want.plan.length - 1, nowIso);
      return true;
    }
    const moves = remaining.map((step) => ({
      action: step.action_id,
      target: step.location_id,
      params: { want_id: want!.id, want_step: step.index },
      why: `Resident want: ${want!.title}`,
      speech: step.index === want!.current_step && want!.speech ? want!.speech : null,
    }));
    const result = this.applyDecision(
      {
        feeling_words: describeFeeling(this.mood, this.energy),
        thought: `My own plan: ${want.title}.`,
        moves,
      },
      { source: "want_plan", trigger: "idle", note: "resident want plan" },
    );
    if (result.accepted === 0) {
      const blocked = this.residentWants.blockAlderWant(want.id, "plan_rejected", nowIso);
      if (blocked) {
        this.emit("resident_wants_updated", {
          wants: [blocked],
          residents: this.residentWants.summarizeResidents(this.needs),
        });
      }
      return true;
    }
    const active = this.residentWants.markAlderWantActive(want.id, nowIso) ?? want;
    this.emit("resident_wants_updated", {
      wants: [active],
      residents: this.residentWants.summarizeResidents(this.needs),
    });
    return true;
  }

  private handleIdle(nowMs: number): void {
    if (this.active || this.walking || this.interiorWalk || this.queue.length > 0) {
      this.idleSinceMs = nowMs;
      return;
    }
    if (this.focus) {
      this.continueFocus();
      return;
    }
    const idleRetryMs = Math.max(30000, this.config.llm.small.timeoutMs + 10000);
    if (!this.awaitingDecision) {
      if (nowMs - this.idleSinceMs >= this.idleDecisionDelayMs()) {
        if (this.maybeStartHelp()) return;
        this.requestDecision("idle");
      }
    } else if (nowMs - this.lastDecisionRequestMs >= idleRetryMs) {
      this.awaitingDecision = false;
      this.idleSinceMs = nowMs;
      if (this.maybeStartHelp()) return;
      this.requestDecision("idle");
    }
  }

  /* --------------------------------- decisions -------------------------------- */

  private requestDecision(trigger: TriggerReason): void {
    if (this.sleeping) return;
    if (this.awaitingDecision || this.active || this.walking || this.interiorWalk || this.queue.length > 0) return;
    if (
      (trigger === "idle" || trigger === "action_complete" || trigger === "startup") &&
      this.tryStartAlderWantPlan()
    ) {
      return;
    }
    this.awaitingDecision = true;
    this.lastDecisionRequestMs = this.simNowMs;
    this.idleSinceMs = this.simNowMs;
    if (!this.callbacks.onDecisionNeeded) {
      // Without a brain callback, let an active pause finish first so its idle micro still gets logged.
      if (this.pause) {
        this.awaitingDecision = false;
        return;
      }
      this.applyFallback(trigger, { error: "geen decision-callback" });
      return;
    }
    try {
      this.callbacks.onDecisionNeeded(trigger);
    } catch {
      this.awaitingDecision = false;
      this.applyFallback(trigger, { error: "decision-callback mislukt" });
    }
  }

  private triggerCompanionFlipped(): void {
    if (this.sleeping) return;
    // Ligt Alder stil, vraag dan direct een beslissing met hoge prioriteit.
    if (!this.active && !this.walking && !this.interiorWalk && this.queue.length === 0) {
      this.awaitingDecision = false;
      this.requestDecision("companion_flipped");
      return;
    }
    // Tijdens een lopende actie mag de worker alvast een prioriteitsbeslissing klaarzetten.
    if (this.callbacks.onDecisionNeeded) {
      try {
        this.callbacks.onDecisionNeeded("companion_flipped");
      } catch {
        // Volgende routinebeslissing pakt Tik alsnog op.
      }
    }
  }

  private normalizeMove(
    raw: DecisionMove,
    projected: { location: string; pending: number; flipped: boolean; interiorBuilding: string | null },
  ): NormalizeResult {
    const rawAction = typeof raw.action === "string" ? raw.action.trim() : "";
    if (!rawAction) return { ok: false, reason: "lege actie" };
    // "roam" is een synoniem voor vrij lopen; intern is dat walk_to.
    let action = rawAction.toLowerCase() === "roam" ? WALK_TO : rawAction;

    const why = typeof raw.why === "string" && raw.why.trim() ? raw.why.trim().slice(0, 240) : "No reason given.";
    const speech =
      typeof raw.speech === "string" && raw.speech.trim() ? raw.speech.trim().slice(0, 300) : null;
    const params: Record<string, unknown> = isRecord(raw.params) ? { ...raw.params } : {};
    let target = typeof raw.target === "string" && raw.target.trim() ? raw.target.trim() : null;

    // Canonieke v2.1-acties direct accepteren naast de bestaande engine-acties.
    if (action === "walk_to_room") {
      const rawRoom =
        typeof params.room_id === "string" && params.room_id.trim() ? params.room_id.trim() : target;
      action = WALK_TO;
      target = rawRoom ? (CANONICAL_LOCATION_ALIASES[rawRoom] ?? rawRoom) : null;
    } else if (action === "interact_prop") {
      const propId = target ?? (typeof params.prop_id === "string" ? params.prop_id : null);
      if (propId) {
        action = "interact_with_prop";
        target = propId;
      }
    } else if (action === "submit_maker_request") {
      const channel = typeof params.channel === "string" ? params.channel : "bounty_board";
      if (channel === "phone_booth") {
        action = "use_payphone";
        target = "payphone";
      } else if (channel === "offering_altar") {
        action = "inspect_shrine";
        target = "shrine";
      } else {
        const draft = isRecord(params.request) ? params.request : { ...params };
        params.request = draft;
        params.channel = "bounty_board";
        action = "post_bounty";
        target = "bounty_board";
      }
    } else if (CANONICAL_ACTION_ALIASES[action]) {
      const mapped = CANONICAL_ACTION_ALIASES[action]!;
      action = mapped.action;
      if (mapped.target) target = mapped.target;
      if (action === "help_tik") target = this.companion.getState().location;
      if (action === "reply_to_offering" && params.offering_id === undefined && params.offer_id !== undefined) {
        params.offering_id = params.offer_id;
      }
    }

    if (action === WALK_TO) {
      if (projected.interiorBuilding) {
        return { ok: false, reason: "Alder is binnen; ga eerst naar buiten met exit_building" };
      }
      const px = params.x;
      const pz = params.z;
      const hasPoint =
        typeof px === "number" && Number.isFinite(px) && typeof pz === "number" && Number.isFinite(pz);
      if (hasPoint) {
        if (target && !this.pathfinder.hasNode(target)) {
          return { ok: false, reason: `Onbekend punt: ${target}` };
        }
        if (target && !this.pathfinder.isNodeOpen(target)) {
          return { ok: false, reason: `Afgesloten zone: ${target}` };
        }
        if (target) projected.location = target;
        return { ok: true, move: { action: WALK_TO, target, params, why, speech } };
      }
      if (!target) return { ok: false, reason: "walk_to mist een target" };
      if (!this.pathfinder.hasNode(target)) return { ok: false, reason: `Onbekend punt: ${target}` };
      if (!this.pathfinder.isNodeOpen(target)) return { ok: false, reason: `Afgesloten zone: ${target}` };
      if (target === projected.location) return { ok: false, reason: "Alder is al daar" };
      projected.location = target;
      return { ok: true, move: { action: WALK_TO, target, params, why, speech } };
    }

    if (action === READ_LETTER_BOARD_ACTION) {
      if (projected.interiorBuilding) {
        return { ok: false, reason: "Alder is binnen; ga eerst naar buiten met exit_building" };
      }
      if (this.waitingLetterCount() <= 0) {
        return { ok: false, reason: "Geen brieven om te lezen" };
      }
      if (!this.pathfinder.isLocationOpen(this.roostId)) {
        return { ok: false, reason: `Afgesloten zone: ${this.roostId}` };
      }
      projected.location = this.roostId;
      return { ok: true, move: { action, target: this.roostId, params, why, speech } };
    }

    if (this.isInventoryAction(action)) {
      if (projected.interiorBuilding && !INVENTORY_ACTIONS_ALLOWED_INSIDE.has(action)) {
        return { ok: false, reason: "Alder is binnen; ga eerst naar buiten met exit_building" };
      }
      const problem = this.validateInventoryParams(action, params);
      if (problem) return { ok: false, reason: problem };
      const dest = this.v21ActionDestination(action, params);
      let targetOut: string | null = null;
      if (dest) {
        if (!this.pathfinder.hasNode(dest)) {
          return { ok: false, reason: `Onbekend punt: ${dest}` };
        }
        if (!this.pathfinder.isLocationOpen(dest)) {
          return { ok: false, reason: `Afgesloten zone: ${dest}` };
        }
        targetOut = dest;
        projected.location = dest;
      }
      return { ok: true, move: { action, target: targetOut, params, why, speech } };
    }

    if (this.interiors.isInteriorAction(action)) {
      if (action === "enter_building") {
        const rawBuildingId = target ?? "";
        const room = this.interiors.resolveRoom(rawBuildingId);
        if (!room) return { ok: false, reason: `Onbekend interieur: ${rawBuildingId || "(leeg)"}` };
        const buildingId = room.building_id;
        if (projected.interiorBuilding === buildingId) return { ok: false, reason: "Alder is al binnen" };
        if (projected.interiorBuilding) return { ok: false, reason: "Alder moet eerst naar buiten" };
        projected.interiorBuilding = buildingId;
        return { ok: true, move: { action, target: buildingId, params, why, speech } };
      }
      if (action === "exit_building") {
        const rawBuildingId = target ?? projected.interiorBuilding ?? "";
        if (!rawBuildingId) return { ok: false, reason: "exit_building mist een gebouw" };
        const resolved = this.interiors.resolveRoom(rawBuildingId);
        const buildingId = resolved?.building_id ?? rawBuildingId;
        if (projected.interiorBuilding !== buildingId) return { ok: false, reason: "Alder is niet binnen in dat gebouw" };
        if (!this.interiors.hasInterior(buildingId)) return { ok: false, reason: `Onbekend interieur: ${buildingId}` };
        projected.interiorBuilding = null;
        return { ok: true, move: { action, target: buildingId, params, why, speech } };
      }
      // walk_to_prop / interact_with_prop
      const propId = target ?? "";
      if (!propId) return { ok: false, reason: `${action} mist een prop` };
      const rawBuildingParam = typeof params.building_id === "string" && params.building_id.trim() ? params.building_id.trim() : null;
      const buildingParam = rawBuildingParam ? (this.interiors.resolveRoom(rawBuildingParam)?.building_id ?? rawBuildingParam) : null;
      const found = this.interiors.findProp(propId, buildingParam);
      if (!found) return { ok: false, reason: `Onbekende prop: ${propId}` };
      if (projected.interiorBuilding && projected.interiorBuilding !== found.buildingId) {
        return { ok: false, reason: "Alder moet eerst naar buiten" };
      }
      if (!this.interiors.hasInterior(found.buildingId)) return { ok: false, reason: `Onbekend interieur: ${found.buildingId}` };
      const nextParams: Record<string, unknown> = { ...params, building_id: found.buildingId };
      if (action === "interact_with_prop") {
        const wanted = typeof nextParams.interaction === "string" ? nextParams.interaction : null;
        const interaction =
          found.prop.interactions.find((item) => item.action === wanted) ?? found.prop.interactions[0] ?? null;
        if (!interaction) return { ok: false, reason: `Prop ${propId} heeft geen interactie` };
        nextParams.interaction = interaction.action;
      }
      projected.interiorBuilding = found.buildingId;
      return { ok: true, move: { action, target: found.prop.id, params: nextParams, why, speech } };
    }

    if (projected.interiorBuilding) {
      return { ok: false, reason: "Alder is binnen; ga eerst naar buiten met exit_building" };
    }
    const def = findActionDef(this.config.town, action);
    if (!def) return { ok: false, reason: `Onbekende actie: ${action}` };
    if (def.requires_pending_offering && projected.pending <= 0) {
      return { ok: false, reason: "Geen openstaand bezoekersbriefje" };
    }
    if (def.requires_companion_flipped && !projected.flipped) {
      return { ok: false, reason: "Tik ligt niet op zijn rug" };
    }

    const actionLocation = locationOfAction(this.config.town, action);
    if (actionLocation) {
      if (!this.pathfinder.isLocationOpen(actionLocation)) {
        return { ok: false, reason: `Afgesloten zone: ${actionLocation}` };
      }
      if (target && target !== actionLocation) {
        return { ok: false, reason: `Actie ${action} hoort bij ${actionLocation}` };
      }
      target = actionLocation;
      projected.location = actionLocation;
      if (action === "reply_to_offering") {
        const rawId = params.offering_id;
        const wanted = typeof rawId === "number" ? rawId : typeof rawId === "string" && rawId.trim() !== "" ? Number(rawId) : NaN;
        if (Number.isFinite(wanted)) {
          const offering = this.store.getOffering(wanted);
          if (!offering || offering.status !== "pending") {
            return { ok: false, reason: `Briefje ${wanted} staat niet meer open` };
          }
        }
        projected.pending = Math.max(0, projected.pending - 1);
      }
      return { ok: true, move: { action, target, params, why, speech } };
    }

    // Globale actie (help_tik, speak_aloud of een extra globale actie uit config).
    if (action === "help_tik") {
      const companion = this.companion.getState();
      const allowedTargets = new Set([companion.location, companion.id]);
      if (target && !allowedTargets.has(target)) {
        return { ok: false, reason: `help_tik hoort bij Tik (${companion.location})` };
      }
      target = companion.location;
      if (!this.pathfinder.isNodeOpen(target)) {
        return { ok: false, reason: `Afgesloten zone: ${target}` };
      }
      projected.location = companion.location;
      projected.flipped = false;
      return { ok: true, move: { action, target, params, why, speech } };
    }

    target = null;
    return { ok: true, move: { action, target, params, why, speech } };
  }

  applyDecision(decision: Decision, meta: DecisionMeta): ApplyDecisionResult {
    const rejected: { action: string; reason: string }[] = [];
    if (this.sleeping) {
      this.awaitingDecision = false;
      return { accepted: 0, rejected: decision.moves.map((m) => ({ action: m.action, reason: "Alder slaapt" })) };
    }
    if (this.focus) {
      this.awaitingDecision = false;
      return { accepted: 0, rejected: decision.moves.map((m) => ({ action: m.action, reason: "focus-sessie actief" })) };
    }

    const projected = {
      location: this.location,
      pending: this.store.countPendingOfferings(),
      flipped: this.companion.isFlipped(),
      interiorBuilding: this.interior?.building_id ?? null,
    };
    const accepted: PlannedMove[] = [];

    for (const raw of decision.moves) {
      if (accepted.length >= 3) {
        rejected.push({ action: raw.action, reason: "Maximaal 3 opeenvolgende acties" });
        continue;
      }
      const normalized = this.normalizeMove(raw, projected);
      if (!normalized.ok) {
        rejected.push({ action: raw.action, reason: normalized.reason });
        continue;
      }
      const isFirst = accepted.length === 0;
      const source: DecisionSource = isFirst ? meta.source : "queued";
      const moveMeta: DecisionMeta = isFirst
        ? { ...meta }
        : { source: "queued", trigger: meta.trigger ?? undefined };
      accepted.push({
        ...normalized.move,
        source,
        meta: moveMeta,
        ...(meta.source === "fallback" || meta.source === "autopilot" ? { paced: true } : {}),
      });
    }

    if (accepted.length === 0) {
      this.awaitingDecision = false;
      this.idleSinceMs = this.simNowMs;
      return { accepted: 0, rejected };
    }

    this.awaitingDecision = false;
    const nextThought = this.uniqueThought(decision.thought);
    this.thought = nextThought;
    this.rememberThought(nextThought);
    this.feelingWords = isLegacyDutchText(decision.feeling_words) || !decision.feeling_words.trim()
      ? describeFeeling(this.mood, this.energy)
      : decision.feeling_words;
    for (const move of accepted) {
      if (move.speech) move.speech = this.uniqueSpeech(move.speech);
    }

    // An explicit brain decision supersedes stale fallback/autopilot plans that have not started yet.
    if (meta.source !== "fallback" && meta.source !== "autopilot") {
      this.queue = this.queue.filter((move) => !move.paced && move.source !== "fallback" && move.source !== "autopilot");
    }
    const highPriority =
      meta.trigger === "offering" || meta.trigger === "companion_flipped" || meta.trigger === "visitor_point";
    if (highPriority) {
      this.queue = [...accepted, ...this.queue].slice(0, MAX_QUEUE_LENGTH);
    } else {
      this.queue = [...this.queue, ...accepted].slice(0, MAX_QUEUE_LENGTH);
    }

    this.emit("decision", {
      trigger: meta.trigger ?? null,
      source: meta.source,
      thought: decision.thought,
      feeling_words: decision.feeling_words,
      moves: accepted.map((m) => ({
        action: m.action,
        target: m.target,
        why: m.why,
        speech: m.speech,
        source: m.source,
      })),
      rejected,
    });

    if (!this.active && !this.walking && !this.interiorWalk && !this.pause) this.startNextQueued();
    return { accepted: accepted.length, rejected };
  }

  applyFallback(
    trigger: TriggerReason,
    meta?: Partial<DecisionMeta> & { error?: string },
  ): ApplyDecisionResult {
    if (this.sleeping) return { accepted: 0, rejected: [] };
    const context = this.getDecisionContext(trigger);
    const decision = this.autopilot.chooseDecision(context);
    if (decision && decision.moves.length > 0) {
      try {
        const learnedLine = this.learningBrowser.consumeSpeechLine(new Date(this.simNowMs).toISOString());
        if (learnedLine) {
          decision.moves[0]!.speech = learnedLine;
          decision.thought = learnedLine;
        }
      } catch {
        // Learning speech is best effort and never blocks a fallback decision.
      }
    }
    if (!decision) {
      this.awaitingDecision = false;
      this.idleSinceMs = this.simNowMs;
      return { accepted: 0, rejected: [] };
    }
    return this.applyDecision(decision, {
      source: "fallback",
      trigger,
      model_name: meta?.model_name ?? null,
      prompt_tokens: meta?.prompt_tokens ?? null,
      completion_tokens: meta?.completion_tokens ?? null,
      latency_ms: meta?.latency_ms ?? null,
      note: meta?.note ?? meta?.error,
    });
  }

  /* -------------------------------- actie-uitvoering ------------------------------- */

  private get isIdle(): boolean {
    return !this.active && !this.walking && !this.interiorWalk && this.queue.length === 0;
  }

  /** Activiteitsniveau uit het ritme (0 tijdens slaap, hoog in de nacht). */
  private activityLevel(): number {
    return this.time.activityForMinute(this.minute);
  }

  /** Kortere wachttijd voor een nieuwe beslissing naarmate Alder actiever is. */
  private idleDecisionDelayMs(): number {
    const activity = this.activityLevel();
    return Math.max(800, Math.round(IDLE_DECISION_MAX_DELAY_MS - IDLE_DECISION_ACTIVITY_SPAN_MS * activity));
  }

  /** Golf 8: care effects from world_props_state. Never illness or death, only quiet and slower. */
  private careEffectScales(): { movement: number; pace: number } {
    const raw = this.worldProps.get(CARE_ID)?.state ?? null;
    const { thirst, hunger } = careValuesFromStored(raw, this.simNowMs);
    const effects = careEffects(thirst, hunger);
    return { movement: effects.movement_scale, pace: effects.pace_scale };
  }

  /** Loopsnelheid volgt licht het ritme: in schemering en nacht iets vlotter. */
  private walkSpeedUnitsPerSec(): number {
    return (
      WALK_SPEED_UNITS_PER_SEC *
      (0.95 + 0.1 * this.activityLevel()) *
      this.tempo.profile().walk_speed_scale *
      this.careEffectScales().movement
    );
  }

  private startNextQueued(): void {
    if (this.pause) return;
    while (!this.sleeping && !this.active && !this.walking && !this.interiorWalk && this.queue.length > 0) {
      const move = this.queue.shift()!;
      const started = this.dispatchMove(move);
      if (started) return;
    }
    if (!this.sleeping && !this.active && !this.walking && !this.interiorWalk) {
      if (this.queue.length > 0) return;
      if (this.maybeStartHelp()) return;
      this.idleSinceMs = this.simNowMs;
      this.requestDecision("action_complete");
    }
  }

  /** Start een geplande move: wandel eerst (indien nodig) en voer daarna de actie uit. */
  private dispatchMove(move: PlannedMove): boolean {
    if (this.sleeping) return false;
    if (this.musicBlocked(move)) return false;
    if (move.help) {
      const cfg = this.helpCfg(move.help.kind);
      const stored = this.store.getHelpAction(move.help.id);
      const target = move.target && this.pathfinder.isLocationOpen(move.target)
        ? move.target
        : stored
          ? this.resolveHelpTarget(stored)
          : this.lastLocation;
      if (target !== this.location) return this.beginWalk(move, target, move, true);
      this.beginHelpAction(move, cfg, target);
      return true;
    }
    if (this.interiors.isInteriorAction(move.action)) return this.dispatchInteriorMove(move);
    if (move.action === WALK_TO) {
      const px = move.params?.x;
      const pz = move.params?.z;
      if (typeof px === "number" && Number.isFinite(px) && typeof pz === "number" && Number.isFinite(pz)) {
        const free = this.movement.nearestFreePoint(null, px, pz);
        const destination =
          move.target && this.pathfinder.hasNode(move.target) && this.pathfinder.isNodeOpen(move.target)
            ? move.target
            : this.pathfinder.closestOpenLocation({ x: free.x, y: 0, z: free.z });
        if (!destination) return false;
        return this.beginWalkToPoint(move, destination, free, null, false);
      }
      if (!move.target || !this.pathfinder.hasNode(move.target)) return false;
      if (!this.pathfinder.isNodeOpen(move.target)) return false;
      if (move.target === this.location) return false;
      return this.beginWalk(move, move.target, null, false);
    }

    if (this.isInventoryAction(move.action)) {
      if (!this.inventory.available) return false;
      if (this.interior && !INVENTORY_ACTIONS_ALLOWED_INSIDE.has(move.action)) return false;
      const dest = this.v21ActionDestination(move.action, move.params);
      if (dest && dest !== this.location) {
        if (this.interior) return false;
        if (this.pathfinder.hasNode(dest) && this.pathfinder.isLocationOpen(dest)) {
          return this.beginWalk(move, dest, move, true);
        }
      }
      const def = this.v21ActionDef(move.action);
      if (!def) return false;
      this.beginAction(move, def, this.location);
      return true;
    }

    if (move.action === READ_LETTER_BOARD_ACTION) {
      if (this.interior || this.waitingLetterCount() <= 0) return false;
      if (!this.pathfinder.isLocationOpen(this.roostId)) return false;
      if (this.roostId !== this.location) return this.beginWalk(move, this.roostId, move, true);
      const node = this.pathfinder.getNode(this.roostId);
      this.location = this.roostId;
      this.lastLocation = this.roostId;
      this.position = {
        x: node.position.x,
        y: round3(surfaceHeightAt(this.config.town, node.position.x, node.position.z)),
        z: node.position.z,
      };
      this.beginAction(move, this.letterBoardActionDef(), this.roostId);
      return true;
    }

    const def = findActionDef(this.config.town, move.action);
    if (!def) return false;
    if (def.requires_pending_offering && this.store.countPendingOfferings() <= 0) return false;
    if (def.requires_companion_flipped && !this.companion.isFlipped()) return false;

    const actionLocation = locationOfAction(this.config.town, move.action);
    if (actionLocation && !this.pathfinder.isLocationOpen(actionLocation)) return false;
    let destination: string;
    if (actionLocation) destination = actionLocation;
    else if (move.action === "help_tik") destination = this.companion.getState().location;
    else destination = this.location;

    if (destination !== this.location) {
      return this.beginWalk(move, destination, move, true);
    }

    if (move.action === "help_tik" && !this.companion.isFlipped()) return false;

    const node = this.pathfinder.getNode(destination);
    this.location = destination;
    if (this.pathfinder.hasLocation(destination)) this.lastLocation = destination;
    this.position = {
      x: node.position.x,
      y: round3(surfaceHeightAt(this.config.town, node.position.x, node.position.z)),
      z: node.position.z,
    };
    this.beginAction(move, def, destination);
    return true;
  }

  private beginWalk(
    move: PlannedMove,
    destination: string,
    forAction: PlannedMove | null,
    auto: boolean,
  ): boolean {
    const destNode = this.pathfinder.getNode(destination);
    return this.beginWalkToPoint(
      move,
      destination,
      { x: destNode.position.x, z: destNode.position.z },
      forAction,
      auto,
      true,
    );
  }

  /** Start een vrije wandeling naar elk punt (ook buiten de waypoint-edges). */
  walkToPoint(x: number, z: number, options: { locationId?: string | null; why?: string } = {}): boolean {
    if (this.sleeping || this.active || this.walking || this.interiorWalk || this.interior) return false;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const free = this.movement.nearestFreePoint(null, x, z);
    const locationId =
      options.locationId && this.pathfinder.hasNode(options.locationId)
        ? options.locationId
        : this.pathfinder.closestOpenLocation({ x: free.x, y: 0, z: free.z });
    if (!locationId) return false;
    const move: PlannedMove = {
      action: WALK_TO,
      target: locationId,
      params: { x: free.x, z: free.z, point: true },
      why: options.why ?? "Roaming freely in the Hollow.",
      speech: null,
      source: "queued",
      meta: { source: "queued" },
    };
    if (!this.beginWalkToPoint(move, locationId, free, null, false)) return false;
    return true;
  }

  private beginWalkToPoint(
    move: PlannedMove,
    destination: string,
    target: Point2D,
    forAction: PlannedMove | null,
    auto: boolean,
    exactTarget = false,
  ): boolean {
    const destNode = this.pathfinder.getNode(destination);
    // Benoemde waypoints houden hun exacte coordinaat (bestaand contract); vrije punten
    // worden eerst naar de dichtstbijzijnde collider-vrije plek getild.
    const targetPoint = exactTarget
      ? { x: target.x, z: target.z }
      : this.movement.nearestFreePoint(null, target.x, target.z);
    const route = this.movement.planRoute(null, { x: this.position.x, z: this.position.z }, targetPoint);
    if (route.length < 2) return false;
    let path: string[] = [this.location, destination];
    try {
      const waypointPath = this.pathfinder.findPath(this.location, destination);
      if (waypointPath.length >= 2) path = waypointPath;
    } catch {
      // De vrije route is leidend; de waypointroute is alleen een hint voor de logica.
    }
    const totalDistance = Math.max(0.001, routeDistance(route));
    const startedAtMs = this.simNowMs;
    const endsAtMs = startedAtMs + Math.max(600, (totalDistance / this.walkSpeedUnitsPerSec()) * 1000);

    const walkMove: PlannedMove = auto
      ? {
          action: WALK_TO,
          target: destination,
          params: { auto: true, for_action: forAction?.action ?? null },
          why: `Op weg naar ${destNode.name}${forAction ? ` voor ${forAction.action}` : ""}.`,
          speech: null,
          source: "queued",
          meta: { source: "queued", trigger: move.meta.trigger },
        }
      : move;

    this.walking = {
      move: walkMove,
      targetLocation: destination,
      path,
      forAction: auto ? forAction : null,
      auto,
      totalDistance,
      traveled: 0,
      startedAtMs,
      endsAtMs,
      moodBefore: this.mood,
      energyBefore: this.energy,
      route,
      routeIndex: 1,
      targetPoint,
      stuckMs: 0,
      lastX: this.position.x,
      lastZ: this.position.z,
    };
    this.currentAction = WALK_TO;
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = endsAtMs;
    this.awaitingDecision = false;
    if (walkMove.speech && walkMove.speech.trim()) this.setSpeech(walkMove.speech, WALK_TO);
    else this.setSpeech(null);

    this.emit("action_started", {
      action: WALK_TO,
      target_location: destination,
      location: destination,
      label: `On the way to ${destNode.name}`,
      why: walkMove.why,
      source: walkMove.source,
      auto,
      for_action: forAction?.action ?? null,
    });
    return true;
  }

  private walkTargetPoint(walk: WalkingState): Point2D {
    if (walk.targetPoint) return walk.targetPoint;
    if (walk.route && walk.route.length > 0) return { ...walk.route[walk.route.length - 1]! };
    const node = this.pathfinder.getNode(walk.targetLocation).position;
    return { x: node.x, z: node.z };
  }

  /** Vloerhoogte voor Alder: buiten de gedeelde terreinhoogte, binnen de vlakke kamervloer. */
  private floorYAt(x: number, z: number): number {
    if (this.interior) return 0;
    return round3(surfaceHeightAt(this.config.town, x, z));
  }

  private advanceWalking(dtMs: number = this.tickMs): void {
    const walk = this.walking;
    if (!walk) return;
    const dt = Math.max(0, dtMs) / 1000;
    const speed = this.walkSpeedUnitsPerSec();
    const targetPoint = this.walkTargetPoint(walk);
    walk.targetPoint = targetPoint;
    if (!walk.route || walk.route.length < 2) {
      walk.route = this.movement.planRoute(null, { x: this.position.x, z: this.position.z }, targetPoint);
      walk.routeIndex = 1;
    }
    if (!walk.route || walk.route.length < 2) {
      const free = this.movement.reachableFreePoint(null, targetPoint.x, targetPoint.z, this.position.y);
      this.position = { x: round3(free.x), y: this.floorYAt(free.x, free.z), z: round3(free.z) };
      this.finishWalk();
      return;
    }

    let budget = speed * dt;
    let movedAny = false;
    let desiredYaw = this.alderYaw;
    let idx = walk.routeIndex ?? 1;
    const prevX = this.position.x;
    const prevZ = this.position.z;

    for (let iter = 0; iter < 6 && budget > 1e-4; iter += 1) {
      if (idx >= walk.route.length) break;
      const wp = walk.route[idx]!;
      let px = this.position.x;
      let pz = this.position.z;
      let dx = wp.x - px;
      let dz = wp.z - pz;
      let dist = Math.hypot(dx, dz);
      if (dist <= 0.03) {
        idx += 1;
        continue;
      }
      const moveDist = Math.min(budget, dist);
      desiredYaw = Math.atan2(dx, dz);
      const result = this.movement.move(null, px, pz, (dx / dist) * moveDist, (dz / dist) * moveDist);
      const actual = Math.hypot(result.x - px, result.z - pz);
      if (actual > 0.001) {
        this.position = { x: result.x, y: this.floorYAt(result.x, result.z), z: result.z };
        movedAny = true;
      }
      budget -= actual;
      dx = wp.x - this.position.x;
      dz = wp.z - this.position.z;
      dist = Math.hypot(dx, dz);
      if (dist <= 0.1) {
        idx += 1;
        continue;
      }
      // Door een muur geblokkeerd: de wall-sliding stap ging niet verder; volgende tick verder.
      if (actual < moveDist * 0.35) break;
    }

    walk.routeIndex = idx;
    this.position = { x: round3(this.position.x), y: this.floorYAt(this.position.x, this.position.z), z: round3(this.position.z) };
    walk.traveled = Math.min(walk.totalDistance, (walk.traveled ?? 0) + Math.hypot(this.position.x - prevX, this.position.z - prevZ));
    if (movedAny) {
      this.alderYaw += shortestAngle(desiredYaw, this.alderYaw) * (1 - Math.exp(-10 * dt));
    }
    const stepMoved = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    if (stepMoved < speed * dt * 0.12) walk.stuckMs = (walk.stuckMs ?? 0) + dtMs;
    else {
      walk.stuckMs = 0;
      walk.stuckRetries = 0;
    }
    if ((walk.stuckMs ?? 0) >= 900) {
      walk.stuckRetries = (walk.stuckRetries ?? 0) + 1;
      const replanned = this.movement.planRoute(null, { x: this.position.x, z: this.position.z }, targetPoint);
      if (replanned.length >= 2) {
        walk.route = replanned;
        walk.routeIndex = 1;
      }
      walk.stuckMs = 0;
      if (walk.stuckRetries >= 2) {
        // Still blocked after a second replan: recover to a reachable free point and pick a new decision.
        const free = this.movement.reachableFreePoint(null, this.position.x, this.position.z, this.position.y);
        this.position = { x: round3(free.x), y: this.floorYAt(free.x, free.z), z: round3(free.z) };
        const forAction = walk.forAction;
        this.walking = null;
        this.currentAction = null;
        this.actionStartedAtMs = null;
        this.actionEndsAtMs = null;
        if (forAction) this.queue.unshift(forAction);
        this.continueAfterWork();
        return;
      }
    }

    const reached =
      Math.hypot(targetPoint.x - this.position.x, targetPoint.z - this.position.z) <= 0.12 ||
      idx >= walk.route.length;
    if (reached) {
      this.position = { x: round3(targetPoint.x), y: this.floorYAt(targetPoint.x, targetPoint.z), z: round3(targetPoint.z) };
      this.finishWalk();
    }
  }

  private finishWalk(): void {
    const walk = this.walking;
    if (!walk) return;
    this.walking = null;

    const targetNode = this.pathfinder.getNode(walk.targetLocation);
    this.location = targetNode.id;
    if (this.pathfinder.hasLocation(targetNode.id)) this.lastLocation = targetNode.id;
    const finalPoint = walk.targetPoint ?? { x: targetNode.position.x, z: targetNode.position.z };
    this.position = { x: round3(finalPoint.x), y: this.floorYAt(finalPoint.x, finalPoint.z), z: round3(finalPoint.z) };
    this.currentAction = null;
    this.actionStartedAtMs = null;
    this.actionEndsAtMs = null;
    this.recomputeVitals();

    const outcome = {
      mood_before: walk.moodBefore,
      energy_before: walk.energyBefore,
      mood_after: this.mood,
      energy_after: this.energy,
    };
    const nowIso = this.isoNow();
    const source: DecisionSource = walk.auto ? "queued" : walk.move.source;
    this.store.insertActionLog({
      world_day: this.day,
      world_minute: this.minute,
      action_type: WALK_TO,
      target_location: walk.targetLocation,
      payload_json: JSON.stringify({
        auto: walk.auto,
        for_action: walk.forAction?.action ?? null,
        outcome,
      }),
      reason_why: walk.move.why,
      speech: walk.auto ? null : walk.move.speech,
      decision_source: source,
      model_name: walk.auto ? null : (walk.move.meta.model_name ?? null),
      prompt_tokens: walk.auto ? null : (walk.move.meta.prompt_tokens ?? null),
      completion_tokens: walk.auto ? null : (walk.move.meta.completion_tokens ?? null),
      latency_ms: walk.auto ? null : (walk.move.meta.latency_ms ?? null),
      created_at: nowIso,
    });

    this.emit("action_completed", {
      action: WALK_TO,
      target_location: walk.targetLocation,
      location: walk.targetLocation,
      source,
      auto: walk.auto,
      outcome,
    });

    if (walk.forAction) {
      const started = this.dispatchMove(walk.forAction);
      if (started) return;
    }
    this.continueAfterWork();
  }

  private beginAction(move: PlannedMove, def: ActionDef, locationId: string): void {
    const startedAtMs = this.simNowMs;
    if (!this.focus) this.maybeStartFocus(move, locationId, startedAtMs);
    let baseDuration = def.duration_sec;
    if (move.action === "smith_item") {
      const recipeSlug = typeof move.params?.recipe_slug === "string" ? move.params.recipe_slug : "";
      baseDuration = this.inventory.smithDuration(recipeSlug) ?? baseDuration;
    } else if (move.action === "repair_item") {
      baseDuration = 20;
    } else if (move.action === "craft_rune") {
      const recipeSlug = typeof move.params?.recipe === "string" ? move.params.recipe : typeof move.params?.recipe_slug === "string" ? move.params.recipe_slug : "";
      baseDuration = this.inventory.runeDuration(recipeSlug) ?? baseDuration;
    }
    // Golf 8: hoge dorst of honger vertraagt Alders acties; nooit ziekte of dood.
    baseDuration = baseDuration * this.careEffectScales().pace;
    // Temporegelaar: ondergrens per categorie, profielschaal en tempobudget.
    const tempoAction =
      move.action === "interact_with_prop" && typeof move.params?.interaction === "string"
        ? move.params.interaction
        : move.action;
    const plan = this.tempo.planAction(tempoAction, baseDuration, { paced: Boolean(move.paced) });
    const durationSec = plan.duration_sec;
    this.lastPlan = plan;
    this.pause = null;
    this.tempoState = this.tempo.updateRuntime(this.tempoState, plan, startedAtMs);
    const endsAtMs = startedAtMs + Math.max(1, durationSec) * 1000;
    const node = this.pathfinder.getNode(locationId);
    this.location = locationId;
    if (this.pathfinder.hasLocation(locationId)) this.lastLocation = locationId;
    // Interieur-acties (enter_building, interact_with_prop) houden Alder op zijn
    // echte positie (de deur of de prop); alleen stadsacties zetten hem op de locatieknoop.
    if (!this.interiors.isInteriorAction(move.action)) {
      this.position = {
        x: round3(node.position.x),
        y: round3(surfaceHeightAt(this.config.town, node.position.x, node.position.z)),
        z: round3(node.position.z),
      };
    }
    this.active = { move, startedAtMs, endsAtMs };
    this.currentAction = move.action;
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = endsAtMs;
    this.awaitingDecision = false;

    let effectiveSpeech: string | null = null;
    if (!move.help) {
      const explicitSpeech = move.speech && move.speech.trim() ? move.speech.trim() : null;
      effectiveSpeech = explicitSpeech;
      if (move.action !== "sleep_roost" && !this.sleeping) {
        try {
          const learnedLine = this.learningBrowser.consumeSpeechLine(new Date(this.simNowMs).toISOString());
          if (learnedLine) effectiveSpeech = learnedLine;
        } catch {
          // Learned speech is best effort and never blocks an action.
        }
      }
      if (move.action === "speak_aloud" && !effectiveSpeech) effectiveSpeech = this.thought;
      if (!effectiveSpeech) {
        effectiveSpeech = pickReaction(def.reactions_nl, [this.day, Math.round(this.minute), move.action, this.ticks]) || null;
      }
      if (move.action === "use_payphone") {
        const call = pickPayphoneCall([this.day, Math.round(this.minute * 100), move.action]);
        move.params = { ...(move.params ?? {}), payphone_call: PAYPHONE_CALLS.indexOf(call) };
        if (!explicitSpeech) effectiveSpeech = call.line;
      }
      move.speech = effectiveSpeech;
    }

    this.beginMusicAction(move, startedAtMs, endsAtMs);

    this.emit("action_started", {
      action: move.action,
      location: locationId,
      label: def.label,
      ends_at: isoFromMs(endsAtMs),
      why: move.why,
      source: move.source,
      ...(this.activeMusic ? { music: { ...this.activeMusic } } : {}),
    });
    this.setSpeech(effectiveSpeech, move.action);
  }

  private refreshRuneStepBonus(): void {
    const scale = this.inventory.runeEffectScale("step_up");
    this.movement.setExtraStepUp(0.04 * scale);
  }

  private applyGatherYield(
    move: PlannedMove,
    def: ActionDef,
    extras: Record<string, unknown>,
    nowIso: string,
  ): void {
    const yields = def.yields;
    if (!yields) return;
    const window = yields.time_window;
    if (window) {
      const hour = Math.floor(normalizeMinute(this.minute) / 60) % 24;
      const start = ((window.start_hour % 24) + 24) % 24;
      const end = ((window.end_hour % 24) + 24) % 24;
      const inWindow = start <= end ? hour >= start && hour < end : hour >= start || hour < end;
      if (!inWindow) {
        extras.gather_blocked = "time_window";
        return;
      }
    }
    const limit = Math.max(1, Math.floor(yields.daily_limit ?? 1));
    if (this.inventory.dailyYieldUsed(this.day, move.action) >= limit) {
      extras.gather_blocked = "daily_limit";
      return;
    }
    const candidates: Array<{ slug: string; qty: number; chance: number }> = [];
    if (yields.pool && yields.pool.length > 0) {
      const idx = stableHash([this.day, Math.round(this.minute * 100), this.ticks, move.action, "pool"]) % yields.pool.length;
      const picked = yields.pool[idx]!;
      candidates.push({ slug: picked.slug, qty: Math.max(1, Math.floor(picked.qty ?? 1)), chance: 1 });
    }
    for (const item of yields.items ?? []) {
      const chance = item.chance === undefined ? 1 : clamp(item.chance, 0, 1);
      if (chance >= 1) {
        candidates.push({ slug: item.slug, qty: Math.max(1, Math.floor(item.qty ?? 1)), chance: 1 });
        continue;
      }
      const roll = stableHash([this.day, Math.round(this.minute * 100), this.ticks, move.action, item.slug]) / 4294967296;
      if (roll < chance) candidates.push({ slug: item.slug, qty: Math.max(1, Math.floor(item.qty ?? 1)), chance });
    }
    const profession = yields.profession ?? "gathering";
    const extraChance = this.professions.bonus(profession, "extra_yield_chance_per_level");
    const toolBonus = Math.max(0, Math.floor(this.inventory.equippedStats().tool_bonus ?? 0));
    if (candidates.length > 0 && toolBonus > 0) candidates[0]!.qty += toolBonus;
    if (candidates.length > 0 && extraChance > 0) {
      const roll = stableHash([this.day, Math.round(this.minute * 100), this.ticks, move.action, "extra"]) / 4294967296;
      if (roll < extraChance) candidates[0]!.qty += 1;
    }
    const runesTriggered: string[] = [];
    for (const [runeSlug, effectKey] of [
      ["rune_ember", "harvest_extra"],
      ["rune_tide", "tide_yield_price"],
    ] as const) {
      if (candidates.length === 0) break;
      if (this.inventory.runeEffectScale(effectKey) <= 0) continue;
      if (this.inventory.dailyYieldUsed(this.day, runeSlug) >= 1) continue;
      candidates[0]!.qty += 1;
      this.inventory.recordDailyYield(this.day, runeSlug, "extra", 1);
      runesTriggered.push(runeSlug);
    }
    const gathered: Array<{ slug: string; qty: number }> = [];
    for (const entry of candidates) {
      const added = this.inventory.addItem({
        slug: entry.slug,
        quantity: entry.qty,
        storage_slot: "satchel",
        source: "scavenged",
        source_note: `Gathered: ${def.label}`,
        day: this.day,
        nowIso,
      });
      if (!added) continue;
      this.emitInventoryUpdated("acquired", entry.slug, entry.qty, "satchel", "scavenged");
      gathered.push({ slug: entry.slug, qty: entry.qty });
    }
    // The daily limit counts gather actions, not individual items from one action.
    if (gathered.length > 0) {
      this.inventory.recordDailyYield(this.day, move.action, gathered[0]!.slug, 1);
    }
    if (runesTriggered.length > 0) extras.runes_triggered = runesTriggered;
    if (gathered.length > 0) {
      extras.gathered_items = gathered;
      extras.gathered_slugs = gathered.map((g) => g.slug);
    } else {
      extras.gather_empty = true;
    }
  }

  private professionActionKey(move: PlannedMove): string {
    const params = move.params ?? {};
    if (move.action === "smith_item") {
      const recipe = typeof params.recipe_slug === "string" ? params.recipe_slug : "";
      return `smith_item:${recipe}`;
    }
    if (move.action === "craft_rune") {
      const recipe = typeof params.recipe === "string" ? params.recipe : typeof params.recipe_slug === "string" ? params.recipe_slug : "";
      return `craft_rune:${recipe}`;
    }
    if (move.action === "enchant_item") {
      return `enchant_item:${String(params.item_slug ?? "")}:${String(params.rune_slug ?? "")}:${String(params.slot ?? "")}`;
    }
    if (move.action === "disenchant_item") {
      return `disenchant_item:${String(params.item_slug ?? "")}:${String(params.slot ?? "")}`;
    }
    if (move.action === "transfer_rune") {
      return `transfer_rune:${String(params.from_slug ?? "")}:${String(params.to_slug ?? "")}:${String(params.slot ?? "")}`;
    }
    if (move.action === "brew_potion" || move.action === "craft_at_station") {
      const ingredients = Array.isArray(params.ingredients)
        ? params.ingredients.filter((x): x is string => typeof x === "string").slice().sort()
        : [];
      const station = typeof params.station === "string" ? params.station : "";
      return `${move.action}:${station}:${ingredients.join("+")}`;
    }
    if (this.interiors.isInteriorAction(move.action)) {
      const desc = this.interiors.describeInteriorMove(move);
      if (desc.ok && desc.kind === "interact" && desc.prop && desc.interaction) {
        return `interior:${desc.prop.id}:${desc.interaction.action}`;
      }
    }
    return move.action;
  }

  private awardProfessionXp(move: PlannedMove, def: ActionDef | null, extras: Record<string, unknown>): void {
    if (move.action === "help_tik") return;
    if (extras.profession_skip === true) return;
    const actionId = this.interiors.isInteriorAction(move.action)
      ? (() => {
          const desc = this.interiors.describeInteriorMove(move);
          return desc.ok && desc.kind === "interact" && desc.interaction ? desc.interaction.action : move.action;
        })()
      : move.action;
    const yieldsProfession = def?.yields?.profession;
    const profession = yieldsProfession ?? this.professions.professionForAction(actionId);
    if (!profession) return;
    const success = extras.brew_success === false || extras.smith_success === false ? false : true;
    const override = typeof extras.profession_xp_override === "number" ? extras.profession_xp_override : null;
    let baseXp = override ?? (this.professions.configFor(profession)?.xp_per_success ?? 1);
    if (profession === "learning") {
      const quill = this.inventory.runeEffectScale("xp_learning");
      if (quill > 0) {
        baseXp = Math.max(1, Math.round(baseXp * (1 + 0.1 * quill)));
        extras.rune_quill_bonus = true;
      }
    }
    const result = this.professions.addXp(profession, baseXp, {
      day: this.day,
      actionKey: this.professionActionKey(move),
      newDiscovery: extras.newly_discovered === true,
    });
    extras.profession = result.profession;
    extras.profession_xp = result.gained;
    extras.profession_level = result.level;
    if (result.leveled_up) extras.profession_level_up = true;
    if (!success) extras.profession_failure = true;
  }

  private completeAction(): void {
    const active = this.active;
    if (!active) return;
    const music = this.activeMusic;
    if (music) this.musicReservations.release(music.instrument, "alder");
    this.activeMusic = null;
    if (this.sleeping) {
      this.active = null;
      this.currentAction = null;
      this.actionStartedAtMs = null;
      this.actionEndsAtMs = null;
      this.interior = null;
      this.interiorWalk = null;
      return;
    }

    this.active = null;
    this.currentAction = null;
    this.actionStartedAtMs = null;
    this.actionEndsAtMs = null;

    const move = active.move;
    const def =
      findActionDef(this.config.town, move.action) ??
      this.interiorActionDef(move) ??
      this.v21ActionDef(move.action) ??
      (move.action === READ_LETTER_BOARD_ACTION ? this.letterBoardActionDef() : null);
    const actionLocation = move.help
      ? (move.target ?? this.location)
      : (locationOfAction(this.config.town, move.action) ?? this.location);
    const nowIso = this.isoNow();

    const needsBefore = cloneNeeds(this.needs);
    const moodBefore = this.mood;
    const energyBefore = this.energy;
    const extras: Record<string, unknown> = {};
    let effectiveSpeech = move.speech;
    let hungNewArt = false;
    let helpCfg: HelpActionConfig | null = null;
    let helpReaction: string | null = null;

    if (move.action === READ_LETTER_BOARD_ACTION) {
      const result = this.letterBoard.readNext({ actor: "alder", now: nowIso });
      if (result.ok) {
        extras.letter_board = {
          read_letter_id: result.letter.id,
          visitor_id: result.letter.visitor_id,
          priority: result.letter.priority,
          count_after: result.board.count,
          read_count: result.board.read_count,
        };
        const line = `I read the letter from ${result.letter.visitor_id}: "${result.letter.text}"`;
        effectiveSpeech = line;
        move.speech = line;
        this.setSpeech(line, move.action);
        this.emit("world_props_updated", { prop: result.prop });
        try {
          this.memoryManager.add({
            text: `I read a letter from ${result.letter.visitor_id} on the Roost board.`,
            kind: "social",
            partition: "social",
            strength: 0.5,
            created_day: this.day,
            meta_json: JSON.stringify({ type: "letter_board_read", letter_id: result.letter.id }),
          });
        } catch {
          // A memory must not block reading the letter.
        }
      } else {
        extras.letter_board = { error: result.error };
      }
    }

    if (move.help) {
      const stored = this.store.getHelpAction(move.help.id);
      helpCfg = this.helpCfg(move.help.kind);
      const actor = stored?.visitor_id ?? "merlijn";
      const payload = stored && isRecord(stored.payload) ? stored.payload : {};
      if (!stored || !stored.applied) {
        const deltas = helpCfg.need_deltas;
        const updatedNeeds = applyNeedDeltas(this.needs, deltas);
        const relief = actionRelief(needsBefore, updatedNeeds);
        this.needs = updatedNeeds;
        this.recentEventBonus = clamp(this.recentEventBonus + bonusForRelief(relief), -0.2, 0.25);
        for (const [needKey, delta] of Object.entries(deltas)) {
          if (typeof delta === "number" && Number.isFinite(delta)) {
            this.store.insertHelpEffect({
              help_action_id: move.help.id,
              effect_type: `need_${needKey}`,
              need_key: needKey as NeedKey,
              delta,
              applied_at: nowIso,
            });
          }
        }
        const rawTaskId = payload.visitor_task_id;
        const taskId = typeof rawTaskId === "number" ? rawTaskId : typeof rawTaskId === "string" ? Number(rawTaskId) : NaN;
        if (Number.isFinite(taskId) && taskId > 0) {
          const task = this.store.getVisitorTask(taskId);
          if (task) {
            if (task.kind === "project") {
              const projectId = typeof payload.project_id === "string" ? payload.project_id : "";
              const project = this.config.help.projects.find((p) => p.id === projectId) ?? this.config.help.projects[0];
              const nextProgress = clamp((task.progress ?? 0) + (project?.step_delta ?? 0.25), 0, 1);
              this.store.updateVisitorTask(taskId, {
                progress: nextProgress,
                status: nextProgress >= 1 ? "completed" : "queued",
                completed_at: nextProgress >= 1 ? nowIso : null,
              });
            } else {
              this.store.updateVisitorTask(taskId, { status: "completed", progress: 1, completed_at: nowIso });
            }
          }
        }
        const rawOfferingId = payload.offering_id;
        const offeringId = typeof rawOfferingId === "number" ? rawOfferingId : typeof rawOfferingId === "string" ? Number(rawOfferingId) : NaN;
        const reaction =
          pickReaction(helpCfg.reaction_nl, [this.day, Math.round(this.minute), move.help.id, this.ticks]) ||
          helpCfg.action_label_nl;
        if (Number.isFinite(offeringId) && offeringId > 0) {
          const offering = this.store.getOffering(offeringId);
          if (offering && offering.status === "pending") {
            this.store.updateOffering(offeringId, { status: "kept", agent_reply: reaction, reviewed_at: nowIso });
          }
        }
        if (move.help.kind === "gift" && this.inventory.available) {
          const giftNote = this.helpNote(payload);
          const giftSlug = this.visitorGiftSlug(payload, giftNote);
          const addedGift = this.inventory.addItem({
            slug: giftSlug,
            quantity: 1,
            storage_slot: "satchel",
            source: "visitor_gift",
            source_note: giftNote || `A gift from ${actor}`,
            day: this.day,
            nowIso,
          });
          if (addedGift) {
            this.emitInventoryUpdated("acquired", giftSlug, 1, "satchel", "visitor_gift");
            extras.gift_item_slug = addedGift.item.slug;
            extras.gift_item_name = addedGift.item.name;
          }
        }
        const note = this.helpNote(payload);
        const template = helpCfg.memory_template_nl || "{actor} helped me.";
        let memoryText = template.replace(/\{actor\}/g, actor).replace(/\{note\}/g, note || "something kind");
        if (isLegacyDutchText(memoryText)) memoryText = this.englishHelpMemoryText(move.help.kind, actor);
        const memory = this.memoryManager.add({
          text: memoryText,
          kind: "social",
          partition: "social",
          strength: 0.7,
          created_day: this.day,
          created_at: nowIso,
          meta_json: JSON.stringify({
            type: "help_completed",
            actor,
            help_action_id: move.help.id,
            kind: move.help.kind,
            effects: deltas,
            tick: this.ticks,
            world_day: this.day,
            world_minute: this.minute,
            location: actionLocation,
          }),
        });
        const updatedHelp = this.store.updateHelpAction(move.help.id, {
          status: "completed",
          end_tick: this.ticks,
          applied: true,
          result_text: reaction,
        });
        extras.help_action_id = move.help.id;
        extras.help_kind = move.help.kind;
        extras.help_actor = actor;
        extras.help_effects = deltas;
        this.recordWorldEvent("help_completed", `A visitor helped with ${move.help.kind.replace(/_/g, " ")}.`);
        extras.memory_id = memory.id;
        extras.help_status = updatedHelp?.status ?? "completed";
        this.emit("help", {
          help_action: updatedHelp ?? { ...(stored ?? {}), id: move.help.id, status: "completed", result_text: reaction },
          effects: deltas,
          memory_id: memory.id,
        });
        try {
          this.callbacks.onHelpCompleted?.({
            help_action_id: move.help.id,
            kind: move.help.kind,
            actor,
            effect_summary: helpCfg.effect_summary_nl,
            fallback_text: reaction,
            note: note || null,
          });
        } catch {
          // Een LLM-reactie mag de wereld nooit breken.
        }
        helpReaction = reaction;
      } else {
        const fallbackReaction =
          pickReaction(helpCfg.reaction_nl, [this.day, Math.round(this.minute), move.help.id, this.ticks]) ||
          helpCfg.action_label_nl;
        helpReaction = stored.result_text ?? fallbackReaction;
        this.store.updateHelpAction(move.help.id, { status: "completed", end_tick: this.ticks });
        extras.help_action_id = move.help.id;
        extras.help_kind = move.help.kind;
      }
      effectiveSpeech = helpReaction;
    } else if (def) {
      const updatedNeeds = applyActionNeedDeltas(this.needs, def);
      const relief = actionRelief(needsBefore, updatedNeeds);
      this.needs = updatedNeeds;
      this.recentEventBonus = clamp(this.recentEventBonus + bonusForRelief(relief), -0.2, 0.25);
    }

    if (move.action === "speak_aloud" && !effectiveSpeech) effectiveSpeech = this.thought;
    if (move.action === "speak_aloud") move.speech = effectiveSpeech;

    if (move.action === "reply_to_offering") {
      const offeringInfo = this.handleOfferingReply(move, effectiveSpeech, nowIso);
      if (offeringInfo) {
        extras.offering_id = offeringInfo.offering.id;
        extras.offering_status = offeringInfo.offering.status;
        if (offeringInfo.task_id !== null) extras.waiting_room_task_id = offeringInfo.task_id;
      }
    }

    if (move.action === "help_tik") {
      if (this.companion.helpUp()) {
        const companion = this.companion.getState();
        extras.companion = companion;
        this.emit("companion", { companion, reason: "helped" });
      }
    }

    if (this.isInventoryAction(move.action)) {
      const v21Speech = this.applyV21Action(move, nowIso, extras);
      if (v21Speech) {
        effectiveSpeech = v21Speech;
        move.speech = v21Speech;
        this.setSpeech(v21Speech, move.action);
      }
    }
    if (move.action === "post_bounty") {
      const params = isRecord(move.params) ? move.params : {};
      const rawDraft = isRecord(params.request) ? params.request : params;
      const draft = { ...rawDraft, channel: "bounty_board" };
      const submitted = this.makerProtocol.submit(draft, this.day);
      if (submitted.ok && submitted.request) {
        extras.bounty_board_request_id = submitted.request.id;
        extras.bounty_board_request_type = submitted.request.request_type;
        extras.bounty_board_title = submitted.request.title;
        const board = buildBountyBoardPayload(this.config, this.repo.listMakerRequests());
        extras.bounty_board_cards = board.board.occupied;
        this.emit("bounty_board_updated", board);
        effectiveSpeech = `Pinned "${submitted.request.title}" on the Bounty Board.`;
        move.speech = effectiveSpeech;
        this.setSpeech(effectiveSpeech, move.action);
      } else {
        extras.bounty_board_error = submitted.reason ?? "maker_request_rejected";
      }
    }
    if (!move.help && def?.yields && !this.isInventoryAction(move.action)) {
      this.applyGatherYield(move, def, extras, nowIso);
    }
    if (!move.help) {
      this.awardProfessionXp(move, def, extras);
      const worn = this.inventory.wearEquipped(1);
      if (worn.length > 0) extras.worn_items = worn.map((w) => ({ slug: w.item_slug, durability: w.durability }));    }
    if (this.repo.available && canonicalLocationId(actionLocation) === "the_edge") {
      extras.boundary_curiosity = this.repo.addBoundaryCuriosity(1);
    }

    if (this.interiors.isInteriorAction(move.action)) {
      const desc = this.interiors.describeInteriorMove(move);
      if (desc.ok) {
        extras.interior_building = desc.room.building_id;
        if (desc.kind === "enter") {
          this.worldProps.update(`door:${desc.room.building_id}`, { open: true }, { actor: "alder", now: nowIso });
          const scope = this.movement.roomKey(desc.room.building_id);
          const entry = this.movement.nearestFreePoint(scope, desc.room.entry_point.x, desc.room.entry_point.z);
          this.interior = {
            building_id: desc.room.building_id,
            prop_id: null,
            x: round3(entry.x),
            z: round3(entry.z),
          };
          // Binnen blijft de buitenpositie staan; alleen de vloerhoogte gaat naar de kamervloer.
          this.position = { ...this.position, y: desc.room.entry_point.y ?? 0 };
          this.alderYaw = Math.PI;
          const roomId = canonicalRoomId(desc.room.building_id);
          if (roomId) {
            this.repo.setAgentRoom(roomId);
            this.lastSavedRoom = roomId;
            this.emit("interior_transition", {
              building_id: desc.room.building_id,
              location_id: canonicalLocationId(desc.room.location_id),
              room_id: roomId,
              direction: "inside",
              position: {
                x: round3(entry.x),
                y: desc.room.entry_point.y ?? 0,
                z: round3(entry.z),
              },
            });
          }
        } else if (desc.kind === "exit") {
          this.worldProps.update(`door:${desc.room.building_id}`, { open: false }, { actor: "alder", now: nowIso });
          this.interior = null;
          this.interiorWalk = null;
          this.location = desc.room.location_id;
          this.lastLocation = desc.room.location_id;
          const outside = this.movement.nearestFreePoint(null, desc.room.outside_door.x, desc.room.outside_door.z);
          this.position = {
            x: round3(outside.x),
            y: round3(surfaceHeightAt(this.config.town, outside.x, outside.z)),
            z: round3(outside.z),
          };
          this.alderYaw = 0;
          this.repo.setAgentRoom(null);
          this.lastSavedRoom = null;
          const roomId = canonicalRoomId(desc.room.building_id);
          if (roomId) {
            this.emit("interior_transition", {
              building_id: desc.room.building_id,
              location_id: canonicalLocationId(desc.room.location_id),
              room_id: roomId,
              direction: "outside",
              position: { ...this.position },
            });
          }
        } else if (desc.kind === "interact" && desc.prop && desc.interaction) {
          extras.prop_id = desc.prop.id;
          extras.interaction = desc.interaction.action;
          if (this.interior) this.interior.prop_id = desc.prop.id;
          if (/cabinet/i.test(desc.prop.id)) {
            this.worldProps.update(
              `cabinet:${desc.room.building_id}:${desc.prop.id}`,
              { open: true },
              { actor: "alder", now: nowIso },
            );
          }
          const bankResult = this.bank.applyAlderAction(desc.interaction.action, {
            day: this.day,
            nowIso,
            params: move.params ?? {},
          });
          if (bankResult) {
            extras.bank_action = desc.interaction.action;
            extras.bank = bankResult.snapshot;
            extras.bank_ok = bankResult.ok;
            effectiveSpeech = bankResult.message;
            move.speech = bankResult.message;
            this.setSpeech(bankResult.message, move.action);
          }
        } else if (desc.kind === "walk" && desc.prop) {
          extras.prop_id = desc.prop.id;
          if (this.interior) this.interior.prop_id = desc.prop.id;
        }
      }
    }

    // An instrument Alder picks himself leaves a playable piece; autopilot practice does not.
    const effectiveAction = effectiveMusicAction(move);
    const namedActionDef = findActionDef(this.config.town, effectiveAction);
    const playedInstrument = PLAY_MUSIC_ACTION.test(effectiveAction) ? effectiveAction.slice("play_".length) : null;
    const chosenMusicArtifact = playedInstrument !== null && move.source === "small_model";
    const artifactKind =
      (def?.creates_artifact as CreativeArtifactKind | undefined) ??
      (namedActionDef?.creates_artifact as CreativeArtifactKind | undefined) ??
      (chosenMusicArtifact ? "music_patch" : null);
    const floppyRun = move.action === "run_floppy";
    const effectiveArtifactKind: CreativeArtifactKind | null = floppyRun ? "code" : artifactKind;
    if (effectiveArtifactKind) {
      const kind = effectiveArtifactKind;
      const params: Record<string, unknown> = { ...(move.params ?? {}) };
      let avoidMotifs: string[];
      if (kind === "music_patch") {
        // Recent music gives the generator names, instruments and instrument/key combos to avoid.
        avoidMotifs = this.store
          .listArtifacts({ kind: "music_patch", limit: 10 })
          .flatMap((artifact) => {
            try {
              const parsed = JSON.parse(artifact.content) as {
                name?: unknown;
                instrument?: unknown;
                root?: unknown;
                scale?: unknown;
                with?: unknown;
              };
              const tokens: string[] = [];
              if (typeof parsed.name === "string" && parsed.name.trim()) tokens.push(parsed.name.trim());
              if (typeof parsed.instrument === "string" && parsed.instrument.trim()) {
                const inst = parsed.instrument.trim();
                tokens.push(`instrument:${inst}`);
                tokens.push(`combo:${inst}|${String(parsed.root ?? "").trim()}|${String(parsed.scale ?? "").trim()}`);
              }
              if (typeof parsed.with === "string" && parsed.with.trim()) tokens.push(`instrument:${parsed.with.trim()}`);
              if (tokens.length > 0) return tokens;
            } catch {
              // geen geldige muziek-JSON; val terug op de titel
            }
            return [artifact.title.replace(/^(Klankpatch|Sound patch):\s*/i, "").trim()];
          })
          .filter((token) => token.length > 0);
        if (PLAY_MUSIC_ACTION.test(effectiveAction)) {
          if (!params.instrument) params.instrument = effectiveAction.slice("play_".length);
        } else if (effectiveAction === "patch_synth" && !params.instrument) {
          params.instrument = "synth";
        } else if (COMPOSE_MUSIC_ACTIONS.has(effectiveAction) && !params.instrument) {
          const lastUsed = new Set(
            avoidMotifs
              .filter((token) => token.startsWith("instrument:"))
              .map((token) => token.slice("instrument:".length)),
          );
          const choices = ["kalimba", "glockenspiel", "handpan", "ocarina", "frame_drum", "piano", "harp"].filter(
            (name) => !lastUsed.has(name),
          );
          params.instrument = choices.length > 0 ? choices[(this.day + Math.round(this.minute)) % choices.length]! : "kalimba";
        }
      } else {
        avoidMotifs = this.store
          .listArtifacts({ kind: "drawing", limit: 10 })
          .map((artifact) => {
            try {
              const parsed = JSON.parse(artifact.content) as { motif?: unknown };
              if (typeof parsed.motif === "string" && parsed.motif.trim()) return parsed.motif.trim();
            } catch {
              // geen geldige tekening-JSON; val terug op de titel
            }
            return artifact.title.replace(/^Schets:\s*/i, "").trim();
          })
          .filter((motif) => motif.length > 0);
      }
      if (kind === "drawing" && typeof params.provenance_at !== "string") {
        params.provenance_at = new Date(this.simNowMs).toISOString();
      }
      const generationArgs = {
        seed: seedForArtifact([
          this.day,
          Math.round(this.minute * 100),
          Math.round(this.simNowMs / 1000),
          move.action,
          this.ticks,
        ]),
        palette: this.config.town.palette,
        params,
        thought: this.thought,
        speech: effectiveSpeech,
        avoidMotifs,
      };
      const draft = floppyRun
        ? (() => {
            const content = generateFloppyContent(generationArgs);
            return { kind: "code" as const, title: content.title, content: JSON.stringify(content) };
          })()
        : createArtifactDraft(kind, generationArgs);
      const artifact = this.store.insertArtifact({
        kind: draft.kind,
        title: draft.title,
        content: draft.content,
        world_day: this.day,
        created_at: nowIso,
      });
      extras.artifact_id = artifact.id;
      extras.artifact_kind = artifact.kind;
      if (floppyRun) extras.floppy = { title: draft.title, mandelbrot: true };
      this.emit("artifact", { artifact });
      if (artifact.kind === "drawing" && this.repo.available) {
        const wall = this.repo.assignWallSlot(artifact.id);
        extras.wall_slot = wall.wall_slot;
        extras.archived_to_ruins = wall.archived_to_ruins;
        this.emit("wall_art_updated", {
          artifact_id: artifact.id,
          wall_slot: wall.wall_slot,
          title: artifact.title,
          image_url: null,
          archived_to_ruins: wall.archived_to_ruins,
        });
        this.recordWorldEvent("new_art", "A new drawing was hung on the archive wall.");
        hungNewArt = true;
      }
    }

    this.recomputeVitals();
    if (move.help && helpReaction) this.setSpeech(helpReaction, move.action);
    if (move.action === "speak_aloud" && effectiveSpeech) this.setSpeech(effectiveSpeech, "speak_aloud");
    const outcome = {
      mood_before: moodBefore,
      energy_before: energyBefore,
      mood_after: this.mood,
      energy_after: this.energy,
    };
    if (this.focus) {
      extras.focus_domain = this.focus.domain;
      extras.focus_goal = this.focus.goal;
      extras.focus_started_at = isoFromMs(this.focus.startedAtMs);
    }
    if (typeof move.params?.interaction === "string") extras.interaction = move.params.interaction;
    if (move.action === "use_payphone") {
      const storedIndex = typeof move.params?.payphone_call === "number" ? move.params.payphone_call : -1;
      extras.payphone =
        storedIndex >= 0 && storedIndex < PAYPHONE_CALLS.length
          ? PAYPHONE_CALLS[storedIndex]!
          : pickPayphoneCall([this.day, Math.round(this.minute * 100), move.action]);
    }
    if (music) {
      extras.music = {
        action: music.action,
        instrument: music.instrument,
        role: "leader",
        duet: music.duet,
        with: music.with,
        follower: music.follower,
        follower_role: music.follower ? "follower" : null,
        follower_offset_ms: music.follower_offset_ms,
        follower_starts_at_ms: music.follower ? music.started_at_ms + music.follower_offset_ms : null,
        bpm: music.bpm,
        started_at_ms: music.started_at_ms,
        ends_at_ms: music.ends_at_ms,
        reservation: {
          instrument: music.instrument,
          leader: "alder",
          follower: music.follower,
          released_at_completion: true,
        },
      };
    }

    const isQueued = move.source === "queued";
    const logInput: ActionLogInput = {
      world_day: this.day,
      world_minute: this.minute,
      action_type: move.action,
      target_location: actionLocation,
      payload_json: JSON.stringify({
        outcome,
        needs_before: needsBefore,
        needs_after: cloneNeeds(this.needs),
        ...extras,
      }),
      reason_why: move.why,
      speech: effectiveSpeech,
      decision_source: move.source,
      model_name: isQueued ? null : (move.meta.model_name ?? null),
      prompt_tokens: isQueued ? null : (move.meta.prompt_tokens ?? null),
      completion_tokens: isQueued ? null : (move.meta.completion_tokens ?? null),
      latency_ms: isQueued ? null : (move.meta.latency_ms ?? null),
      created_at: nowIso,
    };
    this.store.insertActionLog(logInput);

    if (this.residentWantsEnabled && move.params && move.params.want_id !== undefined) {
      const rawWantId = move.params.want_id;
      const rawStep = move.params.want_step;
      const wantId = typeof rawWantId === "number" ? rawWantId : Number(rawWantId);
      const stepIndex = typeof rawStep === "number" ? rawStep : Number(rawStep ?? 0);
      if (Number.isInteger(wantId) && wantId > 0) {
        const step = this.residentWants.completeAlderStep(
          wantId,
          Number.isFinite(stepIndex) ? Math.max(0, Math.floor(stepIndex)) : 0,
          nowIso,
        );
        if (step.want) {
          if (step.fulfilled && step.want.reaction) this.setSpeech(step.want.reaction, move.action);
          this.emit("resident_wants_updated", {
            wants: [step.want],
            residents: this.residentWants.summarizeResidents(this.needs),
          });
        }
      }
    }

    this.emit("action_completed", {
      action: move.action,
      location: actionLocation,
      label: move.help ? (helpCfg?.action_label_nl ?? move.action) : (def?.label ?? move.action),
      source: move.source,
      outcome,
      artifact_id: extras.artifact_id ?? null,
      offering_id: extras.offering_id ?? null,
      help_action_id: extras.help_action_id ?? null,
      help_kind: extras.help_kind ?? null,
      ...(extras.music ? { music: extras.music } : {}),
      ...(extras.letter_board ? { letter_board: extras.letter_board } : {}),
    });
    this.emit("action_toast", {
      icon: ACTION_TOAST_ICONS[move.action] ?? (def?.creates_artifact ? "spark" : "gear"),
      label: move.help ? (helpCfg?.action_label_nl ?? move.action) : (def?.label ?? move.action),
      world_time: formatClock(this.minute),
      action: move.action,
      source: move.source,
    });

    if (move.help) {
      this.continueAfterWork();
      return;
    }
    if (this.focus) {
      this.focus.actionsCompleted += 1;
      this.updateFocus(this.simNowMs);
      if (this.focus) {
        this.continueFocus();
        return;
      }
    }
    // Deur oversteken is een overgang, geen werkactie: geen idle-pauze ertussen,
    // zodat een enter gevolgd door een prop-actie direct doorloopt.
    if (move.action === "enter_building" || move.action === "exit_building") {
      this.continueAfterWork();
      return;
    }
    this.beginPauseAfterAction(move.action, actionLocation, nowIso);
    if (hungNewArt) this.requestDecision("new_art");
  }

  /** Start na een actie een pauze (of echte rustpauze) met idlemicrogedrag. */
  private beginPauseAfterAction(action: string, locationId: string, nowIso: string, tempoAction: string = action): void {
    if (this.focus) {
      this.continueFocus();
      return;
    }
    const plan = this.lastPlan && this.lastPlan.action === tempoAction
      ? this.lastPlan
      : this.tempo.planAction(tempoAction, 1);
    const pause = this.tempo.pauseFor(this.tempoState, plan, this.simNowMs, this.ticks + this.day * 1000);
    const pauseDurationSec = pause.durationSec * this.careEffectScales().pace;
    if (pauseDurationSec <= 0) {
      this.continueAfterWork();
      return;
    }
    const startedAtMs = this.simNowMs;
    const untilMs = startedAtMs + Math.round(pauseDurationSec * 1000);
    this.pause = {
      startedAtMs,
      untilMs,
      micro: pause.micro,
      afterAction: action,
      category: plan.category,
      isRest: pause.isRest,
    };
    this.tempoState = {
      ...this.tempoState,
      actions_since_rest: pause.isRest ? 0 : this.tempoState.actions_since_rest,
      last_micro_id: pause.micro.id,
      pause_count: this.tempoState.pause_count + 1,
      micro_count: this.tempoState.micro_count + 1,
      rest_count: this.tempoState.rest_count + (pause.isRest ? 1 : 0),
      total_pause_ms: this.tempoState.total_pause_ms + Math.round(pauseDurationSec * 1000),
    };
    this.currentAction = "idle_micro";
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = untilMs;
    this.awaitingDecision = false;
    this.idleSinceMs = untilMs;
    this.emit("action_started", {
      action: "idle_micro",
      location: locationId,
      label: pause.micro.label,
      ends_at: isoFromMs(untilMs),
      why: pause.isRest ? "Tempobudget op: echte rustpauze." : "Pauze tussen twee acties.",
      source: "autopilot",
    });
    // Laat het brein tijdens de pauze al nadenken; de beslissing wacht in de queue tot de pauze klaar is.
    this.requestDecision("action_complete");
    void nowIso;
  }

  /** Rondt een pauze af, logt het idlemicrogedrag en gaat daarna verder. */
  private finishPause(): void {
    const pause = this.pause;
    if (!pause) return;
    this.pause = null;
    this.currentAction = null;
    this.actionStartedAtMs = null;
    this.actionEndsAtMs = null;
    const durationSec = Math.max(1, Math.round((pause.untilMs - pause.startedAtMs) / 1000));
    const nowIso = this.isoNow();
    try {
      this.store.insertActionLog({
        world_day: this.day,
        world_minute: this.minute,
        action_type: "idle_micro",
        target_location: this.location,
        payload_json: JSON.stringify({
          micro_id: pause.micro.id,
          label: pause.micro.label,
          after_action: pause.afterAction,
          category: pause.category,
          rest: pause.isRest,
          duration_sec: durationSec,
        }),
        reason_why: pause.isRest ? "Tempobudget op: echte rustpauze." : "Pauze tussen twee acties.",
        speech: pause.micro.thought,
        decision_source: "autopilot",
        created_at: nowIso,
      });
    } catch {
      // een mislukte log mag de simulatie niet blokkeren
    }
    this.emit("action_completed", {
      action: "idle_micro",
      location: this.location,
      label: pause.micro.label,
      source: "autopilot",
      outcome: pause.isRest ? "rest" : "pause",
    });
    this.continueAfterWork();
  }

  /* --------------------------------- focus ---------------------------------- */

  private focusDomainForMove(move: PlannedMove): string | null {
    const direct = this.tempo.focusDomainFor(move.action);
    if (direct) return direct;
    const interaction = typeof move.params?.interaction === "string" ? move.params.interaction : null;
    return interaction ? this.tempo.focusDomainFor(interaction) : null;
  }

  /** Start een focus-sessie als het brein op een alchemy- of muziekactie om een blok vraagt. */
  private maybeStartFocus(move: PlannedMove, locationId: string, nowMs: number): void {
    const params = move.params ?? {};
    const requested =
      params.focus_minutes !== undefined || params.focus === true || params.focus_goal !== undefined;
    if (!requested) return;
    const domainId = this.focusDomainForMove(move);
    if (!domainId) return;
    const domain = this.tempo.focusDomain(domainId);
    if (!domain) return;
    const minutes = this.tempo.resolveFocusMinutes(params.focus_minutes);
    const rawGoal = typeof params.focus_goal === "string" ? params.focus_goal.trim() : "";
    const goal = (rawGoal || move.why || `Work on ${domain.label.toLowerCase()}`).slice(0, 160);
    this.focus = {
      domain: domainId,
      label: domain.label,
      goal,
      locationId,
      startedAtMs: nowMs,
      endsAtMs: nowMs + minutes * 60_000,
      plannedMinutes: minutes,
      actionsCompleted: 0,
      nextIndex: 0,
    };
    this.queue = [];
  }

  /** Controleer of de sessie vanzelf eindigt of door een urgente behoefte moet stoppen. */
  private updateFocus(nowMs: number): void {
    const focus = this.focus;
    if (!focus) return;
    if (this.sleeping) {
      this.endFocus("interrupted", "sleep", "sleep", nowMs);
      return;
    }
    if (nowMs >= focus.endsAtMs) {
      this.endFocus("completed", null, null, nowMs);
      return;
    }
    const urgent = this.tempo.urgentFocusInterrupt(this.needs, {
      companionFlipped: this.companion.isFlipped(),
    });
    if (urgent) this.endFocus("interrupted", urgent.key, urgent.label, nowMs);
  }

  private endFocus(
    reason: "completed" | "interrupted",
    interruptedBy: string | null,
    interruptedLabel: string | null,
    nowMs: number,
  ): void {
    const focus = this.focus;
    if (!focus) return;
    this.focus = null;
    this.lastFocusOutcome = {
      domain: focus.domain,
      label: focus.label,
      goal: focus.goal,
      planned_minutes: focus.plannedMinutes,
      started_at: isoFromMs(focus.startedAtMs),
      ended_at: isoFromMs(nowMs),
      actual_sec: Math.max(0, Math.round(((nowMs - focus.startedAtMs) / 1000) * 100) / 100),
      actions_completed: focus.actionsCompleted,
      ended_reason: reason,
      interrupted_by: interruptedBy,
      interrupted_label: interruptedLabel,
    };
  }

  /** Zet de sessie voort met dezelfde activiteit; geen pauze en geen nieuwe LLM-beslissing. */
  private continueFocus(): void {
    const focus = this.focus;
    if (!focus) {
      this.continueAfterWork();
      return;
    }
    this.updateFocus(this.simNowMs);
    if (!this.focus) {
      this.continueAfterWork();
      return;
    }
    const candidates = this.focusCandidates(focus);
    if (candidates.length === 0) {
      this.endFocus("interrupted", "no_action", "no action available", this.simNowMs);
      this.continueAfterWork();
      return;
    }
    const count = candidates.length;
    for (let offset = 0; offset < count; offset += 1) {
      const idx = (focus.nextIndex + offset) % count;
      const move = candidates[idx]!;
      focus.nextIndex = (idx + 1) % count;
      if (this.dispatchMove(move)) return;
    }
    this.endFocus("interrupted", "no_action", "no action available", this.simNowMs);
    this.continueAfterWork();
  }

  /** Kandidaten voor een lopende sessie: één domein, bij voorkeur op de huidige plek. */
  private focusCandidates(focus: EngineFocusState): PlannedMove[] {
    const domain = this.tempo.focusDomain(focus.domain);
    if (!domain) return [];
    const list = domain.session_actions && domain.session_actions.length > 0 ? domain.session_actions : domain.actions;
    const why = `Continue ${focus.label.toLowerCase()} focus: ${focus.goal}`;
    const makeMove = (action: string, target: string | null, params: Record<string, unknown>): PlannedMove => ({
      action,
      target,
      params,
      why,
      speech: null,
      source: "autopilot",
      meta: { source: "autopilot", trigger: "action_complete" },
    });
    const interiorMoves: { building: string; move: PlannedMove }[] = [];
    const townMoves: { location: string | null; move: PlannedMove }[] = [];
    const seen = new Set<string>();
    for (const actionId of list) {
      const townDef = findActionDef(this.config.town, actionId);
      if (townDef) {
        const loc = locationOfAction(this.config.town, actionId) ?? focus.locationId ?? null;
        const key = `town:${actionId}`;
        if (!seen.has(key)) {
          seen.add(key);
          townMoves.push({ location: loc, move: makeMove(actionId, loc, {}) });
        }
      }
      for (const room of this.interiors.listRooms()) {
        for (const prop of room.props) {
          for (const inter of prop.interactions) {
            if (inter.action !== actionId) continue;
            const key = `interior:${room.building_id}:${prop.id}:${inter.action}`;
            if (seen.has(key)) continue;
            seen.add(key);
            interiorMoves.push({
              building: room.building_id,
              move: makeMove("interact_with_prop", prop.id, {
                building_id: room.building_id,
                interaction: inter.action,
              }),
            });
          }
        }
      }
    }
    const currentBuilding = this.interior?.building_id ?? null;
    const currentLocation = this.location;
    if (currentBuilding) {
      const inRoom = interiorMoves.filter((m) => m.building === currentBuilding).map((m) => m.move);
      if (inRoom.length > 0) return inRoom;
    }
    const atPlace = townMoves.filter((m) => m.location === currentLocation).map((m) => m.move);
    const sameRoomInterior = interiorMoves
      .filter((m) => {
        const room = this.interiors.getRoom(m.building);
        return room ? room.location_id === currentLocation : false;
      })
      .map((m) => m.move);
    const restTown = townMoves.filter((m) => m.location !== currentLocation).map((m) => m.move);
    const restInterior = interiorMoves
      .filter((m) => {
        const room = this.interiors.getRoom(m.building);
        return room ? room.location_id !== currentLocation : true;
      })
      .map((m) => m.move);
    return [...atPlace, ...sameRoomInterior, ...restTown, ...restInterior];
  }

  /* ------------------------------ interieur-acties ------------------------------ */

  private interiorActionDef(move: PlannedMove): ActionDef | null {
    if (!this.interiors.isInteriorAction(move.action)) return null;
    const desc = this.interiors.describeInteriorMove(move);
    if (!desc.ok) return null;
    if (desc.kind === "enter") return this.interiors.enterDef(desc.room);
    if (desc.kind === "exit") return this.interiors.exitDef(desc.room);
    if (desc.kind === "walk") return this.interiors.walkDef();
    if (desc.kind === "interact" && desc.interaction) return this.interiors.interactionDef(desc.interaction);
    return null;
  }

  private dispatchInteriorMove(move: PlannedMove): boolean {
    const desc = this.interiors.describeInteriorMove(move);
    if (!desc.ok) return false;
    if (this.musicBlocked(move)) return false;
    const room = desc.room;
    const building = room.building_id;

    if (desc.kind === "enter") {
      if (this.interior) return false;
      if (this.location !== room.location_id) {
        if (!this.pathfinder.isLocationOpen(room.location_id)) return false;
        return this.beginWalk(move, room.location_id, move, true);
      }
      // Loop eerst over straat naar de buitendeur en stap dan pas naar binnen.
      const doorPoint = { x: room.outside_door.x, z: room.outside_door.z };
      const atDoor = Math.hypot(this.position.x - doorPoint.x, this.position.z - doorPoint.z) <= 0.6;
      if (!atDoor) {
        return this.beginWalkToPoint(move, room.location_id, doorPoint, move, true, false);
      }
      this.alderYaw = Math.PI;
      this.beginAction(move, this.interiors.enterDef(room), this.location);
      return true;
    }

    if (desc.kind === "exit") {
      if (!this.interior || this.interior.building_id !== building) return false;
      const exit = room.exit_point ?? { x: room.exit_trigger.x, y: 0, z: room.exit_trigger.z };
      return this.startInteriorWalk(move, room, { x: exit.x, z: exit.z }, move);
    }

    const prop = desc.prop;
    if (!prop) return false;
    if (this.interior && this.interior.building_id !== building) return false;
    if (!this.interior) {
      // Niet teleporteren: dezelfde route als enter_building (straat -> deur -> enter-actie),
      // en daarna pakt de queue deze prop-actie weer op.
      const enterMove: PlannedMove = {
        action: "enter_building",
        target: building,
        params: {},
        why: move.why,
        speech: null,
        source: move.source,
        meta: move.meta,
      };
      this.queue.unshift(move);
      if (this.dispatchInteriorMove(enterMove)) return true;
      const queuedIndex = this.queue.indexOf(move);
      if (queuedIndex >= 0) this.queue.splice(queuedIndex, 1);
      return false;
    }

    const ix = prop.interact_point[0];
    const iz = prop.interact_point[2];
    const atProp = Math.hypot(this.interior.x - ix, this.interior.z - iz) <= 0.5;

    if (desc.kind === "walk") {
      return this.startInteriorWalk(move, room, { x: ix, z: iz }, null);
    }

    if (!atProp) {
      return this.startInteriorWalk(move, room, { x: ix, z: iz }, move);
    }
    if (!desc.interaction) return false;
    this.alderYaw = Math.atan2(prop.position[0] - this.interior.x, prop.position[2] - this.interior.z);
    const nextParams = {
      ...move.params,
      building_id: building,
      prop_id: prop.id,
      interaction: desc.interaction.action,
    };
    move.params = nextParams;
    this.beginAction(move, this.interiors.interactionDef(desc.interaction), this.location);
    return true;
  }

  private startInteriorWalk(
    move: PlannedMove,
    room: InteriorRoomDef,
    target: { x: number; z: number },
    forAction: PlannedMove | null,
  ): boolean {
    if (!this.interior) return false;
        const scope = this.movement.roomKey(room.building_id);
    const from = { x: this.interior.x, z: this.interior.z };
    const freeTarget = this.movement.nearestFreePoint(scope, target.x, target.z);
    const planned = this.movement.planRoute(scope, from, freeTarget);
    if (planned.length < 2) return false;
    const path = planned;
    const total = routeDistance(path);
    const dest = { ...path[path.length - 1]! };
    const startedAtMs = this.simNowMs;

    const endsAtMs = startedAtMs + Math.max(600, (total / (1.9 * this.tempo.profile().walk_speed_scale)) * 1000);
    this.interiorWalk = {
      move,
      target: dest,
      forAction,
      path,
      route: path,
      routeIndex: 1,
      stuckMs: 0,
      lastX: from.x,
      lastZ: from.z,
      totalDistance: total,
      startedAtMs,
      endsAtMs,
    };
    this.currentAction = move.action;
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = endsAtMs;
    this.awaitingDecision = false;
    if (move.speech && move.speech.trim()) this.setSpeech(move.speech, move.action);
    else this.setSpeech(null);
    this.emit("action_started", {
      action: move.action === "exit_building" ? "exit_building" : move.action === "enter_building" ? "enter_building" : "walk_to_prop",
      location: room.location_id,
      label: `Inside ${room.name_nl}`,
      why: move.why,
      source: move.source,
    });
    return true;
  }

  private advanceInteriorWalk(dtMs: number = this.tickMs): void {
    const walk = this.interiorWalk;
    if (!walk || !this.interior) {
      this.interiorWalk = null;
      return;
    }
    const scope = this.movement.roomKey(this.interior.building_id);
    const dt = Math.max(0, dtMs) / 1000;
    const speed = 1.9 * this.tempo.profile().walk_speed_scale;
    const targetPoint = { x: walk.target.x, z: walk.target.z };
    if (!walk.route || walk.route.length < 2) {
      walk.route = this.movement.planRoute(scope, { x: this.interior.x, z: this.interior.z }, targetPoint);
      walk.routeIndex = 1;
    }
    if (!walk.route || walk.route.length < 2) {
      walk.route = [{ x: this.interior.x, z: this.interior.z }, targetPoint];
      walk.routeIndex = 1;
    }

    let budget = speed * dt;
    let movedAny = false;
    let desiredYaw = this.alderYaw;
    let idx = walk.routeIndex ?? 1;
    const prevX = this.interior.x;
    const prevZ = this.interior.z;
    for (let iter = 0; iter < 6 && budget > 1e-4; iter += 1) {
      if (idx >= walk.route.length) break;
      const wp = walk.route[idx]!;
      let px = this.interior.x;
      let pz = this.interior.z;
      let dx = wp.x - px;
      let dz = wp.z - pz;
      let dist = Math.hypot(dx, dz);
      if (dist <= 0.03) {
        idx += 1;
        continue;
      }
      const moveDist = Math.min(budget, dist);
      desiredYaw = Math.atan2(dx, dz);
      const result = this.movement.move(scope, px, pz, (dx / dist) * moveDist, (dz / dist) * moveDist);
      const actual = Math.hypot(result.x - px, result.z - pz);
      if (actual > 0.001) {
        this.interior.x = result.x;
        this.interior.z = result.z;
        movedAny = true;
      }
      budget -= actual;
      dx = wp.x - this.interior.x;
      dz = wp.z - this.interior.z;
      dist = Math.hypot(dx, dz);
      if (dist <= 0.1) {
        idx += 1;
        continue;
      }
      if (actual < moveDist * 0.35) break;
    }
    walk.routeIndex = idx;
    this.interior.x = round3(this.interior.x);
    this.interior.z = round3(this.interior.z);
    if (movedAny) {
      this.alderYaw += shortestAngle(desiredYaw, this.alderYaw) * (1 - Math.exp(-10 * dt));
    }
    const stepMoved = Math.hypot(this.interior.x - prevX, this.interior.z - prevZ);
    if (stepMoved < speed * dt * 0.12) walk.stuckMs = (walk.stuckMs ?? 0) + dtMs;
    else {
      walk.stuckMs = 0;
      walk.stuckRetries = 0;
    }
    if ((walk.stuckMs ?? 0) >= 900) {
      walk.stuckRetries = (walk.stuckRetries ?? 0) + 1;
      const replanned = this.movement.planRoute(scope, { x: this.interior.x, z: this.interior.z }, targetPoint);
      if (replanned.length >= 2) {
        walk.route = replanned;
        walk.routeIndex = 1;
      }
      walk.stuckMs = 0;
      if (walk.stuckRetries >= 2) {
        // Still blocked after a second replan: free the spot and let Alder choose again.
        const free = this.movement.nearestFreePoint(scope, this.interior.x, this.interior.z);
        this.interior.x = round3(free.x);
        this.interior.z = round3(free.z);
        const pending = walk.forAction ?? (walk.move.action !== "walk_to_prop" ? walk.move : null);
        this.interiorWalk = null;
        this.currentAction = null;
        this.actionStartedAtMs = null;
        this.actionEndsAtMs = null;
        if (pending) this.queue.unshift(pending);
        this.continueAfterWork();
        return;
      }
    }
    const reached =
      Math.hypot(targetPoint.x - this.interior.x, targetPoint.z - this.interior.z) <= 0.12 ||
      idx >= walk.route.length;
    if (!reached) return;
    const free = this.movement.nearestFreePoint(scope, targetPoint.x, targetPoint.z);
    this.interior.x = round3(free.x);
    this.interior.z = round3(free.z);
    this.interiorWalk = null;
    this.currentAction = null;
    this.actionStartedAtMs = null;
    this.actionEndsAtMs = null;
    if (walk.move.action === "walk_to_prop") {
      const pid = typeof walk.move.target === "string" ? walk.move.target : null;
      if (pid) this.interior.prop_id = pid;
    }
    const forAction = walk.forAction;
    if (forAction) {
      if (forAction.action === "exit_building") {
        const room = this.interiors.getRoom(this.interior.building_id);
        if (room) {
          this.beginAction(forAction, this.interiors.exitDef(room), this.location);
          return;
        }
      }
      const started = this.dispatchMove(forAction);
      if (started) return;
    }
    this.continueAfterWork();
  }

  /* ------------------------------- hulpacties ------------------------------- */

  private helpCfg(kind: HelpKind): HelpActionConfig {
    return this.config.help.actions[kind];
  }

  private helpNote(payload: Record<string, unknown>): string {
    const pick = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
    const direct = pick(payload.message) || pick(payload.item_nl) || pick(payload.note);
    if (direct) return direct.slice(0, 180);
    const taskId = pick(payload.task_id);
    const task = this.config.help.tasks.find((item) => item.id === taskId);
    if (task) return task.note_nl;
    const projectId = pick(payload.project_id);
    const project = this.config.help.projects.find((item) => item.id === projectId);
    return project?.label_nl ?? "";
  }

  private resolveHelpTarget(action: HelpActionRecord): string {
    const cfg = this.helpCfg(action.kind);
    let target = cfg.target_location;
    const fallback = this.pathfinder.isLocationOpen(this.lastLocation)
      ? this.lastLocation
      : this.pathfinder.isLocationOpen(this.location)
        ? this.location
        : this.pathfinder.closestOpenLocation(this.position) || this.roostId;
    if (target === "$alder") {
      target = fallback;
    } else if (target === "$task") {
      const taskId = typeof action.payload?.task_id === "string" ? action.payload.task_id : "";
      const task = this.config.help.tasks.find((item) => item.id === taskId) ?? this.config.help.tasks[0];
      target = task?.location ?? fallback;
    }
    return this.pathfinder.isLocationOpen(target) ? target : fallback;
  }

  private helpDuration(action: HelpActionRecord, cfg: HelpActionConfig): number {
    if (action.kind === "task") {
      const taskId = typeof action.payload?.task_id === "string" ? action.payload.task_id : "";
      const task = this.config.help.tasks.find((item) => item.id === taskId);
      if (task) return Math.max(1, task.duration_sec);
    }
    return Math.max(1, cfg.duration_sec);
  }

  private nextQueuedHelp(): HelpActionRecord | null {
    const queued = this.store.listHelpActions({ statuses: ["queued"], limit: 25 });
    if (queued.length === 0) return null;
    return [...queued].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0] ?? null;
  }

  /** Start de oudste wachtende hulpactie zodra Alder wakker en vrij is. */
  private maybeStartHelp(): boolean {
    if (this.sleeping || this.active || this.walking || this.interiorWalk || this.queue.length > 0) return false;
    const action = this.nextQueuedHelp();
    if (!action) return false;
    const target = this.resolveHelpTarget(action);
    const cfg = this.helpCfg(action.kind);
    this.store.updateHelpAction(action.id, { status: "active", start_tick: this.ticks, target_location: target });
    const move: PlannedMove = {
      action: cfg.action_id,
      target,
      params: { help_action_id: action.id, help_kind: action.kind },
      why: cfg.description_nl,
      speech: null,
      source: "queued",
      meta: { source: "queued" },
      help: { id: action.id, kind: action.kind },
    };
    if (target !== this.location) return this.beginWalk(move, target, move, true);
    this.beginHelpAction(move, cfg, target);
    return true;
  }

  private beginHelpAction(move: PlannedMove, cfg: HelpActionConfig, locationId: string): void {
    const stored = move.help ? this.store.getHelpAction(move.help.id) : null;
    const def: ActionDef = {
      id: cfg.action_id,
      label: cfg.action_label_nl,
      duration_sec: stored ? this.helpDuration(stored, cfg) : Math.max(1, cfg.duration_sec),
      need_deltas: {},
      reactions_nl: cfg.reaction_nl,
    };
    this.beginAction(move, def, locationId);
  }

  private continueAfterWork(): void {
    if (this.queue.length > 0) {
      this.startNextQueued();
      return;
    }
    if (this.maybeStartHelp()) return;
    this.idleSinceMs = this.simNowMs;
    this.requestDecision("action_complete");
  }

  /** Vervang de terugvalreactie door de door het brein geformuleerde zin (alleen tekst). */
  applyHelpReaction(helpActionId: string, text: string): boolean {
    const clean = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    if (!clean) return false;
    const action = this.store.getHelpAction(helpActionId);
    if (!action || action.status !== "completed") return false;
    if (this.speechExpiresAtMs === null || this.simNowMs >= this.speechExpiresAtMs) return false;
    if (!this.speech || this.speech !== action.result_text) return false;
    this.store.updateHelpAction(helpActionId, { result_text: clean });
    this.setSpeech(clean, `help_${action.kind}`);
    return true;
  }

  private englishHelpMemoryText(kind: HelpKind, actor: string): string {
    switch (kind) {
      case "food":
        return `${actor} brought me food at the food corner. I ate.`;
      case "gift":
        return `${actor} gave me something to play with. It keeps me busy.`;
      case "message":
        return `${actor} left me a message.`;
      case "task":
        return `${actor} gave me a small task. It was done in no time.`;
      case "company":
        return `${actor} sat with me for a moment. The silence felt less empty.`;
      case "project":
        return `${actor} helped me with the studio project. We made progress.`;
      default:
        return `${actor} spent a moment with me.`;
    }
  }

  /** Verwerkt een antwoord van de Maker (granted/declined) als droge reactie, spraak en herinnering. */
  applyMakerResponse(requestId: string, status: "granted" | "declined", text: string): boolean {
    const clean = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!clean) return false;
    this.thought = clean;
    this.setSpeech(clean, "maker_antwoord");
    try {
      const memoryText = isLegacyDutchText(clean)
        ? status === "granted"
          ? "The Maker granted my request."
          : "The Maker declined my request."
        : clean;
      this.memoryManager.add({
        text: memoryText,
        kind: "social",
        partition: "social",
        strength: status === "granted" ? 0.75 : 0.55,
        created_day: this.day,
        meta_json: JSON.stringify({ type: "maker_response", request_id: requestId, status }),
      });
    } catch {
      // Een herinnering mag de reactie niet tegenhouden.
    }
    try {
      this.persistState();
    } catch {
      // opslagfout negeren
    }
    return true;
  }

  private handleOfferingReply(
    move: PlannedMove,
    replyText: string | null,
    nowIso: string,
  ): { offering: OfferingRecord; task_id: number | null } | null {
    const pending = this.store.listOfferings({ status: "pending", limit: 100 });
    if (pending.length === 0) return null;

    const rawId = move.params?.offering_id;
    const wanted = typeof rawId === "number" ? rawId : typeof rawId === "string" && rawId.trim() !== "" ? Number(rawId) : NaN;
    let target: OfferingRecord | undefined;
    if (Number.isFinite(wanted)) {
      target = pending.find((o) => o.id === wanted);
      if (!target) {
        const maybe = this.store.getOffering(wanted);
        if (maybe && maybe.status === "pending") target = maybe;
      }
    }
    if (!target) target = [...pending].sort((a, b) => a.id - b.id)[0];

    const reject = move.params?.reject === true;
    const reply = (replyText && replyText.trim()) || this.thought.trim() || "I have read your note.";
    const updated = this.store.updateOffering(target.id, {
      status: reject ? "rejected" : "kept",
      agent_reply: reply,
      reviewed_at: nowIso,
    });

    let taskId: number | null = null;
    const taskParam = typeof move.params?.task === "string" ? move.params.task.trim() : "";
    if (!reject && (taskParam || isConcreteRequest(target.message))) {
      const summary = (taskParam || target.message).replace(/\s+/g, " ").trim().slice(0, 180);
      if (summary) {
        const task = this.store.createWaitingRoomTask({
          offering_id: target.id,
          requester_name: target.visitor_name,
          task_summary: summary,
          status: "accepted",
        });
        taskId = task.id;
      }
    }

    this.emit("offering", {
      offering: updated,
      waiting_room_task_id: taskId,
    });
    return { offering: updated, task_id: taskId };
  }

  /* --------------------------------- context ---------------------------------- */

  getAvailableActions(): AvailableAction[] {
    if (this.sleeping) return [];
    const pending = this.store.countPendingOfferings();
    const companion = this.companion.getState();
    const flipped = companion.mode === "flipped";
    const actions: AvailableAction[] = [];

    for (const loc of this.config.town.locations) {
      if (!this.pathfinder.isLocationOpen(loc.id)) continue;
      for (const def of loc.actions) {
        if (def.requires_pending_offering && pending <= 0) continue;
        if (def.requires_companion_flipped && !flipped) continue;
        // Only offer a harvest action while its daily limit allows another yield.
        if (def.yields) {
          const limit = Math.max(1, Math.floor(def.yields.daily_limit ?? 1));
          if (this.inventory.dailyYieldUsed(this.day, def.id) >= limit) continue;
        }
        const requires = def.requires_pending_offering
          ? "pending_offering"
          : def.requires_companion_flipped
            ? "companion_flipped"
            : undefined;
        actions.push({
          action: def.id,
          label: def.label,
          target: loc.id,
          duration_sec: def.duration_sec,
          requires,
          kind: "location",
        });
      }
    }

    for (const def of this.config.town.global_actions) {
      if (def.requires_pending_offering && pending <= 0) continue;
      if (def.requires_companion_flipped && !flipped) continue;
      const isHelp = def.id === "help_tik";
      const requires = def.requires_pending_offering
        ? "pending_offering"
        : def.requires_companion_flipped
          ? "companion_flipped"
          : undefined;
      actions.push({
        action: def.id,
        label: def.label,
        target: isHelp ? companion.location : null,
        duration_sec: def.duration_sec,
        requires,
        kind: "global",
      });
    }

    if (!this.interior && this.waitingLetterCount() > 0 && this.pathfinder.isLocationOpen(this.roostId)) {
      actions.push({
        action: READ_LETTER_BOARD_ACTION,
        label: "Read the letters on the board",
        target: this.roostId,
        duration_sec: 8,
        kind: "special",
      });
    }

    if (this.interior) {
      const room = this.interiors.getRoom(this.interior.building_id);
      if (room) {
        for (const prop of room.props) {
          for (const interaction of prop.interactions) {
            actions.push({
              action: "interact_with_prop",
              label: interaction.label,
              target: prop.id,
              duration_sec: interaction.duration_sec,
              kind: "special",
              params: { building_id: room.building_id, interaction: interaction.action },
              needs: interaction.need_deltas ?? {},
            });
          }
        }
        actions.push({
          action: "exit_building",
          label: `Leave ${room.name_nl}`,
          target: room.building_id,
          duration_sec: 1,
          kind: "special",
        });
      }
    } else {
      for (const room of this.interiors.listRooms()) {
        if (!this.pathfinder.isLocationOpen(room.location_id)) continue;
        actions.push({
          action: "enter_building",
          label: `Go inside ${room.name_nl}`,
          target: room.building_id,
          duration_sec: 1,
          kind: "special",
        });
      }
    }

    if (this.inventory.available) {
      const snap = this.inventory.listInventory(this.isoNow());
      actions.push({
        action: "inspect_inventory",
        label: "Inspect satchel and grimoire",
        target: null,
        duration_sec: 4,
        kind: "special",
      });
      const seen = new Set<string>();
      for (const row of snap.satchel) {
        if (seen.has(row.item_slug)) continue;
        seen.add(row.item_slug);
        const slug = row.item_slug;
        const item = row.item;
        if (item.category === "food_drink" || item.category === "potion_concoction") {
          actions.push({
            action: "eat_drink_item",
            label: `Eat or drink ${item.name}`,
            target: null,
            duration_sec: 5,
            kind: "special",
            params: { item_slug: slug },
          });
        }
        if (item.category !== "food_drink") {
          actions.push({
            action: "use_item",
            label: `Use ${item.name}`,
            target: null,
            duration_sec: 5,
            kind: "special",
            params: { item_slug: slug },
          });
        }
        const displaySlot =
          this.location === "roost" ? "roost_shelf" : this.location === "atelier" ? "atelier_bench" : "world_placed";
        actions.push({
          action: "place_item_display",
          label: `Place ${item.name} on display`,
          target: null,
          duration_sec: 4,
          kind: "special",
          params: { item_slug: slug, storage_slot: displaySlot },
        });
        actions.push({
          action: "give_item_tik",
          label: `Give ${item.name} to Tik`,
          target: null,
          duration_sec: 5,
          kind: "special",
          params: { item_slug: slug },
        });
      }
      const ingredients = [...seen].slice(0, 3);
      if (ingredients.length >= 2) {
        actions.push({
          action: "brew_potion",
          label: "Brew a potion from satchel ingredients",
          target: null,
          duration_sec: 14,
          kind: "special",
          params: { ingredients: ingredients.slice(0, 2), station: "atelier" },
        });
      }
      if (ingredients.length >= 1) {
        actions.push({
          action: "craft_at_station",
          label: "Craft at the atelier",
          target: null,
          duration_sec: 12,
          kind: "special",
          params: { station: "atelier", ingredients: ingredients.slice(0, 2) },
        });
      }
      actions.push({
        action: "scavenge_yard",
        label: "Scavenge the scrap and herb yard",
        target: null,
        duration_sec: 10,
        kind: "special",
      });
      actions.push({
        action: "use_vending",
        label: "Use the vending contraption",
        target: null,
        duration_sec: 6,
        kind: "special",
      });
      if (this.repo.latestStuckAlderVendingEvent()) {
        actions.push({
          action: "shake_vending",
          label: "Shake the vending contraption",
          target: null,
          duration_sec: 6,
          kind: "special",
        });
      }

      // Fase 6: only offer smithing, rune and trade actions when the engine
      // would accept them right now (materials, level, limits, Echo open).
      const limits = this.inventory.getCraftingLimits(this.day);
      const flatten = (inputs: { slug: string; qty: number }[] | undefined): string[] => {
        const out: string[] = [];
        for (const entry of inputs ?? []) {
          for (let i = 0; i < Math.max(1, Math.floor(entry.qty)); i += 1) out.push(entry.slug);
        }
        return out;
      };
      const satchelRows = snap.satchel;
      const smithLevel = this.professions.level("smithing");
      if (limits.can_craft) {
        for (const recipe of this.inventory.getSmithRecipes()) {
          if (recipe.min_level > smithLevel) continue;
          if (!this.inventory.hasIngredients(flatten(recipe.inputs))) continue;
          const name = this.inventory.getCatalogItem(recipe.output_slug)?.name ?? recipe.slug;
          actions.push({
            action: "smith_item",
            label: `Forge ${name}`,
            target: null,
            duration_sec: Math.min(90, recipe.duration_sec ?? 60),
            kind: "special",
            params: { recipe_slug: recipe.slug },
          });
        }
      }
      const smithRecipes = this.inventory.getSmithRecipes();
      const seenEquip = new Set<string>();
      for (const row of satchelRows) {
        if (seenEquip.has(row.item_slug)) continue;
        seenEquip.add(row.item_slug);
        const kind = row.item.item_kind ?? "";
        if (!["weapon", "armor", "tool"].includes(kind)) continue;
        if (row.equipped_slot) {
          actions.push({
            action: "unequip_item",
            label: `Put ${row.item.name} back in the satchel`,
            target: null,
            duration_sec: 5,
            kind: "special",
            params: { item_slug: row.item_slug },
          });
        } else {
          actions.push({
            action: "equip_item",
            label: `Equip ${row.item.name}`,
            target: null,
            duration_sec: 5,
            kind: "special",
            params: { item_slug: row.item_slug },
          });
        }
        const recipe = smithRecipes.find((r) => r.output_slug === row.item_slug);
        const maxDurability = recipe?.max_durability ?? 0;
        if (recipe && typeof row.durability === "number" && maxDurability > 0 && row.durability < maxDurability) {
          actions.push({
            action: "repair_item",
            label: `Repair ${row.item.name}`,
            target: null,
            duration_sec: 20,
            kind: "special",
            params: { item_slug: row.item_slug },
          });
        }
      }
      if (satchelRows.some((row) => row.equipped_slot === "weapon" || row.item.item_kind === "weapon")) {
        actions.push({
          action: "spar",
          label: "Spar with a practice dummy",
          target: null,
          duration_sec: 25,
          kind: "special",
        });
      }
      const runeLevel = this.professions.level("runecrafting");
      if (limits.can_craft) {
        for (const recipe of this.inventory.getRuneRecipes()) {
          const minLevel = recipe.tier === 1 ? 1 : recipe.tier === 2 ? 2 : 4;
          if (runeLevel < minLevel) continue;
          if (!this.inventory.hasIngredients(flatten(recipe.inputs))) continue;
          const name = this.inventory.getCatalogItem(recipe.output_slug)?.name ?? recipe.slug;
          actions.push({
            action: "craft_rune",
            label: `Carve ${name}`,
            target: null,
            duration_sec: Math.min(45, recipe.duration_sec ?? 30),
            kind: "special",
            params: { recipe: recipe.slug },
          });
        }
      }
      const runeRows = satchelRows.filter((row) => row.item.item_kind === "rune");
      const gearRows = satchelRows.filter((row) => ["weapon", "armor", "tool"].includes(row.item.item_kind ?? ""));
      if (runeRows.length > 0 && gearRows.length > 0) {
        for (const gearRow of gearRows.slice(0, 2)) {
          for (const runeRow of runeRows.slice(0, 2)) {
            actions.push({
              action: "enchant_item",
              label: `Set ${runeRow.item.name} into ${gearRow.item.name}`,
              target: null,
              duration_sec: 20,
              kind: "special",
              params: { item_slug: gearRow.item_slug, rune_slug: runeRow.item_slug },
            });
          }
        }
      }
      for (const row of satchelRows) {
        const enchantments = Array.isArray(row.enchantments) ? row.enchantments : [];
        if (enchantments.length === 0) continue;
        actions.push({
          action: "disenchant_item",
          label: `Remove a rune from ${row.item.name}`,
          target: null,
          duration_sec: 15,
          kind: "special",
          params: { item_slug: row.item_slug, slot: 0 },
        });
        const target = gearRows.find((gear) => gear.item_slug !== row.item_slug && !gear.equipped_slot);
        if (target) {
          actions.push({
            action: "transfer_rune",
            label: `Move a rune from ${row.item.name} to ${target.item.name}`,
            target: null,
            duration_sec: 25,
            kind: "special",
            params: { from_slug: row.item_slug, to_slug: target.item_slug, slot: 0 },
          });
        }
      }
      const echoOpen = this.echoIsOpen();
      if (echoOpen) {
        const tradeLevel = this.professions.level("trading");
        const echo = this.economy.echoStatus(this.day, tradeLevel);
        const sellable = new Set(["potion", "weapon", "armor", "tool", "rune"]);
        const kindCount = (kind: string): number =>
          new Set(satchelRows.filter((row) => row.item.item_kind === kind).map((row) => row.item_slug)).size;
        const weaponCount = kindCount("weapon");
        const toolCount = kindCount("tool");
        for (const row of satchelRows) {
          if (!sellable.has(row.item.item_kind ?? "")) continue;
          if (row.equipped_slot) continue;
          // Keep at least one weapon and one tool when Alder has them.
          if (row.item.item_kind === "weapon" && weaponCount <= 1) continue;
          if (row.item.item_kind === "tool" && toolCount <= 1) continue;
          if (echo.remaining_sales <= 0 || echo.remaining_budget <= 0) break;
          actions.push({
            action: "sell_item",
            label: `Sell ${row.item.name} to Echo`,
            target: null,
            duration_sec: 10,
            kind: "special",
            params: { item_slug: row.item_slug },
          });
        }
        const balance = this.economy.balance();
        for (const entry of snap.catalog ?? []) {
          if (entry.item_kind !== "material" || entry.category !== "ingredient") continue;
          if ((entry.base_value ?? 1) > balance) continue;
          actions.push({
            action: "buy_item",
            label: `Buy ${entry.name} from Echo`,
            target: null,
            duration_sec: 10,
            kind: "special",
            params: { item_slug: entry.slug },
          });
        }
      }
    }

    for (const nodeId of this.pathfinder.openNodeIds()) {
      if (nodeId === this.location) continue;
      const node = this.pathfinder.getNode(nodeId);
      actions.push({
        action: WALK_TO,
        label: `Travel to ${node.name}`,
        target: nodeId,
        kind: "walk",
      });
    }

    return actions;
  }

  /** Affordances: welke teken- en muziekacties zijn hier en nu beschikbaar? */
  private buildAffordances(): { action: string; label: string; location: string; category: string; available: boolean }[] {
    const out: { action: string; label: string; location: string; category: string; available: boolean }[] = [];
    for (const loc of this.config.town.locations) {
      for (const action of loc.actions) {
        const category = this.tempo.categoryFor(action.id);
        if (category !== "creative_drawing" && category !== "creative_music") continue;
        const here = this.interior
          ? this.interior.building_id === loc.id
          : this.location === loc.id;
        out.push({ action: action.id, label: action.label, location: loc.id, category, available: here });
      }
    }
    return out;
  }

  getDecisionContext(trigger: TriggerReason): DecisionContext {
    const companionLocation = this.companion.getState().location;
    const nearby = [
      ...new Set([
        this.location,
        ...this.pathfinder.openNeighbors(this.location),
        ...(this.pathfinder.hasNode(companionLocation) && this.pathfinder.isNodeOpen(companionLocation)
          ? [companionLocation]
          : []),
      ]),
    ];
    const offerings = this.store.listOfferings({ status: "pending", limit: 5 });
    const activeRequests = [...offerings].reverse().map((o) => ({
      id: o.id,
      offering_id: o.id,
      visitor_name: o.visitor_name,
      message: o.message,
    }));

    const logs = this.store.listActionLogs({ limit: 8 }).filter((l) => l.action_type !== "idle_micro");
    const recentMoves = logs.slice(0, 5).map((l) => ({
      action_type: l.action_type,
      target_location: l.target_location,
      why: l.reason_why,
      world_day: l.world_day,
      world_minute: l.world_minute,
    }));
    const recentThoughts = [...this.recentThoughts];
    const recentEvents = [...this.worldEvents].reverse().slice(0, 5);
    const recentSpeech = [
      ...new Set([
        ...this.recentSpeech,
        ...logs.map((log) => log.speech ?? "").filter((line) => line.trim().length > 0),
      ]),
    ].slice(0, 6);

    const day = this.day;
    const memories = [...this.store.getMemories()]
      .sort((a, b) => {
        const score = (m: (typeof a)) =>
          m.strength * 2 + 0.15 * Math.log1p(m.recalled) - 0.01 * Math.max(0, day - m.created_day);
        return score(b) - score(a);
      })
      .slice(0, 5)
      .map((m) => ({ text: m.text, kind: m.kind, strength: m.strength }));

    const causalHints = [...this.store.getCausalLearnings()]
      .sort(
        (a, b) =>
          b.borne_out_count - a.borne_out_count ||
          Math.abs(b.avg_mood_delta) + Math.abs(b.avg_energy_delta) - (Math.abs(a.avg_mood_delta) + Math.abs(a.avg_energy_delta)),
      )
      .slice(0, 4)
      .map((c) => ({
        action_type: c.action_type,
        location_id: c.location_id,
        effect_summary: c.effect_summary,
        avg_mood_delta: c.avg_mood_delta,
        avg_energy_delta: c.avg_energy_delta,
        borne_out_count: c.borne_out_count,
      }));

    const compassArtifact = this.store.getLatestArtifact("compass");
    const beliefs = [...this.store.getBeliefs()]
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 6)
      .map((b) => ({ text: b.text, confidence: b.confidence }));
    const weather = this.currentWeather();

    return {
      trigger,
      world_day: this.day,
      world_minute: this.minute,
      clock: formatClock(this.minute),
      sleeping: this.sleeping,
      weather: weather.label,
      weather_kind: weather.kind,
      weather_prev: weather.prevKind,
      weather_blend: weather.blend,
      temperature_c: weather.temperatureC,
      location: this.location,
      nearby,
      needs: cloneNeeds(this.needs),
      mood: this.mood,
      energy: this.energy,
      feeling_words: this.feelingWords || describeFeeling(this.mood, this.energy),
      companion: this.companion.getState(),
      recent_moves: recentMoves,
      recent_events: recentEvents,
      recent_thoughts: recentThoughts,
      recent_speech: recentSpeech,
      top_memories: memories,
      causal_hints: causalHints,
      active_requests: activeRequests,
      available_actions: this.getAvailableActions(),
      current_compass: compassArtifact ? compassArtifact.content.slice(0, 500) : null,
      current_beliefs: beliefs,
      missing_needs: missingNeeds(this.needs, this.config.needs),
      crafting_limits: this.inventory.available ? this.inventory.getCraftingLimits(this.day) : undefined,
      ...(this.inventory.available
        ? {
            crafting_trade: (() => {
              const tradeLevel = this.professions.level("trading");
              const echo = this.economy.echoStatus(this.day, tradeLevel);
              return {
                balance: this.economy.balance(),
                echo_open: this.echoIsOpen(),
                echo_budget_left: echo.remaining_budget,
                echo_sales_left: echo.remaining_sales,
                professions: this.professions.list().map((record) => ({
                  profession: record.profession,
                  level: record.level,
                  xp: record.xp,
                })),
              };
            })(),
          }
        : {}),
      tempo: this.tempo.getContext(
        this.tempoState,
        this.simNowMs,
        Math.floor(this.minute / 60),
        this.tempo.focusContext(this.focus, this.simNowMs),
      ),
      affordances: this.buildAffordances(),
      recent_creations: this.store
        .listArtifacts({ limit: 12 })
        .filter((artifact) => ["drawing", "code", "music_patch"].includes(artifact.kind))
        .slice(0, 8)
        .map((artifact) => ({ kind: artifact.kind, title: artifact.title })),
      position: { x: this.position.x, z: this.position.z },
      reachable_nodes: this.pathfinder.openNodeIds(),
      interior: this.interior
        ? {
            building_id: this.interior.building_id,
            name_nl: this.interiors.getRoom(this.interior.building_id)?.name_nl ?? this.interior.building_id,
            prop_id: this.interior.prop_id,
          }
        : null,
      interiors: this.interiors.listRooms().map((room) => ({
        building_id: room.building_id,
        location_id: room.location_id,
        name_nl: room.name_nl,
        props: room.props.map((prop) => ({
          id: prop.id,
          name_nl: prop.name_nl ?? prop.name,
          interactions: prop.interactions.map((item) => ({
            action: item.action,
            label: item.label,
            duration_sec: item.duration_sec,
          })),
        })),
      })),
    };
  }

  /**
   * Open a future world zone: flip the shared town zone, refresh the
   * Pathfinder and write one English zone_unlocked action-log line.
   * Idempotent; a log written earlier by the brain unlock manager is reused.
   */
  unlockZone(
    zoneId: string,
    details: {
      gate_id: string;
      zone_name: string;
      message: string;
      world_day: number;
      trigger_kind: "interest" | "tik_progress";
    },
  ): boolean {
    const id = typeof zoneId === "string" ? zoneId.trim() : "";
    const zone = (this.config.town.zones ?? []).find((entry) => entry.id === id);
    if (!zone) return false;
    const changed = zone.unlocked !== true;
    zone.unlocked = true;
    this.pathfinder.unlockZone(id);
    if (!changed) return false;

    let alreadyLogged = false;
    try {
      alreadyLogged = this.store.listActionLogs({ limit: 5000 }).some((log) => {
        if (log.action_type !== "zone_unlocked") return false;
        if (log.target_location === details.gate_id) return true;
        try {
          const payload = JSON.parse(log.payload_json ?? "{}") as { zone_id?: unknown };
          return payload.zone_id === id;
        } catch {
          return false;
        }
      });
    } catch {
      alreadyLogged = false;
    }
    this.recordWorldEvent("zone_unlocked", `A new area opened: ${details.zone_name}.`);
    if (!alreadyLogged) {
      try {
        this.store.insertActionLog({
          world_day: details.world_day,
          world_minute: this.minute,
          action_type: "zone_unlocked",
          target_location: details.gate_id,
          payload_json: JSON.stringify({
            kind: "zone_unlock",
            zone_id: id,
            gate_id: details.gate_id,
            zone_name: details.zone_name,
            trigger_kind: details.trigger_kind,
          }),
          reason_why: details.message,
          speech: null,
          decision_source: "fallback",
          created_at: isoFromMs(this.simNowMs),
        });
      } catch {
        // a failing log must not undo the unlock
      }
    }
    return true;
  }

  /* --------------------------------- snapshot -------------------------------- */

  getWorldSpaceState() {
    return this.worldSpace.getState();
  }

  getNow(nowIso?: string): NowResponse {
    const at = nowIso ?? this.isoNow();
    const def =
      (this.currentAction ? findActionDef(this.config.town, this.currentAction) : undefined) ??
      (this.active ? (this.interiorActionDef(this.active.move) ?? undefined) : undefined) ??
      (this.currentAction ? (this.v21ActionDef(this.currentAction) ?? undefined) : undefined);
    const activeHelp = this.active?.move.help ?? null;
    const interiorRoom = this.interior ? this.interiors.getRoom(this.interior.building_id) : null;
    let label: string;
    if (this.sleeping) {
      label = "Sleeping in The Roost";
    } else if (this.pause) {
      label = this.pause.micro.label;
    } else if (this.interior && interiorRoom && this.interiorWalk) {
      label = `Inside ${interiorRoom.name_nl}`;
    } else if (this.interior && interiorRoom && this.currentAction === "exit_building") {
      label = `Leaving ${interiorRoom.name_nl}`;
    } else if (this.interior && interiorRoom && !this.currentAction) {
      label = `In ${interiorRoom.name_nl}`;
    } else if (this.currentAction === WALK_TO) {
      const target = this.walking?.targetLocation ?? this.active?.move.target ?? null;
      label = target ? `On the way to ${this.pathfinder.locationName(target)}` : "On the way";
    } else if (activeHelp) {
      label = this.config.help.actions[activeHelp.kind]?.action_label_nl ?? "Helping out";
    } else if (def) {
      label = def.label;
    } else {
      label = "Quietly thinking";
    }

    let progress: number | null = null;
    if (
      !this.sleeping &&
      this.actionStartedAtMs !== null &&
      this.actionEndsAtMs !== null &&
      this.actionEndsAtMs > this.actionStartedAtMs
    ) {
      progress = clamp((this.simNowMs - this.actionStartedAtMs) / (this.actionEndsAtMs - this.actionStartedAtMs), 0, 1);
    }

    const weather = this.currentWeather();
    const helpActions = this.store
      .listHelpActions({ statuses: ["active", "queued"], limit: 10 })
      .slice()
      .sort((a, b) => {
        const rank = (status: string): number => (status === "active" ? 0 : 1);
        return rank(a.status) - rank(b.status) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
      });
    return {
      v: 1,
      at,
      doing: {
        action: this.currentAction,
        label,
        location: this.location,
        started_at: !this.sleeping && this.actionStartedAtMs !== null ? isoFromMs(this.actionStartedAtMs) : null,
        ends_at: !this.sleeping && this.actionEndsAtMs !== null ? isoFromMs(this.actionEndsAtMs) : null,
        progress,
        progress_percent: progress === null ? null : Math.round(progress * 100),
        mode: this.sleeping ? "sleep" : this.pause ? "pause" : "action",
        interaction_action:
          this.interior && this.active && typeof this.active.move.params?.interaction === "string"
            ? this.active.move.params.interaction
            : null,
        room_id: this.interior ? canonicalRoomId(this.interior.building_id) : null,
        prop_id: this.interior?.prop_id ?? null,
        pace: this.tempoState.profile,
        micro: this.pause
          ? { id: this.pause.micro.id, label: this.pause.micro.label, rest: this.pause.isRest }
          : null,
      },
      tempo: this.tempo.getContext(
        this.tempoState,
        this.simNowMs,
        Math.floor(this.minute / 60),
        this.tempo.focusContext(this.focus, this.simNowMs),
      ),
      focus: this.focus
        ? {
            domain: this.focus.domain,
            label: this.focus.label,
            goal: this.focus.goal,
            planned_minutes: this.focus.plannedMinutes,
            started_at: isoFromMs(this.focus.startedAtMs),
            ends_at: isoFromMs(this.focus.endsAtMs),
            remaining_sec: Math.max(0, Math.round((this.focus.endsAtMs - this.simNowMs) / 1000)),
            actions_completed: this.focus.actionsCompleted,
          }
        : null,
      thought: this.thought,
      speech: this.speech,
      speech_expires_at: this.speech && this.speechExpiresAtMs !== null ? isoFromMs(this.speechExpiresAtMs) : null,
      feeling: {
        mood: this.mood,
        energy: this.energy,
        words: this.feelingWords || describeFeeling(this.mood, this.energy),
      },
      needs: cloneNeeds(this.needs),
      need_meta: buildNeedMeta(this.needs, this.config.needs),
      missing: missingNeeds(this.needs, this.config.needs),
      help_actions: helpActions,
      world: {
        day: this.day,
        minute: this.minute,
        clock: formatClock(this.minute),
        phase: this.sleeping ? "sleep" : "active",
        weather: weather.label,
        weather_kind: weather.kind,
        weather_prev: weather.prevKind,
        weather_blend: weather.blend,
        temperature_c: weather.temperatureC,
        mood_modifier: this.weatherMod,
        sleeping: this.sleeping,
        time_scale: this.time.timeScaleFor(this.sleeping),
        night_quest: this.nightQuestView(),
      },
      position: {
        x: this.position.x,
        y: this.position.y,
        z: this.position.z,
        location: this.location,
      },
      companion: this.companion.getState(),
      micro_npcs: this.microNpcViews(),
      active_offering_count: this.store.countPendingOfferings(),
      interior: this.interior
        ? {
            building_id: this.interior.building_id,
            name_nl: interiorRoom?.name_nl ?? this.interior.building_id,
            prop_id: this.interior.prop_id,
          }
        : null,
      ...(this.inventory.available
        ? {
            crafting_limits: this.inventory.getCraftingLimits(this.day),
            economy: { balance: this.economy.balance(), currency: "ember" as const },
            professions: this.professions.list(),
          }
        : {}),
    };
  }

  /** Make every micro-NPC close to the pointed spot turn toward it for a short moment. */
  private reactMicroNpcsAt(x: number, z: number): void {
    const absMinute = (this.day - 1) * 1440 + this.minute;
    for (const def of MICRO_NPCS) {
      const pos = microNpcPosition(def, absMinute);
      const dx = x - pos.x;
      const dz = z - pos.z;
      if (Math.hypot(dx, dz) > MICRO_NPC_REACT_RADIUS) continue;
      this.microNpcReactions.set(def.id, {
        text: def.reaction,
        untilMs: this.simNowMs + MICRO_NPC_REACTION_MS,
        yaw: Math.atan2(dx, dz),
      });
    }
  }

  /** Alder sweeps up old shards of a broken yard pot when he is at that place and idle. */
  private maybeSweepYardPots(): void {
    if (this.sleeping || this.interior || this.walking || this.interiorWalk || this.pause || this.active) return;
    if (this.queue.length > 0) return;
    const absMinute = (this.day - 1) * 1440 + this.minute;
    for (const entry of this.yardPots.dueBrokenPots(absMinute)) {
      if (this.location !== entry.def.location_id) continue;
      const cleaned = this.yardPots.cleanPot(entry.def.id, "alder");
      if (!cleaned.ok) continue;
      const text = `Alder swept up the shards of the ${entry.def.label.toLowerCase()}.`;
      const memory = `I swept up the shards of the ${entry.def.label.toLowerCase()} and carried them away.`;
      this.recordWorldEvent("pot_cleaned", text);
      const nowIso = this.isoNow();
      this.store.insertActionLog({
        world_day: this.day,
        world_minute: this.minute,
        action_type: "pot_cleaned",
        target_location: entry.def.location_id,
        payload_json: JSON.stringify({ type: "pot_cleaned", text, pot_id: entry.def.id, location_id: entry.def.location_id }),
        reason_why: text,
        speech: null,
        decision_source: "fallback",
        created_at: nowIso,
      });
      try {
        this.store.insertMemory({
          text: memory,
          kind: "episodic",
          partition: "episodic",
          strength: 0.6,
          created_day: this.day,
          created_at: nowIso,
          meta_json: JSON.stringify({ type: "pot_cleaned", pot_id: entry.def.id, location_id: entry.def.location_id }),
        });
      } catch {
        // A failed memory write must never break Alder's sweep.
      }
    }
  }

  /** Public view of the ambient micro-NPCs: own round position plus any active reaction. */
  private microNpcViews(): MicroNpcView[] {
    const absMinute = (this.day - 1) * 1440 + this.minute;
    return MICRO_NPCS.map((def) => {
      const pos = microNpcPosition(def, absMinute);
      const stored = this.microNpcReactions.get(def.id);
      const active = stored && this.simNowMs < stored.untilMs ? stored : null;
      if (stored && !active) this.microNpcReactions.delete(def.id);
      const y = round3(surfaceHeightAt(this.config.town, pos.x, pos.z) + def.hover_m);
      return {
        id: def.id,
        name: def.name,
        kind: def.kind,
        color: def.color,
        x: pos.x,
        y,
        z: pos.z,
        yaw: active ? round3(active.yaw) : round3(pos.yaw),
        reaction: active ? active.text : null,
      };
    });
  }

  /** Public view of the rare nightly side quest for the current world day, or null. */
  private nightQuestView(): NonNullable<NowResponse["world"]["night_quest"]> | null {
    const quest = nightQuestForDay(this.day);
    if (!quest) return null;
    return {
      id: quest.id,
      label: quest.label,
      location_id: quest.location_id,
      minute: quest.minute,
      done: this.nightQuestDoneDay === this.day,
    };
  }

  isSleeping(): boolean {
    return this.sleeping;
  }

  getWorldDay(): number {
    return this.day;
  }

  getTicks(): number {
    return this.ticks;
  }

  /** Actieve focus-sessie (voor tests/trace) of null. */
  getFocusSession(): EngineFocusState | null {
    return this.focus ? { ...this.focus } : null;
  }

  /** Uitkomst van de laatst afgeronde of onderbroken focus-sessie. */
  getLastFocusOutcome(): EngineFocusOutcome | null {
    return this.lastFocusOutcome ? { ...this.lastFocusOutcome } : null;
  }

  getCompanionState(): CompanionState {
    return this.companion.getState();
  }

  /** Extra hulp voor tests/interactie: laat Tik direct omrollen. */
  forceCompanionFlip(): CompanionState {
    const flipped = this.companion.forceFlip(worldMinuteAbsolute(this.day, this.minute));
    const state = this.companion.getState();
    if (flipped) {
      this.emit("companion", { companion: state, reason: "flipped" });
      if (!this.sleeping) this.triggerCompanionFlipped();
    }
    return state;
  }

  /** Merlijn (of een test) helpt Tik direct overeind. */
  forceCompanionHelp(): CompanionState {
    const helped = this.companion.helpUp();
    const state = this.companion.getState();
    if (helped) this.emit("companion", { companion: state, reason: "helped" });
    return state;
  }

  /** Current instrument reservation (for tests, API diagnostics and live evidence). */
  getMusicReservation(instrument: string): MusicReservationSnapshot | null {
    this.musicReservations.sweep(this.simNowMs);
    return this.musicReservations.get(instrument);
  }

  getMusicReservations(): MusicReservationSnapshot[] {
    this.musicReservations.sweep(this.simNowMs);
    return this.musicReservations.list();
  }

  /** Tik's active duet role (follower, staggered start), or null. */
  getCompanionDuet(): ReturnType<CompanionNpc["getDuet"]> {
    return this.companion.getDuet();
  }

  /** Reserve an instrument for a visitor so Alder and other actors cannot take it meanwhile. */
  reserveMusicForVisitor(actor: string, instrument: string, durationMs: number): { ok: boolean; reason?: string; holder?: string } {
    const key = normalizeInstrument(instrument) ?? instrument.trim().toLowerCase();
    const result = this.musicReservations.reserve({
      instrument: key,
      actor,
      action: "visitor_music",
      startedAtMs: this.simNowMs,
      endsAtMs: this.simNowMs + Math.max(1000, Math.round(durationMs)),
    });
    if (!result.ok) return { ok: false, reason: result.reason, holder: result.holder };
    return { ok: true };
  }

  releaseMusicForVisitor(actor: string, instrument: string): boolean {
    const key = normalizeInstrument(instrument) ?? instrument.trim().toLowerCase();
    return this.musicReservations.release(key, actor);
  }

  private releaseActiveMusic(): void {
    if (this.activeMusic) {
      this.musicReservations.release(this.activeMusic.instrument, "alder");
      this.activeMusic = null;
    }
  }

  private musicRequest(action: string, params: Record<string, unknown>): { instrument: string; rawWith: string } | null {
    let instrument: string | null = null;
    if (PLAY_MUSIC_ACTION.test(action)) {
      instrument = normalizeInstrument(action.slice("play_".length)) ?? action.slice("play_".length);
    } else if (action === "patch_synth") {
      instrument = normalizeInstrument(params.instrument) ?? "synth";
    } else if (COMPOSE_MUSIC_ACTIONS.has(action)) {
      instrument = normalizeInstrument(params.instrument) ?? "piano";
    }
    if (!instrument) return null;
    if (!PLAY_MUSIC_ACTION.test(action) && !params.instrument) params.instrument = instrument;
    const rawWith = typeof params.with === "string" ? params.with.trim() : "";
    return { instrument, rawWith };
  }

  private musicBlocked(move: { action: string; params?: Record<string, unknown> }): boolean {
    const action = effectiveMusicAction(move);
    if (!isMusicActionId(action)) return false;
    const request = this.musicRequest(action, move.params ?? {});
    if (!request) return false;
    this.musicReservations.sweep(this.simNowMs);
    return this.musicReservations.isBusy(request.instrument, "alder");
  }

  private beginMusicAction(move: { action: string; params?: Record<string, unknown> }, startedAtMs: number, endsAtMs: number): void {
    const params = move.params ?? {};
    const action = effectiveMusicAction(move);
    if (!isMusicActionId(action)) return;
    const request = this.musicRequest(action, params);
    if (!request) return;
    this.releaseActiveMusic();
    const reserved = this.musicReservations.reserve({
      instrument: request.instrument,
      actor: "alder",
      action,
      startedAtMs,
      endsAtMs,
    });
    if (!reserved.ok) return;
    let withPartner: string | null = null;
    let companionPartner = false;
    let secondInstrument: string | null = null;
    if (request.rawWith) {
      if (isCompanionDuetPartner(request.rawWith)) {
        companionPartner = true;
        withPartner = "tik";
      }
      for (const token of request.rawWith.toLowerCase().split(/[\s,+&/]+/).filter(Boolean)) {
        if (isCompanionDuetPartner(token)) {
          companionPartner = true;
          withPartner = "tik";
          continue;
        }
        const candidate = normalizeInstrument(token);
        if (candidate && candidate !== request.instrument) {
          secondInstrument = candidate;
          if (!companionPartner) withPartner = candidate;
          break;
        }
      }
    }
    const bpm = musicBpm(params.bpm ?? params.tempo);
    let follower: string | null = null;
    let followerOffsetMs = 0;
    if (withPartner && !this.companion.isFlipped()) {
      followerOffsetMs = Math.round((2 * 60_000) / bpm);
      const joined = this.companion.startDuet(request.instrument, followerOffsetMs, Math.max(1000, endsAtMs - startedAtMs));
      if (joined) {
        this.musicReservations.joinFollower(request.instrument, "tik", followerOffsetMs);
        follower = "tik";
      }
    }
    if (withPartner && companionPartner) params.with = "tik";
    else if (withPartner && secondInstrument) params.with = secondInstrument;
    this.activeMusic = {
      action,
      instrument: request.instrument,
      duet: follower !== null,
      with: withPartner,
      follower,
      follower_offset_ms: follower ? followerOffsetMs : 0,
      bpm,
      started_at_ms: startedAtMs,
      ends_at_ms: endsAtMs,
    };
    if (follower) {
      this.emit("companion", {
        companion: this.companion.getState(),
        reason: "duet_started",
        duet: {
          instrument: request.instrument,
          with: withPartner,
          leader: "alder",
          leader_role: "leader",
          follower,
          follower_role: "follower",
          follower_offset_ms: followerOffsetMs,
          bpm,
          started_at_ms: startedAtMs,
          ends_at_ms: endsAtMs,
        },
      });
    }
  }

  /* --------------------------------- persistie -------------------------------- */

  private persistState(): void {
    const state: PersistedAgentState = {
      world_day: this.day,
      world_minute: this.minute,
      is_sleeping: this.sleeping ? 1 : 0,
      current_location: this.location,
      pos_x: this.position.x,
      pos_y: this.position.y,
      pos_z: this.position.z,
      current_action: this.currentAction,
      action_started_at: this.actionStartedAtMs !== null ? isoFromMs(this.actionStartedAtMs) : null,
      action_ends_at: this.sleeping ? null : this.actionEndsAtMs !== null ? isoFromMs(this.actionEndsAtMs) : null,
      thought: this.thought,
      speech: this.speech,
      speech_expires_at: this.speech && this.speechExpiresAtMs !== null ? isoFromMs(this.speechExpiresAtMs) : null,
      need_rest: this.needs.rest,
      need_curiosity: this.needs.curiosity,
      need_social: this.needs.social,
      need_expression: this.needs.expression,
      need_quiet: this.needs.quiet,
      need_food: this.needs.food,
      need_stimulation: this.needs.stimulation,
      mood: this.mood,
      energy: this.energy,
      feeling_words: this.feelingWords,
      weather_mood_modifier: this.weatherMod,
      updated_at: this.isoNow(),
    };
    this.store.saveAgentState(state);

    const runtime: EngineRuntimeState = {
      v: 1,
      tickCount: this.ticks,
      rngState: this.rng.state,
      queue: this.queue,
      active: this.active,
      walking: this.walking,
      recentEventBonus: this.recentEventBonus,
      sleepCycleDay: this.sleepCycleDay,
      sleepNotifiedCycleDay: this.sleepNotifiedCycleDay,
      lastDateKey: this.lastDateKey,
      interior: this.interior,
      interiorWalk: this.interiorWalk,
      recentThoughts: this.recentThoughts,
      recentSpeech: this.recentSpeech,
      tempo: this.tempoState,
      pause: this.pause,
      focus: this.focus,
    };
    this.store.setKv(RUNTIME_KV_KEY, JSON.stringify(runtime));
    this.store.saveCompanionState(this.companion.getState());
    const roomNow = this.interior ? canonicalRoomId(this.interior.building_id) : null;
    if (roomNow !== this.lastSavedRoom) {
      this.repo.setAgentRoom(roomNow);
      this.lastSavedRoom = roomNow;
    }
  }
}

