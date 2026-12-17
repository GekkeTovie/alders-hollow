import { z } from "zod";

/**
 * Alder's Hollow v2.1 — canonical English location, room and action IDs.
 * Phase 0 contract. Sessions must use these IDs in code, config, DB and payloads.
 */

export const CANONICAL_LOCATION_IDS = [
  "roost",
  "atelier",
  "terminal_cafe",
  "sound_corner",
  "pendulum_chamber",
  "museum_newsstand",
  "ruins_archive",
  "offering_altar",
  "phone_booth",
  "pond",
  "scrap_yard",
  "vending_contraption",
  "the_edge",
  "mystery_monument",
] as const;

export type CanonicalLocationId = (typeof CANONICAL_LOCATION_IDS)[number];
export const CanonicalLocationIdSchema = z.enum(CANONICAL_LOCATION_IDS);

export const CANONICAL_ROOM_IDS = [
  "roost",
  "atelier",
  "terminal_cafe",
  "sound_corner",
  "pendulum_chamber",
  "museum_newsstand",
  "ruins_archive",
] as const;

export type CanonicalRoomId = (typeof CANONICAL_ROOM_IDS)[number];
export const CanonicalRoomIdSchema = z.enum(CANONICAL_ROOM_IDS);

export type CanonicalLocationKind = "enterable" | "outdoor";

export interface CanonicalLocationMeta {
  id: CanonicalLocationId;
  name: string;
  kind: CanonicalLocationKind;
  room_id: CanonicalRoomId | null;
}

export const CANONICAL_LOCATIONS: readonly CanonicalLocationMeta[] = [
  { id: "roost", name: "The Roost", kind: "enterable", room_id: "roost" },
  { id: "atelier", name: "Alchemy Atelier", kind: "enterable", room_id: "atelier" },
  { id: "terminal_cafe", name: "The Old Terminal / Internet Cafe", kind: "enterable", room_id: "terminal_cafe" },
  { id: "sound_corner", name: "Sound Corner", kind: "enterable", room_id: "sound_corner" },
  { id: "pendulum_chamber", name: "The Pendulum Chamber", kind: "enterable", room_id: "pendulum_chamber" },
  { id: "museum_newsstand", name: "Micro-Museum & Newsstand", kind: "enterable", room_id: "museum_newsstand" },
  { id: "ruins_archive", name: "The Ruins / Old Cellar", kind: "enterable", room_id: "ruins_archive" },
  { id: "offering_altar", name: "Offering Altar", kind: "outdoor", room_id: null },
  { id: "phone_booth", name: "Phone Booth", kind: "outdoor", room_id: null },
  { id: "pond", name: "The Pond & Waterwheel", kind: "outdoor", room_id: null },
  { id: "scrap_yard", name: "Scrap & Herb Yard", kind: "outdoor", room_id: null },
  { id: "vending_contraption", name: "The Vending Contraption", kind: "outdoor", room_id: null },
  { id: "the_edge", name: "The Edge / Lookout", kind: "outdoor", room_id: null },
  { id: "mystery_monument", name: "The Unexplained Mystery Monument", kind: "outdoor", room_id: null },
];

export const CANONICAL_LOCATION_NAMES: Record<CanonicalLocationId, string> = {
  roost: "The Roost",
  atelier: "Alchemy Atelier",
  terminal_cafe: "The Old Terminal / Internet Cafe",
  sound_corner: "Sound Corner",
  pendulum_chamber: "The Pendulum Chamber",
  museum_newsstand: "Micro-Museum & Newsstand",
  ruins_archive: "The Ruins / Old Cellar",
  offering_altar: "Offering Altar",
  phone_booth: "Phone Booth",
  pond: "The Pond & Waterwheel",
  scrap_yard: "Scrap & Herb Yard",
  vending_contraption: "The Vending Contraption",
  the_edge: "The Edge / Lookout",
  mystery_monument: "The Unexplained Mystery Monument",
};

export const CANONICAL_LOCATION_ROOMS: Record<CanonicalLocationId, CanonicalRoomId | null> = {
  roost: "roost",
  atelier: "atelier",
  terminal_cafe: "terminal_cafe",
  sound_corner: "sound_corner",
  pendulum_chamber: "pendulum_chamber",
  museum_newsstand: "museum_newsstand",
  ruins_archive: "ruins_archive",
  offering_altar: null,
  phone_booth: null,
  pond: null,
  scrap_yard: null,
  vending_contraption: null,
  the_edge: null,
  mystery_monument: null,
};

export function isCanonicalLocationId(value: unknown): value is CanonicalLocationId {
  return typeof value === "string" && (CANONICAL_LOCATION_IDS as readonly string[]).includes(value);
}

export function isCanonicalRoomId(value: unknown): value is CanonicalRoomId {
  return typeof value === "string" && (CANONICAL_ROOM_IDS as readonly string[]).includes(value);
}

/** The 31 Decision actions from Bible section 4.1. */
export const V21_ACTION_IDS = [
  "walk_to_room",
  "interact_prop",
  "sketch_atelier",
  "code_terminal",
  "livecode_strudel",
  "research_web",
  "inspect_altar",
  "reply_offering",
  "submit_maker_request",
  "use_phone_booth",
  "scavenge_yard",
  "use_vending",
  "shake_vending",
  "watch_pendulum",
  "read_newsstand",
  "visit_museum",
  "paint_wall_glyph",
  "post_bounty",
  "interact_tik",
  "reply_spark",
  "visit_wish_npc",
  "ride_lift",
  "explore_edge",
  "sleep_roost",
  "inspect_inventory",
  "use_item",
  "eat_drink_item",
  "brew_potion",
  "craft_at_station",
  "place_item_display",
  "give_item_tik",
] as const;

export type V21ActionId = (typeof V21_ACTION_IDS)[number];
export const V21ActionIdSchema = z.enum(V21_ACTION_IDS);
