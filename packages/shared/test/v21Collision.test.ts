import { describe, expect, it } from "vitest";
import collisionWorld from "../../../apps/server/config/collision-world.json";
import townLayout from "../../../apps/server/config/town-layout.json";
import roostJson from "../../../apps/server/config/interiors/roost.json";
import atelierJson from "../../../apps/server/config/interiors/atelier.json";
import terminalJson from "../../../apps/server/config/interiors/terminal.json";
import archiveJson from "../../../apps/server/config/interiors/archive.json";
import watchtowerJson from "../../../apps/server/config/interiors/watchtower.json";
import {
  CANONICAL_ROOM_IDS,
  buildDoorwayPortals,
  buildNavGraph,
  buildV21Collision,
  canonicalizeRoomId,
  colliderDebugHeight,
  colliderBlocksMovement,
  detectPortalTransition,
  filterMovementColliders,
  findNavPath,
  findNearestNavNode,
  indexNavGraph,
  moveCircleV21,
  portalTriggerRadius,
  resolveCircleV21,
  type ExteriorCollisionConfig,
  type InteriorRoomDef,
  type TownLayout,
} from "../src/index.js";
import { DoorwayPortalSchema, NavEdgeSchema, NavNodeSchema } from "../src/v21/world.js";

const town = townLayout as unknown as TownLayout;
const config = collisionWorld as unknown as ExteriorCollisionConfig;
const rooms = [roostJson, atelierJson, terminalJson, archiveJson, watchtowerJson] as unknown as InteriorRoomDef[];

describe("v2.1 canonieke kamers en portalen", () => {
  it("mapt legacy gebouw-id's op canonieke kamer-id's", () => {
    expect(canonicalizeRoomId("roost")).toBe("roost");
    expect(canonicalizeRoomId("terminal")).toBe("terminal_cafe");
    expect(canonicalizeRoomId("archive")).toBe("ruins_archive");
    expect(canonicalizeRoomId("watchtower")).toBe("pendulum_chamber");
    expect(canonicalizeRoomId("sound_corner")).toBe("sound_corner");
    expect(canonicalizeRoomId("onbekend")).toBeNull();
  });

  it("bouwt geldige deurportalen die de contracten halen", () => {
    const portals = buildDoorwayPortals(town, config, rooms);
    expect(portals).toHaveLength(5);
    expect(new Set(portals.map((portal) => portal.room_id))).toEqual(
      new Set<unknown>(["roost", "atelier", "terminal_cafe", "ruins_archive", "pendulum_chamber"]),
    );
    for (const portal of portals) {
      expect(DoorwayPortalSchema.safeParse(portal).success, portal.id).toBe(true);
      expect(CANONICAL_ROOM_IDS).toContain(portal.room_id);
      expect(portal.exterior.radius).toBeGreaterThan(0.4);
      expect(portal.door.width).toBeGreaterThan(1.2);
    }
    const roost = portals.find((portal) => portal.room_id === "roost")!;
    expect(roost.exterior.x).toBeCloseTo(0, 5);
    expect(roost.exterior.z).toBeCloseTo(-30.4, 5);
    expect(roost.interior.z).toBeCloseTo(4.15, 5);
  });

  it("detecteert binnen/naar buiten via de portaaltriggers", () => {
    const portals = buildDoorwayPortals(town, config, rooms);
    const roost = portals.find((portal) => portal.room_id === "roost")!;
    const outside = detectPortalTransition(portals, { activePortalId: null, x: roost.exterior.x, z: roost.exterior.z });
    expect(outside?.direction).toBe("inside");
    expect(outside?.portal.room_id).toBe("roost");
    expect(outside?.position).toEqual({ x: roost.interior.x, z: roost.interior.z });
    const inside = detectPortalTransition(portals, { activePortalId: roost.id, x: roost.interior.x, z: roost.interior.z });
    expect(inside?.direction).toBe("outside");
    expect(inside?.position).toEqual({ x: roost.exterior.x, z: roost.exterior.z });
    expect(portalTriggerRadius(roost, "exterior")).toBeGreaterThan(0.45);
    expect(detectPortalTransition(portals, { activePortalId: null, x: 40, z: 40 })).toBeNull();
  });
});

