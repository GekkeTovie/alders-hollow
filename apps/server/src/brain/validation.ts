import { DaytimeSleepConsolidationSchema, DecisionV21Schema, V21_LLM_DISCIPLINE } from "@alders-hollow/shared";
import { z, type ZodTypeAny } from "zod";
import type { ChatMessage, ChatResult, LlmClientPort, LlmRuntimeStatus, LlmTier } from "../contracts";
import { LlmError } from "./LlmClient";

export interface LlmAttempt {
  tier: LlmTier;
  model_name: string;
  prompt_tokens: number;
  completion_tokens: number;
  latency_ms: number;
  ok: boolean;
  outcome: string;
  /** false bij disabled/circuit_open: er is echt geen netwerkcall gedaan. */
  attempted: boolean;
}

export class StructuredCallError extends Error {
  readonly outcome: string;
  readonly attempts: LlmAttempt[];
  readonly causeKind?: string;

  constructor(message: string, outcome: string, attempts: LlmAttempt[], causeKind?: string) {
    super(message);
    this.name = "StructuredCallError";
    this.outcome = outcome;
    this.attempts = attempts;
    this.causeKind = causeKind;
  }
}

/** Clamp every structured call to the v2.1 local-LLM completion budget (200-350 tokens). */
export function disciplineMaxTokens(requested: number | undefined): number {
  if (requested === undefined || !Number.isFinite(requested)) {
    return V21_LLM_DISCIPLINE.max_completion_tokens;
  }
  return Math.min(
    V21_LLM_DISCIPLINE.max_completion_tokens,
    Math.max(V21_LLM_DISCIPLINE.min_completion_tokens, Math.floor(requested)),
  );
}

/** Extract the first JSON object from LLM text, even when wrapped in markdown fences. */
export function extractJsonObject(content: string): unknown {
  const trimmed = content.trim();
  const candidates: string[] = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // try next shape
    }
  }
  throw new Error("no valid JSON object found");
}

const DUTCH_WORDS = /\b(ik|het|een|niet|van|voor|maar|zijn|wordt|naar|ook|nog|wel|geen|mijn|jouw|denkt|voelt|zou|wil|kan|ben|bent|waren|heeft|hebben|dit|deze|die|wat|wie|hoe|waar|waarom|wanneer|weer|mij|hem|haar|ons|onze|jullie|hun|door|over|tot|kon|moet|mag|aan|uit|dank|graag|brood|langzaam|eet|soep)\b|[à-ÿ]/i;

/** True when text contains obvious Dutch words or diacritics; used to keep Alder English-only. */
export function containsDutch(text: string | null | undefined): boolean {
  return DUTCH_WORDS.test(String(text ?? ""));
}

/** Reject obvious Dutch text in English-only LLM fields; triggers the normal repair retry. */
function englishText(ctx: z.RefinementCtx, value: unknown, path: (string | number)[], label: string): void {
  if (typeof value !== "string") return;
  if (DUTCH_WORDS.test(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: `${label} must be written in English, not Dutch` });
  }
}

const EnglishDecisionV21Schema = DecisionV21Schema.superRefine((decision, ctx) => {
  englishText(ctx, decision.feeling_words, ["feeling_words"], "feeling_words");
  englishText(ctx, decision.thought, ["thought"], "thought");
  if (decision.interest_choice) englishText(ctx, decision.interest_choice, ["interest_choice"], "interest_choice");
  decision.moves.forEach((move, index) => {
    englishText(ctx, move.why, ["moves", index, "why"], "why");
    englishText(ctx, move.speech, ["moves", index, "speech"], "speech");
    for (const [key, value] of Object.entries(move.params ?? {})) {
      if (typeof value === "string") englishText(ctx, value, ["moves", index, "params", key], `params.${key}`);
    }
  });
  if (decision.maker_request) {
    for (const key of ["title", "reason_boredom", "first_experiment", "world_fit"] as const) {
      englishText(ctx, decision.maker_request[key], ["maker_request", key], `maker_request.${key}`);
    }
  }
});

const EnglishSleepConsolidationSchema = DaytimeSleepConsolidationSchema.superRefine((sleep, ctx) => {
  englishText(ctx, sleep.diary_entry, ["diary_entry"], "diary_entry");
  sleep.new_memories.forEach((memory, index) => englishText(ctx, memory.text, ["new_memories", index, "text"], "memory text"));
  sleep.belief_updates.forEach((belief, index) => englishText(ctx, belief.text, ["belief_updates", index, "text"], "belief text"));
  englishText(ctx, sleep.compass_update, ["compass_update"], "compass_update");
});

export { EnglishDecisionV21Schema, EnglishSleepConsolidationSchema };

export interface StructuredRequest<S extends ZodTypeAny> {
  tier: LlmTier;
  /** Optional fallback tiers on transport errors (not on timeout/abort/disabled). */
  fallbackTiers?: LlmTier[];
  messages: ChatMessage[];
  schema: S;
  maxTokens: number;
  temperature: number;
  /** Short label for diagnostics, e.g. "decision" or "sleep". */
  label?: string;
}

export interface StructuredResult<T> {
  value: T;
  attempts: LlmAttempt[];
  repairUsed: boolean;
  result: ChatResult;
}

function outcomeForLlmError(error: LlmError): string {
  switch (error.kind) {
    case "timeout":
      return "timeout";
    case "http":
      return "http_error";
    case "network":
      return "network_error";
    case "disabled":
      return "disabled";
    case "circuit_open":
      return "circuit_open";
    case "aborted":
      return "aborted";
    default:
      return "llm_error";
  }
}

function modelForTier(status: LlmRuntimeStatus, tier: LlmTier): string {
  if (tier === "creative") return status.creative_model ?? status.big_model;
  return tier === "big" ? status.big_model : status.small_model;
}

