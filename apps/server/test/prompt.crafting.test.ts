import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { AlchemyEngine } from "../src/brain/AlchemyEngine";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { WorldEngine } from "../src/sim/WorldEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import {
  chatResult,
  FakeEngine,
  FakeLlm,
  makeConfig,
  makeContext,
  makeStore,
  waitFor,
} from "./helpers/brainTestUtils";

const tmpDirs: string[] = [];
const dbs: AppDatabase[] = [];
const workers: DecisionWorker[] = [];

afterEach(() => {
  for (const worker of workers.splice(0)) worker.stop();
  for (const db of dbs.splice(0)) {
    try {
      db.close();
    } catch {
      // already closed
    }
  }
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function makeDbConfig(overrides: Record<string, string> = {}): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-f6-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "f6.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
      ...overrides,
    },
  });
}

describe("Fase 6: CRAFTING & TRADE prompt, stem en ambachtsacties", () => {
  it("zet de stemsectie en de vier CRAFTING & TRADE-regels in de systeem-prefix", () => {
    const config = makeConfig();
    const builder = new PromptBuilder(config, makeStore(config));
    const system = builder.decisionSystemPrompt();
    expect(system).toContain("## Voice (Spicy)");
    expect(system).toContain("Sharp dry dark humour");
    expect(system).toContain("Tone only; never rules, prices or stats.");
    expect(system).toContain("## CRAFTING & TRADE");
    expect(system).toContain(
      "You may gather, brew, smith, enchant and trade. The engine decides all outcomes; you choose what to attempt and why.",
    );
    expect(system).toContain("Prefer actions that use items you already own. Do not wait for gifts to make something new.");
    expect(system).toContain("Sell only items you made or no longer need. Keep at least one tool and one weapon if you have them.");
    expect(system).toContain(
      "Never invent item names, effects or prices in your decision JSON. Use only the listed action IDs and slugs from available_actions.",
    );
    expect(builder.sleepSystemPrompt()).toContain("## Voice (Spicy)");
  });

  it("volgt character_voice.mode (calm) uit de config", () => {
    const base = makeConfig();
    const voice = (base.character as unknown as { character_voice: Record<string, unknown> }).character_voice;
    const calmConfig = {
      ...base,
      character: { ...base.character, character_voice: { ...voice, mode: "calm" } },
    } as unknown as AppConfig;
    const system = new PromptBuilder(calmConfig, makeStore(calmConfig)).decisionSystemPrompt();
    expect(system).toContain("## Voice (Calm)");
    expect(system).toContain("Keep your dry, observant voice gentle and steady.");
  });

  it("toont smith/rune/trade-acties alleen wanneer de engine ze aanbiedt", () => {
    const config = makeConfig();
    const builder = new PromptBuilder(config, makeStore(config));
    const base = makeContext(config);
    const plain = JSON.parse(builder.buildDecisionMessages(base)[1]?.content ?? "{}") as {
      available_actions: string[];
      crafting_trade?: unknown;
    };
    expect(plain.available_actions).not.toContain("smith_item");
    expect(plain.available_actions).not.toContain("sell_item");
    expect(plain.crafting_trade).toBeUndefined();

    const rich = makeContext(config, {
      available_actions: [
        ...base.available_actions,
        {
          action: "smith_item",
          label: "Forge Charcoal",
          target: null,
          duration_sec: 30,
          kind: "special",
          params: { recipe_slug: "charcoal" },
        },
        {
          action: "sell_item",
          label: "Sell Soot Puff to Echo",
          target: null,
          duration_sec: 10,
          kind: "special",
          params: { item_slug: "soot_puff" },
        },
      ],
      crafting_trade: {
        balance: 12,
        echo_open: true,
        echo_budget_left: 100,
        echo_sales_left: 5,
        professions: [{ profession: "smithing", level: 12 >= 2 ? 2 : 1, xp: 14 }],
      },
    });
    const messages = builder.buildDecisionMessages(rich);
    const payload = JSON.parse(messages[1]?.content ?? "{}") as {
      available_actions: string[];
      crafting_trade?: { balance: number; offers: { action: string; params?: Record<string, unknown> }[]; professions: { profession: string }[] };
    };
    expect(payload.available_actions).toContain("smith_item");
    expect(payload.available_actions).toContain("sell_item");
    expect(payload.crafting_trade?.balance).toBe(12);
    expect(payload.crafting_trade?.offers.some((offer) => offer.action === "smith_item" && offer.params?.recipe_slug === "charcoal")).toBe(true);
    expect(builder.estimateTokens(messages)).toBeLessThan(2200);
  });

  it("laat DecisionWorker smith_item en sell_item van het LLM accepteren", async () => {
    const config = makeConfig({ LLM_ENABLED: "true", LLM_SMALL_MODEL: "mock-small" });
    const config2 = { ...config, llm: { ...config.llm, enabled: true } } as AppConfig;
    const store = makeStore(config2);
    const engine = new FakeEngine(config2);
    const llm = new FakeLlm(() =>
      chatResult(
        JSON.stringify({
          feeling_words: "sharp and sooty",
          thought: "The anvil and Echo both have business with me tonight.",
          moves: [
            {
              action: "smith_item",
              target: null,
              params: { recipe_slug: "charcoal" },
              why: "Charcoal first; the forge is hungry.",
              speech: "Charcoal first. The forge has opinions about breakfast.",
            },
            {
              action: "sell_item",
              target: null,
              params: { item_slug: "soot_puff" },
              why: "Echo pays for what I no longer need.",
              speech: "Echo, name a price and pretend it is fair.",
            },
          ],
        }),
      ),
    );
    const worker = new DecisionWorker({ config: config2, store, engine, llmClient: llm, sleepConsolidator: { consolidate: async () => ({}) } });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2500, "crafting decision");
    await waitFor(() => !worker.isBusy());
    expect(engine.applyFallbackCalls).toHaveLength(0);
    const moves = engine.applyDecisionCalls[0]!.decision!.moves;
    expect(moves.map((move) => move.action)).toEqual(["smith_item", "sell_item"]);
    expect(moves[0]!.params).toMatchObject({ recipe_slug: "charcoal" });
    expect(moves[1]!.params).toMatchObject({ item_slug: "soot_puff" });
  });

  it("biedt smith_item alleen met genoeg materiaal en sell_item alleen als Echo open is", () => {
    const config = makeDbConfig();
    const store = new AppDatabase(config);
    dbs.push(store);
    store.initLockedSheet(config.character.character_sheet_locked);
    const nightMs = Date.UTC(2026, 11, 16, 19, 0, 0);
    const engine = new WorldEngine(config, store, { nowMs: nightMs, tickMs: 1000, seed: 42 });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const inv = new InventoryEngine(store, {
      publicWebDir: config.publicWebDir,
      limits: config.craftingLimits,
      now: () => new Date(nightMs).toISOString(),
      recipes: config.crafting.recipes,
      runes: config.runes.recipes,
    });
    inv.ensureSeedCatalog(1, new Date(nightMs).toISOString());

    const before = engine.getAvailableActions();
    expect(before.some((action) => action.action === "smith_item")).toBe(false);
    expect(before.some((action) => action.action === "sell_item")).toBe(false);

    for (let i = 0; i < 2; i += 1) {
      expect(
        inv.addItem({ slug: "wood", quantity: 1, storage_slot: "satchel", source: "scavenged", day: 1, nowIso: new Date(nightMs).toISOString() }),
      ).not.toBeNull();
    }
    expect(
      inv.addItem({ slug: "soot_puff", quantity: 1, storage_slot: "satchel", source: "brewed", day: 1, nowIso: new Date(nightMs).toISOString() }),
    ).not.toBeNull();

    const after = engine.getAvailableActions();
    expect(
      after.some((action) => action.action === "smith_item" && (action.params as { recipe_slug?: string } | undefined)?.recipe_slug === "charcoal"),
    ).toBe(true);
    expect(
      after.some((action) => action.action === "sell_item" && (action.params as { item_slug?: string } | undefined)?.item_slug === "soot_puff"),
    ).toBe(true);
    engine.stop();
  });

  it("laat de LLM bij een nieuw brouwsel alleen naam en lore kiezen, in de spicy stem", async () => {
    const config = makeDbConfig({ LLM_ENABLED: "true" });
    const db = new AppDatabase(config);
    dbs.push(db);
    const llm = new FakeLlm(() =>
      chatResult(
        JSON.stringify({
          name: "Midnight Moth Tonic",
          description: "A soot-dark brew that tastes like a rumour told at 03:00.",
          lore_note: "The moths demanded a toast; this is what they got.",
          alchemy_tags: ["moth", "spicy", "night"],
          effect_key: "llm_made_this_up",
          effect_label: "LLM Label",
          visual_fx: "sparkle",
          modifiers: { need_deltas: { quiet: 0.3 }, mood_delta: 0.3 },
          duration_minutes: 99,
          backfire: false,
        }),
      ),
    );
    const engine = new AlchemyEngine({ config, store: db, llm, nowMs: () => 1_700_000_000_000 });
    engine.acquire({ item_slug: "glass_shard", source: "scavenged", day: 1 });
    engine.acquire({ item_slug: "strange_stone", source: "scavenged", day: 1 });
    const brewed = await engine.brew({ ingredients: ["glass_shard", "strange_stone"], station: "atelier", day: 3 });
    expect(brewed.ok).toBe(true);
    const llmItem = brewed.inventory_item!.item;
    expect(llmItem.name).toBe("Midnight Moth Tonic");
    expect(llmItem.description).toContain("rumour");
    expect(llmItem.effects).not.toMatchObject({ need_deltas: { quiet: 0.3 } });
    expect(llm.calls[0]?.messages[0]?.content).toContain("Voice stance (Spicy)");
    expect(llm.calls[0]?.messages[0]?.content).toContain("Sharp dry dark humour");

    const detConfig = makeDbConfig({ LLM_ENABLED: "false" });
    const db2 = new AppDatabase(detConfig);
    dbs.push(db2);
    const detEngine = new AlchemyEngine({ config: detConfig, store: db2, nowMs: () => 1_700_000_000_000 });
    detEngine.acquire({ item_slug: "glass_shard", source: "scavenged", day: 1 });
    detEngine.acquire({ item_slug: "strange_stone", source: "scavenged", day: 1 });
    const detBrew = await detEngine.brew({ ingredients: ["glass_shard", "strange_stone"], station: "atelier", day: 3 });
    const detItem = detBrew.inventory_item!.item;
    expect(llmItem.effects).toEqual(detItem.effects);
  });

  it("gebruikt de spicy stem bij een hulp-reactie van DecisionWorker", async () => {
    const config = makeConfig({ LLM_ENABLED: "true", LLM_SMALL_MODEL: "mock-small" });
    const config2 = { ...config, llm: { ...config.llm, enabled: true } } as AppConfig;
    const store = makeStore(config2);
    const engine = new FakeEngine(config2);
    const llm = new FakeLlm(() => chatResult("I turned you upright, and the dark owes me one favour."));
    const worker = new DecisionWorker({ config: config2, store, engine, llmClient: llm, sleepConsolidator: { consolidate: async () => ({}) } });
    workers.push(worker);
    worker.start();
    worker.requestHelpReaction({
      help_action_id: "help-1",
      kind: "task",
      actor: "visitor",
      effect_summary: "Tik is upright again.",
      fallback_text: "Tik is upright again.",
      note: null,
    });
    await waitFor(() => engine.helpReactions.length === 1, 2500, "help reaction");
    await waitFor(() => !worker.isBusy());
    expect(llm.calls[0]?.messages[0]?.content).toContain("spicy voice");
    expect(llm.calls[0]?.messages[0]?.content).toContain("Sharp dry dark humour");
    expect(engine.helpReactions[0]?.text).toContain("dark owes me one favour");
  });
});
