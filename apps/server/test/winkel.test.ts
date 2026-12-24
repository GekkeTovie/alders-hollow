import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { ledgerBalance } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";
import { EconomyEngine } from "../src/sim/EconomyEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { WinkelEngine } from "../src/sim/WinkelEngine";
import { buildServer } from "../src/api/app";
import type { DecisionWorkerPort, LlmRuntimeStatus, WorldStore } from "../src/contracts";
import { WsHub } from "../src/api/wsHub";
import { MakerRequestStore } from "../src/maker/MakerRequestStore";

const NOW_ISO = "2026-12-24T20:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);
const tmpDirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    try {
      await cleanup?.();
    } catch {
      // best effort
    }
  }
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

function makeConfig(options: { target?: number } = {}): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-winkel-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const base = loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "winkel.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  return {
    ...base,
    winkel:
      options.target === undefined
        ? base.winkel
        : { ...base.winkel, goal: { ...base.winkel.goal, target_embers: options.target } },
  };
}

function drawingContent(title: string): string {
  return JSON.stringify({
    v: 1,
    type: "drawing",
    width: 20,
    height: 20,
    seed: 1,
    title,
    shapes: [{ type: "circle", cx: 10, cy: 10, r: 4, brush: "ink", color: "lantern", opacity: 1 }],
  });
}

function seedDrawing(store: AppDatabase, title: string, day = 3): number {
  return store.insertArtifact({
    kind: "drawing",
    title,
    content: drawingContent(title),
    world_day: day,
    created_at: NOW_ISO,
  }).id;
}

async function setup(
  options: {
    target?: number;
    drawings?: string[];
    extraArtifacts?: Array<{ kind: "diary" | "compass" | "code" | "music_patch"; title: string }>;
    rateLimit?: { maxPerWindow?: number; maxPerDay?: number };
  } = {},
) {
  const config = makeConfig(options);
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs: NOW_MS, tickMs: 1000, seed: 42 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  const inventory = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => NOW_ISO,
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
  });
  inventory.ensureSeedCatalog(engine.getWorldDay(), NOW_ISO);
  const economy = new EconomyEngine(store, inventory, {
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
  });
  const drawingIds = (options.drawings ?? ["Moon over the Hollow", "The brass key"]).map((title) => seedDrawing(store, title));
  for (const extra of options.extraArtifacts ?? []) {
    store.insertArtifact({ kind: extra.kind, title: extra.title, content: "private", world_day: 3, created_at: NOW_ISO });
  }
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
    now: () => NOW_ISO,
    rateLimit: options.rateLimit,
    makerRequests: new MakerRequestStore({
      filePath: path.join(os.tmpdir(), `alders-winkel-maker-${Date.now()}-${Math.random()}.json`),
      limits: { cooldownCycles: 5, maxOpenRequests: 2 },
    }),
  });
  cleanups.push(async () => {
    await app.close();
    store.close();
  });
  return { config, store, engine, economy, app, drawingIds };
}

