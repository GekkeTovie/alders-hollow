import type { TownLayout, Vec3 } from "../types.js";
import {
  buildExteriorColliders,
  isCircleFree,
  isTerrainWalkable,
  moveCircle,
  resolveCircle,
  segmentIsFree,
  NavGrid,
  type Collider2D,
  type DoorTrigger,
  type ExteriorCollisionConfig,
  type MovementWorld,
  type ResolveResult,
} from "../collision.js";
import {
  buildRoomColliders,
  interiorDoorTrigger,
  type InteriorRoomDef,
} from "../interiors.js";
import {
  CANONICAL_ROOM_IDS,
  type CanonicalLocationId,
  type CanonicalRoomId,
} from "../v21/locations.js";
import type { DoorwayPortal, NavEdge, NavNode } from "../v21/world.js";

/**
 * Alder's Hollow v2.1 — global collision helpers on top of the existing 2D
 * collision primitives (`packages/shared/src/collision.ts`).
 *
 * - Canonical room/location mapping (with aliases for legacy config IDs).
 * - Height-aware movement: floor, rug and low stone colliders below the step
 *   height never block a walker whose camera sits at eye height.
 * - Doorway portals (exterior world point + interior room-local point).
 * - Waypoint / doorway / prop nav graph used by Alder and the visitor scene.
 *
 * Coordinates: exterior and outdoor nav positions are world X/Z metres.
 * Interior room positions (`room.entry_point`, `room.exit_trigger`, prop
 * interact points) are room-local X/Z metres, as used by the interior rigs.
 */

/** Character radius for Alder and roaming visitors (Bible section 5.4). */
export const V21_ACTOR_RADIUS = 0.34;

/** First-person camera eye height in metres. Raised slightly for v2.1. */
export const V21_CAMERA_EYE_HEIGHT = 1.86;

/** Colliders at or below this top height are floor/threshold steps, not walls. */
export const V21_STEP_OVER_HEIGHT = 0.22;

/** Legacy building IDs -> canonical v2.1 room IDs. */
export const ROOM_ID_ALIASES: Record<string, CanonicalRoomId> = {
  roost: "roost",
  atelier: "atelier",
  terminal: "terminal_cafe",
  terminal_cafe: "terminal_cafe",
  archive: "ruins_archive",
  ruins: "ruins_archive",
  ruins_archive: "ruins_archive",
  watchtower: "pendulum_chamber",
  pendulum_chamber: "pendulum_chamber",
  sound_corner: "sound_corner",
  museum_newsstand: "museum_newsstand",
};

/** Legacy location IDs -> canonical v2.1 location IDs (clear one-to-one cases). */
export const LOCATION_ID_ALIASES: Record<string, CanonicalLocationId> = {
  shrine: "offering_altar",
  payphone: "phone_booth",
  lookout: "the_edge",
  terminal: "terminal_cafe",
  archive: "ruins_archive",
  watchtower: "pendulum_chamber",
};

export function canonicalizeRoomId(value: string | null | undefined): CanonicalRoomId | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  const alias = ROOM_ID_ALIASES[key];
  if (alias) return alias;
  return (CANONICAL_ROOM_IDS as readonly string[]).includes(key) ? (key as CanonicalRoomId) : null;
}

export function canonicalizeLocationId(value: string): string {
  const key = value.trim().toLowerCase();
  return LOCATION_ID_ALIASES[key] ?? key;
}

/* ---------------------------- Height-aware movement --------------------------- */

export interface MovementColliderOptions {
  /** Camera eye height in metres (default V21_CAMERA_EYE_HEIGHT). */
  eyeHeight?: number;
  /** Colliders at or below this top height are floor/step and never block. */
  stepOverHeight?: number;
}

/** Pure decor: rugs, floor slabs, ground decals and walkable markers never block. */
export function isFloorOrGroundCollider(collider: Collider2D): boolean {
  if (collider.walkable === true) return true;
  const tag = String(collider.tag ?? "").toLowerCase();
  return tag === "floor" || tag === "ground" || tag === "rug" || tag === "carpet" || tag === "decal";
}

