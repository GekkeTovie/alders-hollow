import type { CharacterCore, TownLayout, TownLocation } from "@alders-hollow/shared";
import townJson from "../../../server/config/town-layout.json";
import characterJson from "../../../server/config/character-core.json";

export const town = townJson as unknown as TownLayout;
export const character = characterJson as unknown as CharacterCore;
export const palette = town.palette;

export const locations: TownLocation[] = town.locations;

export const locationsById: Record<string, TownLocation> = Object.fromEntries(
  town.locations.map((loc) => [loc.id, loc]),
);

export const actionLabels: Record<string, string> = (() => {
  const labels: Record<string, string> = {};
  for (const loc of town.locations) {
    for (const action of loc.actions) labels[action.id] = action.label;
  }
  for (const action of town.global_actions) labels[action.id] = action.label;
  labels.walk_to = "Onderweg naar";
  return labels;
})();

/** Welke locatie bij een actie hoort (of null voor globale acties). */
export const actionLocations: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const loc of town.locations) {
    for (const action of loc.actions) map[action.id] = loc.id;
  }
  return map;
})();

export function locationName(id: string | null | undefined): string {
  if (!id) return "Ergens onderweg";
  return locationsById[id]?.name ?? prettifyId(id);
}

export function locationShortName(id: string | null | undefined): string {
  if (!id) return "onderweg";
  const full = locationsById[id]?.name ?? prettifyId(id);
  return full.replace(/\s*\(.*\)\s*$/, "");
}

export function actionLabel(id: string | null | undefined): string {
  if (!id) return "Even stil";
  return actionLabels[id] ?? prettifyId(id);
}

export function prettifyId(id: string): string {
  return id.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function spawnLocation(): TownLocation {
  return locationsById[town.spawn_location] ?? locations[0];
}
