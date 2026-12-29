import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  NEST_GIFTS,
  NEST_ID,
  NEST_POTS,
  NestGiftActionInputSchema,
  NestGiftDefSchema,
  NestPotCleanInputSchema,
  NestPotDefSchema,
  NestPotPlaceInputSchema,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import { NestService } from "../src/sim/NestService";

const T0 = Date.UTC(2026, 11, 29, 10, 0, 0);
const NOW_ISO = "2026-12-29T10:00:00.000Z";
const tmpDirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    try {
      await cleanups.pop()?.();
    } catch {
      // best effort
    }
  }
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeConfig(): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-nest-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "nest.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
      TRELLIS_WORKER_TOKEN: "test-worker-token",
    },
  });
}

function setup() {
  const config = makeConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const inventory = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => NOW_ISO,
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
  });
  inventory.ensureSeedCatalog(1, NOW_ISO);
  const repository = new V21Repository(store);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 42 });
  const clock = { now: T0 };
  const props = new WorldPropsState(store, config, { nowMs: () => clock.now });
  const nest = new NestService(props, { nowMs: () => clock.now });
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, nest, clock };
}

function makeApp(h: ReturnType<typeof setup>): { app: FastifyInstance; events: RealtimeEvent[] } {
  const events: RealtimeEvent[] = [];
  const app = Fastify({ logger: false });
  registerV21Routes(app, {
    config: h.config,
    store: h.store,
    engine: h.engine,
    hub: { broadcast: (event: RealtimeEvent) => events.push(event) } as unknown as V21RouteDeps["hub"],
    inventory: h.inventory,
    repository: h.repository,
    envelope: (payload) => ({ v: 1 as const, at: NOW_ISO, ...payload }),
    fail: (reply, status, code, message, extra) => reply.code(status).send({ error: { code, message, ...extra } }),
    nowIso: () => NOW_ISO,
    limiter: { check: () => ({ allowed: true, retryAfterSec: 0 }) },
    nowMs: () => h.clock.now,
  });
  cleanups.push(() => app.close());
  return { app, events };
}

function json(response: { body: string }): any {
  return JSON.parse(response.body);
}

