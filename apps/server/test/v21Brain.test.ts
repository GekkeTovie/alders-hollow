import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionV21Schema } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { AlchemyEngine } from "../src/brain/AlchemyEngine";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { isPreSleepMinute, isSleepMinute, minutesUntilSleep, promptNeeds, rhythmStateForMinute } from "../src/brain/rhythm";
import {
  chatResult,
  FakeEngine,
  FakeLlm,
  makeConfig,
  makeDecision,
  makeStore,
  waitFor,
  type FakeLlmHandler,
} from "./helpers/brainTestUtils";

const workers: DecisionWorker[] = [];
const dirs: string[] = [];
const dbs: AppDatabase[] = [];

afterEach(() => {
  for (const worker of workers.splice(0)) worker.stop();
  for (const db of dbs.splice(0)) {
    try {
      db.close();
    } catch {
      // already closed
    }
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function makeDbConfig(): { config: AppConfig; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-v21-brain-"));
  dirs.push(dir);
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "test.db"),
      LLM_ENABLED: "false",
    },
  });
  return { config, dir };
}

describe("v2.1 nocturnal rhythm", () => {
  const config = makeConfig();
  const rhythm = config.character.rhythm;

  it("is awake from 16:00 to 09:00 and asleep in the Roost from 09:00 to 16:00", () => {
    expect(rhythm.active_start_hour).toBe(16);
    expect(rhythm.active_end_hour).toBe(9);
    expect(isSleepMinute(15 * 60 + 59, rhythm)).toBe(true);
    expect(isSleepMinute(16 * 60, rhythm)).toBe(false);
    expect(isSleepMinute(8 * 60 + 59, rhythm)).toBe(false);
    expect(isSleepMinute(9 * 60, rhythm)).toBe(true);
    expect(isSleepMinute(12 * 60, rhythm)).toBe(true);
    expect(minutesUntilSleep(8 * 60 + 30, rhythm)).toBe(30);
    expect(minutesUntilSleep(12 * 60, rhythm)).toBe(0);
    expect(isPreSleepMinute(8 * 60 + 55, rhythm, 20)).toBe(true);
    expect(isPreSleepMinute(20 * 60, rhythm, 20)).toBe(false);
    expect(rhythmStateForMinute(rhythm, 12 * 60)).toMatchObject({
      sleeping: true,
      window: "sleep",
      phase: "daytime_sleep",
      label: "Daytime sleep",
      activity: 0,
    });
    expect(rhythmStateForMinute(rhythm, 21 * 60)).toMatchObject({ sleeping: false, window: "awake" });
  });

  it("sends urgency (1 - fulfillment) for the five core needs to the prompt", () => {
    expect(promptNeeds({ rest: 0.2, curiosity: 0.7, social: 1, expression: 0, quiet: 0.45, food: 0.5, stimulation: 0.5 })).toEqual(
      { rest: 0.8, curiosity: 0.3, social: 0, expression: 1, quiet: 0.55 },
    );
  });

  it("clamps structured completion tokens to the 200-350 budget", async () => {
    const { disciplineMaxTokens } = await import("../src/brain/validation");
    expect(disciplineMaxTokens(undefined)).toBe(350);
    expect(disciplineMaxTokens(20)).toBe(200);
    expect(disciplineMaxTokens(900)).toBe(350);
    expect(disciplineMaxTokens(280)).toBe(280);
  });
});

describe("v2.1 DecisionWorker sleep guards", () => {
  function makeWorker(handler: FakeLlmHandler) {
    const config = makeConfig({ LLM_ENABLED: "true" });
    const store = makeStore(config);
    const engine = new FakeEngine(config);
    const llm = new FakeLlm(handler);
    const worker = new DecisionWorker({
      config,
      store,
      engine,
      llmClient: llm,
      nowMs: () => 1_700_000_000_000,
    });
    workers.push(worker);
    return { config, store, engine, llm, worker };
  }

  it("drops a decision that arrives after sleep began (dropped_sleep)", async () => {
    const decision = makeDecision({
      moves: [{ action: "sketch_atelier", target: "atelier", params: { motif: "the moon" }, why: "I want one more line.", speech: "One last line." }],
    });
    const { engine, store, llm, worker } = makeWorker(() => chatResult(JSON.stringify(decision)));
    const originalChat = llm.chat.bind(llm);
    llm.chat = async (request) => {
      engine.contextOverrides = { sleeping: true, world_minute: 9 * 60, clock: "09:00" };
      return originalChat(request);
    };
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => store.llmCalls.length === 1, 2000, "dropped sleep log");
    await waitFor(() => !worker.isBusy());
    expect(engine.applyDecisionCalls).toHaveLength(0);
    expect(store.llmCalls[0]).toMatchObject({ ok: 1, outcome: "dropped_sleep" });
  });

  it("strips all speech near sleep and maps sleep_roost to a silent rest at the Roost", async () => {
    const decision = DecisionV21Schema.parse(
      makeDecision({
        moves: [
          { action: "sketch_atelier", target: "atelier", params: { motif: "the moon" }, why: "I finish the line before dawn.", speech: "There, it is done." },
          { action: "sleep_roost", target: "roost", params: {}, why: "Dawn is close; I go to my nest.", speech: "Goodnight, Hollow." },
        ],
      }),
    );
    const { engine, worker } = makeWorker(() => chatResult(JSON.stringify(decision)));
    engine.contextOverrides = { world_minute: 8 * 60 + 55, clock: "08:55" };
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "apply pre-sleep decision");
    await waitFor(() => !worker.isBusy());
    const moves = engine.applyDecisionCalls[0]!.decision!.moves;
    expect(moves.every((move) => move.speech === null)).toBe(true);
    expect(moves.some((move) => move.action === "rest_at_roost" && move.target === "roost")).toBe(true);
  });

  it("limits routine decision completion tokens to the 200-350 window", async () => {
    const { llm, engine, worker } = makeWorker(() => chatResult(JSON.stringify(makeDecision())));
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "routine decision");
    await waitFor(() => !worker.isBusy());
    expect(llm.calls[0]?.maxTokens).toBeGreaterThanOrEqual(200);
    expect(llm.calls[0]?.maxTokens).toBeLessThanOrEqual(350);
  });
});

