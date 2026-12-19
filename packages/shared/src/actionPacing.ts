/**
 * Real-time action pacing for Alder's Hollow.
 *
 * Action duration is always real wall-clock time (seconds), independent of the
 * 3× world clock. The world clock only changes how fast the in-world calendar
 * moves; it never shortens an action. Each action has a minimum duration based
 * on its kind and weight, so resting, studying and a maker round take enough
 * time to be felt and learned from. Configured time is a lower bound only:
 * an action never becomes shorter than the config or than its floor.
 */

export type ActionPaceClass = "rest" | "slow" | "learn" | "craft" | "civic" | "quick";

const TRANSITIONS = new Set(["enter_building", "exit_building", "walk_to", "walk_to_room"]);
const QUICK_TRANSITION_FLOOR_SEC = 1;
const QUICK_INTERACTION_FLOOR_SEC = 12;
const SLOW_OBSERVATION_FLOOR_SEC = 45;
const GENERIC_CRAFT_FLOOR_SEC = 45;
const DEEP_LEARN_FLOOR_SEC = 60;
const REST_FLOOR_SEC = 90;

/** Explicit floors for actions whose weight does not follow from their prefix. */
const EXPLICIT_MIN_SEC: Record<string, number> = {
  // Rest and quiet recovery: a real pause, not a few seconds.
  rest_at_roost: 120,
  rest_in_armchair: 90,
  rest_in_nest: 90,
  sit_in_silence: 60,
  // Deep learning / study rounds.
  read_compass: 60,
  study_old_notes: 60,
  study_symbols: 60,
  read_archive: 90,
  study_patterns: 90,
  copy_passage: 60,
  chase_marginalia: 60,
  read_old_mail: 60,
  read_newsstand: 60,
  visit_museum: 60,
  map_stars: 60,
  browse_shelf: 60,
  read_table: 60,
  inspect_notes: 60,
  study_star_chart: 60,
  look_through_telescope: 60,
  read_screen: 60,
  read_article: 60,
  inspect_fossils: 60,
  inspect_pinboard: 60,
  browse_parchment: 60,
  browse_records: 60,
  listen_to_monitors: 45,
  // Flagship creative and crafting rounds.
  draw_in_atelier: 90,
  draw_blueprint: 90,
  sketch_arch: 90,
  sketch_sky_chart: 90,
  sketch_floor_plan: 90,
  write_mini_code: 120,
  write_lullaby: 90,
  patch_synth: 90,
  brew_potion: 90,
  craft_at_station: 90,
  tend_garden: 90,
  // Inventory, gathering and civic help.
  inspect_inventory: 10,
  use_item: 15,
  eat_drink_item: 20,
  place_item_display: 10,
  give_item_tik: 15,
  scavenge_yard: 45,
  use_vending: 15,
  shake_vending: 10,
  help_tik: 20,
  help_food: 30,
  help_gift: 30,
  help_message: 45,
  help_task: 60,
  help_company: 50,
  help_project: 75,
};

const DEEP_LEARN_ACTIONS = new Set([
  "read_compass",
  "study_old_notes",
  "study_symbols",
  "read_archive",
  "study_patterns",
  "copy_passage",
  "chase_marginalia",
  "read_old_mail",
  "read_newsstand",
  "visit_museum",
  "map_stars",
  "read_aloud_softly",
  "browse_shelf",
  "read_table",
  "inspect_notes",
  "study_star_chart",
  "look_through_telescope",
  "read_screen",
  "read_article",
  "inspect_fossils",
  "inspect_pinboard",
  "browse_parchment",
  "browse_records",
]);

function normalizeActionId(actionId: string): string {
  return actionId.trim().toLowerCase();
}

