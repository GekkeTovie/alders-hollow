import type { ServerResponse } from "node:http";
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import cors from "@fastify/cors";
import {
  HelpActionInputSchema,
  HELP_KINDS,
  OfferingInputSchema,
  type ActionLogRecord,
  type ArtifactKind,
  type ArtifactsResponse,
  type CharacterCoreWithExtensions,
  type CreateHelpActionResponse,
  type CreateOfferingResponse,
  type FactsResponse,
  type FeedItem,
  type FeedResponse,
  type HelpActionStatusResponse,
  type HelpActionsResponse,
  type MakerRequestsResponse,
  type MemoriesResponse,
  type MindResponse,
  type NowResponse,
  type OfferingsResponse,
  type RealtimeEvent,
  type WhoResponse,
} from "@alders-hollow/shared";
import { endpointHost, type AppConfig } from "../config";
import type { DecisionWorkerPort, LlmRuntimeStatus, WorldEnginePort, WorldStore } from "../contracts";
import { HelpService } from "../help/HelpService";
import { LearningPathManager, loadLearningPath } from "../brain/LearningPathManager";
import { MakerRequestStore } from "../maker/MakerRequestStore";
import { EconomyEngine } from "../sim/EconomyEngine";
import { ProfessionManager } from "../sim/ProfessionManager";
import { InventoryEngine } from "../sim/v21/InventoryEngine";
import { V21Repository } from "../sim/v21/V21Repository";
import { cooldownCyclesForRealTime } from "../sim/TimeSystem";
import { registerV21Routes } from "./v21Routes";
import { registerDrawingRoutes } from "./drawingRoutes";
import { registerBankRoutes } from "./bankRoutes";
import { registerLearningRoutes } from "./learningRoutes";
import type { RealtimeHub } from "./wsHub";

export interface WorkerWithStatus extends DecisionWorkerPort {
  getLlmStatus?(): LlmRuntimeStatus;
}

export interface RateLimitConfig {
  windowMs: number;
  maxPerWindow: number;
  dayMs: number;
  maxPerDay: number;
}

export interface BuildServerDeps {
  config: AppConfig;
  store: WorldStore;
  engine: WorldEnginePort;
  worker: WorkerWithStatus;
  hub: RealtimeHub;
  isReady?: () => boolean;
  rateLimit?: Partial<RateLimitConfig>;
  maxSseClients?: number;
  trustProxy?: boolean;
  logger?: FastifyServerOptions["logger"];
  now?: () => string;
  /** Optionele eigen maker-requests-opslag voor tests of een apart pad. */
  makerRequests?: MakerRequestStore;
}

const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60_000,
  maxPerWindow: 5,
  dayMs: 86_400_000,
  maxPerDay: 20,
};

const ARTIFACT_KINDS: ArtifactKind[] = ["drawing", "code", "diary", "music_patch", "compass"];
const OFFERING_STATUSES = ["pending", "kept", "rejected"] as const;
const DEFAULT_MAX_SSE_CLIENTS = 500;

class SlidingWindowLimiter {
  private readonly entries = new Map<string, { windowHits: number[]; dayKey: number; dayCount: number }>();

  constructor(private readonly cfg: RateLimitConfig) {}

  check(key: string, nowMs: number): { allowed: boolean; retryAfterSec: number } {
    if (this.entries.size > 5000) this.prune(nowMs);
    const dayKey = Math.floor(nowMs / this.cfg.dayMs);
    const current = this.entries.get(key) ?? { windowHits: [], dayKey, dayCount: 0 };
    if (current.dayKey !== dayKey) {
      current.dayKey = dayKey;
      current.dayCount = 0;
    }
    current.windowHits = current.windowHits.filter((t) => t > nowMs - this.cfg.windowMs);

    if (current.dayCount >= this.cfg.maxPerDay) {
      const nextDay = (dayKey + 1) * this.cfg.dayMs;
      const retryAfterSec = Math.max(1, Math.ceil((nextDay - nowMs) / 1000));
      this.entries.set(key, current);
      return { allowed: false, retryAfterSec };
    }
    if (current.windowHits.length >= this.cfg.maxPerWindow) {
      const oldest = current.windowHits[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.cfg.windowMs - nowMs) / 1000));
      this.entries.set(key, current);
      return { allowed: false, retryAfterSec };
    }

    current.windowHits.push(nowMs);
    current.dayCount += 1;
    this.entries.set(key, current);
    return { allowed: true, retryAfterSec: 0 };
  }

  private prune(nowMs: number): void {
    for (const [key, entry] of this.entries) {
      const staleWindow = entry.windowHits.every((t) => t <= nowMs - this.cfg.windowMs);
      const staleDay = entry.dayKey !== Math.floor(nowMs / this.cfg.dayMs);
      if (staleWindow && staleDay) this.entries.delete(key);
    }
  }
}

function normalizeAllowedOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return value.replace(/\/+$/, "");
  }
}

function allowedOrigins(config: AppConfig): string[] {
  const configured = config.webOrigin
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(normalizeAllowedOrigin);
  const defaults = ["http://localhost:3000", "http://127.0.0.1:3000"];
  return [...new Set([...configured, ...defaults])];
}

export function isOriginAllowed(origin: string, config: AppConfig): boolean {
  const allowed = allowedOrigins(config);
  return allowed.includes("*") || allowed.includes(normalizeAllowedOrigin(origin));
}

function sseCorsOrigin(request: FastifyRequest, config: AppConfig): string | null {
  const origin = request.headers.origin;
  if (!origin) return null;
  const allowed = allowedOrigins(config);
  if (allowed.includes("*")) return "*";
  return allowed.includes(normalizeAllowedOrigin(origin)) ? origin : null;
}

function parsePayload(json: string | null): Record<string, unknown> | null {
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

function parseLimit(value: unknown, fallback: number, max: number): number | null {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) return null;
  return n;
}

function writeSse(raw: ServerResponse, event: RealtimeEvent | { type: string; at: string; data: unknown }): void {
  if (raw.writableEnded) return;
  raw.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
}

/**
 * Bouw de Fastify-app met alle /api/v1-routes. Startup, WebSocket-upgrade en
 * engine/worker-lifecycle gebeuren in index.ts; tests kunnen de app direct injecteren.
 */
