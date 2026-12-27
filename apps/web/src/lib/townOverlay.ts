import type { TownLayout } from "@alders-hollow/shared";
import bankJson from "../../../server/config/bank.json";

interface BankOverlay {
  location: TownLayout["locations"][number];
  waypoint: NonNullable<TownLayout["waypoints"]>[number];
  waypoint_links: string[];
}

/** Merge the additive bank overlay into the town config without touching town-layout.json. */
export function applyBankOverlay(base: TownLayout): TownLayout {
  const overlay = bankJson as unknown as BankOverlay;
  const locations = base.locations.some((loc) => loc.id === overlay.location.id)
    ? base.locations
    : [...base.locations, overlay.location];
  const waypoints = base.waypoints ?? [];
  const sharesLocationId = overlay.waypoint.id === overlay.location.id;
  const nextWaypoints = sharesLocationId || waypoints.some((wp) => wp.id === overlay.waypoint.id)
    ? waypoints
    : [...waypoints, overlay.waypoint];
  const graph: Record<string, string[]> = { ...(base.waypoint_graph ?? {}) };
  const bankId = overlay.waypoint.id;
  graph[bankId] = [...new Set([...(graph[bankId] ?? []), ...overlay.waypoint_links])];
  for (const link of overlay.waypoint_links) {
    const current = graph[link] ?? [];
    if (!current.includes(bankId)) graph[link] = [...current, bankId];
  }
  return { ...base, locations, waypoints: nextWaypoints, waypoint_graph: graph };
}
