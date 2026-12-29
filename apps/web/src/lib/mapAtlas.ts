import type { WorldPropRecord } from "@alders-hollow/shared";

/**
 * Pure view-model helpers for /map. Everything here is derived from the real
 * /api/v1/world/layout response: locations, waypoints (POIs), interiors
 * (buildings/rooms), zones, water and bridges. No invented places.
 */

export interface PlaceAction {
  id?: string;
  label?: string;
  duration_sec?: number;
}

export interface PlaceLite {
  id: string;
  name_nl?: string;
  name?: string;
  description_nl?: string;
  description?: string;
  position: { x: number; z: number };
  zone?: string | null;
  prop_style?: string;
  waypoints?: string[];
  lanterns?: unknown[];
  actions?: PlaceAction[];
}

export interface WaypointLite {
  id: string;
  name_nl?: string;
  name?: string;
  position: { x: number; z: number };
  kind?: string;
  lantern?: boolean;
  zone?: string | null;
}

export interface ZoneLite {
  id: string;
  name_nl?: string;
  name?: string;
  description_nl?: string;
  description?: string;
  unlocked?: boolean;
  future_interest?: string | null;
  center?: { x: number; z: number };
  radius?: number;
}

export interface BoundsLite {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface LayoutLite {
  bounds: BoundsLite;
  locations: PlaceLite[];
  zones?: ZoneLite[];
  waypoints?: WaypointLite[];
  bridges?: Array<{ id?: string; x1: number; z1: number; x2: number; z2: number; width?: number }>;
  water?: Array<{ id?: string; x: number; z: number; rx: number; rz: number }>;
}

export interface RoomProp {
  id?: string;
  name?: string;
  name_nl?: string;
  interactions?: Array<{ action?: string; label?: string }>;
}

export interface RoomLite {
  building_id: string;
  location_id?: string;
  name_nl?: string;
  has_interior?: boolean;
  room_bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  wall_height?: number;
  entry_point?: { x: number; y?: number; z: number };
  outside_door?: { x: number; y?: number; z: number };
  props?: unknown[];
  lights?: unknown[];
  decor?: unknown[];
}

export interface AtlasData {
  layout: LayoutLite;
  interiors: RoomLite[];
}

export type PoiKind =
  | "junction"
  | "bridge"
  | "steps"
  | "gate"
  | "crossing"
  | "base"
  | "top"
  | "inner"
  | "zone_gate"
  | "waypoint";

const POI_KIND_LABELS: Record<string, string> = {
  junction: "Junction",
  bridge: "Bridge",
  steps: "Steps",
  gate: "Grove gate",
  crossing: "Path crossing",
  base: "Tower base",
  top: "Tower path",
  inner: "Grove heart",
  zone_gate: "Zone gate",
};

export interface PoiMarker {
  id: string;
  name: string;
  kind: PoiKind;
  kindLabel: string;
  zone: string | null;
  lantern: boolean;
  left: number;
  top: number;
  x: number;
  z: number;
}

export interface BuildingMarker {
  id: string;
  name: string;
  placeId: string;
  left: number;
  top: number;
  propCount: number;
  lightCount: number;
  wallHeight: number | null;
  roomWidth: number | null;
  roomDepth: number | null;
  roomLabel: string;
}

export interface CalloutData {
  placeId: string;
  name: string;
  zoneName: string;
  zoneId: string | null;
  zoneUnlocked: boolean | null;
  description: string;
  left: number;
  top: number;
  calloutLeft: number;
  calloutTop: number;
  anchorX: number;
  anchorY: number;
  isInterior: boolean;
  roomLabel: string;
  propCount: number;
  lightCount: number;
  wallHeight: number | null;
  roomSize: string | null;
  actions: string[];
  nearbyPois: PoiMarker[];
}

export interface AtlasSummary {
  places: number;
  interiors: number;
  waypoints: number;
  lanternPois: number;
  zones: number;
  lockedZones: number;
  bridges: number;
  water: number;
}

export function clampPercent(value: number): number {
  return Math.max(1.5, Math.min(98.5, value));
}

export function projectToPercent(bounds: BoundsLite, x: number, z: number): { left: number; top: number } {
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
  const safeX = Number.isFinite(x) ? x : bounds.minX;
  const safeZ = Number.isFinite(z) ? z : bounds.minZ;
  return {
    left: clampPercent(((safeX - bounds.minX) / spanX) * 100),
    top: clampPercent(((safeZ - bounds.minZ) / spanZ) * 100),
  };
}

export function cleanCoordinate(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(1) : "—";
}

export function placeName(place: Pick<PlaceLite, "id" | "name_nl" | "name">): string {
  const name = place.name_nl ?? place.name;
  return typeof name === "string" && name.trim() ? name.trim() : place.id.replace(/[_-]+/g, " ");
}

export function placeDescription(place: Pick<PlaceLite, "description_nl" | "description">): string {
  return (place.description_nl ?? place.description ?? "").trim();
}

export function zoneName(zones: ZoneLite[], zoneId: string | null | undefined): string {
  if (!zoneId) return "Uncharted ground";
  const zone = zones.find((item) => item.id === zoneId);
  const name = zone?.name_nl ?? zone?.name;
  if (typeof name === "string" && name.trim()) return name.trim();
  return zoneId.replace(/[_-]+/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function zoneUnlocked(zones: ZoneLite[], zoneId: string | null | undefined): boolean | null {
  if (!zoneId) return null;
  const zone = zones.find((item) => item.id === zoneId);
  if (!zone || typeof zone.unlocked !== "boolean") return null;
  return zone.unlocked;
}

export function poiKindLabel(kind: string | undefined): { kind: PoiKind; label: string } {
  const key = (kind ?? "waypoint").trim().toLowerCase();
  if (POI_KIND_LABELS[key]) return { kind: key as PoiKind, label: POI_KIND_LABELS[key] };
  return {
    kind: "waypoint",
    label: key.replace(/[_-]+/g, " ").replace(/^\w/, (char) => char.toUpperCase()),
  };
}

/** Real POIs: the surveyed waypoints, including bridges, steps, gates and lantern posts. */
export function buildPois(layout: LayoutLite): PoiMarker[] {
  const waypoints = Array.isArray(layout.waypoints) ? layout.waypoints : [];
  return waypoints
    .filter((waypoint) => waypoint && typeof waypoint.id === "string")
    .map((waypoint) => {
      const point = projectToPercent(layout.bounds, waypoint.position?.x ?? 0, waypoint.position?.z ?? 0);
      const { kind, label } = poiKindLabel(waypoint.kind);
      const name = (waypoint.name_nl ?? waypoint.name ?? waypoint.id).toString().trim() || waypoint.id;
      return {
        id: waypoint.id,
        name,
        kind,
        kindLabel: label,
        zone: waypoint.zone ?? null,
        lantern: Boolean(waypoint.lantern),
        left: point.left,
        top: point.top,
        x: waypoint.position?.x ?? 0,
        z: waypoint.position?.z ?? 0,
      };
    });
}

/** Real buildings: every interior room from the layout, pinned at its outside location. */
export function buildBuildings(layout: LayoutLite, interiors: RoomLite[]): BuildingMarker[] {
  const locations = Array.isArray(layout.locations) ? layout.locations : [];
  return (Array.isArray(interiors) ? interiors : [])
    .filter((room) => room && typeof room.building_id === "string")
    .map((room) => {
      const place =
        locations.find((item) => item.id === room.building_id) ??
        locations.find((item) => item.id === room.location_id) ??
        null;
      const outsideX = room.outside_door?.x ?? place?.position?.x ?? 0;
      const outsideZ = room.outside_door?.z ?? place?.position?.z ?? 0;
      const point = projectToPercent(layout.bounds, outsideX, outsideZ);
      const bounds = room.room_bounds;
      return {
        id: room.building_id,
        name: (room.name_nl ?? place?.name_nl ?? place?.name ?? room.building_id).toString().trim(),
        placeId: place?.id ?? room.location_id ?? room.building_id,
        left: point.left,
        top: point.top,
        propCount: Array.isArray(room.props) ? room.props.length : 0,
        lightCount: Array.isArray(room.lights) ? room.lights.length : 0,
        wallHeight: typeof room.wall_height === "number" ? room.wall_height : null,
        roomWidth:
          bounds && Number.isFinite(bounds.maxX - bounds.minX) ? Number((bounds.maxX - bounds.minX).toFixed(1)) : null,
        roomDepth:
          bounds && Number.isFinite(bounds.maxZ - bounds.minZ) ? Number((bounds.maxZ - bounds.minZ).toFixed(1)) : null,
        roomLabel: room.name_nl ?? placeName(place ?? { id: room.building_id, name_nl: undefined }),
      };
    });
}

function nearestPois(place: PlaceLite, pois: PoiMarker[], limit = 4): PoiMarker[] {
  const linked = new Set(Array.isArray(place.waypoints) ? place.waypoints : []);
  const pinned = pois.filter((poi) => linked.has(poi.id));
  if (pinned.length > 0) return pinned;
  const x = place.position?.x ?? 0;
  const z = place.position?.z ?? 0;
  return [...pois]
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
    .slice(0, limit);
}

/** Build the callout for the selected place, including the leader-line anchor. */
export function buildCallout(
  layout: LayoutLite,
  interiors: RoomLite[],
  placeId: string | null,
  zones: ZoneLite[],
): CalloutData | null {
  if (!placeId) return null;
  const locations = Array.isArray(layout.locations) ? layout.locations : [];
  const place = locations.find((item) => item.id === placeId);
  if (!place) return null;
  const room =
    (Array.isArray(interiors) ? interiors : []).find(
      (item) => item.building_id === place.id || item.location_id === place.id,
    ) ?? null;
  const point = projectToPercent(layout.bounds, place.position?.x ?? 0, place.position?.z ?? 0);
  const pois = buildPois(layout);
  const calloutLeft = point.left > 54 ? Math.max(2, point.left - 31) : Math.min(67, point.left + 6);
  const calloutTop = Math.max(4, Math.min(70, point.top - 16));
  return {
    placeId: place.id,
    name: placeName(place),
    zoneName: zoneName(zones, place.zone),
    zoneId: place.zone ?? null,
    zoneUnlocked: zoneUnlocked(zones, place.zone),
    description: placeDescription(place),
    left: point.left,
    top: point.top,
    calloutLeft,
    calloutTop,
    anchorX: point.left < calloutLeft ? calloutLeft : calloutLeft + 31,
    anchorY: calloutTop + 8,
    isInterior: Boolean(room),
    roomLabel: room ? (room.name_nl ?? `${placeName(place)} interior`) : "Open ground",
    propCount: room && Array.isArray(room.props) ? room.props.length : 0,
    lightCount: room && Array.isArray(room.lights) ? room.lights.length : 0,
    wallHeight: room && typeof room.wall_height === "number" ? room.wall_height : null,
    roomSize:
      room?.room_bounds &&
      Number.isFinite(room.room_bounds.maxX - room.room_bounds.minX) &&
      Number.isFinite(room.room_bounds.maxZ - room.room_bounds.minZ)
        ? `${(room.room_bounds.maxX - room.room_bounds.minX).toFixed(1)} × ${(room.room_bounds.maxZ - room.room_bounds.minZ).toFixed(1)} m`
        : null,
    actions: (Array.isArray(place.actions) ? place.actions : [])
      .map((action) => (action?.label ?? "").trim())
      .filter(Boolean)
      .slice(0, 4),
    nearbyPois: nearestPois(place, pois),
  };
}

export function buildSummary(layout: LayoutLite, interiors: RoomLite[]): AtlasSummary {
  const locations = Array.isArray(layout.locations) ? layout.locations : [];
  const pois = buildPois(layout);
  const zones = Array.isArray(layout.zones) ? layout.zones : [];
  return {
    places: locations.length,
    interiors: (Array.isArray(interiors) ? interiors : []).filter((room) => room && room.building_id).length,
    waypoints: pois.length,
    lanternPois: pois.filter((poi) => poi.lantern).length,
    zones: zones.length,
    lockedZones: zones.filter((zone) => zone.unlocked === false).length,
    bridges: Array.isArray(layout.bridges) ? layout.bridges.length : 0,
    water: Array.isArray(layout.water) ? layout.water.length : 0,
  };
}

export function groupPoisByKind(pois: PoiMarker[]): Array<{ kind: PoiKind; label: string; count: number }> {
  const map = new Map<PoiKind, { kind: PoiKind; label: string; count: number }>();
  for (const poi of pois) {
    const existing = map.get(poi.kind);
    if (existing) existing.count += 1;
    else map.set(poi.kind, { kind: poi.kind, label: poi.kindLabel, count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/* --------------------- Live world_props_state overlays ------------------- */

export type PropKind = WorldPropRecord["kind"];

const PROP_KIND_LABELS: Record<PropKind, string> = {
  door: "Door",
  cabinet: "Cabinet",
  shard: "Glass shard",
  water: "Pond water",
  storage: "Storage",
  item: "Movable item",
  hat: "Hat",
  letter_board: "Letter board",
  workbench: "Workbench",
  nest: "Nest",
  gift: "Nest gift",
  pot: "Nest pot",
  notebook: "Notebook",
  care: "Alder's care",
  trough: "Feed trough",
};

export interface PropMarker {
  id: string;
  name: string;
  kind: PropKind;
  kindLabel: string;
  zoneId: string | null;
  zoneName: string;
  locationId: string | null;
  buildingId: string | null;
  locked: boolean;
  left: number;
  top: number;
  detail: string;
  updated_at: string;
  updated_by: string;
}

export interface ZoneOverlay {
  id: string;
  name: string;
  unlocked: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
}

export function propKindLabel(kind: string | undefined): string {
  return PROP_KIND_LABELS[(kind ?? "door") as PropKind] ?? "Prop";
}

/** Human-readable state straight from world_props_state (no invented values). */
export function describePropState(prop: Pick<WorldPropRecord, "kind" | "state">): string {
  const state = prop.state ?? {};
  const parts: string[] = [];
  if (typeof state.open === "boolean") parts.push(state.open ? "Open" : "Closed");
  if (typeof state.count === "number" && Number.isFinite(state.count)) parts.push(`${Math.max(0, Math.floor(state.count))} shards`);
  if (typeof state.level === "number" && Number.isFinite(state.level)) {
    parts.push(`${Math.round(Math.max(0, Math.min(1, state.level)) * 100)}% water`);
  }
  for (const key of ["stored_items", "items"] as const) {
    const list = state[key];
    if (Array.isArray(list)) {
      const total = list.reduce((sum, entry) => {
        if (!entry || typeof entry !== "object") return sum;
        const quantity = Number((entry as { quantity?: unknown }).quantity ?? 0);
        return sum + (Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 0);
      }, 0);
      const count = list.length;
      parts.push(`${count} ${count === 1 ? "entry" : "entries"} · ${total} ${total === 1 ? "item" : "items"}`);
    }
  }
  if (typeof state.held_by === "string" && state.held_by.trim()) {
    const hand = state.hand === "left" || state.hand === "right" ? ` (${state.hand} hand)` : "";
    parts.push(`carried by ${state.held_by.trim()}${hand}`);
  }
  if (state.worn_by === "alder") parts.push("worn by Alder");
  if (Array.isArray(state.letters)) {
    const count = state.letters.length;
    parts.push(`${count} ${count === 1 ? "letter" : "letters"}`);
  }
  if (Array.isArray(state.prototypes)) {
    const count = state.prototypes.length;
    parts.push(`${count} ${count === 1 ? "prototype" : "prototypes"}`);
  }
  if (typeof state.x === "number" && typeof state.z === "number" && Number.isFinite(state.x) && Number.isFinite(state.z)) {
    parts.push(`${state.x.toFixed(1)}, ${state.z.toFixed(1)}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "State recorded";
}

/** Project live props onto the surveyed plate using their real location, room or zone. */
export function buildPropMarkers(
  layout: LayoutLite,
  interiors: RoomLite[],
  props: WorldPropRecord[],
): PropMarker[] {
  const locations = Array.isArray(layout.locations) ? layout.locations : [];
  const rooms = Array.isArray(interiors) ? interiors : [];
  const zones = Array.isArray(layout.zones) ? layout.zones : [];
  const markers: PropMarker[] = [];
  for (const prop of Array.isArray(props) ? props : []) {
    if (!prop || typeof prop.id !== "string") continue;
    const place = prop.location_id ? locations.find((item) => item.id === prop.location_id) : undefined;
    const room = rooms.find(
      (item) =>
        (prop.building_id && item.building_id === prop.building_id) ||
        (prop.location_id && item.location_id === prop.location_id),
    );
    const zone = prop.zone_id ? zones.find((item) => item.id === prop.zone_id) : undefined;
    const state = prop.state ?? {};
    const hasStatePosition =
      typeof state.x === "number" && typeof state.z === "number" && Number.isFinite(state.x) && Number.isFinite(state.z);
    const x = hasStatePosition ? (state.x as number) : (room?.outside_door?.x ?? place?.position?.x ?? zone?.center?.x);
    const z = hasStatePosition ? (state.z as number) : (room?.outside_door?.z ?? place?.position?.z ?? zone?.center?.z);
    if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z)) continue;
    const point = projectToPercent(layout.bounds, x, z);
    markers.push({
      id: prop.id,
      name: prop.label?.trim() || `${propKindLabel(prop.kind)} ${prop.id}`,
      kind: prop.kind,
      kindLabel: propKindLabel(prop.kind),
      zoneId: prop.zone_id ?? null,
      zoneName: zoneName(zones, prop.zone_id),
      locationId: prop.location_id ?? null,
      buildingId: prop.building_id ?? null,
      locked: Boolean(prop.locked),
      left: point.left,
      top: point.top,
      detail: describePropState(prop),
      updated_at: prop.updated_at ?? "",
      updated_by: prop.updated_by ?? "seed",
    });
  }
  return markers;
}

/** Real zone circles from the layout, ready to overlay on the plate. */
export function buildZoneOverlays(layout: LayoutLite): ZoneOverlay[] {
  const zones = Array.isArray(layout.zones) ? layout.zones : [];
  const spanX = Math.max(1, layout.bounds.maxX - layout.bounds.minX);
  const spanZ = Math.max(1, layout.bounds.maxZ - layout.bounds.minZ);
  const out: ZoneOverlay[] = [];
  for (const zone of zones) {
    if (!zone || typeof zone.id !== "string") continue;
    if (!zone.center || typeof zone.center.x !== "number" || typeof zone.center.z !== "number") continue;
    const radius = typeof zone.radius === "number" && zone.radius > 0 ? zone.radius : 0;
    if (radius <= 0) continue;
    const point = projectToPercent(layout.bounds, zone.center.x, zone.center.z);
    const width = Math.max(2, Math.min(100, (radius * 2 * 100) / spanX));
    const height = Math.max(2, Math.min(100, (radius * 2 * 100) / spanZ));
    out.push({
      id: zone.id,
      name: zoneName(zones, zone.id),
      unlocked: zone.unlocked !== false,
      left: point.left,
      top: point.top,
      width,
      height,
    });
  }
  return out;
}
