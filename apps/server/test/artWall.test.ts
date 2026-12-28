import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { WALL_ART_CAPACITY } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-artwall-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "artwall.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
}

function drawingJson(motif: string): string {
  return JSON.stringify({
    v: 1,
    type: "drawing",
    width: 640,
    height: 640,
    background: "#0E131F",
    motif,
    seed: 7,
    shapes: [
      { kind: "circle", cx: 320, cy: 320, r: 80, fill: "#FFB84C" },
      { kind: "line", x1: 60, y1: 60, x2: 580, y2: 580, stroke: "#E8D9B8", strokeWidth: 3 },
    ],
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
  cleanups.push(() => store.close());
  return { config, store, inventory, repository };
}

function makeApp(h: ReturnType<typeof setup>): FastifyInstance {
  const app = Fastify({ logger: false });
  registerV21Routes(app, {
    config: h.config,
    store: h.store,
    engine: { getNow: () => ({ world: { minute: 600 } }) } as unknown as V21RouteDeps["engine"],
    hub: { broadcast: () => undefined } as unknown as V21RouteDeps["hub"],
    inventory: h.inventory,
    repository: h.repository,
    envelope: (payload) => ({ v: 1 as const, at: NOW_ISO, ...payload }),
    fail: (reply, status, code, message, extra) => reply.code(status).send({ error: { code, message, ...extra } }),
    nowIso: () => NOW_ISO,
    limiter: { check: () => ({ allowed: true, retryAfterSec: 0 }) },
    nowMs: () => Date.parse(NOW_ISO),
  });
  cleanups.push(() => app.close());
  return app;
}

describe("Art wall in The Ruins", () => {
  it("assigns 40 slots to drawings and archives the 41st drawing", () => {
    const h = setup();
    for (let i = 1; i <= WALL_ART_CAPACITY; i += 1) {
      const artifact = h.store.insertArtifact({
        kind: "drawing",
        title: `Sketch ${i}`,
        content: drawingJson(`motif ${i}`),
        world_day: 4,
        created_at: NOW_ISO,
      });
      expect(artifact.wall_slot).toBeUndefined();
      expect(h.repository.assignWallSlot(artifact.id)).toEqual({ wall_slot: i, archived_to_ruins: false });
    }
    const overflow = h.store.insertArtifact({
      kind: "drawing",
      title: "Sketch 41",
      content: drawingJson("motif 41"),
      world_day: 4,
      created_at: NOW_ISO,
    });
    expect(h.repository.assignWallSlot(overflow.id)).toEqual({ wall_slot: null, archived_to_ruins: true });
    const stored = h.store.getArtifact(overflow.id);
    expect(stored?.wall_slot).toBeUndefined();
  });

  it("returns only hanging drawings, sorted by wall slot, with the shared capacity", async () => {
    const h = setup();
    const ids: number[] = [];
    for (const motif of ["lantern", "pond", "roost"]) {
      ids.push(
        h.store.insertArtifact({
          kind: "drawing",
          title: `Sketch: ${motif}`,
          content: drawingJson(motif),
          world_day: 4,
          created_at: NOW_ISO,
        }).id,
      );
    }
    const diary = h.store.insertArtifact({
      kind: "diary",
      title: "Day 4",
      content: "A quiet night.",
      world_day: 4,
      created_at: NOW_ISO,
    });
    const loose = h.store.insertArtifact({
      kind: "drawing",
      title: "Sketch: no slot yet",
      content: drawingJson("loose"),
      world_day: 4,
      created_at: NOW_ISO,
    });
    // Assign out of insertion order so the route must sort by slot.
    expect(h.repository.assignWallSlot(ids[2]!).wall_slot).toBe(1);
    expect(h.repository.assignWallSlot(ids[0]!).wall_slot).toBe(2);
    expect(h.repository.assignWallSlot(ids[1]!).wall_slot).toBe(3);

    const app = makeApp(h);
    const response = await app.inject({ method: "GET", url: "/api/v1/world/art-wall" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const body = response.json() as {
      v: number;
      items: Array<{ id: number; wall_slot: number; title: string; content: string }>;
      capacity: number;
    };
    expect(body.v).toBe(1);
    expect(body.capacity).toBe(WALL_ART_CAPACITY);
    expect(body.capacity).toBe(40);
    expect(body.items.map((item) => item.wall_slot)).toEqual([1, 2, 3]);
    expect(body.items.map((item) => item.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect(body.items[0]?.title).toBe("Sketch: roost");
    expect(JSON.parse(body.items[0]!.content)).toMatchObject({ type: "drawing", motif: "roost" });
    expect(body.items.some((item) => item.id === diary.id)).toBe(false);
    expect(body.items.some((item) => item.id === loose.id)).toBe(false);
  });
});
