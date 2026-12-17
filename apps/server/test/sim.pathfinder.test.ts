import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { Pathfinder } from "../src/sim/Pathfinder";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const pathfinder = new Pathfinder(config.town);

describe("Pathfinder", () => {
  it("vindt de kortste route roost -> pond via shrine", () => {
    const path = pathfinder.findPath("roost", "pond");
    expect(path).toEqual(["roost", "shrine", "pond"]);
    const alt = ["roost", "atelier", "sound_corner", "pond"];
    expect(pathfinder.pathDistance(path)).toBeLessThan(pathfinder.pathDistance(alt));
  });

  it("geeft [from] bij dezelfde locatie", () => {
    expect(pathfinder.findPath("atelier", "atelier")).toEqual(["atelier"]);
  });

  it("vindt een geldig pad tussen elk tweetal locaties", () => {
    const ids = config.town.locations.map((l) => l.id);
    for (const from of ids) {
      for (const to of ids) {
        const path = pathfinder.findPath(from, to);
        expect(path[0]).toBe(from);
        expect(path[path.length - 1]).toBe(to);
        for (let i = 1; i < path.length; i += 1) {
          expect(pathfinder.neighbors(path[i - 1]!)).toContain(path[i]);
        }
      }
    }
  });

  it("berekent afstanden en dichtstbijzijnde waypoints", () => {
    expect(pathfinder.distanceBetween("roost", "shrine")).toBeCloseTo(14, 8);
    expect(pathfinder.distanceBetween("roost", "atelier")).toBeCloseTo(Math.hypot(10, 8), 8);
    expect(pathfinder.closestWaypoint({ x: 0.5, y: 0, z: 2.4 })).toBe("shrine");
    expect(pathfinder.closestWaypoint({ x: -5, y: 0, z: 12.1 })).toBe("pond");
    expect(pathfinder.neighbors("shrine").sort()).toEqual(["atelier", "lookout", "payphone", "pond", "roost", "sound_corner", "terminal"]);
  });

  it("weigert onbekende locaties en niet-verbonden waypoints", () => {
    expect(() => pathfinder.findPath("roost", "maan")).toThrow(/Onbekende locatie/);
    const townWithoutEdge = {
      ...config.town,
      waypoint_graph: { roost: [], atelier: [] },
    };
    const lonely = new Pathfinder(townWithoutEdge);
    expect(() => lonely.findPath("roost", "atelier")).toThrow(/Geen route/);
  });
});
