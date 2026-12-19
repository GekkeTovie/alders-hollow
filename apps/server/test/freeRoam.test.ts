import { describe, expect, it } from "vitest";
import { DecisionSchema, isNodeOpen, type Decision } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import type { DecisionMeta } from "../src/contracts";
import { Pathfinder } from "../src/sim/Pathfinder";
import { WorldEngine } from "../src/sim/WorldEngine";
import { makeStore } from "./helpers/brainTestUtils";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 Amsterdam, Alder is wakker

const MODEL_META: DecisionMeta = {
  source: "small_model",
  model_name: "test-model",
  prompt_tokens: 100,
  completion_tokens: 50,
  latency_ms: 100,
  trigger: "startup",
};

function makeDecision(moves: Array<Record<string, unknown>>, thought = "Ik kijk rustig rond."): Decision {
  return DecisionSchema.parse({
    feeling_words: "Wakker en bedachtzaam",
    thought,
    moves: moves.map((move) => ({ params: {}, speech: "Ik loop even.", target: null, why: "Omdat het kan.", ...move })),
  });
}

function makeEngine(cfg: AppConfig = config) {
  const store = makeStore(cfg);
  const engine = new WorldEngine(cfg, store, { nowMs: T0, tickMs: 1000, seed: 42 });
  return { store, engine };
}