/** Top height of a collider; colliders without a height block like a person. */
export function colliderTopHeight(collider: Collider2D): number {
  const height = collider.height;
  return typeof height === "number" && Number.isFinite(height) && height > 0 ? height : 1.2;
}

/** Height-aware camera test: does this collider matter at the camera's eye height? */
export function colliderRelevantAtCamera(
  collider: Collider2D,
  options: MovementColliderOptions = {},
): boolean {
  if (isFloorOrGroundCollider(collider)) return false;
  if (collider.walkable) return false;
  const eyeHeight = options.eyeHeight ?? V21_CAMERA_EYE_HEIGHT;
  const step = options.stepOverHeight ?? V21_STEP_OVER_HEIGHT;
  const top = colliderTopHeight(collider);
  if (top <= step) return false;
  // A collider that tops out far below the eye line only matters as a foot obstacle.
  if (top < 0.35 && eyeHeight > 1.5) return false;
  return true;
}

/** True when the collider blocks walking (walls, furniture, tall stone, props). */
export function colliderBlocksMovement(
  collider: Collider2D,
  options: MovementColliderOptions = {},
): boolean {
  if (isFloorOrGroundCollider(collider)) return false;
  if (collider.walkable) return false;
  const step = options.stepOverHeight ?? V21_STEP_OVER_HEIGHT;
  const top = colliderTopHeight(collider);
  // Low floor/stone threshold colliders are stepped over, not walls.
  return top > step;
}

/** Active movement colliders after removing walkable, floor and low stone items. */
export function filterMovementColliders(
  colliders: Collider2D[],
  options: MovementColliderOptions = {},
): Collider2D[] {
  return colliders.filter((collider) => colliderBlocksMovement(collider, options));
}

/**
 * Debug height for a collider box: floor and low stone stay visible at their own
 * low height; tall colliders are drawn up to just above the camera eye line so
 * the debugger stays readable at eye height.
 */
export function colliderDebugHeight(
  collider: Collider2D,
  options: MovementColliderOptions = {},
): number {
  const eyeHeight = options.eyeHeight ?? V21_CAMERA_EYE_HEIGHT;
  const top = collider.height;
  if (typeof top === "number" && Number.isFinite(top) && top > 0) {
    if (top <= V21_STEP_OVER_HEIGHT) return Math.max(0.08, top);
    return Math.min(top, eyeHeight + 0.35);
  }
  return eyeHeight + 0.35;
}

/** Resolve a circle with height-aware collider filtering (no movement). */
export function resolveCircleV21(
  colliders: Collider2D[],
  x: number,
  z: number,
  radius = V21_ACTOR_RADIUS,
  options: MovementColliderOptions & { iterations?: number } = {},
): ResolveResult {
  return resolveCircle(filterMovementColliders(colliders, options), x, z, radius, options.iterations ?? 4);
}

/** Move a circle with wall-sliding and height-aware floor/stone filtering. */
export function moveCircleV21(
  colliders: Collider2D[],
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius = V21_ACTOR_RADIUS,
  options: MovementColliderOptions & { world?: MovementWorld } = {},
): ResolveResult {
  return moveCircle(
    filterMovementColliders(colliders, options),
    x,
    z,
    dx,
    dz,
    radius,
    options.world,
  );
}

/* ------------------------------ Canonical rooms ------------------------------ */

export interface CanonicalRoomBinding {
  building_id: string;
  room_id: CanonicalRoomId;
  location_id: string;
  room: InteriorRoomDef;
}

