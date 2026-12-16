import type { ActionDef, TownLayout } from "./types.js";

/** Actie-ids uit town-layout.json plus de synthetische verplaatsactie. */
export const WALK_TO = "walk_to" as const;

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
};
