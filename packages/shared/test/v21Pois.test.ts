import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ExteriorCollisionConfig } from "../src/collision.js";
import type { TownLayout } from "../src/types.js";
import { buildPoiFootprints, findDoorOverlaps, findPoiOverlaps, shapesOverlap, type PoiFootprint } from "../src/v21/pois.js";

function readConfig<T>(name: string): T {
  const url = new URL(`../../../apps/server/config/${name}`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as T;
}

interface RevampPlan {
  map: { output: string; min_width: number; target_width: number; target_height: number };
  buildings: {
    id: string;
    location_id: string;
    category: string;
    priority: string;
    interior: boolean;
    width_m: number;
    depth_m: number;
    height_m: number;
    target_slug: string;
  }[];
  planned_buildings: { id: string; shape: PoiFootprint["shape"] }[];
}

const town = readConfig<TownLayout>("town-layout.json");
const collision = readConfig<ExteriorCollisionConfig>("collision-world.json");
const revamp = readConfig<RevampPlan>("trellis-buildings.json");
const zoneUnlocks = readConfig<{ zones: { zone_id: string }[] }>("zone-unlocks.json");

function pngSize(file: URL): { width: number; height: number } {
  const buf = readFileSync(file);
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function footprintWidth(shape: PoiFootprint["shape"]): { width: number; depth: number } | null {
  if (shape.kind !== "rect") return null;
  return { width: Math.round((shape.maxX - shape.minX) * 100) / 100, depth: Math.round((shape.maxZ - shape.minZ) * 100) / 100 };
}

describe("Point of interest footprints", () => {
  it("covers every location with a footprint", () => {
    const pois = buildPoiFootprints(town, collision);
    expect(pois.map((poi) => poi.id).sort()).toEqual(town.locations.map((loc) => loc.id).sort());
    for (const poi of pois) {
      if (poi.shape.kind === "rect") {
        expect(poi.shape.maxX).toBeGreaterThan(poi.shape.minX);
        expect(poi.shape.maxZ).toBeGreaterThan(poi.shape.minZ);
      } else {
        expect(poi.shape.radius).toBeGreaterThan(0);
      }
    }
  });

  it("never lets two POIs overlap", () => {
    const pois = buildPoiFootprints(town, collision);
    expect(findPoiOverlaps(pois)).toEqual([]);
  });

  it("keeps doors clear of other POIs", () => {
    const pois = buildPoiFootprints(town, collision);
    expect(findDoorOverlaps(town, collision, pois)).toEqual([]);
  });

  it("detects a deliberate overlap", () => {
    const pois = buildPoiFootprints(town, collision);
    const museum = pois.find((poi) => poi.id === "museum_newsstand")!;
    const market = pois.find((poi) => poi.id === "night_market")!;
    const museumShape = museum.shape as { minX: number; minZ: number };
    const moved = {
      ...market,
      shape: {
        kind: "rect" as const,
        minX: museumShape.minX - 1,
        maxX: museumShape.minX + 2,
        minZ: museumShape.minZ,
        maxZ: museumShape.minZ + 2,
      },
    };
    const overlaps = findPoiOverlaps([museum, moved]);
    expect(overlaps).toHaveLength(1);
    expect([overlaps[0]!.a, overlaps[0]!.b].sort()).toEqual(["museum_newsstand", "night_market"]);
  });

  it("keeps every POI and future zone plot inside the world bounds", () => {
    const pois = buildPoiFootprints(town, collision);
    const b = town.bounds;
    for (const poi of pois) {
      const s = poi.shape;
      const [minX, maxX, minZ, maxZ] =
        s.kind === "rect" ? [s.minX, s.maxX, s.minZ, s.maxZ] : [s.x - s.radius, s.x + s.radius, s.z - s.radius, s.z + s.radius];
      expect(minX, poi.id).toBeGreaterThanOrEqual(b.minX);
      expect(maxX, poi.id).toBeLessThanOrEqual(b.maxX);
      expect(minZ, poi.id).toBeGreaterThanOrEqual(b.minZ);
      expect(maxZ, poi.id).toBeLessThanOrEqual(b.maxZ);
    }
    for (const zoneUnlock of zoneUnlocks.zones) {
      const zone = town.zones.find((z) => z.id === zoneUnlock.zone_id);
      expect(zone, zoneUnlock.zone_id).toBeDefined();
      const plot = { id: `zone:${zoneUnlock.zone_id}`, shape: { kind: "circle" as const, x: zone!.center.x, z: zone!.center.z, radius: 8 } };
      expect(findPoiOverlaps([...pois, plot])).toEqual([]);
    }
  });

  it("keeps the D2 building plan in sync with the POI footprints", () => {
    const pois = buildPoiFootprints(town, collision);
    const byId = new Map(pois.map((poi) => [poi.id, poi]));
    expect(revamp.buildings.map((b) => b.location_id).sort()).toEqual(town.locations.map((l) => l.id).sort());
    const slugs = new Set<string>();
    for (const building of revamp.buildings) {
      expect(building.priority, building.id).toMatch(/^P[0-2]$/);
      expect(["interior_building", "landmark", "scenery"], building.id).toContain(building.category);
      expect(building.width_m, building.id).toBeGreaterThan(0);
      expect(building.depth_m, building.id).toBeGreaterThan(0);
      expect(building.height_m, building.id).toBeGreaterThan(0);
      expect(slugs.has(building.target_slug), building.target_slug).toBe(false);
      slugs.add(building.target_slug);
      const poi = byId.get(building.location_id);
      expect(poi, building.location_id).toBeDefined();
      const dims = footprintWidth(poi!.shape);
      if (dims) {
        expect(building.width_m, building.id).toBeCloseTo(dims.width, 1);
        expect(building.depth_m, building.id).toBeCloseTo(dims.depth, 1);
      }
      if (building.interior) expect(building.category).toBe("interior_building");
    }
    for (const building of Object.values(collision.buildings ?? {})) {
      expect(revamp.buildings.some((b) => b.location_id === building.location_id)).toBe(true);
    }
  });

  it("keeps planned new buildings clear of existing POIs", () => {
    const pois = buildPoiFootprints(town, collision);
    const planned: PoiFootprint[] = revamp.planned_buildings.map((entry) => ({ id: entry.id, name: entry.id, shape: entry.shape }));
    expect(findPoiOverlaps([...pois, ...planned])).toEqual([]);
    for (const entry of planned) {
      const s = entry.shape;
      if (s.kind === "rect") expect(shapesOverlap(s, s)).toBe(s.maxX > s.minX && s.maxZ > s.minZ);
      else expect(shapesOverlap(s, s)).toBe(s.radius > 0);
    }
    const a = pois.find((poi) => poi.id === "archive")!;
    const blocker = { id: "planned_blocker", name: "planned blocker", shape: a.shape };
    expect(findPoiOverlaps([a, blocker])).toHaveLength(1);
  });

  it("keeps the map bounds and aspect in sync with the world", () => {
    const mapFile = new URL(`../../../${revamp.map.output}`, import.meta.url);
    const size = pngSize(mapFile);
    const b = town.bounds;
    expect(size.width).toBeGreaterThanOrEqual(revamp.map.min_width);
    expect(revamp.map.target_width).toBeGreaterThanOrEqual(size.width);
    const mapAspect = size.width / size.height;
    const worldAspect = (b.maxX - b.minX) / (b.maxZ - b.minZ);
    expect(Math.abs(mapAspect - worldAspect)).toBeLessThan(0.02);
  });
});

describe("Smithy POI (Fase 3)", () => {
  it("has a smithy POI at (53,-12) that is clear of other POIs and far from the night market and atelier", () => {
    const pois = buildPoiFootprints(town, collision);
    const smithy = pois.find((poi) => poi.id === "smithy");
    expect(smithy).toBeDefined();
    const s = smithy!.shape;
    expect(s.kind).toBe("rect");
    if (s.kind === "rect") {
      expect((s.minX + s.maxX) / 2).toBeCloseTo(53, 1);
      expect((s.minZ + s.maxZ) / 2).toBeCloseTo(-17.85, 1);
    }
    expect(findPoiOverlaps(pois)).toEqual([]);
    expect(findDoorOverlaps(town, collision, pois)).toEqual([]);
    const nightMarket = pois.find((poi) => poi.id === "night_market")!;
    const atelier = pois.find((poi) => poi.id === "atelier")!;
    const center = (shape: PoiFootprint["shape"]) =>
      shape.kind === "rect"
        ? { x: (shape.minX + shape.maxX) / 2, z: (shape.minZ + shape.maxZ) / 2 }
        : { x: shape.x, z: shape.z };
    const c = center(s);
    for (const other of [nightMarket, atelier]) {
      const o = center(other.shape);
      expect(Math.hypot(c.x - o.x, c.z - o.z)).toBeGreaterThan(50);
    }
    expect(town.locations.find((loc) => loc.id === "smithy")?.zone).toBe("hearth_ring");
  });
});
