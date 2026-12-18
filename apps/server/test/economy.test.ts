import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  DecisionSchema,
  ECHO_DAILY_BUDGET,
  computeItemPrice,
  ledgerBalance,
  type Decision,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";
import { EconomyEngine } from "../src/sim/EconomyEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { buildServer } from "../src/api/app";
import type { DecisionWorkerPort, LlmRuntimeStatus, WorldStore } from "../src/contracts";
import { WsHub } from "../src/api/wsHub";
import { MakerRequestStore } from "../src/maker/MakerRequestStore";

const TOKEN = "economy-test-token";
const NIGHT_ISO = "2026-12-16T20:00:00.000Z"; // 21:00 Amsterdam
const DAY_ISO = "2026-12-16T15:30:00.000Z"; // 16:30 Amsterdam (awake, before Echo opens)
const NIGHT_MS = Date.parse(NIGHT_ISO);
const DAY_MS = Date.parse(DAY_ISO);
const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
  }
});

function makeConfig(): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-economy-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const base = loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "economy.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
      TRELLIS_WORKER_TOKEN: TOKEN,
    },
  });
  return {
    ...base,
    craftingLimits: {
      ...base.craftingLimits,
      max_total_items: 5000,
      max_new_items_per_day: 1000,
      max_brewed_per_day: 100,
      max_crafted_per_day: 1000,
    },
  };
}

function setup(nowMs = NIGHT_MS) {
  const config = makeConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const inv = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => new Date(nowMs).toISOString(),
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
  });
  inv.ensureSeedCatalog(1, new Date(nowMs).toISOString());
  const economy = new EconomyEngine(store, inv, {
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
  });
  return { config, store, inv, economy };
}

function give(inv: InventoryEngine, items: Record<string, number>, day = 1, nowIso = NIGHT_ISO): void {
  for (const [slug, quantity] of Object.entries(items)) {
    const added = inv.addItem({
      slug,
      quantity,
      storage_slot: "satchel",
      source: "scavenged",
      day,
      nowIso,
    });
    expect(added, slug).not.toBeNull();
  }
}

function decision(moves: Array<Record<string, unknown>>): Decision {
  return DecisionSchema.parse({
    feeling_words: "Steady and warm",
    thought: "I trade at the night market.",
    moves: moves.map((move) => ({ params: {}, speech: null, target: null, why: "Trade with Echo.", ...move })),
  });
}

function runDecision(engine: WorldEngine, moves: Array<Record<string, unknown>>, maxSeconds = 600): void {
  const result = engine.applyDecision(decision(moves), {
    source: "small_model",
    model_name: "test-model",
    prompt_tokens: 1,
    completion_tokens: 1,
    latency_ms: 1,
    trigger: "action_complete",
  });
  expect(result.accepted).toBe(1);
  for (let i = 0; i < maxSeconds; i += 1) {
    engine.advance(1, { persistEvery: 0 });
    if (engine.getNow().doing.action === null) return;
  }
  throw new Error("action did not finish in time");
}

function payloadFor(store: AppDatabase, action: string): Record<string, unknown> {
  const logs = store.listActionLogs().filter((l) => l.action_type === action);
  expect(logs.length, action).toBeGreaterThan(0);
  return JSON.parse(logs[0]!.payload_json ?? "{}") as Record<string, unknown>;
}

