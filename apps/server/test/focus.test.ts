import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { TempoController } from "../src/sim/TempoController";
import { WorldEngine } from "../src/sim/WorldEngine";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
const MUSIC_ACTIONS = new Set([
  "compose_small_song",
  "play_kalimba",
  "record_melody",
  "play_handpan",
  "play_glockenspiel",
  "play_ocarina",
  "play_frame_drum",
  "tune_instrument",
  "play_piano",
  "tune_strings",
  "walk_to",
  "enter_building",
  "exit_building",
]);
const ALCHEMY_INTERACTIONS = new Set(["mix_flasks", "distill_essence", "stir_cauldron", "inspect_notes"]);

function makeConfig(overrides?: (config: AppConfig) => void): { config: AppConfig; tmpDir: string; db: AppDatabase } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-focus-test-"));
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: { ...process.env, DATA_DIR: tmpDir, DB_PATH: path.join(tmpDir, "test.db"), LLM_ENABLED: "false" },
  });
  overrides?.(config);
  const db = new AppDatabase(config);
  return { config, tmpDir, db };
}

function startMusicFocus(engine: WorldEngine): void {
  engine.applyDecision(
    {
      feeling_words: "quiet and ready",
      thought: "A long block for one small motif.",
      moves: [
        {
          action: "compose_small_song",
          target: "sound_corner",
          params: { focus_minutes: 30, focus_goal: "Write a short night motif" },
          why: "Start a focused music block.",
          speech: null,
        },
      ],
    },
    { source: "small_model" },
  );
}

function waitForFocus(engine: WorldEngine, maxSeconds = 120): void {
  for (let i = 0; i < maxSeconds; i += 1) {
    if (engine.getFocusSession()) return;
    engine.advance(1, { persistEvery: 0 });
  }
  throw new Error("focus session did not start");
}

function waitForFocusEnd(engine: WorldEngine, maxSeconds = 1900): void {
  for (let i = 0; i < maxSeconds; i += 1) {
    if (!engine.getFocusSession()) return;
    engine.advance(1, { persistEvery: 0 });
  }
  throw new Error("focus session did not end");
}

describe("Focus configuratie en tempo", () => {
  const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
  const controller = new TempoController(config.pacing);

  it("gebruikt 30 echte minuten als standaard en klemt de duur", () => {
    expect(controller.resolveFocusMinutes(undefined)).toBe(30);
    expect(controller.resolveFocusMinutes(5)).toBe(10);
    expect(controller.resolveFocusMinutes(120)).toBe(60);
    expect(controller.resolveFocusMinutes(42)).toBe(42);
  });

  it("herkent alchemy- en muziekacties als focusdomeinen", () => {
    expect(controller.focusDomainFor("compose_small_song")).toBe("music");
    expect(controller.focusDomainFor("play_kalimba")).toBe("music");
    expect(controller.focusDomainFor("mix_flasks")).toBe("alchemy");
    expect(controller.focusDomainFor("mix_ink")).toBe("alchemy");
    expect(controller.focusDomainFor("draw_small_sketch")).toBeNull();
  });

  it("onderbreekt alleen bij een urgente behoefte of gevaar", () => {
    const needs = {
      rest: 0.8,
      curiosity: 0.5,
      social: 0.7,
      expression: 0.6,
      quiet: 0.8,
      food: 0.7,
      stimulation: 0.5,
    };
    expect(controller.urgentFocusInterrupt(needs)).toBeNull();
    expect(controller.urgentFocusInterrupt({ ...needs, food: 0.1 })).toMatchObject({ key: "food" });
    expect(controller.urgentFocusInterrupt({ ...needs, rest: 0.05 })).toMatchObject({ key: "rest" });
    expect(controller.urgentFocusInterrupt(needs, { companionFlipped: true })).toMatchObject({
      key: "companion_flipped",
      label: "danger",
    });
  });
});

