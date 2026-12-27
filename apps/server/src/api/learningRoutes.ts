import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppConfig } from "../config";
import type { WorldStore } from "../contracts";
import {
  LearningBrowserEngine,
  loadLearningBrowserConfig,
  type LearningBrowserConfig,
  type LearningRequestStatus,
} from "../brain/LearningBrowserEngine";

export interface LearningRouteDeps {
  config: AppConfig;
  store: WorldStore;
  learning?: LearningBrowserEngine;
  limiter?: { check(key: string, nowMs: number): { allowed: boolean; retryAfterSec: number } };
  nowIso?: () => string;
  nowMs?: () => number;
  fail?: (
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>,
  ) => FastifyReply;
}

const TopicRequestSchema = z.object({
  topic: z.string().trim().min(2).max(90),
  source_url: z.string().trim().min(8).max(500),
  reason: z.string().trim().max(200).optional(),
  requested_by: z.enum(["alder", "visitor"]).optional(),
});

const ReviewSchema = z.object({
  status: z.enum(["approved", "rejected"]),
});

function timingSafeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) {
    crypto.timingSafeEqual(ba, ba);
    return false;
  }
  return crypto.timingSafeEqual(ba, bb);
}

function hasWorkerAuth(request: FastifyRequest, config: AppConfig): boolean {
  const token = config.trellisWorkerToken;
  if (!token) return false;
  const header = request.headers.authorization;
  if (typeof header !== "string") return false;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match?.[1]) return false;
  return timingSafeEquals(match[1].trim(), token);
}

function parsePositiveId(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
}

/**
 * Browser learning routes (approval queue + public notes). Mount this plugin from
 * apps/server/src/api/app.ts. Alder never browses live: a separate worker reads only
 * approved, allowlisted pages via Obscura and stores facts and words as data.
 */
export function registerLearningRoutes(app: FastifyInstance, deps: LearningRouteDeps): LearningBrowserEngine {
  const { config, store } = deps;
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const nowMs = deps.nowMs ?? (() => Date.now());
  const learningConfig: LearningBrowserConfig =
    (config as unknown as { learningBrowser?: LearningBrowserConfig }).learningBrowser
    ?? loadLearningBrowserConfig(config.rootDir);
  const engine = deps.learning ?? new LearningBrowserEngine(store, learningConfig, nowMs);
  const fail =
    deps.fail ??
    ((reply: FastifyReply, status: number, code: string, message: string, extra?: Record<string, unknown>) =>
      reply.code(status).send({ v: 1, at: nowIso(), error: { code, message, ...(extra ?? {}) } }));

  app.get("/api/v1/learning/requests", async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const statusRaw = typeof query.status === "string" ? query.status.trim() : "";
    const status = ["pending", "approved", "rejected", "learned", "failed"].includes(statusRaw)
      ? (statusRaw as LearningRequestStatus)
      : undefined;
    const limitRaw = Number(query.limit ?? 50);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, Math.floor(limitRaw))) : 50;
    const requests = engine.requests({ status, limit });
    reply.header("Cache-Control", "no-store");
    return {
      v: 1,
      at: nowIso(),
      requests,
      open_count: engine.openCount(),
      max_open_requests: engine.config.max_open_requests,
      allowlist: engine.config.allowlist,
    };
  });

  app.post("/api/v1/learning/requests", async (request, reply) => {
    const limiter = deps.limiter;
    if (limiter) {
      const ip = request.ip || request.socket.remoteAddress || "unknown";
      const limited = limiter.check(`learning:${ip}`, nowMs());
      if (!limited.allowed) {
        reply.header("Retry-After", String(limited.retryAfterSec));
        return fail(reply, 429, "RATE_LIMITED", "Too many learning requests in a short time. Wait a moment and try again.", {
          retry_after_seconds: limited.retryAfterSec,
        });
      }
    }
    const parsed = TopicRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The learning request is not valid.", {
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
    }
    const requestedBy = parsed.data.requested_by ?? "alder";
    if (requestedBy === "alder" && config.trellisWorkerToken && !hasWorkerAuth(request, config)) {
      reply.header("WWW-Authenticate", "Bearer");
      return fail(reply, 401, "UNAUTHORIZED", "A valid worker bearer token is required for an Alder learning request.");
    }
    const result = engine.requestTopic({
      topic: parsed.data.topic,
      source_url: parsed.data.source_url,
      reason: parsed.data.reason,
      requested_by: requestedBy,
      nowIso: nowIso(),
    });
    if ("ok" in result && result.ok === false) {
      const status =
        result.error === "invalid_request" || result.error === "invalid_url"
          ? 400
          : result.error === "blocked_domain" || result.error === "domain_not_allowed"
            ? 403
            : result.error === "max_open_requests" || result.error === "duplicate_request"
              ? 409
              : 503;
      return fail(reply, status, result.error.toUpperCase(), result.message);
    }
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send({ v: 1, at: nowIso(), request: result });
  });

  app.post("/api/v1/admin/learning/requests/:id", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = parsePositiveId(params.id);
    if (id === null) return fail(reply, 400, "VALIDATION_ERROR", "id must be a positive integer.");
    const parsed = ReviewSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "status must be approved or rejected.");
    }
    const result = engine.reviewRequest(id, parsed.data.status, nowIso());
    if ("ok" in result && result.ok === false) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      if (result.error === "already_reviewed") return fail(reply, 409, "ALREADY_REVIEWED", result.message);
      return fail(reply, 503, "UNAVAILABLE", result.message);
    }
    reply.header("Cache-Control", "no-store");
    return { v: 1, at: nowIso(), request: result };
  });

  app.get("/api/v1/learning/notes", async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const limitRaw = Number(query.limit ?? 20);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(100, Math.floor(limitRaw))) : 20;
    const notes = engine.listNotes(limit);
    reply.header("Cache-Control", "no-store");
    return { v: 1, at: nowIso(), notes, count: notes.length };
  });

  app.get("/api/v1/learning/words", async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const limitRaw = Number(query.limit ?? 40);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, Math.floor(limitRaw))) : 40;
    const words = engine.listWords(limit);
    reply.header("Cache-Control", "no-store");
    return { v: 1, at: nowIso(), words, count: words.length };
  });

  app.get("/api/v1/learning/browser", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return {
      v: 1,
      at: nowIso(),
      ...engine.snapshot(),
      cdp_url: engine.config.cdp_url,
      allowlist: engine.config.allowlist,
      rate_limit_per_hour: engine.config.rate_limit_per_hour,
      max_open_requests: engine.config.max_open_requests,
    };
  });

  return engine;
}
