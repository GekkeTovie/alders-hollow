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
