import {
  WALK_TO,
  findActionDef,
  locationOfAction,
  type ActionDef,
  type CompanionState,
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
} from "@alders-hollow/shared";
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
  WorldStore,
} from "../contracts";
import { Autopilot } from "./Autopilot";
import { createArtifactDraft, seedForArtifact, type CreativeArtifactKind } from "./ArtifactGenerator";
import { CompanionNpc } from "./CompanionNpc";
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
  missingNeeds,
  pickReaction,
} from "./NeedsSystem";
import { Pathfinder } from "./Pathfinder";
import { InteriorSystem, type InteriorState } from "./InteriorSystem";
import { SeededRng } from "./rng";
import { daysBetweenDateKeys, formatClock, normalizeMinute, worldMinuteAbsolute, TimeSystem } from "./TimeSystem";

const WALK_SPEED_UNITS_PER_SEC = 2.6;
const IDLE_DECISION_MAX_DELAY_MS = 2100;
const IDLE_DECISION_ACTIVITY_SPAN_MS = 1100;
const RUNTIME_KV_KEY = "engine_runtime";
const MAX_QUEUE_LENGTH = 6;

export interface WorldEngineOptions {
  nowMs?: number;
  tickMs?: number;
  seed?: number;
}

interface PlannedMove {
  action: string;
  target: string | null;
  params: Record<string, unknown>;
  why: string;
  speech: string | null;
  source: DecisionSource;
  meta: DecisionMeta;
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
  /** Collision-vrij route (alleen als de waypointroute gehinderd wordt). */
  route?: { x: number; z: number }[] | null;
}

interface InteriorWalkState {
  move: PlannedMove;
  target: { x: number; z: number };
  forAction: PlannedMove | null;
  path: { x: number; z: number }[];
  totalDistance: number;
  startedAtMs: number;
  endsAtMs: number;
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
export class WorldEngine implements WorldEnginePort {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly time: TimeSystem;
  private readonly pathfinder: Pathfinder;
  private readonly interiors: InteriorSystem;
  private readonly autopilot: Autopilot;
  private readonly tickMs: number;
  private readonly wallClock: boolean;
  private readonly speechTtlMs: number;
  private readonly locations = new Map<string, TownLocation>();
  private readonly roostId: string;

  private callbacks: Partial<EngineCallbacks> = {};
  private timer: ReturnType<typeof setInterval> | null = null;

  private simNowMs: number;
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
  private speech: string | null = null;
  private speechExpiresAtMs: number | null = null;
  private weatherMod = 0;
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
  private readonly companion: CompanionNpc;

  constructor(config: AppConfig, store: WorldStore, options: WorldEngineOptions = {}) {
    this.config = config;
    this.store = store;
    this.time = new TimeSystem(config.character.rhythm);
    this.pathfinder = new Pathfinder(config.town);
    this.interiors = new InteriorSystem(config);
    this.autopilot = new Autopilot(config);
    this.tickMs = Math.max(1, options.tickMs ?? config.tickMs);
    this.wallClock = options.nowMs === undefined;
    this.speechTtlMs = Math.max(1000, (config.character.speech_ttl_sec ?? 25) * 1000);
    this.simNowMs = options.nowMs ?? Date.now();
    this.rng = new SeededRng(options.seed ?? 0x51f15e);

    for (const loc of config.town.locations) this.locations.set(loc.id, loc);
    this.roostId = this.locations.has("roost") ? "roost" : config.town.spawn_location;

    this.restoreOrInit();
    this.companion = new CompanionNpc(config, () => this.rng.next(), this.store.getCompanionState());
    this.persistState();
  }

  /* ----------------------------- setup & restore ----------------------------- */

