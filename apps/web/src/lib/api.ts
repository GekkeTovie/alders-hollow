import type {
  AdminWantUpdateInput,
  ApiEnvelope,
  ArtifactRecord,
  ArtifactsResponse,
  BountiesResponse,
  BountyBoardResponse,
  BountySubmissionInput,
  BrainMriResponse,
  CraftingResponse,
  CreateBountySubmissionResponse,
  CreateHelpActionResponse,
  CreateOfferingResponse,
  EconomyResponse,
  FactsResponse,
  FeedResponse,
  HelpActionStatusResponse,
  HelpActionsResponse,
  HandName,
  HandsActionResponse,
  HandsResponse,
  HelpKind,
  InventoryResponse,
  LetterBoardPostResponse,
  LetterBoardResponse,
  MakerRequestsResponse,
  MemoriesResponse,
  MindResponse,
  NowResponse,
  OfferingsResponse,
  OfferingInput,
  ResidentWantsResponse,
  VendingGiftInput,
  VendingGiftResponse,
  WantRecord,
  WantsResponse,
  WhoResponse,
  WorldSpaceResponse,
  WorkbenchCombineResponse,
  WorkbenchPartId,
  WorkbenchResponse,
  NestGiftActionResponse,
  NestGiftId,
  NestPotActionResponse,
  NestPotId,
  NestResponse,
  YardPotBreakResponse,
  YardPotId,
  YardPotsResponse,
  NotebookObserveResponse,
  NotebookResponse,
  CareActionResponse,
  CareResponse,
  CareWaterSource,
} from "@alders-hollow/shared";
import type { ClaimShopResponse, PurseResponse, ShopResponse } from "./winkel";

/**
 * Empty = same origin. Locally Next.js proxies /api/v1/* to port 8787.
 * In production Caddy routes /api and /ws to the server.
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

/** Absolute API URL for downloads and links (empty base = same origin). */
export function apiUrl(path: string): string {
  return buildUrl(path);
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
      throw new ApiError("The Hollow did not answer in time.", { status: 0, code: "TIMEOUT" });
    }
    throw new ApiError("The Hollow is unreachable right now.", { status: 0, code: "NETWORK" });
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
        ? "Alder's brain is starting up or resting. Try again in a moment."
        : response.status === 429
          ? "Too many notes in a short time. Wait a moment before leaving another."
          : `The Hollow returned status ${response.status}.`);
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

export async function postOfferingLike(id: number): Promise<ApiEnvelope & { offering_id: number; like_count: number }> {
  return request<ApiEnvelope & { offering_id: number; like_count: number }>(
    `/api/v1/shrine/offerings/${encodeURIComponent(String(id))}/like`,
    { method: "POST" },
    10000,
  );
}

export async function fetchMakerRequests(): Promise<MakerRequestsResponse> {
  return request<MakerRequestsResponse>("/api/v1/maker/requests");
}

export async function fetchHelpActions(): Promise<HelpActionsResponse> {
  return request<HelpActionsResponse>("/api/v1/help/actions");
}

export interface VisitorPointInput {
  x: number;
  z: number;
  visitor_id?: string;
}

export interface VisitorPointResponse {
  point: { x: number; z: number };
  text: string;
  place: string | null;
  cooldown_ms: number;
}

