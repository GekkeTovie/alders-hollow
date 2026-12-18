import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { TimeSystem } from "../src/sim/TimeSystem";
import { WorldEngine } from "../src/sim/WorldEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { makeConfig, makeStore } from "./helpers/brainTestUtils";

const config = makeConfig();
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

describe("snellere werelddagen (3 per 24 echte uren)", () => {
  it("loopt in de engine 3× en laat een dagovergang om middernacht kloppen", () => {
    const store = makeStore(config);
    const engine = new WorldEngine(config, store, {
      // 22:59:50 UTC = 23:59:50 CET, dag 1 en wakker.
      nowMs: Date.UTC(2026, 11, 16, 22, 59, 50),
      tickMs: 1000,
      seed: 11,
    });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const before = engine.getNow();
    expect(before.world.day).toBe(1);
    expect(before.world.clock).toBe("23:59");
    expect(before.world.sleeping).toBe(false);
    expect(before.world.time_scale).toBe(3);

    // 10 echte seconden = 30 wereldseconden: over de wereldmiddernacht heen.
    engine.advance(10);
    const after = engine.getNow();
    expect(after.world.day).toBe(2);
    expect(after.world.clock).toBe("00:00");
    expect(after.world.minute).toBeCloseTo(20 / 60, 4);
    expect(after.world.sleeping).toBe(false);
  });

  it("laat behoeftes per echte seconde gelijk dalen en per wereldminuut 3× langzamer", () => {
    const awakeStore = makeStore(config);
    const engine = new WorldEngine(config, awakeStore, {
      nowMs: Date.UTC(2026, 11, 16, 17, 0, 0), // 18:00 CET, wakker
      tickMs: 1000,
      seed: 12,
    });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const before = engine.getNow();
    const activeScale = config.character.rhythm.active_time_scale;
    const curiosityDecay = config.needs.needs.curiosity.decay_per_sec;

    // 60 echte seconden = 3 wereldminuten.
    engine.advance(60);
    const after = engine.getNow();
    expect(after.world.minute - before.world.minute).toBeCloseTo(3, 4);
    const lost = before.needs.curiosity - after.needs.curiosity;
    // Per echte seconde dezelfde snelheid als vóór de omschakeling (active_time_scale).
    expect(lost).toBeCloseTo(curiosityDecay * activeScale * 60, 5);
    // Per wereldminuut 3× langzamer dan bij een 1:1-klok.
    expect(lost / 3).toBeCloseTo(curiosityDecay * activeScale * 20, 5);
    expect(lost / 3).toBeLessThan(curiosityDecay * activeScale * 60 * 0.5);

    // Tijdens slapen: dezelfde echte-tijdsnelheid met sleep_time_scale en sleep_decay_factor.
    const sleepStore = makeStore(config);
    const sleeping = new WorldEngine(config, sleepStore, {
      nowMs: Date.UTC(2026, 11, 17, 11, 45, 0), // 12:45 CET, slaap 09:00–16:00
      tickMs: 1000,
      seed: 13,
    });
    sleeping.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    expect(sleeping.isSleeping()).toBe(true);
    const sleepBefore = sleeping.getNow();
    const quietRule = config.needs.needs.quiet;
    sleeping.advance(20); // 20 echte seconden = 1 wereldminuut
    const sleepAfter = sleeping.getNow();
    expect(sleepAfter.world.minute - sleepBefore.world.minute).toBeCloseTo(1, 4);
    expect(sleepBefore.needs.quiet - sleepAfter.needs.quiet).toBeCloseTo(
      quietRule.decay_per_sec * (quietRule.sleep_decay_factor ?? 1) * config.character.rhythm.sleep_time_scale * 20,
      5,
    );
  });

  it("reset de daglimieten elke werelddag: 6 nieuwe spullen, 3 brouwsels en 4 ambachten, 3× per etmaal", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-worlddays-"));
    tmpDirs.push(dir);
    const publicDir = path.join(dir, "public");
    fs.mkdirSync(publicDir, { recursive: true });
    const base = loadConfig({
      rootDir: findProjectRoot(process.cwd()),
      doNotLoadEnvFile: true,
      env: {
        ...process.env,
        DATA_DIR: dir,
        DB_PATH: path.join(dir, "worlddays.db"),
        BACKUP_DIR: path.join(dir, "backups"),
        PUBLIC_WEB_DIR: publicDir,
        LLM_ENABLED: "false",
        AMBIENT_PULSE_ENABLED: "false",
        LOG_LEVEL: "silent",
      },
    });
    const limits = { ...base.craftingLimits, max_total_items: 200 };
    const testConfig: AppConfig = { ...base, craftingLimits: limits };
    const store = new AppDatabase(testConfig);
    store.initLockedSheet(testConfig.character.character_sheet_locked);
    const nowIso = new Date(Date.UTC(2026, 11, 17, 12, 0, 0)).toISOString();
    const now = () => nowIso;
    const inv = new InventoryEngine(store, { publicWebDir: publicDir, limits, now });
    inv.ensureSeedCatalog(5, nowIso);
    for (const [slug, quantity] of [
      ["night_dew", 20],
      ["glow_powder", 20],
      ["moss", 20],
    ] as const) {
      expect(
        inv.addItem({ slug, quantity, storage_slot: "satchel", source: "scavenged", day: 5, nowIso }),
      ).not.toBeNull();
    }
    expect(limits.max_new_items_per_day).toBe(6);
    expect(limits.max_brewed_per_day).toBe(3);
    expect(limits.max_crafted_per_day).toBe(4);

    // Drie werelddagen = precies 24 echte uren op de 3×-klok, met elke dag een verse voorraad limieten.
    for (let day = 5; day <= 7; day += 1) {
      for (let i = 0; i < 3; i += 1) {
        expect(
          inv.brewPotion({ ingredients: ["night_dew", "glow_powder"], station: "atelier", day, nowIso }),
        ).not.toBeNull();
      }
      expect(inv.checkCraftLimit("brew", day).limit_code).toBe("daily_brew");
      expect(inv.brewPotion({ ingredients: ["night_dew", "glow_powder"], station: "atelier", day, nowIso })).toBeNull();

      for (let i = 0; i < 3; i += 1) {
        expect(inv.craftAtStation({ station: "atelier", ingredients: ["moss"], day, nowIso })).not.toBeNull();
      }
      const used = inv.getCraftingLimits(day);
      expect(used.brewed_today).toBe(3);
      expect(used.crafted_today).toBe(3);
      expect(used.new_items_today).toBe(6);
      expect(used.can_brew).toBe(false);
      expect(used.can_craft).toBe(false);

      const nextDay = inv.getCraftingLimits(day + 1);
      expect(nextDay.brewed_today).toBe(0);
      expect(nextDay.crafted_today).toBe(0);
      expect(nextDay.new_items_today).toBe(0);
      expect(nextDay.can_brew).toBe(true);
      expect(nextDay.can_craft).toBe(true);
    }

    const clock = new TimeSystem(testConfig.character.rhythm);
    expect(clock.advance(5, 13 * 60 + 10, 24 * 3600 * 1000).day).toBe(8);
    store.close();
  });
});
