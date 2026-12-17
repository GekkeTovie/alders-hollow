import { describe, expect, it } from "vitest";
import { DecisionSchema, V21_ACTOR_RADIUS, type CompanionState, type Decision, type RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { InteriorSystem } from "../src/sim/InteriorSystem";
import { Pathfinder } from "../src/sim/Pathfinder";
import { WorldEngine } from "../src/sim/WorldEngine";
import { COMPANION_FLIP_AUTO_RECOVER_MS, CompanionNpc } from "../src/sim/CompanionNpc";
import { MovementSystem } from "../src/sim/v21/Movement";
import { SeededRng } from "../src/sim/rng";
import { makeStore } from "./helpers/brainTestUtils";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 Amsterdam, Alder is wakker

function makeEngine(cfg: AppConfig = config) {
  const store = makeStore(cfg);
  const engine = new WorldEngine(cfg, store, { nowMs: T0, tickMs: 1000, seed: 42 });
  return { store, engine };
}

function decision(moves: Array<Record<string, unknown>>): Decision {
  return DecisionSchema.parse({
    feeling_words: "Wakker en bedachtzaam",
    thought: "Ik loop vrij rond.",
    moves: moves.map((move) => ({ params: {}, speech: null, target: null, why: "Omdat het kan.", ...move })),
  });
}

function routeIsClear(movement: MovementSystem, scope: string | null, route: { x: number; z: number }[]): boolean {
  for (let i = 1; i < route.length; i += 1) {
    if (!movement.segmentClear(scope, route[i - 1]!.x, route[i - 1]!.z, route[i]!.x, route[i]!.z, V21_ACTOR_RADIUS)) {
      return false;
    }
  }
  return true;
}

function pickOffPathTarget(movement: MovementSystem, towns: AppConfig["town"]): { x: number; z: number } {
  const nodes = [...towns.locations, ...(towns.waypoints ?? [])];
  const candidates = [
    { x: 8, z: -24 },
    { x: -9, z: -23 },
    { x: 44, z: 4 },
    { x: -45, z: -2 },
    { x: 5, z: 20 },
    { x: -50, z: 32 },
    { x: 58, z: 28 },
    { x: 15, z: -45 },
  ];
  for (const candidate of candidates) {
    if (!movement.isFree(null, candidate.x, candidate.z)) continue;
    const nearNode = nodes.some((node) => Math.hypot(node.position.x - candidate.x, node.position.z - candidate.z) < 2.5);
    if (!nearNode) return candidate;
  }
  throw new Error("Geen vrij off-path doel gevonden");
}

describe("v2.1 vrije beweging en Tik", () => {
  it("Alder loopt met collision naar een doel buiten de waypoint-edges, zonder penetratie en met vloeiende updates", () => {
    const { engine } = makeEngine();
    const movement = new MovementSystem(config);
    const target = pickOffPathTarget(movement, config.town);
    const events: RealtimeEvent[] = [];
    engine.setCallbacks({
      onDecisionNeeded: () => undefined,
      onEvent: (event) => events.push(event),
    });

    expect(engine.walkToPoint(target.x, target.z)).toBe(true);
    expect(engine.getNow().doing.action).toBe("walk_to");

    const alderPositions: { x: number; z: number; yaw: number }[] = [];
    for (let i = 0; i < 400 && engine.getNow().doing.action !== null; i += 1) {
      engine.advanceMotion(150);
      const actor = engine.getActorPositions();
      alderPositions.push({ x: actor.alder.x, z: actor.alder.z, yaw: actor.alder.yaw });
    }

    const now = engine.getNow();
    expect(now.doing.action).toBeNull();
    expect(Math.hypot(now.position.x - target.x, now.position.z - target.z)).toBeLessThan(0.2);

    for (const point of alderPositions) {
      expect(movement.isFree(null, point.x, point.z)).toBe(true);
    }
    expect(alderPositions.length).toBeGreaterThan(5);
    let moved = 0;
    for (let i = 1; i < alderPositions.length; i += 1) {
      const prev = alderPositions[i - 1]!;
      const cur = alderPositions[i]!;
      const step = Math.hypot(cur.x - prev.x, cur.z - prev.z);
      expect(step).toBeLessThan(0.75); // geen teleportsprong op 150 ms
      if (step > 0.02) moved += 1;
    }
    expect(moved).toBeGreaterThan(3);
    expect(alderPositions.some((point) => Math.abs(point.yaw) > 0.001)).toBe(true);

    const actorEvents = events.filter((event) => (event.type as string) === "actor_positions");
    expect(actorEvents.length).toBeGreaterThan(10);
    let lastSeq = 0;
    for (const event of actorEvents) {
      const data = (event as unknown as { data: Record<string, any> }).data;
      expect(data.sequence).toBeGreaterThan(lastSeq);
      lastSeq = data.sequence;
      expect(data.alder.position).toBeDefined();
      expect(typeof data.alder.yaw).toBe("number");
      expect(data.tik.position).toBeDefined();
      expect(typeof data.tik.yaw).toBe("number");
    }
  });

  it("walk_to met vrije x/z-param werkt als doel buiten de waypoint-edges", () => {
    const { engine } = makeEngine();
    const movement = new MovementSystem(config);
    const target = pickOffPathTarget(movement, config.town);
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    const result = engine.applyDecision(
      decision([{ action: "walk_to", params: { x: target.x, z: target.z }, why: "Ik zoek een plekje buiten de paden." }]),
      { source: "small_model", model_name: "test-model", prompt_tokens: 1, completion_tokens: 1, latency_ms: 1, trigger: "startup" },
    );
    expect(result.accepted).toBe(1);
    engine.advance(90);
    const now = engine.getNow();
    expect(now.doing.action).toBeNull();
    expect(Math.hypot(now.position.x - target.x, now.position.z - target.z)).toBeLessThan(0.2);
    expect(movement.isFree(null, now.position.x, now.position.z)).toBe(true);
  });

  it("elk open doel en elk vrij off-path punt is bereikbaar met een collider-vrije route", () => {
    const movement = new MovementSystem(config);
    const pathfinder = new Pathfinder(config.town);
    const start = pathfinder.getNode("roost").position;
    const startPoint = movement.nearestFreePoint(null, start.x, start.z);
    expect(movement.isFree(null, startPoint.x, startPoint.z)).toBe(true);

    for (const id of pathfinder.openNodeIds()) {
      const node = pathfinder.getNode(id).position;
      const target = movement.nearestFreePoint(null, node.x, node.z);
      expect(movement.isFree(null, target.x, target.z)).toBe(true);
      const route = movement.planRoute(null, startPoint, target);
      if (Math.hypot(target.x - startPoint.x, target.z - startPoint.z) > 0.05) {
        if (route.length < 2) console.log("NO ROUTE", id, JSON.stringify(target));
        expect(route.length).toBeGreaterThanOrEqual(2);
      }
      expect(routeIsClear(movement, null, route)).toBe(true);
    }

    let checkedOffPath = 0;
    for (let x = -88; x <= 88 && checkedOffPath < 40; x += 11) {
      for (let z = -60; z <= 65 && checkedOffPath < 40; z += 13) {
        if (!movement.isFree(null, x, z)) continue;
        if (Math.hypot(x - startPoint.x, z - startPoint.z) < 2) continue;
        const route = movement.planRoute(null, startPoint, { x, z });
        expect(route.length).toBeGreaterThanOrEqual(2);
        expect(routeIsClear(movement, null, route)).toBe(true);
        checkedOffPath += 1;
      }
    }
    expect(checkedOffPath).toBeGreaterThan(10);

    // Binnen in elke kamer: van de deur naar vrije punten in de kamer.
    const interiors = new InteriorSystem(config);
    const rooms = interiors.listRooms();
    expect(rooms.length).toBeGreaterThan(0);
    for (const room of rooms) {
      const scope = movement.roomKey(room.building_id);
      if (!scope) continue;
      const from = movement.nearestFreePoint(scope, room.entry_point.x, room.entry_point.z);
      const b = room.room_bounds;
      const probes = [
        { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 },
        { x: b.minX + 0.8, z: b.minZ + 0.8 },
        { x: b.maxX - 0.8, z: b.maxZ - 0.8 },
      ];
      for (const probe of probes) {
        if (!movement.isFree(scope, probe.x, probe.z)) continue;
        const route = movement.planRoute(scope, from, probe);
        if (Math.hypot(probe.x - from.x, probe.z - from.z) > 0.05) {
          expect(route.length).toBeGreaterThanOrEqual(2);
        }
        expect(routeIsClear(movement, scope, route)).toBe(true);
      }
    }
  });

  it("Tik zwerft autonoom met collision, raakt niet blijvend vast en herstelt van flip", () => {
    const movement = new MovementSystem(config);
    const tik = new CompanionNpc(config, () => 0.99);
    let last = { ...tik.getState().position };
    let windowStart = { ...last };
    let totalDistance = 0;
    for (let i = 0; i < 600; i += 1) {
      tik.tick(5, 1000 + i / 60, 1000);
      const state = tik.getState();
      if (state.mode === "roaming") {
        expect(movement.isFree(null, state.position.x, state.position.z)).toBe(true);
        const step = Math.hypot(state.position.x - last.x, state.position.z - last.z);
        expect(step).toBeLessThan(1.8);
        totalDistance += step;
      }
      if (i > 0 && i % 120 === 0) {
        const windowed = Math.hypot(state.position.x - windowStart.x, state.position.z - windowStart.z);
        expect(windowed).toBeGreaterThan(0.2);
        windowStart = { ...state.position };
      }
      last = { ...state.position };
    }
    expect(totalDistance).toBeGreaterThan(10);

    // Flip is tijdelijk: automatisch overeind binnen de korte timer.
    expect(tik.forceFlip(1200)).toBe(true);
    expect(tik.isFlipped()).toBe(true);
    let recovered = false;
    const steps = Math.ceil(COMPANION_FLIP_AUTO_RECOVER_MS / 1000) + 2;
    for (let i = 0; i < steps; i += 1) {
      const res = tik.tick(5, 1200 + i / 60, 1000);
      if (res.recoveredNow) recovered = true;
    }
    expect(recovered).toBe(true);
    expect(tik.isFlipped()).toBe(false);
    expect(movement.isFree(null, tik.getState().position.x, tik.getState().position.z)).toBe(true);

    // Een oude vastgelopen flip (dagen oud) wordt bij laden direct hersteld.
    const stale: CompanionState = {
      id: "tik",
      name: "Tik",
      color: "#C88A3B",
      mode: "flipped",
      location: "pond",
      position: { x: -9, y: 0, z: 36 },
      target_location: null,
      flipped_since_minute: 6951,
    };
    const revived = new CompanionNpc(config, new SeededRng(4), stale, { movement, worldMinuteNow: 10000 });
    expect(revived.isFlipped()).toBe(false);
    expect(revived.getState().mode).toBe("roaming");
    expect(movement.isFree(null, revived.getState().position.x, revived.getState().position.z)).toBe(true);
  });

  it("Tik herstelt automatisch in de engine, en hulp van Alder/Merlijn zet hem direct rechtop", () => {
    const { engine } = makeEngine();
    const events: RealtimeEvent[] = [];
    engine.setCallbacks({
      onDecisionNeeded: () => undefined,
      onEvent: (event) => events.push(event),
    });
    const flipped = engine.forceCompanionFlip();
    expect(flipped.mode).toBe("flipped");
    for (let i = 0; i < 20; i += 1) engine.tick();
    expect(engine.getCompanionState().mode).toBe("flipped");
    for (let i = 0; i < 45; i += 1) engine.tick();
    expect(engine.getCompanionState().mode).toBe("roaming");
    expect(
      events.some((event) => event.type === "companion" && (event.data as { reason?: string }).reason === "recovered"),
    ).toBe(true);

    engine.forceCompanionFlip();
    const helped = engine.forceCompanionHelp();
    expect(helped.mode).toBe("roaming");
    expect(engine.getCompanionState().flipped_since_minute).toBeNull();
  });
});