/** Map interior room configs onto the seven canonical v2.1 room IDs. */
export function bindCanonicalRooms(rooms: InteriorRoomDef[]): CanonicalRoomBinding[] {
  const byRoom = new Map<CanonicalRoomId, CanonicalRoomBinding>();
  for (const room of rooms) {
    const roomId = canonicalizeRoomId(room.building_id) ?? canonicalizeRoomId(room.location_id);
    if (!roomId) continue;
    const binding: CanonicalRoomBinding = {
      building_id: room.building_id,
      room_id: roomId,
      location_id: canonicalizeLocationId(room.location_id || room.building_id),
      room,
    };
    const existing = byRoom.get(roomId);
    // Prefer a config that already uses the canonical building_id/location_id.
    if (!existing || (room.building_id === roomId && existing.building_id !== roomId)) {
      byRoom.set(roomId, binding);
    }
  }
  const order = new Map<CanonicalRoomId, number>(CANONICAL_ROOM_IDS.map((id, index) => [id, index]));
  return [...byRoom.values()].sort(
    (a, b) => (order.get(a.room_id) ?? 99) - (order.get(b.room_id) ?? 99),
  );
}

/* -------------------------------- Portals ---------------------------------- */

function findExteriorBuilding(
  config: ExteriorCollisionConfig,
  binding: CanonicalRoomBinding,
): ExteriorCollisionConfig["buildings"][string] | undefined {
  const candidates = [
    binding.building_id,
    binding.room_id,
    binding.location_id,
    binding.room.location_id,
  ];
  for (const key of candidates) {
    if (key && config.buildings[key]) return config.buildings[key];
  }
  for (const building of Object.values(config.buildings)) {
    if (
      candidates.includes(building.building_id ?? "") ||
      candidates.includes(building.location_id) ||
      canonicalizeRoomId(building.building_id ?? building.location_id) === binding.room_id
    ) {
      return building;
    }
  }
  return undefined;
}

/** Build one doorway portal per bound canonical room. */
export function buildDoorwayPortals(
  town: Pick<TownLayout, "locations" | "waypoints">,
  config: ExteriorCollisionConfig,
  rooms: InteriorRoomDef[],
): DoorwayPortal[] {
  void town;
  const portals: DoorwayPortal[] = [];
  for (const binding of bindCanonicalRooms(rooms)) {
    const room = binding.room;
    const building = findExteriorBuilding(config, binding);
    const bounds = room.room_bounds;
    const door = room.door ?? {
      x: room.exit_trigger.x,
      z: bounds.maxZ,
      width: 1.7,
      height: 2.25,
    };
    const doorWidth = door.width ?? 1.7;
    const radius = Math.min(0.85, Math.max(0.45, doorWidth * 0.55));
    const exteriorZ =
      Number.isFinite(room.outside_door.z) && Math.abs(room.outside_door.z) > 1e-6
        ? room.outside_door.z
        : (building?.door?.z ?? 0) + 0.95;
    const exteriorX = Number.isFinite(room.outside_door.x) ? room.outside_door.x : (building?.door?.x ?? door.x);
    portals.push({
      id: `portal:${binding.room_id}`,
      building_id: binding.building_id,
      location_id: binding.location_id,
      room_id: binding.room_id,
      exterior: { x: exteriorX, z: exteriorZ, radius },
      interior: { x: room.exit_trigger.x, z: room.exit_trigger.z, radius: room.exit_trigger.radius },
      door: {
        x: door.x,
        z: door.z,
        width: doorWidth,
        height: door.height ?? 2.25,
      },
      wall_thickness: building?.wall_thickness ?? 0.35,
    });
  }
  return portals;
}

export function portalById(portals: DoorwayPortal[], id: string | null | undefined): DoorwayPortal | null {
  if (!id) return null;
  return portals.find((portal) => portal.id === id || portal.room_id === id || portal.building_id === id) ?? null;
}

export function portalAtPoint(
  portals: DoorwayPortal[],
  side: "exterior" | "interior",
  x: number,
  z: number,
  factor = 1,
): DoorwayPortal | null {
  for (const portal of portals) {
    const point = side === "exterior" ? portal.exterior : portal.interior;
    if (Math.hypot(point.x - x, point.z - z) <= point.radius * factor) return portal;
  }
  return null;
}

export interface PortalTransition {
  portal: DoorwayPortal;
  direction: "inside" | "outside";
  position: { x: number; z: number };
}

/**
 * Trigger radius for entering/exiting: the same factor the existing room
 * triggers use, so a visitor still walks through the door opening first.
 */
