import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, resolveAlchemyBrew, type Decision } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { ProfessionManager } from "../src/sim/ProfessionManager";
import { WorldEngine } from "../src/sim/WorldEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 CET, Alder is awake
const EVENING = Date.UTC(2026, 11, 16, 21, 0, 0); // 22:00 CET, night window
const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // best effort cleanup
      }
    }
  }
});

function makeConfig(): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-fase2-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const base = loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "fase2.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  const limits = {
    ...base.craftingLimits,
    max_total_items: 200,
    max_new_items_per_day: 200,
    max_brewed_per_day: 20,
    max_crafted_per_day: 20,
  };
  return { ...base, craftingLimits: limits };
}

function makeInventory(config: AppConfig, nowIso = new Date(T0).toISOString()) {
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const inv = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => nowIso,
  });
  inv.ensureSeedCatalog(1, nowIso);
  for (const [slug, quantity] of [
    ["night_dew", 40],
    ["glow_powder", 40],
  ] as const) {
    expect(inv.addItem({ slug, quantity, storage_slot: "satchel", source: "scavenged", day: 1, nowIso })).not.toBeNull();
  }
  return { store, inv };
}

function makeEngine(config: AppConfig, nowMs: number) {
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs, tickMs: 1000, seed: 42 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  return { store, engine };
}

function moveDecision(moves: Array<Record<string, unknown>>): Decision {
  return DecisionSchema.parse({
    feeling_words: "Curious and steady",
    thought: "I try one careful thing.",
    moves: moves.map((move) => ({ params: {}, speech: null, target: null, why: "A small test.", ...move })),
  });
}

