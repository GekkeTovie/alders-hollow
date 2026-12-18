import { describe, expect, it } from "vitest";
import * as THREE from "three";
import townLayout from "../../server/config/town-layout.json";
import collisionWorldJson from "../../server/config/collision-world.json";
import type { ExteriorCollisionConfig, TownLayout } from "@alders-hollow/shared";
import {
  TERRAIN_MAX_STEP_DOWN,
  TERRAIN_MAX_STEP_UP,
  buildExteriorColliders,
  groundHeightAt,
  moveCircleV21,
  surfaceHeightAt,
} from "@alders-hollow/shared";
import { CAMERA_EYE_HEIGHT, TownCameraController } from "../src/scene/CameraController";
import { FogField } from "../src/scene/weather/fogField";

const town = townLayout as unknown as TownLayout;
const collision = collisionWorldJson as unknown as ExteriorCollisionConfig;
const colliders = buildExteriorColliders(town, collision).colliders;

describe("terreinreliëf, brug en altaartrappen", () => {
  it("heeft echt hoogteverschil en vlakke plekken onder de bebouwing", () => {
    const heights: number[] = [];
    for (let x = -90; x <= 90; x += 10) {
      for (let z = -60; z <= 65; z += 10) heights.push(groundHeightAt(town, x, z));
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(4);
    expect(groundHeightAt(town, 0, -50)).toBeGreaterThan(groundHeightAt(town, 25, -10) + 2);
    expect(groundHeightAt(town, 66, 6)).toBeGreaterThan(groundHeightAt(town, 25, -10) + 2);
    const pond = town.water[0]!;
    expect(groundHeightAt(town, pond.x, pond.z)).toBeLessThan(town.terrain!.waterLevel - 0.3);
    expect(town.terrain!.hills.length).toBeGreaterThanOrEqual(8);
    expect(town.terrain!.flats.length).toBeGreaterThanOrEqual(15);
  });

  it("maakt het brugdek over de vijver beloopbaar op dezelfde hoogte als de oevers", () => {
    const bridge = town.bridges[0]!;
    const midX = (bridge.x1 + bridge.x2) / 2;
    const midZ = (bridge.z1 + bridge.z2) / 2;
    expect(surfaceHeightAt(town, midX, midZ)).toBeCloseTo(town.terrain!.bridgeDeckY, 5);
    expect(surfaceHeightAt(town, midX, midZ)).toBeGreaterThan(groundHeightAt(town, -18, 32));
    expect(surfaceHeightAt(town, bridge.x1, bridge.z1)).toBeCloseTo(town.terrain!.bridgeDeckY, 5);
    expect(surfaceHeightAt(town, bridge.x2, bridge.z2)).toBeCloseTo(town.terrain!.bridgeDeckY, 5);
  });

  it("loopt over de brug naar de overkant met hoogtecollisie", () => {
    const bridge = town.bridges[0]!;
    const dx = bridge.x2 - bridge.x1;
    const dz = bridge.z2 - bridge.z1;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const world = {
      bounds: town.bounds,
      water: town.water,
      bridges: town.bridges,
      useTerrain: true,
      heightAt: (x: number, z: number) => surfaceHeightAt(town, x, z),
      maxStepUp: TERRAIN_MAX_STEP_UP,
      maxStepDown: TERRAIN_MAX_STEP_DOWN,
    };
    let x = bridge.x1;
    let z = bridge.z1;
    const heightsOnDeck = new Set<number>();
    let closest = Math.hypot(bridge.x2 - x, bridge.z2 - z);
    for (let i = 0; i < 220 && closest > 0.6; i += 1) {
      const before = closest;
      const moved = moveCircleV21(colliders, x, z, ux * 0.08, uz * 0.08, 0.34, { world });
      x = moved.x;
      z = moved.z;
      closest = Math.hypot(bridge.x2 - x, bridge.z2 - z);
      if (closest <= before && Math.hypot(x - bridge.x1, z - bridge.z1) < len) {
        heightsOnDeck.add(Math.round(surfaceHeightAt(town, x, z) * 100) / 100);
      }
    }
    expect(closest).toBeLessThan(1.2);
    expect([...heightsOnDeck]).toEqual([Math.round(town.terrain!.bridgeDeckY * 100) / 100]);
  });

  it("klimt de drie altaartreden op met stappen onder de step-up-limiet", () => {
    const steps = town.terrain!.steps[0]!;
    const pad = groundHeightAt(town, steps.x, steps.z);
    const rings = [...steps.rings].sort((a, b) => b.radius - a.radius);
    expect(rings).toHaveLength(3);
    for (let i = 0; i < rings.length; i += 1) {
      const prev = i === 0 ? pad : rings[i - 1]!.height;
      expect(rings[i]!.height - prev).toBeGreaterThan(0.1);
      expect(rings[i]!.height - prev).toBeLessThanOrEqual(TERRAIN_MAX_STEP_UP);
    }
    expect(surfaceHeightAt(town, steps.x, steps.z + 4.1)).toBeCloseTo(pad, 1);
    expect(surfaceHeightAt(town, steps.x, steps.z + 4.1)).toBeLessThan(rings[0]!.height);
    expect(surfaceHeightAt(town, steps.x, steps.z + 2.7)).toBeCloseTo(rings[0]!.height, 3);
    expect(surfaceHeightAt(town, steps.x, steps.z + 2.2)).toBeCloseTo(rings[1]!.height, 3);
    expect(surfaceHeightAt(town, steps.x, steps.z + 1.9)).toBeCloseTo(rings[2]!.height, 3);
    const altar = colliders.find((c) => c.id === "shrine:altar");
    expect(altar?.type).toBe("circle");
    expect(altar?.type === "circle" ? altar.radius : 99).toBeLessThan(1.2);

    const world = {
      bounds: town.bounds,
      water: town.water,
      bridges: town.bridges,
      useTerrain: true,
      heightAt: (x: number, z: number) => surfaceHeightAt(town, x, z),
      maxStepUp: TERRAIN_MAX_STEP_UP,
      maxStepDown: TERRAIN_MAX_STEP_DOWN,
    };
    let x = 0;
    let z = 5.2;
    let maxHeight = surfaceHeightAt(town, x, z);
    for (let i = 0; i < 40; i += 1) {
      const moved = moveCircleV21(colliders, x, z, 0, -0.06, 0.34, { world });
      x = moved.x;
      z = moved.z;
      maxHeight = Math.max(maxHeight, surfaceHeightAt(town, x, z));
    }
    expect(z).toBeGreaterThan(steps.z);
    expect(maxHeight).toBeCloseTo(rings[2]!.height, 2);
  });

  it("zet de eerste-persoonscamera op de terreinhoogte, het brugdek en de altaartop", () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, {
      bounds: town.bounds,
      water: town.water,
      bridges: town.bridges,
      colliders,
      terrain: town.terrain,
    });
    const bridge = town.bridges[0]!;
    controller.setFirstPosition((bridge.x1 + bridge.x2) / 2, (bridge.z1 + bridge.z2) / 2);
    expect(camera.position.y).toBeCloseTo(town.terrain!.bridgeDeckY + CAMERA_EYE_HEIGHT, 2);
    const top = town.terrain!.steps[0]!.rings[2]!;
    controller.setFirstPosition(0, 0);
    expect(camera.position.y).toBeCloseTo(top.height + CAMERA_EYE_HEIGHT, 2);
    controller.setFirstPosition(0, -50);
    expect(camera.position.y).toBeCloseTo(groundHeightAt(town, 0, -50) + CAMERA_EYE_HEIGHT, 2);
    controller.dispose();
  });
});

