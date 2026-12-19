import type { TownLayout, TownTerrain } from "./types.js";
import { pointOnBridge } from "./world.js";

/** Maximale stap omhoog die de bezoeker kan nemen (traptrede, lage steen). */
export const TERRAIN_MAX_STEP_UP = 0.34;
/** Maximale stap omlaag voordat de bezoeker de rand af zou vallen. */
export const TERRAIN_MAX_STEP_DOWN = 0.72;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Ruwe heuvels + randverloop + vijverbed, zonder vlakke plekken of trappen. */
function rawTerrainHeight(terrain: TownTerrain, x: number, z: number, bounds?: TownLayout["bounds"]): number {
  let h = terrain.base;
  for (const hill of terrain.hills ?? []) {
    const dx = x - hill.x;
    const dz = z - hill.z;
    const d = Math.hypot(dx, dz);
    if (d >= hill.radius) continue;
    h += hill.height * smoothstep(1 - d / hill.radius);
  }
  if (bounds && terrain.edgeMargin > 0) {
    const edge = Math.min(x - bounds.minX, bounds.maxX - x, z - bounds.minZ, bounds.maxZ - z);
    if (edge < terrain.edgeMargin) h *= smoothstep(Math.max(0, edge / terrain.edgeMargin));
  }
  for (const water of terrain.water ?? []) {
    const nx = (x - water.x) / Math.max(0.001, water.rx);
    const nz = (z - water.z) / Math.max(0.001, water.rz);
    const d = Math.hypot(nx, nz);
    const w = 1 - smoothstep((d - 0.85) / 0.6);
    if (w > 0) h = lerp(h, terrain.waterLevel - 0.75, w);
  }
  return h;
}

/**
 * Hoogte van de kale grond (zonder brugdek of altaartrappen) op wereldpunt (x,z).
 * Deterministisch en gedeeld door de 3D-mesh, paden, props, mist en de kaart.
 */
export function groundHeightAt(
  town: Pick<TownLayout, "bounds" | "terrain"> & { water?: TownLayout["water"] },
  x: number,
  z: number,
): number {
  const terrain = town.terrain;
  if (!terrain) return 0;
  const b = town.bounds;
  if (x <= b.minX || x >= b.maxX || z <= b.minZ || z >= b.maxZ) return 0;
  let h = rawTerrainHeight(terrain, x, z, b);
  for (const flat of terrain.flats ?? []) {
    const d = Math.hypot(x - flat.x, z - flat.z);
    if (d >= flat.outer) continue;
    const w = 1 - smoothstep((d - flat.inner) / Math.max(0.001, flat.outer - flat.inner));
    if (w > 0) h = lerp(h, flat.height, w);
  }
  return h;
}

/** Hoogte van alles waarop de bezoeker kan staan: grond, brugdek en altaartrappen. */
export function surfaceHeightAt(
  town: Pick<TownLayout, "bounds" | "terrain"> & { water?: TownLayout["water"]; bridges?: TownLayout["bridges"] },
  x: number,
  z: number,
): number {
  const terrain = town.terrain;
  if (!terrain) return 0;
  if (town.bridges && pointOnBridge({ bridges: town.bridges }, x, z)) return terrain.bridgeDeckY;
  let h = groundHeightAt(town, x, z);
  for (const step of terrain.steps ?? []) {
    const d = Math.hypot(x - step.x, z - step.z);
    for (const ring of step.rings) {
      if (d <= ring.radius && ring.height > h) h = ring.height;
    }
  }
  return h;
}

/** Loopprofiel voor een acteur: eigen stapregels, dezelfde hoogtefunctie als de bezoeker. */
export interface ActorTerrainProfile {
  id: "alder" | "tik";
  radius: number;
  maxStepUp: number;
  maxStepDown: number;
  canClimbSteps: boolean;
}

/** Alder gebruikt dezelfde stapregels als de bezoeker (trap, brug, plateaus). */
export const ALDER_TERRAIN_PROFILE: ActorTerrainProfile = {
  id: "alder",
  radius: 0.34,
  maxStepUp: TERRAIN_MAX_STEP_UP,
  maxStepDown: TERRAIN_MAX_STEP_DOWN,
  canClimbSteps: true,
};

/** Tik is kleiner: lagere stap omhoog, voorzichtig omlaag en geen altaartrap. */
export const TIK_TERRAIN_PROFILE: ActorTerrainProfile = {
  id: "tik",
  radius: 0.34,
  maxStepUp: 0.22,
  maxStepDown: 0.55,
  canClimbSteps: false,
};