function runDecision(engine: WorldEngine, moves: Array<Record<string, unknown>>, maxSeconds = 300): void {
  const result = engine.applyDecision(moveDecision(moves), {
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

describe("Fase 2: alchemy, bijproducten en grimoire-kolommen", () => {
  it("brews a new potion with a brew_ slug, quality, base_value and grimoire bookkeeping", () => {
    const config = makeConfig();
    const { store, inv } = makeInventory(config);
    const nowIso = new Date(T0).toISOString();
    const ingredients = ["night_dew", "glow_powder"];
    let result: ReturnType<InventoryEngine["brewPotion"]> = null;
    for (let seed = 1; seed <= 80 && !result; seed += 1) {
      const outcome = resolveAlchemyBrew({
        ingredients: ingredients.map((slug) => ({ slug, category: "ingredient", tags: [] })),
        seed,
        day: 1,
        station: "atelier",
      });
      if (!outcome.success) continue;
      result = inv.brewPotion({ ingredients, station: "atelier", day: 1, nowIso, seed, alchemyLevel: 1 });
    }
    expect(result).not.toBeNull();
    expect(result!.success).toBe(true);
    expect(result!.newly_discovered).toBe(true);
    expect(result!.quality).toSatisfy((q: string) => ["poor", "common", "fine", "masterwork"].includes(q));
    const slug = result!.recipe!.result_item_slug;
    expect(slug).toMatch(/^brew_[0-9a-f]{8}$/);
    const row = store.raw
      .prepare("SELECT * FROM alchemy_recipes WHERE result_item_slug = ?")
      .get(slug) as Record<string, unknown>;
    expect(row.last_crafted_day).toBe(1);
    expect(row.discovered_day).toBe(1);
    expect(row.recipe_kind).toBe("brew");
    const catalog = store.raw.prepare("SELECT * FROM item_catalog WHERE slug = ?").get(slug) as Record<string, unknown>;
    expect(catalog.item_kind).toBe("potion");
    expect(Number(catalog.base_value)).toBeGreaterThan(0);
    expect(catalog.rarity).toBe("common");
    const invRow = store.raw
      .prepare("SELECT * FROM inventory_items WHERE item_slug = ?")
      .get(slug) as Record<string, unknown>;
    expect(invRow.quality).toBe(result!.quality);
    store.close();
  });

  it("records a miss or byproduct item on failure and consumes ingredients without a recipe", () => {
    const config = makeConfig();
    const { store, inv } = makeInventory(config);
    const nowIso = new Date(T0).toISOString();
    const ingredients = ["night_dew", "glow_powder"];
    const catalog = inv.getCatalogItem("night_dew")!;
    const glow = inv.getCatalogItem("glow_powder")!;
    let failSeed = -1;
    for (let seed = 1; seed <= 500; seed += 1) {
      const outcome = resolveAlchemyBrew({
        ingredients: [catalog, glow].map((i) => ({ slug: i.slug, category: i.category, tags: i.alchemy_tags })),
        seed,
        day: 1,
        station: "atelier",
      });
      if (!outcome.success) {
        failSeed = seed;
        break;
      }
    }
    expect(failSeed).toBeGreaterThan(0);
    const result = inv.brewPotion({ ingredients, station: "atelier", day: 1, nowIso, seed: failSeed });
    expect(result).not.toBeNull();
    expect(result!.success).toBe(false);
    expect(result!.recipe).toBeNull();
    expect(result!.newly_discovered).toBe(false);
    expect(["miss", "byproduct"]).toContain(result!.output_kind);
    const outcomeSlug = result!.miss_slug ?? result!.byproduct_slug!;
    expect(["soot_puff", "hiccup_mist", "soot", "sludge"]).toContain(outcomeSlug);
    expect(inv.getQuantity("night_dew")).toBe(39);
    expect(inv.getQuantity("glow_powder")).toBe(39);
    expect(inv.getQuantity(outcomeSlug)).toBe(1);
    const recipes = store.raw.prepare("SELECT COUNT(*) AS n FROM alchemy_recipes").get() as { n: number };
    expect(recipes.n).toBe(0);
    store.close();
  });

  it("simulates 3 days and shows the first new brew without gifts", () => {
    const config = makeConfig();
    const { store, inv } = makeInventory(config);
    const nowIso = new Date(T0).toISOString();
    const ingredients = ["night_dew", "glow_powder"];
    let firstSuccessDay = -1;
    let totalXp = 0;
    const pm = new ProfessionManager(store, config.professions);
    for (let day = 1; day <= 3; day += 1) {
      let brewedThisDay = 0;
      for (let attempt = 1; attempt <= 3 && brewedThisDay < 1; attempt += 1) {
        const seed = day * 100 + attempt;
        const result = inv.brewPotion({
          ingredients,
          station: "atelier",
          day,
          nowIso,
          seed,
          alchemyLevel: pm.level("alchemy"),
          bonuses: { successChance: pm.bonus("alchemy", "success_chance_per_level") },
        });
        expect(result, `brew day ${day} attempt ${attempt}`).not.toBeNull();
        const xp = pm.addXp("alchemy", result!.success ? 6 : 1, {
          day,
          actionKey: `brew:${ingredients.join("+")}`,
          newDiscovery: result!.newly_discovered,
        });
        totalXp += xp.gained;
        if (result!.success) {
          brewedThisDay += 1;
          if (firstSuccessDay === -1) {
            expect(result!.newly_discovered).toBe(true);
            expect(result!.recipe!.result_item_slug).toMatch(/^brew_/);
            firstSuccessDay = day;
          }
        }
      }
    }
    expect(firstSuccessDay).toBeGreaterThanOrEqual(1);
    expect(firstSuccessDay).toBeLessThanOrEqual(3);
    const recipes = store.raw.prepare("SELECT * FROM alchemy_recipes").all() as Array<Record<string, unknown>>;
    expect(recipes.length).toBeGreaterThanOrEqual(1);
    expect(totalXp).toBeGreaterThan(0);
    expect(pm.level("alchemy")).toBeGreaterThanOrEqual(1);
    store.close();
  });
});

describe("Fase 2: professions (algemeen ervaring- en meesterschapsmodel)", () => {
  it("loads 9 professions from config and caps xp per day with anti-repeat", () => {
    const config = makeConfig();
    const { store } = makeInventory(config);
    const pm = new ProfessionManager(store, config.professions);
    expect(config.professions.professions).toHaveLength(9);
    expect(pm.professionForAction("brew_potion")).toBe("alchemy");
    expect(pm.professionForAction("gather_herbs")).toBe("gathering");
    expect(pm.bonus("alchemy", "success_chance_per_level")).toBe(0);

    const first = pm.addXp("alchemy", 10, { day: 1, actionKey: "brew:a+b" });
    expect(first.gained).toBe(10);
    expect(first.level).toBe(1);
    const repeat = pm.addXp("alchemy", 10, { day: 1, actionKey: "brew:a+b" });
    expect(repeat.gained).toBe(0);
    expect(repeat.capped).toBe(true);

    const levelUp = pm.addXp("alchemy", 20, { day: 2, actionKey: "brew:c+d" });
    expect(levelUp.level).toBe(2);
    expect(levelUp.leveled_up).toBe(true);
    expect(pm.bonus("alchemy", "success_chance_per_level")).toBeCloseTo(0.05, 10);
    const list = pm.list();
    expect(list).toHaveLength(9);
    expect(list[0]!.profession).toBe("alchemy");
    expect(list[0]!.level).toBe(2);
    store.close();
  });
});

describe("Fase 2: zes oogstacties met daglimiet, nachtvenster en professie-xp", () => {
  it("gathers herbs at the garden, enforces the daily limit and awards gathering xp", () => {
    const config = makeConfig();
    const { store, engine } = makeEngine(config, T0);
    runDecision(engine, [{ action: "gather_herbs", target: "kitchen_garden", why: "Gather herbs." }]);
    const gatherLogs = store.listActionLogs().filter((l) => l.action_type === "gather_herbs");
    const firstLog = gatherLogs.find((l) => Array.isArray((JSON.parse(l.payload_json ?? "{}") as Record<string, unknown>).gathered_items));
    expect(firstLog).toBeDefined();
    const payload = JSON.parse(firstLog!.payload_json ?? "{}") as Record<string, unknown>;
    expect(Array.isArray(payload.gathered_items)).toBe(true);
    expect(((payload.gathered_slugs as string[] | undefined) ?? [])).toContain("herbal_leaf");
    expect(payload.profession).toBe("gathering");
    expect(payload.profession_xp).toBeGreaterThan(0);
    const inv = new InventoryEngine(store, {
      publicWebDir: config.publicWebDir,
      limits: config.craftingLimits,
      now: () => new Date(T0).toISOString(),
    });
    const afterFirst = inv.getQuantity("herbal_leaf");
    expect(afterFirst).toBeGreaterThanOrEqual(1);
    expect(inv.dailyYieldUsed(engine.getNow().world.day, "gather_herbs")).toBe(1);

    // Tweede keer mag nog (limiet 2); daarna is de daglimiet op.
    runDecision(engine, [{ action: "gather_herbs", target: "kitchen_garden", why: "Gather more herbs." }]);
    runDecision(engine, [{ action: "gather_herbs", target: "kitchen_garden", why: "One more try." }]);
    const logs = store.listActionLogs().filter((l) => l.action_type === "gather_herbs");
    const blocked = logs.find((l) => (JSON.parse(l.payload_json ?? "{}") as Record<string, unknown>).gather_blocked === "daily_limit");
    expect(blocked).toBeDefined();
    expect(inv.getQuantity("herbal_leaf")).toBeLessThanOrEqual(afterFirst + 3);
    store.close();
  });

  it("only yields night dew inside the 20:00-06:00 window", () => {
    const config = makeConfig();
    const day = makeEngine(config, T0);
    runDecision(day.engine, [{ action: "collect_dew", target: "pond", why: "Too early for dew." }]);
    const dayLog = day.store.listActionLogs().find((l) => l.action_type === "collect_dew")!;
    const dayPayload = JSON.parse(dayLog.payload_json ?? "{}") as Record<string, unknown>;
    expect(dayPayload.gather_blocked).toBe("time_window");
    expect(dayPayload.gathered_items).toBeUndefined();
    day.store.close();

    const nightConfig = makeConfig();
    const night = makeEngine(nightConfig, EVENING);
    runDecision(night.engine, [{ action: "collect_dew", target: "pond", why: "Collect night dew." }]);
    const nightLog = night.store.listActionLogs().find((l) => l.action_type === "collect_dew")!;
    const nightPayload = JSON.parse(nightLog.payload_json ?? "{}") as Record<string, unknown>;
    expect(nightPayload.gathered_slugs).toContain("night_dew");
    const inv = new InventoryEngine(night.store, {
      publicWebDir: nightConfig.publicWebDir,
      limits: nightConfig.craftingLimits,
      now: () => new Date(EVENING).toISOString(),
    });
    expect(inv.getQuantity("night_dew")).toBeGreaterThanOrEqual(1);
    night.store.close();
  });
});