describe("Fase 5: Ember economy and Echo", () => {
  it("sells copper_sickle to Echo for 85% of the price, charges the stand fee once and keeps ledger == balance", () => {
    const { store, inv, economy } = setup();
    give(inv, { copper_sickle: 2 });
    const first = economy.sellItem({ item_slug: "copper_sickle", quantity: 1, day: 1, nowIso: NIGHT_ISO });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("sale failed");
    expect(first.payout).toBe(23);
    expect(first.fee).toBe(2);
    expect(first.balance).toBe(21);
    expect(inv.getQuantity("copper_sickle", "satchel")).toBe(1);

    const second = economy.sellItem({ item_slug: "copper_sickle", quantity: 1, day: 1, nowIso: NIGHT_ISO });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("second sale failed");
    expect(second.payout).toBe(22);
    expect(second.fee).toBe(0);
    expect(second.balance).toBe(43);
    expect(inv.getQuantity("copper_sickle", "satchel")).toBe(0);

    const ledger = economy.ledger(50);
    expect(ledger.some((e) => e.kind === "fee" && e.amount === -2)).toBe(true);
    expect(ledgerBalance(ledger)).toBe(economy.balance());
    expect(economy.invariantOk()).toBe(true);
    expect(ledger.every((e) => e.balance_after >= 0)).toBe(true);
    store.close();
  });

  it("raises the price 20% for an open bounty and pays it out", () => {
    const { store, inv, economy } = setup();
    give(inv, { copper_sickle: 2 });
    store.raw
      .prepare("INSERT INTO bounties (title, prompt_text, status, created_day) VALUES (?, ?, 'open', 1)")
      .run("Copper sickle for the garden", "A sturdy copper sickle would help.");
    expect(economy.isDemanded("copper_sickle")).toBe(true);
    const sale = economy.sellItem({ item_slug: "copper_sickle", quantity: 1, day: 1, nowIso: NIGHT_ISO });
    expect(sale.ok).toBe(true);
    if (!sale.ok) throw new Error("sale failed");
    const expectedPrice = computeItemPrice({
      materialCost: 15,
      craftFactor: 1.8,
      durationSec: 80,
      inDemand: true,
    });
    expect(expectedPrice).toBe(34);
    expect(sale.unit_prices[0]).toBe(Math.floor(34 * 0.85));
    expect(sale.demand).toBe(true);
    store.close();
  });

  it("enforces Echo daily sales limit, daily budget of 120 and trading mastery", () => {
    const { store, inv, economy } = setup();
    give(inv, { copper_sickle: 12 });
    let sold = 0;
    for (let i = 0; i < 12; i += 1) {
      const res = economy.sellItem({ item_slug: "copper_sickle", quantity: 1, day: 1, nowIso: NIGHT_ISO, tradeLevel: 1 });
      if (res.ok) sold += 1;
      else expect(res.error).toBe("daily_sales_limit");
    }
    expect(sold).toBe(6);
    expect(economy.echoStatus(1, 1).remaining_sales).toBe(0);
    expect(economy.echoStatus(1, 1).budget_spent).toBeLessThanOrEqual(ECHO_DAILY_BUDGET);
    expect(economy.echoStatus(1, 2).max_sales_today).toBe(7);
    expect(economy.echoStatus(1, 4).max_sales_today).toBe(9);
    store.close();

    const { store: store2, inv: inv2, economy: eco2 } = setup();
    give(inv2, { bronze_sword: 6 }, 1);
    const errors: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = eco2.sellItem({ item_slug: "bronze_sword", quantity: 1, day: 1, nowIso: NIGHT_ISO });
      if (!res.ok) errors.push(res.error);
    }
    expect(errors).toContain("daily_budget");
    expect(eco2.echoStatus(1, 1).budget_spent).toBeLessThanOrEqual(ECHO_DAILY_BUDGET);
    expect(eco2.balance()).toBeGreaterThanOrEqual(0);
    expect(eco2.invariantOk()).toBe(true);
    store2.close();
  });

  it("buys raw materials from Echo at 1.5x base value and never allows a negative balance", () => {
    const { store, inv, economy } = setup();
    const broke = economy.buyItem({ item_slug: "copper_ingot", quantity: 1, day: 1, nowIso: NIGHT_ISO });
    expect(broke.ok).toBe(false);
    if (!broke.ok) expect(broke.error).toBe("insufficient_funds");
    expect(economy.balance()).toBe(0);

    give(inv, { copper_sickle: 1 });
    const sale = economy.sellItem({ item_slug: "copper_sickle", quantity: 1, day: 1, nowIso: NIGHT_ISO });
    expect(sale.ok).toBe(true);
    expect(economy.balance()).toBe(21);

    const finished = economy.buyItem({ item_slug: "copper_sickle", quantity: 1, day: 1, nowIso: NIGHT_ISO });
    expect(finished.ok).toBe(false);
    if (!finished.ok) expect(finished.error).toBe("not_material");

    const buy = economy.buyItem({ item_slug: "copper_ingot", quantity: 2, day: 1, nowIso: NIGHT_ISO });
    expect(buy.ok).toBe(true);
    if (!buy.ok) throw new Error("buy failed");
    expect(buy.unit_price).toBe(8);
    expect(buy.total).toBe(16);
    expect(buy.balance).toBe(5);
    expect(inv.getQuantity("copper_ingot", "satchel")).toBe(2);
    expect(economy.invariantOk()).toBe(true);

    const tooMuch = economy.buyItem({ item_slug: "copper_ingot", quantity: 1, day: 1, nowIso: NIGHT_ISO });
    expect(tooMuch.ok).toBe(false);
    if (!tooMuch.ok) expect(tooMuch.error).toBe("insufficient_funds");
    expect(economy.balance()).toBe(5);
    store.close();
  });

  it("averages 15-35 Embers net per day over a 10-day simulation without a negative balance or leftover sales", () => {
    const { store, inv, economy } = setup();
    const nets: number[] = [];
    let previous = economy.balance();
    for (let day = 1; day <= 10; day += 1) {
      give(inv, { copper_sickle: 1 }, day);
      const res = economy.sellItem({
        item_slug: "copper_sickle",
        quantity: 1,
        day,
        nowIso: new Date(NIGHT_MS + day * 86400000).toISOString(),
      });
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error("sale failed");
      expect(economy.balance()).toBeGreaterThanOrEqual(previous);
      nets.push(economy.balance() - previous);
      previous = economy.balance();
      expect(economy.balance()).toBeGreaterThanOrEqual(0);
    }
    const avg = nets.reduce((sum, n) => sum + n, 0) / nets.length;
    expect(avg).toBeGreaterThanOrEqual(15);
    expect(avg).toBeLessThanOrEqual(35);
    expect(avg).toBe(21);
    const left = store.raw.prepare("SELECT COUNT(*) AS c FROM inventory_items WHERE item_slug = 'copper_sickle'").get() as { c: number };
    expect(left.c).toBe(0);
    expect(economy.invariantOk()).toBe(true);
    store.close();
  });

  it("sells and buys through WorldEngine actions at night, awards trading xp and rejects daytime trades", () => {
    const config = makeConfig();
    const store = new AppDatabase(config);
    store.initLockedSheet(config.character.character_sheet_locked);
    const events: RealtimeEvent[] = [];
    const engine = new WorldEngine(config, store, { nowMs: NIGHT_MS, tickMs: 1000, seed: 42 });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: (event) => events.push(event) });
    const inv = new InventoryEngine(store, {
      publicWebDir: config.publicWebDir,
      limits: config.craftingLimits,
      now: () => NIGHT_ISO,
      recipes: config.crafting.recipes,
      runes: config.runes.recipes,
    });
    inv.ensureSeedCatalog(1, NIGHT_ISO);
    give(inv, { copper_sickle: 2 });

    runDecision(engine, [{ action: "sell_item", params: { item_slug: "copper_sickle" }, why: "Sell a sickle to Echo." }]);
    const salePayload = payloadFor(store, "sell_item");
    expect(salePayload.economy_kind).toBe("sale");
    expect(salePayload.payout).toBe(23);
    expect(salePayload.fee).toBe(2);
    expect(salePayload.balance).toBe(21);
    expect(salePayload.profession).toBe("trading");
    expect(salePayload.profession_xp).toBe(3);
    expect(store.raw.prepare("SELECT balance FROM economy_account WHERE id = 1").get()).toEqual({ balance: 21 });
    expect(events.some((e) => e.type === "economy_updated")).toBe(true);

    runDecision(engine, [{ action: "buy_item", params: { item_slug: "copper_ingot" }, why: "Buy copper from Echo." }]);
    const buyPayload = payloadFor(store, "buy_item");
    expect(buyPayload.economy_kind).toBe("purchase");
    expect(buyPayload.total).toBe(8);
    expect(buyPayload.balance).toBe(13);
    expect(inv.getQuantity("copper_ingot", "satchel")).toBe(1);

    const now = engine.getNow(NIGHT_ISO);
    expect((now as unknown as { economy?: { balance: number } }).economy?.balance).toBe(13);
    expect(
      (now as unknown as { professions?: Array<{ profession: string }> }).professions?.some((p) => p.profession === "trading"),
    ).toBe(true);
    store.close();

    const dayConfig = makeConfig();
    const dayStore = new AppDatabase(dayConfig);
    dayStore.initLockedSheet(dayConfig.character.character_sheet_locked);
    const dayEngine = new WorldEngine(dayConfig, dayStore, { nowMs: DAY_MS, tickMs: 1000, seed: 42 });
    dayEngine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const dayInv = new InventoryEngine(dayStore, {
      publicWebDir: dayConfig.publicWebDir,
      limits: dayConfig.craftingLimits,
      now: () => DAY_ISO,
      recipes: dayConfig.crafting.recipes,
      runes: dayConfig.runes.recipes,
    });
    dayInv.ensureSeedCatalog(1, DAY_ISO);
    give(dayInv, { copper_sickle: 1 }, 1, DAY_ISO);
    const rejected = dayEngine.applyDecision(
      decision([{ action: "sell_item", params: { item_slug: "copper_sickle" }, why: "Try to sell by day." }]),
      { source: "small_model", model_name: "test", prompt_tokens: 1, completion_tokens: 1, latency_ms: 1, trigger: "action_complete" },
    );
    expect(rejected.accepted).toBe(0);
    expect(rejected.rejected[0]?.reason).toContain("after dark");
    expect(dayInv.getQuantity("copper_sickle", "satchel")).toBe(1);
    dayStore.close();
  });

  it("exposes crafting and economy endpoints and guards trades with the worker token", async () => {
    const config = makeConfig();
    const store = new AppDatabase(config);
    store.initLockedSheet(config.character.character_sheet_locked);
    const engine = new WorldEngine(config, store, { nowMs: NIGHT_MS, tickMs: 1000, seed: 42 });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const inv = new InventoryEngine(store, {
      publicWebDir: config.publicWebDir,
      limits: config.craftingLimits,
      now: () => NIGHT_ISO,
      recipes: config.crafting.recipes,
      runes: config.runes.recipes,
    });
    inv.ensureSeedCatalog(1, NIGHT_ISO);
    give(inv, { copper_sickle: 1 });

    const worker = {
      start: () => undefined,
      stop: () => undefined,
      requestDecision: () => undefined,
      requestConsolidation: () => undefined,
      getLlmStatus: (): LlmRuntimeStatus => ({
        enabled: false,
        endpoint_host: "",
        small_model: "",
        big_model: "",
        timeout_ms: 0,
        circuit_open: false,
        last_latency_ms: null,
        last_success_at: null,
      }),
    } as unknown as DecisionWorkerPort;
    const hub = new WsHub();
    const app: FastifyInstance = await buildServer({
      config,
      store: store as unknown as WorldStore,
      engine,
      worker,
      hub,
      now: () => NIGHT_ISO,
      makerRequests: new MakerRequestStore({
        filePath: path.join(os.tmpdir(), `alders-economy-maker-${Date.now()}.json`),
        limits: { cooldownCycles: 5, maxOpenRequests: 2 },
      }),
    });
    try {
      const econRes = await app.inject({ method: "GET", url: "/api/v1/economy" });
      expect(econRes.statusCode).toBe(200);
      expect(econRes.json().balance).toBe(0);
      expect(econRes.json().currency).toBe("ember");
      expect(econRes.json().echo.daily_budget).toBe(120);

      const craftRes = await app.inject({ method: "GET", url: "/api/v1/crafting" });
      expect(craftRes.statusCode).toBe(200);
      const craft = craftRes.json();
      expect(craft.recipes.smithing.length).toBeGreaterThan(0);
      expect(craft.recipes.runecrafting.length).toBeGreaterThan(0);
      expect(Array.isArray(craft.recipes.alchemy)).toBe(true);
      expect(craft.professions.map((p: { profession: string }) => p.profession)).toEqual(
        expect.arrayContaining(["alchemy", "smithing", "runecrafting", "trading"]),
      );
      expect(craft.daily_yields_status.max_crafted_per_day).toBeGreaterThan(0);

      const invRes = await app.inject({ method: "GET", url: "/api/v1/inventory" });
      expect(invRes.statusCode).toBe(200);
      expect(Array.isArray(invRes.json().equipped)).toBe(true);
      expect(Array.isArray(invRes.json().professions)).toBe(true);

      const whoRes = await app.inject({ method: "GET", url: "/api/v1/who" });
      expect(whoRes.statusCode).toBe(200);
      expect(Array.isArray(whoRes.json().professions)).toBe(true);
      expect(whoRes.json().balance).toBe(0);

      const factsRes = await app.inject({ method: "GET", url: "/api/v1/facts" });
      expect(factsRes.statusCode).toBe(200);
      expect(factsRes.json().crafting.recipes_total).toBeGreaterThan(0);
      expect(factsRes.json().economy.currency).toBe("ember");
      expect(factsRes.json().economy.ledger_rows).toBe(0);

      const unauth = await app.inject({ method: "POST", url: "/api/v1/economy/sell", payload: { item_slug: "copper_sickle" } });
      expect(unauth.statusCode).toBe(401);

      const auth = { authorization: `Bearer ${TOKEN}` };
      const bad = await app.inject({
        method: "POST",
        url: "/api/v1/economy/sell",
        headers: auth,
        payload: { item_slug: "copper_sickle", quantity: 9 },
      });
      expect(bad.statusCode).toBe(400);

      const sale = await app.inject({
        method: "POST",
        url: "/api/v1/economy/sell",
        headers: auth,
        payload: { item_slug: "copper_sickle" },
      });
      expect(sale.statusCode).toBe(200);
      expect(sale.json().balance).toBe(21);
      expect(sale.json().kind).toBe("sale");
      expect(sale.json().entries.length).toBe(2);

      const buy = await app.inject({
        method: "POST",
        url: "/api/v1/economy/buy",
        headers: auth,
        payload: { item_slug: "copper_ingot", quantity: 1 },
      });
      expect(buy.statusCode).toBe(200);
      expect(buy.json().balance).toBe(13);
      expect(buy.json().kind).toBe("purchase");

      const after = await app.inject({ method: "GET", url: "/api/v1/economy" });
      expect(after.json().balance).toBe(13);
      expect(after.json().ledger.length).toBe(3);
      expect(after.json().day_totals.income).toBe(23);
      expect(after.json().day_totals.expenses).toBe(10);
      expect(after.json().echo.sales_today).toBe(1);
    } finally {
      await app.close();
      store.close();
    }
  });
});
