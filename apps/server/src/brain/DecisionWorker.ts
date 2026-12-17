import {
  DecisionSchema,
  type CharacterCoreWithExtensions,
  type Decision,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { llmFallbackTiers, type AppConfig } from "../config";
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
  TriggerReason,
  WorldStore,
} from "../contracts";
import { CharacterSheetManager } from "./CharacterSheetManager";
import { ContextRetriever } from "./ContextRetriever";
import { InterestManager } from "./InterestManager";
import { LlmClient } from "./LlmClient";
import { MemoryManager } from "./MemoryManager";
import { PromptBuilder } from "./PromptBuilder";
import { SleepConsolidator } from "./SleepConsolidator";
import { callStructured, StructuredCallError, type LlmAttempt } from "./validation";
import { MakerRequestStore } from "../maker/MakerRequestStore";
import { makerReactionText } from "../maker/reactions";

export interface DecisionWorkerOptions {
  config: AppConfig;
  store: WorldStore;
  engine: EnginePort;
  llmClient?: LlmClientPort;
  onEvent?: (event: RealtimeEvent) => void;
  nowMs?: () => number;
  /** Alleen voor tests: vervanger voor de slaapconsolidator. */
  sleepConsolidator?: { consolidate(day: number): Promise<unknown> };
  /** Optionele eigen maker-requests-opslag (standaard apps/server/config/maker-requests.json). */
  makerRequests?: MakerRequestStore;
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

const CREATIVE_ACTIONS = new Set(["draw_in_atelier", "write_mini_code", "patch_synth"]);
const CREATIVE_REQUEST = /(teken|schets|schilder|draw|illustr|muziek|klank|synth|melodie|lied|toon|compon|code|program|brouwsel|script|html|gedicht|verhaal|foto)/i;

/** Kiest de creative tier voor maakbeslissingen en anders de gewone small tier. */
export function chooseDecisionTier(context: DecisionContext): LlmTier {
  const creativeAvailable = context.available_actions.some((a) => CREATIVE_ACTIONS.has(a.action));
  if (!creativeAvailable) return "small";
  if (context.trigger === "offering" && context.active_requests.some((r) => CREATIVE_REQUEST.test(r.message))) return "creative";
  // Behoeften betekenen vervulling (0 = tekort, 1 = vol): een laag expressieniveau is een tekort.
  const expressionDeficit = 1 - context.needs.expression;
  if (expressionDeficit >= 0.6) return "creative";
  const maxDeficit = Math.max(...Object.values(context.needs).map((value) => 1 - value));
  if (expressionDeficit >= 0.45 && expressionDeficit >= maxDeficit) return "creative";
  return "small";
}

function cleanReactionText(raw: string, maxLength = 160): string {
  const firstLine = raw.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
  const unquoted = firstLine.replace(/^["'`\u201c\u2018]+|["'`\u201d\u2019]+$/g, "");
  const clean = unquoted.replace(/\s+/g, " ").trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 1).trimEnd()}…` : clean;
}

/**
 * Enige eigenaar van LLM-aanroepen tijdens de wake-toestand.
 * - non-blocking: request*() keert direct terug
 * - single-concurrency: er loopt nooit meer dan 1 LLM-call tegelijk (beslissing of consolidatie)
 * - prioriteit: offering > companion_flipped > startup > action_complete > idle
 * - routine-throttle via MIN_DECISION_INTERVAL_MS; hoge prioriteit wacht nooit
 * - timeout/Zod-fout/circuit-open => deterministische engine-fallback
 */
export class DecisionWorker implements DecisionWorkerPort {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly engine: EnginePort;
  private readonly llm: LlmClientPort;
  private readonly nowMs: () => number;
  private readonly promptBuilder: PromptBuilder;
  private readonly retriever: ContextRetriever;
  private readonly makerRequests: MakerRequestStore;
  private readonly consolidator: { consolidate(day: number): Promise<unknown> };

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
    const extendedCharacter = this.config.character as CharacterCoreWithExtensions;
    this.makerRequests =
      options.makerRequests ??
      new MakerRequestStore({
        filePath: this.config.makerRequestsPath,
        limits: {
          cooldownCycles: extendedCharacter.maker_protocol?.cooldown_cycles ?? 5,
          maxOpenRequests: extendedCharacter.maker_protocol?.max_open_requests ?? 2,
        },
        nowMs: this.nowMs,
      });
    this.promptBuilder = new PromptBuilder(this.config, this.store, { makerRequests: this.makerRequests });
    this.retriever = new ContextRetriever(this.config, this.store);
    const memoryManager = new MemoryManager(this.store, this.config.character.evolution_rules.max_long_term_memories, {
      nowMs: this.nowMs,
    });
    if (options.sleepConsolidator) {
      this.consolidator = options.sleepConsolidator;
    } else {
      const sheetManager = new CharacterSheetManager(this.store, this.config.character.evolution_rules, {
        nowMs: this.nowMs,
      });
      const interestManager = new InterestManager(this.store);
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
    this.pump();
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

  /** Non-blocking, event-driven: formuleer later één korte reactiezin op een afgeronde hulpactie. */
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
      // Hoge prioriteit verdringt een wachtende routine; andersom nooit.
      this.pendingDecision = job;
    }
    this.pump();
  }

  requestConsolidation(worldDay: number): void {
    if (!Number.isFinite(worldDay) || worldDay < 1) return;
    if (this.consolidatedDays.has(worldDay) || this.consolidationQueue.includes(worldDay)) return;
    const existingDiary = this.store
      .listArtifacts({ kind: "diary", limit: 50 })
      .some((artifact) => artifact.world_day === worldDay);
    if (existingDiary) {
      this.consolidatedDays.add(worldDay);
      return;
    }
    this.consolidationQueue.push(worldDay);
    this.pump();
  }

  private pump(): void {
    if (!this.running || this.processing) return;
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
          // Terwijl een routine-decision wacht op de throttle, mag een slaapconsolidatie voorgaan.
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
        // Een mislukte reactieformulering mag de worker niet vastzetten; de engine toont de terugvaltekst.
      })
      .finally(() => {
        this.processing = false;
        this.pump();
      });
  }

  private async runHelpReaction(input: HelpReactionRequest): Promise<void> {
    const started = this.nowMs();
    const worldDay = (this.engine as unknown as { getWorldDay?: () => number }).getWorldDay?.() ?? 1;
    const messages = [
      {
        role: "system" as const,
        content: [
          `Je bent ${this.config.character.name}, een ${this.config.character.species.toLowerCase()} in ${this.config.town.town_name}.`,
          "Je praat kort, droog en bedachtzaam, in het Nederlands.",
          "Formuleer precies één zin (max 16 woorden) als reactie op wat de bezoeker net voor je deed.",
          "Antwoord met alleen de zin: geen JSON, geen aanhalingstekens, geen uitleg.",
        ].join(" "),
      },
      {
        role: "user" as const,
        content: JSON.stringify({
          bezoeker: input.actor,
          hulp: input.kind,
          effect: input.effect_summary,
          nota: input.note ? input.note.slice(0, 200) : null,
          standaard: input.fallback_text,
        }),
      },
    ];
    try {
      const result = await this.llm.chat({ tier: "small", messages, maxTokens: 80, temperature: 0.7 });
      const text = cleanReactionText(result.content);
      this.store.insertLlmCall({
        world_day: worldDay,
        tier: "small",
        model_name: result.model,
        prompt_tokens: result.promptTokens,
        completion_tokens: result.completionTokens,
        latency_ms: result.latencyMs,
        ok: text.length > 0,
        outcome: text.length > 0 ? "help_reaction" : "help_reaction_empty",
        created_at: new Date(this.nowMs()).toISOString(),
      });
      if (text.length > 0) {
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
        // logfout negeren; de terugvaltekst staat al
      }
    }
  }

  private startDecision(trigger: TriggerReason): void {
    this.processing = true;
    void this.runDecision(trigger)
      .catch(() => {
        // runDecision vangt eigen fouten al af; dit is een laatste vangnet.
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
        // Een mislukte consolidatie mag de worker niet vastzetten.
      })
      .finally(() => {
        this.processing = false;
        this.pump();
      });
  }

  /** Verwerkt aan het begin van een besliscyclus ongelezen Maker-antwoorden (granted/declined). */
  private processMakerResponses(): void {
    try {
      const pending = this.makerRequests.unacknowledgedResponses();
      if (pending.length === 0) return;
      const addressAs = (this.config.character as CharacterCoreWithExtensions).maker_protocol?.address_as ?? "de Maker";
      for (const request of pending) {
        if (request.status !== "granted" && request.status !== "declined") continue;
        const text = makerReactionText(request, addressAs);
        try {
          this.engine.applyMakerResponse?.(request.id, request.status, text);
        } catch {
          // engine-fout mag het acknowledge niet blokkeren
        }
        this.makerRequests.acknowledgeRequest(request.id);
      }
    } catch {
      // maker-requests.json mag de beslissingsloop nooit breken
    }
  }

  /** Schrijft een door het model gevraagd Maker-verzoek weg met cooldown- en maximumcontrole. */
  private submitMakerRequest(decision: Decision, context: DecisionContext): void {
    const draft = (decision as { maker_request?: unknown }).maker_request;
    if (!draft) return;
    try {
      this.makerRequests.submitRequest(draft, context.world_day);
    } catch {
      // validatie- of opslagfout mag de beslissing niet breken
    }
  }

  /** Verrijkt de context met korte, relevante samenvattingen uit de FTS5-zoeklaag (detail pas op verzoek). */
  private enrichContext(context: DecisionContext): DecisionContext {
    try {
      const retrieved = this.retriever.retrieve(context, { memoryLimit: 4, factLimit: 5 });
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

  private logAttempts(worldDay: number, attempts: LlmAttempt[], nowIso: string, overrideLast?: { ok: boolean; outcome: string }): void {
    attempts.forEach((attempt, index) => {
      if (!attempt.attempted) return;
      const last = index === attempts.length - 1;
      this.store.insertLlmCall({
        world_day: worldDay,
        // llm_calls houdt het bestaande small/big-contract; creative-calls tellen als big met hun eigen modelnaam.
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

  /** Past een gevalideerde beslissing toe, logt de LLM-poging en valt terug als er niets bruikbaars overblijft. */
  private applyStructuredDecision(
    structured: { value: unknown; attempts: LlmAttempt[] },
    context: DecisionContext,
    trigger: TriggerReason,
    nowIso: string,
    logNow: boolean,
    forcedOutcome?: string,
  ): void {
    const decision = structured.value as Decision;
    this.submitMakerRequest(decision, context);
    const last = structured.attempts[structured.attempts.length - 1]!;
    const meta: DecisionMeta = {
      // API-contract blijft ongewijzigd: beslissingen tellen als small_model; model_name toont de echte tier.
      source: "small_model",
      model_name: last.model_name,
      prompt_tokens: last.prompt_tokens,
      completion_tokens: last.completion_tokens,
      latency_ms: last.latency_ms,
      trigger,
    };

    let applied: ApplyDecisionResult;
    try {
      applied = this.engine.applyDecision(decision, meta);
    } catch (error) {
      applied = {
        accepted: 0,
        rejected: [{ action: "*", reason: error instanceof Error ? error.message : "engine-fout" }],
      };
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
          note: "geen geldige acties uit modelbeslissing",
        });
      } catch {
        // engine-fout niet laten ontsnappen
      }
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
        schema: DecisionSchema,
        maxTokens: this.config.llm.maxTokens,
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
          // Eerste ronde (samenvattingen + lookup-verzoek) apart loggen; daarna één extra ronde met de details.
          this.logAttempts(context.world_day, structured.attempts, nowIso, { ok: true, outcome: "lookup_requested" });
          try {
            structured = await callOnce({ ...context, looked_up_details: details }, "decision_lookup");
          } catch (lookupError) {
            // Tweede ronde mislukt: de eerste beslissing was al geldig; pas die alsnog toe.
            if (lookupError instanceof StructuredCallError) {
              this.logAttempts(context.world_day, lookupError.attempts, nowIso);
            }
            this.applyStructuredDecision(structured, context, trigger, nowIso, false);
            return;
          }
          this.applyStructuredDecision(structured, context, trigger, nowIso, true);
          return;
        }
      }
      this.applyStructuredDecision(structured, context, trigger, nowIso, true);
    } catch (error) {
      if (error instanceof StructuredCallError) {
        this.logAttempts(context.world_day, error.attempts, nowIso);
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
          // engine-fout niet laten ontsnappen
        }
        return;
      }
      const note = error instanceof Error ? error.message.slice(0, 200) : "onbekende fout";
      try {
        this.engine.applyFallback(trigger, { source: "fallback", trigger, note });
      } catch {
        // engine-fout niet laten ontsnappen
      }
    }
  }
}
