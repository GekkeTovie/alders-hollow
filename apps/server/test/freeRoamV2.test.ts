import { afterEach, describe, expect, it } from "vitest";
import { DecisionV21Schema } from "@alders-hollow/shared";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { Autopilot } from "../src/sim/Autopilot";
import { MovementSystem } from "../src/sim/v21/Movement";
import { WorldEngine } from "../src/sim/WorldEngine";
import { loadConfig } from "../src/config";
import { FakeBrainStore } from "./helpers/brainFakeStore";
import { chatResult, FakeEngine, FakeLlm, makeConfig, makeStore, waitFor } from "./helpers/brainTestUtils";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 Amsterdam, Alder is wakker
const workers: DecisionWorker[] = [];

afterEach(() => {
  for (const worker of workers.splice(0)) worker.stop();
});

function v21(moves: Array<Record<string, unknown>>): unknown {
  return {
    feeling_words: "quietly curious",
    thought: "The night is open and I want to see where it leads.",
    moves: moves.map((move) => ({ params: {}, speech: null, target: null, why: "Something pulls me there.", ...move })),
  };
}

function makeEngine(seed = 7, store = new FakeBrainStore()) {
  return { store, engine: new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed }) };
}

describe("v2.1 free roaming: schema", () => {
  it("accepts real engine action ids and free walk/interior verbs, rejects unknown actions", () => {
    const valid = v21([
      { action: "write_tiny_script", target: "terminal_cafe" },
      { action: "walk_to", target: "west_meadow", params: {} },
      { action: "roam", params: { x: 8, z: -24 } },
    ]);
    const parsed = DecisionV21Schema.safeParse(valid);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.moves.map((m) => m.action)).toEqual(["write_tiny_script", "walk_to", "roam"]);
    }

    const interiors = v21([
      { action: "enter_building", target: "archive" },
      { action: "interact_prop", target: "archive_shelf", params: { interaction: "browse_shelf" } },
      { action: "exit_building", target: "archive" },
    ]);
    expect(DecisionV21Schema.safeParse(interiors).success).toBe(true);
    expect(DecisionV21Schema.safeParse(v21([{ action: "roam", params: { x: 4 } }])).success).toBe(false);
    expect(DecisionV21Schema.safeParse(v21([{ action: "dance_wildly" }])).success).toBe(false);
  });
});

describe("v2.1 free roaming: DecisionWorker", () => {
  it("passes a real engine action through with its location and keeps interior verbs", async () => {
    const cfg = makeConfig({ LLM_ENABLED: "true", LLM_SMALL_MODEL: "mock-small" });
    const store = makeStore(cfg);
    const engine = new FakeEngine(cfg);
    const llm = new FakeLlm(() =>
      chatResult(
        JSON.stringify(
          v21([
            { action: "write_tiny_script", target: "terminal_cafe" },
            { action: "enter_building", target: "archive" },
            { action: "interact_prop", target: "archive_shelf", params: { interaction: "browse_shelf" } },
          ]),
        ),
      ),
    );
    const worker = new DecisionWorker({
      config: cfg,
      store,
      engine,
      llmClient: llm,
      sleepConsolidator: { consolidate: async () => ({}) },
      nowMs: () => 1_700_000_000_000,
    });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "decision");
    await waitFor(() => !worker.isBusy());

    const moves = engine.applyDecisionCalls[0]?.decision?.moves ?? [];
    expect(moves.map((m) => m.action)).toEqual(["write_tiny_script", "enter_building", "interact_with_prop"]);
    expect(moves[0]?.target).toBe("terminal");
    expect(moves[1]?.target).toBe("archive");
    expect(moves[2]?.target).toBe("archive_shelf");
  });
});

