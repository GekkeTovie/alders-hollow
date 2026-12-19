import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, resolveEnchant, type Decision, type RuneSlug } from "@alders-hollow/shared";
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

function makeConfig(): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-rune-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const base = loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "rune.db"),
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
    },
  };
}

function setup(nowMs = T0) {
  const config = makeConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs, tickMs: 1000, seed: 42 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  const inv = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => new Date(nowMs).toISOString(),
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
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
    thought: "I work at the rune table.",
    moves: moves.map((move) => ({ params: {}, speech: null, target: null, why: "Rune work.", ...move })),
  });
}

function runDecision(engine: WorldEngine, moves: Array<Record<string, unknown>>, maxSeconds = 900): void {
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

function payloadFor(store: AppDatabase, action: string, index = 0): Record<string, unknown> {
  const logs = store.listActionLogs().filter((l) => l.action_type === action);
  expect(logs.length, action).toBeGreaterThan(index);
  return JSON.parse(logs[index]!.payload_json ?? "{}") as Record<string, unknown>;
}

function stableSeed(itemSlug: string, runeSlug: RuneSlug, level: number, filledSlots = 0): number {
  for (let seed = 1; seed <= 5000; seed += 1) {
    const outcome = resolveEnchant({ itemSlug, runeSlug, level, filledSlots, slot: filledSlots, seed, day: 1 });
    if (outcome.kind === "stable") return seed;
  }
  throw new Error("no stable seed found");
}

function strictSeed(itemSlug: string, runeSlug: RuneSlug, level: number, kind: "weak" | "discharge" | "break"): number {
  for (let seed = 1; seed <= 5000; seed += 1) {
    const outcome = resolveEnchant({ itemSlug, runeSlug, level, filledSlots: 0, slot: 0, seed, day: 1 });
    if (outcome.kind === kind) return seed;
  }
  throw new Error("no seed found");
}

describe("Fase 4: runecrafting", () => {
  it("seeds six rune recipes in craft_recipes at the rune_table station", () => {
    const { config, store, inv } = setup();
    expect(config.runes.recipes).toHaveLength(6);
    const rows = store.raw.prepare("SELECT slug, kind, station, min_level FROM craft_recipes WHERE kind = 'rune' ORDER BY slug").all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.station === "rune_table")).toBe(true);
    const bySlug = new Map(rows.map((r) => [String(r.slug), r]));
    expect(Number(bySlug.get("rune_ember")!.min_level)).toBe(1);
    expect(Number(bySlug.get("rune_spark")!.min_level)).toBe(2);
    expect(Number(bySlug.get("rune_tide")!.min_level)).toBe(4);
    expect(inv.getRuneRecipes()).toHaveLength(6);
    expect(inv.runeDuration("rune_tide")).toBeGreaterThanOrEqual(25);
    expect(inv.runeDuration("rune_tide")).toBeLessThanOrEqual(40);
    store.close();
  });

  it("gates rune tiers by level and consumes the exact recipe inputs", () => {
    const { inv, store } = setup();
    give(inv, { rune_dust: 20, glow_powder: 2, ink: 1, river_moss: 1, strange_stone: 1, glass_shard: 1 });
    expect(inv.craftRune({ recipe_slug: "rune_spark", day: 1, level: 1 })).toBeNull();
    expect(inv.craftRune({ recipe_slug: "rune_ember", day: 1, level: 1 })).not.toBeNull();
    expect(inv.getQuantity("rune_ember")).toBe(1);
    expect(inv.getQuantity("glow_powder")).toBe(1);
    expect(inv.getQuantity("rune_dust")).toBe(19);
    expect(inv.craftRune({ recipe_slug: "rune_quill", day: 1, level: 1 })).not.toBeNull();
    expect(inv.craftRune({ recipe_slug: "rune_pebble", day: 1, level: 1 })).not.toBeNull();
    expect(inv.getQuantity("ink")).toBe(0);
    expect(inv.getQuantity("river_moss")).toBe(0);
    expect(inv.craftRune({ recipe_slug: "rune_spark", day: 1, level: 1 })).toBeNull();
    expect(inv.craftRune({ recipe_slug: "rune_spark", day: 1, level: 2 })).not.toBeNull();
    expect(inv.getQuantity("rune_ember")).toBe(0);
    expect(inv.getQuantity("strange_stone")).toBe(0);
    expect(inv.craftRune({ recipe_slug: "rune_tide", day: 1, level: 3 })).toBeNull();
    expect(inv.craftRune({ recipe_slug: "rune_tide", day: 1, level: 4 })).not.toBeNull();
    expect(inv.getQuantity("rune_tide")).toBe(1);
    store.close();
  });

  it("enchant outcomes persist stable/weak, remove the rune on all failures, and reject duplicates", () => {
    const { inv, store } = setup();
    const itemsForKind: Record<string, string> = { weak: "copper_pick", discharge: "iron_dagger", break: "bronze_sword" };
    for (const kind of ["weak", "discharge", "break"] as const) {
      const itemSlug = itemsForKind[kind]!;
      give(inv, { [itemSlug]: 1, rune_ember: 1 });
      const seed = strictSeed(itemSlug, "rune_ember", 1, kind);
      const result = inv.enchantItem({ item_slug: itemSlug, rune_slug: "rune_ember", day: 1, seed, level: 1 });
      expect(result!.outcome.kind).toBe(kind);
      expect(result!.enchantments).toHaveLength(kind === "weak" ? 1 : 0);
      if (kind === "weak") {
        expect(result!.enchantments[0]!.stable).toBe(false);
        const row = store.raw.prepare("SELECT durability FROM inventory_items WHERE item_slug = ? ORDER BY id DESC LIMIT 1").get(itemSlug) as Record<string, unknown>;
        expect(Number(row.durability)).toBeLessThanOrEqual(40);
        inv.equipItem({ item_slug: itemSlug, day: 1 });
        expect(inv.runeEffectScale("harvest_extra")).toBe(0.5);
        inv.unequipItem({ slot: "tool" });
      }
    }
    give(inv, { copper_sickle: 1, rune_ember: 1 });
    const stable = stableSeed("copper_sickle", "rune_ember", 1);
    const first = inv.enchantItem({ item_slug: "copper_sickle", rune_slug: "rune_ember", day: 1, seed: stable, level: 1 });
    expect(first!.outcome.kind).toBe("stable");
    expect(first!.enchantments).toHaveLength(1);
    expect(inv.getQuantity("rune_ember")).toBe(0);
    give(inv, { rune_ember: 1 });
    expect(inv.enchantItem({ item_slug: "copper_sickle", rune_slug: "rune_ember", day: 1, seed: stable, level: 1 })).toBeNull();
    store.close();
  });

  it("disenchants into the rune or rune dust and transfers between items", () => {
    const { inv, store } = setup();
    const outcomes = new Set<string>();
    for (let round = 0; round < 60; round += 1) {
      give(inv, { copper_pick: 1, rune_ember: 1 });
      const ench = inv.enchantItem({ item_slug: "copper_pick", rune_slug: "rune_ember", day: 1, seed: stableSeed("copper_pick", "rune_ember", 1), level: 1 });
      expect(ench!.outcome.kind).toBe("stable");
      const out = inv.disenchantItem({ item_slug: "copper_pick", slot: 0, day: 1, seed: round + 1 });
      expect(out).not.toBeNull();
      outcomes.add(out!.outcome);
      expect(out!.returned_slug).toBe(out!.outcome === "rune_returned" ? "rune_ember" : "rune_dust");
    }
    expect(outcomes).toEqual(new Set(["rune_returned", "rune_dust"]));

    give(inv, { copper_sickle: 1, iron_dagger: 1, rune_quill: 1 });
    inv.enchantItem({ item_slug: "copper_sickle", rune_slug: "rune_quill", day: 1, seed: stableSeed("copper_sickle", "rune_quill", 1), level: 1 });
    const moved = inv.transferRune({
      from_slug: "copper_sickle",
      to_slug: "iron_dagger",
      slot: 0,
      day: 1,
      seed: stableSeed("iron_dagger", "rune_quill", 1),
      level: 1,
    });
    expect(moved).not.toBeNull();
    expect(moved!.source_enchantments).toHaveLength(0);
    expect(moved!.result.kind).toBe("transferred");
    expect(moved!.target_enchantments).toHaveLength(1);
    store.close();
  });

  it("runs rune actions and real effects through WorldEngine", () => {
    const { store, engine, inv } = setup();
    give(inv, {
      rune_dust: 10,
      glow_powder: 2,
      copper_pick: 1,
      master_hammer: 1,
      iron_dagger: 1,
      bronze_sword: 1,
      leather_vest: 1,
      rune_ember: 1,
      rune_quill: 2,
      rune_pebble: 1,
      rune_tide: 1,
    });
    // craft_rune action with recipe duration from runes.json
    runDecision(engine, [{ action: "craft_rune", params: { recipe: "rune_ember" }, target: "atelier", why: "Carve an ember rune." }]);
    const craftPayload = payloadFor(store, "craft_rune");
    expect(craftPayload.result_item_slug).toBe("rune_ember");
    expect(inv.getQuantity("glow_powder")).toBe(1);

    // enchant_item action (deterministic outcome, rune consumed)
    const runeBefore = inv.getQuantity("rune_quill");
    runDecision(engine, [
      {
        action: "enchant_item",
        params: { item_slug: "iron_dagger", rune_slug: "rune_quill" },
        target: "atelier",
        why: "Try a rune in the dagger.",
      },
    ]);
    expect(payloadFor(store, "enchant_item").enchant_outcome).toBeTruthy();
    expect(inv.getQuantity("rune_quill")).toBe(runeBefore - 1);

    // stable runes via direct engine for effects
    const putStable = (item: string, rune: RuneSlug) => {
      give(inv, { [rune]: 1 });
      const result = inv.enchantItem({ item_slug: item, rune_slug: rune, day: 1, seed: stableSeed(item, rune, 5), level: 5 });
      expect(result!.outcome.kind, `${rune} -> ${item}`).toBe("stable");
    };
    putStable("bronze_sword", "rune_ember");
    putStable("leather_vest", "rune_ward");
    putStable("copper_pick", "rune_quill");
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "bronze_sword" }, target: "atelier", why: "Equip the sword." }]);
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "leather_vest" }, target: "atelier", why: "Wear the vest." }]);
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "copper_pick" }, target: "atelier", why: "Hold the pick." }]);
    expect(inv.runeEffectScale("harvest_extra")).toBe(1);
    expect(inv.runeEffectScale("armor_protection")).toBe(1);
    expect(inv.runeEffectScale("xp_learning")).toBe(1);

    // ember extra yield at most once per day
    runDecision(engine, [{ action: "gather_herbs", target: "kitchen_garden", why: "Gather with the ember rune." }]);
    expect(payloadFor(store, "gather_herbs", 0).runes_triggered).toContain("rune_ember");
    runDecision(engine, [{ action: "gather_herbs", target: "kitchen_garden", why: "Gather again." }]);
    expect(payloadFor(store, "gather_herbs", 0).runes_triggered ?? []).not.toContain("rune_ember");
    expect(inv.dailyYieldUsed(1, "rune_ember")).toBe(1);

    // ward adds +1 protection in spar
    runDecision(engine, [{ action: "spar", target: "smithy", why: "Test the ward." }]);
    const spar = payloadFor(store, "spar");
    expect(Number(spar.spar_ward_bonus)).toBe(1);
    expect(Number(spar.spar_protection)).toBeGreaterThanOrEqual(3);

    // quill learning xp flag
    runDecision(engine, [{ action: "read_archive", target: "archive", why: "Study with the quill rune." }]);
    expect(payloadFor(store, "read_archive").rune_quill_bonus).toBe(true);

    // pebble raises Alder's exterior step-up by +0.04
    give(inv, { rune_pebble: 1 });
    const pebble = inv.enchantItem({ item_slug: "master_hammer", rune_slug: "rune_pebble", day: 1, seed: stableSeed("master_hammer", "rune_pebble", 5), level: 5 });
    expect(pebble!.outcome.kind).toBe("stable");
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "master_hammer" }, target: "atelier", why: "Equip the pebble hammer." }]);
    const movement = (engine as unknown as { movement: { world: { maxStepUp: number } } }).movement;
    expect(movement.world.maxStepUp).toBeCloseTo(0.38, 5);

    // tide extra yield once per day on a weapon (remove the ember rune first, then set tide)
    inv.disenchantItem({ item_slug: "bronze_sword", slot: 0, day: 1, seed: 1 });
    give(inv, { rune_tide: 1 });
    const tide = inv.enchantItem({ item_slug: "bronze_sword", rune_slug: "rune_tide", day: 1, seed: stableSeed("bronze_sword", "rune_tide", 5), level: 5 });
    expect(tide!.outcome.kind).toBe("stable");
    runDecision(engine, [{ action: "equip_item", params: { item_slug: "bronze_sword" }, target: "atelier", why: "Re-equip the tide sword." }]);
    expect(inv.runeEffectScale("tide_yield_price")).toBe(1);
    runDecision(engine, [{ action: "gather_pond_materials", target: "pond", why: "Gather with the tide rune." }]);
    expect(payloadFor(store, "gather_pond_materials", 0).runes_triggered).toContain("rune_tide");

    // disenchant_item and transfer_rune actions
    runDecision(engine, [{ action: "disenchant_item", params: { item_slug: "bronze_sword", slot: 0 }, target: "atelier", why: "Remove the tide rune." }]);
    expect(payloadFor(store, "disenchant_item").disenchant_outcome).toBeTruthy();
    give(inv, { rune_pebble: 1, copper_sickle: 1 });
    inv.enchantItem({ item_slug: "master_hammer", rune_slug: "rune_pebble", day: 1, seed: stableSeed("master_hammer", "rune_pebble", 5), level: 5 });
    runDecision(engine, [
      { action: "transfer_rune", params: { from_slug: "master_hammer", to_slug: "copper_sickle", slot: 0 }, target: "atelier", why: "Move the pebble rune." },
    ]);
    expect(payloadFor(store, "transfer_rune").transfer_outcome).toBeTruthy();
    store.close();
  });
});
