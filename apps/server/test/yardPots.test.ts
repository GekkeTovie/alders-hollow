import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  YARD_POTS,
  YardPotBreakInputSchema,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import { YardPotService } from "../src/sim/YardPotService";

const NOW_ISO = "2026-12-29T19:00:00.000Z";
/** 20:00 CET: inside Alder's active night window. */
const T0_ACTIVE = Date.UTC(2026, 11, 29, 19, 0, 0);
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-yard-pots-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "yard-pots.db"),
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
  const clock = { now: T0_ACTIVE };
  const engine = new WorldEngine(config, store, { nowMs: T0_ACTIVE, tickMs: 1000, seed: 42 });
  const props = new WorldPropsState(store, config, { nowMs: () => clock.now });
  const yardPots = new YardPotService(props, { nowMs: () => clock.now });
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, yardPots, clock };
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

describe("Yard pots whitelist and input", () => {
  it("has two pots by the altar and two by the garden, with neutral English labels", () => {
    expect(YARD_POTS).toHaveLength(4);
    expect(YARD_POTS.filter((pot) => pot.location_id === "shrine")).toHaveLength(2);
    expect(YARD_POTS.filter((pot) => pot.location_id === "kitchen_garden")).toHaveLength(2);
    expect(new Set(YARD_POTS.map((pot) => pot.id)).size).toBe(4);
    for (const pot of YARD_POTS) {
      expect(pot.shards).toBeGreaterThanOrEqual(2);
      expect(pot.shards).toBeLessThanOrEqual(5);
      expect(pot.label.toLowerCase()).not.toMatch(/scout|kokosnoot|mauritius/);
    }
    expect(YardPotBreakInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:shrine:clay", action: "push" }).success).toBe(true);
    expect(
      YardPotBreakInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:garden:glaze", action: "throw", x: 38, z: -12 }).success,
    ).toBe(true);
    expect(YardPotBreakInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:garden:glaze", action: "throw" }).success).toBe(false);
    expect(YardPotBreakInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:roost:clay", action: "push" }).success).toBe(false);
    expect(
      YardPotBreakInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:shrine:clay", action: "kick" }).success,
    ).toBe(false);
    expect(
      YardPotBreakInputSchema.safeParse({ visitor_id: "Rook", pot_id: "pot:shrine:clay", action: "push", extra: 1 }).success,
    ).toBe(false);
  });
});

describe("Yard pots over the API", () => {
  it("breaks a pushed pot and a thrown pot into persistent shards with event, feed line and memory", async () => {
    const h = setup();
    const { app, events } = makeApp(h);

    const list = await app.inject({ method: "GET", url: "/api/v1/pots" });
    expect(list.statusCode).toBe(200);
    expect(json(list).pots).toHaveLength(4);
    expect(json(list).pots.every((pot: any) => pot.status === "intact" && pot.shard_count === 0)).toBe(true);

    const push = await app.inject({
      method: "POST",
      url: "/api/v1/pots/break",
      payload: { visitor_id: "Pot Tester", pot_id: "pot:shrine:clay", action: "push" },
    });
    expect(push.statusCode).toBe(200);
    expect(json(push).pot).toMatchObject({
      id: "pot:shrine:clay",
      status: "broken",
      shard_count: 3,
      broken_by: "Pot Tester",
      broken_action: "push",
      x: 5.2,
      z: 6.2,
    });
    expect(json(push).pot.message).toBe("A visitor pushed Terracotta pot by the altar; it tipped over and broke into 3 shards.");
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);

    const again = await app.inject({
      method: "POST",
      url: "/api/v1/pots/break",
      payload: { visitor_id: "Pot Tester", pot_id: "pot:shrine:clay", action: "push" },
    });
    expect(again.statusCode).toBe(409);
    expect(json(again).error.code).toBe("POT_ALREADY_BROKEN");

    const missingTarget = await app.inject({
      method: "POST",
      url: "/api/v1/pots/break",
      payload: { visitor_id: "Pot Tester", pot_id: "pot:garden:glaze", action: "throw" },
    });
    expect(missingTarget.statusCode).toBe(400);
    expect(json(missingTarget).error.code).toBe("VALIDATION_ERROR");

    const tooFar = await app.inject({
      method: "POST",
      url: "/api/v1/pots/break",
      payload: { visitor_id: "Pot Tester", pot_id: "pot:garden:glaze", action: "throw", x: 90, z: -12 },
    });
    expect(tooFar.statusCode).toBe(409);
    expect(json(tooFar).error.code).toBe("INVALID_PLACE");

    const thrown = await app.inject({
      method: "POST",
      url: "/api/v1/pots/break",
      payload: { visitor_id: "Pot Tester", pot_id: "pot:garden:glaze", action: "throw", x: 40.8, z: -12.3 },
    });
    expect(thrown.statusCode).toBe(200);
    expect(json(thrown).pot).toMatchObject({
      id: "pot:garden:glaze",
      status: "broken",
      shard_count: 4,
      broken_action: "throw",
      x: 40.8,
      z: -12.3,
    });
    expect(json(thrown).pot.message).toBe("A visitor threw Glazed planter by the garden; it shattered into 4 shards.");

    const unknown = await app.inject({
      method: "POST",
      url: "/api/v1/pots/break",
      payload: { visitor_id: "Pot Tester", pot_id: "pot:nope:clay", action: "push" },
    });
    expect(unknown.statusCode).toBe(400);
    expect(json(unknown).error.code).toBe("UNKNOWN_POT");

    const logs = h.store.listActionLogs({ limit: 200 }).filter((log) => log.action_type === "visitor_prop_action");
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(logs.some((log) => (log.payload_json ?? "").includes("A visitor pushed Terracotta pot by the altar"))).toBe(true);
    expect(logs.some((log) => (log.payload_json ?? "").includes("A visitor threw Glazed planter by the garden"))).toBe(true);

    const memories = h.store.getMemories().filter((memory) => memory.text.includes("pushed Terracotta pot by the altar"));
    expect(memories).toHaveLength(1);
    expect(memories[0]?.kind).toBe("social");
    expect(JSON.parse(memories[0]?.meta_json ?? "{}")).toMatchObject({ type: "visitor_prop_action", event: "pot", pot_id: "pot:shrine:clay" });
    expect(h.store.getMemories().some((memory) => memory.text.includes("threw Glazed planter by the garden"))).toBe(true);
  });
});

describe("Alder sweeps yard pot shards", () => {
  it("cleans up old shards when he is at the place and idle, with a feed line and memory", () => {
    const h = setup();
    h.engine.setCallbacks({ onDecisionNeeded: () => undefined });
    const def = YARD_POTS.find((pot) => pot.id === "pot:shrine:clay")!;
    const now = h.engine.getNow();
    const absMinute = (now.world.day - 1) * 1440 + now.world.minute;
    const broken = h.yardPots.breakPot("Pot Tester", def.id, "push", absMinute);
    expect(broken.ok).toBe(true);
    expect(h.props.get(def.id)?.state).toMatchObject({ status: "broken", shard_count: 3 });

    // Alder walks to the altar plaza; once he is there and idle he sweeps the shards.
    expect(h.engine.walkToPoint(def.x + 1.3, def.z, { locationId: "shrine", why: "sweep up the shards" })).toBe(true);
    expect(h.props.get(def.id)?.state.status).toBe("broken");
    let cleaned = false;
    for (let i = 0; i < 900 && !cleaned; i += 1) {
      h.engine.tick();
      cleaned = h.props.get(def.id)?.state.status === "cleaned";
    }
    expect(cleaned).toBe(true);
    const state = h.props.get(def.id)?.state ?? {};
    expect(state).toMatchObject({ status: "cleaned", shard_count: 0, cleaned_by: "alder" });

    const logs = h.store.listActionLogs({ limit: 500 }).filter((log) => log.action_type === "pot_cleaned");
    expect(logs).toHaveLength(1);
    expect(logs[0]?.target_location).toBe("shrine");
    expect(logs[0]?.reason_why).toBe("Alder swept up the shards of the terracotta pot by the altar.");
    const memories = h.store.getMemories().filter((memory) => memory.text === "I swept up the shards of the terracotta pot by the altar and carried them away.");
    expect(memories).toHaveLength(1);
    expect(memories[0]?.kind).toBe("episodic");
    expect(JSON.parse(memories[0]?.meta_json ?? "{}")).toMatchObject({ type: "pot_cleaned", pot_id: def.id, location_id: "shrine" });
  });
});