describe("Focus-sessies in de engine", () => {
  let tmpDir = "";
  let db: AppDatabase | null = null;

  afterEach(() => {
    try {
      db?.close();
    } catch {
      // al gesloten
    }
    db = null;
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = "";
  });

  it("loopt 30 echte minuten door met één muziekactiviteit, zonder pauzes", () => {
    const setup = makeConfig();
    tmpDir = setup.tmpDir;
    db = setup.db;
    const engine = new WorldEngine(setup.config, db, { nowMs: T0, tickMs: 1000, seed: 7 });
    startMusicFocus(engine);
    waitForFocus(engine);
    const focus = engine.getFocusSession()!;
    expect(focus.domain).toBe("music");
    expect(focus.plannedMinutes).toBe(30);
    expect(focus.endsAtMs - focus.startedAtMs).toBe(30 * 60 * 1000);

    const nowDuring = engine.getNow();
    expect(nowDuring.focus?.label).toBe("Music");
    expect(nowDuring.focus?.remaining_sec).toBeGreaterThan(0);
    expect(nowDuring.tempo?.focus_session?.domain).toBe("music");

    const before = db.listActionLogs({ limit: 1 })[0]?.id ?? 0;
    waitForFocusEnd(engine);
    const outcome = engine.getLastFocusOutcome()!;
    expect(outcome.ended_reason).toBe("completed");
    expect(outcome.interrupted_by).toBeNull();
    expect(outcome.actual_sec).toBeGreaterThanOrEqual(1799);
    expect(outcome.actual_sec).toBeLessThanOrEqual(1805);
    expect(outcome.actions_completed).toBeGreaterThan(10);

    const logs = db.listActionLogs({ limit: 500 }).filter((log) => log.id > before);
    const during = logs.filter(
      (log) =>
        Date.parse(log.created_at) >= Date.parse(outcome.started_at) &&
        Date.parse(log.created_at) <= Date.parse(outcome.ended_at),
    );
    expect(during.length).toBeGreaterThan(10);
    expect(during.some((log) => log.action_type === "idle_micro")).toBe(false);
    for (const log of during) {
      const payload = JSON.parse(log.payload_json ?? "{}") as { interaction?: string; focus_goal?: string; focus_domain?: string };
      const action = log.action_type === "interact_with_prop" ? payload.interaction : log.action_type;
      expect(MUSIC_ACTIONS.has(action ?? "")).toBe(true);
      expect(payload.focus_domain).toBe("music");
      expect(payload.focus_goal).toBe("Write a short night motif");
    }

    // Na de sessie geldt het aandachtige tempo weer: er volgt een normale pauze.
    engine.advance(240, { persistEvery: 0 });
    const after = db
      .listActionLogs({ limit: 500 })
      .filter((log) => log.id > before && Date.parse(log.created_at) > Date.parse(outcome.ended_at));
    expect(after.some((log) => log.action_type === "idle_micro")).toBe(true);
  });

  it("stopt de sessie bij een urgente hongerbehoefte en hervat daarna het tempo", () => {
    const setup = makeConfig((config) => {
      if (config.pacing.focus) config.pacing.focus.interrupt_needs.food = 0.71;
    });
    tmpDir = setup.tmpDir;
    db = setup.db;
    const engine = new WorldEngine(setup.config, db, { nowMs: T0, tickMs: 1000, seed: 7 });
    startMusicFocus(engine);
    waitForFocus(engine);
    engine.advance(5, { persistEvery: 0 });
    const outcome = engine.getLastFocusOutcome()!;
    expect(outcome.ended_reason).toBe("interrupted");
    expect(outcome.interrupted_by).toBe("food");
    expect(outcome.interrupted_label).toBe("hunger or thirst");
    expect(outcome.actual_sec).toBeLessThan(30);
    expect(engine.getFocusSession()).toBeNull();

    engine.advance(240, { persistEvery: 0 });
    const logs = db.listActionLogs({ limit: 500 });
    expect(logs.some((log) => log.action_type === "idle_micro")).toBe(true);
  });

  it("werkt ook een alchemy-sessie in het atelier door zonder pauzes", () => {
    const setup = makeConfig((config) => {
      if (config.pacing.focus) {
        config.pacing.focus.min_minutes = 1;
        config.pacing.focus.max_minutes = 1;
        config.pacing.focus.default_minutes = 1;
      }
    });
    tmpDir = setup.tmpDir;
    db = setup.db;
    const engine = new WorldEngine(setup.config, db, { nowMs: T0, tickMs: 1000, seed: 7 });
    engine.applyDecision(
      {
        feeling_words: "steady hands",
        thought: "The workbench is ready.",
        moves: [
          { action: "enter_building", target: "atelier", params: {}, why: "Go to the workbench.", speech: null },
          {
            action: "interact_with_prop",
            target: "atelier_workbench",
            params: { building_id: "atelier", interaction: "mix_flasks", focus_minutes: 1, focus_goal: "Test one mixture" },
            why: "Start a focused alchemy block.",
            speech: null,
          },
        ],
      },
      { source: "small_model" },
    );
    waitForFocus(engine, 180);
    const focus = engine.getFocusSession()!;
    expect(focus.domain).toBe("alchemy");
    expect(focus.plannedMinutes).toBe(1);
    const before = db.listActionLogs({ limit: 1 })[0]?.id ?? 0;
    waitForFocusEnd(engine, 180);
    const outcome = engine.getLastFocusOutcome()!;
    expect(outcome.ended_reason).toBe("completed");
    expect(outcome.actions_completed).toBeGreaterThan(1);
    const logs = db.listActionLogs({ limit: 500 }).filter((log) => log.id > before);
    const during = logs.filter(
      (log) =>
        Date.parse(log.created_at) >= Date.parse(outcome.started_at) &&
        Date.parse(log.created_at) <= Date.parse(outcome.ended_at),
    );
    expect(during.some((log) => log.action_type === "idle_micro")).toBe(false);
    const interactions = during
      .filter((log) => log.action_type === "interact_with_prop")
      .map((log) => (JSON.parse(log.payload_json ?? "{}") as { interaction?: string }).interaction);
    expect(interactions.some((name) => ALCHEMY_INTERACTIONS.has(name ?? ""))).toBe(true);
  });

  it("weigert gewone breinbeslissingen zolang een focus-sessie loopt", () => {
    const setup = makeConfig();
    tmpDir = setup.tmpDir;
    db = setup.db;
    const engine = new WorldEngine(setup.config, db, { nowMs: T0, tickMs: 1000, seed: 7 });
    startMusicFocus(engine);
    waitForFocus(engine);
    const result = engine.applyDecision(
      {
        feeling_words: "distracted",
        thought: "Maybe a walk.",
        moves: [{ action: "walk_to", target: "roost", params: {}, why: "Wander off.", speech: null }],
      },
      { source: "small_model" },
    );
    expect(result.accepted).toBe(0);
    expect(result.rejected[0]?.reason).toContain("focus");
  });
});