function failureAttempt(tier: LlmTier, model: string, error: unknown, attempted: boolean): LlmAttempt {
  const latency = error instanceof LlmError ? Math.round(error.latencyMs) : 0;
  const outcome = error instanceof LlmError ? outcomeForLlmError(error) : "llm_error";
  return {
    tier,
    model_name: model,
    prompt_tokens: 0,
    completion_tokens: 0,
    latency_ms: latency,
    ok: false,
    outcome,
    attempted,
  };
}

/**
 * Requests structured JSON from the LLM, validates with Zod and performs at most
 * one repair retry on invalid output. Transport errors/timeouts get no repair.
 */
export async function callStructured<S extends ZodTypeAny>(
  llm: LlmClientPort,
  request: StructuredRequest<S>,
): Promise<StructuredResult<z.infer<S>>> {
  const attempts: LlmAttempt[] = [];
  const status = llm.getStatus();
  const maxTokens = disciplineMaxTokens(request.maxTokens);
  const tierPlan: LlmTier[] = [request.tier];
  for (const fallback of request.fallbackTiers ?? []) {
    if (!tierPlan.includes(fallback)) tierPlan.push(fallback);
  }
  let response: ChatResult | null = null;
  let tier: LlmTier = request.tier;
  let lastError: unknown = null;
  let lastOutcome = "llm_error";
  let lastKind = "unknown";

  for (const candidate of tierPlan) {
    const candidateModel = modelForTier(status, candidate);
    try {
      response = await llm.chat({
        tier: candidate,
        messages: request.messages,
        maxTokens,
        temperature: request.temperature,
      });
      tier = candidate;
      lastError = null;
      break;
    } catch (error) {
      const attempted = !(error instanceof LlmError && (error.kind === "disabled" || error.kind === "circuit_open"));
      const attempt = failureAttempt(candidate, candidateModel, error, attempted);
      attempts.push(attempt);
      lastError = error;
      lastOutcome = attempt.outcome;
      lastKind = error instanceof LlmError ? error.kind : "unknown";
      if (error instanceof LlmError && (error.kind === "disabled" || error.kind === "aborted" || error.kind === "timeout")) break;
    }
  }

  if (!response) {
    throw new StructuredCallError(
      lastError instanceof Error ? lastError.message : "LLM call failed",
      lastOutcome,
      attempts,
      lastKind,
    );
  }

  const baseModel = modelForTier(status, tier);
  const firstAttempt: LlmAttempt = {
    tier,
    model_name: response.model || baseModel,
    prompt_tokens: response.promptTokens,
    completion_tokens: response.completionTokens,
    latency_ms: response.latencyMs,
    ok: false,
    outcome: "invalid_output",
    attempted: true,
  };
  attempts.push(firstAttempt);

  let firstError = "";
  try {
    const raw = extractJsonObject(response.content);
    const parsed = request.schema.safeParse(raw);
    if (parsed.success) {
      firstAttempt.ok = true;
      firstAttempt.outcome = "valid";
      return { value: parsed.data, attempts, repairUsed: false, result: response };
    }
    firstError = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
  } catch (error) {
    firstError = error instanceof Error ? error.message : "invalid JSON";
  }

  const repairMessages: ChatMessage[] = [
    ...request.messages,
    { role: "assistant", content: response.content.slice(0, 2500) },
    {
      role: "user",
      content: `Your previous answer was invalid: ${firstError.slice(0, 500)}. Reply again with valid JSON only, matching the schema. No explanation, no markdown. Answer in English.`,
    },
  ];

  let repairResponse: ChatResult;
  try {
    repairResponse = await llm.chat({
      tier,
      messages: repairMessages,
      maxTokens,
      temperature: Math.min(request.temperature, 0.4),
    });
  } catch (error) {
    const attempted = !(error instanceof LlmError && (error.kind === "disabled" || error.kind === "circuit_open"));
    const attempt = failureAttempt(tier, baseModel, error, attempted);
    attempts.push(attempt);
    throw new StructuredCallError(
      `Repair retry failed (${attempt.outcome}): ${error instanceof Error ? error.message : "unknown error"}`,
      attempt.outcome,
      attempts,
      error instanceof LlmError ? error.kind : "unknown",
    );
  }

  const secondAttempt: LlmAttempt = {
    tier,
    model_name: repairResponse.model || baseModel,
    prompt_tokens: repairResponse.promptTokens,
    completion_tokens: repairResponse.completionTokens,
    latency_ms: repairResponse.latencyMs,
    ok: false,
    outcome: "repair_failed",
    attempted: true,
  };
  attempts.push(secondAttempt);

  try {
    const raw = extractJsonObject(repairResponse.content);
    const parsed = request.schema.safeParse(raw);
    if (parsed.success) {
      secondAttempt.ok = true;
      secondAttempt.outcome = "valid_after_repair";
      return { value: parsed.data, attempts, repairUsed: true, result: repairResponse };
    }
    secondAttempt.outcome = "repair_failed";
    throw new StructuredCallError(
      `Invalid answer after repair retry: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ").slice(0, 500)}`,
      "repair_failed",
      attempts,
      "validation",
    );
  } catch (error) {
    if (error instanceof StructuredCallError) throw error;
    secondAttempt.outcome = "repair_failed";
    throw new StructuredCallError(
      `No valid JSON after repair retry: ${error instanceof Error ? error.message : "unknown error"}`,
      "repair_failed",
      attempts,
      "validation",
    );
  }
}

export function attemptsSummary(attempts: LlmAttempt[]): string {
  return attempts.map((a) => `${a.tier}:${a.outcome}`).join(" -> ");
}
