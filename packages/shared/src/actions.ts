import type { ActionDef, TownLayout } from "./types.js";

/** Actie-ids uit town-layout.json plus de synthetische verplaatsactie. */
export const WALK_TO = "walk_to" as const;

/** Acties voor binnen lopen, naar een prop lopen, interacteren en weer naar buiten. */
export const INTERIOR_ACTION_IDS = ["enter_building", "walk_to_prop", "interact_with_prop", "exit_building"] as const;
export type InteriorActionId = (typeof INTERIOR_ACTION_IDS)[number];

export const CORE_ACTION_IDS = [
  "rest_at_roost",
  "read_compass",
  "draw_in_atelier",
  "run_floppy",
  "write_mini_code",
  "inspect_shrine",
  "reply_to_offering",
  "use_payphone",
  "play_piano",
  "patch_synth",
  "stare_at_pond",
  "observe_edge",
  "help_tik",
  "speak_aloud",
  "browse_stall",
  "count_lanterns",
  "watch_water",
  "listen_under_bridge",
  "eat_snack",
  "tend_garden",
  "read_archive",
  "study_patterns",
  "observe_sky",
  "map_stars",
  "explore_grove",
  "listen_owls",
  "help_food",
  "help_gift",
  "help_message",
  "help_task",
  "help_company",
  "help_project",
  "enter_building",
  "walk_to_prop",
  "interact_with_prop",
  "exit_building",
] as const;

export type CoreActionId = (typeof CORE_ACTION_IDS)[number];

export function allActionDefs(town: TownLayout): ActionDef[] {
  return [...town.locations.flatMap((l) => l.actions), ...town.global_actions];
}

export function findActionDef(town: TownLayout, actionId: string): ActionDef | undefined {
  return allActionDefs(town).find((a) => a.id === actionId);
}

export function locationOfAction(town: TownLayout, actionId: string): string | null {
  for (const loc of town.locations) {
    if (loc.actions.some((a) => a.id === actionId)) return loc.id;
  }
  return null;
}

/** Deterministische thema-mapping voor interesses. */
export const ACTION_TOPIC: Record<string, string> = {
  rest_at_roost: "rust",
  read_compass: "het kompas",
  draw_in_atelier: "tekenen",
  run_floppy: "oude machines",
  write_mini_code: "code",
  inspect_shrine: "bezoekers",
  reply_to_offering: "bezoekers",
  use_payphone: "signalen",
  play_piano: "piano",
  patch_synth: "klank",
  stare_at_pond: "water",
  observe_edge: "de rand",
  help_tik: "Tik",
  speak_aloud: "taal",
  walk_to: "de route",
  browse_stall: "de nachtmarkt",
  count_lanterns: "de nachtmarkt",
  watch_water: "water",
  listen_under_bridge: "de oude brug",
  eat_snack: "eten",
  tend_garden: "de moestuin",
  read_archive: "het archief",
  study_patterns: "het archief",
  observe_sky: "de sterren",
  map_stars: "de sterren",
  explore_grove: "het donkere bosje",
  listen_owls: "het donkere bosje",
  help_food: "bezoekers",
  help_gift: "bezoekers",
  help_message: "bezoekers",
  help_task: "bezoekers",
  help_company: "bezoekers",
  help_project: "bezoekers",
  enter_building: "de kamers",
  walk_to_prop: "de kamers",
  interact_with_prop: "de kamers",
  exit_building: "de kamers",
};
