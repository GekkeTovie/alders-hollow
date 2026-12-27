import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { ledgerBalance, parseInteriorRoom } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { EconomyEngine } from "../src/sim/EconomyEngine";
import { BankEngine } from "../src/sim/BankEngine";
import { InteriorSystem } from "../src/sim/InteriorSystem";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { registerBankRoutes } from "../src/api/bankRoutes";

const NOW_ISO = "2026-12-27T20:00:00.000Z";
const TOKEN = "bank-test-worker-token";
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-bank-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "bank.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
      TRELLIS_WORKER_TOKEN: TOKEN,
    },
  });
}

function setup(balance = 120) {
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
  const economy = new EconomyEngine(store, inventory, {
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
  });
  if (balance > 0) {
    const sale = economy.recordVisitorSale({
      artifact_id: 1,
      title: "Test print",
      buyer_name: "Tester",
      price: balance,
      day: 4,
      nowIso: NOW_ISO,
    });
    if ("error" in sale) throw new Error(sale.message);
  }
  const bank = new BankEngine(store, economy, config.bank, inventory);
  cleanups.push(() => store.close());
  return { config, store, inventory, economy, bank };
}

function makeApp(h: ReturnType<typeof setup>): FastifyInstance {
  const app = Fastify({ logger: false });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    const status = typeof error.statusCode === "number" ? error.statusCode : 500;
    return reply.code(status).send({ error: error.message });
  });
  registerBankRoutes(app, {
    config: h.config,
    store: h.store,
    engine: { getWorldDay: () => 4 } as unknown as Parameters<typeof registerBankRoutes>[1]["engine"],
    inventory: h.inventory,
    envelope: (payload) => ({ v: 1 as const, at: NOW_ISO, ...payload }),
    fail: (reply, status, code, message, extra) => reply.code(status).send({ error: { code, message, ...extra } }),
    nowIso: () => NOW_ISO,
  });
  cleanups.push(() => app.close());
  return app;
}

