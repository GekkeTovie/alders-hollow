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

/** Haal het eerste JSON-object uit LLM-tekst, ook als er markdown-hekjes omheen staan. */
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
      // probeer de volgende vorm
    }
  }
  throw new Error("geen geldig JSON-object gevonden");
}

export interface StructuredRequest<S extends ZodTypeAny> {
  tier: LlmTier;
  /** Optionele fallback-tiers bij transportfouten (niet bij time-out/abort/disabled). */
  fallbackTiers?: LlmTier[];
  messages: ChatMessage[];
  schema: S;
  maxTokens: number;
  temperature: number;
  /** Korte aanduiding voor foutopsporing, bijvoorbeeld "decision" of "sleep". */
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
 * Vraagt gestructureerde JSON aan de LLM, valideert met Zod en doet bij ongeldige output
 * maximaal een repair-retry. Transportfouten/time-outs krijgen geen repair.
 */
export async function callStructured<S extends ZodTypeAny>(
  llm: LlmClientPort,
  request: StructuredRequest<S>,
): Promise<StructuredResult<z.infer<S>>> {
  const attempts: LlmAttempt[] = [];
  const status = llm.getStatus();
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
        maxTokens: request.maxTokens,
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
      // Bij time-out/abort/disabled niet nog een trage of zinloze tweede call doen: de beslissing valt dan direct terug.
      if (error instanceof LlmError && (error.kind === "disabled" || error.kind === "aborted" || error.kind === "timeout")) break;
    }
  }

  if (!response) {
    throw new StructuredCallError(
      lastError instanceof Error ? lastError.message : "LLM-aanroep mislukt",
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
    firstError = error instanceof Error ? error.message : "ongeldige JSON";
  }

  const repairMessages: ChatMessage[] = [
    ...request.messages,
    { role: "assistant", content: response.content.slice(0, 2500) },
    {
      role: "user",
      content: `Je vorige antwoord was ongeldig: ${firstError.slice(0, 500)}. Antwoord opnieuw met UITSLUITEND geldig JSON volgens het schema. Geen uitleg, geen markdown.`,
    },
  ];

  let repairResponse: ChatResult;
  try {
    repairResponse = await llm.chat({
      tier,
      messages: repairMessages,
      maxTokens: request.maxTokens,
      temperature: Math.min(request.temperature, 0.4),
    });
  } catch (error) {
    const attempted = !(error instanceof LlmError && (error.kind === "disabled" || error.kind === "circuit_open"));
    const attempt = failureAttempt(tier, baseModel, error, attempted);
    attempts.push(attempt);
    throw new StructuredCallError(
      `Repair-retry mislukt (${attempt.outcome}): ${error instanceof Error ? error.message : "onbekende fout"}`,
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
      `Ongeldig antwoord na repair-retry: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ").slice(0, 500)}`,
      "repair_failed",
      attempts,
      "validation",
    );
  } catch (error) {
    if (error instanceof StructuredCallError) throw error;
    secondAttempt.outcome = "repair_failed";
    throw new StructuredCallError(
      `Geen geldig JSON na repair-retry: ${error instanceof Error ? error.message : "onbekende fout"}`,
      "repair_failed",
      attempts,
      "validation",
    );
  }
}

export function attemptsSummary(attempts: LlmAttempt[]): string {
  return attempts.map((a) => `${a.tier}:${a.outcome}`).join(" → ");
}
