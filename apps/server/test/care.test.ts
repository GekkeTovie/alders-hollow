import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  CARE_DRINK_RESTORE,
  CARE_EAT_RESTORE,
  CARE_ID,
  CARE_SLOW_THRESHOLD,
  CARE_WARN_THRESHOLD,
  CareDrinkInputSchema,
  CareStoredStateSchema,
  CareVisitorInputSchema,
  HUNGER_RISE_PER_SEC,
  POCKET_INITIAL_FEED,
  THIRST_RISE_PER_SEC,
  TROUGH_CAPACITY,
  TROUGH_ID,
  TROUGH_INITIAL_FEED,
  TroughStoredStateSchema,
  WATER_BUTT_COST,
  WATER_BUTT_ID,
  WATER_DITCH_COST,
  WATER_DITCH_ID,
  advanceCareMeters,
  careEffects,
  careWarning,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import { CareService } from "../src/sim/CareService";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-care-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "care.db"),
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
  const clock = { now: T0 };
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 42 });
  const props = new WorldPropsState(store, config, { nowMs: () => clock.now });
  const care = new CareService(props, { nowMs: () => clock.now });
  // The engine seeds its own props with the real clock; stamp care at the fake test clock.
  props.setCareState(
    CARE_ID,
    { thirst: 0.12, hunger: 0.15, last_tick_at: new Date(T0).toISOString(), last_drink_at: null, last_eat_at: null },
    { actor: "seed" },
  );
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, care, clock };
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

