import type {
  ApiEnvelope,
  ArtifactRecord,
  ArtifactsResponse,
  CreateHelpActionResponse,
  CreateOfferingResponse,
  FactsResponse,
  FeedResponse,
  HelpActionStatusResponse,
  HelpActionsResponse,
  HelpKind,
  MakerRequestsResponse,
  MemoriesResponse,
  MindResponse,
  NowResponse,
  OfferingsResponse,
  OfferingInput,
  WhoResponse,
} from "@alders-hollow/shared";

/**
 * Leeg = zelfde origin. Lokaal proxyt Next.js /api/v1/* naar poort 8787.
 * In productie routeert Caddy /api en /ws naar de server.
 */
const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly issues?: unknown;
  readonly retryAfterSeconds?: number;

  constructor(message: string, options: { status?: number; code?: string; issues?: unknown; retryAfterSeconds?: number } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = options.status ?? 0;
    this.code = options.code;
    this.issues = options.issues;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; issues?: unknown; retry_after_seconds?: number };
  message?: string;
}

function buildUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 12000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(buildUrl(path), {
      ...init,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("De Hollow antwoordde niet op tijd.", { status: 0, code: "TIMEOUT" });
    }
    throw new ApiError("De Hollow is even niet bereikbaar.", { status: 0, code: "NETWORK" });
  }
  clearTimeout(timer);

  const raw = await response.text();
  let payload: unknown = null;
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope = (payload ?? {}) as ErrorEnvelope;
    const message =
      envelope.error?.message ||
      envelope.message ||
      (response.status === 503
        ? "Het brein van Alder start op of slaapt even. Probeer het zo opnieuw."
        : response.status === 429
          ? "Te veel briefjes in korte tijd. Wacht even voor je er nog een achterlaat."
          : `De Hollow gaf status ${response.status}.`);
    const retryHeader = response.headers.get("retry-after");
    const retryBody = envelope.error?.retry_after_seconds;
    const retryAfterSeconds =
      retryHeader && Number.isFinite(Number(retryHeader))
        ? Number(retryHeader)
        : typeof retryBody === "number" && Number.isFinite(retryBody)
          ? retryBody
          : undefined;
    throw new ApiError(message, {
      status: response.status,
      code: envelope.error?.code,
      issues: envelope.error?.issues,
      retryAfterSeconds,
    });
  }

  return payload as T;
}

export async function fetchHealth(): Promise<ApiEnvelope & { ok: boolean; ready?: boolean }> {
  return request<ApiEnvelope & { ok: boolean; ready?: boolean }>("/api/v1/health", {}, 6000);
}

export async function fetchNow(): Promise<NowResponse> {
  return request<NowResponse>("/api/v1/now");
}

export async function fetchFeed(limit = 20): Promise<FeedResponse> {
  const safe = Math.max(1, Math.min(100, Math.floor(limit)));
  return request<FeedResponse>(`/api/v1/feed?limit=${safe}`);
}

export async function fetchMind(): Promise<MindResponse> {
  return request<MindResponse>("/api/v1/mind");
}

export async function fetchMemories(): Promise<MemoriesResponse> {
  return request<MemoriesResponse>("/api/v1/memories");
}

export async function fetchWho(): Promise<WhoResponse> {
  return request<WhoResponse>("/api/v1/who");
}

export async function fetchFacts(): Promise<FactsResponse> {
  return request<FactsResponse>("/api/v1/facts");
}

export async function fetchArtifacts(options: { kind?: ArtifactRecord["kind"]; limit?: number } = {}): Promise<ArtifactsResponse> {
  const params = new URLSearchParams();
  if (options.kind) params.set("kind", options.kind);
  params.set("limit", String(Math.max(1, Math.min(100, options.limit ?? 20))));
  return request<ArtifactsResponse>(`/api/v1/artifacts?${params.toString()}`);
}

export async function fetchArtifact(id: number): Promise<ArtifactRecord> {
  return request<ArtifactRecord>(`/api/v1/artifacts/${id}`);
}

export async function fetchOfferings(limit = 20): Promise<OfferingsResponse> {
  const safe = Math.max(1, Math.min(100, Math.floor(limit)));
  return request<OfferingsResponse>(`/api/v1/shrine/offerings?limit=${safe}`);
}

export async function postOffering(input: OfferingInput): Promise<CreateOfferingResponse> {
  const body: Record<string, unknown> = {
    visitor_name: input.visitor_name,
    message: input.message,
  };
  if (input.attachment_url) body.attachment_url = input.attachment_url;
  return request<CreateOfferingResponse>(
    "/api/v1/shrine/offerings",
    { method: "POST", body: JSON.stringify(body) },
    15000,
  );
}

export async function fetchMakerRequests(): Promise<MakerRequestsResponse> {
  return request<MakerRequestsResponse>("/api/v1/maker/requests");
}

export async function fetchHelpActions(): Promise<HelpActionsResponse> {
  return request<HelpActionsResponse>("/api/v1/help/actions");
}

export interface CreateHelpActionInput {
  kind: HelpKind;
  payload: Record<string, unknown>;
  idempotency_key: string;
  visitor_id?: string;
}

export async function createHelpAction(input: CreateHelpActionInput): Promise<CreateHelpActionResponse> {
  return request<CreateHelpActionResponse>(
    "/api/v1/help/actions",
    { method: "POST", body: JSON.stringify(input) },
    15000,
  );
}

export async function fetchHelpAction(id: string): Promise<HelpActionStatusResponse> {
  return request<HelpActionStatusResponse>(`/api/v1/help/actions/${encodeURIComponent(id)}`);
}

/** WebSocket-URL: lokaal op poort 3000 direct naar de server op 8787; anderszelfde origin. */
export function getWsUrl(): string {
  const envBase = API_BASE;
  if (envBase) {
    return `${envBase.replace(/^http/i, "ws")}/ws/world`;
  }
  if (typeof window === "undefined") return "";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.hostname;
  const port = window.location.port;
  if ((host === "localhost" || host === "127.0.0.1") && port === "3000") {
    return `${protocol}//${host}:8787/ws/world`;
  }
  return `${protocol}//${window.location.host}/ws/world`;
}

export function getSseUrl(): string {
  return buildUrl("/api/v1/stream");
}

export function getPublicBaseLabel(): string {
  if (API_BASE) return API_BASE;
  if (typeof window !== "undefined") return window.location.origin;
  return "/api/v1 (zelfde origin)";
}
