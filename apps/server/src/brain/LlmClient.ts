import { endpointHost, type AppConfig, type LlmEndpointConfig } from "../config";
import type { ChatRequest, ChatResult, LlmClientPort, LlmRuntimeStatus, LlmTier } from "../contracts";

export type LlmErrorKind =
  | "disabled"
  | "timeout"
  | "http"
  | "network"
  | "circuit_open"
  | "bad_response"
  | "aborted";

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly status?: number;
  readonly latencyMs: number;
  readonly retryAfterMs?: number;

  constructor(message: string, kind: LlmErrorKind, options: { status?: number; latencyMs?: number; retryAfterMs?: number } = {}) {
    super(message);
    this.name = "LlmError";
    this.kind = kind;
    this.status = options.status;
    this.latencyMs = options.latencyMs ?? 0;
    this.retryAfterMs = options.retryAfterMs;
  }
}

interface ChatCompletionResponse {
  model?: string;
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export interface LlmClientOptions {
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

interface TierState {
  consecutiveFailures: number;
  circuitOpenUntil: number;
  lastLatencyMs: number | null;
  lastSuccessAt: string | null;
}

/**
 * Kleine OpenAI-compatibele client voor de Pi (Ollama/llama.cpp) of een ander LAN/cloud-endpoint.
 * - non-blocking fetch met AbortController-timeout
 * - aparte small/big endpoints
 * - begrensde circuit breaker zodat een offline Pi de simulatie niet vertraagt
 * - nooit API-sleutels in fouten of status
 */
export class LlmClient implements LlmClientPort {
  private readonly config: AppConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly nowMs: () => number;
  private readonly tierStates: Record<LlmTier, TierState> = {
    small: { consecutiveFailures: 0, circuitOpenUntil: 0, lastLatencyMs: null, lastSuccessAt: null },
    big: { consecutiveFailures: 0, circuitOpenUntil: 0, lastLatencyMs: null, lastSuccessAt: null },
    creative: { consecutiveFailures: 0, circuitOpenUntil: 0, lastLatencyMs: null, lastSuccessAt: null },
  };

  constructor(config: AppConfig, options: LlmClientOptions = {}) {
    this.config = config;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private endpointFor(tier: LlmTier): LlmEndpointConfig {
    if (tier === "creative") return this.config.llm.creative;
    return tier === "big" ? this.config.llm.big : this.config.llm.small;
  }

  /** Creative zonder eigen env deelt de big-endpoint/circuit; een expliciete creative tier is geïsoleerd. */
  private stateFor(tier: LlmTier): TierState {
    const key: LlmTier = tier === "creative" && !this.config.llm.creative.configured ? "big" : tier;
    return this.tierStates[key];
  }

  private isCircuitOpen(tier: LlmTier): boolean {
    return this.stateFor(tier).circuitOpenUntil > this.nowMs();
  }

  private recordFailure(tier: LlmTier): void {
    const state = this.stateFor(tier);
    state.consecutiveFailures += 1;
    if (state.consecutiveFailures >= this.config.llm.failureThreshold) {
      state.circuitOpenUntil = this.nowMs() + this.config.llm.circuitCooldownMs;
    }
  }

  private recordSuccess(tier: LlmTier, latencyMs: number): void {
    const state = this.stateFor(tier);
    state.consecutiveFailures = 0;
    state.circuitOpenUntil = 0;
    state.lastLatencyMs = Math.round(latencyMs);
    state.lastSuccessAt = new Date(this.nowMs()).toISOString();
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    if (!this.config.llm.enabled) {
      throw new LlmError("LLM staat uit (LLM_ENABLED=false)", "disabled");
    }
    if (this.isCircuitOpen(request.tier)) {
      const retryAfterMs = Math.max(0, this.stateFor(request.tier).circuitOpenUntil - this.nowMs());
      throw new LlmError("LLM-circuit is tijdelijk open na herhaalde fouten", "circuit_open", { retryAfterMs });
    }

    const endpoint = this.endpointFor(request.tier);
    const url = `${endpoint.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const controller = new AbortController();
    let timedOut = false;
    let externallyAborted = false;
    const onExternalAbort = () => {
      externallyAborted = true;
      controller.abort();
    };
    if (request.signal) {
      if (request.signal.aborted) onExternalAbort();
      else request.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, endpoint.timeoutMs);

    const started = this.nowMs();
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (endpoint.apiKey.trim()) headers.authorization = `Bearer ${endpoint.apiKey.trim()}`;

    const body: Record<string, unknown> = {
      model: endpoint.model,
      messages: request.messages,
      max_tokens: request.maxTokens ?? this.config.llm.maxTokens,
      temperature: request.temperature ?? this.config.llm.temperature,
      stream: false,
    };
    if (this.config.llm.jsonMode) body.response_format = { type: "json_object" };
    if (this.config.llm.reasoningEffort) body.reasoning_effort = this.config.llm.reasoningEffort;

    try {
      if (controller.signal.aborted) {
        throw new LlmError("LLM-aanroep afgebroken", externallyAborted ? "aborted" : "timeout", {
          latencyMs: this.nowMs() - started,
        });
      }
      const response = await this.fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const latencyMs = this.nowMs() - started;
      const text = await response.text();
      if (!response.ok) {
        const safeSnippet = text.replace(/\s+/g, " ").slice(0, 240);
        this.stateFor(request.tier).lastLatencyMs = Math.round(latencyMs);
        this.recordFailure(request.tier);
        throw new LlmError(`LLM gaf HTTP ${response.status}${safeSnippet ? `: ${safeSnippet}` : ""}`, "http", {
          status: response.status,
          latencyMs,
        });
      }
      let parsed: ChatCompletionResponse;
      try {
        parsed = JSON.parse(text) as ChatCompletionResponse;
      } catch {
        this.recordFailure(request.tier);
        throw new LlmError("LLM-antwoord is geen geldige JSON-envelope", "bad_response", { latencyMs });
      }
      const content = parsed.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        this.recordFailure(request.tier);
        throw new LlmError("LLM-antwoord bevat geen tekstinhoud", "bad_response", { latencyMs });
      }
      const result: ChatResult = {
        content,
        model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model : endpoint.model,
        promptTokens: Number.isFinite(parsed.usage?.prompt_tokens) ? Number(parsed.usage?.prompt_tokens) : 0,
        completionTokens: Number.isFinite(parsed.usage?.completion_tokens) ? Number(parsed.usage?.completion_tokens) : 0,
        latencyMs: Math.round(latencyMs),
      };
      this.recordSuccess(request.tier, latencyMs);
      return result;
    } catch (error) {
      if (error instanceof LlmError) throw error;
      const latencyMs = this.nowMs() - started;
      this.stateFor(request.tier).lastLatencyMs = Math.round(latencyMs);
      if (timedOut) {
        this.recordFailure(request.tier);
        throw new LlmError(`LLM time-out na ${endpoint.timeoutMs} ms`, "timeout", { latencyMs });
      }
      if (externallyAborted) {
        throw new LlmError("LLM-aanroep afgebroken", "aborted", { latencyMs });
      }
      this.recordFailure(request.tier);
      const cause = error instanceof Error ? error.message : "onbekende fout";
      throw new LlmError(`LLM niet bereikbaar: ${cause.slice(0, 180)}`, "network", { latencyMs });
    } finally {
      clearTimeout(timer);
      if (request.signal) request.signal.removeEventListener("abort", onExternalAbort);
    }
  }

  getStatus(): LlmRuntimeStatus {
    const small = this.tierStates.small;
    const tierStatus = (tier: LlmTier) => {
      const state = this.stateFor(tier);
      return {
        circuit_open: this.isCircuitOpen(tier),
        last_latency_ms: state.lastLatencyMs,
        last_success_at: state.lastSuccessAt,
      };
    };
    return {
      enabled: this.config.llm.enabled,
      endpoint_host: endpointHost(this.config.llm.small.baseUrl),
      small_model: this.config.llm.small.model,
      big_model: this.config.llm.big.model,
      timeout_ms: this.config.llm.small.timeoutMs,
      circuit_open: this.isCircuitOpen("small"),
      last_latency_ms: small.lastLatencyMs,
      last_success_at: small.lastSuccessAt,
      creative_model: this.config.llm.creative.model,
      creative_endpoint_host: endpointHost(this.config.llm.creative.baseUrl),
      creative_configured: Boolean(this.config.llm.creative.configured),
      creative_timeout_ms: this.config.llm.creative.timeoutMs,
      creative_circuit_open: this.isCircuitOpen("creative"),
      tiers: {
        small: tierStatus("small"),
        big: tierStatus("big"),
        creative: tierStatus("creative"),
      },
    };
  }

  /** Echte health-check: een korte chat-completion via het small-endpoint. */
  async healthCheck(timeoutMs?: number): Promise<{ ok: boolean; latencyMs: number | null; model: string; error?: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? this.config.llm.small.timeoutMs);
    const started = this.nowMs();
    try {
      const result = await this.chat({
        tier: "small",
        messages: [
          { role: "system", content: "Antwoord uitsluitend met het woord OK." },
          { role: "user", content: "Health check." },
        ],
        maxTokens: 8,
        temperature: 0,
        signal: controller.signal,
      });
      return { ok: true, latencyMs: result.latencyMs, model: result.model };
    } catch (error) {
      return {
        ok: false,
        latencyMs: error instanceof LlmError && error.latencyMs > 0 ? Math.round(error.latencyMs) : Math.round(this.nowMs() - started),
        model: this.config.llm.small.model,
        error: error instanceof Error ? error.message : "onbekende fout",
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
