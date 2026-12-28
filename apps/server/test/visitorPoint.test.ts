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
import type { RealtimeEvent } from "@alders-hollow/shared";
import type { TriggerReason } from "../src/contracts";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-point-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "point.db"),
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
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine };
}

function makeApp(h: ReturnType<typeof setup>): { app: FastifyInstance; events: RealtimeEvent[] } {
  const events: RealtimeEvent[] = [];
  let nowMs = T0;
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
    nowMs: () => nowMs,
  });
  cleanups.push(() => app.close());
  return { app, events };
}

describe("Visitor point", () => {
  it("records a neutral event, triggers a decision and turns Alder toward the spot when idle", () => {
    const h = setup();
    const triggers: TriggerReason[] = [];
    h.engine.setCallbacks({ onDecisionNeeded: (trigger) => triggers.push(trigger) });
    const pos = h.engine.getNow().position;
    const result = h.engine.receiveVisitorPoint({ x: pos.x + 4, z: pos.z, visitor_id: "Merlijn" });
    expect(result.ok).toBe(true);
    expect(result.trigger).toBe("visitor_point");
    expect(triggers).toContain("visitor_point");
    expect(h.engine.getDecisionContext("visitor_point").recent_events?.[0]?.kind).toBe("visitor_point");
    expect(h.engine.getActorPositions().alder.yaw).toBeCloseTo(Math.PI / 2, 2);

    const locked = (h.config.town.zones ?? []).find((zone) => zone.unlocked !== true && zone.radius > 0)!;
    expect(h.engine.receiveVisitorPoint({ x: locked.center.x, z: locked.center.z })).toEqual({
      ok: false,
      error: "locked_zone",
    });
  });

  it("handles point POST with validation, cooldown and locked zone", async () => {
    const h = setup();
    const { app, events } = makeApp(h);
    const pos = h.engine.getNow().position;

    const bad = await app.inject({ method: "POST", url: "/api/v1/interact/point", payload: { x: "left", z: 1 } });
    expect(bad.statusCode).toBe(400);

    const ok = await app.inject({
      method: "POST",
      url: "/api/v1/interact/point",
      payload: { x: pos.x + 3, z: pos.z + 1, visitor_id: "Merlijn" },
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.json() as { point: { x: number; z: number }; cooldown_ms: number; text: string };
    expect(body.point).toEqual({ x: pos.x + 3, z: pos.z + 1 });
    expect(body.cooldown_ms).toBe(6000);
    expect(body.text).toContain("A visitor pointed");
    expect(events.some((event) => event.type === "visitor_point")).toBe(true);

    const again = await app.inject({
      method: "POST",
      url: "/api/v1/interact/point",
      payload: { x: pos.x - 2, z: pos.z, visitor_id: "Merlijn" },
    });
    expect(again.statusCode).toBe(429);
    expect(again.headers["retry-after"]).toBe("6");
    expect((again.json() as { error: { code: string } }).error.code).toBe("RATE_LIMITED");

    const locked = (h.config.town.zones ?? []).find((zone) => zone.unlocked !== true && zone.radius > 0)!;
    const blocked = await app.inject({
      method: "POST",
      url: "/api/v1/interact/point",
      payload: { x: locked.center.x, z: locked.center.z, visitor_id: "Other" },
    });
    expect(blocked.statusCode).toBe(409);
    expect((blocked.json() as { error: { code: string } }).error.code).toBe("ZONE_LOCKED");

    const far = await app.inject({
      method: "POST",
      url: "/api/v1/interact/point",
      payload: { x: 999, z: 999, visitor_id: "Other" },
    });
    expect(far.statusCode).toBe(400);
  });
});