describe("The Ember Bank engine", () => {
  it("starts with zero savings, the full purse spendable and the default goal", () => {
    const h = setup(120);
    const snap = h.bank.checkBalance(NOW_ISO);
    expect(snap.name).toBe("The Ember Bank");
    expect(snap.currency).toBe("ember");
    expect(snap.total).toBe(120);
    expect(snap.savings).toBe(0);
    expect(snap.spendable).toBe(120);
    expect(snap.goal).toMatchObject({
      id: "brass_spyglass",
      title: "A brass spyglass for The Roost",
      target_embers: 500,
      savings: 0,
      remaining: 500,
      progress: 0,
      reached: false,
    });
    expect(snap.ledger).toEqual([]);
  });

  it("sets Embers aside, caps deposits at spendable, and withdraws only from savings", () => {
    const h = setup(120);
    expect(h.bank.deposit({ amount: 0, day: 4, nowIso: NOW_ISO })).toMatchObject({ ok: false, error: "invalid_amount" });
    expect(h.bank.deposit({ amount: -5, day: 4, nowIso: NOW_ISO })).toMatchObject({ ok: false, error: "invalid_amount" });

    const first = h.bank.deposit({ amount: 50, day: 4, nowIso: NOW_ISO });
    if ("error" in first) throw new Error(first.message);
    expect(first.savings).toBe(50);
    expect(first.spendable).toBe(70);
    expect(first.total).toBe(120);
    expect(first.ledger[0]).toMatchObject({ kind: "deposit", amount: 50, savings_after: 50 });

    const tooMuch = h.bank.deposit({ amount: 100, day: 4, nowIso: NOW_ISO });
    expect(tooMuch).toMatchObject({ ok: false, error: "insufficient_spendable" });

    const withdrawn = h.bank.withdraw({ amount: 20, day: 4, nowIso: NOW_ISO });
    if ("error" in withdrawn) throw new Error(withdrawn.message);
    expect(withdrawn.savings).toBe(30);
    expect(withdrawn.spendable).toBe(90);
    expect(withdrawn.ledger[0]).toMatchObject({ kind: "withdraw", amount: -20, savings_after: 30 });

    expect(h.bank.withdraw({ amount: 100, day: 4, nowIso: NOW_ISO })).toMatchObject({ ok: false, error: "insufficient_savings" });
    expect(h.economy.balance()).toBe(120);
    expect(h.economy.invariantOk()).toBe(true);
    expect(ledgerBalance(h.economy.ledger(1000))).toBe(120);
  });

  it("sets a savings goal and tracks progress against savings", () => {
    const h = setup(120);
    const invalid = h.bank.setSavingsGoal({ title: "x", target_embers: 0, day: 4, nowIso: NOW_ISO });
    expect(invalid).toMatchObject({ ok: false, error: "invalid_goal" });
    const goal = h.bank.setSavingsGoal({ title: "A new lens", target_embers: 100, why: "For the telescope", day: 4, nowIso: NOW_ISO });
    if ("error" in goal) throw new Error(goal.message);
    expect(goal.goal).toMatchObject({ title: "A new lens", target_embers: 100, savings: 0, remaining: 100, progress: 0, reached: false });
    const deposited = h.bank.deposit({ amount: 40, day: 4, nowIso: NOW_ISO });
    if ("error" in deposited) throw new Error(deposited.message);
    expect(deposited.goal).toMatchObject({ savings: 40, remaining: 60, progress: 0.4, reached: false });
    const filled = h.bank.deposit({ amount: 80, day: 4, nowIso: NOW_ISO });
    if ("error" in filled) throw new Error(filled.message);
    expect(filled.goal).toMatchObject({ savings: 120, remaining: 0, progress: 1, reached: true });
    expect(filled.ledger.some((entry) => entry.kind === "goal")).toBe(true);
  });

  it("places an order only from spendable Embers and records it in ledger and satchel", () => {
    const h = setup(120);
    const deposited = h.bank.deposit({ amount: 115, day: 4, nowIso: NOW_ISO });
    if ("error" in deposited) throw new Error(deposited.message);
    expect(deposited.spendable).toBe(5);

    // Night Dew costs 5 Embers; one order leaves the 115 saved untouched.
    const order = h.bank.placeOrder({ item_slug: "night_dew", quantity: 1, day: 4, nowIso: NOW_ISO });
    if ("error" in order) throw new Error(order.message);
    expect(order.order).toMatchObject({ item_slug: "night_dew", quantity: 1, total: 5, status: "placed" });
    expect(order.snapshot.total).toBe(115);
    expect(order.snapshot.savings).toBe(115);
    expect(order.snapshot.spendable).toBe(0);
    expect(order.snapshot.orders[0]).toMatchObject({ item_slug: "night_dew", total: 5 });
    expect(order.snapshot.ledger.some((entry) => entry.kind === "order" && entry.amount === -5)).toBe(true);
    expect(h.inventory.listInventory(NOW_ISO).satchel.some((row) => row.item_slug === "night_dew")).toBe(true);
    expect(h.economy.invariantOk()).toBe(true);
    expect(ledgerBalance(h.economy.ledger(1000))).toBe(115);

    // Reserved savings cannot be spent: a second order needs 5 spendable but none is left.
    const blocked = h.bank.placeOrder({ item_slug: "night_dew", quantity: 1, day: 4, nowIso: NOW_ISO });
    expect(blocked).toMatchObject({ ok: false, error: "insufficient_spendable" });
    expect(h.bank.placeOrder({ item_slug: "not_a_real_item", quantity: 1, day: 4, nowIso: NOW_ISO })).toMatchObject({
      ok: false,
      error: "unknown_item",
    });
    expect(h.economy.balance()).toBe(115);
  });

  it("turns Alder's bank prop actions into spoken lines and real balance changes", () => {
    const h = setup(50);
    const check = h.bank.applyAlderAction("check_balance", { day: 4, nowIso: NOW_ISO });
    expect(check?.ok).toBe(true);
    expect(check?.message).toContain("50 Embers");
    expect(check?.message).toContain("0 set aside");
    const deposit = h.bank.applyAlderAction("deposit", { day: 4, nowIso: NOW_ISO });
    expect(deposit?.ok).toBe(true);
    expect(deposit?.snapshot.savings).toBe(25);
    expect(deposit?.snapshot.spendable).toBe(25);
    expect(deposit?.message).toContain("25 saved");
    const goal = h.bank.applyAlderAction("set_savings_goal", {
      day: 4,
      nowIso: NOW_ISO,
      params: { title: "A brass compass", target_embers: 200 },
    });
    expect(goal?.ok).toBe(true);
    expect(goal?.message).toContain("A brass compass");
    expect(h.bank.applyAlderAction("unknown_action", { day: 4, nowIso: NOW_ISO })).toBeNull();
  });
});