export function portalTriggerRadius(portal: DoorwayPortal, side: "exterior" | "interior"): number {
  const point = side === "exterior" ? portal.exterior : portal.interior;
  return Math.max(0.45, point.radius * 0.72);
}

/** Resolve which portal (if any) the walker currently triggers. */
export function detectPortalTransition(
  portals: DoorwayPortal[],
  state: { activePortalId?: string | null; x: number; z: number },
): PortalTransition | null {
  if (state.activePortalId) {
    const inside = portalById(portals, state.activePortalId);
    if (!inside) return null;
    const dist = Math.hypot(state.x - inside.interior.x, state.z - inside.interior.z);
    if (dist <= portalTriggerRadius(inside, "interior")) {
      return {
        portal: inside,
        direction: "outside",
        position: { x: inside.exterior.x, z: inside.exterior.z },
      };
    }
    return null;
  }
  const outside = portalAtPoint(portals, "exterior", state.x, state.z, 0.72);
  if (!outside) return null;
  return {
    portal: outside,
    direction: "inside",
    position: { x: outside.interior.x, z: outside.interior.z },
  };
}

/* ------------------------------ Navigation graph ----------------------------- */

export interface V21NavGraph {
  nodes: NavNode[];
  edges: NavEdge[];
}

function dist2(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

/** First free walkable spot around a point (rings from 0.25 m to 6 m). */
export function findFreeSpot(
  colliders: Collider2D[],
  world: MovementWorld,
  x: number,
  z: number,
  radius = V21_ACTOR_RADIUS,
): { x: number; z: number; free: boolean } {
  const active = filterMovementColliders(colliders);
  const isFree = (px: number, pz: number): boolean =>
    isTerrainWalkable(world, px, pz) && isCircleFree(active, px, pz, radius);
  if (isFree(x, z)) return { x, z, free: true };
  for (let ring = 1; ring <= 24; ring += 1) {
    const r = ring * 0.25;
    const steps = ring <= 8 ? 8 : 16;
    for (let i = 0; i < steps; i += 1) {
      const angle = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(angle) * r;
      const pz = z + Math.sin(angle) * r;
      if (isFree(px, pz)) return { x: px, z: pz, free: true };
    }
  }
  return { x, z, free: false };
}

export interface BuildNavGraphOptions {
  portals?: DoorwayPortal[];
  radius?: number;
}

/**
 * Build the indoor + outdoor navigation graph with the v2.1 contract kinds:
 * outdoor_waypoint, building_entrance, door, indoor_waypoint, prop_interact.
 */
export function buildNavGraph(
  town: Pick<TownLayout, "locations" | "waypoints" | "waypoint_graph" | "bounds" | "water" | "bridges">,
  config: ExteriorCollisionConfig,
  rooms: InteriorRoomDef[],
  options: BuildNavGraphOptions = {},
): V21NavGraph {
  const radius = Math.max(0.1, options.radius ?? V21_ACTOR_RADIUS);
  const portals = options.portals ?? buildDoorwayPortals(town, config, rooms);
  const bindings = bindCanonicalRooms(rooms);
  const exterior = buildExteriorColliders(town, config);
  const movementColliders = filterMovementColliders(exterior.colliders);
  const movementWorld: MovementWorld = {
    bounds: town.bounds,
    water: town.water,
    bridges: town.bridges,
    useTerrain: true,
  };
  const nodes: NavNode[] = [];
  const edges: NavEdge[] = [];
  const nodeIds = new Set<string>();
  const edgeKeys = new Set<string>();
  const nodeById = new Map<string, NavNode>();

  const addNode = (node: NavNode): NavNode => {
    const existing = nodeById.get(node.id);
    if (existing) return existing;
    nodeIds.add(node.id);
    nodes.push(node);
    nodeById.set(node.id, node);
    return node;
  };
  const addEdge = (from: string, to: string, kind: NavEdge["kind"], cost?: number): void => {
    if (from === to || !nodeIds.has(from) || !nodeIds.has(to)) return;
    const key = [from, to].sort().join("|");
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    const edge: NavEdge = { from, to, kind, bidirectional: true };
    if (cost !== undefined && Number.isFinite(cost) && cost > 0) edge.cost = Math.round(cost * 1000) / 1000;
    edges.push(edge);
  };

  /* Outdoor waypoints from town-layout. */
  const waypointIdMap = new Map<string, string>();
  for (const wp of town.waypoints) {
    const id = `wp:${wp.id}`;
    addNode({
      id,
      kind: "outdoor_waypoint",
      location_id: canonicalizeLocationId(wp.id),
      room_id: null,
      prop_id: null,
      position: { x: wp.position.x, y: 0, z: wp.position.z },
      label: wp.name_nl ?? wp.id,
      tags: wp.zone ? [wp.zone] : undefined,
    });
    waypointIdMap.set(wp.id, id);
  }
  for (const [fromRaw, neighbours] of Object.entries(town.waypoint_graph ?? {})) {
    const fromId = waypointIdMap.get(fromRaw);
    if (!fromId) continue;
    const fromNode = nodeById.get(fromId)!;
    for (const toRaw of neighbours) {
      const toId = waypointIdMap.get(toRaw);
      if (!toId) continue;
      const toNode = nodeById.get(toId)!;
      addEdge(
        fromId,
        toId,
        "outdoor_path",
        dist2(fromNode.position.x, fromNode.position.z, toNode.position.x, toNode.position.z),
      );
    }
  }

  /* Outdoor landmarks get one free spot node connected to their graph neighbours. */
  const bindingIds = new Set<string>();
  for (const binding of bindings) {
    bindingIds.add(binding.building_id);
    bindingIds.add(binding.room_id);
    bindingIds.add(binding.location_id);
  }
  for (const loc of town.locations) {
    const canonicalLoc = canonicalizeLocationId(loc.id);
    const canonicalRoom = canonicalizeRoomId(loc.id);
    const isEnterable =
      bindingIds.has(loc.id) || bindingIds.has(canonicalLoc) || (canonicalRoom !== null && bindingIds.has(canonicalRoom));
    if (isEnterable) continue;
    const spot = findFreeSpot(movementColliders, movementWorld, loc.position.x, loc.position.z, radius);
    const id = `place:${loc.id}`;
    addNode({
      id,
      kind: "outdoor_waypoint",
      location_id: canonicalLoc,
      room_id: null,
      prop_id: null,
      position: { x: spot.x, y: 0, z: spot.z },
      label: loc.name_nl ?? loc.id,
      tags: ["landmark"],
    });
    const neighbours = town.waypoint_graph?.[loc.id] ?? [];
    for (const neighbour of neighbours) {
      const targetId = waypointIdMap.get(neighbour);
      if (!targetId) continue;
      const target = nodeById.get(targetId)!;
      addEdge(id, targetId, "outdoor_path", dist2(spot.x, spot.z, target.position.x, target.position.z));
    }
    if (neighbours.length === 0) {
      let bestId: string | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const wp of town.waypoints) {
        const d = dist2(spot.x, spot.z, wp.position.x, wp.position.z);
        if (d < bestDist) {
          bestDist = d;
          bestId = waypointIdMap.get(wp.id) ?? null;
        }
      }
      if (bestId) addEdge(id, bestId, "outdoor_path", bestDist);
    }
  }

  /* Portals: entrance -> exterior door -> interior door -> room entry. */
  const bindingByRoom = new Map<CanonicalRoomId, CanonicalRoomBinding>(
    bindings.map((binding) => [binding.room_id, binding]),
  );
  for (const portal of portals) {
    const binding = bindingByRoom.get(portal.room_id);
    if (!binding) continue;
    const room = binding.room;
    const entranceId = `entrance:${portal.room_id}`;
    const outsideDoorId = `door:${portal.room_id}:outside`;
    const insideDoorId = `door:${portal.room_id}:inside`;
    const entryId = `room:${portal.room_id}:entry`;
    const outside = room.outside_door;
    addNode({
      id: entranceId,
      kind: "building_entrance",
      location_id: portal.location_id,
      room_id: null,
      prop_id: null,
      position: { x: outside.x, y: 0, z: outside.z },
      label: `Entrance ${portal.room_id}`,
      tags: ["entrance"],
    });
    addNode({
      id: outsideDoorId,
      kind: "door",
      location_id: portal.location_id,
      room_id: null,
      prop_id: null,
      position: { x: portal.exterior.x, y: 0, z: portal.exterior.z },
      label: `Door ${portal.room_id}`,
      tags: ["doorway", "exterior"],
    });
    addNode({
      id: insideDoorId,
      kind: "door",
      location_id: portal.location_id,
      room_id: portal.room_id,
      prop_id: null,
      position: { x: portal.interior.x, y: 0, z: portal.interior.z },
      label: `Door ${portal.room_id} inside`,
      tags: ["doorway", "interior"],
    });
    addNode({
      id: entryId,
      kind: "indoor_waypoint",
      location_id: portal.location_id,
      room_id: portal.room_id,
      prop_id: null,
      position: { x: room.entry_point.x, y: 0, z: room.entry_point.z },
      label: `Entry ${portal.room_id}`,
      tags: ["entry"],
    });
    addEdge(
      entranceId,
      outsideDoorId,
      "outdoor_path",
      dist2(outside.x, outside.z, portal.exterior.x, portal.exterior.z),
    );
    addEdge(outsideDoorId, insideDoorId, "doorway", 1.0);
    addEdge(
      insideDoorId,
      entryId,
      "indoor_path",
      dist2(portal.interior.x, portal.interior.z, room.entry_point.x, room.entry_point.z),
    );

    // Connect the entrance to the outdoor graph through a free route.
    const candidates = nodes
      .filter((node) => node.kind === "outdoor_waypoint")
      .map((node) => ({ node, d: dist2(outside.x, outside.z, node.position.x, node.position.z) }))
      .sort((a, b) => a.d - b.d || a.node.id.localeCompare(b.node.id));
    let linked = false;
    for (const candidate of candidates.slice(0, 24)) {
      if (
        segmentIsFree(
          movementColliders,
          outside.x,
          outside.z,
          candidate.node.position.x,
          candidate.node.position.z,
          radius,
          movementWorld,
        )
      ) {
        addEdge(entranceId, candidate.node.id, "outdoor_path", candidate.d);
        linked = true;
        break;
      }
    }
    if (!linked && candidates[0]) {
      addEdge(entranceId, candidates[0].node.id, "outdoor_path", candidates[0].d);
    }
  }

  /* Indoor graph per room: entry/door, prop interaction spots and auto waypoints. */
  for (const binding of bindings) {
    const roomId = binding.room_id;
    const room = binding.room;
    const locationId = binding.location_id;
    const roomColliders = buildRoomColliders(room);
    const grid = new NavGrid({
      bounds: room.room_bounds,
      colliders: roomColliders,
      radius: Math.min(0.3, radius),
      cell: 0.25,
    });
    const entryId = `room:${roomId}:entry`;
    const entryNode = nodeById.get(entryId);
    if (!entryNode) continue;
    const coreIds: string[] = [entryId];
    for (const prop of room.props) {
      const id = `prop:${roomId}:${prop.id}`;
      addNode({
        id,
        kind: "prop_interact",
        location_id: locationId,
        room_id: roomId,
        prop_id: prop.id,
        position: { x: prop.interact_point[0], y: prop.interact_point[1] ?? 0, z: prop.interact_point[2] },
        label: prop.name_nl ?? prop.name,
        tags: ["interact"],
      });
      coreIds.push(id);
    }
    const insideDoorId = `door:${roomId}:inside`;
    if (nodeIds.has(insideDoorId)) coreIds.push(insideDoorId);

    // Visible straight-line connections between core nodes.
    for (let i = 0; i < coreIds.length; i += 1) {
      for (let j = i + 1; j < coreIds.length; j += 1) {
        const a = nodeById.get(coreIds[i]!)!;
        const b = nodeById.get(coreIds[j]!)!;
        if (!segmentIsFree(roomColliders, a.position.x, a.position.z, b.position.x, b.position.z, 0.3)) continue;
        const involvesProp = a.kind === "prop_interact" || b.kind === "prop_interact";
        addEdge(
          a.id,
          b.id,
          involvesProp ? "prop_access" : "indoor_path",
          dist2(a.position.x, a.position.z, b.position.x, b.position.z),
        );
      }
    }

    // Connect any unreachable core node through the room NavGrid.
    let waypointCounter = 0;
    const reachableFromEntry = (): Set<string> => {
      const adjacency = new Map<string, string[]>();
      for (const edge of edges) {
        if (!nodeById.has(edge.from) || !nodeById.has(edge.to)) continue;
        adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), edge.to]);
        if (edge.bidirectional !== false) adjacency.set(edge.to, [...(adjacency.get(edge.to) ?? []), edge.from]);
      }
      const seen = new Set<string>([entryId]);
      const queue = [entryId];
      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const next of adjacency.get(current) ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          queue.push(next);
        }
      }
      return seen;
    };

    for (let pass = 0; pass < coreIds.length + 1; pass += 1) {
      const reachable = reachableFromEntry();
      const missing = coreIds.find((id) => !reachable.has(id));
      if (!missing) break;
      const target = nodeById.get(missing)!;
      const sources = [...reachable]
        .map((id) => nodeById.get(id))
        .filter((node): node is NavNode => Boolean(node) && node!.room_id === roomId)
        .sort(
          (a, b) =>
            dist2(a.position.x, a.position.z, target.position.x, target.position.z) -
            dist2(b.position.x, b.position.z, target.position.x, target.position.z),
        );
      const source = sources[0] ?? entryNode;
      const path = grid.findPath(
        { x: source.position.x, z: source.position.z },
        { x: target.position.x, z: target.position.z },
      );
      if (path.length < 2) {
        addEdge(source.id, target.id, target.kind === "prop_interact" ? "prop_access" : "indoor_path");
        continue;
      }
      let prevId = source.id;
      let prev = { x: source.position.x, z: source.position.z };
      for (let i = 1; i < path.length - 1; i += 1) {
        const point = path[i]!;
        if (dist2(prev.x, prev.z, point.x, point.z) < 0.05) continue;
        const id = `way:${roomId}:${waypointCounter}`;
        waypointCounter += 1;
        addNode({
          id,
          kind: "indoor_waypoint",
          location_id: locationId,
          room_id: roomId,
          prop_id: null,
          position: { x: point.x, y: 0, z: point.z },
          label: null,
          tags: ["auto"],
        });
        addEdge(prevId, id, "indoor_path", dist2(prev.x, prev.z, point.x, point.z));
        prevId = id;
        prev = { x: point.x, z: point.z };
      }
      addEdge(
        prevId,
        target.id,
        target.kind === "prop_interact" ? "prop_access" : "indoor_path",
        dist2(prev.x, prev.z, target.position.x, target.position.z),
      );
    }
  }

  return { nodes, edges };
}

