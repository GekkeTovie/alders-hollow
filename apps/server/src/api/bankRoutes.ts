import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppConfig } from "../config";
import type { WorldStore, WorldEnginePort } from "../contracts";
import { EconomyEngine } from "../sim/EconomyEngine";
import { BankEngine, type BankErrorCode } from "../sim/BankEngine";
import type { InventoryEngine } from "../sim/v21/InventoryEngine";
import type { RealtimeHub } from "./wsHub";

export interface BankRouteDeps {
  config: AppConfig;
  store: WorldStore;
  engine: WorldEnginePort;
  inventory: InventoryEngine;
  hub?: RealtimeHub;
  envelope: <T extends Record<string, unknown>>(payload: T) => { v: 1; at: string } & T;
  fail: (
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>,
  ) => FastifyReply;
  nowIso: () => string;
}

const AmountSchema = z.object({ amount: z.number().int().min(1).max(1_000_000).optional() }).strict();
const GoalSchema = z
  .object({
    title: z.string().trim().min(3).max(80).optional(),
    target_embers: z.number().int().min(1).max(1_000_000).optional(),
    why: z.string().trim().max(160).optional(),
  })
  .strict();
const OrderSchema = z
  .object({
    item_slug: z.string().trim().min(1).max(80),
    quantity: z.number().int().min(1).max(10).optional(),
  })
  .strict();

function timingSafeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function hasWorkerAuth(request: FastifyRequest, config: AppConfig): boolean {
  const token = config.trellisWorkerToken;
  if (!token) return false;
  const header = request.headers.authorization;
  if (typeof header !== "string") return false;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return Boolean(match?.[1] && timingSafeEquals(match[1].trim(), token));
}

function errorStatus(error: BankErrorCode): number {
  if (error === "invalid_amount" || error === "invalid_goal") return 400;
  if (error === "unknown_item") return 404;
  if (error === "insufficient_spendable" || error === "insufficient_savings") return 409;
  return 503;
}

/**
 * The Ember Bank endpoints. Mutations use the same worker bearer token as the
 * other Alder-economy endpoints; GET /api/v1/bank is public read-only.
 */
export function registerBankRoutes(app: FastifyInstance, deps: BankRouteDeps): void {
  const { config, store, engine, inventory, hub, envelope, fail, nowIso } = deps;
  const economy = new EconomyEngine(store, inventory, {
    recipes: config.crafting?.recipes ?? [],
    runes: config.runes?.recipes ?? [],
  });
  const bank = new BankEngine(store, economy, config.bank, inventory);

  const requireWorker = (request: FastifyRequest, reply: FastifyReply): boolean => {
    if (hasWorkerAuth(request, config)) return true;
    reply.header("WWW-Authenticate", "Bearer");
    void fail(reply, 401, "UNAUTHORIZED", "A valid worker bearer token is required.");
    return false;
  };

  app.get("/api/v1/bank", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return envelope({ bank: bank.checkBalance(nowIso()) });
  });

  app.post("/api/v1/bank/deposit", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const parsed = AmountSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The deposit is not valid.", {
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
    }
    const result = bank.deposit({ amount: parsed.data.amount, day: engine.getWorldDay(), nowIso: nowIso() });
    if ("error" in result) return fail(reply, errorStatus(result.error), result.error.toUpperCase(), result.message);
    reply.header("Cache-Control", "no-store");
    return envelope({ bank: result, deposited: result.ledger[0]?.amount ?? 0 });
  });

  app.post("/api/v1/bank/withdraw", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const parsed = AmountSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The withdrawal is not valid.", {
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
    }
    const result = bank.withdraw({ amount: parsed.data.amount, day: engine.getWorldDay(), nowIso: nowIso() });
    if ("error" in result) return fail(reply, errorStatus(result.error), result.error.toUpperCase(), result.message);
    reply.header("Cache-Control", "no-store");
    return envelope({ bank: result, withdrawn: Math.abs(result.ledger[0]?.amount ?? 0) });
  });

  app.post("/api/v1/bank/goal", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const parsed = GoalSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The savings goal is not valid.", {
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
    }
    const result = bank.setSavingsGoal({
      title: parsed.data.title,
      target_embers: parsed.data.target_embers,
      why: parsed.data.why,
      day: engine.getWorldDay(),
      nowIso: nowIso(),
    });
    if ("error" in result) return fail(reply, errorStatus(result.error), result.error.toUpperCase(), result.message);
    reply.header("Cache-Control", "no-store");
    return envelope({ bank: result, goal: result.goal });
  });

  app.post("/api/v1/bank/order", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const parsed = OrderSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The order is not valid.", {
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
    }
    const at = nowIso();
    const result = bank.placeOrder({
      item_slug: parsed.data.item_slug,
      quantity: parsed.data.quantity,
      day: engine.getWorldDay(),
      nowIso: at,
    });
    if ("error" in result) return fail(reply, errorStatus(result.error), result.error.toUpperCase(), result.message);
    hub?.broadcast({
      type: "economy_updated",
      at,
      data: {
        balance: result.balance,
        delta: -result.order.total,
        kind: "purchase",
        item_slug: result.order.item_slug,
      },
    });
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send(envelope({ order: result.order, bank: result.snapshot }));
  });
}