describe("wind- en obstakelbewuste mistdichtheid", () => {
  it("waait met de wind mee en verdeelt zich rond een gebouw", () => {
    const cols = 41;
    const rows = 21;
    const mask = new Uint8Array(cols * rows);
    const initial = new Float32Array(cols * rows).fill(1);
    for (let j = 7; j <= 13; j += 1) mask[j * cols + 20] = 1;
    for (let i = 0; i < cols; i += 1) {
      mask[i] = 1;
      mask[(rows - 1) * cols + i] = 1;
    }
    for (let j = 0; j < rows; j += 1) {
      mask[j * cols] = 1;
      mask[j * cols + cols - 1] = 1;
    }
    const target = new Float32Array(cols * rows);
    const field = new FogField({
      bounds: { minX: 0, maxX: 20, minZ: 0, maxZ: 10 },
      cols,
      rows,
      initial,
      target,
      mask,
      relax: 0,
      diffusion: 0.12,
    });
    for (let step = 0; step < 25; step += 1) field.step(0.05, 4.0, 0);
    const at = (i: number, j: number) => field.density[j * cols + i]!;
    for (let j = 7; j <= 13; j += 1) expect(at(20, j)).toBe(0);
    const upstream = at(17, 10);
    const behind = at(23, 10);
    const lane = at(23, 4);
    expect(upstream).toBeGreaterThan(0.6);
    expect(lane).toBeGreaterThan(0.6);
    expect(behind).toBeLessThan(lane * 0.85);
    expect(behind).toBeLessThan(upstream * 0.85);
  });

  it("verplaatst een dichtheidsvlek stroomafwaarts met de wind", () => {
    const cols = 31;
    const rows = 15;
    const initial = new Float32Array(cols * rows);
    const target = new Float32Array(cols * rows);
    const mask = new Uint8Array(cols * rows);
    for (let j = 5; j <= 9; j += 1) for (let i = 4; i <= 9; i += 1) initial[j * cols + i] = 1;
    const field = new FogField({
      bounds: { minX: 0, maxX: 30, minZ: 0, maxZ: 14 },
      cols,
      rows,
      initial,
      target,
      mask,
      relax: 0,
      diffusion: 0.05,
    });
    const centroidX = () => {
      let sum = 0;
      let weighted = 0;
      for (let j = 0; j < rows; j += 1) {
        for (let i = 0; i < cols; i += 1) {
          const v = field.density[j * cols + i]!;
          sum += v;
          weighted += v * i;
        }
      }
      return weighted / Math.max(1e-6, sum);
    };
    const before = centroidX();
    for (let step = 0; step < 20; step += 1) field.step(0.05, 2.0, 0);
    expect(centroidX()).toBeGreaterThan(before + 0.8);
  });
});
