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
  "smithy",
  "bank",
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
  "smithy",
  "bank",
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
  { id: "smithy", name: "The Smithy", kind: "enterable", room_id: "smithy" },
  { id: "bank", name: "The Ember Bank", kind: "enterable", room_id: "bank" },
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
  smithy: "The Smithy",
  bank: "The Ember Bank",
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
  smithy: "smithy",
  bank: "bank",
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
  "smith_item",
  "repair_item",
  "equip_item",
  "unequip_item",
  "spar",
  "place_item_display",
  "give_item_tik",
  "craft_rune",
  "enchant_item",
  "disenchant_item",
  "transfer_rune",
  "sell_item",
  "buy_item",
] as const;

/**
 * Free-roam and interior verbs the engine already accepts directly, plus the real
 * town action ids (generated from apps/server/config/town-layout.json) so the
 * brain can choose any place action instead of only the canonical aliases.
 */
export const V21_FREE_ACTION_IDS = [
  "walk_to",
  "roam",
  "enter_building",
  "walk_to_prop",
  "interact_with_prop",
  "exit_building",
] as const;

export const V21_ENGINE_ACTION_IDS = [
  "compose_small_song",
  "draw_small_sketch",
  "ink_sketch",
  "mix_pigment",
  "play_frame_drum",
  "play_glockenspiel",
  "play_handpan",
  "play_kalimba",
  "play_ocarina",
  "record_melody",
  "sign_drawing",
  "study_small_detail",
  "tune_instrument",
  "arrange_basket",
  "browse_notice_board",
  "browse_stall",
  "chase_marginalia",
  "check_dial_tone",
  "check_signal",
  "clean_brushes",
  "collect_leaf",
  "copy_passage",
  "count_bridge_stones",
  "count_distant_lights",
  "count_lanterns",
  "count_roofs",
  "descend_slowly",
  "draw_blueprint",
  "draw_in_atelier",
  "drop_pebble",
  "eat_snack",
  "explore_grove",
  "fold_cloth",
  "gather_herbs",
  "gather_wood",
  "gather_ore",
  "gather_pond_materials",
  "collect_scrap",
  "collect_dew",
  "follow_fireflies",
  "haggle_with_echo",
  "help_tik",
  "hum_low",
  "hum_with_synth",
  "inspect_shrine",
  "lean_on_railing",
  "leave_voice_note",
  "light_candle",
  "listen_newsstand_radio",
  "listen_owls",
  "listen_reeds",
  "listen_roof_rain",
  "listen_static",
  "listen_under_bridge",
  "listen_wind_vane",
  "map_landmarks",
  "map_stars",
  "mix_ink",
  "observe_edge",
  "observe_ripples",
  "observe_sky",
  "organize_floppies",
  "patch_synth",
  "pick_beans",
  "play_piano",
  "polish_monocle",
  "read_aloud_softly",
  "read_archive",
  "read_compass",
  "read_newsstand",
  "read_old_mail",
  "reply_to_offering",
  "rest_at_roost",
  "run_floppy",
  "sit_between_roots",
  "sit_in_silence",
  "sketch_arch",
  "sketch_floor_plan",
  "sketch_sky_chart",
  "skip_stones",
  "smell_soil",
  "sort_shelf",
  "speak_aloud",
  "stare_at_pond",
  "stretch_wings",
  "study_old_notes",
  "study_patterns",
  "study_symbols",
  "tap_rhythm",
  "taste_spice",
  "tend_garden",
  "tidy_altar",
  "tidy_nest",
  "tidy_pouch",
  "touch_bark",
  "trail_hand_on_rail",
  "tune_strings",
  "use_payphone",
  "visit_museum",
  "watch_horizon",
  "watch_lamps",
  "watch_reflections",
  "watch_sky_briefly",
  "watch_water",
  "water_herbs",
  "wipe_receiver",
  "write_lullaby",
  "write_mini_code",
  "write_tiny_script",
] as const;

export const V21_KNOWN_ACTION_IDS = [
  ...V21_ACTION_IDS,
  ...V21_FREE_ACTION_IDS,
  ...V21_ENGINE_ACTION_IDS,
] as const;

export type V21ActionId = (typeof V21_KNOWN_ACTION_IDS)[number];
export const V21ActionIdSchema = z.enum(V21_KNOWN_ACTION_IDS);
