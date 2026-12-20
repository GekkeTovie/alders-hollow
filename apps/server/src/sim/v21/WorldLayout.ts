import fs from "node:fs";
import path from "node:path";
import {
  DoorwayPortalSchema,
  NavEdgeSchema,
  NavNodeSchema,
  TrellisManifestEntrySchema,
  applyTrellisPlacements,
  buildExteriorColliders,
  buildRoomColliders,
  interiorDoorTrigger,
  parseInteriorRoom,
  parseTrellisPlacements,
  type Collider2D,
  type DoorTrigger,
  type ExteriorCollisionConfig,
  type InteriorRoomDef,
  type NavEdge,
  type NavNode,
  type TownLayout,
  type TrellisManifestEntry,
  type WorldLayoutColliders,
  type WorldLayoutResponse,
} from "@alders-hollow/shared";
import type { AppConfig } from "../../config";
import { canonicalLocationId, canonicalRoomId } from "./db";

export type WorldLayoutPayload = Omit<WorldLayoutResponse, "v" | "at">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJsonFile(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function clampRadius(value: number, min = 0.3, max = 3.5): number {
  if (!Number.isFinite(value)) return 0.75;
  return Math.min(max, Math.max(min, value));
}

function loadInteriors(configDir: string): InteriorRoomDef[] {
  const dir = path.join(configDir, "interiors");
  if (!fs.existsSync(dir)) return [];
  const rawPlacements = readJsonFile(path.join(configDir, "trellis-placements.json"));
  const placements = rawPlacements ? parseTrellisPlacements(rawPlacements) : [];
  const out: InteriorRoomDef[] = [];
  try {
    const files = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort();
    for (const file of files) {
      const raw = readJsonFile(path.join(dir, file));
      if (!isRecord(raw) || raw.has_interior === false) continue;
      try {
        out.push(parseInteriorRoom(applyTrellisPlacements(parseInteriorRoom(raw), placements)));
      } catch {
        // Ongeldige interieurdefinitie overslaan; bestaande runtime blijft leidend.
      }
    }
  } catch {
    return [];
  }
  return out;
}

function loadExteriorConfig(configDir: string): ExteriorCollisionConfig {
  const raw = readJsonFile(path.join(configDir, "collision-world.json"));
  if (isRecord(raw) && isRecord(raw.buildings) && Array.isArray(raw.obstacles)) {
    return raw as unknown as ExteriorCollisionConfig;
  }
  return { version: 1, buildings: {}, obstacles: [] };
}

/** Leest alleen een lokale, door de server beheerde manifest; nooit apps/web/public/assets/trellis. */
function loadTrellisManifest(configDir: string): TrellisManifestEntry[] {
  const raw = readJsonFile(path.join(configDir, "trellis-manifest.json"));
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.entries) ? raw.entries : [];
  const out: TrellisManifestEntry[] = [];
  for (const entry of list) {
    const parsed = TrellisManifestEntrySchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

function nearestLocationId(town: TownLayout, x: number, z: number): string {
  let best = town.locations[0]?.id ?? town.spawn_location;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const loc of town.locations) {
    const dist = Math.hypot(loc.position.x - x, loc.position.z - z);
    if (dist < bestDist) {
      bestDist = dist;
      best = loc.id;
    }
  }
  return canonicalLocationId(best);
}

function buildNav(
  town: TownLayout,
  rooms: InteriorRoomDef[],
  portals: Map<string, { exteriorX: number; exteriorZ: number }>,
): { nav_nodes: NavNode[]; nav_edges: NavEdge[] } {
  const nodes: NavNode[] = [];
  const edges: NavEdge[] = [];
  const nodeIds = new Set<string>();
  const edgeKeys = new Set<string>();

  const addNode = (candidate: Record<string, unknown>): void => {
    const parsed = NavNodeSchema.safeParse(candidate);
    if (!parsed.success) return;
    if (nodeIds.has(parsed.data.id)) return;
    nodeIds.add(parsed.data.id);
    nodes.push(parsed.data);
  };
  const addEdge = (candidate: Record<string, unknown>): void => {
    const parsed = NavEdgeSchema.safeParse(candidate);
    if (!parsed.success) return;
    const e = parsed.data;
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to) || e.from === e.to) return;
    const key = `${[e.from, e.to].sort().join("|")}|${e.kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push(e);
  };

  // Outdoor waypoints uit town-layout (ruwe waypoint-id's blijven bruikbaar voor waypoint_graph).
  const waypointNodeId = new Map<string, string>();
  for (const wp of town.waypoints ?? []) {
    const rawId = String(wp.id);
    const id = `wp:${rawId}`;
    waypointNodeId.set(rawId, id);
    addNode({
      id,
      kind: "outdoor_waypoint",
      location_id: nearestLocationId(town, wp.position.x, wp.position.z),
      room_id: null,
      prop_id: null,
      position: { x: wp.position.x, y: wp.position.y ?? 0, z: wp.position.z },
      label: wp.name_nl ?? null,
      ...(wp.zone ? { tags: [String(wp.zone)] } : {}),
    });
  }

  // Waypoint-graaf als outdoor_path edges (bidirectioneel, gededupliceerd).
  const graph = isRecord(town.waypoint_graph) ? town.waypoint_graph : {};
  for (const [fromRaw, neighbors] of Object.entries(graph)) {
    if (!Array.isArray(neighbors)) continue;
    const from = waypointNodeId.get(fromRaw);
    if (!from) continue;
    for (const toRaw of neighbors) {
      if (typeof toRaw !== "string") continue;
      const to = waypointNodeId.get(toRaw);
      if (!to) continue;
      addEdge({ from, to, kind: "outdoor_path", bidirectional: true });
    }
  }

  // Gebouwdeuren, binneningangen en prop-interactiepunten per kamer.
  for (const room of rooms) {
    const roomId = canonicalRoomId(room.building_id) ?? canonicalRoomId(room.location_id);
    if (!roomId) continue;
    const locationId = canonicalLocationId(room.location_id);
    const portal = portals.get(roomId);
    const outsideX = portal?.exteriorX ?? room.outside_door.x;
    const outsideZ = portal?.exteriorZ ?? room.outside_door.z;
    const entranceId = `entrance:${roomId}`;
    const doorId = `door:${roomId}`;
    const entryId = `entry:${roomId}`;

    addNode({
      id: entranceId,
      kind: "building_entrance",
      location_id: locationId,
      room_id: roomId,
      prop_id: null,
      position: { x: outsideX, y: 0, z: outsideZ },
      label: room.name_nl,
    });
    addNode({
      id: doorId,
      kind: "door",
      location_id: locationId,
      room_id: roomId,
      prop_id: null,
      position: {
        x: room.exit_point?.x ?? room.exit_trigger.x,
        y: 0,
        z: room.exit_point?.z ?? room.exit_trigger.z,
      },
      label: "Door",
    });
    addNode({
      id: entryId,
      kind: "indoor_waypoint",
      location_id: locationId,
      room_id: roomId,
      prop_id: null,
      position: { x: room.entry_point.x, y: room.entry_point.y ?? 0, z: room.entry_point.z },
      label: "Entry",
    });
    addEdge({ from: entranceId, to: doorId, kind: "doorway", bidirectional: true });
    addEdge({ from: doorId, to: entryId, kind: "indoor_path", bidirectional: true });

    for (const prop of room.props) {
      const propNodeId = `prop:${roomId}:${prop.id}`;
      addNode({
        id: propNodeId,
        kind: "prop_interact",
        location_id: locationId,
        room_id: roomId,
        prop_id: prop.id,
        position: { x: prop.interact_point[0], y: prop.interact_point[1] ?? 0, z: prop.interact_point[2] },
        label: prop.name_nl ?? prop.name,
      });
      addEdge({ from: entryId, to: propNodeId, kind: "prop_access", bidirectional: true });
    }

    // Dichtstbijzijnde buiten-waypoint (of de locatie-waypoint) verbinden met de deur.
    const preferred = waypointNodeId.get(room.location_id);
    let nearest: { id: string; dist: number } | null = preferred ? { id: preferred, dist: 0 } : null;
    if (!nearest) {
      for (const wp of town.waypoints ?? []) {
        const node = waypointNodeId.get(String(wp.id));
        if (!node) continue;
        const dist = Math.hypot(wp.position.x - outsideX, wp.position.z - outsideZ);
        if (!nearest || dist < nearest.dist) nearest = { id: node, dist };
      }
    }
    if (nearest) addEdge({ from: nearest.id, to: entranceId, kind: "outdoor_path", bidirectional: true });
  }

  return { nav_nodes: nodes, nav_edges: edges };
}

/**
 * Bouwt het volledige WorldLayoutResponse-deel uit config, interieurs en de
 * gedeelde collision-helpers. Bevat geen runtime state en raakt de TRELLIS-batch
 * in apps/web/public/assets/trellis nooit aan.
 */
export function buildWorldLayout(config: AppConfig): WorldLayoutPayload {
  const configDir = path.join(config.rootDir, "apps", "server", "config");
  const town = config.town;
  const rooms = loadInteriors(configDir);
  const exteriorConfig = loadExteriorConfig(configDir);
  const exterior = buildExteriorColliders(town, exteriorConfig);

  const exteriorTriggerByBuilding = new Map<string, DoorTrigger>();
  for (const trigger of exterior.triggers) {
    if (!trigger.inside) exteriorTriggerByBuilding.set(trigger.building_id, trigger);
  }

  const portals: WorldLayoutPayload["colliders"]["portals"] = [];
  const portalPositions = new Map<string, { exteriorX: number; exteriorZ: number }>();

  for (const room of rooms) {
    const roomId = canonicalRoomId(room.building_id) ?? canonicalRoomId(room.location_id);
    if (!roomId) continue;
    const buildingEntry =
      Object.entries(exteriorConfig.buildings).find(
        ([key, def]) =>
          key === room.building_id ||
          def.building_id === room.building_id ||
          def.location_id === room.location_id,
      ) ?? null;
    const buildingDef = buildingEntry?.[1] ?? null;
    const extTrigger =
      exteriorTriggerByBuilding.get(room.building_id) ??
      (buildingEntry ? exteriorTriggerByBuilding.get(buildingDef?.building_id ?? buildingEntry[0]) : undefined) ??
      null;
    const exteriorX = Number.isFinite(room.outside_door.x)
      ? room.outside_door.x
      : (extTrigger?.x ?? room.exit_trigger.x);
    const exteriorZ = Number.isFinite(room.outside_door.z)
      ? room.outside_door.z
      : (extTrigger?.z ?? room.room_bounds.maxZ + 0.95);
    portalPositions.set(roomId, { exteriorX, exteriorZ });
    const door = room.door ?? { x: room.exit_trigger.x, z: room.room_bounds.maxZ, width: 1.7 };
    const candidate = {
      id: `portal:${roomId}`,
      building_id: room.building_id,
      location_id: canonicalLocationId(room.location_id),
      room_id: roomId,
      exterior: {
        x: exteriorX,
        z: exteriorZ,
        radius: clampRadius(extTrigger?.radius ?? Math.min(0.85, Math.max(0.45, door.width * 0.5))),
      },
      interior: {
        x: room.exit_point?.x ?? room.exit_trigger.x,
        z: room.exit_point?.z ?? room.exit_trigger.z,
        radius: clampRadius(room.exit_trigger.radius),
      },
      door: {
        x: door.x,
        z: door.z,
        width: Math.max(0.5, door.width),
        ...(door.height ? { height: door.height } : {}),
      },
      wall_thickness: buildingDef?.wall_thickness ?? 0.35,
    };
    const parsed = DoorwayPortalSchema.safeParse(candidate);
    if (parsed.success) portals.push(parsed.data);
  }

  const interiorRooms: WorldLayoutColliders["interior_rooms"] = {};
  for (const room of rooms) {
    const roomId = canonicalRoomId(room.building_id) ?? canonicalRoomId(room.location_id) ?? room.building_id;
    const triggers: DoorTrigger[] = [interiorDoorTrigger(room)];
    const ext = exteriorTriggerByBuilding.get(room.building_id);
    if (ext) triggers.push(ext);
    interiorRooms[roomId] = {
      room_id: roomId,
      colliders: buildRoomColliders(room),
      door_triggers: triggers,
    };
  }

  const nav = buildNav(town, rooms, portalPositions);

  return {
    layout: town,
    interiors: rooms,
    trellis_manifest: loadTrellisManifest(configDir),
    colliders: {
      exterior_config: exteriorConfig,
      exterior: exterior.colliders,
      interior_rooms: interiorRooms,
      portals,
      nav_nodes: nav.nav_nodes,
      nav_edges: nav.nav_edges,
    },
  };
}

/** Alleen voor tests/diagnose: lege fallback-colliderlijst. */
export function emptyExteriorColliders(): Collider2D[] {
  return [];
}