  private restoreOrInit(): void {
    const saved = this.store.getAgentState();
    let savedEndsAtMs: number | null = null;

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
      this.position = { ...spawnLoc.position };
      this.needs = initialNeeds(this.config.needs);
      this.thought = "De avond is stil. Ik luister naar wat er beweegt.";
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

    // In productie (zonder vaste nowMs) loopt de wereldklok gelijk met de echte
    // lokale tijd van Merlijn (Europe/Amsterdam). Bij een herstart halen we klok
    // en slaapfase opnieuw op en laten we oude lopende acties vallen.
    if (saved && this.wallClock) {
      this.simNowMs = Date.now();
      const sync = this.time.syncToLocal(this.simNowMs);
      if (this.lastDateKey) {
        const dayDelta = daysBetweenDateKeys(this.lastDateKey, sync.dateKey);
        if (dayDelta > 0) this.day += dayDelta;
      }
      this.minute = sync.minute;
      this.lastDateKey = sync.dateKey;
      this.sleeping = this.time.isSleepMinute(this.minute);
      this.queue = [];
      this.active = null;
      this.walking = null;
      this.interior = null;
      this.interiorWalk = null;
      this.location = this.roostId;
      const roost = this.pathfinder.getLocation(this.roostId);
      this.position = { ...roost.position };
      this.actionStartedAtMs = null;
      this.actionEndsAtMs = null;
      savedEndsAtMs = null;
      if (this.sleeping) {
        this.currentAction = "rest_at_roost";
        if (this.sleepCycleDay === null) this.sleepCycleDay = this.day;
      } else {
        this.currentAction = null;
      }
    }

    // Herstel tijden/acties consistent met slaapstatus en agent_state.
    if (this.sleeping) {
      this.queue = [];
      this.active = null;
      this.walking = null;
      this.interior = null;
      this.interiorWalk = null;
      this.currentAction = "rest_at_roost";
      this.actionStartedAtMs = null;
      this.actionEndsAtMs = null;
      this.location = this.roostId;
      const roost = this.pathfinder.getLocation(this.roostId);
      this.position = { ...roost.position };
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
          why: "Hersteld na herstart.",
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
    if (!this.feelingWords) this.feelingWords = describeFeeling(this.mood, this.energy);
    if (!this.thought) this.thought = "De avond is stil. Ik luister naar wat er beweegt.";
    if (this.speech && this.speechExpiresAtMs !== null && this.simNowMs >= this.speechExpiresAtMs) {
      this.speech = null;
      this.speechExpiresAtMs = null;
    }
    this.shortageKeys = new Set(missingNeeds(this.needs, this.config.needs).map((need) => need.key));
    this.awaitingDecision = false;
    this.lastDecisionRequestMs = this.simNowMs;
    this.idleSinceMs = this.simNowMs;
  }

  /** Zet (of wist) de spraakbubbel met een geldigheidsduur; oude tekst blijft nooit hangen. */
  private setSpeech(text: string | null, action?: string | null): void {
    const clean = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!clean) {
      this.speech = null;
      this.speechExpiresAtMs = null;
      return;
    }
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
    this.weatherMod = this.time.weatherFor(this.day, this.minute).modifier;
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
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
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

    // 1. Wereldklok. In productie loopt de klok exact gelijk met de lokale tijd
    // van Merlijn (Europe/Amsterdam); in tests/versnelde simulaties met een vaste
    // nowMs schuift de klok met de ingestelde tijdsschaal op.
    if (this.wallClock) {
      this.simNowMs = Date.now();
      const sync = this.time.syncToLocal(this.simNowMs);
      if (this.lastDateKey && sync.dateKey !== this.lastDateKey) {
        const dayDelta = daysBetweenDateKeys(this.lastDateKey, sync.dateKey);
        if (dayDelta > 0) this.day += dayDelta;
      }
      this.lastDateKey = sync.dateKey;
      this.minute = sync.minute;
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
    const scale = this.time.timeScaleFor(this.sleeping);
    const deltaSeconds = (scale * this.tickMs) / 1000;
    this.needs = applyNeedDecay(this.needs, deltaSeconds, this.sleeping, this.config.needs);
    this.refreshWeather();
    this.recentEventBonus *= Math.pow(0.9985, this.tickMs / 1000);
    this.recomputeVitals();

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

    // 3. Tik zwerft en kan omrollen.
    const companionResult = this.companion.tick(this.day, this.minute, this.tickMs);
    if (companionResult.flippedNow) {
      this.emit("companion", { companion: companionResult.state, reason: "flipped" });
      if (!this.sleeping) this.triggerCompanionFlipped();
    }

    // 4. Beweging, actievoortgang en idle-detectie.
    if (!this.sleeping) {
      if (this.walking) {
        this.advanceWalking();
      } else if (this.interiorWalk) {
        this.advanceInteriorWalk();
      } else if (this.active && this.simNowMs >= this.active.endsAtMs) {
        this.completeAction();
      }
      if (!this.sleeping) this.handleIdle(this.simNowMs);
    } else {
      this.idleSinceMs = this.simNowMs;
    }

    if (persist) this.persistState();
    this.emitState();
  }

  private enterSleep(): void {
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
    this.active = null;
    this.walking = null;
    this.interior = null;
    this.interiorWalk = null;
    this.location = this.roostId;
    this.lastLocation = this.roostId;
    const roost = this.pathfinder.getLocation(this.roostId);
    this.position = { ...roost.position };
    this.currentAction = "rest_at_roost";
    this.actionStartedAtMs = this.simNowMs;
    this.actionEndsAtMs = null;
    this.awaitingDecision = false;
    this.sleepCycleDay = this.day;
    this.thought = "Het is ochtend. Ik trek me terug in De Roost.";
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
    this.thought = "De middag kantelt. De laatste lichturen beginnen.";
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

  private handleIdle(nowMs: number): void {
    if (this.active || this.walking || this.interiorWalk || this.queue.length > 0) {
      this.idleSinceMs = nowMs;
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
    this.awaitingDecision = true;
    this.lastDecisionRequestMs = this.simNowMs;
    this.idleSinceMs = this.simNowMs;
    if (!this.callbacks.onDecisionNeeded) {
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
    const action = rawAction.toLowerCase() === "roam" ? WALK_TO : rawAction;

    const why = typeof raw.why === "string" && raw.why.trim() ? raw.why.trim().slice(0, 240) : "Geen reden opgegeven.";
    const speech =
      typeof raw.speech === "string" && raw.speech.trim() ? raw.speech.trim().slice(0, 300) : null;
    const params: Record<string, unknown> = isRecord(raw.params) ? { ...raw.params } : {};
    let target = typeof raw.target === "string" && raw.target.trim() ? raw.target.trim() : null;

    if (action === WALK_TO) {
      if (!target) return { ok: false, reason: "walk_to mist een target" };
      if (!this.pathfinder.hasNode(target)) return { ok: false, reason: `Onbekend punt: ${target}` };
      if (!this.pathfinder.isNodeOpen(target)) return { ok: false, reason: `Afgesloten zone: ${target}` };
      if (target === projected.location) return { ok: false, reason: "Alder is al daar" };
      projected.location = target;
      return { ok: true, move: { action: WALK_TO, target, params, why, speech } };
    }

    if (this.interiors.isInteriorAction(action)) {
      if (action === "enter_building") {
        const buildingId = target ?? "";
        const room = this.interiors.getRoom(buildingId);
        if (!room) return { ok: false, reason: `Onbekend interieur: ${buildingId || "(leeg)"}` };
        if (projected.interiorBuilding === buildingId) return { ok: false, reason: "Alder is al binnen" };
        if (projected.interiorBuilding) return { ok: false, reason: "Alder moet eerst naar buiten" };
        projected.interiorBuilding = buildingId;
        return { ok: true, move: { action, target: buildingId, params, why, speech } };
      }
      if (action === "exit_building") {
        const buildingId = target ?? projected.interiorBuilding ?? "";
        if (!buildingId) return { ok: false, reason: "exit_building mist een gebouw" };
        if (projected.interiorBuilding !== buildingId) return { ok: false, reason: "Alder is niet binnen in dat gebouw" };
        if (!this.interiors.hasInterior(buildingId)) return { ok: false, reason: `Onbekend interieur: ${buildingId}` };
        projected.interiorBuilding = null;
        return { ok: true, move: { action, target: buildingId, params, why, speech } };
      }
      // walk_to_prop / interact_with_prop
      const propId = target ?? "";
      if (!propId) return { ok: false, reason: `${action} mist een prop` };
      const buildingParam = typeof params.building_id === "string" && params.building_id.trim() ? params.building_id.trim() : null;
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
      });
    }

    if (accepted.length === 0) {
      this.awaitingDecision = false;
      this.idleSinceMs = this.simNowMs;
      return { accepted: 0, rejected };
    }

    this.awaitingDecision = false;
    this.thought = decision.thought;
    this.feelingWords = decision.feeling_words;

    const highPriority = meta.trigger === "offering" || meta.trigger === "companion_flipped";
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

    if (!this.active && !this.walking && !this.interiorWalk) this.startNextQueued();
    return { accepted: accepted.length, rejected };
  }

  applyFallback(
    trigger: TriggerReason,
    meta?: Partial<DecisionMeta> & { error?: string },
  ): ApplyDecisionResult {
    if (this.sleeping) return { accepted: 0, rejected: [] };
    const context = this.getDecisionContext(trigger);
    const decision = this.autopilot.chooseDecision(context);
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

  /** Loopsnelheid volgt licht het ritme: in schemering en nacht iets vlotter. */
  private walkSpeedUnitsPerSec(): number {
    return WALK_SPEED_UNITS_PER_SEC * (0.95 + 0.1 * this.activityLevel());
  }

  private startNextQueued(): void {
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
      if (!move.target || !this.pathfinder.hasNode(move.target)) return false;
      if (!this.pathfinder.isNodeOpen(move.target)) return false;
      if (move.target === this.location) return false;
      return this.beginWalk(move, move.target, null, false);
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
    this.position = { ...node.position };
    this.beginAction(move, def, destination);
    return true;
  }

  private beginWalk(
    move: PlannedMove,
    destination: string,
    forAction: PlannedMove | null,
    auto: boolean,
  ): boolean {
    let path: string[];
    try {
      path = this.pathfinder.findPath(this.location, destination);
    } catch {
      return false;
    }
    if (path.length < 2) return false;

    const destNode = this.pathfinder.getNode(destination);
    let route: { x: number; z: number }[] | null = null;
    let totalDistance = Math.max(0.001, this.pathfinder.pathDistance(path));
    if (!this.waypointRouteIsClear(path)) {
      const fromNode = this.pathfinder.getNode(this.location).position;
      const free = this.interiors.exteriorPath(
        { x: fromNode.x, z: fromNode.z },
        { x: destNode.position.x, z: destNode.position.z },
      );
      if (free.length >= 2) {
        route = free;
        totalDistance = Math.max(0.001, routeDistance(free));
      }
    }
    const startedAtMs = this.simNowMs;
    const endsAtMs = startedAtMs + Math.max(1000, (totalDistance / this.walkSpeedUnitsPerSec()) * 1000);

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
      label: `Onderweg naar ${destNode.name}`,
      why: walkMove.why,
      source: walkMove.source,
      auto,
      for_action: forAction?.action ?? null,
    });
    return true;
  }

  private positionAlongPath(path: string[], traveled: number): Vec3 {
    let remaining = Math.max(0, traveled);
    for (let i = 1; i < path.length; i += 1) {
      const a = this.pathfinder.getNode(path[i - 1]!).position;
      const b = this.pathfinder.getNode(path[i]!).position;
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (remaining <= segLen || i === path.length - 1) {
        const t = segLen > 0 ? Math.min(1, remaining / segLen) : 1;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      }
      remaining -= segLen;
    }
    const last = this.pathfinder.getNode(path[path.length - 1]!).position;
    return { ...last };
  }

  /** Controleert of alle waypoint-segmenten vrij zijn van colliders. */
  private waypointRouteIsClear(path: string[]): boolean {
    for (let i = 1; i < path.length; i += 1) {
      const a = this.pathfinder.getNode(path[i - 1]!).position;
      const b = this.pathfinder.getNode(path[i]!).position;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(length / 0.4));
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        if (!this.interiors.isExteriorFree(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
      }
    }
    return true;
  }

  private advanceWalking(): void {
    const walk = this.walking;
    if (!walk) return;
    walk.traveled += this.walkSpeedUnitsPerSec() * (this.tickMs / 1000);
    const pos =
      walk.route && walk.route.length >= 2
        ? positionOnRoute(walk.route, walk.traveled)
        : this.positionAlongPath(walk.path, walk.traveled);
    this.position = { x: round3(pos.x), y: round3(pos.y), z: round3(pos.z) };
    if (walk.traveled + 1e-6 >= walk.totalDistance) {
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
    this.position = { ...targetNode.position };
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
    const endsAtMs = startedAtMs + Math.max(1, def.duration_sec) * 1000;
    const node = this.pathfinder.getNode(locationId);
    this.location = locationId;
    if (this.pathfinder.hasLocation(locationId)) this.lastLocation = locationId;
    this.position = { ...node.position };
    this.active = { move, startedAtMs, endsAtMs };
    this.currentAction = move.action;
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = endsAtMs;
    this.awaitingDecision = false;

    let effectiveSpeech: string | null = null;
    if (!move.help) {
      effectiveSpeech = move.speech && move.speech.trim() ? move.speech.trim() : null;
      if (move.action === "speak_aloud" && !effectiveSpeech) effectiveSpeech = this.thought;
      if (!effectiveSpeech) {
        effectiveSpeech = pickReaction(def.reactions_nl, [this.day, Math.round(this.minute), move.action, this.ticks]) || null;
      }
      move.speech = effectiveSpeech;
    }

    this.emit("action_started", {
      action: move.action,
      location: locationId,
      label: def.label,
      ends_at: isoFromMs(endsAtMs),
      why: move.why,
      source: move.source,
    });
    this.setSpeech(effectiveSpeech, move.action);
  }

  private completeAction(): void {
    const active = this.active;
    if (!active) return;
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
    const def = findActionDef(this.config.town, move.action) ?? this.interiorActionDef(move);
    const actionLocation = move.help
      ? (move.target ?? this.location)
      : (locationOfAction(this.config.town, move.action) ?? this.location);
    const nowIso = this.isoNow();

    const needsBefore = cloneNeeds(this.needs);
    const moodBefore = this.mood;
    const energyBefore = this.energy;
    const extras: Record<string, unknown> = {};
    let effectiveSpeech = move.speech;
    let helpCfg: HelpActionConfig | null = null;
    let helpReaction: string | null = null;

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
        const note = this.helpNote(payload);
        const template = helpCfg.memory_template_nl || "{actor} hielp me.";
        const memoryText = template.replace(/\{actor\}/g, actor).replace(/\{note\}/g, note || "iets vriendelijks");
        const memory = this.store.insertMemory({
          text: memoryText,
          kind: "social",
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

    if (this.interiors.isInteriorAction(move.action)) {
      const desc = this.interiors.describeInteriorMove(move);
      if (desc.ok) {
        extras.interior_building = desc.room.building_id;
        if (desc.kind === "enter") {
          this.interior = {
            building_id: desc.room.building_id,
            prop_id: null,
            x: desc.room.entry_point.x,
            z: desc.room.entry_point.z,
          };
        } else if (desc.kind === "exit") {
          this.interior = null;
          this.interiorWalk = null;
          this.location = desc.room.location_id;
          this.lastLocation = desc.room.location_id;
          this.position = { ...desc.room.outside_door };
        } else if (desc.kind === "interact" && desc.prop && desc.interaction) {
          extras.prop_id = desc.prop.id;
          extras.interaction = desc.interaction.action;
          if (this.interior) this.interior.prop_id = desc.prop.id;
        } else if (desc.kind === "walk" && desc.prop) {
          extras.prop_id = desc.prop.id;
          if (this.interior) this.interior.prop_id = desc.prop.id;
        }
      }
    }

    if (def?.creates_artifact) {
      const kind = def.creates_artifact as CreativeArtifactKind;
      const avoidMotifs = this.store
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
      const draft = createArtifactDraft(kind, {
        seed: seedForArtifact([
          this.day,
          Math.round(this.minute * 100),
          Math.round(this.simNowMs / 1000),
          move.action,
          this.ticks,
        ]),
        palette: this.config.town.palette,
        params: move.params,
        thought: this.thought,
        speech: effectiveSpeech,
        avoidMotifs,
      });
      const artifact = this.store.insertArtifact({
        kind: draft.kind,
        title: draft.title,
        content: draft.content,
        world_day: this.day,
        created_at: nowIso,
      });
      extras.artifact_id = artifact.id;
      extras.artifact_kind = artifact.kind;
      this.emit("artifact", { artifact });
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
    });

    this.continueAfterWork();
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
    const room = desc.room;
    const building = room.building_id;

    if (desc.kind === "enter") {
      if (this.interior) return false;
      if (this.location !== room.location_id) {
        if (!this.pathfinder.isLocationOpen(room.location_id)) return false;
        return this.beginWalk(move, room.location_id, move, true);
      }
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
      if (this.location !== room.location_id) {
        if (!this.pathfinder.isLocationOpen(room.location_id)) return false;
        return this.beginWalk(move, room.location_id, move, true);
      }
      this.interior = {
        building_id: building,
        prop_id: null,
        x: room.entry_point.x,
        z: room.entry_point.z,
      };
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
    const runtime = this.interiors.getRuntime(room.building_id);
    if (!runtime) return false;
    const from = { x: this.interior.x, z: this.interior.z };
    const path = runtime.nav.findPath(from, target);
    if (path.length === 0) return false;
    let total = 0;
    for (let i = 1; i < path.length; i += 1) {
      total += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z);
    }
    const dest = { ...path[path.length - 1]! };
    const startedAtMs = this.simNowMs;
    const endsAtMs = startedAtMs + Math.max(600, (total / 1.9) * 1000);
    this.interiorWalk = { move, target: dest, forAction, path, totalDistance: total, startedAtMs, endsAtMs };
    this.currentAction = move.action;
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = endsAtMs;
    this.awaitingDecision = false;
    if (move.speech && move.speech.trim()) this.setSpeech(move.speech, move.action);
    else this.setSpeech(null);
    this.emit("action_started", {
      action: move.action === "exit_building" ? "exit_building" : move.action === "enter_building" ? "enter_building" : "walk_to_prop",
      location: room.location_id,
      label: `Binnen in ${room.name_nl}`,
      why: move.why,
      source: move.source,
    });
    return true;
  }

  private advanceInteriorWalk(): void {
    const walk = this.interiorWalk;
    if (!walk || !this.interior) {
      this.interiorWalk = null;
      return;
    }
    const span = Math.max(1, walk.endsAtMs - walk.startedAtMs);
    const t = Math.min(1, Math.max(0, (this.simNowMs - walk.startedAtMs) / span));
    const pos = positionOnRoute(walk.path, t * walk.totalDistance);
    this.interior.x = round3(pos.x);
    this.interior.z = round3(pos.z);
    if (t < 1) return;
    this.interior.x = walk.target.x;
    this.interior.z = walk.target.z;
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

  /** Verwerkt een antwoord van de Maker (granted/declined) als droge reactie, spraak en herinnering. */
  applyMakerResponse(requestId: string, status: "granted" | "declined", text: string): boolean {
    const clean = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!clean) return false;
    this.thought = clean;
    this.setSpeech(clean, "maker_antwoord");
    try {
      this.store.insertMemory({
        text: clean,
        kind: "social",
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
    const reply = (replyText && replyText.trim()) || this.thought.trim() || "Ik heb je briefje gelezen.";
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
          label: `Verlaat ${room.name_nl}`,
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
          label: `Ga naar binnen in ${room.name_nl}`,
          target: room.building_id,
          duration_sec: 1,
          kind: "special",
        });
      }
    }

    for (const nodeId of this.pathfinder.openNodeIds()) {
      if (nodeId === this.location) continue;
      const node = this.pathfinder.getNode(nodeId);
      actions.push({
        action: WALK_TO,
        label: `Reis naar ${node.name}`,
        target: nodeId,
        kind: "walk",
      });
    }

    return actions;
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
      visitor_name: o.visitor_name,
      message: o.message,
    }));