export async function postVisitorPoint(input: VisitorPointInput): Promise<VisitorPointResponse> {
  return request<VisitorPointResponse>("/api/v1/interact/point", { method: "POST", body: JSON.stringify(input) }, 10000);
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

/* ------------------------------ v2.1 endpoints ------------------------------ */

export async function fetchBrainMri(): Promise<BrainMriResponse> {
  return request<BrainMriResponse>("/api/v1/brain/mri");
}

export async function fetchInventory(): Promise<InventoryResponse> {
  return request<InventoryResponse>("/api/v1/inventory");
}

export async function fetchCrafting(): Promise<CraftingResponse> {
  return request<CraftingResponse>("/api/v1/crafting");
}

export async function fetchEconomy(): Promise<EconomyResponse> {
  return request<EconomyResponse>("/api/v1/economy");
}

export async function fetchWants(): Promise<WantsResponse> {
  return request<WantsResponse>("/api/v1/wants");
}

export async function fetchBountyBoard(): Promise<BountyBoardResponse> {
  return request<BountyBoardResponse>("/api/v1/bounty-board");
}

export async function fetchResidentWants(): Promise<ResidentWantsResponse> {
  return request<ResidentWantsResponse>("/api/v1/wants/residents");
}

export async function fetchWorldSpace(): Promise<WorldSpaceResponse> {
  return request<WorldSpaceResponse>("/api/v1/world/space");
}

export async function updateWant(id: number, input: AdminWantUpdateInput): Promise<ApiEnvelope & { request: WantRecord }> {
  return request<ApiEnvelope & { request: WantRecord }>(
    `/api/v1/admin/wants/${encodeURIComponent(String(id))}`,
    { method: "POST", body: JSON.stringify(input) },
    12000,
  );
}

export async function fetchBounties(): Promise<BountiesResponse> {
  return request<BountiesResponse>("/api/v1/bounties");
}

export async function submitBounty(id: number, input: BountySubmissionInput): Promise<CreateBountySubmissionResponse> {
  return request<CreateBountySubmissionResponse>(
    `/api/v1/bounties/${encodeURIComponent(String(id))}/submit`,
    { method: "POST", body: JSON.stringify(input) },
    15000,
  );
}

export async function postVendingGift(input: VendingGiftInput): Promise<VendingGiftResponse> {
  return request<VendingGiftResponse>(
    "/api/v1/vending/gift",
    { method: "POST", body: JSON.stringify(input) },
    15000,
  );
}

export async function fetchShop(): Promise<ShopResponse> {
  return request<ShopResponse>("/api/v1/shop", {}, 12000);
}

export async function fetchPurse(): Promise<PurseResponse> {
  return request<PurseResponse>("/api/v1/purse", {}, 12000);
}

export async function claimShopItem(artifactId: number, visitorName: string): Promise<ClaimShopResponse> {
  return request<ClaimShopResponse>(
    "/api/v1/shop/claim",
    { method: "POST", body: JSON.stringify({ artifact_id: artifactId, visitor_name: visitorName }) },
    15000,
  );
}

const VISITOR_ID_RE = /^[\p{L}\p{N} ._'’-]{1,40}$/u;
let cachedVisitorId: string | null = null;

/** Stable per-tab visitor id for the two-hand API and the hand-drop WebSocket. */
export function getVisitorId(): string {
  if (cachedVisitorId) return cachedVisitorId;
  if (typeof window === "undefined") return "visitor";
  try {
    const stored = window.sessionStorage.getItem("alder.visitor_id");
    if (stored && VISITOR_ID_RE.test(stored)) {
      cachedVisitorId = stored;
      return stored;
    }
  } catch {
    // sessionStorage may be blocked; fall back to an in-memory id.
  }
  const bytes = new Uint8Array(4);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 255);
  }
  const suffix = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  cachedVisitorId = `Visitor-${suffix}`;
  try {
    window.sessionStorage.setItem("alder.visitor_id", cachedVisitorId);
  } catch {
    // ignore storage failure
  }
  return cachedVisitorId;
}

export async function fetchHands(visitorId: string): Promise<HandsResponse> {
  return request<HandsResponse>(`/api/v1/hands/${encodeURIComponent(visitorId)}`, {}, 10000);
}

export async function pickupHandProp(
  visitorId: string,
  input: { prop_id: string; hand?: HandName },
): Promise<HandsActionResponse> {
  return request<HandsActionResponse>(
    `/api/v1/hands/${encodeURIComponent(visitorId)}/pickup`,
    { method: "POST", body: JSON.stringify(input) },
    10000,
  );
}

export async function placeHandProp(
  visitorId: string,
  input: { hand: HandName; x: number; z: number },
): Promise<HandsActionResponse> {
  return request<HandsActionResponse>(
    `/api/v1/hands/${encodeURIComponent(visitorId)}/place`,
    { method: "POST", body: JSON.stringify(input) },
    10000,
  );
}

export async function hatHandAction(
  visitorId: string,
  input: { action: "put_on" | "take_off"; hand?: HandName },
): Promise<HandsActionResponse> {
  return request<HandsActionResponse>(
    `/api/v1/hands/${encodeURIComponent(visitorId)}/hat`,
    { method: "POST", body: JSON.stringify(input) },
    10000,
  );
}

export async function fetchLetterBoard(visitorId?: string): Promise<LetterBoardResponse> {
  const query = visitorId ? `?visitor_id=${encodeURIComponent(visitorId)}` : "";
  return request<LetterBoardResponse>(`/api/v1/letter-board${query}`, {}, 10000);
}

export async function postLetterBoardLetter(visitorId: string, text: string): Promise<LetterBoardPostResponse> {
  return request<LetterBoardPostResponse>(
    "/api/v1/letter-board/letters",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId, text }) },
    10000,
  );
}

export async function fetchWorkbench(): Promise<WorkbenchResponse> {
  return request<WorkbenchResponse>("/api/v1/workbench", {}, 10000);
}

export async function combineWorkbench(visitorId: string, parts: WorkbenchPartId[]): Promise<WorkbenchCombineResponse> {
  return request<WorkbenchCombineResponse>(
    "/api/v1/workbench/combine",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId, parts }) },
    10000,
  );
}

