import type { CharacterCore, HelpActionsConfig, TownLayout, TownLocation, TownWaypoint, TownZone } from "@alders-hollow/shared";
import { isZoneOpen } from "@alders-hollow/shared";
import townJson from "../../../server/config/town-layout.json";
import characterJson from "../../../server/config/character-core.json";
import helpJson from "../../../server/config/help-actions.json";

export const town = townJson as unknown as TownLayout;
export const character = characterJson as unknown as CharacterCore;
export const palette = town.palette;

export const locations: TownLocation[] = town.locations;

export const locationsById: Record<string, TownLocation> = Object.fromEntries(
  town.locations.map((loc) => [loc.id, loc]),
);

export const waypoints: TownWaypoint[] = town.waypoints ?? [];

export const waypointsById: Record<string, TownWaypoint> = Object.fromEntries(
  waypoints.map((wp) => [wp.id, wp]),
);

export const zones: TownZone[] = town.zones ?? [];

export const zonesById: Record<string, TownZone> = Object.fromEntries(zones.map((zone) => [zone.id, zone]));

export function isLocationOpen(id: string | null | undefined): boolean {
  if (!id) return false;
  const loc = locationsById[id];
  if (!loc) return false;
  return isZoneOpen(town, loc.zone ?? null);
}

export function isWaypointOpen(id: string | null | undefined): boolean {
  if (!id) return false;
  const wp = waypointsById[id];
  if (!wp) return false;
  return isZoneOpen(town, wp.zone ?? null);
}

export const openLocations: TownLocation[] = locations.filter((loc) => isZoneOpen(town, loc.zone ?? null));

export const helpConfig = helpJson as unknown as HelpActionsConfig;

export const actionLabels: Record<string, string> = (() => {
  const labels: Record<string, string> = {};
  for (const loc of town.locations) {
    for (const action of loc.actions) labels[action.id] = action.label;
  }
  for (const action of town.global_actions) labels[action.id] = action.label;
  labels.walk_to = "Onderweg naar";
  for (const help of Object.values(helpConfig.actions)) {
    labels[help.action_id] = help.action_label_nl;
  }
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

/** Naam van een locatie of waypoint; onbekende id's worden leesbaar gemaakt. */
export function locationName(id: string | null | undefined): string {
  if (!id) return "Ergens onderweg";
  return locationsById[id]?.name_nl ?? waypointsById[id]?.name_nl ?? prettifyId(id);
}

export function locationShortName(id: string | null | undefined): string {
  if (!id) return "onderweg";
  const full = locationsById[id]?.name_nl ?? waypointsById[id]?.name_nl ?? prettifyId(id);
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
