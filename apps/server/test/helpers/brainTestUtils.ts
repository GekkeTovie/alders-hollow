import { loadConfig, type AppConfig } from "../../src/config";
import type {
  ApplyDecisionResult,
  ChatRequest,
  ChatResult,
  DecisionContext,
  DecisionMeta,
  EnginePort,
  LlmClientPort,
  LlmRuntimeStatus,
  TriggerReason,
} from "../../src/contracts";
import { isNodeOpen, type Decision } from "@alders-hollow/shared";
import { FakeBrainStore } from "./brainFakeStore";

export const ROOT_DIR = "C:/Users/TovieIT/Projects/alders-hollow";

export function makeConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    rootDir: ROOT_DIR,
    doNotLoadEnvFile: true,
    env: {
      LLM_ENABLED: "false",
      LLM_SMALL_BASE_URL: "http://127.0.0.1:11434/v1",
      LLM_SMALL_MODEL: "test-small",
      LLM_SMALL_TIMEOUT_MS: "500",
      LLM_BIG_MODEL: "test-big",
      LLM_BIG_TIMEOUT_MS: "500",
      MIN_DECISION_INTERVAL_MS: "0",
      LLM_FAILURE_THRESHOLD: "2",
      LLM_CIRCUIT_COOLDOWN_MS: "1000",
      ...overrides,
    },
  });
}

export function makeStore(config: AppConfig): FakeBrainStore {
  const store = new FakeBrainStore();
  store.initLockedSheet(config.character.character_sheet_locked);
  return store;
}

export function makeContext(config: AppConfig, overrides: Partial<DecisionContext> = {}): DecisionContext {
  const actions: DecisionContext["available_actions"] = config.town.locations.flatMap((loc) =>
    loc.actions.map((a) => ({
      action: a.id,
      label: a.label,
      target: loc.id,
      duration_sec: a.duration_sec,
      kind: "location" as const,
      requires: a.requires_pending_offering ? "pending_offering" : a.requires_companion_flipped ? "companion_flipped" : undefined,
    })),
  );
  for (const global of config.town.global_actions) {
    actions.push({
      action: global.id,
      label: global.label,
      target: null,
      duration_sec: global.duration_sec,
      kind: "global" as const,
      requires: global.requires_pending_offering ? "pending_offering" : global.requires_companion_flipped ? "companion_flipped" : undefined,
    });
  }
  const openNodes = [
    ...config.town.locations.map((loc) => ({ id: loc.id, name: loc.name_nl })),
    ...config.town.waypoints.map((wp) => ({ id: wp.id, name: wp.name_nl })),
  ].filter((node) => isNodeOpen(config.town, node.id));
  for (const node of openNodes) {
    if (node.id !== "roost") actions.push({ action: "walk_to", label: `Reis naar ${node.name}`, target: node.id, kind: "walk" });
  }
  return {
    position: { x: 0, z: -12 },
    reachable_nodes: openNodes.map((node) => node.id).sort(),
    trigger: "startup",
    world_day: 3,
    world_minute: 21 * 60 + 14,
    clock: "21:14",
    sleeping: false,
    weather: "mist",
    location: "roost",
    nearby: ["atelier", "terminal", "shrine"],
    needs: {
      rest: 0.7,
      curiosity: 0.5,
      social: 0.4,
      expression: 0.7,
      quiet: 0.2,
      food: 0.5,
      stimulation: 0.45,
    },
    mood: 0.21,
    energy: 0.4,
    feeling_words: "rustig en oplettend",
    companion: {
      id: "tik",
      name: "Tik",
      color: config.character.companion_npc.color,
      mode: "roaming",
      location: "shrine",
      position: { ...config.town.locations.find((l) => l.id === "shrine")!.position },
      target_location: null,
      flipped_since_minute: null,
    },
    recent_moves: [
      { action_type: "rest_at_roost", target_location: "roost", why: "Mijn veren voelden zwaar.", world_day: 3, world_minute: 20 * 60 + 50 },
      { action_type: "read_compass", target_location: "roost", why: "Ik wilde mijn vragen teruglezen.", world_day: 3, world_minute: 20 * 60 + 30 },
    ],
    top_memories: [
      { text: "Het water bij de vijver bracht rust.", kind: "discovery", strength: 0.8 },
      { text: "Een bezoeker vroeg naar de maan.", kind: "social", strength: 0.6 },
    ],
    causal_hints: [
      {
        action_type: "stare_at_pond",
        location_id: "pond",
        effect_summary: "Staren bij de vijver: tilt mijn stemming omhoog.",
        avg_mood_delta: 0.12,
        avg_energy_delta: 0.02,
        borne_out_count: 3,
      },
    ],
    active_requests: [{ id: 7, visitor_name: "Noor", message: "Kun je een tekening van de maan maken?" }],
    available_actions: actions,
    current_compass: "Waarom keer ik terug naar het water?",
    current_beliefs: [{ text: "Stilte helpt me denken.", confidence: 0.6 }],
    ...overrides,
  };
}

