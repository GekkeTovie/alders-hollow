import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";
import {
  NIGHT_QUEST_DONE_KV,
  NIGHT_QUEST_INTERVAL_DAYS,
  isNightQuestDay,
  nightQuestForDay,
} from "../src/sim/NightQuest";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
const tmpDirs: string[] = [];
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    try {
      cleanups.pop()!();
    } catch {
      // best effort
    }
  }
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeConfig(): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-night-quest-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "night-quest.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
}

function setup(tickMs = 180_000) {
  const config = makeConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs, seed: 42 });
  cleanups.push(() => store.close());
  return { store, engine };
}

describe("Rare nightly side quest rule", () => {
  it("fires only on every twelfth world day: 5, 17, 29, 41 and so on", () => {
    expect(NIGHT_QUEST_INTERVAL_DAYS).toBe(12);
    expect([5, 17, 29, 41, 53].every(isNightQuestDay)).toBe(true);
    expect([1, 2, 3, 4, 6, 7, 11, 12, 16, 18, 40, 42, 0, -5, Number.NaN].some(isNightQuestDay)).toBe(false);

    let rareDays = 0;
    for (let day = 1; day <= 365; day += 1) {
      if (nightQuestForDay(day)) rareDays += 1;
    }
    expect(rareDays).toBe(31);
    expect(rareDays / 365).toBeLessThan(0.1);

    expect(nightQuestForDay(4)).toBeNull();
    expect(nightQuestForDay(6)).toBeNull();
    expect(nightQuestForDay(5)).toMatchObject({ id: "watch_stars", location_id: "lookout", day: 5 });
    expect(nightQuestForDay(17)).toMatchObject({ id: "check_archive", location_id: "archive", day: 17 });
    expect(nightQuestForDay(29)).toMatchObject({ id: "watch_stars", location_id: "lookout" });
    expect(nightQuestForDay(41)).toMatchObject({ id: "check_archive", location_id: "archive" });
    const quest = nightQuestForDay(5)!;
    expect(quest.minute).toBeGreaterThanOrEqual(16 * 60);
    expect(quest.minute).toBeLessThan(24 * 60);
    expect(quest.memory).toMatch(/^On a quiet night /);
    expect(quest.event_text).toMatch(/^Quiet night quest: /);
    expect(quest.thought.length).toBeGreaterThan(10);
  });
});

describe("Nightly side quest in the engine", () => {
  it("writes one action log line, one memory and one neutral event on day 5, then stays quiet", () => {
    const { store, engine } = setup();
    engine.setCallbacks({
      onDecisionNeeded: (trigger) => {
        engine.applyFallback(trigger);
      },
    });

    for (let i = 0; i < 900; i += 1) engine.tick();

    expect(engine.getWorldDay()).toBeGreaterThanOrEqual(5);
    const questLogs = store.listActionLogs({ limit: 5000 }).filter((log) => log.action_type === "night_side_quest");
    expect(questLogs).toHaveLength(1);
    const log = questLogs[0]!;
    expect(log.world_day).toBe(5);
    expect(log.target_location).toBe("lookout");
    expect(log.reason_why).toBe("Watch the stars from The Edge");
    expect(JSON.parse(log.payload_json ?? "{}")).toMatchObject({
      type: "night_side_quest",
      quest_id: "watch_stars",
      location_id: "lookout",
      world_day: 5,
    });

    const memoryText = "On a quiet night I slipped out to The Edge and watched the stars for a while.";
    const memories = store.getMemories().filter((memory) => memory.text === memoryText);
    expect(memories).toHaveLength(1);
    expect(memories[0]?.created_day).toBe(5);
    expect(JSON.parse(memories[0]?.meta_json ?? "{}")).toMatchObject({
      type: "night_side_quest",
      quest_id: "watch_stars",
    });

    const context = engine.getDecisionContext("idle");
    const event = context.recent_events?.find((entry) => entry.kind === "night_side_quest");
    expect(event).toMatchObject({
      kind: "night_side_quest",
      text: "Quiet night quest: I watched the stars from The Edge.",
      world_day: 5,
    });
    expect(store.getKv(NIGHT_QUEST_DONE_KV)).toMatch(/^5$/);

    // Extra ticks on the same night do not repeat the quest.
    for (let i = 0; i < 40; i += 1) engine.tick();
    expect(store.listActionLogs({ limit: 5000 }).filter((entry) => entry.action_type === "night_side_quest")).toHaveLength(1);
  });

  it("shows the planned quest for the current world day in /now and marks it done after firing", () => {
    const { engine } = setup();
    engine.setCallbacks({
      onDecisionNeeded: (trigger) => {
        engine.applyFallback(trigger);
      },
    });

    // Day 1 has no quest.
    expect(engine.getNow().world.night_quest ?? null).toBeNull();

    let reachedQuestDay = false;
    for (let i = 0; i < 900 && !reachedQuestDay; i += 1) {
      engine.tick();
      const quest = engine.getNow().world.night_quest;
      if (engine.getWorldDay() === 5 && quest !== null && quest !== undefined) {
        reachedQuestDay = true;
        expect(quest).toMatchObject({ id: "watch_stars", location_id: "lookout", minute: 1320 });
      }
    }
    expect(reachedQuestDay).toBe(true);
    let done = false;
    for (let i = 0; i < 250 && !done; i += 1) {
      engine.tick();
      if (engine.getWorldDay() !== 5) break;
      done = engine.getNow().world.night_quest?.done === true;
    }
    expect(done).toBe(true);
  });
});