describe("bank API and world config", () => {
  it("serves GET /api/v1/bank and worker-auth mutations with clean errors", async () => {
    const h = setup(80);
    const app = makeApp(h);
    const read = await app.inject({ method: "GET", url: "/api/v1/bank" });
    expect(read.statusCode).toBe(200);
    expect(read.headers["cache-control"]).toBe("no-store");
    expect(read.json().bank.total).toBe(80);
    expect(read.json().bank.spendable).toBe(80);

    const noAuth = await app.inject({ method: "POST", url: "/api/v1/bank/deposit", payload: { amount: 10 } });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.json().error.code).toBe("UNAUTHORIZED");

    const auth = { authorization: `Bearer ${TOKEN}` };
    expect((await app.inject({ method: "POST", url: "/api/v1/bank/deposit", headers: auth, payload: { amount: 0 } })).statusCode).toBe(400);
    const deposited = await app.inject({ method: "POST", url: "/api/v1/bank/deposit", headers: auth, payload: { amount: 30 } });
    expect(deposited.statusCode).toBe(200);
    expect(deposited.json().bank.savings).toBe(30);
    expect(deposited.json().deposited).toBe(30);

    const tooMuch = await app.inject({ method: "POST", url: "/api/v1/bank/deposit", headers: auth, payload: { amount: 100 } });
    expect(tooMuch.statusCode).toBe(409);
    expect(tooMuch.json().error.code).toBe("INSUFFICIENT_SPENDABLE");

    const goal = await app.inject({
      method: "POST",
      url: "/api/v1/bank/goal",
      headers: auth,
      payload: { title: "A quiet study lamp", target_embers: 90 },
    });
    expect(goal.statusCode).toBe(200);
    expect(goal.json().goal).toMatchObject({ title: "A quiet study lamp", target_embers: 90, savings: 30, remaining: 60 });

    const order = await app.inject({ method: "POST", url: "/api/v1/bank/order", headers: auth, payload: { item_slug: "night_dew" } });
    expect(order.statusCode).toBe(201);
    expect(order.json().order.item_slug).toBe("night_dew");
    expect(order.json().bank.total).toBe(75);
    expect(order.json().bank.savings).toBe(30);
    const unknown = await app.inject({ method: "POST", url: "/api/v1/bank/order", headers: auth, payload: { item_slug: "no_such_item" } });
    expect(unknown.statusCode).toBe(404);
  });

  it("loads the bank overlay, interior and collision as a reachable enterable building", () => {
    const h = setup(0);
    const loc = h.config.town.locations.find((item) => item.id === "bank");
    expect(loc).toBeTruthy();
    expect(loc?.prop_style).toBe("stone_bank_with_brass_vault_door");
    expect(h.config.town.waypoints?.some((wp) => wp.id === "bank")).toBe(false);
    expect(h.config.town.waypoint_graph?.bank).toEqual(expect.arrayContaining(["north_east_turn", "kitchen_garden"]));
    expect(h.config.town.waypoint_graph?.north_east_turn).toContain("bank");
    expect(h.config.bank.default_goal.target_embers).toBe(500);

    const root = h.config.rootDir;
    const rawRoom = JSON.parse(fs.readFileSync(path.join(root, "apps/server/config/interiors/bank.json"), "utf8"));
    const room = parseInteriorRoom(rawRoom);
    expect(room.building_id).toBe("bank");
    expect(room.location_id).toBe("bank");
    const actions = room.props.flatMap((prop) => prop.interactions.map((inter) => inter.action));
    expect(actions).toEqual(expect.arrayContaining(["deposit", "check_balance", "set_savings_goal"]));
    for (const prop of room.props) {
      expect(fs.existsSync(path.join(root, "apps/web/public", prop.model))).toBe(true);
    }
    const collision = JSON.parse(fs.readFileSync(path.join(root, "apps/server/config/collision-world.json"), "utf8"));
    expect(collision.buildings.bank.footprint).toEqual({ minX: 25, maxX: 35, minZ: -62.35, maxZ: -53.35 });
    expect(collision.buildings.bank.door).toMatchObject({ x: 30, z: -53.35, width: 1.7, height: 2.25 });

    const interiors = new InteriorSystem(h.config);
    expect(interiors.getRoom("bank")?.props.length).toBe(5);
    const bankRoom = interiors.getRoom("bank")!;
    for (const [x, z] of [
      [bankRoom.entry_point.x, bankRoom.entry_point.z],
      [bankRoom.exit_trigger.x, bankRoom.exit_trigger.z],
      ...bankRoom.props.map((prop) => [prop.interact_point[0], prop.interact_point[2]] as [number, number]),
    ]) {
      expect(interiors.isReachable("bank", x, z), `bank reachable ${x},${z}`).toBe(true);
    }
    expect(interiors.exteriorDoorFor("bank")).toMatchObject({ x: 30, z: -53.35 });
  });
});
