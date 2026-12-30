import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { RealtimeEvent } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-prop-events-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "prop-events.db"),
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
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, clock };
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

describe("Neutral events for golf 5-8 prop actions", () => {
  it("records workbench, nest, notebook and care actions as event, action log line and memory", async () => {
    const h = setup();
    const { app } = makeApp(h);

    const workbench = await app.inject({
      method: "POST",
      url: "/api/v1/workbench/combine",
      payload: { visitor_id: "Rook", parts: ["brass_cup", "paper_lantern"] },
    });
    expect(workbench.statusCode).toBe(201);

    const failedWorkbench = await app.inject({
      method: "POST",
      url: "/api/v1/workbench/combine",
      payload: { visitor_id: "Rook", parts: ["brass_cup", "spare_hat"] },
    });
    expect(failedWorkbench.statusCode).toBe(200);

    const drink = await app.inject({
      method: "POST",
      url: "/api/v1/care/drink",
      payload: { visitor_id: "Rook", source: "butt" },
    });
    expect(drink.statusCode).toBe(200);

    const inspect = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/inspect",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:bell" },
    });
    expect(inspect.statusCode).toBe(200);
    const approve = await app.inject({
      method: "POST",
      url: "/api/v1/nest/gifts/approve",
      payload: { visitor_id: "Rook", gift_id: "gift:roost:bell" },
    });
    expect(approve.statusCode).toBe(200);

    h.props.setMovableState(
      "item:brass_cup",
      { x: 6, z: -29, held_by: null, hand: null, worn_by: null },
      { actor: "Rook", now: NOW_ISO },
    );
    const observe = await app.inject({
      method: "POST",
      url: "/api/v1/notebook/observe",
      payload: { visitor_id: "Rook" },
    });
    expect(observe.statusCode).toBe(200);
    expect(json(observe).note).toMatchObject({ kind: "moved", prop_id: "item:brass_cup" });

    const expected = [
      "A visitor combined Small brass cup and Paper lantern into Lantern cup on the workbench.",
      "A visitor tried Small brass cup and Spare brimmed hat on the workbench; no recipe matched.",
      "A visitor brought Alder a drink from the Roost water butt.",
      "A visitor inspected the Little brass bell in the nest.",
      "A visitor approved the Little brass bell in the nest.",
      `A visitor added a notebook note: ${json(observe).note.text}`,
    ];

    const logs = h.store.listActionLogs({ limit: 50 }).filter((log) => log.action_type === "visitor_prop_action");
    expect(logs).toHaveLength(expected.length);
    const texts = logs.map((log) => log.reason_why).sort();
    expect(texts).toEqual([...expected].sort());
    const payloadEvents = logs.map((log) => JSON.parse(log.payload_json ?? "{}"));
    expect(new Set(payloadEvents.map((payload) => payload.event))).toEqual(
      new Set(["workbench", "care", "nest", "notebook"]),
    );
    for (const payload of payloadEvents) {
      expect(payload.visitor_id).toBe("Rook");
      expect(typeof payload.text).toBe("string");
      expect(expected).toContain(payload.text);
    }
    // Workbench is creation, notebook is discovery, nest and care are social.
    const eventByText = new Map(payloadEvents.map((payload) => [payload.text as string, payload.event as string]));
    expect(eventByText.get(expected[0]!)).toBe("workbench");
    expect(eventByText.get(expected[2]!)).toBe("care");
    expect(eventByText.get(expected[3]!)).toBe("nest");
    expect(eventByText.get(expected[5]!)).toBe("notebook");

    const memoryTexts = h.store.getMemories().map((memory) => memory.text);
    for (const text of expected) expect(memoryTexts).toContain(text);

    // The decision context keeps the five newest events, newest first.
    const recent = h.engine.getDecisionContext("idle").recent_events ?? [];
    expect(recent).toHaveLength(5);
    expect(recent.map((event) => event.text)).toEqual([...expected].reverse().slice(0, 5));
    expect(new Set(recent.map((event) => event.kind))).toEqual(
      new Set(["workbench", "care", "nest", "notebook"]),
    );

    // Failed validations and refused care actions add nothing.
    const before = h.store.listActionLogs({ limit: 50 }).length;
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/workbench/combine",
          payload: { visitor_id: "Rook", parts: ["brass_cup", "banana"] },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/care/eat",
          payload: { visitor_id: "Rook", source: "bogus" },
        })
      ).statusCode,
    ).toBe(400);
    expect(h.store.listActionLogs({ limit: 50 }).length).toBe(before);
  });

  it("records nest pot break and cleanup plus trough actions", async () => {
    const h = setup();
    const { app } = makeApp(h);

    const place = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/place",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:clay", x: 0.6, z: -29.6 },
    });
    expect(place.statusCode).toBe(200);
    expect(json(place).pot.status).toBe("broken");

    const clean = await app.inject({
      method: "POST",
      url: "/api/v1/nest/pots/clean",
      payload: { visitor_id: "Rook", pot_id: "pot:roost:clay" },
    });
    expect(clean.statusCode).toBe(200);

    const empty = await app.inject({
      method: "POST",
      url: "/api/v1/care/trough/empty",
      payload: { visitor_id: "Rook" },
    });
    expect(empty.statusCode).toBe(200);
    const fill = await app.inject({
      method: "POST",
      url: "/api/v1/care/trough/fill",
      payload: { visitor_id: "Rook" },
    });
    expect(fill.statusCode).toBe(200);

    const texts = h.store
      .listActionLogs({ limit: 50 })
      .filter((log) => log.action_type === "visitor_prop_action")
      .map((log) => log.reason_why)
      .sort();
    expect(texts).toEqual(
      [
        "A visitor set down the Terracotta herb pot; it broke and 3 shards stay on the ground.",
        "A visitor cleaned up the shards of the Terracotta herb pot.",
        "A visitor emptied the feed trough.",
        "A visitor filled the feed trough.",
      ].sort(),
    );
    const memoryTexts = h.store.getMemories().map((memory) => memory.text);
    for (const text of texts) expect(memoryTexts).toContain(text);
  });
});