export async function buildServer(deps: BuildServerDeps): Promise<FastifyInstance> {
  const { config, store, engine, worker, hub } = deps;
  const isReady = deps.isReady ?? (() => true);
  const nowIso = deps.now ?? (() => new Date().toISOString());
  const rateCfg: RateLimitConfig = { ...DEFAULT_RATE_LIMIT, ...(deps.rateLimit ?? {}) };
  const limiter = new SlidingWindowLimiter(rateCfg);
  const helpLimiter = new SlidingWindowLimiter({
    windowMs: 60_000,
    maxPerWindow: 30,
    dayMs: 86_400_000,
    maxPerDay: 300,
  });
  const helpService = new HelpService(config, store, () => {
    const iso = nowIso();
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : Date.now();
  });
  const characterExt = config.character as CharacterCoreWithExtensions;
  const makerRequests =
    deps.makerRequests ??
    new MakerRequestStore({
      filePath: config.makerRequestsPath,
      limits: {
        cooldownCycles: Math.max(0, Math.floor(characterExt.maker_protocol?.cooldown_cycles ?? 5)),
        maxOpenRequests: characterExt.maker_protocol?.max_open_requests ?? 2,
      },
    });
  const maxSseClients = deps.maxSseClients ?? DEFAULT_MAX_SSE_CLIENTS;
  let sseClients = 0;

  const app = Fastify({
    logger: deps.logger ?? false,
    trustProxy: deps.trustProxy ?? true,
    bodyLimit: 32 * 1024,
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      cb(null, isOriginAllowed(origin, config));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Accept", "Last-Event-ID", "Authorization"],
    maxAge: 600,
  });

  const actionLabels = new Map<string, string>();
  const locationNames = new Map<string, string>();
  for (const loc of config.town.locations) {
    locationNames.set(loc.id, loc.name_nl);
    for (const action of loc.actions) actionLabels.set(action.id, action.label);
  }
  for (const action of config.town.global_actions) actionLabels.set(action.id, action.label);
  for (const waypoint of config.town.waypoints ?? []) {
    const record = waypoint as unknown as { name?: string; name_nl?: string };
    locationNames.set(waypoint.id, record.name ?? record.name_nl ?? waypoint.id);
  }
  for (const kind of HELP_KINDS) {
    const cfg = config.help.actions[kind];
    if (cfg) actionLabels.set(cfg.action_id, cfg.action_label_nl);
  }
  actionLabels.set("walk_to", "Travel");
  const systemActionLabels: Record<string, string> = {
    interact_with_prop: "Used a prop",
    enter_building: "Went inside",
    exit_building: "Went outside",
    walk_to_room: "Moved through the room",
    walk_to_prop: "Walked to the prop",
    roam: "Wandered",
    idle_micro: "Paused for a moment",
    inspect_inventory: "Checked the satchel",
    sell_item: "Sold an item",
    use_item: "Used an item",
    use_payphone: "Called from the payphone",
    run_floppy: "Ran a floppy disk",
    speak_aloud: "Spoke out loud",
  };
  for (const [id, label] of Object.entries(systemActionLabels)) {
    if (!actionLabels.has(id)) actionLabels.set(id, label);
  }
  const prettyActionId = (id: string): string =>
    id.replace(/[_-]+/g, " ").replace(/^\w/, (char) => char.toUpperCase());

  const envelope = <T extends Record<string, unknown>>(payload: T): { v: 1; at: string } & T => ({
    v: 1,
    at: nowIso(),
    ...payload,
  });

  const fail = (
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>,
  ): FastifyReply => {
    return reply.code(status).send({ v: 1, at: nowIso(), error: { code, message, ...(extra ?? {}) } });
  };

  const feedText = (record: ActionLogRecord): string => {
    if (record.action_type === "walk_to" && record.target_location) {
      return `Travel to ${locationNames.get(record.target_location) ?? record.target_location}`;
    }
    const payload = parsePayload(record.payload_json);
    if (
      (record.action_type === "visitor_prop_action" || record.action_type === "pot_cleaned") &&
      typeof payload?.text === "string" &&
      payload.text.trim()
    ) {
      return payload.text.trim();
    }
    if (record.action_type === "idle_micro" && typeof payload?.label === "string" && payload.label.trim()) {
      return payload.label.trim();
    }
    if (record.action_type === "interact_with_prop" && typeof payload?.interaction === "string" && payload.interaction.trim()) {
      const interaction = payload.interaction.trim();
      return actionLabels.get(interaction) ?? prettyActionId(interaction);
    }
    const label = actionLabels.get(record.action_type);
    if (label && !/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(label)) return label;
    return prettyActionId(record.action_type);
  };

  const helloEvent = (): RealtimeEvent => {
    const at = nowIso();
    let data: unknown = null;
    try {
      data = engine.getNow(at);
    } catch {
      data = null;
    }
    return { type: "hello", at, data };
  };

  const fallbackLlmStatus = (): LlmRuntimeStatus => ({
    enabled: config.llm.enabled,
    endpoint_host: endpointHost(config.llm.small.baseUrl),
    small_model: config.llm.small.model,
    big_model: config.llm.big.model,
    timeout_ms: config.llm.small.timeoutMs,
    circuit_open: false,
    last_latency_ms: null,
    last_success_at: null,
  });

  /* ------------------------------ Hooks / errors ------------------------------ */

  app.addHook("preHandler", async (request, reply) => {
    if (request.method === "OPTIONS") return;
    const pathname = request.url.split("?")[0] ?? "";
    if (pathname.startsWith("/api/v1/") && pathname !== "/api/v1/health" && !isReady()) {
      return reply
        .code(503)
        .header("Retry-After", "2")
        .header("Cache-Control", "no-store")
        .send({
          v: 1,
          at: nowIso(),
          error: {
            code: "BRAIN_RESTARTING",
            message: "Het brein van Alder start op of herstart. Probeer het zo weer.",
          },
        });
    }
  });

  app.setNotFoundHandler((request, reply) => {
    return fail(reply, 404, "NOT_FOUND", "Endpoint niet gevonden.");
  });

  app.setErrorHandler((error, request, reply) => {
    const maybeStatus = (error as { statusCode?: unknown }).statusCode;
    const status = typeof maybeStatus === "number" ? maybeStatus : 500;
    if (status === 400) {
      return fail(reply, 400, "INVALID_JSON", "De aanvraag bevat geen geldige JSON.");
    }
    if (status === 413) {
      return fail(reply, 413, "PAYLOAD_TOO_LARGE", "Het verzoek is te groot.");
    }
    if (status >= 500) {
      request.log.error({ err: error }, "onverwachte API-fout");
      return fail(reply, 500, "INTERNAL_ERROR", "Er ging iets mis op de server.");
    }
    return fail(reply, status, "BAD_REQUEST", "Het verzoek kon niet worden verwerkt.");
  });

  /* --------------------------------- Health --------------------------------- */

  app.get("/api/v1/health", async () => {
    return envelope({
      ok: true,
      ready: isReady(),
      service: "alders-hollow",
      world_day: engine.getWorldDay(),
    });
  });

  /* ---------------------------------- Now ---------------------------------- */

  const buildNowResponse = (): NowResponse => {
    const now = engine.getNow(nowIso());
    return { ...now, v: 1, at: nowIso() };
  };

  app.get("/api/v1/now", async (_request, reply) => {
    const response = buildNowResponse();
    reply.header("Cache-Control", "public, max-age=15");
    return response;
  });

  app.get("/api/v1/state", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return buildNowResponse();
  });

  /* ---------------------------------- Feed --------------------------------- */

  app.get("/api/v1/feed", async (request, reply) => {
    const query = request.query as { limit?: unknown };
    const limit = parseLimit(query.limit, 20, 100);
    if (limit === null) return fail(reply, 400, "VALIDATION_ERROR", "limit moet een geheel getal van 1 tot 100 zijn.");
    const records = store.listActionLogs({ limit });
    const items: FeedItem[] = records.map((r) => ({
      id: r.id,
      action_type: r.action_type,
      text: feedText(r),
      target_location: r.target_location,
      why: r.reason_why,
      speech: r.speech,
      source: r.decision_source,
      world_day: r.world_day,
      world_minute: r.world_minute,
      created_at: r.created_at,
      payload: parsePayload(r.payload_json),
    }));
    const response: FeedResponse = envelope({ items, count: items.length });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ---------------------------------- Mind --------------------------------- */

  app.get("/api/v1/mind", async (_request, reply) => {
    const now = engine.getNow(nowIso());
    const compass = store.getLatestArtifact("compass");
    const recentOfferings = store.listOfferings({ limit: 20 });
    const offeringById = new Map(recentOfferings.map((o) => [o.id, o]));
    const waitingRoom = store.listWaitingRoomTasks(30).map((task) => {
      const offering = task.offering_id ? offeringById.get(task.offering_id) ?? store.getOffering(task.offering_id) : null;
      return { ...task, offering_message: offering?.message ?? null };
    });
    const selfAdded = store
      .getSheetLines({ activeOnly: true })
      .filter((l) => l.section === "self_added" && l.locked === 0)
      .map((l) => ({
        id: l.id,
        text: l.text,
        evidence_nights: l.evidence_nights,
        last_confirmed_day: l.last_confirmed_day,
      }));
    const response: MindResponse = envelope({
      thought: now.thought,
      speech: now.speech,
      feeling_words: now.feeling.words,
      compass: compass
        ? { day: compass.world_day, text: compass.content, updated_at: compass.created_at }
        : null,
      beliefs: store.getBeliefs(),
      waiting_room: waitingRoom,
      interests: store.getInterests(),
      causal_learnings: store.getCausalLearnings(),
      recent_offerings: recentOfferings.slice(0, 10),
      self_added: selfAdded,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* -------------------------------- Memories -------------------------------- */

  app.get("/api/v1/memories", async (_request, reply) => {
    const long = store
      .getMemories()
      .filter((m) => !m.archived)
      .slice()
      .sort((a, b) => b.strength - a.strength || b.created_day - a.created_day || b.id - a.id);
    const response: MemoriesResponse = envelope({
      beliefs: store.getBeliefs(),
      long,
      archived_count: store.countArchivedMemories(),
    });
    reply.header("Cache-Control", "public, max-age=300");
    return response;
  });

  /* ---------------------------------- Who ---------------------------------- */

  app.get("/api/v1/who", async (_request, reply) => {
    const lines = store.getSheetLines({ activeOnly: true });
    const locked = lines.filter((l) => l.locked === 1);
    const selfAdded = lines.filter((l) => l.section === "self_added" && l.locked === 0);
    const response: WhoResponse = envelope({
      name: config.character.name,
      professions: new ProfessionManager(store, config.professions).list(),
      balance: new EconomyEngine(store, undefined, {
        recipes: config.crafting?.recipes ?? [],
        runes: config.runes?.recipes ?? [],
      }).balance(),
      species: config.character.species,
      core: locked.filter((l) => l.section === "core").map((l) => l.text),
      sheet_locked: locked.map((l) => ({ id: l.id, section: l.section, text: l.text })),
      sheet_self_added: selfAdded.map((l) => ({
        id: l.id,
        text: l.text,
        evidence_nights: l.evidence_nights,
        last_confirmed_day: l.last_confirmed_day,
        created_at: l.created_at,
      })),
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ---------------------------------- Facts --------------------------------- */

  app.get("/api/v1/learning", async (_request, reply) => {
    const learning = new LearningPathManager(store, loadLearningPath(config.rootDir));
    reply.header("Cache-Control", "no-store");
    return { v: 1, at: nowIso(), data: learning.view() };
  });

  app.get("/api/v1/facts", async (_request, reply) => {
    const now = nowIso();
    const nowMs = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now();
    const cutoffIso = new Date(nowMs - 86_400_000).toISOString();
    const worldDay = engine.getWorldDay();
    const calls = store.countLlmCallsToday(worldDay);
    const sources = store.countDecisionSourcesSince(cutoffIso);
    const totalSourceActions = sources.reduce((sum, s) => sum + s.count, 0);
    const zeroLlmActions = sources
      .filter((s) => s.source !== "small_model" && s.source !== "big_model")
      .reduce((sum, s) => sum + s.count, 0);
    const zeroLlmShare = totalSourceActions > 0 ? Number((zeroLlmActions / totalSourceActions).toFixed(4)) : 0;

    let llm: LlmRuntimeStatus = fallbackLlmStatus();
    try {
      if (typeof worker.getLlmStatus === "function") llm = worker.getLlmStatus();
    } catch {
      llm = fallbackLlmStatus();
    }

    const todayLogs = store.listActionLogs({ day: worldDay });
    const fallbacksToday = todayLogs.filter((l) => l.decision_source === "fallback").length;
    const factsEconomy = new EconomyEngine(store, undefined, {
      recipes: config.crafting?.recipes ?? [],
      runes: config.runes?.recipes ?? [],
    });
    const factsProfessions = new ProfessionManager(store, config.professions).list();
    const allLedger = factsEconomy.ledger(1_000_000);
    const lastSaleRow = allLedger.find((entry) => entry.kind === "sale" && entry.item_slug) ?? null;
    const factsInventory = new InventoryEngine(store, {
      publicWebDir: config.publicWebDir,
      now: nowIso,
      limits: config.craftingLimits,
      recipes: config.crafting?.recipes ?? [],
      runes: config.runes?.recipes ?? [],
    });
    const factsSnap = factsInventory.listInventory(now);
    const masterworks = [...factsSnap.satchel, ...factsSnap.roost_shelf, ...factsSnap.atelier_bench, ...factsSnap.world_placed].filter(
      (item) => item.quality === "masterwork",
    ).length;
    const favoriteProfession = factsProfessions[0]?.label ?? null;

    const response: FactsResponse = envelope({
      model_calls_today: calls.calls,
      tokens_today: {
        prompt: calls.prompt,
        completion: calls.completion,
        total: calls.prompt + calls.completion,
      },
      decision_sources_24h: sources,
      zero_llm_share_24h: zeroLlmShare,
      lived_days: Math.max(1, worldDay, store.countDistinctWorldDays()),
      actions_today: store.countActionLogsToday(worldDay),
      llm: {
        ...llm,
        fallbacks_today: fallbacksToday,
      },
      world: {
        ticks: engine.getTicks(),
        uptime_seconds: Math.round(process.uptime()),
        memories_active: store.countActiveMemories(),
        artifacts_total: store.countArtifacts(),
        offerings_total: store.countOfferings(),
      },
      crafting: {
        recipes_total:
          (config.crafting?.recipes ?? []).filter((r) => r.enabled !== false).length +
          (config.runes?.recipes ?? []).filter((r) => r.enabled !== false).length,
        masterworks_total: masterworks,
        favorite_profession: favoriteProfession,
      },
      economy: {
        balance: factsEconomy.balance(),
        currency: "ember" as const,
        last_sale: lastSaleRow
          ? {
              item_slug: lastSaleRow.item_slug ?? "",
              amount: lastSaleRow.amount,
              day: lastSaleRow.day,
            }
          : null,
        ledger_rows: allLedger.length,
      },
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* -------------------------------- Artifacts -------------------------------- */

  app.get("/api/v1/artifacts", async (request, reply) => {
    const query = request.query as { kind?: unknown; limit?: unknown };
    const limit = parseLimit(query.limit, 20, 100);
    if (limit === null) return fail(reply, 400, "VALIDATION_ERROR", "limit moet een geheel getal van 1 tot 100 zijn.");
    let kind: ArtifactKind | undefined;
    if (query.kind !== undefined && query.kind !== "") {
      if (typeof query.kind !== "string" || !ARTIFACT_KINDS.includes(query.kind as ArtifactKind)) {
        return fail(reply, 400, "VALIDATION_ERROR", `kind moet een van ${ARTIFACT_KINDS.join(", ")} zijn.`);
      }
      kind = query.kind as ArtifactKind;
    }
    const items = store.listArtifacts({ kind, limit });
    const response: ArtifactsResponse = envelope({ items, count: items.length });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.get("/api/v1/artifacts/:id", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, 400, "VALIDATION_ERROR", "id moet een positief geheel getal zijn.");
    const artifact = store.getArtifact(id);
    if (!artifact) return fail(reply, 404, "NOT_FOUND", "Artifact niet gevonden.");
    reply.header("Cache-Control", "no-store");
    return envelope({ artifact });
  });

  /* --------------------------------- Maker --------------------------------- */

  app.get("/api/v1/maker/requests", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    try {
      const status = makerRequests.status(engine.getWorldDay());
      const response: MakerRequestsResponse = {
        v: 1,
        at: nowIso(),
        meta: status.meta,
        requests: makerRequests.listRequests(),
        pending_count: status.pending_count,
        unacknowledged_count: status.unacknowledged_count,
        can_submit: status.can_submit,
        cooldown_remaining_cycles: status.cooldown_remaining_cycles,
        open_slots: status.open_slots,
      };
      return response;
    } catch (error) {
      return fail(
        reply,
        500,
        "MAKER_REQUESTS_INVALID",
        error instanceof Error ? error.message : "maker-requests.json kon niet worden gelezen.",
      );
    }
  });

  /* --------------------------------- Shrine --------------------------------- */

  app.get("/api/v1/shrine/offerings", async (request, reply) => {
    const query = request.query as { limit?: unknown; status?: unknown };
    const limit = parseLimit(query.limit, 20, 100);
    if (limit === null) return fail(reply, 400, "VALIDATION_ERROR", "limit moet een geheel getal van 1 tot 100 zijn.");
    let status: (typeof OFFERING_STATUSES)[number] | undefined;
    if (query.status !== undefined && query.status !== "") {
      if (typeof query.status !== "string" || !OFFERING_STATUSES.includes(query.status as (typeof OFFERING_STATUSES)[number])) {
        return fail(reply, 400, "VALIDATION_ERROR", "status moet pending, kept of rejected zijn.");
      }
      status = query.status as (typeof OFFERING_STATUSES)[number];
    }
    const items = store.listOfferings({ status, limit });
    const response: OfferingsResponse = envelope({ items, count: items.length });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/shrine/offerings", async (request, reply) => {
    const now = nowIso();
    const nowMs = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now();
    const ipKey = request.ip || request.socket.remoteAddress || "onbekend";
    const limit = limiter.check(ipKey, nowMs);
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return fail(reply, 429, "RATE_LIMITED", "Te veel briefjes in korte tijd. Wacht even en probeer het opnieuw.", {
        retry_after_seconds: limit.retryAfterSec,
      });
    }

    const parsed = OfferingInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "Het briefje is niet geldig.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const offering = store.createOffering({
      visitor_name: parsed.data.visitor_name,
      message: parsed.data.message,
      attachment_url: parsed.data.attachment_url ?? null,
    });

    const at = nowIso();
    hub.broadcast({ type: "offering", at, data: { offering } });
    try {
      worker.requestDecision("offering");
    } catch (error) {
      request.log.warn({ err: error }, "kon geen prioriteitsbeslissing aanvragen");
    }

    reply.header("Cache-Control", "no-store");
    const response: CreateOfferingResponse = { v: 1, at, offering, queued: true };
    return reply.code(201).send(response);
  });

  /* ---------------------------------- Help ---------------------------------- */

  app.get("/api/v1/help/actions", async (_request, reply) => {
    const now = buildNowResponse();
    const data = helpService.listAvailable({ sleeping: now.world.sleeping, missing: now.missing });
    const response: HelpActionsResponse = envelope(data);
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/help/actions", async (request, reply) => {
    const now = nowIso();
    const nowMs = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now();
    const ipKey = request.ip || request.socket.remoteAddress || "onbekend";
    const limit = helpLimiter.check(ipKey, nowMs);
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return fail(reply, 429, "RATE_LIMITED", "Te veel hulpacties in korte tijd. Wacht even en probeer het opnieuw.", {
        retry_after_seconds: limit.retryAfterSec,
      });
    }

    const parsed = HelpActionInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "De hulpactie is niet geldig.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const state = engine.getNow(now);
    const result = helpService.createAction(parsed.data, {
      alderLocation: state.position.location,
      sleeping: state.world.sleeping,
      tick: engine.getTicks(),
    });
    if (!result.ok) {
      if (result.status === 409 && result.retryAfterSeconds) {
        reply.header("Retry-After", String(result.retryAfterSeconds));
      }
      return fail(
        reply,
        result.status,
        result.code,
        result.message,
        result.retryAfterSeconds ? { retry_after_seconds: result.retryAfterSeconds } : undefined,
      );
    }

    const at = nowIso();
    hub.broadcast({ type: "help", at, data: { help_action: result.action, created: result.created } });
    reply.header("Cache-Control", "no-store");
    const response: CreateHelpActionResponse = {
      v: 1,
      at,
      help_action: result.action,
      created: result.created,
    };
    return reply.code(result.created ? 201 : 200).send(response);
  });

  app.get("/api/v1/help/actions/:id", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = typeof params.id === "string" ? params.id.trim() : "";
    if (!id || id.length > 100) {
      return fail(reply, 400, "VALIDATION_ERROR", "Ongeldige hulpactie-id.");
    }
    const data = helpService.getStatus(id);
    if (!data) return fail(reply, 404, "NOT_FOUND", "Hulpactie niet gevonden.");
    const response: HelpActionStatusResponse = envelope({
      help_action: data.help_action,
      effects: data.effects,
      visitor_task: data.visitor_task,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ------------------------------ Realtime: SSE ------------------------------ */

  app.get("/api/v1/stream", (request, reply) => {
    if (sseClients >= maxSseClients) {
      reply.header("Retry-After", "5");
      reply.header("Cache-Control", "no-store");
      return reply.code(503).send({
        v: 1,
        at: nowIso(),
        error: { code: "TOO_MANY_STREAMS", message: "Te veel live streams; probeer het later opnieuw." },
      });
    }
    reply.hijack();
    const raw = reply.raw;
    sseClients += 1;
    const headers: Record<string, string> = {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      Vary: "Origin",
    };
    const allowOrigin = sseCorsOrigin(request, config);
    if (allowOrigin) headers["Access-Control-Allow-Origin"] = allowOrigin;
    raw.writeHead(200, headers);
    raw.flushHeaders?.();

    writeSse(raw, helloEvent());

    const unsubscribe = hub.subscribe((event) => writeSse(raw, event));
    const heartbeat = setInterval(() => {
      if (!raw.writableEnded) raw.write(": hartslag\n\n");
    }, 15_000);
    heartbeat.unref?.();

    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      sseClients = Math.max(0, sseClients - 1);
      clearInterval(heartbeat);
      unsubscribe();
    };
    request.raw.on("close", cleanup);
    request.raw.on("error", cleanup);
    raw.on("error", cleanup);
  });

  /* ---------------------------- v2.1 endpoints ----------------------------- */

  const v21Inventory = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    now: nowIso,
    limits: config.craftingLimits,
    recipes: config.crafting?.recipes ?? [],
    runes: config.runes?.recipes ?? [],
  });
  const v21Repository = new V21Repository(store);
  v21Inventory.ensureSeedCatalog(engine.getWorldDay(), nowIso());
  registerV21Routes(app, {
    config,
    store,
    engine,
    hub,
    inventory: v21Inventory,
    repository: v21Repository,
    envelope,
    fail,
    nowIso,
    limiter,
    nowMs: () => {
      const iso = nowIso();
      const ms = Date.parse(iso);
      return Number.isFinite(ms) ? ms : Date.now();
    },
  });
  registerDrawingRoutes(app, { store, fail, envelope });
  registerBankRoutes(app, {
    config,
    store,
    engine,
    inventory: v21Inventory,
    hub,
    envelope,
    fail,
    nowIso,
  });
  registerLearningRoutes(app, {
    config,
    store,
    limiter,
    nowIso,
    nowMs: () => {
      const iso = nowIso();
      const ms = Date.parse(iso);
      return Number.isFinite(ms) ? ms : Date.now();
    },
    fail,
  });

  return app;
}
