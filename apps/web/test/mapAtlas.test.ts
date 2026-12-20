import { describe, expect, it } from "vitest";
import {
  buildBuildings,
  buildCallout,
  buildPois,
  buildSummary,
  clampPercent,
  groupPoisByKind,
  placeName,
  poiKindLabel,
  projectToPercent,
  zoneName,
  zoneUnlocked,
  type LayoutLite,
  type RoomLite,
} from "../src/lib/mapAtlas";

const BOUNDS = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };

const layout: LayoutLite = {
  bounds: BOUNDS,
  locations: [
    {
      id: "roost",
      name_nl: "The Roost",
      description_nl: "Alder's home base on a small rise.",
      position: { x: -25, z: -25 },
      zone: "hearth_ring",
      waypoints: ["market_junction"],
      actions: [{ id: "rest_at_roost", label: "Rest in the Roost" }],
    },
    {
      id: "archive",
      name_nl: "The Ruins",
      description_nl: "Old shelves and a cellar.",
      position: { x: 25, z: 25 },
      zone: "sunken_orchard",
      waypoints: ["orchard_gate"],
      actions: [{ id: "browse_shelf", label: "Browse a shelf" }],
    },
  ],
  zones: [
    { id: "hearth_ring", name_nl: "The Hearth Ring", unlocked: true },
    { id: "sunken_orchard", name_nl: "The Sunken Orchard", unlocked: false },
  ],
  waypoints: [
    {
      id: "market_junction",
      name_nl: "Market Junction",
      position: { x: -18.75, z: -22.5 },
      kind: "junction",
      lantern: true,
      zone: "hearth_ring",
    },
    {
      id: "old_bridge",
      name_nl: "Old Bridge",
      position: { x: 0, z: 0 },
      kind: "bridge",
      lantern: true,
      zone: "hearth_ring",
    },
    {
      id: "orchard_gate",
      name_nl: "Orchard Gate",
      position: { x: 40, z: 35 },
      kind: "zone_gate",
      lantern: false,
      zone: "sunken_orchard",
    },
  ],
  bridges: [{ id: "old_bridge", x1: 0, z1: 0, x2: 10, z2: 10 }],
  water: [{ id: "pond", x: -13.5, z: 39.25, rx: 9, rz: 4.75 }],
};

const interiors: RoomLite[] = [
  {
    building_id: "archive",
    location_id: "archive",
    name_nl: "The Ruins / Old Cellar",
    room_bounds: { minX: -5, maxX: 5, minZ: -4.5, maxZ: 4.5 },
    wall_height: 3.3,
    outside_door: { x: 25, y: 0, z: 25 },
    props: [{ id: "shelf" }, { id: "cabinet" }],
    lights: [{ x: 0, z: 0 }, { x: 1, z: 1 }, { x: 2, z: 2 }],
  },
];

describe("map atlas helpers", () => {
  it("projects world coordinates into clamped map percentages", () => {
    expect(projectToPercent(BOUNDS, -50, -50)).toEqual({ left: 1.5, top: 1.5 });
    expect(projectToPercent(BOUNDS, 50, 50)).toEqual({ left: 98.5, top: 98.5 });
    expect(projectToPercent(BOUNDS, 0, 0)).toEqual({ left: 50, top: 50 });
    expect(clampPercent(-10)).toBe(1.5);
    expect(clampPercent(120)).toBe(98.5);
  });

  it("builds POIs from real waypoints, keeping kind and lantern info", () => {
    const pois = buildPois(layout);
    expect(pois).toHaveLength(3);
    expect(pois[0]).toMatchObject({
      id: "market_junction",
      name: "Market Junction",
      kind: "junction",
      kindLabel: "Junction",
      lantern: true,
    });
    expect(pois[0].left).toBeCloseTo(31.25, 1);
    expect(pois[0].top).toBeCloseTo(27.5, 1);

    const groups = groupPoisByKind(pois);
    expect(groups.map((group) => group.label).sort()).toEqual(["Bridge", "Junction", "Zone gate"]);
    expect(poiKindLabel(undefined)).toEqual({ kind: "waypoint", label: "Waypoint" });
  });

  it("builds buildings from real interiors with room size, props and lamps", () => {
    const buildings = buildBuildings(layout, interiors);
    expect(buildings).toHaveLength(1);
    expect(buildings[0]).toMatchObject({
      id: "archive",
      placeId: "archive",
      name: "The Ruins / Old Cellar",
      propCount: 2,
      lightCount: 3,
      roomWidth: 10,
      roomDepth: 9,
      wallHeight: 3.3,
    });
    expect(buildings[0].left).toBeCloseTo(75, 1);
  });

  it("builds a callout for the selected place with a leader-line anchor and nearby POIs", () => {
    const callout = buildCallout(layout, interiors, "archive", layout.zones ?? []);
    expect(callout).not.toBeNull();
    expect(callout).toMatchObject({
      placeId: "archive",
      name: "The Ruins",
      zoneName: "The Sunken Orchard",
      zoneUnlocked: false,
      isInterior: true,
      roomLabel: "The Ruins / Old Cellar",
      propCount: 2,
      lightCount: 3,
      roomSize: "10.0 × 9.0 m",
    });
    expect(callout?.actions).toEqual(["Browse a shelf"]);
    expect(callout?.nearbyPois.map((poi) => poi.id)).toEqual(["orchard_gate"]);
    expect(callout!.anchorX).toBeGreaterThanOrEqual(callout!.calloutLeft);
    expect(callout!.calloutLeft).toBeLessThan(54);
  });

  it("puts the callout to the left of places on the right side of the plate", () => {
    const callout = buildCallout(layout, interiors, "archive", layout.zones ?? []);
    expect(callout!.calloutLeft).toBeLessThan(callout!.left);
    const roost = buildCallout(layout, interiors, "roost", layout.zones ?? []);
    expect(roost!.calloutLeft).toBeGreaterThan(roost!.left);
    expect(roost!.isInterior).toBe(false);
    expect(roost!.roomLabel).toBe("Open ground");
  });

  it("handles an empty layout, missing ids and missing zones without crashing", () => {
    const empty: LayoutLite = { bounds: BOUNDS, locations: [] };
    expect(buildPois(empty)).toEqual([]);
    expect(buildBuildings(empty, [])).toEqual([]);
    expect(buildCallout(empty, [], null, [])).toBeNull();
    expect(buildCallout(empty, [], "missing", [])).toBeNull();
    expect(buildSummary(empty, [])).toMatchObject({ places: 0, interiors: 0, waypoints: 0, zones: 0 });

    const loose = { bounds: BOUNDS, locations: [] } as unknown as LayoutLite;
    expect(buildPois(loose)).toEqual([]);
    expect(buildBuildings(loose, [])).toEqual([]);
    expect(zoneName([], undefined)).toBe("Uncharted ground");
    expect(zoneName([], "reed_marsh")).toBe("Reed Marsh");
    expect(zoneUnlocked([], null)).toBeNull();
  });

  it("summarises the real affairs and keeps names safe", () => {
    expect(buildSummary(layout, interiors)).toEqual({
      places: 2,
      interiors: 1,
      waypoints: 3,
      lanternPois: 2,
      zones: 2,
      lockedZones: 1,
      bridges: 1,
      water: 1,
    });
    expect(placeName({ id: "dark_grove" })).toBe("dark grove");
    expect(placeName({ id: "roost", name_nl: "The Roost" })).toBe("The Roost");
  });
});
