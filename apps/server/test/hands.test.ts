import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { RealtimeEvent } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { attachRealtimeSocket, WsHub } from "../src/api/wsHub";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import { HandsService } from "../src/sim/HandsService";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-hands-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "hands.db"),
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
  const alderPos = { x: 4.5, z: -27 };
  const hands = new HandsService(props, () => alderPos);
  const originalGetNow = engine.getNow.bind(engine);
  engine.getNow = (at?: string) => {
    const now = originalGetNow(at);
    return { ...now, position: { ...now.position, x: alderPos.x, y: now.position.y, z: alderPos.z } };
  };
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, hands, alderPos };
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

function json(response: { body: string }): any {
  return JSON.parse(response.body);
}

function moveAlder(h: ReturnType<typeof setup>, x: number, z: number): void {
  h.alderPos.x = x;
  h.alderPos.z = z;
}

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return check();
}

describe("Golf 3 — HandsService", () => {
  it("carries one prop per hand, fills left then right and rejects a third", () => {
    const h = setup();
    const first = h.hands.pickup("rook", "item:brass_cup");
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.view.hands.left?.id).toBe("item:brass_cup");
      expect(first.view.hands.right).toBeNull();
      expect(first.prop.state).toMatchObject({ held_by: "rook", hand: "left", worn_by: null });
    }
    moveAlder(h, -4.5, -27);
    const second = h.hands.pickup("rook", "item:paper_lantern");
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.view.hands.right?.id).toBe("item:paper_lantern");
    expect(h.hands.pickup("rook", "hat:spare")).toMatchObject({ ok: false, error: "hands_full" });
    expect(h.hands.pickup("rook", "hat:spare", "left")).toMatchObject({ ok: false, error: "hand_full" });
    expect(h.hands.pickup("other", "item:brass_cup", "left")).toMatchObject({ ok: false, error: "already_held" });
    expect(h.hands.pickup("rook", "door:archive")).toMatchObject({ ok: false, error: "not_movable" });
    expect(h.hands.pickup("rook", "nope")).toMatchObject({ ok: false, error: "not_found" });
  });

  it("places a held prop only at a valid spot and clears the hand", () => {
    const h = setup();
    expect(h.hands.pickup("rook", "item:brass_cup", "left")).toMatchObject({ ok: true });
    expect(h.hands.place("rook", "right", 2, -25)).toMatchObject({ ok: false, error: "not_held" });
    expect(h.hands.place("rook", "left", 200, 0)).toMatchObject({ ok: false, error: "invalid_place" });
    expect(h.hands.place("rook", "left", -13.5, 39.25)).toMatchObject({ ok: false, error: "invalid_place" });
    expect(h.hands.place("rook", "left", -80, -50)).toMatchObject({ ok: false, error: "locked_zone" });
    expect(h.hands.place("rook", "left", 4.5, -31)).toMatchObject({ ok: false, error: "invalid_place" });
    const placed = h.hands.place("rook", "left", 2, -25);
    expect(placed.ok).toBe(true);
    if (placed.ok) {
      expect(placed.view.hands.left).toBeNull();
      expect(placed.prop.state).toMatchObject({ x: 2, z: -25, held_by: null, hand: null, worn_by: null });
      expect(placed.prop.zone_id).toBe("hearth_ring");
    }
    const stored = h.props.get("item:brass_cup");
    expect(stored?.state).toMatchObject({ x: 2, z: -25, held_by: null, hand: null });
  });

  it("puts a carried hat on Alder and takes it off into a free hand", () => {
    const h = setup();
    expect(h.hands.pickup("rook", "hat:spare", "left")).toMatchObject({ ok: true });
    expect(h.hands.pickup("rook", "item:brass_cup", "right")).toMatchObject({ ok: true });
    const putOn = h.hands.hat("rook", "put_on", "left");
    expect(putOn.ok).toBe(true);
    if (putOn.ok) {
      expect(putOn.view.hat_on_alder).toBe(true);
      expect(putOn.view.hands.left).toBeNull();
      expect(putOn.prop.state).toMatchObject({ held_by: null, hand: null, worn_by: "alder" });
    }
    expect(h.hands.pickup("other", "hat:spare")).toMatchObject({ ok: false, error: "worn" });
    expect(h.hands.hat("other", "put_on")).toMatchObject({ ok: false, error: "already_worn" });

    // Rook still carries the cup in the right hand, so the left hand is free for the hat.
    const off = h.hands.hat("rook", "take_off");
    expect(off.ok).toBe(true);
    if (off.ok) {
      expect(off.view.hat_on_alder).toBe(false);
      expect(off.view.hands.left?.id).toBe("hat:spare");
      expect(off.view.hands.right?.id).toBe("item:brass_cup");
      expect(off.prop.state).toMatchObject({ held_by: "rook", hand: "left", worn_by: null });
    }
    expect(h.hands.hat("rook", "take_off")).toMatchObject({ ok: false, error: "not_worn" });

    // Fill both hands before taking a worn hat off.
    expect(h.hands.hat("rook", "put_on", "left")).toMatchObject({ ok: true });
    expect(h.hands.hat("rook", "take_off", "right")).toMatchObject({ ok: false, error: "hand_full" });
    moveAlder(h, -4.5, -27);
    expect(h.hands.pickup("full", "item:paper_lantern", "left")).toMatchObject({ ok: true });
    expect(h.hands.pickup("rook", "item:brass_cup", "left")).toMatchObject({ ok: false, error: "already_held" });
    moveAlder(h, 1, -24);
    expect(h.hands.place("rook", "right", 0, -24)).toMatchObject({ ok: true });
    expect(h.hands.place("full", "left", 0, -24.4)).toMatchObject({ ok: false, error: "invalid_place" });
    expect(h.hands.place("full", "left", -1, -22)).toMatchObject({ ok: true });
    expect(h.hands.pickup("full", "item:brass_cup", "left")).toMatchObject({ ok: true });
    expect(h.hands.pickup("full", "item:paper_lantern", "right")).toMatchObject({ ok: true });
    expect(h.hands.hat("full", "take_off")).toMatchObject({ ok: false, error: "hands_full" });
  });

  it("reports not_worn and not_held on a fresh world", () => {
    const h = setup();
    expect(h.hands.hat("rook", "take_off")).toMatchObject({ ok: false, error: "not_worn" });
    expect(h.hands.hat("rook", "put_on")).toMatchObject({ ok: false, error: "not_held" });
  });

  it("requires Alder within reach for pickup and place", () => {
    const h = setup();
    moveAlder(h, 50, 50);
    const farPickup = h.hands.pickup("rook", "item:brass_cup");
    expect(farPickup).toMatchObject({ ok: false, error: "too_far" });
    if (!farPickup.ok) expect(farPickup.message).toContain("4.5");
    expect(h.hands.view("rook").hands).toEqual({ left: null, right: null });

    // Exactly at reach (4.5 m) is allowed.
    moveAlder(h, 4.5 + 4.5, -27);
    expect(h.hands.pickup("rook", "item:brass_cup", "left")).toMatchObject({ ok: true });
    moveAlder(h, 50, 50);
    const farPlace = h.hands.place("rook", "left", 2, -25);
    expect(farPlace).toMatchObject({ ok: false, error: "too_far" });
    if (!farPlace.ok) expect(farPlace.message).toContain("4.5");
    expect(h.props.get("item:brass_cup")?.state).toMatchObject({ held_by: "rook", hand: "left" });

    moveAlder(h, 2, -25);
    expect(h.hands.place("rook", "left", 2, -25)).toMatchObject({ ok: true });
  });

  it("drops all held props at a free valid spot on disconnect", () => {
    const h = setup();
    expect(h.hands.pickup("drop-tester", "item:brass_cup", "left")).toMatchObject({ ok: true });
    moveAlder(h, -4.5, -27);
    expect(h.hands.pickup("drop-tester", "item:paper_lantern", "right")).toMatchObject({ ok: true });
    moveAlder(h, 4.5, -31);
    expect(h.hands.pickup("other", "hat:spare", "left")).toMatchObject({ ok: true });
    const placedHat = h.hands.place("other", "left", 4.5, -27);
    // The cup is held, so its old spot is free; the hat occupies it while the cup drops.
    expect(placedHat).toMatchObject({ ok: true });
    const dropped = h.hands.dropAll("drop-tester");
    expect(dropped.ok).toBe(true);
    if (dropped.ok) expect(dropped.props).toHaveLength(2);
    expect(h.hands.view("drop-tester").hands).toEqual({ left: null, right: null });
    const cup = h.props.get("item:brass_cup")!;
    const lantern = h.props.get("item:paper_lantern")!;
    expect(cup.state).toMatchObject({ held_by: null, hand: null, worn_by: null });
    expect(lantern.state).toMatchObject({ held_by: null, hand: null, worn_by: null });
    expect(Math.hypot(Number(cup.state.x) - 4.5, Number(cup.state.z) + 27)).toBeGreaterThanOrEqual(1);
    expect(
      h.props.validatePlacement(Number(cup.state.x), Number(cup.state.z), { ignorePropId: "item:brass_cup" }),
    ).toMatchObject({ ok: true });
    expect(h.hands.dropAll("drop-tester")).toEqual({ ok: true, props: [] });
  });
});