/** Kind and weight bucket for an action id (exposed for tests and prompt docs). */
export function actionPaceClass(actionId: string): ActionPaceClass {
  const id = normalizeActionId(actionId);
  if (TRANSITIONS.has(id)) return "quick";
  if (id.startsWith("rest_") || id in EXPLICIT_MIN_SEC && (id.startsWith("rest_") || id === "sit_in_silence")) return "rest";
  if (id.startsWith("sit_") || id.startsWith("solitude") || id === "rest_in_armchair" || id === "rest_in_nest") return "rest";
  if (DEEP_LEARN_ACTIONS.has(id) || id.startsWith("study_") || id.startsWith("read_") || id.startsWith("research_") || id.startsWith("learn_")) {
    return "learn";
  }
  if (
    id.startsWith("draw_") ||
    id.startsWith("sketch_") ||
    id.startsWith("write_") ||
    id.startsWith("patch_") ||
    id.startsWith("compose_") ||
    id.startsWith("brew_") ||
    id.startsWith("craft_") ||
    id.startsWith("mix_") ||
    id.startsWith("paint_") ||
    id.startsWith("tune_") ||
    id.startsWith("tend_")
  ) {
    return "craft";
  }
  if (
    id.startsWith("help_") ||
    id.startsWith("scavenge_") ||
    id.startsWith("sort_") ||
    id.startsWith("tidy_") ||
    id.startsWith("arrange_") ||
    id.startsWith("clean_") ||
    id.startsWith("polish_")
  ) {
    return "civic";
  }
  if (
    id.startsWith("watch_") ||
    id.startsWith("listen_") ||
    id.startsWith("observe_") ||
    id.startsWith("stare_") ||
    id.startsWith("lean_")
  ) {
    return "slow";
  }
  return "quick";
}

/** Minimum real-time duration in seconds for an action. */
export function minActionDurationSec(actionId: string): number {
  const id = normalizeActionId(actionId);
  if (TRANSITIONS.has(id)) return QUICK_TRANSITION_FLOOR_SEC;
  const explicit = EXPLICIT_MIN_SEC[id];
  if (typeof explicit === "number") return explicit;
  if (id.startsWith("rest_") || id.startsWith("sit_")) return REST_FLOOR_SEC;
  if (DEEP_LEARN_ACTIONS.has(id) || id.startsWith("study_") || id.startsWith("read_") || id.startsWith("research_") || id.startsWith("learn_")) {
    return DEEP_LEARN_FLOOR_SEC;
  }
  if (
    id.startsWith("draw_") ||
    id.startsWith("sketch_") ||
    id.startsWith("write_") ||
    id.startsWith("patch_") ||
    id.startsWith("compose_") ||
    id.startsWith("brew_") ||
    id.startsWith("craft_") ||
    id.startsWith("mix_") ||
    id.startsWith("paint_") ||
    id.startsWith("tune_") ||
    id.startsWith("tend_")
  ) {
    return GENERIC_CRAFT_FLOOR_SEC;
  }
  if (
    id.startsWith("help_") ||
    id.startsWith("scavenge_") ||
    id.startsWith("sort_") ||
    id.startsWith("tidy_") ||
    id.startsWith("arrange_") ||
    id.startsWith("clean_") ||
    id.startsWith("polish_")
  ) {
    return 30;
  }
  if (
    id.startsWith("watch_") ||
    id.startsWith("listen_") ||
    id.startsWith("observe_") ||
    id.startsWith("stare_") ||
    id.startsWith("lean_")
  ) {
    return SLOW_OBSERVATION_FLOOR_SEC;
  }
  return QUICK_INTERACTION_FLOOR_SEC;
}

/**
 * Effective action duration in real seconds: the configured value, raised to
 * the pacing floor when it is shorter. Never shortens a configured duration.
 */
export function effectiveActionDurationSec(actionId: string, configuredSec: number | null | undefined): number {
  const configured = typeof configuredSec === "number" && Number.isFinite(configuredSec) && configuredSec > 0 ? configuredSec : 0;
  return Math.max(configured, minActionDurationSec(actionId), QUICK_TRANSITION_FLOOR_SEC);
}
