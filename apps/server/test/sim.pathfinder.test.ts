import { describe, expect, it } from "vitest";
import type { TownLayout } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { Pathfinder } from "../src/sim/Pathfinder";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const pathfinder = new Pathfinder(config.town);

describe("Pathfinder", () => {
  it("vindt de kortste open route roost -> pond", () => {
    const path = pathfinder.findPath("roost", "pond");
    expect(path).toEqual(["roost", "pond"]);
    const viaShrine = ["roost", "shrine", "pond"];
    expect(pathfinder.pathDistance(path)).toBeLessThan(pathfinder.pathDistance(viaShrine));
  });

  it("geeft [from] bij dezelfde locatie", () => {
    expect(pathfinder.findPath("atelier", "atelier")).toEqual(["atelier"]);
  });

  it("vindt een geldig pad tussen elk tweetal open locaties", () => {
    const ids = config.town.locations.map((l) => l.id);
    for (const from of ids) {
      for (const to of ids) {
        const path = pathfinder.findPath(from, to);
        expect(path[0]).toBe(from);
        expect(path[path.length - 1]).toBe(to);
        for (let i = 1; i < path.length; i += 1) {
          expect(pathfinder.openNeighbors(path[i - 1]!)).toContain(path[i]);
        }
      }
    }
  });

  it("berekent afstanden en dichtstbijzijnde waypoints", () => {
    expect(pathfinder.distanceBetween("roost", "shrine")).toBeCloseTo(35, 8);
    expect(pathfinder.distanceBetween("roost", "atelier")).toBeCloseTo(Math.hypot(25, 20), 8);
    expect(pathfinder.closestWaypoint({ x: 0.5, y: 0, z: 2.4 })).toBe("shrine");
    expect(pathfinder.closestWaypoint({ x: -12.5, y: 0, z: 32 })).toBe("pond");
    expect(pathfinder.neighbors("shrine").sort()).toEqual([
      "atelier",
      "bounty_board",
      "mossy_steps",
      "night_market",
      "payphone",
      "shrine_walk",
    ]);
    expect(pathfinder.findPath("shrine", "pond")).toEqual(["shrine", "mossy_steps", "pond"]);
    expect(pathfinder.findPath("shrine", "terminal")).toContain("shrine_walk");
    // Waypoints zijn ook knopen met een positie en naam.
    expect(pathfinder.getNode("bridge_mid")).toMatchObject({ id: "bridge_mid", isLocation: false, isOpen: true });
    expect(pathfinder.getNode("bridge_mid").name).toBe("Mid-Bridge");
    expect(pathfinder.getNode("old_bridge").isLocation).toBe(true);
    expect(pathfinder.allNodeIds()).toHaveLength(42);
    expect(pathfinder.allLocationIds()).toHaveLength(18);
    expect(pathfinder.openNodeIds()).toHaveLength(38);
    expect(pathfinder.openLocationIds()).toHaveLength(18);
    expect(pathfinder.findPath("roost", "old_bridge")).toContain("bridge_mid");
    // Nieuwe open ringwaypoints zijn bereikbaar.
    expect(pathfinder.findPath("roost", "west_meadow").at(-1)).toBe("west_meadow");
    expect(pathfinder.findPath("roost", "north_fields").at(-1)).toBe("north_fields");
    expect(pathfinder.findPath("roost", "south_shore").at(-1)).toBe("south_shore");
    expect(pathfinder.findPath("roost", "southwest_turn").at(-1)).toBe("southwest_turn");
  });

  it("houdt afgesloten toekomstzones dicht en opent ze zodra de zone is vrijgegeven", () => {
    const gates = ["orchard_gate", "clock_yard", "marsh_edge", "ridge_path"];
    for (const gate of gates) {
      expect(pathfinder.hasNode(gate)).toBe(true);
      expect(pathfinder.isNodeOpen(gate)).toBe(false);
      expect(pathfinder.openNodeIds()).not.toContain(gate);
      for (const neighbour of pathfinder.openNeighbors(gate)) expect(pathfinder.isNodeOpen(neighbour)).toBe(true);
      expect(() => pathfinder.findPath("roost", gate)).toThrow(/Afgesloten zone/);
    }
    expect(pathfinder.zoneOf("orchard_gate")).toBe("sunken_orchard");
    expect(pathfinder.zoneIsOpen("sunken_orchard")).toBe(false);
    expect(pathfinder.zoneIsOpen("hearth_ring")).toBe(true);
    expect(pathfinder.zoneIsOpen(null)).toBe(true);
    expect(pathfinder.isNodeOpen("onbekend")).toBe(false);

    // Dichtstbijzijnde waypoint slaat afgesloten zones standaard over.
    const nearGate = { x: -80, y: 0, z: -50 };
    expect(pathfinder.closestWaypoint(nearGate, true)).not.toBe("orchard_gate");
    expect(pathfinder.closestWaypoint(nearGate, false)).toBe("orchard_gate");

    // Toekomstige interesse geeft de zone vrij: de bestaande poort en paden werken meteen.
    const unlockedTown: TownLayout = {
      ...config.town,
      zones: (config.town.zones ?? []).map((zone) => (zone.id === "sunken_orchard" ? { ...zone, unlocked: true } : zone)),
    };
    const opened = new Pathfinder(unlockedTown);
    expect(opened.isNodeOpen("orchard_gate")).toBe(true);
    expect(opened.openNodeIds()).toContain("orchard_gate");
    expect(opened.openNodeIds()).not.toContain("clock_yard");
    const route = opened.findPath("roost", "orchard_gate");
    expect(route[0]).toBe("roost");
    expect(route.at(-1)).toBe("orchard_gate");
    expect(opened.findPath("orchard_gate", "night_market").at(-1)).toBe("night_market");
    expect(opened.closestOpenLocation({ x: -32, y: 0, z: -20 })).toBe("museum_newsstand");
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