describe("vrij lopen en zones in WorldEngine", () => {
  it("biedt walk_to naar elk open knooppunt (locaties en waypoints), maar niet naar afgesloten zones", () => {
    const { engine } = makeEngine();
    const actions = engine.getAvailableActions();
    const walkTargets = actions.filter((a) => a.action === "walk_to").map((a) => a.target as string);
    const pathfinder = new Pathfinder(config.town);
    const expected = pathfinder.openNodeIds().filter((id) => id !== "roost").sort();
    expect(walkTargets).toHaveLength(36);
    expect([...walkTargets].sort()).toEqual(expected);
    expect(walkTargets).toEqual(
      expect.arrayContaining(["atelier", "west_meadow", "north_fields", "east_fields", "south_shore", "southwest_turn"]),
    );
    for (const locked of ["orchard_gate", "clock_yard", "marsh_edge", "ridge_path"]) {
      expect(walkTargets).not.toContain(locked);
    }
    // Locatieacties van alle 16 open locaties en de globale acties blijven beschikbaar.
    const locationActionIds = actions.filter((a) => a.kind === "location").map((a) => a.action);
    const expectedLocationActions = config.town.locations.flatMap((loc) =>
      loc.actions.filter((a) => !a.requires_pending_offering && !a.requires_companion_flipped).map((a) => a.id),
    );
    expect(expectedLocationActions).toHaveLength(108);
    expect(locationActionIds.sort()).toEqual([...expectedLocationActions].sort());
    for (const globalId of ["speak_aloud", "stretch_wings", "hum_low", "tidy_pouch", "watch_sky_briefly"]) {
      expect(actions.some((a) => a.action === globalId)).toBe(true);
    }
  });

  it("accepteert roam en walk_to naar een waypoint, loopt er via de paden heen en beslist daar opnieuw", () => {
    const { store, engine } = makeEngine();
    const triggers: string[] = [];
    engine.setCallbacks({ onDecisionNeeded: (trigger) => triggers.push(trigger) });
    const decision = makeDecision([
      { action: "roam", target: "west_meadow", why: "Ik wil de westkant zien.", speech: "Eens naar het westen." },
    ]);
    const result = engine.applyDecision(decision, MODEL_META);
    expect(result.accepted).toBe(1);
    expect(result.rejected).toEqual([]);
    expect(engine.getNow().doing.action).toBe("walk_to");
    expect(typeof engine.getNow().doing.label).toBe("string");

    engine.advance(180);
    const now = engine.getNow();
    expect(now.position.location).toBe("west_meadow");
    const west = config.town.waypoints.find((wp) => wp.id === "west_meadow")!;
    expect(now.position.x).toBeCloseTo(west.position.x, 5);
    expect(now.position.z).toBeCloseTo(west.position.z, 5);
    expect(now.doing.action).toBeNull();
    const walkLog = store.actionLogs.find((l) => l.action_type === "walk_to" && l.target_location === "west_meadow");
    expect(walkLog).toBeDefined();
    expect(walkLog!.decision_source).toBe("small_model");
    expect(triggers).toContain("action_complete");
  });

  it("voert een tweede queued vrije wandeling naar een ander punt uit", () => {
    const { store, engine } = makeEngine();
    engine.setCallbacks({ onDecisionNeeded: () => undefined });
    const decision = makeDecision([
      { action: "roam", target: "west_meadow" },
      { action: "walk_to", target: "north_fields" },
    ]);
    const result = engine.applyDecision(decision, MODEL_META);
    expect(result.accepted).toBe(2);
    engine.advance(400);
    const now = engine.getNow();
    expect(now.position.location).toBe("north_fields");
    expect(store.actionLogs.some((l) => l.action_type === "walk_to" && l.target_location === "west_meadow")).toBe(true);
    expect(store.actionLogs.some((l) => l.action_type === "walk_to" && l.target_location === "north_fields")).toBe(true);
  });

  it("weigert wandelen naar een afgesloten zone, een onbekend punt of de eigen locatie", () => {
    const { engine } = makeEngine();
    const result = engine.applyDecision(
      makeDecision([
        { action: "walk_to", target: "orchard_gate" },
        { action: "walk_to", target: "roost" },
        { action: "walk_to", target: "bestaat_niet" },
      ]),
      MODEL_META,
    );
    expect(result.accepted).toBe(0);
    expect(result.rejected).toHaveLength(3);
    expect(result.rejected[0]!.reason).toMatch(/Afgesloten zone/);
    expect(result.rejected[1]!.reason).toMatch(/al/);
    expect(result.rejected[2]!.reason).toMatch(/Onbekend/);
    const lockedRoam = engine.applyDecision(makeDecision([{ action: "roam", target: "clock_yard" }]), MODEL_META);
    expect(lockedRoam.accepted).toBe(0);
    expect(lockedRoam.rejected[0]!.reason).toMatch(/Afgesloten zone/);
    expect(engine.getNow().doing.action).toBeNull();
    expect(engine.getNow().position.location).toBe("roost");
  });

  it("geeft positie, open knooppunten en open buren in de besliscontext", () => {
    const { engine } = makeEngine();
    const ctx = engine.getDecisionContext("startup");
    expect(ctx.position).toEqual({ x: 0, z: -30 });
    expect(ctx.reachable_nodes).toHaveLength(37);
    expect(ctx.reachable_nodes).toContain("roost");
    expect(ctx.reachable_nodes).toContain("west_meadow");
    expect(ctx.reachable_nodes).toContain("south_shore");
    for (const locked of ["orchard_gate", "clock_yard", "marsh_edge", "ridge_path"]) {
      expect(ctx.reachable_nodes).not.toContain(locked);
      expect(ctx.nearby).not.toContain(locked);
      expect(ctx.available_actions.some((a) => a.target === locked)).toBe(false);
    }
  });

  it("maakt een zone bereikbaar zodra de toekomstige interesse die zone vrijgeeft", () => {
    const unlockedTown = {
      ...config.town,
      zones: (config.town.zones ?? []).map((zone) => (zone.id === "sunken_orchard" ? { ...zone, unlocked: true } : zone)),
    };
    const unlockedConfig: AppConfig = { ...config, town: unlockedTown };
    expect(isNodeOpen(unlockedTown, "orchard_gate")).toBe(true);
    const { engine } = makeEngine(unlockedConfig);
    engine.setCallbacks({ onDecisionNeeded: () => undefined });
    const walkTargets = engine
      .getAvailableActions()
      .filter((a) => a.action === "walk_to")
      .map((a) => a.target as string);
    expect(walkTargets).toHaveLength(37);
    expect(walkTargets).toContain("orchard_gate");
    const result = engine.applyDecision(makeDecision([{ action: "walk_to", target: "orchard_gate" }]), MODEL_META);
    expect(result.accepted).toBe(1);
    engine.advance(400);
    expect(engine.getNow().position.location).toBe("orchard_gate");
    expect(engine.getDecisionContext("action_complete").reachable_nodes).toContain("orchard_gate");
  });
});