describe("Alder's Winkel en beurs", () => {
  it("toont de lege winkel met het spaardoel en de beurs", async () => {
    const h = await setup({ drawings: [] });
    const res = await h.app.inject({ method: "GET", url: "/api/v1/shop" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json();
    expect(body.v).toBe(1);
    expect(body.shop.name).toBe("Alder's Winkel");
    expect(body.shop.currency).toBe("ember");
    expect(body.shop.items).toEqual([]);
    expect(body.shop.available_count).toBe(0);
    expect(body.shop.sold_count).toBe(0);
    expect(body.shop.recent_sales).toEqual([]);
    expect(body.shop.goal).toMatchObject({
      id: "brass_spyglass",
      title: "A brass spyglass for The Roost",
      target_embers: 500,
      balance: 0,
      saved: 0,
      remaining: 500,
      progress: 0,
      reached: false,
    });
    expect(typeof body.shop.goal.why).toBe("string");
    expect(body.shop.goal.why.length).toBeGreaterThan(0);

    const purse = await h.app.inject({ method: "GET", url: "/api/v1/purse" });
    expect(purse.statusCode).toBe(200);
    expect(purse.headers["cache-control"]).toBe("no-store");
    expect(purse.json().purse).toEqual({ currency: "ember", balance: 0, goal: body.shop.goal });
  });

  it("toont nieuwste tekeningen als one-of-one prenten met prijs en inhoud", async () => {
    const h = await setup({
      drawings: ["Moon over the Hollow", "The brass key"],
      extraArtifacts: [{ kind: "diary", title: "Diary — Day 3" }],
    });
    const res = await h.app.inject({ method: "GET", url: "/api/v1/shop" });
    expect(res.statusCode).toBe(200);
    const shop = res.json().shop;
    expect(shop.items).toHaveLength(2);
    expect(shop.items.map((item: { title: string }) => item.title)).toEqual(["The brass key", "Moon over the Hollow"]);
    for (const item of shop.items) {
      expect(item).toMatchObject({
        kind: "drawing",
        price: 12,
        status: "available",
        claimed_by: null,
        claimed_at: null,
        sold_day: null,
      });
      expect(JSON.parse(item.content).type).toBe("drawing");
      expect(item.artifact_id).toBeGreaterThan(0);
      expect(item.created_day).toBe(3);
    }
    expect(shop.available_count).toBe(2);
    expect(shop.sold_count).toBe(0);
  });

  it("claimt een prent: boekt Embers in het grootboek, markeert de prent verkocht en weigert een tweede claim", async () => {
    const h = await setup();
    const artifactId = h.drawingIds[0]!;
    const claim = await h.app.inject({
      method: "POST",
      url: "/api/v1/shop/claim",
      payload: { artifact_id: artifactId, visitor_name: "Merel" },
    });
    expect(claim.statusCode).toBe(201);
    expect(claim.headers["cache-control"]).toBe("no-store");
    const body = claim.json();
    expect(body.sale).toMatchObject({
      artifact_id: artifactId,
      title: "Moon over the Hollow",
      buyer_name: "Merel",
      price: 12,
    });
    expect(body.sale.sold_at).toBe(NOW_ISO);
    expect(body.sale.world_day).toBeGreaterThanOrEqual(1);
    expect(body.purse.balance).toBe(12);
    expect(body.purse.goal).toMatchObject({ balance: 12, saved: 12, remaining: 488, progress: 0.024, reached: false });

    const after = (await h.app.inject({ method: "GET", url: "/api/v1/shop" })).json().shop;
    const sold = after.items.find((item: { artifact_id: number }) => item.artifact_id === artifactId);
    expect(sold.status).toBe("sold");
    expect(sold.claimed_by).toBe("Merel");
    expect(sold.claimed_at).toBe(NOW_ISO);
    expect(sold.sold_day).toBe(body.sale.world_day);
    expect(sold.price).toBe(12);
    expect(after.available_count).toBe(1);
    expect(after.sold_count).toBe(1);
    expect(after.goal.balance).toBe(12);
    expect(after.recent_sales).toEqual([body.sale]);

    // Ledger row is a real sale and the ledger invariant still holds.
    expect(h.economy.invariantOk()).toBe(true);
    const ledger = h.economy.ledger(10);
    expect(ledger[0]).toMatchObject({
      kind: "sale",
      item_slug: `print_${artifactId}`,
      quantity: 1,
      unit_price: 12,
      amount: 12,
      balance_after: 12,
      counterparty: "Merel",
    });
    expect(ledger[0]?.note).toContain(`Sold print #${artifactId}`);
    expect(ledger[0]?.note).toContain("Merel");
    expect(ledgerBalance(ledger)).toBe(12);

    const second = await h.app.inject({
      method: "POST",
      url: "/api/v1/shop/claim",
      payload: { artifact_id: artifactId, visitor_name: "Iemand" },
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("SOLD_OUT");
    expect(h.economy.balance()).toBe(12);
    expect(h.economy.ledger(10)).toHaveLength(1);
  });

  it("geeft 404 voor onbekende prenten en niet-aangeboden creaties en 400 voor ongeldige invoer", async () => {
    const h = await setup({
      extraArtifacts: [{ kind: "diary", title: "Diary — Day 3" }],
      rateLimit: { maxPerWindow: 50, maxPerDay: 100 },
    });
    const diary = h.store.listArtifacts({ kind: "diary", limit: 1 })[0]!;
    const cases: Array<{ payload: unknown; status: number; code?: string }> = [
      { payload: { artifact_id: 999999, visitor_name: "Merel" }, status: 404, code: "NOT_FOUND" },
      { payload: { artifact_id: diary.id, visitor_name: "Merel" }, status: 404, code: "NOT_FOUND" },
      { payload: { artifact_id: h.drawingIds[0], visitor_name: "" }, status: 400, code: "VALIDATION_ERROR" },
      { payload: { artifact_id: h.drawingIds[0], visitor_name: "M*" }, status: 400, code: "VALIDATION_ERROR" },
      { payload: { artifact_id: "1", visitor_name: "Merel" }, status: 400, code: "VALIDATION_ERROR" },
      { payload: { artifact_id: h.drawingIds[0], visitor_name: "Merel", extra: true }, status: 400, code: "VALIDATION_ERROR" },
    ];
    for (const item of cases) {
      const res = await h.app.inject({ method: "POST", url: "/api/v1/shop/claim", payload: item.payload as Record<string, unknown> });
      expect(res.statusCode, JSON.stringify(item.payload)).toBe(item.status);
      expect(res.json().error.code).toBe(item.code);
    }
    expect(h.economy.balance()).toBe(0);
    expect(h.economy.ledger(10)).toHaveLength(0);
  });

  it("laat het spaardoel bereiken wanneer de beurs het doelbedrag haalt", async () => {
    const h = await setup({ target: 24, drawings: ["Print A", "Print B", "Print C"] });
    for (const id of h.drawingIds.slice(0, 2)) {
      const res = await h.app.inject({ method: "POST", url: "/api/v1/shop/claim", payload: { artifact_id: id, visitor_name: "Merel" } });
      expect(res.statusCode).toBe(201);
    }
    const purse = (await h.app.inject({ method: "GET", url: "/api/v1/purse" })).json().purse;
    expect(purse.balance).toBe(24);
    expect(purse.goal).toMatchObject({ target_embers: 24, balance: 24, saved: 24, remaining: 0, progress: 1, reached: true });
    const third = await h.app.inject({
      method: "POST",
      url: "/api/v1/shop/claim",
      payload: { artifact_id: h.drawingIds[2], visitor_name: "Merel" },
    });
    expect(third.statusCode).toBe(201);
    expect(third.json().purse.goal).toMatchObject({ balance: 36, saved: 24, remaining: 0, progress: 1, reached: true });
    expect(h.economy.invariantOk()).toBe(true);
  });

  it("beperkt claims per IP met een 429 en Retry-After", async () => {
    const h = await setup({ drawings: ["Print A", "Print B", "Print C"], rateLimit: { maxPerWindow: 2, maxPerDay: 100 } });
    for (const id of h.drawingIds.slice(0, 2)) {
      const res = await h.app.inject({ method: "POST", url: "/api/v1/shop/claim", payload: { artifact_id: id, visitor_name: "Merel" } });
      expect(res.statusCode).toBe(201);
    }
    const limited = await h.app.inject({
      method: "POST",
      url: "/api/v1/shop/claim",
      payload: { artifact_id: h.drawingIds[2], visitor_name: "Merel" },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe("RATE_LIMITED");
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect(h.economy.balance()).toBe(24);
    expect(h.store.getArtifact(h.drawingIds[2]!)).not.toBeNull();
  });

  it("houdt de winkel bruikbaar zonder verkoopregels in een verse database en bij hergebruik van dezelfde prent-ID", async () => {
    const config = makeConfig();
    const store = new AppDatabase(config);
    store.initLockedSheet(config.character.character_sheet_locked);
    const id = seedDrawing(store, "Only print");
    const inventory = new InventoryEngine(store, {
      publicWebDir: config.publicWebDir,
      limits: config.craftingLimits,
      now: () => NOW_ISO,
      recipes: config.crafting.recipes,
      runes: config.runes.recipes,
    });
    const economy = new EconomyEngine(store, inventory, { recipes: config.crafting.recipes, runes: config.runes.recipes });
    const winkel = new WinkelEngine(store, economy, config.winkel);
    const first = winkel.claim({ artifact_id: id, visitor_name: "Merel", nowIso: NOW_ISO, day: 3 });
    expect("error" in first).toBe(false);
    const second = winkel.claim({ artifact_id: id, visitor_name: "Merel", nowIso: NOW_ISO, day: 3 });
    expect(second).toMatchObject({ ok: false, error: "sold_out" });
    expect(store.raw.prepare("SELECT COUNT(*) AS c FROM winkel_sales").get()).toMatchObject({ c: 1 });
    expect(economy.invariantOk()).toBe(true);
    store.close();
  });
});
