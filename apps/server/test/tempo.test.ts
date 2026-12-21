import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { LearningPathManager, loadLearningPath } from "../src/brain/LearningPathManager";
import { TempoController } from "../src/sim/TempoController";
import { WorldEngine } from "../src/sim/WorldEngine";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);

describe("TempoController", () => {
  const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
  const controller = new TempoController(config.pacing);

  it("respecteert de ondergrens per actie en schaalt met het profiel", () => {
    const steady = controller.planAction("draw_small_sketch", 10, { profile: "steady" });
    const attentive = controller.planAction("draw_small_sketch", 10, { profile: "attentive" });
    expect(steady.duration_sec).toBeGreaterThanOrEqual(steady.min_duration_sec);
    expect(attentive.duration_sec).toBeGreaterThan(steady.duration_sec);
    expect(attentive.pause_after_sec).toBeGreaterThan(steady.pause_after_sec);
  });

  it("bouwt tempobudget op en kiest daarna een echte rustpauze", () => {
    let state = controller.initialState("attentive");
    let now = T0;
    let lastPause = controller.pauseFor(state, controller.planAction("draw_small_sketch", 70, { profile: "attentive" }), now, 1);
    for (let i = 0; i < 4; i += 1) {
      const plan = controller.planAction("draw_small_sketch", 70, { profile: "attentive" });
      state = controller.updateRuntime(state, plan, now);
      lastPause = controller.pauseFor(state, plan, now, i);
      now += 120_000;
    }
    expect(controller.restDue(state, now, "attentive")).toBe(true);
    expect(lastPause.isRest).toBe(true);
    expect(lastPause.durationSec).toBeGreaterThanOrEqual(50);
    expect(lastPause.micro.rest).toBe(true);
  });

  it("geeft na het uur-budget een echte wachttijd tot een slot vrijkomt", () => {
    const budget = controller.profile("attentive").hourly_action_budget;
    expect(budget).toBeGreaterThanOrEqual(60);
    expect(controller.profile("steady").hourly_action_budget).toBeGreaterThan(budget);
    let state = controller.initialState("attentive");
    const plan = controller.planAction("draw_small_sketch", 70, { profile: "attentive" });
    // 64 acties binnen 48 minuten: het rollende uur loopt daarna vol.
    for (let i = 0; i < budget; i += 1) {
      state = controller.updateRuntime(state, plan, T0 + i * 45_000);
    }
    const now = T0 + (budget - 1) * 45_000;
    expect(controller.actionsLastHour(state, now)).toBe(budget);
    expect(controller.restDue({ ...state, actions_since_rest: 0 }, now, "attentive")).toBe(true);
    const pause = controller.pauseFor({ ...state, actions_since_rest: 0 }, plan, now, 3);
    expect(pause.isRest).toBe(true);
    expect(pause.micro.rest).toBe(true);
    // De oudste actie (T0) valt pas uit het rollende uur WAR het uur om is; de rust duurt minstens tot dat slot vrij is.
    const expectedWait = Math.ceil((T0 + 3_600_000 - now + 1000) / 1000);
    expect(expectedWait).toBeGreaterThanOrEqual(400);
    expect(pause.durationSec).toBeGreaterThanOrEqual(expectedWait);
    expect(pause.durationSec).toBeLessThanOrEqual(3600);
    expect(controller.hourlyBudgetWaitSec(state, now, "attentive")).toBe(pause.durationSec);

    const after = now + pause.durationSec * 1000;
    const left = state.action_timestamps_ms.filter((t) => t > after - 3_600_000);
    expect(left.length).toBe(budget - 1);
    expect(controller.restDue({ ...state, action_timestamps_ms: left, actions_since_rest: 0 }, after, "attentive")).toBe(false);
    const next = controller.updateRuntime(
      { ...state, action_timestamps_ms: left, actions_since_rest: 0 },
      plan,
      after,
    );
    expect(controller.actionsLastHour(next, after)).toBe(budget);
    // Na de volgende actie is de volgende oudste aan de beurt: opnieuw een korte echte rust.
    const nextPause = controller.pauseFor(next, plan, after, 4);
    expect(nextPause.isRest).toBe(true);
    expect(nextPause.durationSec).toBeGreaterThanOrEqual(44);
  });

  it("meet pauzes en rust op echte tijdstempels", () => {
    const metrics = controller.summarizeTempoTrace([
      { action_type: "draw_small_sketch", created_at: "2026-12-18T20:00:00.000Z", payload_json: JSON.stringify({ duration_sec: 70 }) },
      { action_type: "idle_micro", created_at: "2026-12-18T20:01:10.000Z", payload_json: JSON.stringify({ duration_sec: 14, rest: false }) },
      { action_type: "idle_micro", created_at: "2026-12-18T20:02:00.000Z", payload_json: JSON.stringify({ duration_sec: 50, rest: true }) },
      { action_type: "rest_at_roost", created_at: "2026-12-18T20:03:00.000Z", payload_json: JSON.stringify({ duration_sec: 60 }) },
    ]);
    expect(metrics.actions).toBe(2);
    expect(metrics.pause_count).toBe(2);
    expect(metrics.rest_count).toBe(2);
    expect(metrics.rest_share).toBe(1);
    expect(metrics.total_pause_sec).toBe(64);
  });
});

