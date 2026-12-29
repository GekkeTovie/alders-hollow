import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import type { RealtimeEvent } from "@alders-hollow/shared";

const T0 = Date.UTC(2026, 11, 28, 10, 0, 0);
const NOW_ISO = "2026-12-28T10:00:00.000Z";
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-props-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "props.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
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
  const props = new WorldPropsState(store, config, { nowMs: () => T0 });
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props };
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
    nowMs: () => T0,
  });
  cleanups.push(() => app.close());
  return { app, events };
}

describe("WorldPropsState", () => {
  it("seeds doors, cabinets, shards, pond water, stored items and movable props as one source of truth", () => {
    const h = setup();
    const list = h.props.list();
    const kinds = new Set(list.map((p) => p.kind));
    expect(kinds).toEqual(
      new Set(["door", "cabinet", "shard", "water", "storage", "item", "hat", "letter_board", "workbench", "nest", "gift", "pot", "notebook", "care", "trough"]),
    );
    expect(list.find((p) => p.id === "workbench:roost")?.kind).toBe("workbench");
    expect(list.find((p) => p.id === "workbench:roost")?.state).toMatchObject({
      x: 7.2,
      z: -28.8,
      prototypes: [],
    });
    expect(list.find((p) => p.id === "letter_board:roost")?.state).toMatchObject({
      x: 0.6,
      z: -27.4,
      letters: [],
      recent: {},
    });
    expect(list.find((p) => p.id === "item:brass_cup")?.state).toMatchObject({
      x: 4.5,
      z: -27,
      held_by: null,
      hand: null,
      worn_by: null,
    });
    expect(list.find((p) => p.id === "hat:spare")?.kind).toBe("hat");
    expect(list.some((p) => p.id === "door:archive")).toBe(true);
    expect(list.some((p) => p.id.startsWith("cabinet:archive:"))).toBe(true);
    expect(list.find((p) => p.id === "shards:glass")?.state).toEqual({ count: 0 });
    expect(Number((list.find((p) => p.id === "water:pond")?.state as { level?: number })?.level)).toBeGreaterThan(0);
    expect(list.find((p) => p.id === "storage:archive:crate")?.state).toEqual({ items: [] });

    const opened = h.props.update("door:archive", { open: true }, { actor: "alder", now: NOW_ISO });
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(opened.prop).toMatchObject({ state: { open: true }, updated_by: "alder", locked: false });

    // A second manager reads the same row from SQLite: no parallel store.
    const reopened = new WorldPropsState(h.store, h.config, { nowMs: () => T0 }).get("door:archive");
    expect(reopened?.state).toEqual({ open: true });

    const cabinetId = list.find((p) => p.kind === "cabinet")!.id;
    const stored = h.props.update(
      cabinetId,
      { open: true, stored_items: [{ slug: "glass_shard", quantity: 2 }, { slug: "glass_shard", quantity: 1 }] },
      { actor: "visitor", now: NOW_ISO },
    );
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(stored.prop.state).toEqual({ open: true, stored_items: [{ slug: "glass_shard", quantity: 3 }] });

    expect(h.props.update("door:archive", { count: 2 })).toMatchObject({ ok: false, error: "invalid_state" });
  });

  it("gates prop updates by zone and unlocks them with the engine", () => {
    const h = setup();
    const gate = h.props.get("door:gate:observatory_ridge");
    expect(gate?.locked).toBe(true);
    expect(h.props.update("door:gate:observatory_ridge", { open: true })).toMatchObject({ ok: false, error: "locked_zone" });

    const unlocked = h.engine.unlockZone("observatory_ridge", {
      gate_id: "gate:observatory_ridge",
      zone_name: "The Observatory Ridge",
      message: "The ridge opens.",
      world_day: 3,
      trigger_kind: "interest",
    });
    expect(unlocked).toBe(true);
    const after = h.props.update("door:gate:observatory_ridge", { open: true }, { now: NOW_ISO });
    expect(after.ok).toBe(true);
    if (after.ok) expect(after.prop).toMatchObject({ locked: false, state: { open: true } });
  });

  it("serves GET and POST with validation, event broadcast and zone error", async () => {
    const h = setup();
    const { app, events } = makeApp(h);

    const list = await app.inject({ method: "GET", url: "/api/v1/world/props" });
    expect(list.statusCode).toBe(200);
    const props = (list.json() as { props: Array<{ id: string; kind: string }> }).props;
    expect(props.length).toBeGreaterThan(10);

    const door = await app.inject({
      method: "POST",
      url: "/api/v1/world/props/door%3Aarchive",
      payload: { open: true, visitor_id: "Merlijn" },
    });
    expect(door.statusCode).toBe(200);
    expect((door.json() as { prop: { state: { open: boolean }; updated_by: string } }).prop).toMatchObject({
      state: { open: true },
      updated_by: "Merlijn",
    });
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);

    const water = await app.inject({ method: "POST", url: "/api/v1/world/props/water%3Apond", payload: { level: 0.45 } });
    expect(water.statusCode).toBe(200);
    const shards = await app.inject({ method: "POST", url: "/api/v1/world/props/shards%3Aglass", payload: { count: 4 } });
    expect(shards.statusCode).toBe(200);
    const storage = await app.inject({
      method: "POST",
      url: "/api/v1/world/props/storage%3Aarchive%3Acrate",
      payload: { items: [{ slug: "parchment_paper", quantity: 2 }] },
    });
    expect(storage.statusCode).toBe(200);

    const bad = await app.inject({ method: "POST", url: "/api/v1/world/props/water%3Apond", payload: { count: 2 } });
    expect(bad.statusCode).toBe(400);
    const missing = await app.inject({ method: "POST", url: "/api/v1/world/props/nope", payload: { open: true } });
    expect(missing.statusCode).toBe(404);
    const locked = await app.inject({
      method: "POST",
      url: "/api/v1/world/props/door%3Agate%3Asunken_orchard",
      payload: { open: true },
    });
    expect(locked.statusCode).toBe(409);
    expect((locked.json() as { error: { code: string } }).error.code).toBe("ZONE_LOCKED");
  });
});