export function makeDecision(overrides: Partial<Decision> = {}) {
  return {
    feeling_words: "rustig en nieuwsgierig",
    thought: "Ik wil kijken wat er bij de vijver ligt.",
    moves: [
      { action: "stare_at_pond", target: "pond", params: {}, why: "Het water trekt me.", speech: null },
      { action: "read_compass", target: "roost", params: {}, why: "Daarna lees ik mijn vragen.", speech: "Eerst even kijken." },
    ],
    ...overrides,
  };
}

export interface EngineRecord {
  trigger: TriggerReason;
  decision?: Decision;
  meta?: DecisionMeta;
}

export class FakeEngine implements EnginePort {
  contexts: DecisionContext[] = [];
  applyDecisionCalls: EngineRecord[] = [];
  applyFallbackCalls: { trigger: TriggerReason; meta?: Partial<DecisionMeta> & { error?: string } }[] = [];
  helpReactions: { helpActionId: string; text: string }[] = [];
  helpReactionResult = true;
  decisionResult: (decision: Decision) => ApplyDecisionResult = (decision) => ({ accepted: decision.moves.length, rejected: [] });
  contextOverrides: Partial<DecisionContext> = {};

  constructor(private readonly config: AppConfig) {}

  getDecisionContext(trigger: TriggerReason): DecisionContext {
    const context = makeContext(this.config, { ...this.contextOverrides, trigger });
    this.contexts.push(context);
    return context;
  }

  applyDecision(decision: Decision, meta: DecisionMeta): ApplyDecisionResult {
    this.applyDecisionCalls.push({ trigger: meta.trigger ?? "startup", decision, meta });
    return this.decisionResult(decision);
  }

  applyFallback(trigger: TriggerReason, meta?: Partial<DecisionMeta> & { error?: string }): ApplyDecisionResult {
    this.applyFallbackCalls.push({ trigger, meta });
    return { accepted: 2, rejected: [] };
  }

  applyHelpReaction(helpActionId: string, text: string): boolean {
    this.helpReactions.push({ helpActionId, text });
    return this.helpReactionResult;
  }
}

export function chatResult(content: string, overrides: Partial<ChatResult> = {}): ChatResult {
  return {
    content,
    model: overrides.model ?? "test-small",
    promptTokens: overrides.promptTokens ?? 321,
    completionTokens: overrides.completionTokens ?? 98,
    latencyMs: overrides.latencyMs ?? 42,
  };
}

export type FakeLlmHandler = (request: ChatRequest, index: number) => Promise<ChatResult> | ChatResult;

export class FakeLlm implements LlmClientPort {
  calls: ChatRequest[] = [];
  active = 0;
  maxActive = 0;
  status: LlmRuntimeStatus = {
    enabled: true,
    endpoint_host: "aipi:11434",
    small_model: "test-small",
    big_model: "test-big",
    timeout_ms: 500,
    circuit_open: false,
    last_latency_ms: null,
    last_success_at: null,
  };

  constructor(private readonly handler: FakeLlmHandler) {}

  async chat(request: ChatRequest): Promise<ChatResult> {
    const index = this.calls.length;
    this.calls.push(request);
    this.active += 1;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      const result = await this.handler(request, index);
      this.status.last_latency_ms = result.latencyMs;
      this.status.last_success_at = new Date().toISOString();
      return result;
    } finally {
      this.active -= 1;
    }
  }

  getStatus(): LlmRuntimeStatus {
    return { ...this.status };
  }
}

export class Deferred<T> {
  promise: Promise<T>;
  resolve!: (value: T) => void;
  reject!: (reason?: unknown) => void;

  constructor() {
    this.promise = new Promise<T>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
}

export async function waitFor(predicate: () => boolean, timeoutMs = 2000, label = "voorwaarde"): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Time-out bij wachten op ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
