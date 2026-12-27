import {
  buildExteriorColliders,
  applyTrellisPlacements,
  buildRoomColliders,
  parseInteriorRoom,
  parseTrellisPlacements,
  type Collider2D,
  type DoorTrigger,
  type ExteriorCollisionConfig,
  type InteriorRoomDef,
  type TownLayout,
} from "@alders-hollow/shared";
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
import { town } from "./config";

const TRELLIS_PLACEMENTS = parseTrellisPlacements(trellisPlacementsJson);

/**
 * Gedeelde collision- en interieurdata voor de browser.
 * Gebruikt exact dezelfde JSON-bestanden en dezelfde functies uit
 * @alders-hollow/shared als de server, zodat speler en Alder dezelfde
 * muren, deuren en meubels voelen.
 */

export const COLLISION_WORLD = collisionWorldJson as unknown as ExteriorCollisionConfig;

export const EXTERIOR_COLLISION = buildExteriorColliders(town as TownLayout, COLLISION_WORLD);
export const EXTERIOR_COLLIDERS: Collider2D[] = EXTERIOR_COLLISION.colliders;
export const EXTERIOR_DOOR_TRIGGERS: DoorTrigger[] = EXTERIOR_COLLISION.triggers;

export const INTERIOR_ROOMS: InteriorRoomDef[] = [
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

export const INTERIORS_BY_BUILDING: Record<string, InteriorRoomDef> = Object.fromEntries(
  INTERIOR_ROOMS.map((room) => [room.building_id, room]),
);

const roomColliderCache = new Map<string, Collider2D[]>();

/** Muur- en propcolliders van een kamer (zelfde opbouw als op de server). */
export function interiorColliders(buildingId: string): Collider2D[] {
  const cached = roomColliderCache.get(buildingId);
  if (cached) return cached;
  const room = INTERIORS_BY_BUILDING[buildingId];
  if (!room) return [];
  const colliders = buildRoomColliders(room);
  roomColliderCache.set(buildingId, colliders);
  return colliders;
}

/** Binnen-deurtrigger van een kamer. */
export function interiorExitTrigger(room: InteriorRoomDef): DoorTrigger {
  return {
    id: `door:${room.building_id}:inside`,
    building_id: room.building_id,
    x: room.exit_trigger.x,
    z: room.exit_trigger.z,
    radius: room.exit_trigger.radius,
    inside: true,
  };
}

/** Externe deurtriggers die naar een interieur leiden. */
export const EXTERIOR_ENTRY_TRIGGERS: DoorTrigger[] = EXTERIOR_DOOR_TRIGGERS.filter(
  (trigger) => !trigger.inside && Boolean(INTERIORS_BY_BUILDING[trigger.building_id]),
);