describe("Golf 8 — Alder's thirst, hunger, water and feed trough", () => {
  it("validates care inputs and stored states with strict Zod schemas", () => {
    expect(CareDrinkInputSchema.safeParse({ visitor_id: "Rook", source: "butt" }).success).toBe(true);
    expect(CareDrinkInputSchema.safeParse({ visitor_id: "Rook", source: "ditch" }).success).toBe(true);
    expect(CareDrinkInputSchema.safeParse({ visitor_id: "Rook", source: "pond" }).success).toBe(false);
    expect(CareDrinkInputSchema.safeParse({ visitor_id: "Rook", source: "butt", extra: true }).success).toBe(false);
    expect(CareVisitorInputSchema.safeParse({ visitor_id: "Rook" }).success).toBe(true);
    expect(CareVisitorInputSchema.safeParse({ visitor_id: "Rook", extra: 1 }).success).toBe(false);
    expect(CareVisitorInputSchema.safeParse({}).success).toBe(false);
    expect(CareStoredStateSchema.safeParse({ thirst: 0.2, hunger: 0.3, last_tick_at: NOW_ISO, last_drink_at: null, last_eat_at: null }).success).toBe(true);
    expect(CareStoredStateSchema.safeParse({ thirst: 1.2, hunger: 0.3, last_tick_at: NOW_ISO, last_drink_at: null, last_eat_at: null }).success).toBe(false);
    expect(TroughStoredStateSchema.safeParse({ feed: 2, capacity: 4, pocket_feed: 3, last_filled_at: null, last_emptied_at: null }).success).toBe(true);
    expect(TroughStoredStateSchema.safeParse({ feed: 5, capacity: 4, pocket_feed: 3, last_filled_at: null, last_emptied_at: null }).success).toBe(false);
    expect(TroughStoredStateSchema.safeParse({ feed: 1.5, capacity: 4, pocket_feed: 3, last_filled_at: null, last_emptied_at: null }).success).toBe(false);
  });

  it("raises thirst and hunger slowly, warns at the threshold and only slows Alder", () => {
    const raised = advanceCareMeters(0.2, 0.3, 600);
    expect(raised.thirst).toBeCloseTo(0.2 + THIRST_RISE_PER_SEC * 600, 5);
    expect(raised.hunger).toBeCloseTo(0.3 + HUNGER_RISE_PER_SEC * 600, 5);
    expect(advanceCareMeters(0.2, 0.3, 60).thirst).toBeLessThan(0.25);
    expect(advanceCareMeters(1, 1, 99999)).toEqual({ thirst: 1, hunger: 1 });
    expect(CARE_WARN_THRESHOLD).toBe(0.7);
    expect(CARE_SLOW_THRESHOLD).toBe(0.5);

    expect(careWarning(0.2, 0.3)).toEqual({ active: false, kind: null, message: null });
    expect(careWarning(0.71, 0.2)).toMatchObject({ active: true, kind: "thirst" });
    expect(careWarning(0.2, 0.71)).toMatchObject({ active: true, kind: "hunger" });
    expect(careWarning(0.8, 0.8)).toMatchObject({ active: true, kind: "both" });
    expect(careWarning(0.8, 0.8).message).toContain("thirsty and hungry");

    expect(careEffects(0.2, 0.3)).toMatchObject({ quiet: false, movement_scale: 1, pace_scale: 1, label: "Steady" });
    const slowed = careEffects(0.75, 0.2);
    expect(slowed.quiet).toBe(true);
    expect(slowed.movement_scale).toBeLessThan(1);
    expect(slowed.movement_scale).toBeGreaterThanOrEqual(0.55);
    expect(slowed.pace_scale).toBeGreaterThan(1);
    const max = careEffects(1, 1);
    expect(max.movement_scale).toBe(0.55);
    expect(max.pace_scale).toBe(1.6);
    expect(max.label).not.toMatch(/sick|dead|death|ill/i);
  });

  it("seeds care, water butt, ditch and trough on world_props_state", () => {
    const h = setup();
    const careRow = h.props.get(CARE_ID);
    expect(careRow?.kind).toBe("care");
    expect(careRow?.state).toMatchObject({ thirst: 0.12, hunger: 0.15, last_drink_at: null, last_eat_at: null });
    expect(h.props.get(WATER_BUTT_ID)).toMatchObject({ kind: "water", state: { level: 1 } });
    expect(h.props.get(WATER_DITCH_ID)).toMatchObject({ kind: "water", state: { level: 1 } });
    expect(h.props.get(TROUGH_ID)).toMatchObject({
      kind: "trough",
      state: { feed: TROUGH_INITIAL_FEED, capacity: TROUGH_CAPACITY, pocket_feed: POCKET_INITIAL_FEED },
    });

    const view = h.care.view();
    expect(view.ok).toBe(true);
    if (!view.ok) return;
    expect(view.care).toMatchObject({
      prop_id: CARE_ID,
      label: "Alder's thirst and hunger",
      thresholds: { warn: CARE_WARN_THRESHOLD, slow: CARE_SLOW_THRESHOLD },
      warning: { active: false, kind: null, message: null },
      effects: { quiet: false, movement_scale: 1, pace_scale: 1 },
      trough: { prop_id: TROUGH_ID, feed: TROUGH_INITIAL_FEED, capacity: TROUGH_CAPACITY, pocket_feed: POCKET_INITIAL_FEED },
    });
    expect(view.care.waters.map((water) => [water.prop_id, water.source, water.level])).toEqual([
      [WATER_BUTT_ID, "butt", 1],
      [WATER_DITCH_ID, "ditch", 1],
    ]);

    // Passive rise happens on view and is persisted back to world_props_state.
    h.clock.now = T0 + 600_000;
    const later = h.care.view();
    expect(later.ok).toBe(true);
    if (!later.ok) return;
    expect(later.care.thirst).toBeCloseTo(0.12 + 600 / 3600, 2);
    expect(later.care.hunger).toBeCloseTo(0.15 + 600 / 5400, 2);
    expect(h.props.get(CARE_ID)?.state.last_tick_at).toBe(new Date(T0 + 600_000).toISOString());
  });

  it("drinks from the water butt or ditch, lowering thirst and the water level", () => {
    const h = setup();
    h.props.setCareState(
      CARE_ID,
      { thirst: 0.9, hunger: 0.2, last_tick_at: new Date(T0).toISOString(), last_drink_at: null, last_eat_at: null },
      { actor: "Rook" },
    );

    const butt = h.care.drink("Rook", "butt");
    expect(butt.ok).toBe(true);
    if (!butt.ok) return;
    expect(butt.care.thirst).toBeCloseTo(0.9 - CARE_DRINK_RESTORE, 2);
    expect(butt.note).toBe("Alder drank from the Roost water butt. Thirst eased to 45%.");
    expect(butt.care.waters.find((water) => water.source === "butt")?.level).toBeCloseTo(1 - WATER_BUTT_COST, 2);
    expect(butt.changed_props.map((prop) => prop.id).sort()).toEqual([CARE_ID, WATER_BUTT_ID].sort());
    expect(h.props.get(CARE_ID)?.state).toMatchObject({ last_drink_at: NOW_ISO });
    expect(h.props.get(WATER_BUTT_ID)?.state.level).toBeCloseTo(1 - WATER_BUTT_COST, 3);

    const ditch = h.care.drink("Rook", "ditch");
    expect(ditch.ok).toBe(true);
    if (!ditch.ok) return;
    expect(ditch.care.thirst).toBe(0);
    expect(ditch.note).toContain("kitchen garden ditch");
    expect(ditch.care.waters.find((water) => water.source === "ditch")?.level).toBeCloseTo(1 - WATER_DITCH_COST, 2);

    // An empty source refuses with water_empty.
    expect(h.props.update(WATER_BUTT_ID, { level: 0.02 }, { actor: "Rook" }).ok).toBe(true);
    const empty = h.care.drink("Rook", "butt");
    expect(empty).toMatchObject({ ok: false, error: "water_empty" });
  });

  it("eats from the trough, empties it and refills it from Alder's pocket", () => {
    const h = setup();
    h.props.setCareState(
      CARE_ID,
      { thirst: 0.2, hunger: 0.85, last_tick_at: new Date(T0).toISOString(), last_drink_at: null, last_eat_at: null },
      { actor: "Rook" },
    );

    const ate = h.care.eat("Rook");
    expect(ate.ok).toBe(true);
    if (!ate.ok) return;
    expect(ate.care.hunger).toBeCloseTo(0.85 - CARE_EAT_RESTORE, 2);
    expect(ate.care.trough.feed).toBe(TROUGH_INITIAL_FEED - 1);
    expect(ate.note).toBe("Alder ate from the feed trough. Hunger eased to 40%.");
    expect(ate.changed_props.map((prop) => prop.id).sort()).toEqual([CARE_ID, TROUGH_ID].sort());

    const emptied = h.care.emptyTrough("Rook");
    expect(emptied.ok).toBe(true);
    if (!emptied.ok) return;
    expect(emptied.care.trough).toMatchObject({ feed: 0, pocket_feed: POCKET_INITIAL_FEED });
    expect(h.props.get(TROUGH_ID)?.state).toMatchObject({ feed: 0, last_emptied_at: NOW_ISO });
    expect(h.care.emptyTrough("Rook")).toMatchObject({ ok: false, error: "trough_already_empty" });
    expect(h.care.eat("Rook")).toMatchObject({ ok: false, error: "trough_empty" });

    const filled = h.care.fillTrough("Rook");
    expect(filled.ok).toBe(true);
    if (!filled.ok) return;
    expect(filled.care.trough).toMatchObject({ feed: 1, pocket_feed: POCKET_INITIAL_FEED - 1 });
    expect(filled.note).toContain("2 left in his pocket");

    // Fill to capacity then refuse further filling (pocket has 2 left, trough needs 3 to be full).
    expect(h.props.setTroughState(TROUGH_ID, { feed: 1, capacity: TROUGH_CAPACITY, pocket_feed: 3, last_filled_at: null, last_emptied_at: null }, { actor: "Rook" }).ok).toBe(true);
    expect(h.care.fillTrough("Rook").ok).toBe(true);
    expect(h.care.fillTrough("Rook").ok).toBe(true);
    expect(h.care.fillTrough("Rook").ok).toBe(true);
    expect(h.care.fillTrough("Rook")).toMatchObject({ ok: false, error: "trough_full" });

    // Empty pocket refuses filling an empty trough.
    expect(h.props.setTroughState(TROUGH_ID, { feed: 0, capacity: TROUGH_CAPACITY, pocket_feed: 0, last_filled_at: null, last_emptied_at: null }, { actor: "Rook" }).ok).toBe(true);
    expect(h.care.fillTrough("Rook")).toMatchObject({ ok: false, error: "pocket_empty" });
  });

  it("slows engine walking and action pace above the slow threshold, never sick or dead", () => {
    const h = setup();
    const internals = h.engine as unknown as {
      walkSpeedUnitsPerSec: () => number;
      careEffectScales: () => { movement: number; pace: number };
    };
    const baseline = internals.walkSpeedUnitsPerSec();
    expect(internals.careEffectScales()).toEqual({ movement: 1, pace: 1 });

    h.props.setCareState(
      CARE_ID,
      { thirst: 0.95, hunger: 0.95, last_tick_at: new Date(T0).toISOString(), last_drink_at: null, last_eat_at: null },
      { actor: "Rook" },
    );
    const slowed = internals.walkSpeedUnitsPerSec();
    expect(slowed).toBeLessThan(baseline);
    expect(internals.careEffectScales().movement).toBeLessThanOrEqual(0.6);
    expect(internals.careEffectScales().pace).toBeGreaterThan(1.5);
    const care = h.care.view();
    expect(care.ok && care.care.warning).toMatchObject({ active: true, kind: "both" });
    expect(care.ok && care.care.effects).toMatchObject({ quiet: true });
    expect(h.engine.getNow(NOW_ISO).world.phase).not.toBe("dead");
  });

  it("serves care routes with validation, broadcasts and error codes", async () => {
    const h = setup();
    const { app, events } = makeApp(h);

    const initial = await app.inject({ method: "GET", url: "/api/v1/care" });
    expect(initial.statusCode).toBe(200);
    expect(json(initial).care).toMatchObject({ prop_id: CARE_ID, warning: { active: false } });
    expect(json(initial).care.waters).toHaveLength(2);
    expect(json(initial).care.trough).toMatchObject({ feed: TROUGH_INITIAL_FEED, capacity: TROUGH_CAPACITY, pocket_feed: POCKET_INITIAL_FEED });

    const invalidExtra = await app.inject({
      method: "POST",
      url: "/api/v1/care/drink",
      payload: { visitor_id: "Rook", source: "butt", extra: true },
    });
    expect(invalidExtra.statusCode).toBe(400);
    expect(json(invalidExtra).error.code).toBe("VALIDATION_ERROR");
    const invalidSource = await app.inject({
      method: "POST",
      url: "/api/v1/care/drink",
      payload: { visitor_id: "Rook", source: "pond" },
    });
    expect(invalidSource.statusCode).toBe(400);
    expect(json(invalidSource).error.code).toBe("VALIDATION_ERROR");
    const invalidEat = await app.inject({ method: "POST", url: "/api/v1/care/eat", payload: {} });
    expect(invalidEat.statusCode).toBe(400);
    expect(json(invalidEat).error.code).toBe("VALIDATION_ERROR");

    const drink = await app.inject({ method: "POST", url: "/api/v1/care/drink", payload: { visitor_id: "Rook", source: "butt" } });
    expect(drink.statusCode).toBe(200);
    expect(json(drink).note).toContain("Roost water butt");
    expect(json(drink).changed_props).toHaveLength(2);
    expect(events).toHaveLength(2);
    expect(events.every((event) => event.type === "world_props_updated")).toBe(true);

    const eat = await app.inject({ method: "POST", url: "/api/v1/care/eat", payload: { visitor_id: "Rook" } });
    expect(eat.statusCode).toBe(200);
    expect(json(eat).care.trough.feed).toBe(TROUGH_INITIAL_FEED - 1);
    expect(events).toHaveLength(4);

    const empty = await app.inject({ method: "POST", url: "/api/v1/care/trough/empty", payload: { visitor_id: "Rook" } });
    expect(empty.statusCode).toBe(200);
    expect(json(empty).care.trough.feed).toBe(0);
    expect(events).toHaveLength(5);

    const emptyAgain = await app.inject({ method: "POST", url: "/api/v1/care/trough/empty", payload: { visitor_id: "Rook" } });
    expect(emptyAgain.statusCode).toBe(409);
    expect(json(emptyAgain).error.code).toBe("TROUGH_ALREADY_EMPTY");
    const eatEmpty = await app.inject({ method: "POST", url: "/api/v1/care/eat", payload: { visitor_id: "Rook" } });
    expect(eatEmpty.statusCode).toBe(409);
    expect(json(eatEmpty).error.code).toBe("TROUGH_EMPTY");

    const fill = await app.inject({ method: "POST", url: "/api/v1/care/trough/fill", payload: { visitor_id: "Rook" } });
    expect(fill.statusCode).toBe(200);
    expect(json(fill).care.trough).toMatchObject({ feed: 1, pocket_feed: POCKET_INITIAL_FEED - 1 });
    expect(events).toHaveLength(6);

    // TROUGH_FULL and POCKET_EMPTY via the route.
    h.props.setTroughState(TROUGH_ID, { feed: TROUGH_CAPACITY, capacity: TROUGH_CAPACITY, pocket_feed: 2, last_filled_at: null, last_emptied_at: null }, { actor: "Rook" });
    const full = await app.inject({ method: "POST", url: "/api/v1/care/trough/fill", payload: { visitor_id: "Rook" } });
    expect(full.statusCode).toBe(409);
    expect(json(full).error.code).toBe("TROUGH_FULL");
    h.props.setTroughState(TROUGH_ID, { feed: 0, capacity: TROUGH_CAPACITY, pocket_feed: 0, last_filled_at: null, last_emptied_at: null }, { actor: "Rook" });
    const noFeed = await app.inject({ method: "POST", url: "/api/v1/care/trough/fill", payload: { visitor_id: "Rook" } });
    expect(noFeed.statusCode).toBe(409);
    expect(json(noFeed).error.code).toBe("POCKET_EMPTY");

    h.props.update(WATER_DITCH_ID, { level: 0 }, { actor: "Rook" });
    const dry = await app.inject({ method: "POST", url: "/api/v1/care/drink", payload: { visitor_id: "Rook", source: "ditch" } });
    expect(dry.statusCode).toBe(409);
    expect(json(dry).error.code).toBe("WATER_EMPTY");

    // Water and trough state live on world_props_state.
    const stored = await app.inject({ method: "GET", url: "/api/v1/care" });
    expect(stored.statusCode).toBe(200);
    expect(json(stored).care.trough.feed).toBe(0);
    expect(json(stored).care.waters.find((water: any) => water.source === "ditch").level).toBe(0);
  });
});
