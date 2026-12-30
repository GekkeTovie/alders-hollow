import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, type Decision } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import type { CraftingLimits } from "../src/contracts";
import { AppDatabase } from "../src/db/Database";
import { Autopilot } from "../src/sim/Autopilot";
import { WorldEngine } from "../src/sim/WorldEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 CET, Alder is awake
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

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function makeConfig(options: { limits?: Partial<CraftingLimits>; dir?: string } = {}) {
  const dir = options.dir ?? makeTempDir("alders-extra-");
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const base = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "extra.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  if (!options.limits) return base;
  const merged: CraftingLimits = {
    ...base.craftingLimits,
    ...options.limits,
    messages: { ...base.craftingLimits.messages, ...(options.limits.messages ?? {}) },
  };
  return { ...base, craftingLimits: merged } as AppConfig;
}

function setupEngine(limits?: Partial<CraftingLimits>) {
  const config = makeConfig({ limits });
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 17 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  return { config, store, engine };
}

function decision(moves: Array<Record<string, unknown>>): Decision {
  return DecisionSchema.parse({
    feeling_words: "Curious and steady",
    thought: "I try one careful thing.",
    moves: moves.map((move) => ({ params: {}, speech: null, target: null, why: "A small test.", ...move })),
  });
}

function runUntilIdle(engine: WorldEngine, maxSeconds = 240): void {
  for (let i = 0; i < maxSeconds; i += 1) {
    engine.advance(1, { persistEvery: 0 });
    if (engine.getNow().doing.action === null) return;
  }
}

function runDecisionToCompletion(engine: WorldEngine, moves: Array<Record<string, unknown>>): number {
  const result = engine.applyDecision(decision(moves), {
    source: "small_model",
    model_name: "test-model",
    prompt_tokens: 1,
    completion_tokens: 1,
    latency_ms: 1,
    trigger: "action_complete",
  });
  if (result.accepted > 0) runUntilIdle(engine);
  return result.accepted;
}

function seedIngredients(
  store: AppDatabase,
  config: AppConfig,
  quantities: Record<string, number>,
  day = 1,
): InventoryEngine {
  const inv = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => new Date(T0).toISOString(),
  });
  inv.ensureSeedCatalog(day, new Date(T0).toISOString());
  for (const [slug, quantity] of Object.entries(quantities)) {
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
  return inv;
}

describe("character-core as a living document", () => {
  it("carries sheet_version 5, the living-document rule and data-driven crafting limits", () => {
    const config = makeConfig();
    const raw = JSON.parse(
      fs.readFileSync(path.join(config.rootDir, "apps", "server", "config", "character-core.json"), "utf8"),
    ) as {
      sheet_version: number;
      living_document?: { rule?: string };
      crafting_limits?: { max_new_items_per_day?: number };
      character_sheet_locked: { core: string[]; drives: string[]; quirks: string[]; fears: string[] };
    };
    expect(raw.sheet_version).toBe(5);
    expect(raw.living_document?.rule).toMatch(/sheet_version/);
    expect(raw.crafting_limits?.max_new_items_per_day).toBe(6);
    expect(config.craftingLimits.max_total_items).toBe(120);
    expect(config.craftingLimits.messages.stock_full).toMatch(/full/i);
    const sheetText = Object.values(raw.character_sheet_locked).flat().join(" ");
    expect(sheetText).toMatch(/library of interests/i);
    expect(sheetText).toMatch(/step inside/i);
    expect(sheetText).toMatch(/few new things per day/i);
    expect(sheetText).toMatch(/name the weather in thought/i);
    expect(sheetText).toMatch(/visitor parchment is real/i);
    expect(sheetText).toMatch(/never repeat a thought/i);
    expect(sheetText).toMatch(/Tik.*roams with collision/i);
  });

  it("syncs new locked v3 lines into an existing database and keeps self-added traits", () => {
    const config = makeConfig();
    const store = new AppDatabase(config);
    const full = config.character.character_sheet_locked;
    const fullCount = full.core.length + full.drives.length + full.quirks.length + full.fears.length;
    // Simulate an older database that only had the two first core lines.
    store.initLockedSheet({
      core: full.core.slice(0, 2),
      drives: [],
      quirks: [],
      fears: [],
    });
    const before = store.getSheetLines({ activeOnly: true }).filter((line) => line.locked === 1);
    expect(before).toHaveLength(2);
    store.insertSheetLine({
      section: "self_added",
      text: "I prefer working with my wings slightly raised.",
      locked: false,
      active: true,
      evidence_cycles: 6,
    });
    store.initLockedSheet(full);
    const active = store.getSheetLines({ activeOnly: true });
    const locked = active.filter((line) => line.locked === 1);
    expect(locked).toHaveLength(fullCount);
    expect(locked.some((line) => /library of interests/i.test(line.text))).toBe(true);
    const adaptive = active.filter((line) => line.section === "self_added");
    expect(adaptive).toHaveLength(1);
    expect(adaptive[0]?.text).toMatch(/wings slightly raised/);
    store.close();
  });
});

