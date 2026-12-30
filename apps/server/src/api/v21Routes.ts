import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  AdminWantUpdateInputSchema,
  BountyBoardResponse,
  BountyCloseInputSchema,
  BountyReviewInputSchema,
  BountySubmissionInputSchema,
  EconomyBuyInputSchema,
  EconomySellInputSchema,
  HandsHatInputSchema,
  HandsPickupInputSchema,
  HandsPlaceInputSchema,
  InteractPointInputSchema,
  LetterBoardPostInputSchema,
  NestGiftActionInputSchema,
  NestPotCleanInputSchema,
  NestPotPlaceInputSchema,
  MovedObserveInputSchema,
  CareDrinkInputSchema,
  CareVisitorInputSchema,
  LetterBoardReadInputSchema,
  LetterBoardRemoveInputSchema,
  ShopClaimInputSchema,
  VisitorIdSchema,
  WorkbenchCombineInputSchema,
  WorldPropPatchSchema,
  YardPotBreakInputSchema,
  TrellisJobCompleteInputSchema,
  TrellisJobNextQuerySchema,
  VendingGiftInputSchema,
  type BountiesResponse,
  type Bounty,
  type BountyCloseResponse,
  type BountyReviewResponse,
  type BrainMriResponse,
  type CraftingRecipeView,
  type CraftingResponse,
  type CreateBountySubmissionResponse,
  type EconomyResponse,
  type EconomyTradeResponse,
  type HandsActionResponse,
  type HandsResponse,
  type LetterBoardPostResponse,
  type LetterBoardReadResponse,
  type LetterBoardRemoveResponse,
  type LetterBoardResponse,
  type NestGiftActionResponse,
  type NestGiftId,
  type NestPotActionResponse,
  type NestResponse,
  type NotebookObserveResponse,
  type NotebookResponse,
  type CareActionResponse,
  type CareResponse,
  type PurseResponse,
  type ResidentWantsResponse,
  type ShopClaimResponse,
  type ShopResponse,
  type InventoryResponse,
  type TrellisJobCompleteResponse,
  type TrellisJobNextResponse,
  type TrellisJobsResponse,
  type VendingGiftResponse,
  type WantRecord,
  type WantsResponse,
  type WallArtEntry,
  type WallArtResponse,
  type WorkbenchCombineResponse,
  type WorkbenchResponse,
  type YardPotBreakResponse,
  type YardPotsResponse,
  type WorldLayoutResponse,
  type WorldSpaceResponse,
  WALL_ART_CAPACITY,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { PropEventKind, WorldEnginePort, WorldStore } from "../contracts";
import { buildBountyBoardCards, buildBountyBoardPayload, buildWantsBoardMeta } from "../sim/v21/BountyBoard";
import { buildBrainMri } from "../sim/v21/BrainMri";
import { EconomyEngine } from "../sim/EconomyEngine";
import { WinkelEngine } from "../sim/WinkelEngine";
import { WorldPropsState } from "../sim/WorldPropsState";
import { HandsService, type HandsError } from "../sim/HandsService";
import { LetterBoardService } from "../sim/LetterBoardService";
import { WorkbenchService } from "../sim/WorkbenchService";
import { NestService, type NestError, type NestGiftResult, type NestPotResult } from "../sim/NestService";
import { YardPotService, type YardPotError } from "../sim/YardPotService";
import { NotebookService, type NotebookError, type NotebookViewResult } from "../sim/NotebookService";
import { CareService, type CareActionResult, type CareError, type CareViewResult } from "../sim/CareService";
import { ResidentWants } from "../sim/ResidentWants";
import { ProfessionManager } from "../sim/ProfessionManager";
import { InventoryEngine } from "../sim/v21/InventoryEngine";
import { V21Repository } from "../sim/v21/V21Repository";
import { readWorldSpaceState } from "../sim/v21/WorldSpaceManager";
import { buildWorldLayout } from "../sim/v21/WorldLayout";
import { canonicalLocationId } from "../sim/v21/db";
import { cooldownCyclesForRealTime } from "../sim/TimeSystem";
import type { RealtimeHub } from "./wsHub";

export interface V21RouteDeps {
  config: AppConfig;
  store: WorldStore;
  engine: WorldEnginePort;
  hub: RealtimeHub;
  inventory: InventoryEngine;
  repository: V21Repository;
  envelope: <T extends Record<string, unknown>>(payload: T) => { v: 1; at: string } & T;
  fail: (
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>,
  ) => FastifyReply;
  nowIso: () => string;
  limiter: { check(key: string, nowMs: number): { allowed: boolean; retryAfterSec: number } };
  nowMs: () => number;
}

function parsePositiveId(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
}

function validationIssues(error: { issues: Array<{ path: Array<string | number>; message: string }> }) {
  return error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
}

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

const ACTION_TOAST_ICONS: Record<string, string> = {
  walk_to: "walk",
  inspect_inventory: "satchel",
  use_item: "flask",
  eat_drink_item: "cup",
  brew_potion: "flask",
  craft_at_station: "hammer",
  place_item_display: "shelf",
  post_bounty: "scroll",
  submit_maker_request: "scroll",
  give_item_tik: "heart",
  scavenge_yard: "leaf",
  use_vending: "vending",
  shake_vending: "vending",
};

/**
 * Registreert alle v2.1 REST-endpoints uit docs/V2.1-CONTRACTS.md op de
 * bestaande Fastify-app. Alle externe input gaat door de gedeelde Zod-schemas.
 */