    const logs = this.store.listActionLogs({ limit: 5 });
    const recentMoves = [...logs].reverse().map((l) => ({
      action_type: l.action_type,
      target_location: l.target_location,
      why: l.reason_why,
      world_day: l.world_day,
      world_minute: l.world_minute,
    }));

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

    return {
      trigger,
      world_day: this.day,
      world_minute: this.minute,
      clock: formatClock(this.minute),
      sleeping: this.sleeping,
      weather: this.time.weatherFor(this.day, this.minute).label,
      location: this.location,
      nearby,
      needs: cloneNeeds(this.needs),
      mood: this.mood,
      energy: this.energy,
      feeling_words: this.feelingWords || describeFeeling(this.mood, this.energy),
      companion: this.companion.getState(),
      recent_moves: recentMoves,
      top_memories: memories,
      causal_hints: causalHints,
      active_requests: activeRequests,
      available_actions: this.getAvailableActions(),
      current_compass: compassArtifact ? compassArtifact.content.slice(0, 500) : null,
      current_beliefs: beliefs,
      missing_needs: missingNeeds(this.needs, this.config.needs),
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

  /* --------------------------------- snapshot -------------------------------- */

  getNow(nowIso?: string): NowResponse {
    const at = nowIso ?? this.isoNow();
    const def =
      (this.currentAction ? findActionDef(this.config.town, this.currentAction) : undefined) ??
      (this.active ? (this.interiorActionDef(this.active.move) ?? undefined) : undefined);
    const activeHelp = this.active?.move.help ?? null;
    const interiorRoom = this.interior ? this.interiors.getRoom(this.interior.building_id) : null;
    let label: string;
    if (this.sleeping) {
      label = "Slapen in De Roost";
    } else if (this.interior && interiorRoom && this.interiorWalk) {
      label = `Binnen in ${interiorRoom.name_nl}`;
    } else if (this.interior && interiorRoom && this.currentAction === "exit_building") {
      label = `Verlaat ${interiorRoom.name_nl}`;
    } else if (this.interior && interiorRoom && !this.currentAction) {
      label = `In ${interiorRoom.name_nl}`;
    } else if (this.currentAction === WALK_TO) {
      const target = this.walking?.targetLocation ?? this.active?.move.target ?? null;
      label = target ? `Onderweg naar ${this.pathfinder.locationName(target)}` : "Onderweg";
    } else if (activeHelp) {
      label = this.config.help.actions[activeHelp.kind]?.action_label_nl ?? "Bezig met hulp";
    } else if (def) {
      label = def.label;
    } else {
      label = "Stil peinzen";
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

    const weather = this.time.weatherFor(this.day, this.minute);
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
      },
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
        sleeping: this.sleeping,
        time_scale: this.time.timeScaleFor(this.sleeping),
      },
      position: {
        x: this.position.x,
        y: this.position.y,
        z: this.position.z,
        location: this.location,
      },
      companion: this.companion.getState(),
      active_offering_count: this.store.countPendingOfferings(),
      interior: this.interior
        ? {
            building_id: this.interior.building_id,
            name_nl: interiorRoom?.name_nl ?? this.interior.building_id,
            prop_id: this.interior.prop_id,
          }
        : null,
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
    };
    this.store.setKv(RUNTIME_KV_KEY, JSON.stringify(runtime));
    this.store.saveCompanionState(this.companion.getState());
  }
}