describe("Tempo in de engine en leerlijn", () => {
  let tmpDir: string;
  let config: AppConfig;
  let db: AppDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-tempo-test-"));
    config = loadConfig({
      doNotLoadEnvFile: true,
      env: { ...process.env, DATA_DIR: tmpDir, DB_PATH: path.join(tmpDir, "test.db"), LLM_ENABLED: "false" },
    });
    db = new AppDatabase(config);
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // al gesloten
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("geeft tempo en affordances mee aan het brein en toont ze in /now", () => {
    const engine = new WorldEngine(config, db, { nowMs: T0, tickMs: 1000, seed: 7 });
    const now = engine.getNow();
    expect(now.tempo?.profile).toBe("attentive");
    expect(now.doing.pace).toBe("attentive");
    const context = engine.getDecisionContext("idle");
    expect(context.tempo?.hourly_action_budget).toBe(64);
    expect(context.affordances?.some((a) => a.action === "draw_small_sketch")).toBe(true);
    expect(context.affordances?.some((a) => a.action === "play_kalimba")).toBe(true);
  });

  it("logt na een actie een idlemicrogedrag als pauze", () => {
    const engine = new WorldEngine(config, db, { nowMs: T0, tickMs: 1000, seed: 7 });
    engine.applyDecision(
      {
        feeling_words: "quiet and focused",
        thought: "A small sketch first.",
        moves: [{ action: "draw_small_sketch", target: "atelier", params: {}, why: "A small sketch.", speech: null }],
      },
      { source: "queued" },
    );
    engine.advance(260, { persistEvery: 0 });
    const logs = db.listActionLogs({ limit: 20 });
    expect(logs.some((l) => l.action_type === "draw_small_sketch")).toBe(true);
    const micro = logs.find((l) => {
      if (l.action_type !== "idle_micro") return false;
      const payload = JSON.parse(l.payload_json ?? "{}") as { after_action?: string };
      return payload.after_action === "draw_small_sketch";
    });
    expect(micro).toBeTruthy();
    const payload = JSON.parse(micro!.payload_json ?? "{}") as { after_action?: string; duration_sec?: number };
    expect(payload.after_action).toBe("draw_small_sketch");
    expect(payload.duration_sec).toBeGreaterThanOrEqual(10);
  });

  it("bouwt een leerlijn met actuele stap per spoort", () => {
    const manager = new LearningPathManager(db, loadLearningPath(config.rootDir));
    const view = manager.view();
    expect(view.tracks.map((t) => t.id)).toEqual(["drawing", "music"]);
    expect(view.tracks[0]!.current_stage).toBe("d1");
    expect(view.self_efficacy.length).toBeGreaterThan(0);
    db.insertArtifact({ kind: "drawing", title: "Kleine schets", content: "{}", world_day: 1 });
    const after = manager.view();
    expect(after.tracks[0]!.artifacts).toBe(1);
  });
});