describe("v2.1 hoogtebewuste collision", () => {
  it("negeert vloer-, vloerkleed- en lage steencolliders voor het lopen en de camera", () => {
    const rug = { id: "rug", type: "box" as const, x: 0, z: 0, halfW: 1.2, halfD: 0.8, height: 0.04, tag: "rug", walkable: true };
    const floor = { id: "floor", type: "box" as const, x: 0, z: 0, halfW: 5, halfD: 5, height: 0.12, tag: "floor" };
    const lowStone = { id: "stone-step", type: "box" as const, x: 3, z: 0, halfW: 0.6, halfD: 0.6, height: 0.18, tag: "rock" };
    const tallStone = { id: "stone-bench", type: "box" as const, x: 6, z: 0, halfW: 0.8, halfD: 0.3, height: 0.9, tag: "rock" };
    const all = [rug, floor, lowStone, tallStone];
    expect(colliderBlocksMovement(rug)).toBe(false);
    expect(colliderBlocksMovement(floor)).toBe(false);
    expect(colliderBlocksMovement(lowStone)).toBe(false);
    expect(colliderBlocksMovement(tallStone)).toBe(true);
    expect(filterMovementColliders(all).map((collider) => collider.id)).toEqual(["stone-bench"]);
    expect(colliderDebugHeight(lowStone)).toBeCloseTo(0.18, 5);
    expect(colliderDebugHeight(tallStone, { eyeHeight: 1.86 })).toBeCloseTo(0.9, 5);
    const high = { id: "tower", type: "box" as const, x: 0, z: 0, halfW: 1, halfD: 1, height: 8 };
    expect(colliderDebugHeight(high, { eyeHeight: 1.86 })).toBeCloseTo(2.21, 5);

    const throughLow = moveCircleV21([lowStone], 0, 0, 6, 0, 0.34);
    expect(throughLow.x).toBeCloseTo(6, 5);
    const blocked = moveCircleV21([tallStone], 4, 0, 4, 0, 0.34);
    expect(blocked.x).toBeLessThan(6 - 0.8 - 0.3);
    expect(resolveCircleV21([rug, floor], 0, 0).collided).toBe(false);
    expect(resolveCircleV21([tallStone], 6, 0).collided).toBe(true);
  });

  it("laat de bezoeker glijden langs muren en door de deur blijven lopen", () => {
    const bundle = buildV21Collision(town, config, rooms);
    const roost = rooms.find((room) => room.building_id === "roost")!;
    const door = roost.door!;
    const world = { bounds: town.bounds, water: town.water, bridges: town.bridges, useTerrain: true };
    const wallX = door.x + door.width / 2 + 0.9;
    const slide = moveCircleV21(bundle.exterior, wallX, roost.outside_door.z - 0.8, 0.5, -1.2, 0.34, { world });
    expect(slide.collided).toBe(true);
    expect(Math.abs(slide.x - wallX)).toBeGreaterThan(0.05);
    // De deuropening ligt 0.95 m voor outside_door (world Z = outside_door.z - 0.95).
    const through = moveCircleV21(bundle.exterior, door.x, roost.outside_door.z, 0, -1.9, 0.34, { world });
    expect(through.z).toBeCloseTo(roost.outside_door.z - 1.9, 2);
  });
});

describe("v2.1 navigatiegraaf", () => {
  const bundle = buildV21Collision(town, config, rooms);

  it("levert contractgeldige nodes en edges met alle soorten", () => {
    expect(bundle.nav_nodes.length).toBeGreaterThan(40);
    expect(bundle.nav_edges.length).toBeGreaterThan(40);
    for (const node of bundle.nav_nodes) {
      expect(NavNodeSchema.safeParse(node).success, node.id).toBe(true);
    }
    for (const edge of bundle.nav_edges) {
      expect(NavEdgeSchema.safeParse(edge).success, `${edge.from}->${edge.to}`).toBe(true);
    }
    const kinds = new Set(bundle.nav_nodes.map((node) => node.kind));
    expect(kinds.has("outdoor_waypoint")).toBe(true);
    expect(kinds.has("building_entrance")).toBe(true);
    expect(kinds.has("door")).toBe(true);
    expect(kinds.has("indoor_waypoint")).toBe(true);
    expect(kinds.has("prop_interact")).toBe(true);
    const edgeKinds = new Set(bundle.nav_edges.map((edge) => edge.kind));
    expect(edgeKinds.has("outdoor_path")).toBe(true);
    expect(edgeKinds.has("doorway")).toBe(true);
    expect(edgeKinds.has("indoor_path")).toBe(true);
    expect(edgeKinds.has("prop_access")).toBe(true);
  });

  it("maakt elke prop-interactiespot bereikbaar vanaf de buiteningang", () => {
    const index = indexNavGraph({ nodes: bundle.nav_nodes, edges: bundle.nav_edges });
    for (const roomId of Object.keys(bundle.interior_rooms)) {
      const entrance = `entrance:${roomId}`;
      expect(index.byId.has(entrance), entrance).toBe(true);
      const props = bundle.nav_nodes.filter((node) => node.room_id === roomId && node.kind === "prop_interact");
      expect(props.length, roomId).toBeGreaterThanOrEqual(5);
      for (const prop of props) {
        const path = findNavPath(index, entrance, prop.id);
        expect(path.length, `${entrance} -> ${prop.id}`).toBeGreaterThanOrEqual(4);
        expect(path[path.length - 1]!.id).toBe(prop.id);
      }
    }
  });

  it("verbindt elke buiteningang met de buitenwereld en ondersteunt tweerichtingspaden", () => {
    const index = indexNavGraph({ nodes: bundle.nav_nodes, edges: bundle.nav_edges });
    const outsideNodes = bundle.nav_nodes.filter((node) => node.kind === "outdoor_waypoint");
    for (const roomId of Object.keys(bundle.interior_rooms)) {
      const entrance = `entrance:${roomId}`;
      const reachable = outsideNodes.some((node) => findNavPath(index, entrance, node.id).length > 0);
      expect(reachable, entrance).toBe(true);
    }
    const nearest = findNearestNavNode({ nodes: bundle.nav_nodes, edges: bundle.nav_edges }, 0, -30.4, {
      kind: "building_entrance",
    });
    expect(nearest?.id).toBe("entrance:roost");
  });

  it("houdt de buitenwereld-graaf gelijk aan de waypointgraph en is deterministisch", () => {
    const again = buildNavGraph(town, config, rooms);
    expect(again.nodes.map((node) => node.id)).toEqual(bundle.nav_nodes.map((node) => node.id));
    expect(again.edges).toEqual(bundle.nav_edges);
    for (const wp of town.waypoints) {
      expect(bundle.nav_nodes.some((node) => node.id === `wp:${wp.id}`), wp.id).toBe(true);
    }
  });
});