export function canStepHeight(profile: ActorTerrainProfile, fromY: number, toY: number): boolean {
  if (!Number.isFinite(fromY) || !Number.isFinite(toY)) return false;
  const up = toY - fromY;
  if (up > profile.maxStepUp + 1e-6) return false;
  if (-up > profile.maxStepDown + 1e-6) return false;
  return true;
}

export type TerrainPick = Pick<TownLayout, "bounds" | "terrain"> & {
  water?: TownLayout["water"];
  bridges?: TownLayout["bridges"];
};

/** Structuur die aansluit op MovementWorld in collision.ts (geen cyclus in imports). */
export interface TerrainMovementWorld {
  bounds: TownLayout["bounds"];
  water?: TownLayout["water"];
  bridges?: TownLayout["bridges"];
  useTerrain: true;
  heightAt: (x: number, z: number) => number;
  maxStepUp: number;
  maxStepDown: number;
}

/** Bouw een beweegwereld met de gedeelde hoogtefunctie en het stapbudget van het profiel. */
export function terrainWorldFor(town: TerrainPick, profile: ActorTerrainProfile): TerrainMovementWorld {
  return {
    bounds: town.bounds,
    water: town.water,
    bridges: town.bridges,
    useTerrain: true,
    heightAt: (x, z) => surfaceHeightAt(town, x, z),
    maxStepUp: profile.maxStepUp,
    maxStepDown: profile.maxStepDown,
  };
}

export type WalkabilityState = "walk" | "step" | "wall" | "water";

export interface WalkabilityDebugData {
  cell: number;
  cols: number;
  rows: number;
  bounds: TownLayout["bounds"];
  cells: Array<{ x: number; z: number; height: number; state: WalkabilityState }>;
}

/**
 * Debugdata voor de hoogtekaart en de beloopbare stappen van een profiel.
 * Puur en gedeeld: de webdebugweergave en tests gebruiken dezelfde uitkomst.
 */
export function buildWalkabilityDebug(
  town: TerrainPick,
  profile: ActorTerrainProfile,
  cell = 1,
): WalkabilityDebugData {
  const step = Math.max(0.25, cell);
  const b = town.bounds;
  const cols = Math.max(1, Math.floor((b.maxX - b.minX) / step) + 1);
  const rows = Math.max(1, Math.floor((b.maxZ - b.minZ) / step) + 1);
  const heights = new Float32Array(cols * rows);
  const walkable = new Uint8Array(cols * rows);
  for (let gz = 0; gz < rows; gz += 1) {
    for (let gx = 0; gx < cols; gx += 1) {
      const x = b.minX + gx * step;
      const z = b.minZ + gz * step;
      const idx = gz * cols + gx;
      heights[idx] = surfaceHeightAt(town, x, z);
      const inWater = (town.water ?? []).some((w) => {
        const nx = (x - w.x) / Math.max(0.001, w.rx);
        const nz = (z - w.z) / Math.max(0.001, w.rz);
        return nx * nx + nz * nz <= 1;
      });
      walkable[idx] = inWater && !(town.bridges ?? []).some((br) => pointOnBridge({ bridges: [br] }, x, z)) ? 0 : 1;
    }
  }
  const cells: WalkabilityDebugData["cells"] = [];
  for (let gz = 0; gz < rows; gz += 1) {
    for (let gx = 0; gx < cols; gx += 1) {
      const idx = gz * cols + gx;
      const x = b.minX + gx * step;
      const z = b.minZ + gz * step;
      const height = Math.round(heights[idx]! * 1000) / 1000;
      if (!walkable[idx]) {
        cells.push({ x, z, height, state: "water" });
        continue;
      }
      let state: WalkabilityState = "wall";
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (!walkable[nIdx]) continue;
        const dh = Math.abs(heights[nIdx]! - heights[idx]!);
        if (canStepHeight(profile, 0, dh)) {
          state = dh > 0.05 ? "step" : "walk";
          break;
        }
      }
      cells.push({ x, z, height, state });
    }
  }
  return { cell: step, cols, rows, bounds: { ...b }, cells };
}

/** Hoogte van het vijverwater (of de grond eronder) voor mist en reflecties. */
export function mistGroundAt(
  town: Pick<TownLayout, "bounds" | "terrain"> & { water?: TownLayout["water"] },
  x: number,
  z: number,
): number {
  const terrain = town.terrain;
  if (!terrain) return 0;
  let h = groundHeightAt(town, x, z);
  for (const water of town.water ?? []) {
    const nx = (x - water.x) / Math.max(0.001, water.rx);
    const nz = (z - water.z) / Math.max(0.001, water.rz);
    if (nx * nx + nz * nz <= 1) h = Math.max(h, terrain.waterLevel);
  }
  return h;
}
