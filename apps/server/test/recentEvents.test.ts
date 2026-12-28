import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";
import type { TriggerReason } from "../src/contracts";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { makeContext, makeStore } from "./helpers/brainTestUtils";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-events-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "events.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
}

function setup(tickMs = 1000) {
  const config = makeConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs, seed: 42 });
  cleanups.push(() => store.close());
  return { config, store, engine };
}

describe("Neutral recent_events and triggers", () => {
  it("records a neutral event and triggers a decision for new art and visitor points", () => {
    const { engine } = setup();
    const triggers: TriggerReason[] = [];
    engine.setCallbacks({ onDecisionNeeded: (trigger) => triggers.push(trigger) });

    engine.recordWorldEvent("new_art", "A new drawing was hung on the archive wall.", "new_art");
    expect(triggers).toEqual(["new_art"]);

    const context = engine.getDecisionContext("new_art");
    expect(context.recent_events?.[0]).toMatchObject({
      kind: "new_art",
      text: "A new drawing was hung on the archive wall.",
    });
    expect(context.recent_events?.[0]?.world_day).toBe(1);
  });

  it("records a weather shift while the world runs and keeps the event list bounded", () => {
    const { engine } = setup(60_000);
    const triggers: TriggerReason[] = [];
    engine.setCallbacks({
      onDecisionNeeded: (trigger) => {
        triggers.push(trigger);
        engine.applyFallback(trigger);
      },
    });
    const startKind = engine.getNow().world.weather_kind;
    let shifted = false;
    for (let i = 0; i < 3000 && !shifted; i += 1) {
      engine.tick();
      shifted = engine.getNow().world.weather_kind !== startKind;
    }
    expect(shifted).toBe(true);
    const events = engine.getDecisionContext("idle").recent_events ?? [];
    expect(events.some((event) => event.kind === "weather_shift")).toBe(true);
    const shift = events.find((event) => event.kind === "weather_shift")!;
    expect(shift.text).toMatch(/^The weather changed to [a-z ]+\.$/);

    for (let i = 0; i < 12; i += 1) engine.recordWorldEvent("help_completed", `Visitor help ${i}.`);
    expect(engine.getDecisionContext("idle").recent_events).toHaveLength(5);
  });

  it("puts neutral events in the prompt payload and keeps the prompt under budget", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const many = Array.from({ length: 8 }, (_, i) => ({
      kind: "weather_shift" as const,
      text: `The weather changed to rain and the lamps came on near the pond step ${i}.`,
      world_day: 3,
      world_minute: 1200 + i,
    }));
    const context = makeContext(config, { recent_events: many });
    const messages = builder.buildDecisionMessages(context);
    const payload = JSON.parse(messages[1]?.content ?? "{}") as {
      recent_events?: string[];
    };
    expect(Array.isArray(payload.recent_events)).toBe(true);
    expect((payload.recent_events ?? []).length).toBeGreaterThanOrEqual(1);
    expect((payload.recent_events ?? []).length).toBeLessThanOrEqual(5);
    expect(payload.recent_events?.[0]).toContain("The weather changed to rain");
    expect(builder.estimateTokens(messages)).toBeLessThan(2200);

    const mixed = makeContext(config, {
      recent_events: [
        { kind: "weather_shift", text: "Het weer is veranderd naar regen.", world_day: 3, world_minute: 1200 },
        { kind: "new_art", text: "A new drawing was hung on the archive wall.", world_day: 3, world_minute: 1201 },
      ],
    });
    const mixedPayload = JSON.parse(builder.buildDecisionMessages(mixed)[1]?.content ?? "{}") as {
      recent_events?: string[];
    };
    expect(mixedPayload.recent_events).toContain("A new drawing was hung on the archive wall.");
    expect(JSON.stringify(mixedPayload.recent_events)).not.toContain("veranderd");
  });
});
