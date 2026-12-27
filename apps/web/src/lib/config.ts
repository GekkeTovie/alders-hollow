import type { CharacterCore, HelpActionsConfig, TownLayout, TownLocation, TownWaypoint, TownZone } from "@alders-hollow/shared";
import { isZoneOpen } from "@alders-hollow/shared";
import townJson from "../../../server/config/town-layout.json";
import characterJson from "../../../server/config/character-core.json";
import helpJson from "../../../server/config/help-actions.json";
import { applyBankOverlay } from "./townOverlay";

export const town = applyBankOverlay(townJson as unknown as TownLayout);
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

/** Human labels for engine/system actions that are not in the town layout. */
const SYSTEM_ACTION_LABELS: Record<string, string> = {
  interact_with_prop: "Used a prop",
  enter_building: "Went inside",
  exit_building: "Went outside",
  walk_to_room: "Moved through the room",
  walk_to_prop: "Walked to the prop",
  roam: "Wandered",
  idle_micro: "Paused for a moment",
  inspect_inventory: "Checked the satchel",
  sell_item: "Sold an item",
  use_item: "Used an item",
  use_payphone: "Called from the payphone",
  run_floppy: "Ran a floppy disk",
  speak_aloud: "Spoke out loud",
};

export const actionLabels: Record<string, string> = (() => {
  const labels: Record<string, string> = {};
  for (const loc of town.locations) {
    for (const action of loc.actions) {
      const record = action as unknown as { label?: string; label_nl?: string };
      labels[action.id] = record.label ?? record.label_nl ?? action.id;
    }
  }
  for (const action of town.global_actions) {
    const record = action as unknown as { label?: string; label_nl?: string };
    labels[action.id] = record.label ?? record.label_nl ?? action.id;
  }
  labels.walk_to = "Heading to";
  for (const [id, label] of Object.entries(SYSTEM_ACTION_LABELS)) {
    if (!labels[id]) labels[id] = label;
  }
  for (const help of Object.values(helpConfig.actions)) {
    labels[help.action_id] = help.action_label_nl || help.label_nl || help.action_id;
  }
  return labels;
})();

/** Which location an action belongs to (or null for global actions). */
export const actionLocations: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const loc of town.locations) {
    for (const action of loc.actions) map[action.id] = loc.id;
  }
  return map;
})();

function localizedName(record: { name?: string; name_nl?: string } | undefined): string | null {
  if (!record) return null;
  const value = record.name ?? record.name_nl;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function locationDescription(id: string | null | undefined): string {
  if (!id) return "";
  const loc = locationsById[id] as unknown as { description?: string; description_nl?: string } | undefined;
  return loc?.description ?? loc?.description_nl ?? "";
}

/** Name of a location or waypoint; unknown ids are humanized. */
export function locationName(id: string | null | undefined): string {
  if (!id) return "Somewhere on the way";
  const locationsRecord = locationsById[id] as unknown as { name?: string; name_nl?: string } | undefined;
  const waypointRecord = waypointsById[id] as unknown as { name?: string; name_nl?: string } | undefined;
  return localizedName(locationsRecord) ?? localizedName(waypointRecord) ?? prettifyId(id);
}

export function locationShortName(id: string | null | undefined): string {
  if (!id) return "on the way";
  const full = locationName(id);
  return full.replace(/\s*\(.*\)\s*$/, "");
}

export function actionLabel(id: string | null | undefined): string {
  if (!id) return "Quiet for a moment";
  return actionLabels[id] ?? prettifyId(id);
}

export function prettifyId(id: string): string {
  return id.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function spawnLocation(): TownLocation {
  return locationsById[town.spawn_location] ?? locations[0];
}