describe("crafting limits (per day and stock)", () => {
  it("caps brews per day, reports a dry English limit message, logs limit_hit and creates no item", () => {
    const limits = { max_new_items_per_day: 3, max_brewed_per_day: 2, max_crafted_per_day: 2, max_total_items: 24 };
    const { config, store, engine } = setupEngine(limits);
    const inv = seedIngredients(store, config, { night_dew: 8, glow_powder: 6, moss: 6, dried_leaf: 2 });

    expect(runDecisionToCompletion(engine, [{ action: "brew_potion", params: { ingredients: ["night_dew", "glow_powder"], station: "atelier" }, why: "Brew one." }])).toBe(1);
    expect(runDecisionToCompletion(engine, [{ action: "brew_potion", params: { ingredients: ["night_dew", "moss"], station: "atelier" }, why: "Brew two." }])).toBe(1);
    const status = inv.getCraftingLimits(1);
    expect(status.brewed_today).toBe(2);
    expect(status.new_items_today).toBe(2);
    expect(status.can_brew).toBe(false);
    expect(status.limit_code).toBe("daily_brew");
    expect(status.message).toMatch(/brewed enough new potions/i);

    const countBefore = inv.getTotalItemCount();
    const recipesBefore = store.listAlchemyRecipes().length;
    expect(
      runDecisionToCompletion(engine, [
        { action: "brew_potion", params: { ingredients: ["glow_powder", "moss"], station: "atelier" }, why: "Brew three." },
      ]),
    ).toBe(1);
    const countAfter = inv.getTotalItemCount();
    expect(countAfter).toBe(countBefore);
    expect(store.listAlchemyRecipes().length).toBe(recipesBefore);

    const lastLog = store.listActionLogs({ limit: 20 }).find((l) => l.action_type === "brew_potion")!;
    expect(lastLog.action_type).toBe("brew_potion");
    expect(lastLog.decision_source).toBe("small_model");
    expect(lastLog.speech).toMatch(/brewed enough new potions/i);
    const payload = JSON.parse(lastLog.payload_json ?? "{}") as { limit_hit?: string; limit_message?: string };
    expect(payload.limit_hit).toBe("daily_brew");
    expect(payload.limit_message).toMatch(/brewed enough new potions/i);
    expect(engine.getNow().thought).toMatch(/brewed enough new potions/i);
    // Ingredients were not consumed by the blocked attempt.
    expect(inv.getQuantity("glow_powder")).toBe(6 - 1);
    expect(inv.getQuantity("moss")).toBe(6 - 1);
    store.close();
  });

  it("caps total new items per day across brews and crafts, then resets on the next world day", () => {
    const limits = { max_new_items_per_day: 3, max_brewed_per_day: 2, max_crafted_per_day: 2, max_total_items: 24 };
    const { config, store, engine } = setupEngine(limits);
    const inv = seedIngredients(store, config, { night_dew: 10, glow_powder: 6, moss: 6 });

    expect(runDecisionToCompletion(engine, [{ action: "brew_potion", params: { ingredients: ["night_dew", "glow_powder"], station: "atelier" }, why: "Brew one." }])).toBe(1);
    expect(runDecisionToCompletion(engine, [{ action: "brew_potion", params: { ingredients: ["night_dew", "moss"], station: "atelier" }, why: "Brew two." }])).toBe(1);
    expect(runDecisionToCompletion(engine, [{ action: "craft_at_station", params: { station: "atelier", ingredients: ["night_dew"] }, why: "Craft one." }])).toBe(1);
    expect(inv.getCraftingLimits(1).new_items_today).toBe(3);
    expect(inv.getCraftingLimits(1).can_craft).toBe(false);

    const countBefore = inv.getTotalItemCount();
    expect(runDecisionToCompletion(engine, [{ action: "craft_at_station", params: { station: "atelier", ingredients: ["moss"] }, why: "Craft two." }])).toBe(1);
    expect(inv.getTotalItemCount()).toBe(countBefore);
    const lastLog = store.listActionLogs({ limit: 20 }).find((l) => {
      if (l.action_type !== "craft_at_station") return false;
      const p = JSON.parse(l.payload_json ?? "{}") as { limit_hit?: string };
      return p.limit_hit === "daily_new";
    })!;
    const payload = JSON.parse(lastLog.payload_json ?? "{}") as { limit_hit?: string; limit_message?: string };
    expect(payload.limit_hit).toBe("daily_new");
    expect(payload.limit_message).toMatch(/made enough new things today/i);
    expect(lastLog.speech).toMatch(/made enough new things today/i);

    // Counters are persisted in SQLite kv across engine/InventoryEngine restarts.
    const reopened = new InventoryEngine(store, { limits: config.craftingLimits, now: () => new Date(T0).toISOString() });
    expect(reopened.getCraftingLimits(1).brewed_today).toBe(2);
    expect(reopened.getCraftingLimits(1).crafted_today).toBe(1);
    // Next world day has a fresh allowance.
    const nextDay = reopened.getCraftingLimits(2);
    expect(nextDay.brewed_today).toBe(0);
    expect(nextDay.new_items_today).toBe(0);
    expect(nextDay.can_brew).toBe(true);
    expect(nextDay.can_craft).toBe(true);
    expect(nextDay.room_new_today).toBe(3);
    store.close();
  });

  it("blocks creations and gathering when total stock is full and says so", () => {
    const limits = { max_new_items_per_day: 6, max_brewed_per_day: 3, max_crafted_per_day: 4, max_total_items: 4 };
    const { config, store, engine } = setupEngine(limits);
    const inv = seedIngredients(store, config, { night_dew: 3, glow_powder: 1 });
    expect(inv.getTotalItemCount()).toBe(4);
    const status = inv.getCraftingLimits(1);
    expect(status.can_brew).toBe(false);
    expect(status.limit_code).toBe("stock_full");
    expect(status.message).toMatch(/full/i);

    expect(runDecisionToCompletion(engine, [{ action: "brew_potion", params: { ingredients: ["night_dew", "glow_powder"], station: "atelier" }, why: "Brew anyway." }])).toBe(1);
    expect(inv.getTotalItemCount()).toBe(4);
    expect(inv.getQuantity("night_dew")).toBe(3);
    expect(inv.getQuantity("glow_powder")).toBe(1);
    const lastLog = store.listActionLogs({ limit: 20 }).find((l) => {
      if (l.action_type !== "brew_potion") return false;
      const p = JSON.parse(l.payload_json ?? "{}") as { limit_hit?: string };
      return p.limit_hit === "stock_full";
    })!;
    const payload = JSON.parse(lastLog.payload_json ?? "{}") as { limit_hit?: string; limit_message?: string };
    expect(payload.limit_hit).toBe("stock_full");
    expect(payload.limit_message).toMatch(/full/i);
    expect(lastLog.speech).toMatch(/full/i);
    expect(engine.getDecisionContext("idle").crafting_limits?.room_stock).toBe(0);
    store.close();
  });
});

