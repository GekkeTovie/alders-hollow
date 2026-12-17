import type { TownBounds, TownLayout, TownZone } from "./types.js";

/** Zoekt een zone op id; onbekend of afwezig levert null. */
export function zoneById(town: Pick<TownLayout, "zones">, zoneId: string | null | undefined): TownZone | null {
  if (!zoneId) return null;
  return (town.zones ?? []).find((zone) => zone.id === zoneId) ?? null;
}

/** Is deze zone open? Nodes zonder zone of met een onbekende zone zijn open; alleen `unlocked: false` sluit af. */
export function isZoneOpen(town: Pick<TownLayout, "zones">, zoneId: string | null | undefined): boolean {
  if (!zoneId) return true;
  const zone = zoneById(town, zoneId);
  return zone ? zone.unlocked !== false : true;
}

/** Mag dit knooppunt (locatie of waypoint) nu gebruikt worden? Onbekend of in een afgesloten zone geeft false. */
export function isNodeOpen(
  town: Pick<TownLayout, "locations" | "waypoints" | "zones">,
  nodeId: string,
): boolean {
  const loc = town.locations?.find((item) => item.id === nodeId);
  const wp = loc ? null : (town.waypoints ?? []).find((item) => item.id === nodeId);
  const node = loc ?? wp;
  if (!node) return false;
  return isZoneOpen(town, node.zone ?? null);
}

/** Kortste afstand van punt (px,pz) tot lijnstuk (ax,az)-(bx,bz). */
export function distanceToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Ligt het punt in een waterzone (ellips, optionele marge als fractie)? */
export function pointInWater(town: Pick<TownLayout, "water">, x: number, z: number, margin = 0): boolean {
  for (const zone of town.water ?? []) {
    const rx = Math.max(0.001, zone.rx * (1 + margin));
    const rz = Math.max(0.001, zone.rz * (1 + margin));
    const nx = (x - zone.x) / rx;
    const nz = (z - zone.z) / rz;
    if (nx * nx + nz * nz <= 1) return true;
  }
  return false;
}

/** Ligt het punt op of binnen de marge van een brug? */
export function pointNearBridge(town: Pick<TownLayout, "bridges">, x: number, z: number, extra = 0): boolean {
  for (const bridge of town.bridges ?? []) {
    if (distanceToSegment(x, z, bridge.x1, bridge.z1, bridge.x2, bridge.z2) <= bridge.width / 2 + extra) {
      return true;
    }
  }
  return false;
}

export function pointOnBridge(town: Pick<TownLayout, "bridges">, x: number, z: number): boolean {
  return pointNearBridge(town, x, z, 0);
}

/**
 * Kruist het lijnstuk (ax,az)-(bx,bz) open water?
 * Een stuk dat over de brug loopt telt niet als waterkruising.
 */
export function segmentCrossesWater(
  town: Pick<TownLayout, "water" | "bridges">,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  samples = 24,
): boolean {
  if ((town.water ?? []).length === 0) return false;
  const bothOnBridge = pointNearBridge(town, ax, az) && pointNearBridge(town, bx, bz);
  for (let i = 1; i < samples; i += 1) {
    const t = i / samples;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (!pointInWater(town, x, z)) continue;
    if (bothOnBridge || pointNearBridge(town, x, z, 0.15)) continue;
    return true;
  }
  return false;
}

/** Kan een bezoeker hier lopen? Binnen de wereldgrens en niet in het water, behalve op de brug. */
export function isWalkable(town: Pick<TownLayout, "bounds" | "water" | "bridges">, x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const b = town.bounds;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  if (pointInWater(town, x, z) && !pointNearBridge(town, x, z, 0.1)) return false;
  return true;
}

export function clampToWorldBounds(bounds: TownBounds, x: number, z: number, margin = 0): { x: number; z: number } {
  return {
    x: Math.min(bounds.maxX - margin, Math.max(bounds.minX + margin, x)),
    z: Math.min(bounds.maxZ - margin, Math.max(bounds.minZ + margin, z)),
  };
}

export function clampToTown(bounds: TownBounds, x: number, z: number, margin = 0): { x: number; z: number } {
  return clampToWorldBounds(bounds, x, z, margin);
}
