import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, type Decision } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WeatherSystem } from "../src/sim/WeatherSystem";
import { computeMood } from "../src/sim/NeedsSystem";
import { Autopilot } from "../src/sim/Autopilot";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { buildServer } from "../src/api/app";
import { WsHub } from "../src/api/wsHub";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import type { DecisionContext } from "../src/contracts";
import { makeConfig, makeContext, makeStore } from "./helpers/brainTestUtils";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 CET, Alder is awake
const tmpDirs: string[] = [];
const stores: AppDatabase[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) {
    try {
      store.close();
    } catch {
      // already closed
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

function makeEngineDir(options: { prefix?: string; seedPublic?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), options.prefix ?? "alders-rev3-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  if (options.seedPublic) {
    fs.mkdirSync(path.join(publicWebDir, "models", "items"), { recursive: true });
    fs.mkdirSync(path.join(publicWebDir, "images", "items"), { recursive: true });
    fs.writeFileSync(path.join(publicWebDir, "models", "items", "parchment_paper.glb"), "glb");
    fs.writeFileSync(path.join(publicWebDir, "images", "items", "parchment_paper.webp"), "webp");
  }
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "rev3.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  const store = new AppDatabase(config);
  stores.push(store);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 17 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  return { config, store, engine, dir, publicWebDir };
}

function decision(overrides: Partial<Decision> = {}): Decision {
  return DecisionSchema.parse({
    feeling_words: "Curious and steady",
    thought: "I try one careful thing.",
    moves: [
      {
        action: "speak_aloud",
        target: null,
        speech: "The ink is fresh tonight.",
        params: {},
        why: "A small test.",
      },
    ],
    ...overrides,
  });
}

function runUntilIdle(engine: WorldEngine, maxSeconds = 240): void {
  for (let i = 0; i < maxSeconds; i += 1) {
    engine.advance(1, { persistEvery: 0 });
    if (engine.getNow().doing.action === null) return;
  }
}

describe("revision 3: weather, limits and live state", () => {
  it("weather changes the choice and its mood_modifier really changes mood", () => {
    const autopilot = new Autopilot(makeConfig());
    const baseCtx = makeContext(makeConfig());
    const weatherCtx = (weather: string, temp: number) =>
      makeContext(makeConfig(), {
        weather,
        weather_kind: weather,
        temperature_c: temp,
        active_requests: [],
        companion: { ...baseCtx.companion, mode: "roaming", flipped_since_minute: null },
        available_actions: baseCtx.available_actions.filter(
          (action) => !action.requires && (action.kind === "location" || action.action === "roam"),
        ),
      } as Partial<DecisionContext>);
    const clear = autopilot.chooseDecision(weatherCtx("clear", 15))!;
    const rain = autopilot.chooseDecision(weatherCtx("rain", 6))!;
    expect(DecisionSchema.safeParse(clear).success).toBe(true);
    expect(DecisionSchema.safeParse(rain).success).toBe(true);
    expect(rain.moves[0]!.action).not.toBe(clear.moves[0]!.action);
    expect(rain.thought.toLowerCase()).toMatch(/rain|cold|indoor/);

    const config = makeConfig();
    const needs = { rest: 0.5, curiosity: 0.5, social: 0.5, expression: 0.5, quiet: 0.5, food: 0.5, stimulation: 0.5 };
    const sunny = computeMood(needs, 0, 0.06, config.needs);
    const storm = computeMood(needs, 0, -0.13, config.needs);
    expect(sunny).toBeGreaterThan(storm);
    expect(sunny - storm).toBeCloseTo(0.19, 5);

    const weather = new WeatherSystem(config.weather, 3);
    const { engine, config: engineConfig } = makeEngineDir();
    const now = engine.getNow();
    const expected = weather.weatherFor(now.world.day, now.world.minute);
    expect(now.world.mood_modifier).toBeCloseTo(expected.modifier, 5);
    expect(now.world.weather_kind).toBe(expected.kind);
    expect(now.crafting_limits).toMatchObject({
      max_total_items: engineConfig.craftingLimits.max_total_items,
      max_new_items_per_day: engineConfig.craftingLimits.max_new_items_per_day,
    });
  });

  it("exposes mood_modifier and crafting limits on /api/v1/now and /api/v1/inventory", async () => {
    const { config, store, engine, publicWebDir } = makeEngineDir();
    const hub = new WsHub();
    const worker = new DecisionWorker({ config, store, engine, onEvent: () => undefined });
    const app = await buildServer({
      config: { ...config, publicWebDir },
      store,
      engine,
      worker,
      hub,
      rateLimit: { maxPerWindow: 100, maxPerDay: 1000 },
      now: () => new Date(T0).toISOString(),
    });
    const now = (await app.inject({ method: "GET", url: "/api/v1/now" })).json() as {
      world: { mood_modifier?: number; weather_kind?: string };
      crafting_limits?: { max_total_items: number; max_brewed_per_day: number };
    };
    expect(typeof now.world.mood_modifier).toBe("number");
    expect(typeof now.world.weather_kind).toBe("string");
    expect(now.crafting_limits?.max_total_items).toBe(config.craftingLimits.max_total_items);
    expect(now.crafting_limits?.max_brewed_per_day).toBe(config.craftingLimits.max_brewed_per_day);

    const inv = (await app.inject({ method: "GET", url: "/api/v1/inventory" })).json() as {
      crafting_limits?: { max_total_items: number; total_items: number; new_items_today: number };
      catalog?: Array<{ slug: string; asset_status: string }>;
    };
    expect(inv.crafting_limits?.max_total_items).toBe(config.craftingLimits.max_total_items);
    expect(inv.crafting_limits?.total_items).toBeGreaterThanOrEqual(0);
    expect(inv.crafting_limits?.new_items_today).toBe(0);
    worker.stop();
    await app.close();
  });

  it("marks a prebuilt parchment asset ready in the item-forge catalog without a duplicate job", () => {
    const { config, store, publicWebDir } = makeEngineDir({ seedPublic: true });
    const inventory = new InventoryEngine(store, {
      publicWebDir,
      limits: config.craftingLimits,
    });
    const parchment = inventory.getCatalogItem("parchment_paper");
    expect(parchment?.asset_status).toBe("ready");
    expect(parchment?.model_glb_url).toBe("/models/items/parchment_paper.glb");
    expect(parchment?.photo_url).toBe("/images/items/parchment_paper.webp");
    expect(inventory.listJobs?.({ status: "queued" }) ?? []).toHaveLength(0);
  });

  it("does not advertise a ready model or photo whose file is missing", () => {
    const { config, store, publicWebDir } = makeEngineDir();
    const inventory = new InventoryEngine(store, {
      publicWebDir,
      limits: config.craftingLimits,
    });
    inventory.ensureSeedCatalog(1, new Date(T0).toISOString());
    store.raw
      .prepare(
        "UPDATE item_catalog SET asset_status = 'ready', model_glb_url = '/models/items/glass_bead.glb', photo_url = '/images/items/glass_bead.webp' WHERE slug = 'glass_bead'",
      )
      .run();
    const bead = inventory.getCatalogItem("glass_bead");
    expect(bead?.asset_status).toBe("placeholder");
    expect(bead?.model_glb_url).toBeNull();
    expect(bead?.photo_url).toBeNull();
    const listed = inventory.listInventory(new Date(T0).toISOString()).catalog.find((item) => item.slug === "glass_bead");
    expect(listed?.asset_status).toBe("placeholder");
    expect(listed?.model_glb_url).toBeNull();
  });

  it("blocks repeated thoughts and speech back-to-back and carries recent lines into context and prompt", () => {
    const { config, engine } = makeEngineDir();
    const thought = "I watch the lamps and count the quiet.";
    const speech = "The ink is fresh tonight.";

    expect(
      engine.applyDecision(decision({ thought, moves: [{ action: "speak_aloud", target: null, speech, params: {}, why: "Test." }] }), {
        source: "small_model",
        trigger: "action_complete",
      }).accepted,
    ).toBe(1);
    runUntilIdle(engine);
    const first = engine.getNow();
    expect(first.thought).toBe(thought);
    expect(first.speech).toBe(speech);

    expect(
      engine.applyDecision(decision({ thought, moves: [{ action: "speak_aloud", target: null, speech, params: {}, why: "Test again." }] }), {
        source: "small_model",
        trigger: "action_complete",
      }).accepted,
    ).toBe(1);
    runUntilIdle(engine);
    const second = engine.getNow();
    expect(second.thought).not.toBe(thought);
    expect(second.thought.length).toBeGreaterThan(0);
    expect(second.speech).not.toBe(speech);
    expect(second.speech).toBeTruthy();

    const context = engine.getDecisionContext("idle");
    expect(context.recent_thoughts?.[0]).toBe(second.thought);
    expect(context.recent_thoughts).toContain(thought);
    expect(context.recent_speech).toContain(speech);

    const builder = new PromptBuilder(config, makeStore(config));
    const payload = JSON.parse(
      builder.buildDecisionMessages(
        makeContext(config, {
          recent_thoughts: [thought],
          recent_speech: [speech],
          retrieved_facts: [{ ref: "b:7", kind: "belief", summary: "The lamps keep the dark gentle." }],
        }),
      )[1]?.content ?? "{}",
    ) as {
      recent_thoughts?: string[];
      recent_speech?: string[];
      top_facts?: Array<{ ref: string; summary: string }>;
      compass?: string;
    };
    expect(payload.recent_thoughts).toContain(thought);
    expect(payload.recent_speech).toContain(speech);
    expect(payload.top_facts).toEqual([
      { ref: "b:7", kind: "belief", summary: "The lamps keep the dark gentle." },
    ]);
    expect(builder.estimateTokens(builder.buildDecisionMessages(makeContext(config)))).toBeLessThan(2200);
  });

  it("replaces a saved legacy Dutch thought with English on restore", () => {
    const { config, store } = makeEngineDir({ prefix: "alders-rev3-restore-" });
    store.saveAgentState({
      world_day: 3,
      world_minute: 1080,
      is_sleeping: 0,
      current_location: "roost",
      current_action: null,
      action_started_at: null,
      action_ends_at: null,
      pos_x: 0,
      pos_y: 0,
      pos_z: 0,
      thought: "Het is ochtend. Ik trek me terug in De Roost.",
      speech: "De inkt is nog nat.",
      speech_expires_at: null,
      feeling_words: "rustig en oplettend",
      mood: 0.2,
      energy: 0.6,
      need_rest: 0.5,
      need_curiosity: 0.5,
      need_social: 0.5,
      need_expression: 0.5,
      need_quiet: 0.5,
      need_food: 0.5,
      need_stimulation: 0.5,
      weather_mood_modifier: 0,
      updated_at: new Date(T0).toISOString(),
    } as Parameters<typeof store.saveAgentState>[0]);
    const restored = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 17 });
    const now = restored.getNow();
    expect(now.thought).toMatch(/^[A-Za-z]/);
    expect(now.thought).not.toMatch(/Het is|Ik trek|De Roost/);
    expect(now.thought.length).toBeGreaterThan(10);
    expect(now.feeling.words).toMatch(/^[A-Za-z ]+$/);
    expect(now.feeling.words).not.toMatch(/rustig|oplettend|kalm|helder/i);
  });
});