describe("Golf 3 — hands routes and disconnect", () => {
  it("returns TOO_FAR for pickup and place when Alder is away", async () => {
    const h = setup();
    const { app } = makeApp(h);
    const base = "/api/v1/hands/Far%20Tester";
    moveAlder(h, 60, 60);
    const pickup = await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "item:brass_cup" } });
    expect(pickup.statusCode).toBe(409);
    expect(json(pickup).error.code).toBe("TOO_FAR");
    expect(json(pickup).error.message).toContain("4.5");

    moveAlder(h, 4.5, -27);
    expect((await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "item:brass_cup" } })).statusCode).toBe(200);
    moveAlder(h, 60, 60);
    const place = await app.inject({ method: "POST", url: `${base}/place`, payload: { hand: "left", x: 2, z: -25 } });
    expect(place.statusCode).toBe(409);
    expect(json(place).error.code).toBe("TOO_FAR");
    expect(json(place).error.message).toContain("4.5");
    expect(h.props.get("item:brass_cup")?.state).toMatchObject({ held_by: "Far Tester", hand: "left" });
  });

  it("serves two-hand pickup, place and hat actions with validation and events", async () => {
    const h = setup();
    const { app, events } = makeApp(h);
    const base = "/api/v1/hands/Hands%20Tester";

    const view = await app.inject({ method: "GET", url: base });
    expect(view.statusCode).toBe(200);
    expect(json(view)).toMatchObject({
      visitor_id: "Hands Tester",
      hands: { left: null, right: null },
      hat_on_alder: false,
      alder: { x: 4.5, z: -27 },
      reach: 4.5,
    });
    expect(json(view).movable_props).toHaveLength(3);
    expect((await app.inject({ method: "GET", url: "/api/v1/hands/bad!" })).statusCode).toBe(400);

    const pickup = await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "item:brass_cup" } });
    expect(pickup.statusCode).toBe(200);
    expect(json(pickup).hands.left.id).toBe("item:brass_cup");
    expect(json(pickup).prop.state).toMatchObject({ held_by: "Hands Tester", hand: "left" });
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);

    const badPickup = await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "item:brass_cup", extra: 1 } });
    expect(badPickup.statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "nope" } })).statusCode).toBe(404);
    const fixed = await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "door:archive" } });
    expect(fixed.statusCode).toBe(409);
    expect(json(fixed).error.code).toBe("NOT_MOVABLE");
    const other = await app.inject({ method: "POST", url: "/api/v1/hands/Other/pickup", payload: { prop_id: "item:brass_cup" } });
    expect(other.statusCode).toBe(409);
    expect(json(other).error.code).toBe("ALREADY_HELD");
    moveAlder(h, -4.5, -27);
    expect(
      (await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "item:paper_lantern" } })).statusCode,
    ).toBe(200);
    const third = await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "hat:spare" } });
    expect(third.statusCode).toBe(409);
    expect(json(third).error.code).toBe("HANDS_FULL");
    const sameHand = await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "hat:spare", hand: "left" } });
    expect(json(sameHand).error.code).toBe("HAND_FULL");

    const badPlace = await app.inject({ method: "POST", url: `${base}/place`, payload: { hand: "left", x: 200, z: 0 } });
    expect(badPlace.statusCode).toBe(409);
    expect(json(badPlace).error.code).toBe("INVALID_PLACE");
    const lockedPlace = await app.inject({ method: "POST", url: `${base}/place`, payload: { hand: "left", x: -80, z: -50 } });
    expect(lockedPlace.statusCode).toBe(409);
    expect(json(lockedPlace).error.code).toBe("ZONE_LOCKED");
    expect((await app.inject({ method: "POST", url: `${base}/place`, payload: { hand: "left", x: "x", z: 0 } })).statusCode).toBe(400);
    const emptyPlace = await app.inject({ method: "POST", url: "/api/v1/hands/Empty/place", payload: { hand: "left", x: 0, z: -25 } });
    expect(emptyPlace.statusCode).toBe(409);
    expect(json(emptyPlace).error.code).toBe("NOT_HELD");
    moveAlder(h, 2, -25);
    const placed = await app.inject({ method: "POST", url: `${base}/place`, payload: { hand: "left", x: 2, z: -25 } });
    expect(placed.statusCode).toBe(200);
    expect(json(placed).prop.state).toMatchObject({ x: 2, z: -25, held_by: null, hand: null });
    expect(json(placed).hands.left).toBeNull();

    // Hat lifecycle with a fresh visitor.
    const hatBase = "/api/v1/hands/Hat%20Tester";
    expect((await app.inject({ method: "POST", url: `${hatBase}/hat`, payload: { action: "take_off" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: `${hatBase}/hat`, payload: { action: "put_on" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: `${hatBase}/hat`, payload: { action: "wear" } })).statusCode).toBe(400);
    moveAlder(h, 4.5, -31);
    expect((await app.inject({ method: "POST", url: `${hatBase}/pickup`, payload: { prop_id: "hat:spare" } })).statusCode).toBe(200);
    const putOn = await app.inject({ method: "POST", url: `${hatBase}/hat`, payload: { action: "put_on" } });
    expect(putOn.statusCode).toBe(200);
    expect(json(putOn).hat_on_alder).toBe(true);
    expect(json(putOn).prop.state).toMatchObject({ held_by: null, hand: null, worn_by: "alder" });
    const wornPickup = await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "hat:spare" } });
    expect(wornPickup.statusCode).toBe(409);
    expect(json(wornPickup).error.code).toBe("PROP_WORN");
    expect((await app.inject({ method: "POST", url: `${base}/hat`, payload: { action: "put_on" } })).statusCode).toBe(409);
    const takeOff = await app.inject({ method: "POST", url: `${hatBase}/hat`, payload: { action: "take_off" } });
    expect(takeOff.statusCode).toBe(200);
    expect(json(takeOff).hat_on_alder).toBe(false);
    expect(json(takeOff).hands.left.id).toBe("hat:spare");
    const notWorn = await app.inject({ method: "POST", url: `${hatBase}/hat`, payload: { action: "take_off" } });
    expect(notWorn.statusCode).toBe(409);
    expect(json(notWorn).error.code).toBe("NOT_WEARING");
  });

  it("drops all held props when the identified WebSocket disconnects", async () => {
    const h = setup();
    const hub = new WsHub();
    const events: RealtimeEvent[] = [];
    hub.subscribe((event) => events.push(event));
    const app = Fastify({ logger: false });
    registerV21Routes(app, {
      config: h.config,
      store: h.store,
      engine: h.engine,
      hub,
      inventory: h.inventory,
      repository: h.repository,
      envelope: (payload) => ({ v: 1 as const, at: NOW_ISO, ...payload }),
      fail: (reply, status, code, message, extra) => reply.code(status).send({ error: { code, message, ...extra } }),
      nowIso: () => NOW_ISO,
      limiter: { check: () => ({ allowed: true, retryAfterSec: 0 }) },
      nowMs: () => T0,
    });
    const attached = attachRealtimeSocket(app, hub, () => ({ ok: true }), {
      onVisitorDisconnect: (visitorId) => {
        const dropped = h.hands.dropAll(visitorId);
        if (!dropped.ok) return;
        for (const prop of dropped.props) {
          hub.broadcast({ type: "world_props_updated", at: NOW_ISO, data: { prop } });
        }
      },
    });
    await app.listen({ port: 0, host: "127.0.0.1" });
    cleanups.push(async () => {
      attached.close();
      await app.close();
    });
    const address = app.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    expect(port).toBeGreaterThan(0);

    const base = "/api/v1/hands/WS%20Tester";
    expect((await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "item:brass_cup" } })).statusCode).toBe(200);
    moveAlder(h, -4.5, -27);
    expect((await app.inject({ method: "POST", url: `${base}/pickup`, payload: { prop_id: "item:paper_lantern" } })).statusCode).toBe(200);

    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/world?visitor_id=${encodeURIComponent("WS Tester")}`);
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    });
    socket.close();
    const dropped = await waitFor(
      () =>
        !h.props.get("item:brass_cup")?.state.held_by &&
        !h.props.get("item:paper_lantern")?.state.held_by &&
        h.props.get("item:brass_cup")?.state.hand === null,
    );
    expect(dropped).toBe(true);
    expect(h.hands.view("WS Tester").hands).toEqual({ left: null, right: null });
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);
  });
});