export function registerV21Routes(app: FastifyInstance, deps: V21RouteDeps): void {
  const { config, store, engine, hub, inventory, repository, envelope, fail, nowIso } = deps;
  const residentWants = new ResidentWants(config, store, repository);
  const professions = new ProfessionManager(store, config.professions);
  const economy = new EconomyEngine(store, inventory, {
    recipes: config.crafting?.recipes ?? [],
    runes: config.runes?.recipes ?? [],
  });
  const winkel = new WinkelEngine(store, economy, config.winkel);
  const echoOpen = (): boolean => {
    const minute = engine.getNow(nowIso()).world.minute;
    const start = config.weather?.night_start_minute ?? 1200;
    const end = config.weather?.night_end_minute ?? 360;
    return minute >= start || minute < end;
  };

  const POINT_COOLDOWN_MS = 6000;
  const pointCooldowns = new Map<string, number>();
  const worldProps = new WorldPropsState(store, config, { nowMs: deps.nowMs });
  const hands = new HandsService(worldProps, () => {
    const position = engine.getNow(nowIso()).position;
    return { x: Number(position.x), z: Number(position.z) };
  });
  const letterBoard = new LetterBoardService(worldProps, { nowMs: deps.nowMs });
  const workbench = new WorkbenchService(worldProps, { nowMs: deps.nowMs });
  const nest = new NestService(worldProps, { nowMs: deps.nowMs });
  const yardPots = new YardPotService(worldProps, { nowMs: deps.nowMs });
  const notebook = new NotebookService(worldProps, { nowMs: deps.nowMs });
  const care = new CareService(worldProps, { nowMs: deps.nowMs });

  const PROP_EVENT_PARTITION: Record<PropEventKind, "social" | "creation" | "discovery"> = {
    workbench: "creation",
    nest: "social",
    notebook: "discovery",
    care: "social",
    pot: "social",
  };
  const recordPropEvent = (
    kind: PropEventKind,
    text: string,
    options: { location?: string | null; visitorId?: string; meta?: Record<string, unknown> } = {},
  ): void => {
    engine.recordPropEvent?.(kind, text, {
      location: options.location ?? null,
      visitor_id: options.visitorId ?? null,
      partition: PROP_EVENT_PARTITION[kind],
      meta: options.meta,
    });
  };

  const parseHandsVisitor = (raw: string | undefined): string | null => {
    try {
      const parsed = VisitorIdSchema.safeParse(decodeURIComponent(String(raw ?? "")));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };
  const failHands = (reply: FastifyReply, error: HandsError, message: string): FastifyReply => {
    switch (error) {
      case "not_found":
        return fail(reply, 404, "NOT_FOUND", message);
      case "locked_zone":
        return fail(reply, 409, "ZONE_LOCKED", message);
      case "invalid_place":
        return fail(reply, 409, "INVALID_PLACE", message);
      case "hand_full":
        return fail(reply, 409, "HAND_FULL", message);
      case "hands_full":
        return fail(reply, 409, "HANDS_FULL", message);
      case "already_held":
        return fail(reply, 409, "ALREADY_HELD", message);
      case "worn":
        return fail(reply, 409, "PROP_WORN", message);
      case "not_held":
        return fail(reply, 409, "NOT_HELD", message);
      case "already_worn":
        return fail(reply, 409, "ALREADY_WORN", message);
      case "not_worn":
        return fail(reply, 409, "NOT_WEARING", message);
      case "not_movable":
        return fail(reply, 409, "NOT_MOVABLE", message);
      case "too_far":
        return fail(reply, 409, "TOO_FAR", message);
      default:
        return fail(reply, 503, "UNAVAILABLE", message);
    }
  };

  const requireWorker = (request: FastifyRequest, reply: FastifyReply): boolean => {
    if (hasWorkerAuth(request, config)) return true;
    reply.header("WWW-Authenticate", "Bearer");
    void fail(reply, 401, "UNAUTHORIZED", "A valid TRELLIS worker bearer token is required.");
    return false;
  };

  /* ------------------------------ Brain MRI -------------------------------- */

  app.get("/api/v1/brain/mri", async (_request, reply) => {
    const at = nowIso();
    const now = engine.getNow(at);
    const payload = buildBrainMri(store, now, at);
    const response: BrainMriResponse = { ...envelope(payload), v: 1, at };
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* --------------------------------- Wants --------------------------------- */

  app.get("/api/v1/wants", async (_request, reply) => {
    const requests = repository.listMakerRequests();
    const ledger = buildWantsBoardMeta(config, requests, engine.getWorldDay(), repository.lastWantDay());
    const response: WantsResponse = envelope({
      meta: {
        last_request_cycle: ledger.last_request_cycle,
        cooldown_cycles: ledger.cooldown_cycles,
        max_open_requests: ledger.max_open_requests,
      },
      requests,
      pending_count: ledger.pending_count,
      open_slots: ledger.open_slots,
      can_submit: ledger.can_submit,
      residents: residentWants.summarizeResidents(),
      resident_wants: residentWants.listWants(),
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.get("/api/v1/wants/residents", async (_request, reply) => {
    const residents = residentWants.summarizeResidents();
    const wants = residentWants.listWants();
    const response: ResidentWantsResponse = envelope({
      residents,
      wants,
      active_count: wants.filter((want) => want.status === "planned" || want.status === "active").length,
      fulfilled_count: wants.filter((want) => want.status === "fulfilled").length,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/admin/wants/:id", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = parsePositiveId(params.id);
    if (id === null) return fail(reply, 400, "VALIDATION_ERROR", "id moet een positief geheel getal zijn.");
    const parsed = AdminWantUpdateInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "De Maker-reactie is niet geldig.", {
        issues: validationIssues(parsed.error),
      });
    }
    const updated: WantRecord | null = repository.updateMakerRequest(
      id,
      parsed.data.status,
      parsed.data.maker_note,
      nowIso(),
    );
    if (!updated) return fail(reply, 404, "NOT_FOUND", "Maker-verzoek niet gevonden.");
    reply.header("Cache-Control", "no-store");
    return envelope({ request: updated });
  });

  /* ------------------------------ Bounty Board ----------------------------- */

  app.get("/api/v1/bounty-board", async (_request, reply) => {
    const requests = repository.listMakerRequests();
    const board = buildBountyBoardPayload(config, requests);
    const meta = buildWantsBoardMeta(config, requests, engine.getWorldDay(), repository.lastWantDay());
    const response: BountyBoardResponse = envelope({
      board: board.board,
      requests: buildBountyBoardCards(requests),
      meta,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.get("/api/v1/world/space", async (_request, reply) => {
    const response: WorldSpaceResponse = envelope({
      space: readWorldSpaceState(config.worldSpace, store, config.town.bounds),
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* -------------------------------- Bounties ------------------------------- */

  app.get("/api/v1/bounties", async (_request, reply) => {
    const items = repository.listBounties();
    const response: BountiesResponse = envelope({ items, count: items.length });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/bounties/:id/submit", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = parsePositiveId(params.id);
    if (id === null) return fail(reply, 400, "VALIDATION_ERROR", "id moet een positief geheel getal zijn.");
    const nowMs = deps.nowMs();
    const limit = deps.limiter.check(request.ip || request.socket.remoteAddress || "onbekend", nowMs);
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return fail(reply, 429, "RATE_LIMITED", "Too many submissions in a short time. Wait a moment and try again.", {
        retry_after_seconds: limit.retryAfterSec,
      });
    }
    const parsed = BountySubmissionInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The bounty submission is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const bounty: Bounty | null = repository.getBounty(id);
    if (!bounty) return fail(reply, 404, "NOT_FOUND", "Bounty not found.");
    if (bounty.status !== "open") {
      return fail(reply, 409, "BOUNTY_CLOSED", "This bounty is no longer open for submissions.");
    }
    const submission = repository.createBountySubmission(
      id,
      {
        visitor_name: parsed.data.visitor_name,
        image_url: parsed.data.image_url,
        caption: parsed.data.caption,
      },
      nowIso(),
    );
    if (!submission) return fail(reply, 503, "UNAVAILABLE", "Submissions are temporarily unavailable.");
    const response: CreateBountySubmissionResponse = envelope({ submission });
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send(response);
  });

  app.post("/api/v1/bounties/:id/review", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = parsePositiveId(params.id);
    if (id === null) return fail(reply, 400, "VALIDATION_ERROR", "id moet een positief geheel getal zijn.");
    const parsed = BountyReviewInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The bounty review is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const nowMs = deps.nowMs();
    const limit = deps.limiter.check(`bounty-review:${request.ip || request.socket.remoteAddress || "onbekend"}`, nowMs);
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return fail(reply, 429, "RATE_LIMITED", "Too many reviews in a short time. Wait a moment and try again.", {
        retry_after_seconds: limit.retryAfterSec,
      });
    }
    const result = repository.reviewBountySubmission(
      id,
      {
        submission_id: parsed.data.submission_id,
        decision: parsed.data.decision,
        note: parsed.data.note,
        alder_reaction: parsed.data.alder_reaction ?? null,
      },
      nowIso(),
    );
    if (!result.ok) {
      if (result.error === "not_found" || result.error === "submission_not_found") {
        return fail(reply, 404, "NOT_FOUND", result.message);
      }
      if (result.error === "already_reviewed") return fail(reply, 409, "ALREADY_REVIEWED", result.message);
      return fail(reply, 409, "BOUNTY_CLOSED", result.message);
    }
    const response: BountyReviewResponse = envelope({
      bounty: result.bounty,
      submission: result.submission,
      reward: result.reward,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/bounties/:id/close", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = parsePositiveId(params.id);
    if (id === null) return fail(reply, 400, "VALIDATION_ERROR", "id moet een positief geheel getal zijn.");
    const parsed = BountyCloseInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The bounty close request is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = repository.closeBounty(id, parsed.data.note, nowIso());
    if (!result.ok) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      return fail(reply, 409, "BOUNTY_NOT_OPEN", result.message);
    }
    const response: BountyCloseResponse = envelope({
      bounty: result.bounty,
      rejected_entries: result.rejected_entries,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ------------------------------ Vending gift ----------------------------- */

  app.post("/api/v1/vending/gift", async (request, reply) => {
    const nowMs = deps.nowMs();
    const limit = deps.limiter.check(request.ip || request.socket.remoteAddress || "onbekend", nowMs);
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return fail(reply, 429, "RATE_LIMITED", "Too many gifts in a short time. Wait a moment and try again.", {
        retry_after_seconds: limit.retryAfterSec,
      });
    }
    const parsed = VendingGiftInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The vending gift is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const at = nowIso();
    const day = engine.getWorldDay();
    inventory.ensureSeedCatalog(day, at);
    const catalogItem = inventory.getCatalogItem(parsed.data.item_slug);
    if (!catalogItem) {
      return fail(reply, 404, "ITEM_NOT_FOUND", "That item is not in the Hollow's catalog.");
    }
    const note = parsed.data.note?.trim()
      ? `${parsed.data.visitor_name}: ${parsed.data.note.trim()}`
      : `Vending gift from ${parsed.data.visitor_name}`;
    const inventoryItem = inventory.addItem({
      slug: catalogItem.slug,
      quantity: 1,
      storage_slot: "satchel",
      source: "visitor_gift",
      source_note: note,
      day,
      nowIso: at,
    });
    if (!inventoryItem) return fail(reply, 503, "UNAVAILABLE", "The vending contraption is temporarily unavailable.");
    const queuedCatalog = inventory.getCatalogItem(catalogItem.slug) ?? catalogItem;
    const vendingEventId = repository.recordVendingEvent({
      item_key: catalogItem.slug,
      buyer_type: "visitor",
      buyer_name: parsed.data.visitor_name,
      stuck: false,
      shaken_count: 0,
      resolved: true,
      nowIso: at,
    });
    hub.broadcast({
      type: "inventory_updated",
      at,
      data: {
        reason: "gifted",
        item_slug: catalogItem.slug,
        quantity: 1,
        storage_slot: "satchel",
        source: "visitor_gift",
      },
    });
    const now = engine.getNow(at);
    hub.broadcast({
      type: "action_toast",
      at,
      data: {
        icon: ACTION_TOAST_ICONS.use_vending ?? "vending",
        label: `${parsed.data.visitor_name} sent ${catalogItem.name} through the vending contraption`,
        world_time: now.world.clock,
        action: "use_vending",
        source: null,
      },
    });
    const response: VendingGiftResponse = envelope({
      granted: true as const,
      guaranteed_drop: true as const,
      catalog_item: queuedCatalog,
      inventory_item: inventoryItem,
      vending_event_id: vendingEventId,
    });
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send(response);
  });

  /* -------------------------------- Inventory ------------------------------ */

  app.get("/api/v1/inventory", async (_request, reply) => {
    inventory.ensureSeedCatalog(engine.getWorldDay(), nowIso());
    const snapshot = inventory.listInventory(nowIso());
    const response: InventoryResponse = envelope({
      satchel: snapshot.satchel,
      roost_shelf: snapshot.roost_shelf,
      atelier_bench: snapshot.atelier_bench,
      world_placed: snapshot.world_placed,
      active_effects: snapshot.active_effects,
      recipes: snapshot.recipes,
      known_recipes_count: snapshot.known_recipes_count,
      catalog: snapshot.catalog,
      crafting_limits: inventory.getCraftingLimits(engine.getWorldDay()),
      equipped: inventory.equippedItems(),
      professions: professions.list(),
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* -------------------- Crafting & Ember economy (Fase 5) ------------------ */

  app.get("/api/v1/crafting", async (_request, reply) => {
    const at = nowIso();
    const snap = inventory.listInventory(at);
    const catalog = new Map(snap.catalog.map((entry) => [entry.slug, entry]));
    const alchemy: CraftingRecipeView[] = snap.recipes.map((recipe) => ({
      slug: `alchemy:${recipe.result_item_slug}`,
      name: recipe.result_item.name,
      profession: "alchemy",
      output_slug: recipe.result_item_slug,
      output_name: recipe.result_item.name,
      output_item_kind: recipe.result_item.item_kind ?? "potion",
      inputs: recipe.ingredients.map((slug) => ({
        slug,
        name: catalog.get(slug)?.name ?? slug,
        quantity: 1,
      })),
      duration_sec: 60,
      description: recipe.discovery_note ?? null,
    }));
    const smithing: CraftingRecipeView[] = (config.crafting?.recipes ?? [])
      .filter((recipe) => recipe.enabled !== false)
      .map((recipe) => {
        const output = catalog.get(recipe.output_slug);
        const inputs = (recipe.inputs ?? []).map((entry) => ({
          slug: entry.slug,
          name: catalog.get(entry.slug)?.name ?? entry.slug,
          quantity: Math.max(1, Math.floor(entry.qty)),
        }));
        return {
          slug: recipe.slug,
          name: output?.name ?? (inputs.map((i) => i.name).join(" + ") || recipe.output_slug),
          profession: "smithing" as const,
          output_slug: recipe.output_slug,
          output_name: output?.name ?? recipe.output_slug,
          output_item_kind: output?.item_kind ?? "tool",
          inputs,
          duration_sec: recipe.duration_sec,
          description: null as string | null,
        };
      });
    const runecrafting: CraftingRecipeView[] = (config.runes?.recipes ?? [])
      .filter((recipe) => recipe.enabled !== false)
      .map((recipe) => {
        const output = catalog.get(recipe.output_slug);
        const inputs = (recipe.inputs ?? []).map((entry) => ({
          slug: entry.slug,
          name: catalog.get(entry.slug)?.name ?? entry.slug,
          quantity: Math.max(1, Math.floor(entry.qty)),
        }));
        return {
          slug: recipe.slug,
          name: output?.name ?? recipe.slug,
          profession: "runecrafting" as const,
          output_slug: recipe.output_slug,
          output_name: output?.name ?? recipe.output_slug,
          output_item_kind: output?.item_kind ?? "rune",
          inputs,
          duration_sec: recipe.duration_sec,
          description: null as string | null,
        };
      });
    const response: CraftingResponse = envelope({
      recipes: { alchemy, smithing, runecrafting },
      professions: professions.list(),
      daily_yields_status: inventory.getCraftingLimits(engine.getWorldDay()),
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.get("/api/v1/economy", async (_request, reply) => {
    const day = engine.getWorldDay();
    const snapshot = economy.snapshot(day, professions.level("trading"));
    const response: EconomyResponse = envelope({ ...snapshot });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  const tradeError = (
    reply: FastifyReply,
    error: string,
    message: string,
  ): FastifyReply => {
    const status = error === "unknown_item" ? 404 : error === "not_sellable" || error === "not_material" ? 400 : 409;
    return fail(reply, status, error.toUpperCase(), message);
  };

  app.post("/api/v1/economy/sell", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const parsed = EconomySellInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The sale is not valid.", { issues: validationIssues(parsed.error) });
    }
    if (!echoOpen()) {
      return fail(reply, 409, "ECHO_CLOSED", "Echo only trades at the night market after dark.");
    }
    const result = economy.sellItem({
      item_slug: parsed.data.item_slug,
      quantity: parsed.data.quantity,
      day: engine.getWorldDay(),
      nowIso: nowIso(),
      tradeLevel: professions.level("trading"),
    });
    if (!result.ok) return tradeError(reply, result.error, result.message);
    const response: EconomyTradeResponse = envelope({
      ok: true as const,
      kind: "sale" as const,
      item_slug: result.item_slug,
      quantity: result.quantity,
      unit_prices: result.unit_prices,
      total: result.payout,
      fee: result.fee,
      balance: result.balance,
      entries: result.entries,
      echo: result.echo,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/economy/buy", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const parsed = EconomyBuyInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The purchase is not valid.", { issues: validationIssues(parsed.error) });
    }
    if (!echoOpen()) {
      return fail(reply, 409, "ECHO_CLOSED", "Echo only trades at the night market after dark.");
    }
    const result = economy.buyItem({
      item_slug: parsed.data.item_slug,
      quantity: parsed.data.quantity,
      day: engine.getWorldDay(),
      nowIso: nowIso(),
      tradeLevel: professions.level("trading"),
    });
    if (!result.ok) return tradeError(reply, result.error, result.message);
    const response: EconomyTradeResponse = envelope({
      ok: true as const,
      kind: "purchase" as const,
      item_slug: result.item_slug,
      quantity: result.quantity,
      unit_prices: [result.unit_price],
      total: result.total,
      fee: 0,
      balance: result.balance,
      entries: result.entries,
      echo: result.echo,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ------------------------- Alder's Winkel & purse ------------------------ */

  app.get("/api/v1/shop", async (_request, reply) => {
    const response: ShopResponse = envelope({ shop: winkel.shop() });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.get("/api/v1/purse", async (_request, reply) => {
    const response: PurseResponse = envelope({ purse: winkel.purse() });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/shop/claim", async (request, reply) => {
    const nowMs = deps.nowMs();
    const ipKey = `shop:${request.ip || request.socket.remoteAddress || "unknown"}`;
    const limit = deps.limiter.check(ipKey, nowMs);
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return fail(reply, 429, "RATE_LIMITED", "Too many prints claimed in a short time. Wait a moment and try again.", {
        retry_after_seconds: limit.retryAfterSec,
      });
    }
    const parsed = ShopClaimInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The print claim is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const at = nowIso();
    const result = winkel.claim({
      artifact_id: parsed.data.artifact_id,
      visitor_name: parsed.data.visitor_name,
      nowIso: at,
      day: engine.getWorldDay(),
    });
    if ("error" in result) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      if (result.error === "sold_out") return fail(reply, 409, "SOLD_OUT", result.message);
      return fail(reply, 503, "LEDGER_UNAVAILABLE", result.message);
    }
    hub.broadcast({
      type: "economy_updated",
      at,
      data: {
        balance: result.purse.balance,
        delta: result.sale.price,
        kind: "sale",
        item_slug: `print_${result.sale.artifact_id}`,
      },
    });
    const response: ShopClaimResponse = envelope({ sale: result.sale, purse: result.purse });
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send(response);
  });

  /* ----------------------------- World prop state -------------------------- */

  app.get("/api/v1/world/props", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return envelope({ props: worldProps.list() });
  });

  app.post("/api/v1/world/props/:id", async (request, reply) => {
    const id = decodeURIComponent(String((request.params as { id?: string }).id ?? ""));
    const parsed = WorldPropPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The prop state is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = worldProps.update(id, parsed.data, { actor: parsed.data.visitor_id ?? "visitor", now: nowIso() });
    if (!result.ok) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      if (result.error === "locked_zone") return fail(reply, 409, "ZONE_LOCKED", result.message);
      if (result.error === "invalid_state") return fail(reply, 400, "VALIDATION_ERROR", result.message);
      return fail(reply, 503, "UNAVAILABLE", result.message);
    }
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    reply.header("Cache-Control", "no-store");
    return envelope({ prop: result.prop });
  });

  /* ----------------------------- Two hands --------------------------------- */

  app.get("/api/v1/hands/:visitor_id", async (request, reply) => {
    const visitorId = parseHandsVisitor((request.params as { visitor_id?: string }).visitor_id);
    if (!visitorId) return fail(reply, 400, "VALIDATION_ERROR", "visitor_id is not valid.");
    const response: HandsResponse = envelope({ ...hands.view(visitorId) });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/hands/:visitor_id/pickup", async (request, reply) => {
    const visitorId = parseHandsVisitor((request.params as { visitor_id?: string }).visitor_id);
    if (!visitorId) return fail(reply, 400, "VALIDATION_ERROR", "visitor_id is not valid.");
    const parsed = HandsPickupInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The pickup request is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = hands.pickup(visitorId, parsed.data.prop_id, parsed.data.hand);
    if (!result.ok) return failHands(reply, result.error, result.message);
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    const response: HandsActionResponse = envelope({ ...result.view, prop: result.prop });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/hands/:visitor_id/place", async (request, reply) => {
    const visitorId = parseHandsVisitor((request.params as { visitor_id?: string }).visitor_id);
    if (!visitorId) return fail(reply, 400, "VALIDATION_ERROR", "visitor_id is not valid.");
    const parsed = HandsPlaceInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The place request is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = hands.place(visitorId, parsed.data.hand, parsed.data.x, parsed.data.z);
    if (!result.ok) return failHands(reply, result.error, result.message);
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    const response: HandsActionResponse = envelope({ ...result.view, prop: result.prop });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/hands/:visitor_id/hat", async (request, reply) => {
    const visitorId = parseHandsVisitor((request.params as { visitor_id?: string }).visitor_id);
    if (!visitorId) return fail(reply, 400, "VALIDATION_ERROR", "visitor_id is not valid.");
    const parsed = HandsHatInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The hat request is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = hands.hat(visitorId, parsed.data.action, parsed.data.hand);
    if (!result.ok) return failHands(reply, result.error, result.message);
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    const response: HandsActionResponse = envelope({ ...result.view, prop: result.prop });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ----------------------------- Letter board ------------------------------ */

  app.get("/api/v1/letter-board", async (request, reply) => {
    const rawVisitor = (request.query as { visitor_id?: unknown }).visitor_id;
    let visitorId: string | null = null;
    if (rawVisitor !== undefined && rawVisitor !== "") {
      visitorId = parseHandsVisitor(String(rawVisitor));
      if (!visitorId) return fail(reply, 400, "VALIDATION_ERROR", "visitor_id is not valid.");
    }
    const result = letterBoard.view(visitorId);
    if (!result.ok) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      return fail(reply, 503, "UNAVAILABLE", result.message);
    }
    const response: LetterBoardResponse = envelope({ board: result.board });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/letter-board/letters", async (request, reply) => {
    const parsed = LetterBoardPostInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The letter is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = letterBoard.post(parsed.data.visitor_id, parsed.data.text, parsed.data.priority);
    if (!result.ok) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      if (result.error === "locked_zone") return fail(reply, 409, "ZONE_LOCKED", result.message);
      if (result.error === "invalid_letter") return fail(reply, 400, "VALIDATION_ERROR", result.message);
      if (result.error === "board_full") return fail(reply, 409, "BOARD_FULL", result.message);
      if (result.error === "rate_limited") {
        const retryAfterSec = Math.max(1, Math.floor(result.retryAfterSec ?? 1));
        reply.header("Retry-After", String(retryAfterSec));
        return fail(reply, 429, "RATE_LIMITED", result.message, { retry_after_seconds: retryAfterSec });
      }
      return fail(reply, 503, "UNAVAILABLE", result.message);
    }
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    const response: LetterBoardPostResponse = envelope({ letter: result.letter, board: result.board });
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send(response);
  });

  app.post("/api/v1/letter-board/read", async (request, reply) => {
    const parsed = LetterBoardReadInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The read request is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const current = letterBoard.view();
    if (!current.ok) {
      if (current.error === "not_found") return fail(reply, 404, "NOT_FOUND", current.message);
      return fail(reply, 503, "UNAVAILABLE", current.message);
    }
    if (current.board.count <= 0) {
      return fail(reply, 409, "BOARD_EMPTY", "There are no letters on the board to read.");
    }
    const result = engine.applyDecision(
      {
        feeling_words: "curious",
        thought: "A visitor asked me to read the letters on the board.",
        moves: [
          {
            action: "read_letter_board",
            target: "roost",
            params: {},
            why: "A visitor asked me to read the letter board.",
            speech: "I will read the letter on the board.",
          },
        ],
      },
      { source: "fallback", trigger: "visitor_point" },
    );
    if (result.accepted <= 0) {
      const reason = result.rejected[0]?.reason ?? "Alder cannot read the board right now.";
      if (/slaapt/i.test(reason)) {
        return fail(reply, 409, "ALDER_SLEEPING", "Alder is sleeping. Try again when he is awake.");
      }
      return fail(reply, 409, "ACTION_REJECTED", reason);
    }
    const response: LetterBoardReadResponse = envelope({
      requested: true,
      action: "read_letter_board" as const,
      board: current.board,
    });
    reply.header("Cache-Control", "no-store");
    return reply.code(202).send(response);
  });

  app.delete("/api/v1/letter-board/letters", async (request, reply) => {
    if (!hasWorkerAuth(request, config)) {
      return fail(reply, 401, "UNAUTHORIZED", "A valid TRELLIS worker bearer token is required.");
    }
    const parsed = LetterBoardRemoveInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "Choose one or more valid letters to remove.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = letterBoard.remove(parsed.data.ids);
    if (!result.ok) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      if (result.error === "locked_zone") return fail(reply, 409, "ZONE_LOCKED", result.message);
      if (result.error === "invalid_request") return fail(reply, 400, "VALIDATION_ERROR", result.message);
      return fail(reply, 503, "UNAVAILABLE", result.message);
    }
    if (result.removed > 0) {
      hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    }
    const response: LetterBoardRemoveResponse = envelope({
      removed: result.removed,
      removed_ids: result.removed_ids,
      board: result.board,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ------------------------------- Workbench ------------------------------- */

  app.get("/api/v1/workbench", async (_request, reply) => {
    const result = workbench.view();
    if (!result.ok) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      return fail(reply, 503, "UNAVAILABLE", result.message);
    }
    const response: WorkbenchResponse = envelope({ workbench: result.workbench });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/workbench/combine", async (request, reply) => {
    const parsed = WorkbenchCombineInputSchema.safeParse(request.body);
    if (!parsed.success) {
      const unknownPart = parsed.error.issues.some(
        (issue) => issue.path[0] === "parts" && (issue.code === "invalid_enum_value" || issue.code === "invalid_type"),
      );
      if (unknownPart) {
        return fail(reply, 400, "UNKNOWN_WORKBENCH_PART", "That part is not on the workbench whitelist.", {
          issues: validationIssues(parsed.error),
        });
      }
      return fail(reply, 400, "VALIDATION_ERROR", "The workbench combination is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = workbench.combine(parsed.data.visitor_id, parsed.data.parts);
    if (!result.ok) {
      if (result.error === "not_found") return fail(reply, 404, "NOT_FOUND", result.message);
      if (result.error === "locked_zone") return fail(reply, 409, "ZONE_LOCKED", result.message);
      if (result.error === "part_unavailable") return fail(reply, 409, "WORKBENCH_PART_UNAVAILABLE", result.message);
      return fail(reply, 503, "UNAVAILABLE", result.message);
    }
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    const partsLabel = result.prototype.parts.map((part) => part.label).join(" and ");
    recordPropEvent(
      "workbench",
      result.accepted
        ? `A visitor combined ${partsLabel} into ${result.prototype.output_label} on the workbench.`
        : `A visitor tried ${partsLabel} on the workbench; no recipe matched.`,
      {
        location: result.prop.location_id ?? null,
        visitorId: parsed.data.visitor_id,
        meta: { prototype_id: result.prototype.id, outcome: result.prototype.outcome },
      },
    );
    const response: WorkbenchCombineResponse = envelope({
      accepted: result.accepted,
      code: result.code,
      prototype: result.prototype,
      workbench: result.workbench,
    });
    reply.header("Cache-Control", "no-store");
    return reply.code(result.accepted ? 201 : 200).send(response);
  });

  /* --------------------------------- Nest ---------------------------------- */

  const failNest = (reply: FastifyReply, error: NestError, message: string): FastifyReply => {
    switch (error) {
      case "not_found":
        return fail(reply, 404, "NOT_FOUND", message);
      case "locked_zone":
        return fail(reply, 409, "ZONE_LOCKED", message);
      case "invalid_place":
        return fail(reply, 409, "INVALID_PLACE", message);
      case "gift_not_inspected":
        return fail(reply, 409, "GIFT_NOT_INSPECTED", message);
      case "gift_already_approved":
        return fail(reply, 409, "GIFT_ALREADY_APPROVED", message);
      case "gift_tossed":
        return fail(reply, 409, "GIFT_TOSSED", message);
      case "gift_not_approved":
        return fail(reply, 409, "GIFT_NOT_APPROVED", message);
      case "pot_not_intact":
        return fail(reply, 409, "POT_NOT_INTACT", message);
      case "pot_not_broken":
        return fail(reply, 409, "POT_NOT_BROKEN", message);
      case "pot_cleaned":
        return fail(reply, 409, "POT_CLEANED", message);
      default:
        return fail(reply, 503, "UNAVAILABLE", message);
    }
  };

  app.get("/api/v1/nest", async (_request, reply) => {
    const result = nest.view();
    if (!result.ok) return failNest(reply, result.error, result.message);
    const response: NestResponse = envelope({ nest: result.nest });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  const runNestGiftAction = async (
    verb: "inspected" | "approved" | "tossed" | "picked up",
    action: (visitorId: string, giftId: NestGiftId) => NestGiftResult,
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const parsed = NestGiftActionInputSchema.safeParse(request.body);
    if (!parsed.success) {
      const unknownGift = parsed.error.issues.some(
        (issue) => issue.path[0] === "gift_id" && (issue.code === "invalid_enum_value" || issue.code === "invalid_type"),
      );
      if (unknownGift) {
        return fail(reply, 400, "UNKNOWN_NEST_GIFT", "That gift is not on the nest whitelist.", {
          issues: validationIssues(parsed.error),
        });
      }
      return fail(reply, 400, "VALIDATION_ERROR", "The nest gift action is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = action(parsed.data.visitor_id, parsed.data.gift_id);
    if (!result.ok) return failNest(reply, result.error, result.message);
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    recordPropEvent("nest", `A visitor ${verb} the ${result.gift.label} in the nest.`, {
      location: result.prop.location_id ?? null,
      visitorId: parsed.data.visitor_id,
      meta: { gift_id: parsed.data.gift_id, action: verb.replace(/ /g, "_") },
    });
    const response: NestGiftActionResponse = envelope({ gift: result.gift, nest: result.nest });
    reply.header("Cache-Control", "no-store");
    return response;
  };

  app.post("/api/v1/nest/gifts/inspect", async (request, reply) =>
    runNestGiftAction("inspected", (visitorId, giftId) => nest.inspectGift(visitorId, giftId), request, reply),
  );
  app.post("/api/v1/nest/gifts/approve", async (request, reply) =>
    runNestGiftAction("approved", (visitorId, giftId) => nest.approveGift(visitorId, giftId), request, reply),
  );
  app.post("/api/v1/nest/gifts/toss", async (request, reply) =>
    runNestGiftAction("tossed", (visitorId, giftId) => nest.tossGift(visitorId, giftId), request, reply),
  );
  app.post("/api/v1/nest/gifts/pick", async (request, reply) =>
    runNestGiftAction("picked up", (visitorId, giftId) => nest.pickGift(visitorId, giftId), request, reply),
  );

  const sendNestPotResult = (
    reply: FastifyReply,
    result: NestPotResult,
    kind: "place" | "clean",
    visitorId: string,
  ) => {
    if (!result.ok) return failNest(reply, result.error, result.message);
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    const text =
      kind === "place"
        ? `A visitor set down the ${result.pot.label}; it broke and ${result.pot.shard_count} shards stay on the ground.`
        : `A visitor cleaned up the shards of the ${result.pot.label}.`;
    recordPropEvent("nest", text, {
      location: result.prop.location_id ?? null,
      visitorId,
      meta: { pot_id: result.pot.id, action: kind, shards: result.pot.shard_count },
    });
    const response: NestPotActionResponse = envelope({ pot: result.pot, nest: result.nest });
    reply.header("Cache-Control", "no-store");
    return response;
  };

  app.post("/api/v1/nest/pots/place", async (request, reply) => {
    const parsed = NestPotPlaceInputSchema.safeParse(request.body);
    if (!parsed.success) {
      const unknownPot = parsed.error.issues.some(
        (issue) => issue.path[0] === "pot_id" && (issue.code === "invalid_enum_value" || issue.code === "invalid_type"),
      );
      if (unknownPot) {
        return fail(reply, 400, "UNKNOWN_NEST_POT", "That pot is not on the nest whitelist.", {
          issues: validationIssues(parsed.error),
        });
      }
      return fail(reply, 400, "VALIDATION_ERROR", "The pot placement is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    return sendNestPotResult(
      reply,
      nest.placePot(parsed.data.visitor_id, parsed.data.pot_id, parsed.data.x, parsed.data.z),
      "place",
      parsed.data.visitor_id,
    );
  });

  app.post("/api/v1/nest/pots/clean", async (request, reply) => {
    const parsed = NestPotCleanInputSchema.safeParse(request.body);
    if (!parsed.success) {
      const unknownPot = parsed.error.issues.some(
        (issue) => issue.path[0] === "pot_id" && (issue.code === "invalid_enum_value" || issue.code === "invalid_type"),
      );
      if (unknownPot) {
        return fail(reply, 400, "UNKNOWN_NEST_POT", "That pot is not on the nest whitelist.", {
          issues: validationIssues(parsed.error),
        });
      }
      return fail(reply, 400, "VALIDATION_ERROR", "The pot clean action is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    return sendNestPotResult(
      reply,
      nest.cleanPot(parsed.data.visitor_id, parsed.data.pot_id),
      "clean",
      parsed.data.visitor_id,
    );
  });

  /* ------------------------------ Yard pots -------------------------------- */

  const failYardPot = (reply: FastifyReply, error: YardPotError, message: string): FastifyReply => {
    switch (error) {
      case "not_found":
        return fail(reply, 404, "NOT_FOUND", message);
      case "locked_zone":
        return fail(reply, 409, "ZONE_LOCKED", message);
      case "invalid_place":
        return fail(reply, 409, "INVALID_PLACE", message);
      case "pot_already_broken":
        return fail(reply, 409, "POT_ALREADY_BROKEN", message);
      case "pot_cleaned":
        return fail(reply, 409, "POT_CLEANED", message);
      default:
        return fail(reply, 503, "UNAVAILABLE", message);
    }
  };

  app.get("/api/v1/pots", async (_request, reply) => {
    const result = yardPots.view();
    if (!result.ok) return failYardPot(reply, result.error, result.message);
    const response: YardPotsResponse = envelope({ pots: result.pots });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/pots/break", async (request, reply) => {
    const parsed = YardPotBreakInputSchema.safeParse(request.body);
    if (!parsed.success) {
      const unknownPot = parsed.error.issues.some(
        (issue) => issue.path[0] === "pot_id" && (issue.code === "invalid_enum_value" || issue.code === "invalid_type"),
      );
      if (unknownPot) {
        return fail(reply, 400, "UNKNOWN_POT", "That pot is not on the yard pot whitelist.", {
          issues: validationIssues(parsed.error),
        });
      }
      return fail(reply, 400, "VALIDATION_ERROR", "The pot action is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const world = engine.getNow(nowIso()).world;
    const worldMinute = (world.day - 1) * 1440 + world.minute;
    const target =
      parsed.data.action === "throw" && typeof parsed.data.x === "number" && typeof parsed.data.z === "number"
        ? { x: parsed.data.x, z: parsed.data.z }
        : undefined;
    const result = yardPots.breakPot(parsed.data.visitor_id, parsed.data.pot_id, parsed.data.action, worldMinute, target);
    if (!result.ok) return failYardPot(reply, result.error, result.message);
    hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    recordPropEvent("pot", result.pot.message ?? `A visitor broke ${result.pot.label}.`, {
      location: result.prop.location_id ?? result.pot.location_id,
      visitorId: parsed.data.visitor_id,
      meta: {
        pot_id: result.pot.id,
        action: parsed.data.action,
        shards: result.pot.shard_count,
        x: result.pot.x,
        z: result.pot.z,
      },
    });
    const response: YardPotBreakResponse = envelope({ pot: result.pot, pots: result.pots });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ------------------------------- Notebook -------------------------------- */

  const failNotebook = (reply: FastifyReply, error: NotebookError, message: string): FastifyReply => {
    if (error === "not_found") return fail(reply, 404, "NOT_FOUND", message);
    if (error === "locked_zone") return fail(reply, 409, "ZONE_LOCKED", message);
    return fail(reply, 503, "UNAVAILABLE", message);
  };

  const sendNotebookView = (reply: FastifyReply, result: NotebookViewResult) => {
    if (!result.ok) return failNotebook(reply, result.error, result.message);
    const response: NotebookResponse = envelope({ notebook: result.notebook });
    reply.header("Cache-Control", "no-store");
    return response;
  };

  app.get("/api/v1/notebook", async (_request, reply) => sendNotebookView(reply, notebook.view()));

  app.post("/api/v1/notebook/observe", async (request, reply) => {
    const parsed = MovedObserveInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The notebook check is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const result = notebook.observe(parsed.data.visitor_id);
    if (!result.ok) return failNotebook(reply, result.error, result.message);
    if (result.changed) {
      hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop: result.prop } });
    }
    if (result.note) {
      recordPropEvent("notebook", `A visitor added a notebook note: ${result.note.text}`, {
        location: result.prop.location_id ?? null,
        visitorId: parsed.data.visitor_id,
        meta: { note_id: result.note.id, note_kind: result.note.kind, prop_id: result.note.prop_id },
      });
    }
    const response: NotebookObserveResponse = envelope({
      observed: result.observed,
      changed: result.changed,
      note: result.note,
      notebook: result.notebook,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* --------------------------------- Care ---------------------------------- */

  const failCare = (reply: FastifyReply, error: CareError, message: string): FastifyReply => {
    switch (error) {
      case "not_found":
        return fail(reply, 404, "NOT_FOUND", message);
      case "locked_zone":
        return fail(reply, 409, "ZONE_LOCKED", message);
      case "water_empty":
        return fail(reply, 409, "WATER_EMPTY", message);
      case "trough_empty":
        return fail(reply, 409, "TROUGH_EMPTY", message);
      case "trough_full":
        return fail(reply, 409, "TROUGH_FULL", message);
      case "trough_already_empty":
        return fail(reply, 409, "TROUGH_ALREADY_EMPTY", message);
      case "pocket_empty":
        return fail(reply, 409, "POCKET_EMPTY", message);
      default:
        return fail(reply, 503, "UNAVAILABLE", message);
    }
  };

  const sendCareView = (reply: FastifyReply, result: CareViewResult) => {
    if (!result.ok) return failCare(reply, result.error, result.message);
    const response: CareResponse = envelope({ care: result.care });
    reply.header("Cache-Control", "no-store");
    return response;
  };

  const sendCareAction = (reply: FastifyReply, result: CareActionResult, eventText: string, visitorId: string) => {
    if (!result.ok) return failCare(reply, result.error, result.message);
    for (const prop of result.changed_props) {
      hub.broadcast({ type: "world_props_updated", at: nowIso(), data: { prop } });
    }
    recordPropEvent("care", eventText, {
      location: result.changed_props[0]?.location_id ?? null,
      visitorId,
      meta: { note: result.note },
    });
    const response: CareActionResponse = envelope({
      care: result.care,
      note: result.note,
      changed_props: result.changed_props,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  };

  app.get("/api/v1/care", async (_request, reply) => sendCareView(reply, care.view()));

  app.post("/api/v1/care/drink", async (request, reply) => {
    const parsed = CareDrinkInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The drink action is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    return sendCareAction(
      reply,
      care.drink(parsed.data.visitor_id, parsed.data.source),
      parsed.data.source === "butt"
        ? "A visitor brought Alder a drink from the Roost water butt."
        : "A visitor brought Alder a drink from the kitchen garden ditch.",
      parsed.data.visitor_id,
    );
  });

  app.post("/api/v1/care/eat", async (request, reply) => {
    const parsed = CareVisitorInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The eat action is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    return sendCareAction(
      reply,
      care.eat(parsed.data.visitor_id),
      "A visitor gave Alder a portion from the feed trough.",
      parsed.data.visitor_id,
    );
  });

  app.post("/api/v1/care/trough/empty", async (request, reply) => {
    const parsed = CareVisitorInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The trough empty action is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    return sendCareAction(
      reply,
      care.emptyTrough(parsed.data.visitor_id),
      "A visitor emptied the feed trough.",
      parsed.data.visitor_id,
    );
  });

  app.post("/api/v1/care/trough/fill", async (request, reply) => {
    const parsed = CareVisitorInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The trough fill action is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    return sendCareAction(
      reply,
      care.fillTrough(parsed.data.visitor_id),
      "A visitor filled the feed trough.",
      parsed.data.visitor_id,
    );
  });

  /* --------------------------- Visitor world point ------------------------- */

  app.post("/api/v1/interact/point", async (request, reply) => {
    const parsed = InteractPointInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The point is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const nowMs = deps.nowMs();
    const key = parsed.data.visitor_id
      ? `visitor:${parsed.data.visitor_id.toLowerCase()}`
      : `ip:${request.ip || request.socket.remoteAddress || "unknown"}`;
    const last = pointCooldowns.get(key);
    if (last !== undefined && nowMs - last < POINT_COOLDOWN_MS) {
      const retryAfterSec = Math.max(1, Math.ceil((last + POINT_COOLDOWN_MS - nowMs) / 1000));
      reply.header("Retry-After", String(retryAfterSec));
      return fail(reply, 429, "RATE_LIMITED", "Wait a moment before pointing again.", {
        retry_after_seconds: retryAfterSec,
      });
    }
    if (typeof engine.receiveVisitorPoint !== "function") {
      return fail(reply, 503, "UNAVAILABLE", "Pointing is temporarily unavailable.");
    }
    const result = engine.receiveVisitorPoint({
      x: parsed.data.x,
      z: parsed.data.z,
      visitor_id: parsed.data.visitor_id ?? null,
    });
    if (!result.ok) {
      if (result.error === "locked_zone") return fail(reply, 409, "ZONE_LOCKED", "That place is still closed.");
      if (result.error === "outside_bounds") {
        return fail(reply, 400, "VALIDATION_ERROR", "That point lies outside the Hollow.");
      }
      return fail(reply, 503, "UNAVAILABLE", "Pointing is temporarily unavailable.");
    }
    if (pointCooldowns.size > 5000) pointCooldowns.clear();
    pointCooldowns.set(key, nowMs);
    const at = nowIso();
    hub.broadcast({
      type: "visitor_point",
      at,
      data: {
        x: parsed.data.x,
        z: parsed.data.z,
        visitor_id: parsed.data.visitor_id ?? null,
        text: result.text ?? null,
        place: result.place ?? null,
      },
    });
    const response = envelope({
      point: { x: parsed.data.x, z: parsed.data.z },
      text: result.text ?? "",
      place: result.place ?? null,
      cooldown_ms: POINT_COOLDOWN_MS,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ------------------------------- World layout ---------------------------- */

  app.get("/api/v1/world/layout", async (_request, reply) => {
    const layout = buildWorldLayout(config);
    const response: WorldLayoutResponse = envelope(layout);
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.get("/api/v1/world/art-wall", async (_request, reply) => {
    const items = store
      .listArtifacts({ kind: "drawing", limit: 500 })
      .filter((artifact): artifact is WallArtEntry => typeof artifact.wall_slot === "number")
      .sort((a, b) => a.wall_slot - b.wall_slot)
      .slice(0, WALL_ART_CAPACITY);
    const response: WallArtResponse = envelope({ items, capacity: WALL_ART_CAPACITY });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* --------------------------------- TRELLIS ------------------------------- */

  app.get("/api/v1/trellis/jobs/next", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const rawQuery = (request.query ?? {}) as Record<string, unknown>;
    const normalizedQuery: Record<string, unknown> = {};
    for (const key of Object.keys(rawQuery)) {
      const value = rawQuery[key];
      if (value === undefined || value === "") continue;
      normalizedQuery[key] = value;
    }
    const parsed = TrellisJobNextQuerySchema.safeParse(normalizedQuery);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The query is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const headerWorker = request.headers["x-worker-id"];
    const fallbackWorker =
      typeof headerWorker === "string" && headerWorker.trim() ? headerWorker.trim().slice(0, 80) : "trellis-worker";
    const workerId = parsed.data.worker_id ?? fallbackWorker;
    const job = inventory.claimNextJob(workerId);
    const response: TrellisJobNextResponse = envelope({ job });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.get("/api/v1/trellis/jobs", async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const rawQuery = (request.query ?? {}) as Record<string, unknown>;
    const statusRaw = typeof rawQuery.status === "string" ? rawQuery.status.trim() : "";
    const status = ["queued", "claimed", "processing", "completed", "failed"].includes(statusRaw) ? statusRaw : undefined;
    const limitRaw = typeof rawQuery.limit === "string" ? Number(rawQuery.limit) : 50;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, Math.floor(limitRaw))) : 50;
    const jobs = inventory.listJobs({ status, limit });
    const response: TrellisJobsResponse = envelope({ jobs, counts: inventory.jobCounts() });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  app.post("/api/v1/trellis/jobs/:id/complete", { bodyLimit: 64 * 1024 * 1024 }, async (request, reply) => {
    if (!requireWorker(request, reply)) return reply;
    const params = request.params as { id?: string };
    const id = parsePositiveId(params.id);
    if (id === null) return fail(reply, 400, "VALIDATION_ERROR", "id moet een positief geheel getal zijn.");
    const parsed = TrellisJobCompleteInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return fail(reply, 400, "VALIDATION_ERROR", "The TRELLIS completion payload is not valid.", {
        issues: validationIssues(parsed.error),
      });
    }
    const job = inventory.getJobById(id);
    if (!job) return fail(reply, 404, "NOT_FOUND", "TRELLIS job not found.");
    if (job.target_type !== "item") {
      return fail(reply, 400, "UNSUPPORTED_TARGET", "Only item jobs can be completed through this endpoint.");
    }
    if (job.status !== "claimed" && job.status !== "processing") {
      return fail(reply, 409, "JOB_NOT_CLAIMED", "This job is not claimed by a worker.");
    }
    if (job.claimed_by && job.claimed_by !== parsed.data.worker_id) {
      return fail(reply, 409, "JOB_CLAIMED_BY_OTHER", "This job was claimed by another worker.");
    }
    const at = nowIso();
    if (parsed.data.status === "failed") {
      const result = inventory.failJob(job, {
        error_msg: parsed.data.error_msg ?? "TRELLIS worker reported a failure.",
        worker_id: parsed.data.worker_id,
        nowIso: at,
      });
      if (!result) return fail(reply, 503, "UNAVAILABLE", "The job could not be updated.");
      hub.broadcast({
        type: "item_asset_ready",
        at,
        data: {
          item_slug: job.target_slug,
          target_type: "item",
          model_glb_url: result.catalog_item?.model_glb_url ?? null,
          photo_url: result.catalog_item?.photo_url ?? null,
          asset_status: result.catalog_item?.asset_status ?? "failed",
        },
      });
      const response: TrellisJobCompleteResponse = envelope({
        job: result.job,
        catalog_item: result.catalog_item,
      });
      reply.header("Cache-Control", "no-store");
      return response;
    }
    const result = inventory.completeJobWithFiles(job, {
      glb_base64: parsed.data.glb_base64 ?? "",
      photo_base64: parsed.data.photo_base64 ?? "",
      photo_mime: parsed.data.photo_mime,
      nowIso: at,
      worker_id: parsed.data.worker_id,
    });
    if ("error" in result) {
      if (result.error === "UNAVAILABLE") return fail(reply, 503, "UNAVAILABLE", "TRELLIS jobs are unavailable.");
      if (result.error === "WRITE_FAILED") {
        return fail(reply, 500, "WRITE_FAILED", "The uploaded asset files could not be written.");
      }
      return fail(reply, 400, "INVALID_ASSET", "The uploaded base64 asset is not valid.", {
        reason: result.error,
      });
    }
    hub.broadcast({
      type: "item_asset_ready",
      at,
      data: {
        item_slug: job.target_slug,
        target_type: "item",
        model_glb_url: result.catalog_item?.model_glb_url ?? null,
        photo_url: result.catalog_item?.photo_url ?? null,
        asset_status: result.catalog_item?.asset_status ?? "ready",
      },
    });
    const response: TrellisJobCompleteResponse = envelope({
      job: result.job,
      catalog_item: result.catalog_item,
    });
    reply.header("Cache-Control", "no-store");
    return response;
  });

  /* ------------------------- Offering likes (additive) --------------------- */

  app.post("/api/v1/shrine/offerings/:id/like", async (request, reply) => {
    const params = request.params as { id?: string };
    const id = parsePositiveId(params.id);
    if (id === null) return fail(reply, 400, "VALIDATION_ERROR", "id moet een positief geheel getal zijn.");
    const likes = repository.incrementOfferingLike(id);
    if (likes === null) return fail(reply, 404, "NOT_FOUND", "Offering niet gevonden.");
    reply.header("Cache-Control", "no-store");
    return envelope({ offering_id: id, like_count: likes });
  });

  // Houd de canonieke locatie-helper in gebruik voor toekomstige toast-labels.
  void canonicalLocationId;
}