describe("v2.1 free roaming: prompt map", () => {
  it("shows open locations, waypoints and interiors, and stays under the 2200-token budget", () => {
    const { engine } = makeEngine();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const messages = builder.buildDecisionMessages(engine.getDecisionContext("startup"));
    expect(builder.estimateTokens(messages)).toBeLessThan(2200);
    const system = messages[0]?.content ?? "";
    const payload = JSON.parse(messages[1]?.content ?? "{}") as {
      map: { locations: string[]; waypoints: string[]; interiors: string[]; now: { location: string } };
      available_actions: string[];
    };
    expect(system).toContain("No fixed routine");
    expect(payload.map.now.location).toBe("roost");
    expect(payload.map.locations.some((line) => line.startsWith("atelier:"))).toBe(true);
    expect(payload.map.locations.some((line) => line.includes("run_floppy"))).toBe(true);
    expect(payload.map.waypoints).toContain("west_meadow");
    expect(payload.map.interiors.length).toBeGreaterThanOrEqual(1);
    expect(payload.map.interiors.some((line) => line.includes("roost_desk"))).toBe(true);
    expect(payload.available_actions).toEqual(
      expect.arrayContaining(["walk_to", "roam", "enter_building", "interact_with_prop", "exit_building"]),
    );
    expect(JSON.stringify(payload.map)).not.toContain("orchard_gate");
  });
});

describe("v2.1 free roaming: autopilot exploration", () => {
  it("visits many distinct locations and enters interiors instead of looping in one spot", () => {
    const { engine, store } = makeEngine(7);
    engine.advance(3600);
    const logs = store.listActionLogs({ limit: 2000 });
    const targets = new Set(logs.map((l) => l.target_location).filter(Boolean));
    expect(targets.size).toBeGreaterThanOrEqual(8);
    expect(logs.some((l) => l.action_type === "enter_building")).toBe(true);
    expect(logs.some((l) => l.action_type === "interact_with_prop")).toBe(true);
    const interiorLogs = logs.filter((l) => l.action_type === "interact_with_prop" || l.action_type === "exit_building").length;
    expect(interiorLogs).toBeLessThan(logs.length * 0.6);
  });

  it("changes place between consecutive autopilot decisions and stays collision-free while walking", () => {
    // Weer duurt nu in echte tijd en kan een hele korte testrun mistig houden; gebruik clear weer
    // zodat deze test puur de vrije verkenning en botsvrije wandeling meet.
    const clearType = config.weather.types.find((type) => type.kind === "clear") ?? config.weather.types[0]!;
    const clearConfig = {
      ...config,
      weather: { ...config.weather, types: [{ ...clearType, min_hours: 24, max_hours: 24 }] },
    };
    const engine = new WorldEngine(clearConfig, new FakeBrainStore(), { nowMs: T0, tickMs: 1000, seed: 11 });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const movement = new MovementSystem(config);
    const autopilot = new Autopilot(config);
    const chosenTargets: string[] = [];
    let guard = 0;
    let last = engine.getNow().position;
    while (chosenTargets.length < 18 && guard < 6000) {
      guard += 1;
      const now = engine.getNow();
      const interior = now.interior ?? null;
      if (now.doing.action === null) {
        const context = engine.getDecisionContext("idle");
        const decision = autopilot.chooseDecision(context);
        expect(decision).not.toBeNull();
        if (decision) {
          const first = decision.moves[0]!;
          if (!interior && first.target) chosenTargets.push(String(first.target));
          engine.applyDecision(decision, { source: "fallback", trigger: "idle" });
        }
      }
      engine.tick();
      const pos = engine.getNow().position;
      const step = Math.hypot(pos.x - last.x, pos.z - last.z);
      expect(step).toBeLessThan(4);
      expect(Math.abs(pos.x)).toBeLessThanOrEqual(config.town.bounds.maxX);
      expect(Math.abs(pos.z)).toBeLessThanOrEqual(Math.max(Math.abs(config.town.bounds.minZ), Math.abs(config.town.bounds.maxZ)));
      last = pos;
    }
    expect(chosenTargets.length).toBeGreaterThanOrEqual(10);
    expect(new Set(chosenTargets).size).toBeGreaterThanOrEqual(8);
    let repeats = 0;
    for (let i = 1; i < chosenTargets.length; i += 1) {
      if (chosenTargets[i] === chosenTargets[i - 1]) repeats += 1;
    }
    expect(repeats).toBeLessThanOrEqual(2);
  });
});
