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