describe("v2.1 brain alchemy engine", () => {
  function makeAlchemy() {
    const { config } = makeDbConfig();
    const db = new AppDatabase(config);
    dbs.push(db);
    const engine = new AlchemyEngine({ config, store: db, nowMs: () => 1_700_000_000_000 });
    return { config, db, engine };
  }

  it("seeds lazily, brews known recipes, and consumes effects with a timed active effect", async () => {
    const { db, engine } = makeAlchemy();
    expect(db.getItemCatalogEntry("night_dew")).toBeNull();
    engine.ensureSeeded();
    expect(db.getItemCatalogEntry("night_dew")).not.toBeNull();
    expect(db.listAlchemyRecipes().length).toBeGreaterThan(0);

    engine.acquire({ item_slug: "night_dew", source: "scavenged", day: 1 });
    engine.acquire({ item_slug: "herbal_leaf", source: "scavenged", day: 1 });
    const brewed = await engine.brew({ ingredients: ["herbal_leaf", "night_dew"], station: "atelier", day: 2 });
    expect(brewed.ok).toBe(true);
    expect(brewed.inventory_item?.item.slug).toBe("sleepy_steam_draught");
    expect(engine.satchelCounts().night_dew ?? 0).toBe(0);
    expect(engine.satchelCounts().herbal_leaf ?? 0).toBe(0);

    const consumed = engine.consume("sleepy_steam_draught", 2);
    expect(consumed.ok).toBe(true);
    expect(consumed.effect?.source_item_slug).toBe("sleepy_steam_draught");
    expect(engine.activeEffects()).toHaveLength(1);
    expect(engine.activeEffects()[0]).toMatchObject({ source_item_slug: "sleepy_steam_draught" });
  });

  it("invents an emergent potion for an unknown mix and enqueues a TRELLIS job", async () => {
    const { db, engine } = makeAlchemy();
    engine.acquire({ item_slug: "glass_shard", source: "scavenged", day: 1 });
    engine.acquire({ item_slug: "strange_stone", source: "scavenged", day: 1 });
    const brewed = await engine.brew({ ingredients: ["glass_shard", "strange_stone"], station: "atelier", day: 3 });
    expect(brewed.ok).toBe(true);
    const catalog = db.getItemCatalogEntry(brewed.inventory_item!.item_slug)!;
    expect(catalog.is_custom_invented).toBe(true);
    expect(catalog.invented_by).toBe("Alder");
    expect(brewed.recipe?.result_item_slug).toBe(catalog.slug);
    const jobs = db.listTrellisJobs({ target_type: "item" });
    expect(jobs.some((job) => job.target_slug === catalog.slug && job.status === "queued")).toBe(true);
    expect(engine.satchelCounts().glass_shard ?? 0).toBe(0);
    expect(engine.satchelCounts().strange_stone ?? 0).toBe(0);
  });

  it("rejects brewing outside the Atelier and with fewer than two ingredients", async () => {
    const { engine } = makeAlchemy();
    engine.acquire({ item_slug: "night_dew", source: "scavenged", day: 1 });
    engine.acquire({ item_slug: "herbal_leaf", source: "scavenged", day: 1 });
    const wrongStation = await engine.brew({ ingredients: ["night_dew", "herbal_leaf"], station: "sound_corner", day: 1 });
    expect(wrongStation.ok).toBe(false);
    const tooFew = await engine.brew({ ingredients: ["night_dew"], station: "atelier", day: 1 });
    expect(tooFew.ok).toBe(false);
    expect(engine.satchelCounts().night_dew).toBe(1);
  });
});
