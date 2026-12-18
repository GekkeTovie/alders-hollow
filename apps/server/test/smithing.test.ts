import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, resolveSmithAttempt, type Decision } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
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

function makeConfig(limitsOverride: Record<string, number> = {}): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-smith-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const base = loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "smith.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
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
      ...limitsOverride,
    },
  };
}

function setup(limitsOverride: Record<string, number> = {}, nowMs = T0) {
  const config = makeConfig(limitsOverride);
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs, tickMs: 1000, seed: 42 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  const inv = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => new Date(nowMs).toISOString(),
    recipes: config.crafting.recipes,
  });
  inv.ensureSeedCatalog(1, new Date(nowMs).toISOString());
  return { config, store, engine, inv };
}

function give(inv: InventoryEngine, items: Record<string, number>, day = 1): void {
  for (const [slug, quantity] of Object.entries(items)) {
    const added = inv.addItem({
      slug,
      quantity,
      storage_slot: "satchel",
      source: "scavenged",
      day,
      nowIso: new Date(T0).toISOString(),
    });
    expect(added, slug).not.toBeNull();
  }
}

function decision(moves: Array<Record<string, unknown>>): Decision {
  return DecisionSchema.parse({
    feeling_words: "Steady and warm",
    thought: "I work at the forge.",
    moves: moves.map((move) => ({ params: {}, speech: null, target: null, why: "Forge work.", ...move })),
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

describe("Fase 3: smelten en smeden met recepten", () => {
  it("loads crafting.json into craft_recipes and makes charcoal as a guaranteed material recipe", () => {
    const { config, store, inv } = setup();
    expect(config.crafting.recipes.length).toBeGreaterThanOrEqual(12);
    const rows = store.raw.prepare("SELECT slug FROM craft_recipes WHERE kind != 'rune' ORDER BY slug").all() as Array<{ slug: string }>;
    expect(rows.length).toBe(config.crafting.recipes.length);
    expect(rows.map((r) => r.slug)).toContain("copper_sickle");
    give(inv, { wood: 4 });
    const result = inv.smithAtForge({ recipe_slug: "charcoal", day: 1, seed: 1, level: 1 });
    expect(result).not.toBeNull();
    expect(result!.success).toBe(true);
    expect(result!.item_exists).toBe(true);
    expect(result!.quality).toBe("common");
    expect(result!.output_slug).toBe("charcoal");
    expect(result!.consumed).toEqual(["wood", "wood"]);
    expect(inv.getQuantity("wood")).toBe(2);
    expect(inv.getQuantity("charcoal")).toBe(1);
    store.close();
  });

  it("rolls success, quality drop, bent scrap and lost materials deterministically and refunds half on lost materials", () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 400; seed += 1) {
      const out = resolveSmithAttempt({
        recipeSlug: "copper_sickle",
        level: 1,
        heat: 2,
        seed,
        day: 1,
        baseMaxDurability: 40,
      });
      if (out.success && !out.downgraded) kinds.add("success");
      else if (out.failure_kind === "quality_drop") kinds.add("quality_drop");
      else if (out.failure_kind === "bent_scrap") kinds.add("bent_scrap");
      else kinds.add("lost_materials");
    }
    expect(kinds).toEqual(new Set(["success", "quality_drop", "bent_scrap", "lost_materials"]));

    const { store, inv } = setup();
    give(inv, { copper_ingot: 400, wood: 200, charcoal: 400 });
    let lostSeed = -1;
    for (let seed = 1; seed <= 400; seed += 1) {
      const out = resolveSmithAttempt({
        recipeSlug: "copper_sickle",
        level: 1,
        heat: 2,
        seed,
        day: 1,
        baseMaxDurability: 40,
      });
      if (out.failure_kind === "lost_materials") {
        lostSeed = seed;
        break;
      }
    }
    expect(lostSeed).toBeGreaterThan(0);
    const beforeWood = inv.getQuantity("wood");
    const out = inv.smithAtForge({ recipe_slug: "copper_sickle", day: 1, seed: lostSeed, level: 1 });
    expect(out!.failure_kind).toBe("lost_materials");
    expect(out!.item_exists).toBe(false);
    expect(out!.byproduct_slug).toBe("slag");
    expect(out!.refunded.length).toBeGreaterThan(0);
    expect(out!.refunded.some((r) => r.slug === "copper_ingot" && r.qty === 1)).toBe(true);
    expect(inv.getQuantity("wood")).toBe(beforeWood - 1);
    store.close();
  });
});

describe("Fase 3: smidse-acties in de engine", () => {
  it("walks to the smithy, forges a copper sickle, awards smithing xp and queues TRELLIS", () => {
    const { store, engine, inv } = setup({ max_crafted_per_day: 20, max_new_items_per_day: 40 });
    give(inv, { copper_ingot: 30, wood: 15, charcoal: 30 });
    for (let attempt = 0; attempt < 8 && inv.getQuantity("copper_sickle") === 0; attempt += 1) {
      runDecision(engine, [{ action: "smith_item", params: { recipe_slug: "copper_sickle" }, target: "smithy", why: "Forge a sickle." }]);
    }
    const payload = payloadFor(store, "smith_item");
    expect(payload.smith_recipe_slug).toBe("copper_sickle");
    expect(payload.smith_quality).toBeTruthy();
    expect(inv.getQuantity("copper_sickle")).toBe(1);
    expect(payload.profession).toBe("smithing");
    const smithLogs = store.listActionLogs().filter((l) => l.action_type === "smith_item");
    const totalXp = smithLogs.reduce((sum, l) => sum + Number((JSON.parse(l.payload_json ?? "{}") as Record<string, unknown>).profession_xp ?? 0), 0);
    expect(totalXp).toBeGreaterThan(0);
    const row = store.raw
      .prepare("SELECT * FROM inventory_items WHERE item_slug = 'copper_sickle'")
      .get() as Record<string, unknown>;
    expect(Number(row.durability)).toBeGreaterThan(0);
    expect(["poor", "common", "fine", "masterwork"]).toContain(String(row.quality));
    const job = store.raw
      .prepare("SELECT * FROM trellis_asset_jobs WHERE target_slug = 'copper_sickle'")
      .get() as Record<string, unknown> | undefined;
    expect(job).toBeDefined();
    store.close();
  });

  it("repairs a worn item with the same metal and restores half of its durability", () => {
    const { store, engine, inv } = setup();
    give(inv, { copper_ingot: 16, wood: 6, charcoal: 16 });
    let hadItem = false;
    for (let seed = 1; seed <= 80 && !hadItem; seed += 1) {
      const out = inv.smithAtForge({ recipe_slug: "copper_sickle", day: 1, seed, level: 1 });
      hadItem = out?.item_exists ?? false;
    }
    expect(hadItem).toBe(true);
    store.raw.prepare("UPDATE inventory_items SET durability = 10 WHERE item_slug = 'copper_sickle'").run();
    give(inv, { copper_ingot: 2 });
    runDecision(engine, [{ action: "repair_item", params: { item_slug: "copper_sickle" }, target: "smithy", why: "Repair it." }]);
    const payload = payloadFor(store, "repair_item");
    expect(payload.repair_durability_before).toBe(10);
    expect(Number(payload.repair_durability_after)).toBeGreaterThan(10);
    const row = store.raw
      .prepare("SELECT durability FROM inventory_items WHERE item_slug = 'copper_sickle'")
      .get() as Record<string, unknown>;
    expect(Number(row.durability)).toBe(Number(payload.repair_durability_after));
    store.close();
  });

  it("equips weapon and armour and spar reflects damage and protection stats", () => {
    const { store, engine, inv } = setup();
    give(inv, { iron_dagger: 1, leather_vest: 1 });
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "iron_dagger" }, why: "Weapon ready." }]);
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "leather_vest" }, why: "Armour on." }]);
    expect(inv.equippedStats().damage).toBeGreaterThanOrEqual(4.5);
    expect(inv.equippedStats().protection).toBeGreaterThanOrEqual(1.8);
    runDecision(engine, [{ action: "spar", target: "smithy", why: "Practice at the yard." }]);
    const payload = payloadFor(store, "spar");
    expect(Number(payload.spar_damage)).toBeGreaterThan(3);
    expect(Number(payload.spar_protection)).toBeGreaterThanOrEqual(2);
    expect(Number(payload.spar_harm)).toBeLessThan(2);
    runDecision(engine, [{ action: "unequip_item", params: { item_slug: "iron_dagger" }, why: "Put it away." }]);
    expect(inv.equippedItems().some((i) => i.item_slug === "iron_dagger")).toBe(false);
    store.close();
  });

  it("an equipped tool adds tool_bonus to a gather yield and wears after ten actions", () => {
    const { store, engine, inv } = setup();
    give(inv, { copper_pick: 1 });
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "copper_pick" }, why: "Pick ready." }]);
    expect(inv.equippedStats().tool_bonus).toBeGreaterThanOrEqual(1);
    runDecision(engine, [{ action: "gather_herbs", target: "kitchen_garden", why: "Gather with the pick." }]);
    const logs = store.listActionLogs().filter((l) => l.action_type === "gather_herbs");
    const withYield = logs
      .map((l) => JSON.parse(l.payload_json ?? "{}") as Record<string, unknown>)
      .find((p) => Array.isArray(p.gathered_items));
    expect(withYield).toBeDefined();
    const items = (withYield!.gathered_items as Array<{ slug: string; qty: number }>) ?? [];
    expect(items[0]!.qty).toBeGreaterThanOrEqual(2);
    const before = inv.equippedItems().find((i) => i.item_slug === "copper_pick")!.durability;
    const worn = inv.wearEquipped(9);
    expect(worn).toHaveLength(0);
    const wornNow = inv.wearEquipped(1);
    if (typeof before === "number") {
      expect(wornNow.length).toBeGreaterThanOrEqual(1);
      expect(wornNow[0]!.durability).toBe(before - 1);
    }
    store.close();
  });
});
