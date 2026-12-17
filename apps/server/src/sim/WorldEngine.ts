import {
  NEED_KEYS,
  WALK_TO,
  findActionDef,
  locationOfAction,
  type ActionDef,
  type CompanionState,
  type Decision,
  type DecisionMove,
  type DecisionSource,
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
  bonusForRelief,
  clamp,
  clampMood,
  cloneNeeds,
  computeEnergy,
  computeMood,
  describeFeeling,
  initialNeeds,
} from "./NeedsSystem";
import { Pathfinder } from "./Pathfinder";
import { SeededRng } from "./rng";
import { formatClock, normalizeMinute, worldMinuteAbsolute } from "./TimeSystem";
import { TimeSystem } from "./TimeSystem";

const WALK_SPEED_UNITS_PER_SEC = 2.6;
const IDLE_DECISION_DELAY_MS = 1500;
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
  private readonly autopilot: Autopilot;
  private readonly tickMs: number;
  private readonly locations = new Map<string, TownLocation>();
  private readonly roostId: string;

  private callbacks: Partial<EngineCallbacks> = {};
  private timer: ReturnType<typeof setInterval> | null = null;

  private simNowMs: number;
  private day = 1;
  private minute = 1080;
  private sleeping = false;
  private location = "roost";
  private position: Vec3 = { x: 0, y: 0, z: -12 };
  private needs: Needs = { rest: 0.15, curiosity: 0.45, social: 0.3, expression: 0.35, quiet: 0.2 };
  private mood = 0;
  private energy = 0;
  private feelingWords = "";
  private thought = "";
  private speech: string | null = null;
  private weatherMod = 0;

  private currentAction: string | null = null;
  private actionStartedAtMs: number | null = null;
  private actionEndsAtMs: number | null = null;
  private active: ActiveAction | null = null;
  private walking: WalkingState | null = null;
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
    this.autopilot = new Autopilot(config);
    this.tickMs = Math.max(1, options.tickMs ?? config.tickMs);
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
      this.location = this.locations.has(saved.current_location) ? saved.current_location : this.config.town.spawn_location;
      this.position = { x: saved.pos_x, y: saved.pos_y, z: saved.pos_z };
      this.needs = {
        rest: clamp(saved.need_rest, 0, 1),
        curiosity: clamp(saved.need_curiosity, 0, 1),
        social: clamp(saved.need_social, 0, 1),
        expression: clamp(saved.need_expression, 0, 1),
        quiet: clamp(saved.need_quiet, 0, 1),
      };
      this.thought = saved.thought ?? "";
      this.speech = saved.speech ?? null;
      this.feelingWords = saved.feeling_words ?? "";
      this.weatherMod = saved.weather_mood_modifier ?? 0;
      this.currentAction = saved.current_action ?? null;
      this.actionStartedAtMs = parseIsoMs(saved.action_started_at);
      savedEndsAtMs = parseIsoMs(saved.action_ends_at);
      this.actionEndsAtMs = savedEndsAtMs;
    } else {
      this.day = 1;
      this.minute = 1080;
      this.sleeping = false;
      this.location = this.config.town.spawn_location;
      const spawnLoc = this.pathfinder.getLocation(this.location);
      this.position = { ...spawnLoc.position };
      this.needs = initialNeeds(this.config.character);
      this.thought = "De avond is stil. Ik luister naar wat er beweegt.";
      this.speech = null;
      this.feelingWords = "";
      this.currentAction = null;
      this.actionStartedAtMs = null;
      this.actionEndsAtMs = null;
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
        }
      } catch {
        // Corrupte runtime negeren; de agent_state blijft leidend.
      }
    }

    // Herstel tijden/acties consistent met slaapstatus en agent_state.
    if (this.sleeping) {
      this.queue = [];
      this.active = null;
      this.walking = null;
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

    const weather = this.time.weatherFor(this.day, this.minute);
    this.weatherMod = weather.modifier;
    this.recomputeVitals();
    if (!this.feelingWords) this.feelingWords = describeFeeling(this.mood, this.energy);
    if (!this.thought) this.thought = "De avond is stil. Ik luister naar wat er beweegt.";
    this.awaitingDecision = false;
    this.lastDecisionRequestMs = this.simNowMs;
    this.idleSinceMs = this.simNowMs;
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
    this.mood = computeMood(this.needs, this.recentEventBonus, this.weatherMod);
    this.energy = computeEnergy(this.needs);
  }

  private refreshWeather(): void {
    this.weatherMod = this.time.weatherFor(this.day, this.minute).modifier;
  }

  start(): void {
    if (this.timer) return;
    this.notifySleepIfNeeded();
    if (!this.sleeping && this.isIdle && !this.awaitingDecision) {
      this.requestDecision("startup");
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
    this.simNowMs += this.tickMs;
    this.ticks += 1;

    // 1. Wereldklok met tijdsschaal van de huidige fase (actief/slapend).
    const advanced = this.time.advance(this.day, this.minute, this.tickMs, this.sleeping);
    this.day = advanced.day;
    this.minute = normalizeMinute(advanced.minute);

    const shouldSleep = this.time.isSleepMinute(this.minute);
    if (shouldSleep && !this.sleeping) this.enterSleep();
    else if (!shouldSleep && this.sleeping) this.enterWake();

    // 2. Needs, weer, recent_event_bonus en gevoelens.
    const scale = this.time.timeScaleFor(this.sleeping);
    const deltaMinutes = (scale * this.tickMs) / 60000;
    this.needs = applyNeedDecay(this.needs, deltaMinutes, this.sleeping, this.config.character);
    this.refreshWeather();
    this.recentEventBonus *= Math.pow(0.9985, this.tickMs / 1000);
    this.recomputeVitals();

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
    this.sleeping = true;
    this.queue = [];
    this.active = null;
    this.walking = null;
    this.location = this.roostId;
    const roost = this.pathfinder.getLocation(this.roostId);
    this.position = { ...roost.position };
    this.currentAction = "rest_at_roost";
    this.actionStartedAtMs = this.simNowMs;
    this.actionEndsAtMs = null;
    this.awaitingDecision = false;
    this.sleepCycleDay = this.day;
    this.thought = "Het is ochtend. Ik trek me terug in De Roost.";
    this.speech = null;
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
    this.currentAction = null;
    this.actionStartedAtMs = null;
    this.actionEndsAtMs = null;
    this.location = this.roostId;
    const roost = this.pathfinder.getLocation(this.roostId);
    this.position = { ...roost.position };
    this.thought = "De schemering valt. De nacht ligt open.";
    this.speech = null;
    this.recomputeVitals();
    this.feelingWords = describeFeeling(this.mood, this.energy);
    this.idleSinceMs = this.simNowMs;
    this.awaitingDecision = false;
    this.emit("sleep", { sleeping: false, day: this.day, clock: formatClock(this.minute) });
    this.requestDecision("startup");
  }

  private handleIdle(nowMs: number): void {
    if (this.active || this.walking || this.queue.length > 0) {
      this.idleSinceMs = nowMs;
      return;
    }
    const idleRetryMs = Math.max(30000, this.config.llm.small.timeoutMs + 10000);
    if (!this.awaitingDecision) {
      if (nowMs - this.idleSinceMs >= IDLE_DECISION_DELAY_MS) this.requestDecision("idle");
    } else if (nowMs - this.lastDecisionRequestMs >= idleRetryMs) {
      this.awaitingDecision = false;
      this.idleSinceMs = nowMs;
      this.requestDecision("idle");
    }
  }

  /* --------------------------------- decisions -------------------------------- */

  private requestDecision(trigger: TriggerReason): void {
    if (this.sleeping) return;
    if (this.awaitingDecision || this.active || this.walking || this.queue.length > 0) return;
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
    if (!this.active && !this.walking && this.queue.length === 0) {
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
    projected: { location: string; pending: number; flipped: boolean },
  ): NormalizeResult {
    const action = typeof raw.action === "string" ? raw.action.trim() : "";
    if (!action) return { ok: false, reason: "lege actie" };

    const why = typeof raw.why === "string" && raw.why.trim() ? raw.why.trim().slice(0, 240) : "Geen reden opgegeven.";
    const speech =
      typeof raw.speech === "string" && raw.speech.trim() ? raw.speech.trim().slice(0, 300) : null;
    const params: Record<string, unknown> = isRecord(raw.params) ? { ...raw.params } : {};
    let target = typeof raw.target === "string" && raw.target.trim() ? raw.target.trim() : null;

    if (action === WALK_TO) {
      if (!target) return { ok: false, reason: "walk_to mist een target" };
      if (!this.pathfinder.hasLocation(target)) return { ok: false, reason: `Onbekende locatie: ${target}` };
      if (target === projected.location) return { ok: false, reason: "Alder is al op die locatie" };
      projected.location = target;
      return { ok: true, move: { action, target, params, why, speech } };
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

    if (!this.active && !this.walking) this.startNextQueued();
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
    return !this.active && !this.walking && this.queue.length === 0;
  }

  private startNextQueued(): void {
    while (!this.sleeping && !this.active && !this.walking && this.queue.length > 0) {
      const move = this.queue.shift()!;
      const started = this.dispatchMove(move);
      if (started) return;
    }
    if (!this.sleeping && !this.active && !this.walking) {
      this.idleSinceMs = this.simNowMs;
      this.requestDecision("action_complete");
    }
  }

  /** Start een geplande move: wandel eerst (indien nodig) en voer daarna de actie uit. */
  private dispatchMove(move: PlannedMove): boolean {
    if (this.sleeping) return false;
    if (move.action === WALK_TO) {
      if (!move.target || !this.pathfinder.hasLocation(move.target)) return false;
      if (move.target === this.location) return false;
      return this.beginWalk(move, move.target, null, false);
    }

    const def = findActionDef(this.config.town, move.action);
    if (!def) return false;
    if (def.requires_pending_offering && this.store.countPendingOfferings() <= 0) return false;
    if (def.requires_companion_flipped && !this.companion.isFlipped()) return false;

    const actionLocation = locationOfAction(this.config.town, move.action);
    let destination: string;
    if (actionLocation) destination = actionLocation;
    else if (move.action === "help_tik") destination = this.companion.getState().location;
    else destination = this.location;

    if (destination !== this.location) {
      return this.beginWalk(move, destination, move, true);
    }

    if (move.action === "help_tik" && !this.companion.isFlipped()) return false;

    const loc = this.pathfinder.getLocation(destination);
    this.location = destination;
    this.position = { ...loc.position };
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

    const destLoc = this.pathfinder.getLocation(destination);
    const totalDistance = Math.max(0.001, this.pathfinder.pathDistance(path));
    const startedAtMs = this.simNowMs;
    const endsAtMs = startedAtMs + Math.max(1000, (totalDistance / WALK_SPEED_UNITS_PER_SEC) * 1000);

    const walkMove: PlannedMove = auto
      ? {
          action: WALK_TO,
          target: destination,
          params: { auto: true, for_action: forAction?.action ?? null },
          why: `Op weg naar ${destLoc.name}${forAction ? ` voor ${forAction.action}` : ""}.`,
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
    };
    this.currentAction = WALK_TO;
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = endsAtMs;
    this.awaitingDecision = false;
    this.speech = null;

    this.emit("action_started", {
      action: WALK_TO,
      target_location: destination,
      location: destination,
      label: `Onderweg naar ${destLoc.name}`,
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
      const a = this.pathfinder.getLocation(path[i - 1]!).position;
      const b = this.pathfinder.getLocation(path[i]!).position;
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (remaining <= segLen || i === path.length - 1) {
        const t = segLen > 0 ? Math.min(1, remaining / segLen) : 1;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      }
      remaining -= segLen;
    }
    const last = this.pathfinder.getLocation(path[path.length - 1]!).position;
    return { ...last };
  }

  private advanceWalking(): void {
    const walk = this.walking;
    if (!walk) return;
    walk.traveled += WALK_SPEED_UNITS_PER_SEC * (this.tickMs / 1000);
    const pos = this.positionAlongPath(walk.path, walk.traveled);
    this.position = { x: round3(pos.x), y: round3(pos.y), z: round3(pos.z) };
    if (walk.traveled + 1e-6 >= walk.totalDistance) {
      this.finishWalk();
    }
  }

  private finishWalk(): void {
    const walk = this.walking;
    if (!walk) return;
    this.walking = null;

    const targetLoc = this.pathfinder.getLocation(walk.targetLocation);
    this.location = targetLoc.id;
    this.position = { ...targetLoc.position };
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
    if (this.queue.length > 0) {
      this.startNextQueued();
      return;
    }
    this.idleSinceMs = this.simNowMs;
    this.requestDecision("action_complete");
  }

  private beginAction(move: PlannedMove, def: ActionDef, locationId: string): void {
    const startedAtMs = this.simNowMs;
    const endsAtMs = startedAtMs + Math.max(1, def.duration_sec) * 1000;
    const loc = this.pathfinder.getLocation(locationId);
    this.location = locationId;
    this.position = { ...loc.position };
    this.active = { move, startedAtMs, endsAtMs };
    this.currentAction = move.action;
    this.actionStartedAtMs = startedAtMs;
    this.actionEndsAtMs = endsAtMs;
    this.awaitingDecision = false;

    let effectiveSpeech = move.speech;
    if (move.action === "speak_aloud" && !effectiveSpeech) effectiveSpeech = this.thought;
    if (move.action === "speak_aloud") move.speech = effectiveSpeech;
    this.speech = effectiveSpeech;

    this.emit("action_started", {
      action: move.action,
      location: locationId,
      label: def.label,
      ends_at: isoFromMs(endsAtMs),
      why: move.why,
      source: move.source,
    });
    if (effectiveSpeech) {
      this.emit("speech", { text: effectiveSpeech, action: move.action });
    }
  }

  private completeAction(): void {
    const active = this.active;
    if (!active) return;
    if (this.sleeping) {
      this.active = null;
      this.currentAction = null;
      this.actionStartedAtMs = null;
      this.actionEndsAtMs = null;
      return;
    }

    this.active = null;
    this.currentAction = null;
    this.actionStartedAtMs = null;
    this.actionEndsAtMs = null;

    const move = active.move;
    const def = findActionDef(this.config.town, move.action) ?? null;
    const actionLocation = locationOfAction(this.config.town, move.action) ?? this.location;
    const nowIso = this.isoNow();

    const needsBefore = cloneNeeds(this.needs);
    const moodBefore = this.mood;
    const energyBefore = this.energy;

    if (def) {
      const updatedNeeds = applyActionNeedDeltas(this.needs, def);
      const relief = actionRelief(needsBefore, updatedNeeds);
      this.needs = updatedNeeds;
      this.recentEventBonus = clamp(this.recentEventBonus + bonusForRelief(relief), -0.2, 0.25);
    }

    const extras: Record<string, unknown> = {};
    let effectiveSpeech = move.speech;
    if (move.action === "speak_aloud" && !effectiveSpeech) effectiveSpeech = this.thought;
    if (move.action === "speak_aloud") {
      move.speech = effectiveSpeech;
      this.speech = effectiveSpeech;
    }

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

    if (def?.creates_artifact) {
      const kind = def.creates_artifact as CreativeArtifactKind;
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
      label: def?.label ?? move.action,
      source: move.source,
      outcome,
      artifact_id: extras.artifact_id ?? null,
      offering_id: extras.offering_id ?? null,
    });

    if (this.queue.length > 0) {
      this.startNextQueued();
    } else {
      this.idleSinceMs = this.simNowMs;
      this.requestDecision("action_complete");
    }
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

    for (const loc of this.config.town.locations) {
      if (loc.id === this.location) continue;
      actions.push({
        action: WALK_TO,
        label: `Reis naar ${loc.name}`,
        target: loc.id,
        kind: "walk",
      });
    }

    return actions;
  }

  getDecisionContext(trigger: TriggerReason): DecisionContext {
    const nearby = [...new Set([this.location, ...this.pathfinder.neighbors(this.location), this.companion.getState().location])];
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
    };
  }

  /* --------------------------------- snapshot -------------------------------- */

  getNow(nowIso?: string): NowResponse {
    const at = nowIso ?? this.isoNow();
    const def = this.currentAction ? findActionDef(this.config.town, this.currentAction) : undefined;
    let label: string;
    if (this.sleeping) {
      label = "Slapen in De Roost";
    } else if (this.currentAction === WALK_TO) {
      const target = this.walking?.targetLocation ?? this.active?.move.target ?? null;
      label = target ? `Onderweg naar ${this.pathfinder.locationName(target)}` : "Onderweg";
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
      },
      thought: this.thought,
      speech: this.speech,
      feeling: {
        mood: this.mood,
        energy: this.energy,
        words: this.feelingWords || describeFeeling(this.mood, this.energy),
      },
      needs: cloneNeeds(this.needs),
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
      need_rest: this.needs.rest,
      need_curiosity: this.needs.curiosity,
      need_social: this.needs.social,
      need_expression: this.needs.expression,
      need_quiet: this.needs.quiet,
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
    };
    this.store.setKv(RUNTIME_KV_KEY, JSON.stringify(runtime));
    this.store.saveCompanionState(this.companion.getState());
  }
}