export interface NavGraphIndex {
  nodes: NavNode[];
  edges: NavEdge[];
  byId: Map<string, NavNode>;
  adjacency: Map<string, { id: string; cost: number }[]>;
}

export function indexNavGraph(graph: V21NavGraph): NavGraphIndex {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, { id: string; cost: number }[]>();
  for (const edge of graph.edges) {
    const fromNode = byId.get(edge.from);
    const toNode = byId.get(edge.to);
    if (!fromNode || !toNode) continue;
    const direct =
      edge.kind === "doorway"
        ? (edge.cost ?? 1)
        : (edge.cost ?? Math.hypot(fromNode.position.x - toNode.position.x, fromNode.position.z - toNode.position.z));
    adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), { id: edge.to, cost: direct }]);
    if (edge.bidirectional !== false) {
      adjacency.set(edge.to, [...(adjacency.get(edge.to) ?? []), { id: edge.from, cost: direct }]);
    }
  }
  return { nodes: graph.nodes, edges: graph.edges, byId, adjacency };
}

/** Nearest nav node to a point, optionally filtered by room or kind. */
export function findNearestNavNode(
  graph: V21NavGraph,
  x: number,
  z: number,
  filter: Partial<Pick<NavNode, "kind" | "room_id" | "location_id" | "prop_id">> = {},
): NavNode | null {
  let best: NavNode | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const node of graph.nodes) {
    if (filter.kind !== undefined && node.kind !== filter.kind) continue;
    if (filter.room_id !== undefined && node.room_id !== filter.room_id) continue;
    if (filter.location_id !== undefined && node.location_id !== filter.location_id) continue;
    if (filter.prop_id !== undefined && node.prop_id !== filter.prop_id) continue;
    const d = Math.hypot(node.position.x - x, node.position.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

/** Shortest path over the v2.1 nav graph (Dijkstra); returns nodes including ends. */
export function findNavPath(
  graph: V21NavGraph | NavGraphIndex,
  fromId: string,
  toId: string,
): NavNode[] {
  const index = "adjacency" in graph ? graph : indexNavGraph(graph);
  if (!index.byId.has(fromId) || !index.byId.has(toId)) return [];
  if (fromId === toId) return [index.byId.get(fromId)!];
  const dist = new Map<string, number>([[fromId, 0]]);
  const prev = new Map<string, string>();
  const visited = new Set<string>();
  while (visited.size < index.byId.size) {
    let current: string | null = null;
    let currentDist = Number.POSITIVE_INFINITY;
    for (const [id, d] of dist) {
      if (visited.has(id) || d >= currentDist) continue;
      current = id;
      currentDist = d;
    }
    if (!current) break;
    if (current === toId) break;
    visited.add(current);
    for (const neighbour of index.adjacency.get(current) ?? []) {
      if (visited.has(neighbour.id)) continue;
      const next = currentDist + neighbour.cost;
      if (next < (dist.get(neighbour.id) ?? Number.POSITIVE_INFINITY)) {
        dist.set(neighbour.id, next);
        prev.set(neighbour.id, current);
      }
    }
  }
  if (!dist.has(toId)) return [];
  const path: string[] = [toId];
  let cursor = toId;
  while (cursor !== fromId) {
    const parent = prev.get(cursor);
    if (!parent) return [];
    path.push(parent);
    cursor = parent;
  }
  path.reverse();
  return path.map((id) => index.byId.get(id)!);
}

/** Full v2.1 collision bundle matching WorldLayoutResponse.colliders. */
export interface V21CollisionBundle {
  exterior: Collider2D[];
  exterior_triggers: DoorTrigger[];
  interior_rooms: Record<
    string,
    { room_id: CanonicalRoomId; colliders: Collider2D[]; door_triggers: DoorTrigger[] }
  >;
  portals: DoorwayPortal[];
  nav_nodes: NavNode[];
  nav_edges: NavEdge[];
}

export function buildV21Collision(
  town: Pick<TownLayout, "locations" | "waypoints" | "waypoint_graph" | "bounds" | "water" | "bridges">,
  config: ExteriorCollisionConfig,
  rooms: InteriorRoomDef[],
): V21CollisionBundle {
  const exterior = buildExteriorColliders(town, config);
  const portals = buildDoorwayPortals(town, config, rooms);
  const nav = buildNavGraph(town, config, rooms, { portals });
  const interior_rooms: V21CollisionBundle["interior_rooms"] = {};
  for (const binding of bindCanonicalRooms(rooms)) {
    const room = binding.room;
    const triggers: DoorTrigger[] = [interiorDoorTrigger(room)];
    const outside = exterior.triggers.find(
      (trigger) => trigger.building_id === binding.building_id || trigger.building_id === binding.room_id,
    );
    if (outside) triggers.push(outside);
    interior_rooms[binding.room_id] = {
      room_id: binding.room_id,
      colliders: buildRoomColliders(room),
      door_triggers: triggers,
    };
  }
  return {
    exterior: exterior.colliders,
    exterior_triggers: exterior.triggers,
    interior_rooms,
    portals,
    nav_nodes: nav.nodes,
    nav_edges: nav.edges,
  };
}

export type { Vec3 };