describe("Alder enters interiors and works inside", () => {
  it("enters a building, interacts with a prop while visitors can find him inside, then leaves", () => {
    const { engine, store } = setupEngine();
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });

    expect(runDecisionToCompletion(engine, [{ action: "enter_building", target: "atelier", why: "Go inside the atelier." }])).toBe(1);
    const insideCtx = engine.getDecisionContext("idle");
    expect(insideCtx.interior?.building_id).toBe("atelier");
    expect(engine.getActorPositions().alder.room_id).toBe("atelier");
    expect(engine.getNow().interior?.building_id).toBe("atelier");
    expect(insideCtx.available_actions.some((action) => action.action === "interact_with_prop")).toBe(true);

    const props = insideCtx.interiors?.find((room) => room.building_id === "atelier")?.props ?? [];
    const prop = props.find((item) => item.interactions.length > 0);
    expect(prop).toBeDefined();
    const interaction = prop!.interactions[0]!;
    expect(
      runDecisionToCompletion(engine, [
        {
          action: "interact_with_prop",
          target: prop!.id,
          params: { building_id: "atelier", interaction: interaction.action },
          why: "Use the prop inside.",
        },
      ]),
    ).toBe(1);

    const interactLog = store.listActionLogs({ limit: 5 }).find((log) => log.action_type === "interact_with_prop");
    expect(interactLog).toBeDefined();
    const payload = JSON.parse(interactLog!.payload_json ?? "{}") as { interior_building?: string; interaction?: string; prop_id?: string };
    expect(payload.interior_building).toBe("atelier");
    expect(payload.interaction).toBe(interaction.action);
    expect(payload.prop_id).toBe(prop!.id);
    expect(engine.getDecisionContext("idle").interior?.building_id).toBe("atelier");
    expect(engine.getActorPositions().alder.room_id).toBe("atelier");

    expect(runDecisionToCompletion(engine, [{ action: "exit_building", target: "atelier", why: "Back outside." }])).toBe(1);
    expect(engine.getDecisionContext("idle").interior).toBeNull();
    expect(engine.getActorPositions().alder.room_id).toBeNull();
  });

  it("autopilot periodically enters distinct interiors, interacts inside and leaves again", { timeout: 180000 }, async () => {
    const { config, engine, store } = setupEngine();
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const autopilot = new Autopilot(config);
    const roomsSeen = new Set<string>();
    let decisions = 0;
    let ticks = 0;
    while (decisions < 160 && ticks < 26000) {
      const now = engine.getNow();
      if (now.doing.action === null) {
        const context = engine.getDecisionContext("action_complete");
        const plan = autopilot.chooseDecision(context);
        if (!plan) break;
        const result = engine.applyDecision(plan, { source: "fallback", trigger: "action_complete" });
        decisions += 1;
        if (result.accepted === 0) break;
      }
      engine.tick();
      ticks += 1;
      // Yield now and then: the loop can run for over a minute, and blocking the
      // worker event loop that long trips Vitest's 60 s RPC timeout (onTaskUpdate).
      if (ticks % 200 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
      const room = engine.getActorPositions().alder.room_id;
      if (room && engine.getNow().doing.action === "interact_with_prop") roomsSeen.add(room);
    }

    const logs = store.listActionLogs({ limit: 3000 });
    const enters = logs.filter((log) => log.action_type === "enter_building");
    const interacts = logs.filter((log) => log.action_type === "interact_with_prop");
    const exits = logs.filter((log) => log.action_type === "exit_building");
    const enteredBuildings = new Set(
      enters.map((log) => {
        try {
          const payload = JSON.parse(log.payload_json ?? "{}") as { interior_building?: string };
          return payload.interior_building ?? log.target_location ?? "";
        } catch {
          return log.target_location ?? "";
        }
      }),
    );
    expect(enters.length).toBeGreaterThanOrEqual(3);
    expect(enteredBuildings.size).toBeGreaterThanOrEqual(3);
    expect(interacts.length).toBeGreaterThanOrEqual(4);
    expect(roomsSeen.size).toBeGreaterThanOrEqual(2);
    expect(exits.length).toBeGreaterThanOrEqual(2);
    // Every interaction really happened inside a real room.
    for (const log of interacts) {
      const payload = JSON.parse(log.payload_json ?? "{}") as { interior_building?: string; interaction?: string };
      expect(payload.interior_building).toBeTruthy();
      expect(payload.interaction).toBeTruthy();
    }
  });
});
