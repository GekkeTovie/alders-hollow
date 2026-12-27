import {
  applyTrellisPlacements,
  buildDoorwayPortals,
  buildV21Collision,
  canonicalizeLocationId,
  canonicalizeRoomId,
  parseInteriorRoom,
  parseTrellisPlacements,
  type DoorwayPortal,
  type ExteriorCollisionConfig,
  type InteriorRoomDef,
  type TownLayout,
  type V21CollisionBundle,
} from "@alders-hollow/shared";
import townLayoutJson from "../../../server/config/town-layout.json";
import collisionWorldJson from "../../../server/config/collision-world.json";
import roostJson from "../../../server/config/interiors/roost.json";
import atelierJson from "../../../server/config/interiors/atelier.json";
import terminalJson from "../../../server/config/interiors/terminal.json";
import archiveJson from "../../../server/config/interiors/archive.json";
import watchtowerJson from "../../../server/config/interiors/watchtower.json";
import soundCornerJson from "../../../server/config/interiors/sound_corner.json";
import museumNewsstandJson from "../../../server/config/interiors/museum_newsstand.json";
import smithyJson from "../../../server/config/interiors/smithy.json";
import bankJson from "../../../server/config/interiors/bank.json";
import trellisPlacementsJson from "../../../server/config/trellis-placements.json";
import { applyBankOverlay } from "../lib/townOverlay";

const TRELLIS_PLACEMENTS = parseTrellisPlacements(trellisPlacementsJson);

/**
 * v2.1 scene collision data: canonical rooms, doorway portals and the full
 * nav graph built from the same config and shared helpers as the server.
 * The nav graph is built lazily so normal page load only pays for the portals.
 */

export const SCENE_TOWN = applyBankOverlay(townLayoutJson as unknown as TownLayout);
export const SCENE_COLLISION_WORLD = collisionWorldJson as unknown as ExteriorCollisionConfig;
export const SCENE_ROOMS: InteriorRoomDef[] = [
  roostJson,
  atelierJson,
  terminalJson,
  archiveJson,
  watchtowerJson,
  soundCornerJson,
  museumNewsstandJson,
  smithyJson,
  bankJson,
].map((raw) => parseInteriorRoom(applyTrellisPlacements(parseInteriorRoom(raw), TRELLIS_PLACEMENTS)));

let cachedBundle: V21CollisionBundle | null = null;

/** Full v2.1 collision bundle (exterior, interior rooms, portals, nav graph). */
export function getV21Collision(): V21CollisionBundle {
  if (!cachedBundle) {
    cachedBundle = buildV21Collision(SCENE_TOWN, SCENE_COLLISION_WORLD, SCENE_ROOMS);
  }
  return cachedBundle;
}

export const V21_PORTALS: DoorwayPortal[] = buildDoorwayPortals(SCENE_TOWN, SCENE_COLLISION_WORLD, SCENE_ROOMS);

export function v21RoomForBuilding(buildingId: string | null | undefined): InteriorRoomDef | null {
  if (!buildingId) return null;
  const roomId = canonicalizeRoomId(buildingId);
  return (
    SCENE_ROOMS.find(
      (room) =>
        room.building_id === buildingId ||
        room.location_id === buildingId ||
        (roomId !== null &&
          (canonicalizeRoomId(room.building_id) === roomId || canonicalizeRoomId(room.location_id) === roomId)),
    ) ?? null
  );
}

export function v21PortalForBuilding(buildingId: string | null | undefined): DoorwayPortal | null {
  if (!buildingId) return null;
  const roomId = canonicalizeRoomId(buildingId);
  return (
    V21_PORTALS.find(
      (portal) =>
        portal.building_id === buildingId ||
        portal.room_id === buildingId ||
        (roomId !== null && portal.room_id === roomId),
    ) ?? null
  );
}

export function canonicalLocationForScene(value: string): string {
  return canonicalizeLocationId(value);
}

/** English room label: prefers a canonical `name` field, falls back to config. */
export function roomDisplayName(room: InteriorRoomDef): string {
  const record = room as unknown as { name?: string; name_nl?: string };
  return (record.name ?? record.name_nl ?? room.building_id).trim();
}
