import { describe, expect, it } from "vitest";
import {
  ALDER_TERRAIN_PROFILE,
  TIK_TERRAIN_PROFILE,
  NavGrid,
  buildWalkabilityDebug,
  canStepHeight,
  moveCircleV21,
  surfaceHeightAt,
  terrainWorldFor,
} from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { WorldEngine } from "../src/sim/WorldEngine";
import { MovementSystem, type Point2D } from "../src/sim/v21/Movement";
import { FakeBrainStore } from "./helpers/brainFakeStore";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
const town = config.town;

/** Loopt een route af met echte moveCircle-stappen voor een profiel. */
function followRoute(movement: MovementSystem, route: Point2D[], profile = ALDER_TERRAIN_PROFILE) {
  let x = route[0]!.x;
  let z = route[0]!.z;
  let maxHeight = movement.heightAt(null, x, z, profile);
  let wet = false;
  for (let i = 1; i < route.length; i += 1) {
    const target = route[i]!;
    for (let guard = 0; guard < 4000; guard += 1) {
      const dx = target.x - x;
      const dz = target.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.05) break;
      const step = Math.min(0.06, dist);
      const res = movement.move(null, x, z, (dx / dist) * step, (dz / dist) * step, profile.radius, profile);
      if (!movement.isFree(null, res.x, res.z, profile.radius, profile)) wet = true;
      if (Math.hypot(res.x - x, res.z - z) < 1e-4) break;
      x = res.x;
      z = res.z;
      maxHeight = Math.max(maxHeight, movement.heightAt(null, x, z, profile));
    }
  }
  return { x, z, maxHeight, wet };
}

describe("hoogtecollisie voor Alder en Tik", () => {
  it("geeft Alder en Tik dezelfde hoogtefunctie met eigen stapregels", () => {
    const movement = new MovementSystem(config);
    expect(movement.world.heightAt).toBeTypeOf("function");
    expect(movement.heightAt(null, 0, 1.5)).toBeCloseTo(3.47, 2);
    const worldAlder = movement.worldFor(ALDER_TERRAIN_PROFILE);
    const worldTik = movement.worldFor(TIK_TERRAIN_PROFILE);
    expect(worldAlder.maxStepUp).toBe(0.34);
    expect(worldAlder.maxStepDown).toBe(0.72);
    expect(worldTik.maxStepUp).toBe(0.22);
    expect(worldTik.maxStepDown).toBe(0.55);
    expect(canStepHeight(ALDER_TERRAIN_PROFILE, 0, 0.3)).toBe(true);
    expect(canStepHeight(TIK_TERRAIN_PROFILE, 0, 0.3)).toBe(false);
    expect(canStepHeight(ALDER_TERRAIN_PROFILE, 1, 0.1)).toBe(false);
  });

  it("laat Alder over de brug lopen op dekhoogte zonder water te raken", () => {
    const movement = new MovementSystem(config);
    const bridge = town.bridges[0]!;
    const route = movement.planRoute(
      null,
      { x: bridge.x1, z: bridge.z1 },
      { x: bridge.x2, z: bridge.z2 },
      ALDER_TERRAIN_PROFILE.radius,
      ALDER_TERRAIN_PROFILE,
    );
    expect(route.length).toBeGreaterThanOrEqual(2);
    const walked = followRoute(movement, route);
    expect(walked.wet).toBe(false);
    expect(Math.hypot(walked.x - bridge.x2, walked.z - bridge.z2)).toBeLessThan(1.2);
    expect(movement.heightAt(null, walked.x, walked.z)).toBeCloseTo(town.terrain!.bridgeDeckY, 2);
  });

  it("laat Alder de altaartrap op klimmen en Tik niet", () => {
    const movement = new MovementSystem(config);
    const start = movement.nearestFreePoint(null, 0, 5.8, ALDER_TERRAIN_PROFILE.radius);
    const target = movement.nearestFreePoint(null, 0, 3.4, ALDER_TERRAIN_PROFILE.radius);
    const alder = followRoute(movement, [start, target], ALDER_TERRAIN_PROFILE);
    expect(alder.maxHeight).toBeGreaterThanOrEqual(3.4);

    const tik = followRoute(movement, [start, target], TIK_TERRAIN_PROFILE);
    expect(tik.maxHeight).toBeLessThan(3.0);
    // De altaartrap is voor Alder ook een geldige route in het navgrid.
    const routeAlder = movement.planRoute(null, start, target, ALDER_TERRAIN_PROFILE.radius, ALDER_TERRAIN_PROFILE);
    expect(routeAlder.length).toBeGreaterThanOrEqual(2);
  });

  it("weigert een te hoge stap en een klif in beweging en NavGrid", () => {
    const base = terrainWorldFor(town, ALDER_TERRAIN_PROFILE);
    const cliff = { ...base, heightAt: (x: number) => (x > 0 ? 1.5 : 0) };
    const up = moveCircleV21([], -0.1, 0, 0.2, 0, ALDER_TERRAIN_PROFILE.radius, { world: cliff });
    // De substap mag tot de rand (x=0) komen, maar niet over de klif (x>0).
    expect(up.x).toBeLessThanOrEqual(1e-6);;
    const down = moveCircleV21([], 0.1, 0, -0.2, 0, ALDER_TERRAIN_PROFILE.radius, { world: cliff });
    expect(down.x).toBeCloseTo(0.1, 6);
    const nav = new NavGrid({
      bounds: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 },
      colliders: [],
      radius: ALDER_TERRAIN_PROFILE.radius,
      cell: 0.5,
      world: cliff,
    });
    const path = nav.findPath({ x: -2, z: 0 }, { x: 2, z: 0 });
    expect(path.some((p) => p.x > 0.5)).toBe(false);
  });

  it("houdt Alder, Tik en de slaappositie op de echte vloerhoogte", () => {
    const engine = new WorldEngine(config, new FakeBrainStore(), { nowMs: T0, tickMs: 1000, seed: 42 });
    const check = () => {
      const now = engine.getNow();
      const expectedAlder = now.interior ? 0 : surfaceHeightAt(town, now.position.x, now.position.z);
      expect(now.position.y).toBeCloseTo(expectedAlder, 2);
      const tik = now.companion.position;
      expect(tik.y).toBeCloseTo(surfaceHeightAt(town, tik.x, tik.z), 2);
    };
    check();
    engine.advance(25);
    check();
    const roost = town.locations.find((loc) => loc.id === "roost")!;
    expect(surfaceHeightAt(town, roost.position.x, roost.position.z)).toBeGreaterThan(0.5);
  });

  it("bouwt de walkability-debug voor beide profielen op dezelfde hoogte", () => {
    const alder = buildWalkabilityDebug(town, ALDER_TERRAIN_PROFILE, 4);
    const tik = buildWalkabilityDebug(town, TIK_TERRAIN_PROFILE, 4);
    expect(alder.cells.length).toBe(alder.cols * alder.rows);
    expect(alder.cells.some((c) => c.state === "walk")).toBe(true);
    expect(alder.cells.some((c) => c.state === "water")).toBe(true);
    const top = alder.cells.find((c) => Math.hypot(c.x, c.z - 1.5) < 1);
    expect(top?.height).toBeGreaterThan(3);
    expect(tik.cells.find((c) => c.x === top?.x && c.z === top?.z)?.height).toBeCloseTo(top!.height, 3);
  });
});