describe("Golf 6 — gifts, pots and favorite in the Roost nest", () => {
  it("validates gift and pot whitelists and strict inputs with Zod", () => {
    expect(NEST_GIFTS.map((gift) => gift.id)).toEqual(["gift:roost:bell", "gift:roost:leaf", "gift:roost:tin"]);
    expect(NEST_POTS.map((pot) => pot.id)).toEqual(["pot:roost:clay", "pot:roost:glazed"]);
    expect(NEST_GIFTS.every((gift) => NestGiftDefSchema.safeParse(gift).success)).toBe(true);
    expect(NEST_POTS.every((pot) => NestPotDefSchema.safeParse(pot).success)).toBe(true);
    expect(NEST_GIFTS.every((gift) => gift.approved.x !== gift.waiting.x || gift.approved.z !== gift.waiting.z)).toBe(true);

    expect(NestGiftActionInputSchema.safeParse({ visitor_id: "Rook", gift_id: "gift:roost:bell" }).success).toBe(true);
    expect(NestGiftActionInputSchema.safeParse({ visitor_id: "Rook", gift_id: "gift:roost:banana" }).success).toBe(false);
    expect(
      NestGiftActionInputSchema.safeParse({ visitor_id: "Rook", gift_id: "gift:roost:bell", extra: true }).success,
    ).toBe(false);
    expect(NestGiftActionInputSchema.safeParse({ visitor_id: "", gift_id: "gift:roost:bell" }).success).toBe(false);
    expect(NestPotPlaceInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:roost:clay", x: 1, z: -29 }).success).toBe(
      true,
    );
    expect(
      NestPotPlaceInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:roost:bad", x: 1, z: -29 }).success,
    ).toBe(false);
    expect(
      NestPotPlaceInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:roost:clay", x: 1e9, z: -29 }).success,
    ).toBe(false);
    expect(
      NestPotPlaceInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:roost:clay", x: 1, z: Number.NaN }).success,
    ).toBe(false);
    expect(NestPotCleanInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:roost:clay" }).success).toBe(true);
    expect(NestPotCleanInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:roost:clay", x: 1 }).success).toBe(false);
  });

  it("seeds the nest, gifts and pots on world_props_state", () => {
    const h = setup();
    const nestRow = h.props.get(NEST_ID);
    expect(nestRow?.kind).toBe("nest");
    expect(nestRow?.state).toMatchObject({ x: 0, z: -29.4, favorite: null });
    expect(h.props.get("gift:roost:bell")?.kind).toBe("gift");
    expect(h.props.get("pot:roost:clay")?.kind).toBe("pot");

    const view = h.nest.view();
    expect(view.ok).toBe(true);
    if (!view.ok) return;
    expect(view.nest).toMatchObject({
      prop_id: NEST_ID,
      label: "Roost nest",
      favorite: null,
      counts: { waiting: 3, approved: 0, tossed: 0, intact: 2, broken: 0, cleaned: 0, shards_remaining: 0 },
    });
    expect(view.nest.gifts.map((gift) => [gift.id, gift.status, gift.inspected, gift.visible, gift.x, gift.z])).toEqual([
      ["gift:roost:bell", "waiting", false, true, -1.4, -29.2],
      ["gift:roost:leaf", "waiting", false, true, 0, -28.7],
      ["gift:roost:tin", "waiting", false, true, 1.4, -29.2],
    ]);
    expect(view.nest.pots.map((pot) => [pot.id, pot.status, pot.shard_count])).toEqual([
      ["pot:roost:clay", "intact", 0],
      ["pot:roost:glazed", "intact", 0],
    ]);
  });

  it("inspects, approves for a fixed spot, picks and updates the favorite and obsession", () => {
    const h = setup();
    expect(h.nest.approveGift("Rook", "gift:roost:bell")).toMatchObject({ ok: false, error: "gift_not_inspected" });
    expect(h.nest.tossGift("Rook", "gift:roost:bell")).toMatchObject({ ok: false, error: "gift_not_inspected" });
    expect(h.nest.pickGift("Rook", "gift:roost:bell")).toMatchObject({ ok: false, error: "gift_not_approved" });

    const inspected = h.nest.inspectGift("Rook", "gift:roost:bell");
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;
    expect(inspected.gift).toMatchObject({
      status: "waiting",
      inspected: true,
      inspected_by: "Rook",
      inspected_at: NOW_ISO,
      visible: true,
    });
    expect(inspected.gift.message).toContain("Alder inspected Little brass bell");
    expect(h.props.get("gift:roost:bell")?.state).toMatchObject({ inspected: true, inspected_by: "Rook" });

    const approved = h.nest.approveGift("Rook", "gift:roost:bell");
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;
    expect(approved.gift).toMatchObject({
      status: "approved",
      visible: true,
      x: 2.2,
      z: -28.9,
      decided_by: "Rook",
      decided_at: NOW_ISO,
      pick_count: 1,
    });
    expect(approved.nest.favorite).toMatchObject({
      gift_id: "gift:roost:bell",
      slug: "bell",
      label: "Little brass bell",
      pick_count: 1,
    });
    expect(approved.nest.favorite?.line).toContain("Alder keeps reaching for the Little brass bell");
    expect(approved.nest.favorite?.obsession).toContain("turns the Little brass bell over");
    expect(h.props.get("gift:roost:bell")?.state).toMatchObject({ status: "approved", x: 2.2, z: -28.9 });
    expect(h.props.get(NEST_ID)?.state.favorite).toMatchObject({ gift_id: "gift:roost:bell", pick_count: 1 });

    expect(h.nest.inspectGift("Rook", "gift:roost:bell")).toMatchObject({ ok: false, error: "gift_already_approved" });
    expect(h.nest.approveGift("Rook", "gift:roost:bell")).toMatchObject({ ok: false, error: "gift_already_approved" });
    expect(h.nest.tossGift("Rook", "gift:roost:bell")).toMatchObject({ ok: false, error: "gift_already_approved" });

    const picked = h.nest.pickGift("Rook", "gift:roost:bell");
    expect(picked.ok).toBe(true);
    if (!picked.ok) return;
    expect(picked.gift.pick_count).toBe(2);
    expect(picked.nest.favorite).toMatchObject({ gift_id: "gift:roost:bell", pick_count: 2 });
    expect(picked.gift.message).toContain("Alder picked up Little brass bell again");

    // A second approved gift becomes the favorite after picking it more often.
    expect(h.nest.inspectGift("Rook", "gift:roost:leaf").ok).toBe(true);
    const approvedLeaf = h.nest.approveGift("Rook", "gift:roost:leaf");
    expect(approvedLeaf.ok).toBe(true);
    if (!approvedLeaf.ok) return;
    expect(approvedLeaf.gift).toMatchObject({ status: "approved", x: 2.8, z: -29.2 });
    expect(approvedLeaf.nest.favorite?.gift_id).toBe("gift:roost:bell");
    const pickedLeaf1 = h.nest.pickGift("Rook", "gift:roost:leaf");
    const pickedLeaf2 = h.nest.pickGift("Rook", "gift:roost:leaf");
    expect(pickedLeaf1.ok && pickedLeaf2.ok).toBe(true);
    if (!pickedLeaf2.ok) return;
    expect(pickedLeaf2.gift.pick_count).toBe(3);
    expect(pickedLeaf2.nest.favorite).toMatchObject({ gift_id: "gift:roost:leaf", pick_count: 3 });
  });

  it("tosses an inspected gift out of the nest and keeps it gone", () => {
    const h = setup();
    expect(h.nest.inspectGift("Rook", "gift:roost:tin").ok).toBe(true);
    const tossed = h.nest.tossGift("Rook", "gift:roost:tin");
    expect(tossed.ok).toBe(true);
    if (!tossed.ok) return;
    expect(tossed.gift).toMatchObject({
      status: "tossed",
      visible: false,
      pick_count: 0,
      decided_by: "Rook",
      decided_at: NOW_ISO,
    });
    expect(tossed.gift.message).toContain("cannot be picked up again");
    expect(tossed.nest.counts).toMatchObject({ waiting: 2, tossed: 1, approved: 0 });
    expect(tossed.nest.favorite).toBeNull();
    expect(h.props.get("gift:roost:tin")?.state).toMatchObject({ status: "tossed" });

    expect(h.nest.inspectGift("Rook", "gift:roost:tin")).toMatchObject({ ok: false, error: "gift_tossed" });
    expect(h.nest.approveGift("Rook", "gift:roost:tin")).toMatchObject({ ok: false, error: "gift_tossed" });
    expect(h.nest.tossGift("Rook", "gift:roost:tin")).toMatchObject({ ok: false, error: "gift_tossed" });
    expect(h.nest.pickGift("Rook", "gift:roost:tin")).toMatchObject({ ok: false, error: "gift_tossed" });
  });

  it("breaks a pot on placing, keeps shards and cleans them up", () => {
    const h = setup();
    expect(h.nest.cleanPot("Rook", "pot:roost:clay")).toMatchObject({ ok: false, error: "pot_not_broken" });
    expect(h.nest.placePot("Rook", "pot:roost:clay", 9999, 9999)).toMatchObject({ ok: false, error: "invalid_place" });
    const before = h.props.get("pot:roost:clay")?.state;
    expect(before).toMatchObject({ status: "intact", x: -1.9, z: -28.3 });

    const placed = h.nest.placePot("Rook", "pot:roost:clay", 0.6, -29.6);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.pot).toMatchObject({
      status: "broken",
      visible: true,
      x: 0.6,
      z: -29.6,
      shard_count: 3,
      placed_by: "Rook",
      placed_at: NOW_ISO,
    });
    expect(placed.nest.counts).toMatchObject({ intact: 1, broken: 1, shards_remaining: 3 });
    expect(placed.nest.pots.find((pot) => pot.id === "pot:roost:clay")).toMatchObject({
      status: "broken",
      shard_count: 3,
      x: 0.6,
      z: -29.6,
    });

    expect(h.nest.placePot("Rook", "pot:roost:clay", 0.6, -29.6)).toMatchObject({ ok: false, error: "pot_not_intact" });
    const cleaned = h.nest.cleanPot("Rook", "pot:roost:clay");
    expect(cleaned.ok).toBe(true);
    if (!cleaned.ok) return;
    expect(cleaned.pot).toMatchObject({
      status: "cleaned",
      visible: false,
      shard_count: 0,
      cleaned_by: "Rook",
      cleaned_at: NOW_ISO,
    });
    expect(cleaned.nest.counts).toMatchObject({ intact: 1, broken: 0, cleaned: 1, shards_remaining: 0 });
    expect(h.props.get("pot:roost:clay")?.state).toMatchObject({ status: "cleaned", x: 0.6, z: -29.6, shard_count: 0 });

    expect(h.nest.cleanPot("Rook", "pot:roost:clay")).toMatchObject({ ok: false, error: "pot_cleaned" });
    expect(h.nest.placePot("Rook", "pot:roost:clay", 0.6, -29.6)).toMatchObject({ ok: false, error: "pot_cleaned" });
  });

  it("serves nest routes with envelopes, broadcasts and error codes", async () => {
    const h = setup();
    const { app, events } = makeApp(h);

    const initial = await app.inject({ method: "GET", url: "/api/v1/nest" });
    expect(initial.statusCode).toBe(200);
    expect(json(initial).nest).toMatchObject({ prop_id: NEST_ID, counts: { waiting: 3, intact: 2 } });
    expect(json(initial).nest.gifts).toHaveLength(3);
    expect(json(initial).nest.pots).toHaveLength(2);

    const unknownGift = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/inspect",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:nope" },
    });
    expect(unknownGift.statusCode).toBe(400);
    expect(json(unknownGift).error.code).toBe("UNKNOWN_NEST_GIFT");
    const invalidGift = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/inspect",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:bell", extra: true },
    });
    expect(invalidGift.statusCode).toBe(400);
    expect(json(invalidGift).error.code).toBe("VALIDATION_ERROR");
    const earlyApprove = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/approve",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:tin" },
    });
    expect(earlyApprove.statusCode).toBe(409);
    expect(json(earlyApprove).error.code).toBe("GIFT_NOT_INSPECTED");

    const inspect = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/inspect",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:bell" },
    });
    expect(inspect.statusCode).toBe(200);
    expect(json(inspect).gift).toMatchObject({ id: "gift:roost:bell", inspected: true, status: "waiting" });
    const approve = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/approve",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:bell" },
    });
    expect(approve.statusCode).toBe(200);
    expect(json(approve).gift).toMatchObject({ status: "approved", x: 2.2, z: -28.9, visible: true });
    expect(json(approve).nest.favorite).toMatchObject({ gift_id: "gift:roost:bell" });
    const pick = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/pick",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:bell" },
    });
    expect(pick.statusCode).toBe(200);
    expect(json(pick).gift.pick_count).toBe(2);
    expect(json(pick).nest.favorite.pick_count).toBe(2);
    const approveAgain = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/approve",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:bell" },
    });
    expect(approveAgain.statusCode).toBe(409);
    expect(json(approveAgain).error.code).toBe("GIFT_ALREADY_APPROVED");

    const inspectLeaf = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/inspect",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:leaf" },
    });
    expect(inspectLeaf.statusCode).toBe(200);
    const tossLeaf = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/toss",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:leaf" },
    });
    expect(tossLeaf.statusCode).toBe(200);
    expect(json(tossLeaf).gift).toMatchObject({ status: "tossed", visible: false });
    expect(json(tossLeaf).gift.message).toContain("gone");
    const pickTossed = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/pick",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:leaf" },
    });
    expect(pickTossed.statusCode).toBe(409);
    expect(json(pickTossed).error.code).toBe("GIFT_TOSSED");
    const pickWaiting = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/pick",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:tin" },
    });
    expect(pickWaiting.statusCode).toBe(409);
    expect(json(pickWaiting).error.code).toBe("GIFT_NOT_APPROVED");

    const unknownPot = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/place",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:banana", x: 0.6, z: -29.6 },
    });
    expect(unknownPot.statusCode).toBe(400);
    expect(json(unknownPot).error.code).toBe("UNKNOWN_NEST_POT");
    const invalidPlace = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/place",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:clay", x: 500, z: 500 },
    });
    expect(invalidPlace.statusCode).toBe(409);
    expect(json(invalidPlace).error.code).toBe("INVALID_PLACE");
    const place = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/place",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:clay", x: 0.6, z: -29.6 },
    });
    expect(place.statusCode).toBe(200);
    expect(json(place).pot).toMatchObject({ status: "broken", shard_count: 3, x: 0.6, z: -29.6 });
    expect(json(place).nest.counts).toMatchObject({ broken: 1, shards_remaining: 3 });
    const placeAgain = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/place",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:clay", x: 0.6, z: -29.6 },
    });
    expect(placeAgain.statusCode).toBe(409);
    expect(json(placeAgain).error.code).toBe("POT_NOT_INTACT");
    const cleanIntact = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/clean",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:glazed" },
    });
    expect(cleanIntact.statusCode).toBe(409);
    expect(json(cleanIntact).error.code).toBe("POT_NOT_BROKEN");
    const clean = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/clean",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:clay" },
    });
    expect(clean.statusCode).toBe(200);
    expect(json(clean).pot).toMatchObject({ status: "cleaned", visible: false, shard_count: 0 });
    const cleanAgain = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/clean",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:clay" },
    });
    expect(cleanAgain.statusCode).toBe(409);
    expect(json(cleanAgain).error.code).toBe("POT_CLEANED");

    expect(events.length).toBeGreaterThanOrEqual(7);
    expect(events.every((event) => event.type === "world_props_updated")).toBe(true);

    const finalView = await app.inject({ method: "GET", url: "/api/v1/nest" });
    expect(json(finalView).nest.counts).toMatchObject({
      waiting: 1,
      approved: 1,
      tossed: 1,
      intact: 1,
      broken: 0,
      cleaned: 1,
      shards_remaining: 0,
    });
    expect(json(finalView).nest.favorite).toMatchObject({ gift_id: "gift:roost:bell", pick_count: 2 });
  });
});
