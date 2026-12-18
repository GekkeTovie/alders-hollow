import type { ExteriorCollisionConfig } from "../collision.js";
import type { TownLayout } from "../types.js";

/**
 * Point-of-interest footprints for the Hollow.
 * Buildings use their exterior collider footprint; outdoor places use a
 * small box or circle that covers the landmark itself. The same data is used
 * by the overlap check so two POIs can never stack on top of each other.
 */

export type PoiShape =
  | { kind: "rect"; minX: number; maxX: number; minZ: number; maxZ: number }
  | { kind: "circle"; x: number; z: number; radius: number };

export interface PoiFootprint {
  id: string;
  name: string;
  shape: PoiShape;
}

export interface PoiOverlap {
  a: string;
  b: string;
  reason: string;
}

/** Extra outdoor POI sizes (half extents) for landmarks without walls. */
const OUTDOOR_POI: Record<string, { halfW: number; halfD: number }> = {
  night_market: { halfW: 2.2, halfD: 1.3 },
  kitchen_garden: { halfW: 3.6, halfD: 2.4 },
};

const DEFAULT_OUTDOOR_RADIUS = 3;

function rectsOverlap(
  a: Extract<PoiShape, { kind: "rect" }>,
  b: Extract<PoiShape, { kind: "rect" }>,
): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

function circleRectOverlap(
  c: Extract<PoiShape, { kind: "circle" }>,
  r: Extract<PoiShape, { kind: "rect" }>,
): boolean {
  const nearestX = Math.min(Math.max(c.x, r.minX), r.maxX);
  const nearestZ = Math.min(Math.max(c.z, r.minZ), r.maxZ);
  return Math.hypot(c.x - nearestX, c.z - nearestZ) < c.radius;
}

export function shapesOverlap(a: PoiShape, b: PoiShape): boolean {
  if (a.kind === "rect" && b.kind === "rect") return rectsOverlap(a, b);
  if (a.kind === "circle" && b.kind === "circle") {
    return Math.hypot(a.x - b.x, a.z - b.z) < a.radius + b.radius;
  }
  if (a.kind === "circle" && b.kind === "rect") return circleRectOverlap(a, b);
  return circleRectOverlap(b as Extract<PoiShape, { kind: "circle" }>, a as Extract<PoiShape, { kind: "rect" }>);
}

export function shapeContains(shape: PoiShape, x: number, z: number): boolean {
  if (shape.kind === "circle") return Math.hypot(shape.x - x, shape.z - z) < shape.radius;
  return x > shape.minX && x < shape.maxX && z > shape.minZ && z < shape.maxZ;
}

export function buildPoiFootprints(town: TownLayout, collision: ExteriorCollisionConfig): PoiFootprint[] {
  const out: PoiFootprint[] = [];
  for (const location of town.locations) {
    const building = collision.buildings?.[location.id];
    if (building?.footprint) {
      const fp = building.footprint;
      out.push({
        id: location.id,
        name: location.name_nl,
        shape: { kind: "rect", minX: fp.minX, maxX: fp.maxX, minZ: fp.minZ, maxZ: fp.maxZ },
      });
      continue;
    }
    const box = OUTDOOR_POI[location.id];
    if (box) {
      out.push({
        id: location.id,
        name: location.name_nl,
        shape: {
          kind: "rect",
          minX: location.position.x - box.halfW,
          maxX: location.position.x + box.halfW,
          minZ: location.position.z - box.halfD,
          maxZ: location.position.z + box.halfD,
        },
      });
      continue;
    }
    out.push({
      id: location.id,
      name: location.name_nl,
      shape: { kind: "circle", x: location.position.x, z: location.position.z, radius: DEFAULT_OUTDOOR_RADIUS },
    });
  }
  return out;
}

/** Returns every pair of POIs whose footprints overlap. Empty means all good. */
export function findPoiOverlaps(pois: readonly PoiFootprint[]): PoiOverlap[] {
  const overlaps: PoiOverlap[] = [];
  for (let i = 0; i < pois.length; i += 1) {
    for (let j = i + 1; j < pois.length; j += 1) {
      const a = pois[i]!;
      const b = pois[j]!;
      if (shapesOverlap(a.shape, b.shape)) {
        overlaps.push({ a: a.id, b: b.id, reason: "footprints overlap" });
      }
    }
  }
  return overlaps;
}

/** Every doorway must stay outside every other POI footprint. */
export function findDoorOverlaps(
  town: TownLayout,
  collision: ExteriorCollisionConfig,
  pois: readonly PoiFootprint[],
): PoiOverlap[] {
  const out: PoiOverlap[] = [];
  for (const building of Object.values(collision.buildings ?? {})) {
    const door = building.door;
    if (!door) continue;
    for (const poi of pois) {
      if (poi.id === building.location_id) continue;
      if (shapeContains(poi.shape, door.x, door.z)) {
        out.push({ a: building.location_id, b: poi.id, reason: "door inside another POI" });
      }
    }
  }
  return out;
}
