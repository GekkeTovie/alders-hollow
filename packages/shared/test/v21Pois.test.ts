import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ExteriorCollisionConfig } from "../src/collision.js";
import type { TownLayout } from "../src/types.js";
import { buildPoiFootprints, findDoorOverlaps, findPoiOverlaps } from "../src/v21/pois.js";

function readConfig<T>(name: string): T {
  const url = new URL(`../../../apps/server/config/${name}`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as T;
}

const town = readConfig<TownLayout>("town-layout.json");
const collision = readConfig<ExteriorCollisionConfig>("collision-world.json");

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
});
