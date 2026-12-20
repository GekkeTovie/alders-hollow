import {
  V21_LLM_DISCIPLINE,
  allActionDefs,
  locationOfAction,
  resolveCharacterVoice,
  type CharacterCoreWithExtensions,
  type Decision,
  type DecisionMove,
  type DecisionV21,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { llmFallbackTiers, type AppConfig } from "../config";
import { cooldownCyclesForRealTime } from "../sim/TimeSystem";
import type {
  ApplyDecisionResult,
  DecisionContext,
  DecisionMeta,
  DecisionWorkerPort,
  EnginePort,
  HelpReactionRequest,
  LlmClientPort,
  LlmRuntimeStatus,
  LlmTier,
  MakerRequestRecordV21,
  TriggerReason,
  WorldStore,
} from "../contracts";
import { CharacterSheetManager } from "./CharacterSheetManager";
import { ContextRetriever } from "./ContextRetriever";
import { HobbySkillManager } from "./HobbySkillManager";
import { DrawingPlanner, type DrawingPlannerPort } from "./DrawingPlanner";
import { MOTIF_POOL, pickMotif } from "../sim/ArtifactGenerator";
import { InterestManager } from "./InterestManager";
import { LlmClient } from "./LlmClient";
import { MakerProtocolManager } from "./MakerProtocolManager";
import { MemoryManager } from "./MemoryManager";
import { PromptBuilder } from "./PromptBuilder";
import { SleepConsolidator, topicForAction } from "./SleepConsolidator";
import { ZoneUnlockManager } from "./ZoneUnlockManager";
import { isPreSleepMinute, minutesUntilSleep } from "./rhythm";
import {
  callStructured,
  containsDutch,
  disciplineMaxTokens,
  EnglishDecisionV21Schema,
  StructuredCallError,
  type LlmAttempt,
} from "./validation";

export interface DecisionWorkerOptions {
  config: AppConfig;
  store: WorldStore;
  engine: EnginePort;
  llmClient?: LlmClientPort;
  onEvent?: (event: RealtimeEvent) => void;
  nowMs?: () => number;
  /** Test-only replacement for the sleep consolidator. */
  sleepConsolidator?: { consolidate(day: number): Promise<unknown> };
  /** Optional drawing planner override; when omitted, production builds one for real LLM runs. */
  drawingPlanner?: DrawingPlannerPort;
  /** Legacy injection kept for compatibility; v2.1 Maker requests live in SQLite. */
  makerRequests?: unknown;
}

interface DecisionJob {
  kind: "decision";
  trigger: TriggerReason;
  priority: number;
}

const TRIGGER_PRIORITY: Record<TriggerReason, number> = {
  offering: 0,
  companion_flipped: 1,
  startup: 2,
  action_complete: 3,
  idle: 4,
};

function isRoutine(trigger: TriggerReason): boolean {
  return trigger !== "offering" && trigger !== "companion_flipped";
}

const DRAWING_ACTIONS = new Set([
  "sketch_atelier",
  "draw_in_atelier",
  "draw_blueprint",
  "draw_small_sketch",
  "ink_sketch",
  "sketch_arch",
  "sketch_sky_chart",
  "sign_drawing",
]);

const CREATIVE_ACTIONS = new Set([
  "sketch_atelier",
  "code_terminal",
  "livecode_strudel",
  "paint_wall_glyph",
  "brew_potion",
  "craft_at_station",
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
]);
const CREATIVE_REQUEST = /(draw|sketch|paint|illustr|music|sound|synth|melody|song|compose|kalimba|glockenspiel|handpan|ocarina|drum|instrument|code|program|brew|potion|script|html|poem|story|photo|teken|schets|schilder|muziek|klank|melodie|lied|instrument|brouwsel)/i;

const CANONICAL_TO_LEGACY_NODE: Record<string, string> = {
  roost: "roost",
  atelier: "atelier",
  terminal_cafe: "terminal",
  sound_corner: "sound_corner",
  pendulum_chamber: "dark_grove",
  museum_newsstand: "watchtower",
  ruins_archive: "archive",
  offering_altar: "shrine",
  phone_booth: "payphone",
  pond: "pond",
  scrap_yard: "kitchen_garden",
  vending_contraption: "night_market",
  the_edge: "lookout",
  mystery_monument: "lookout",
  // passthrough legacy ids
  terminal: "terminal",
  shrine: "shrine",
  payphone: "payphone",
  lookout: "lookout",
  night_market: "night_market",
  kitchen_garden: "kitchen_garden",
  archive: "archive",
  watchtower: "watchtower",
  dark_grove: "dark_grove",
  old_bridge: "old_bridge",
};

const LEGACY_TO_CANONICAL_NODE: Record<string, string> = {
  roost: "roost",
  atelier: "atelier",
  terminal: "terminal_cafe",
  shrine: "offering_altar",
  payphone: "phone_booth",
  sound_corner: "sound_corner",
  pond: "pond",
  lookout: "the_edge",
  night_market: "vending_contraption",
  kitchen_garden: "scrap_yard",
  archive: "ruins_archive",
  watchtower: "museum_newsstand",
  dark_grove: "pendulum_chamber",
  old_bridge: "old_bridge",
};

const DEFAULT_ACTION_BY_CANONICAL: Record<string, { action: string; target: string }> = {
  roost: { action: "rest_at_roost", target: "roost" },
  atelier: { action: "mix_ink", target: "atelier" },
  terminal_cafe: { action: "run_floppy", target: "terminal" },
  sound_corner: { action: "play_piano", target: "sound_corner" },
  pendulum_chamber: { action: "listen_owls", target: "dark_grove" },
  museum_newsstand: { action: "observe_sky", target: "watchtower" },
  ruins_archive: { action: "read_archive", target: "archive" },
  offering_altar: { action: "inspect_shrine", target: "shrine" },
  phone_booth: { action: "use_payphone", target: "payphone" },
  pond: { action: "stare_at_pond", target: "pond" },
  scrap_yard: { action: "tend_garden", target: "kitchen_garden" },
  vending_contraption: { action: "browse_stall", target: "night_market" },
  the_edge: { action: "observe_edge", target: "lookout" },
  mystery_monument: { action: "map_landmarks", target: "lookout" },
};

const ENGINE_INVENTORY_ACTIONS = new Set([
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
  "sell_item",
  "buy_item",
  "place_item_display",
  "give_item_tik",
  "scavenge_yard",
  "use_vending",
  "shake_vending",
]);
const ENGINE_INTERIOR_ACTIONS = new Set(["walk_to_prop", "interact_with_prop", "enter_building", "exit_building"]);

function legacyNodeId(id: string | null | undefined): string | null {
  if (!id) return null;
  const clean = id.trim().toLowerCase();
  return CANONICAL_TO_LEGACY_NODE[clean] ?? clean;
}

function canonicalNodeId(id: string | null | undefined): string | null {
  if (!id) return null;
  const clean = id.trim().toLowerCase();
  return LEGACY_TO_CANONICAL_NODE[clean] ?? clean;
}

function cleanReactionText(raw: string, maxLength = 160): string {
  const firstLine = raw.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
  const unquoted = firstLine.replace(/^["'`\u201c\u2018]+|["'`\u201d\u2019]+$/g, "");
  const clean = unquoted.replace(/\s+/g, " ").trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 1).trimEnd()}…` : clean;
}

function makerReactionText(request: MakerRequestRecordV21, addressAs: string): string {
  const note = request.maker_note?.replace(/\s+/g, " ").trim();
  const subject = `${addressAs.charAt(0).toUpperCase()}${addressAs.slice(1)}`;
  if (request.status === "granted") {
    return note
      ? `${subject} granted "${request.title}": ${note} First I will ${request.first_experiment.replace(/\.$/, "")}.`
      : `${subject} granted "${request.title}". First I will ${request.first_experiment.replace(/\.$/, "")}.`;
  }
  return note
    ? `${subject} declined "${request.title}": ${note} I will improvise with what I have.`
    : `${subject} declined "${request.title}". I will improvise with what I have.`;
}

/** Choose the creative tier for making decisions; otherwise the normal small tier. */
export function chooseDecisionTier(context: DecisionContext): LlmTier {
  const creativeAvailable = context.available_actions.some((a) => CREATIVE_ACTIONS.has(a.action));
  if (!creativeAvailable) return "small";
  if (context.trigger === "offering" && context.active_requests.some((r) => CREATIVE_REQUEST.test(r.message))) return "creative";
  // Needs are stored as fulfillment (0 = deficit, 1 = full): low expression means a deficit.
  const expressionDeficit = 1 - context.needs.expression;
  if (expressionDeficit >= 0.6) return "creative";
  const maxDeficit = Math.max(...Object.values(context.needs).map((value) => 1 - value));
  if (expressionDeficit >= 0.45 && expressionDeficit >= maxDeficit) return "creative";
  return "small";
}

/**
 * Sole owner of LLM calls during the awake state.
 * - non-blocking: request*() returns immediately
 * - single-concurrency: never more than 1 LLM call at once (decision or consolidation)
 * - priority: offering > companion_flipped > startup > action_complete > idle
 * - routine throttle via MIN_DECISION_INTERVAL_MS; high priority never waits
 * - timeout/Zod failure/circuit open => deterministic engine fallback
 * - pre-sleep/sleeping guard: stale decisions are discarded and planned speech is stripped
 */
export class DecisionWorker implements DecisionWorkerPort {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly engine: EnginePort;
  private readonly llm: LlmClientPort;
  private readonly nowMs: () => number;
  private readonly promptBuilder: PromptBuilder;
  private readonly retriever: ContextRetriever;
  private readonly makerProtocol: MakerProtocolManager;
  private readonly hobby: HobbySkillManager;
  private readonly interests: InterestManager;
  private readonly consolidator: { consolidate(day: number): Promise<unknown> };
  private readonly zoneUnlocks: ZoneUnlockManager;
  private readonly drawingPlanner: DrawingPlannerPort | null;
  private readonly appliedZoneUnlocks = new Set<string>();
  private readonly allowedEngineActions: Set<string>;

  private running = false;
  private processing = false;
  private pendingDecision: DecisionJob | null = null;
  private readonly consolidationQueue: number[] = [];
  private readonly consolidatedDays = new Set<number>();
  private readonly helpReactionQueue: HelpReactionRequest[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastRoutineStartedAt: number | null = null;

  constructor(options: DecisionWorkerOptions) {
    this.config = options.config;
    this.store = options.store;
    this.engine = options.engine;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.llm = options.llmClient ?? new LlmClient(this.config, { nowMs: this.nowMs });
    // Keep injected FakeLlm test doubles at their exact call counts: the planner only runs
    // in production (real LlmClient) or when a test injects a drawingPlanner explicitly.
    const plannerAutoEnabled =
      process.env.DRAWING_PLANNER_ENABLED === "true" ||
      (process.env.DRAWING_PLANNER_ENABLED !== "false" && process.env.NODE_ENV !== "test" && process.env.VITEST === undefined);
    this.drawingPlanner =
      options.drawingPlanner ??
      (!options.llmClient && this.config.llm.enabled && plannerAutoEnabled
        ? new DrawingPlanner({ config: this.config, llm: this.llm, nowMs: this.nowMs })
        : null);
    const extendedCharacter = this.config.character as CharacterCoreWithExtensions;
    this.makerProtocol = new MakerProtocolManager(
      this.store,
      {
        cooldownCycles: Math.max(0, Math.floor(extendedCharacter.maker_protocol?.cooldown_cycles ?? 5)),
        maxOpenRequests: extendedCharacter.maker_protocol?.max_open_requests ?? 2,
      },
      { nowMs: this.nowMs },
    );
    this.hobby = new HobbySkillManager(this.store, { nowMs: this.nowMs });
    this.interests = new InterestManager(this.store, { library: this.config.interestLibrary ?? [] });
    this.zoneUnlocks = new ZoneUnlockManager(this.config, this.store, { nowMs: this.nowMs });
    this.promptBuilder = new PromptBuilder(this.config, this.store);
    this.retriever = new ContextRetriever(this.config, this.store);
    this.allowedEngineActions = new Set([
      ...allActionDefs(this.config.town).map((action) => action.id),
      ...ENGINE_INVENTORY_ACTIONS,
      ...ENGINE_INTERIOR_ACTIONS,
      "walk_to",
      "roam",
    ]);
    const memoryManager = new MemoryManager(this.store, this.config.character.evolution_rules.max_long_term_memories, {
      nowMs: this.nowMs,
    });
    // Reconcile once at startup so legacy/direct rows never boot over the cap.
    memoryManager.reconcileLimits();
    if (options.sleepConsolidator) {
      this.consolidator = options.sleepConsolidator;
    } else {
      const sheetManager = new CharacterSheetManager(this.store, this.config.character.evolution_rules, {
        nowMs: this.nowMs,
      });
      const interestManager = this.interests;
      this.consolidator = new SleepConsolidator({
        config: this.config,
        store: this.store,
        llm: this.llm,
        promptBuilder: this.promptBuilder,
        memoryManager,
        sheetManager,
        interestManager,
        nowMs: this.nowMs,
        onEvent: options.onEvent,
      });
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.syncZoneUnlocks();
    this.pump();
  }

  /** Push persisted brain unlocks to the simulation when it supports unlockZone. */
  private syncZoneUnlocks(): void {
    if (typeof this.engine.unlockZone !== "function") return;
    let records: ReturnType<ZoneUnlockManager["listUnlocked"]>;
    try {
      records = this.zoneUnlocks.listUnlocked();
    } catch {
      return;
    }
    for (const record of records) {
      if (this.appliedZoneUnlocks.has(record.zone_id)) continue;
      try {
        this.engine.unlockZone(record.zone_id, {
          gate_id: record.gate_id,
          zone_name: record.zone_name,
          message: record.message,
          world_day: record.world_day,
          trigger_kind: record.trigger_kind,
        });
        this.appliedZoneUnlocks.add(record.zone_id);
      } catch {
        // a failing engine sync is retried on the next pump
      }
    }
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingDecision = null;
    this.consolidationQueue.length = 0;
    this.helpReactionQueue.length = 0;
  }

  getLlmStatus(): LlmRuntimeStatus {
    return this.llm.getStatus();
  }

  isBusy(): boolean {
    return this.processing;
  }

  queueLength(): number {
    return (this.pendingDecision ? 1 : 0) + this.consolidationQueue.length + this.helpReactionQueue.length;
  }

  /** Non-blocking, event-driven: later formulate one short English reaction to a completed help action. */
  requestHelpReaction(input: HelpReactionRequest): void {
    if (!input || !input.help_action_id) return;
    if (this.helpReactionQueue.length >= 8) this.helpReactionQueue.shift();
    this.helpReactionQueue.push(input);
    this.pump();
  }

  requestDecision(trigger: TriggerReason): void {
    const priority = TRIGGER_PRIORITY[trigger];
    const job: DecisionJob = { kind: "decision", trigger, priority };
    if (!this.pendingDecision) {
      this.pendingDecision = job;
    } else if (priority < this.pendingDecision.priority) {
      // High priority displaces a waiting routine job; never the other way around.
      this.pendingDecision = job;
    }
    this.pump();
  }

  requestConsolidation(worldDay: number): void {
    if (!Number.isFinite(worldDay) || worldDay < 1) return;
    if (this.consolidatedDays.has(worldDay) || this.consolidationQueue.includes(worldDay)) return;
    const existingDiary = this.store
      .listArtifacts({ kind: "diary", limit: 120 })
      .some((artifact) => artifact.world_day === worldDay);
    if (existingDiary) {
      this.consolidatedDays.add(worldDay);
      return;
    }
    // Consolidation has priority: drop any queued routine decision waiting for the throttle.
    if (this.pendingDecision && isRoutine(this.pendingDecision.trigger)) {
      this.pendingDecision = null;
    }
    this.consolidationQueue.push(worldDay);
    this.pump();
  }

  private pump(): void {
    if (!this.running || this.processing) return;
    this.syncZoneUnlocks();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const decision = this.pendingDecision;
    if (decision) {
      if (isRoutine(decision.trigger)) {
        const dueIn =
          this.lastRoutineStartedAt === null
            ? 0
            : this.lastRoutineStartedAt + this.config.llm.minDecisionIntervalMs - this.nowMs();
        if (dueIn > 2) {
          // While a routine decision waits for its throttle, sleep consolidation may go first.
          if (this.consolidationQueue.length > 0) {
            const day = this.consolidationQueue.shift() as number;
            this.startConsolidation(day);
            return;
          }
          this.timer = setTimeout(() => {
            this.timer = null;
            this.pump();
          }, dueIn);
          return;
        }
      }
      this.pendingDecision = null;
      if (isRoutine(decision.trigger)) this.lastRoutineStartedAt = this.nowMs();
      this.startDecision(decision.trigger);
      return;
    }

    if (this.consolidationQueue.length > 0) {
      const day = this.consolidationQueue.shift() as number;
      this.startConsolidation(day);
      return;
    }

    if (this.helpReactionQueue.length > 0) {
      const reaction = this.helpReactionQueue.shift() as HelpReactionRequest;
      this.startHelpReaction(reaction);
    }
  }

  private startHelpReaction(input: HelpReactionRequest): void {
    this.processing = true;
    void this.runHelpReaction(input)
      .catch(() => {
        // A failed reaction formulation must not block the worker; the engine shows its fallback text.
      })
      .finally(() => {
        this.processing = false;
        this.pump();
      });
  }

  private async runHelpReaction(input: HelpReactionRequest): Promise<void> {
    const started = this.nowMs();
    const worldDay = (this.engine as unknown as { getWorldDay?: () => number }).getWorldDay?.() ?? 1;
    const extended = this.config.character as CharacterCoreWithExtensions;
    const makerConfig = extended.maker_protocol;
    const voice = resolveCharacterVoice(extended.character_voice);
    const messages = [
      {
        role: "system" as const,
        content: [
          `You are ${this.config.character.name}, a ${this.config.character.species.toLowerCase()} in ${this.config.town.town_name}.`,
          `You speak briefly, thoughtfully, exclusively in natural English, in your ${voice.label.toLowerCase()} voice.`,
          voice.guidance,
          "Write exactly one sentence (max 16 words) reacting to what the visitor just did for you.",
          "Reply with only the sentence: no JSON, no quotation marks, no explanation. Never Dutch.",
          makerConfig?.tone ? `Tone toward visitors: ${makerConfig.tone}` : "",
        ]
          .filter(Boolean)
          .join(" "),
      },
      {
        role: "user" as const,
        content: JSON.stringify({
          visitor: input.actor,
          help_kind: input.kind,
          effect: input.effect_summary,
          note: input.note ? input.note.slice(0, 200) : null,
          fallback: input.fallback_text,
        }),
      },
    ];
    try {
      const result = await this.llm.chat({
        tier: "small",
        messages,
        maxTokens: disciplineMaxTokens(V21_LLM_DISCIPLINE.min_completion_tokens),
        temperature: 0.7,
      });
      const text = cleanReactionText(result.content);
      const english = text.length > 0 && !containsDutch(text);
      this.store.insertLlmCall({
        world_day: worldDay,
        tier: "small",
        model_name: result.model,
        prompt_tokens: result.promptTokens,
        completion_tokens: result.completionTokens,
        latency_ms: result.latencyMs,
        ok: english,
        outcome: english ? "help_reaction" : "help_reaction_rejected",
        created_at: new Date(this.nowMs()).toISOString(),
      });
      if (english) {
        this.engine.applyHelpReaction?.(input.help_action_id, text);
      }
    } catch {
      try {
        this.store.insertLlmCall({
          world_day: worldDay,
          tier: "small",
          model_name: this.config.llm.small.model,
          prompt_tokens: 0,
          completion_tokens: 0,
          latency_ms: Math.max(0, Math.round(this.nowMs() - started)),
          ok: false,
          outcome: "help_reaction_failed",
          created_at: new Date(this.nowMs()).toISOString(),
        });
      } catch {
        // ignore logging errors; the fallback text is already shown
      }
    }
  }

  private startDecision(trigger: TriggerReason): void {
    this.processing = true;
    void this.runDecision(trigger)
      .catch(() => {
        // runDecision catches its own errors; this is the final safety net.
      })
      .finally(() => {
        this.processing = false;
        this.pump();
      });
  }

  private startConsolidation(day: number): void {
    this.processing = true;
    this.consolidatedDays.add(day);
    void this.consolidator
      .consolidate(day)
      .catch(() => {
        // A failed consolidation must not block the worker.
      })
      .finally(() => {
        this.processing = false;
        this.syncZoneUnlocks();
        this.pump();
      });
  }

  private acknowledgedMakerIds(): Set<number> {
    try {
      const raw = this.store.getKv("maker_ack_ids");
      if (!raw) return new Set();
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.map((id) => Number(id)).filter((id) => Number.isFinite(id)));
    } catch {
      return new Set();
    }
  }

  /** Process unread Maker answers (granted/declined) at the start of a decision cycle. */
  private processMakerResponses(): void {
    try {
      const ack = this.acknowledgedMakerIds();
      const resolved = this.makerProtocol
        .list({ limit: 40 })
        .filter((request) => (request.status === "granted" || request.status === "declined") && !ack.has(request.id))
        .slice(0, 4);
      if (resolved.length === 0) return;
      const addressAs = (this.config.character as CharacterCoreWithExtensions).maker_protocol?.address_as ?? "the Maker";
      for (const request of resolved) {
        const text = makerReactionText(request, addressAs);
        try {
          this.engine.applyMakerResponse?.(String(request.id), request.status as "granted" | "declined", text);
        } catch {
          // an engine error must not block acknowledgement
        }
        ack.add(request.id);
      }
      try {
        this.store.setKv("maker_ack_ids", JSON.stringify([...ack].slice(-200)));
      } catch {
        // ack persistence is best effort
      }
    } catch {
      // Maker state must never break the decision loop
    }
  }

  /** Submit a model-proposed Maker request through the v2.1 SQLite protocol with cooldown/max checks. */
  private submitMakerRequest(decision: DecisionV21, context: DecisionContext): MakerRequestRecordV21[] {
    const drafts: unknown[] = [];
    if (decision.maker_request) drafts.push(decision.maker_request);
    for (const move of decision.moves) {
      if (move.action === "submit_maker_request") drafts.push(move.params);
    }
    const submitted: MakerRequestRecordV21[] = [];
    const seenTitles = new Set<string>();
    for (const draft of drafts) {
      const channel =
        draft && typeof draft === "object" && typeof (draft as { channel?: unknown }).channel === "string"
          ? (draft as { channel: string }).channel
          : "bounty_board";
      // Board wishes are deposited by WorldEngine only after Alder walks to the board
      // and completes post_bounty; legacy altar/phone wishes still submit immediately.
      if (channel !== "offering_altar" && channel !== "phone_booth") continue;
      const title =
        draft && typeof draft === "object" && typeof (draft as { title?: unknown }).title === "string"
          ? (draft as { title: string }).title.toLowerCase()
          : "";
      if (title && seenTitles.has(title)) continue;
      try {
        const result = this.makerProtocol.submit(draft, context.world_day);
        if (result.ok && result.request) {
          submitted.push(result.request);
          seenTitles.add(result.request.title.toLowerCase());
        }
      } catch {
        // validation/storage errors must not break the decision
      }
    }
    return submitted;
  }

  /** Enrich context with short relevant summaries from the FTS5 layer (details only on lookup). */
  private enrichContext(context: DecisionContext): DecisionContext {
    try {
      const retrieved = this.retriever.retrieve(context, { memoryLimit: 4, factLimit: 5 });
      try {
        const observation = [
          ...retrieved.facts.map((fact) => fact.summary),
          ...(context.nearby ?? []),
          ...((context.active_requests ?? []).map((request) => request.message)),
        ].join(" ");
        this.interests.observe(observation, context.world_day);
      } catch {
        // observation momentum is best effort
      }
      return {
        ...context,
        retrieved_memories: retrieved.memories,
        retrieved_facts: retrieved.facts,
        looked_up_details: undefined,
      };
    } catch {
      return { ...context, looked_up_details: undefined };
    }
  }

  private logAttempts(
    worldDay: number,
    attempts: LlmAttempt[],
    nowIso: string,
    overrideLast?: { ok: boolean; outcome: string },
  ): void {
    attempts.forEach((attempt, index) => {
      if (!attempt.attempted) return;
      const last = index === attempts.length - 1;
      this.store.insertLlmCall({
        world_day: worldDay,
        // llm_calls keeps the legacy small/big contract; creative calls count as big with their real model name.
        tier: attempt.tier === "creative" ? "big" : attempt.tier,
        model_name: attempt.model_name,
        prompt_tokens: attempt.prompt_tokens,
        completion_tokens: attempt.completion_tokens,
        latency_ms: attempt.latency_ms,
        ok: last && overrideLast ? overrideLast.ok : attempt.ok,
        outcome: last && overrideLast ? overrideLast.outcome : attempt.outcome,
        created_at: nowIso,
      });
    });
  }

  /** Safe English action at a canonical location; used when a mapped move would be unknown to the engine. */
  private safeActionFor(location: string | null | undefined): { action: string; target: string } {
    const canonical = canonicalNodeId(location);
    const mapped = canonical ? DEFAULT_ACTION_BY_CANONICAL[canonical] : undefined;
    if (mapped) return mapped;
    return DEFAULT_ACTION_BY_CANONICAL.roost!;
  }

  /**
   * Adapter from the v2.1 Decision contract to the engine's current action vocabulary.
   * Engine-owned legacy actions are still supported in Session 2; when the engine accepts
   * canonical v2.1 actions natively this mapping can be simplified.
   */
  private mapMove(raw: DecisionV21["moves"][number], context: DecisionContext, silent: boolean): DecisionMove | null {
    let action = raw.action as string;
    let target: string | null = raw.target ?? null;
    const params: Record<string, unknown> = { ...(raw.params ?? {}) };
    let speech: string | null = silent ? null : (raw.speech ?? null);

    const currentCanonical = canonicalNodeId(context.location) ?? "roost";
    const currentSafe = this.safeActionFor(currentCanonical);
    const reachable = new Set(context.reachable_nodes ?? []);
    const resolveNode = (id: string | null): string | null => {
      if (!id) return null;
      if (reachable.has(id)) return id;
      return legacyNodeId(id) ?? id;
    };
    const resolveRoom = (id: string | null): string | null => {
      if (!id) return null;
      const exact = (context.interiors ?? []).find((room) => room.building_id === id || room.location_id === id);
      if (exact) return exact.building_id;
      const wanted = canonicalNodeId(id);
      const alias = (context.interiors ?? []).find(
        (room) => canonicalNodeId(room.building_id) === wanted || canonicalNodeId(room.location_id) === wanted,
      );
      return alias?.building_id ?? id;
    };

    if (action === "submit_maker_request") {
      const channel = typeof params.channel === "string" ? params.channel : "bounty_board";
      if (channel === "phone_booth") {
        action = "use_payphone";
        target = "payphone";
      } else if (channel === "offering_altar") {
        action = "inspect_shrine";
        target = "shrine";
      } else {
        action = "post_bounty";
        target = "bounty_board";
        params.channel = "bounty_board";
        if (params.request === undefined) params.request = { ...params };
      }
      speech = null;
    } else if (action === "walk_to_room" || action === "walk_to" || action === "roam") {
      const room = typeof params.room_id === "string" && params.room_id.trim() ? params.room_id : null;
      const wanted = target ?? room;
      const hasPoint = typeof params.x === "number" && typeof params.z === "number";
      action = "walk_to";
      target = wanted ? resolveNode(wanted) : hasPoint ? null : resolveNode("roost");
    } else if (action === "interact_prop" || action === "interact_with_prop") {
      const wanted =
        target ?? (typeof params.prop_id === "string" && params.prop_id.trim() ? params.prop_id : null);
      if (!wanted) return null;
      action = "interact_with_prop";
      target = wanted;
      const matched = (context.interiors ?? [])
        .flatMap((room) => room.props.map((prop) => ({ room, prop })))
        .find(({ prop }) => prop.id === wanted);
      if (matched) params.building_id = matched.room.building_id;
    } else if (action === "enter_building" || action === "exit_building") {
      const wanted = target ?? (typeof params.building_id === "string" ? params.building_id : null);
      target = resolveRoom(wanted);
      if (!target) return null;
    } else if (action === "walk_to_prop") {
      if (!target) return null;
    } else {
      const fixed: Record<string, { action: string; target: string }> = {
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
        interact_tik: { action: "help_tik", target: context.companion.location },
        reply_spark: { action: "check_signal", target: "terminal" },
        visit_wish_npc: { action: "stare_at_pond", target: "pond" },
        ride_lift: { action: "descend_slowly", target: "watchtower" },
        explore_edge: { action: "observe_edge", target: "lookout" },
        sleep_roost: { action: "rest_at_roost", target: "roost" },
      };
      if (fixed[action]) {
        const mapped = fixed[action]!;
        action = mapped.action;
        target = mapped.target;
        if (raw.action === "reply_offering" && params.offering_id === undefined && params.offer_id !== undefined) {
          params.offering_id = params.offer_id;
        }
        if (raw.action === "sleep_roost") speech = null;
      } else if (ENGINE_INVENTORY_ACTIONS.has(action)) {
        if (target) target = resolveNode(target);
      } else if (this.allowedEngineActions.has(action)) {
        // Real town action chosen from map/available_actions: keep it; the engine walks there.
        const location = locationOfAction(this.config.town, action);
        if (location) target = location;
        else if (!ENGINE_INTERIOR_ACTIONS.has(action)) target = null;
      } else {
        // Unknown action for the current engine: stay safe at the current location.
        action = currentSafe.action;
        target = currentSafe.target;
      }
    }

    if (!this.allowedEngineActions.has(action)) {
      action = currentSafe.action;
      target = currentSafe.target;
    }
    if (!target) target = null;
    if (silent) speech = null;
    return {
      action,
      target,
      params,
      why: raw.why.trim() || "Alder follows a quiet impulse.",
      speech,
    };
  }

  private toEngineDecision(decision: DecisionV21, context: DecisionContext): Decision {
    const rhythm = this.config.character.rhythm;
    const sleepSoon =
      isPreSleepMinute(context.world_minute, rhythm, 20) ||
      minutesUntilSleep(context.world_minute, rhythm) <= 20 ||
      decision.moves.some((move) => move.action === "sleep_roost");
    const moves: DecisionMove[] = [];
    const boardDraft =
      decision.maker_request && typeof decision.maker_request === "object"
        ? (decision.maker_request as Record<string, unknown>)
        : null;
    const boardChannel =
      boardDraft && typeof boardDraft.channel === "string" ? boardDraft.channel : "bounty_board";
    const hasBoardMove = decision.moves.some(
      (move) =>
        move.action === "post_bounty" ||
        (move.action === "submit_maker_request" &&
          (typeof move.params?.channel !== "string" || move.params.channel === "bounty_board")),
    );
    if (boardDraft && boardChannel === "bounty_board" && !hasBoardMove) {
      moves.push({
        action: "post_bounty",
        target: "bounty_board",
        params: { request: boardDraft, channel: "bounty_board" },
        why: decision.thought?.trim() || "I have a wish for the Maker.",
        speech: null,
      });
    }
    for (const raw of decision.moves) {
      if ((raw.action as string) === "speak_aloud" && sleepSoon) continue;
      const mapped = this.mapMove(raw, context, sleepSoon);
      if (mapped) moves.push(mapped);
    }
    if (moves.length === 0) {
      const fallback = sleepSoon
        ? { action: "rest_at_roost", target: "roost" }
        : this.safeActionFor(canonicalNodeId(context.location));
      moves.push({
        action: fallback.action,
        target: fallback.target,
        params: {},
        why: sleepSoon ? "Dawn is here; I go to the Roost without a word." : "I stay with what the night offers.",
        speech: null,
      });
    }
    return {
      feeling_words: decision.feeling_words,
      thought: decision.thought,
      moves: moves.slice(0, 3),
      ...(decision.lookup ? { lookup: decision.lookup } : {}),
    };
  }

  /** Ask the small model for validated drawing ops when Alder plans to draw. */
  private async prepareDrawingMoves(decision: DecisionV21, nowIso: string, context: DecisionContext): Promise<void> {
    const move = decision.moves.find((m) => DRAWING_ACTIONS.has(m.action as string));
    if (!move) return;
    const params = { ...(move.params ?? {}) } as Record<string, unknown>;
    if (params.drawing_plan && typeof params.drawing_plan === "object") return;
    const recentDrawings = this.store.listArtifacts({ kind: "drawing", limit: 12 });
    const recent = recentDrawings.map((artifact) => {
      try {
        const parsed = JSON.parse(artifact.content) as { motif?: unknown; style?: unknown; planner?: unknown };
        return {
          motif: typeof parsed.motif === "string" && parsed.motif.trim() ? parsed.motif.trim() : artifact.title.replace(/^Schets:\s*/i, ""),
          style: typeof parsed.style === "string" ? parsed.style : undefined,
          planner: typeof parsed.planner === "string" ? parsed.planner : undefined,
        };
      } catch {
        return { motif: artifact.title.replace(/^Schets:\s*/i, ""), style: undefined, planner: undefined };
      }
    });
    const recentMotifs = recent.map((r) => r.motif).filter((m) => m.length > 0);
    const recentStyles = recent.map((r) => r.style).filter((s): s is string => Boolean(s)).slice(0, 3);
    const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
    const avoid = recentMotifs.map(normalize);
    const isAvoided = (value: string) => {
      const key = normalize(value);
      return avoid.some((other) => other === key || other.includes(key) || key.includes(other));
    };
    const explicit = typeof params.motif === "string" ? params.motif.trim() : "";
    const seed = (Math.floor(this.nowMs() / 1000) ^ context.world_day ^ (recentDrawings.length * 2654435761)) >>> 0;
    let interest: string | null = null;
    try {
      const interests = this.store.getInterests() as Array<{ topic: string; stage: string }>;
      const active = interests.find(
        (entry) => entry.stage !== "faded" && /(draw|sketch|teken|rune|door|deur|lantern|lantaarn)/i.test(entry.topic),
      );
      if (active) interest = active.topic;
    } catch {
      interest = null;
    }
    let motif = explicit && !isAvoided(explicit) ? explicit : "";
    if (!motif) {
      const thought = `${typeof move.why === "string" ? move.why : ""} ${decision.thought ?? ""}`;
      motif = pickMotif(seed, {
        seed,
        palette: this.config.town.palette,
        params: {},
        thought,
        speech: null,
        avoidMotifs: recentMotifs,
      });
    }
    if (!motif) motif = MOTIF_POOL[seed % MOTIF_POOL.length] ?? "a hinged rune that opens like a door";
    params.motif = motif;
    if (this.drawingPlanner) {
      try {
        const result = await this.drawingPlanner.plan({
          motif,
          seed,
          recentMotifs,
          recentStyles,
          interest,
          palette: this.config.town.palette,
        });
        if (result.attempted) {
          this.store.insertLlmCall({
            world_day: context.world_day,
            tier: "small",
            model_name: result.model_name,
            prompt_tokens: result.prompt_tokens,
            completion_tokens: result.completion_tokens,
            latency_ms: result.latency_ms,
            ok: result.plan !== null,
            outcome: result.outcome,
            created_at: nowIso,
          });
        }
        if (result.plan) params.drawing_plan = result.plan;
      } catch {
        // Fallback: no drawing_plan, the generator uses its motif-aware procedural template.
      }
    }
    move.params = params;
  }

  /** Apply a validated decision, log the LLM attempt, and fall back if nothing usable remains. */
  private async applyStructuredDecision(
    structured: { value: DecisionV21; attempts: LlmAttempt[] },
    context: DecisionContext,
    trigger: TriggerReason,
    nowIso: string,
    logNow: boolean,
    forcedOutcome?: string,
  ): Promise<void> {
    const decision = structured.value;
    const last = structured.attempts[structured.attempts.length - 1]!;

    // Re-read the live state after the await: sleep may have begun while the model was thinking.
    let fresh: DecisionContext | null = null;
    try {
      fresh = this.engine.getDecisionContext(trigger);
    } catch {
      fresh = null;
    }
    if (fresh?.sleeping) {
      if (logNow) {
        this.logAttempts(context.world_day, structured.attempts, nowIso, { ok: true, outcome: "dropped_sleep" });
      }
      return;
    }
    const effectiveContext: DecisionContext = fresh
      ? {
          ...context,
          world_day: fresh.world_day,
          world_minute: fresh.world_minute,
          clock: fresh.clock,
          location: fresh.location,
          nearby: fresh.nearby,
          companion: fresh.companion,
          interior: fresh.interior,
        }
      : context;

    this.submitMakerRequest(decision, effectiveContext);
    await this.prepareDrawingMoves(decision, nowIso, effectiveContext);
    const engineDecision = this.toEngineDecision(decision, effectiveContext);
    const meta: DecisionMeta = {
      // API contract unchanged: decisions count as small_model; model_name shows the real tier.
      source: "small_model",
      model_name: last.model_name,
      prompt_tokens: last.prompt_tokens,
      completion_tokens: last.completion_tokens,
      latency_ms: last.latency_ms,
      trigger,
    };

    let applied: ApplyDecisionResult;
    try {
      applied = this.engine.applyDecision(engineDecision, meta);
    } catch (error) {
      applied = {
        accepted: 0,
        rejected: [{ action: "*", reason: error instanceof Error ? error.message : "engine error" }],
      };
    }

    if (applied.accepted > 0 && !effectiveContext.sleeping) {
      this.recordCreativeCritique(engineDecision);
      this.recordInterestChoice(decision, effectiveContext, meta, nowIso);
    }

    if (logNow) {
      this.logAttempts(
        context.world_day,
        structured.attempts,
        nowIso,
        forcedOutcome
          ? { ok: true, outcome: forcedOutcome }
          : applied.accepted > 0
            ? { ok: true, outcome: "accepted" }
            : { ok: true, outcome: "no_valid_moves" },
      );
    }

    if (applied.accepted === 0) {
      try {
        this.engine.applyFallback(trigger, {
          source: "fallback",
          model_name: last.model_name,
          prompt_tokens: last.prompt_tokens,
          completion_tokens: last.completion_tokens,
          latency_ms: last.latency_ms,
          trigger,
          note: "no valid actions from model decision",
        });
      } catch {
        // do not leak engine errors
      }
    }
  }

  /** Record an accepted interest_choice in the interests table and one study_interest action log. */
  private recordInterestChoice(
    decision: DecisionV21,
    context: DecisionContext,
    meta: DecisionMeta,
    nowIso: string,
  ): void {
    const raw = typeof decision.interest_choice === "string" ? decision.interest_choice.trim() : "";
    if (!raw) return;
    try {
      const choice = this.interests.resolveChoice({ id: raw, topic: raw });
      if (!choice) return;
      const source = choice.source === "library" ? "library" : "custom";
      const record = this.interests.discover({ topic: choice.topic }, context.world_day, 0.6, source);
      if (!record) return;
      if (choice.entry) {
        try {
          this.store.noteInterestLibraryRead?.(choice.entry.id);
        } catch {
          // usage counting is best effort
        }
      }
      const reachable = new Set(context.reachable_nodes ?? []);
      const target =
        choice.entry?.locations.find((id) => reachable.size === 0 || reachable.has(id)) ??
        canonicalNodeId(context.location) ??
        "roost";
      this.store.insertActionLog({
        world_day: context.world_day,
        world_minute: context.world_minute,
        action_type: "study_interest",
        target_location: choice.entry?.locations[0] ?? target,
        payload_json: JSON.stringify({
          kind: "interest_choice",
          interest_id: choice.entry?.id ?? null,
          topic: choice.topic,
          source,
        }),
        reason_why: `I chose to look closer at ${choice.topic}.`,
        speech: null,
        decision_source: meta.source,
        model_name: meta.model_name ?? null,
        prompt_tokens: meta.prompt_tokens ?? null,
        completion_tokens: meta.completion_tokens ?? null,
        latency_ms: meta.latency_ms ?? null,
        created_at: nowIso,
      });
    } catch {
      // Interest recording is best effort and must never block a decision.
    }
  }

  /** Keep the hobby skill arc alive: each accepted creation records a short critique for next time. */
  private recordCreativeCritique(decision: Decision): void {
    try {
      const creative = decision.moves.find((move) => CREATIVE_ACTIONS.has(move.action));
      if (!creative) return;
      const topic = topicForAction(creative.action);
      const existing = this.hobby.get(topic);
      if (existing?.last_self_critique?.trim()) return;
      const sentence = `Next time I want ${creative.why.replace(/\.$/, "").toLowerCase()} to feel more deliberate.`.slice(0, 220);
      this.hobby.recordCreation(topic, sentence, 10);
    } catch {
      // hobby tracking is best effort and must never block decisions
    }
  }

  private async runDecision(trigger: TriggerReason): Promise<void> {
    let context = this.engine.getDecisionContext(trigger);
    if (context.sleeping) return;
    this.processMakerResponses();
    context = this.enrichContext(context);
    const nowIso = new Date(this.nowMs()).toISOString();
    const requestedTier = chooseDecisionTier(context);
    const fallbackTiers = requestedTier === "creative" ? llmFallbackTiers(this.config, "creative") : [];
    const callOnce = (ctx: DecisionContext, label: string) =>
      callStructured(this.llm, {
        tier: requestedTier,
        fallbackTiers,
        messages: this.promptBuilder.buildDecisionMessages(ctx),
        schema: EnglishDecisionV21Schema,
        maxTokens: disciplineMaxTokens(this.config.llm.maxTokens),
        temperature: this.config.llm.temperature,
        label,
      });

    try {
      let structured = await callOnce(context, "decision");
      const lookup = Array.isArray(structured.value.lookup) ? structured.value.lookup : [];
      if (lookup.length > 0) {
        let details: { ref: string; kind: string; detail: string }[] = [];
        try {
          details = this.retriever.expand(lookup).slice(0, 3);
        } catch {
          details = [];
        }
        if (details.length > 0) {
          for (const item of details) {
            if (item.kind !== "interest") continue;
            try {
              this.interests.discover({ id: item.ref.replace(/^i:/, "") }, context.world_day, 0.4, "library");
            } catch {
              // lookup momentum is best effort
            }
          }
          // Log round one (summaries + lookup request) separately, then run one extra round with details.
          this.logAttempts(context.world_day, structured.attempts, nowIso, { ok: true, outcome: "lookup_requested" });
          try {
            structured = await callOnce({ ...context, looked_up_details: details }, "decision_lookup");
          } catch (lookupError) {
            // Second round failed: the first decision was already valid; apply it anyway.
            if (lookupError instanceof StructuredCallError) {
              this.logAttempts(context.world_day, lookupError.attempts, nowIso);
            }
            await this.applyStructuredDecision(structured, context, trigger, nowIso, false);
            return;
          }
          await this.applyStructuredDecision(structured, context, trigger, nowIso, true);
          return;
        }
      }
      await this.applyStructuredDecision(structured, context, trigger, nowIso, true);
    } catch (error) {
      if (error instanceof StructuredCallError) {
        this.logAttempts(context.world_day, error.attempts, nowIso);
        // If sleep began during the failed call, do not fall back into speech either.
        let sleeping = false;
        try {
          sleeping = this.engine.getDecisionContext(trigger).sleeping;
        } catch {
          sleeping = false;
        }
        if (sleeping) return;
        const last = error.attempts[error.attempts.length - 1];
        try {
          this.engine.applyFallback(trigger, {
            source: "fallback",
            model_name: last?.model_name ?? null,
            prompt_tokens: last?.prompt_tokens ?? null,
            completion_tokens: last?.completion_tokens ?? null,
            latency_ms: last?.latency_ms ?? null,
            trigger,
            note: `${error.outcome}: ${error.message}`.slice(0, 240),
          });
        } catch {
          // do not leak engine errors
        }
        return;
      }
      const note = error instanceof Error ? error.message.slice(0, 200) : "unknown error";
      try {
        this.engine.applyFallback(trigger, { source: "fallback", trigger, note });
      } catch {
        // do not leak engine errors
      }
    }
  }
}