export async function fetchNest(): Promise<NestResponse> {
  return request<NestResponse>("/api/v1/nest", {}, 10000);
}

async function postNestGiftAction(
  action: "inspect" | "approve" | "toss" | "pick",
  visitorId: string,
  giftId: NestGiftId,
): Promise<NestGiftActionResponse> {
  return request<NestGiftActionResponse>(
    `/api/v1/nest/gifts/${action}`,
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId, gift_id: giftId }) },
    10000,
  );
}

export async function inspectNestGift(visitorId: string, giftId: NestGiftId): Promise<NestGiftActionResponse> {
  return postNestGiftAction("inspect", visitorId, giftId);
}

export async function approveNestGift(visitorId: string, giftId: NestGiftId): Promise<NestGiftActionResponse> {
  return postNestGiftAction("approve", visitorId, giftId);
}

export async function tossNestGift(visitorId: string, giftId: NestGiftId): Promise<NestGiftActionResponse> {
  return postNestGiftAction("toss", visitorId, giftId);
}

export async function pickNestGift(visitorId: string, giftId: NestGiftId): Promise<NestGiftActionResponse> {
  return postNestGiftAction("pick", visitorId, giftId);
}

export async function placeNestPot(
  visitorId: string,
  potId: NestPotId,
  x: number,
  z: number,
): Promise<NestPotActionResponse> {
  return request<NestPotActionResponse>(
    "/api/v1/nest/pots/place",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId, pot_id: potId, x, z }) },
    10000,
  );
}

export async function cleanNestPot(visitorId: string, potId: NestPotId): Promise<NestPotActionResponse> {
  return request<NestPotActionResponse>(
    "/api/v1/nest/pots/clean",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId, pot_id: potId }) },
    10000,
  );
}

export async function fetchYardPots(): Promise<YardPotsResponse> {
  return request<YardPotsResponse>("/api/v1/pots", {}, 10000);
}

export async function breakYardPot(
  visitorId: string,
  potId: YardPotId,
  action: "push" | "throw",
  target?: { x: number; z: number },
): Promise<YardPotBreakResponse> {
  return request<YardPotBreakResponse>(
    "/api/v1/pots/break",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId, pot_id: potId, action, ...(target ?? {}) }) },
    10000,
  );
}

export async function fetchNotebook(): Promise<NotebookResponse> {
  return request<NotebookResponse>("/api/v1/notebook", {}, 10000);
}

export async function observeNotebook(visitorId: string): Promise<NotebookObserveResponse> {
  return request<NotebookObserveResponse>(
    "/api/v1/notebook/observe",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId }) },
    10000,
  );
}

export async function fetchCare(): Promise<CareResponse> {
  return request<CareResponse>("/api/v1/care", {}, 10000);
}

export async function drinkCare(visitorId: string, source: CareWaterSource): Promise<CareActionResponse> {
  return request<CareActionResponse>(
    "/api/v1/care/drink",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId, source }) },
    10000,
  );
}

export async function eatCare(visitorId: string): Promise<CareActionResponse> {
  return request<CareActionResponse>(
    "/api/v1/care/eat",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId }) },
    10000,
  );
}

export async function emptyTroughCare(visitorId: string): Promise<CareActionResponse> {
  return request<CareActionResponse>(
    "/api/v1/care/trough/empty",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId }) },
    10000,
  );
}

export async function fillTroughCare(visitorId: string): Promise<CareActionResponse> {
  return request<CareActionResponse>(
    "/api/v1/care/trough/fill",
    { method: "POST", body: JSON.stringify({ visitor_id: visitorId }) },
    10000,
  );
}

/** WebSocket URL: locally on port 3000 directly to the server on 8787; otherwise same origin. */
export function getWsUrl(): string {
  const withVisitor = (base: string): string =>
    `${base}?visitor_id=${encodeURIComponent(getVisitorId())}`;
  const envBase = API_BASE;
  if (envBase) {
    return withVisitor(`${envBase.replace(/^http/i, "ws")}/ws/world`);
  }
  if (typeof window === "undefined") return "";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.hostname;
  const port = window.location.port;
  if ((host === "localhost" || host === "127.0.0.1") && port === "3000") {
    return withVisitor(`${protocol}//${host}:8787/ws/world`);
  }
  return withVisitor(`${protocol}//${window.location.host}/ws/world`);
}

export function getSseUrl(): string {
  return buildUrl("/api/v1/stream");
}

export function getPublicBaseLabel(): string {
  if (API_BASE) return API_BASE;
  if (typeof window !== "undefined") return window.location.origin;
  return "/api/v1 (same origin)";
}
