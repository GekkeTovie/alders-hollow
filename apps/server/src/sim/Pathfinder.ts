import type { TownLayout, TownLocation, Vec3 } from "@alders-hollow/shared";

/**
 * Kortste route over de waypoint_graph uit town-layout.json.
 * Alle randen zijn ongericht en hebben de Euclidische afstand tussen locaties als gewicht.
 */
export class Pathfinder {
  private readonly locations = new Map<string, TownLocation>();
  private readonly adjacency = new Map<string, Set<string>>();

  constructor(town: TownLayout) {
    for (const loc of town.locations) {
      this.locations.set(loc.id, loc);
      this.adjacency.set(loc.id, new Set());
    }
    for (const [from, targets] of Object.entries(town.waypoint_graph)) {
      if (!this.locations.has(from)) continue;
      for (const to of targets) {
        if (!this.locations.has(to)) continue;
        this.adjacency.get(from)!.add(to);
        this.adjacency.get(to)!.add(from);
      }
    }
  }

  hasLocation(id: string): boolean {
    return this.locations.has(id);
  }

  getLocation(id: string): TownLocation {
    const loc = this.locations.get(id);
    if (!loc) throw new Error(`Onbekende locatie: ${id}`);
    return loc;
  }

  locationName(id: string): string {
    return this.locations.get(id)?.name ?? id;
  }

  neighbors(id: string): string[] {
    return [...(this.adjacency.get(id) ?? new Set<string>())].sort();
  }

  distanceBetween(a: string, b: string): number {
    const pa = this.getLocation(a).position;
    const pb = this.getLocation(b).position;
    return Math.hypot(pa.x - pb.x, pa.z - pb.z);
  }

  pathDistance(path: string[]): number {
    let total = 0;
    for (let i = 1; i < path.length; i += 1) {
      total += this.distanceBetween(path[i - 1]!, path[i]!);
    }
    return total;
  }

  /** Dijkstra; geeft het pad inclusief start- en eindpunt terug. */
  findPath(from: string, to: string): string[] {
    if (!this.locations.has(from)) throw new Error(`Onbekende locatie: ${from}`);
    if (!this.locations.has(to)) throw new Error(`Onbekende locatie: ${to}`);
    if (from === to) return [from];

    const dist = new Map<string, number>();
    const prev = new Map<string, string | null>();
    const visited = new Set<string>();

    for (const id of this.locations.keys()) {
      dist.set(id, Number.POSITIVE_INFINITY);
      prev.set(id, null);
    }
    dist.set(from, 0);

    while (visited.size < this.locations.size) {
      let current: string | null = null;
      let currentDist = Number.POSITIVE_INFINITY;
      for (const id of [...this.locations.keys()].sort()) {
        if (visited.has(id)) continue;
        const d = dist.get(id) ?? Number.POSITIVE_INFINITY;
        if (d < currentDist) {
          current = id;
          currentDist = d;
        }
      }
      if (current === null || !Number.isFinite(currentDist)) break;
      if (current === to) break;
      visited.add(current);

      for (const next of this.neighbors(current)) {
        if (visited.has(next)) continue;
        const candidate = currentDist + this.distanceBetween(current, next);
        if (candidate < (dist.get(next) ?? Number.POSITIVE_INFINITY)) {
          dist.set(next, candidate);
          prev.set(next, current);
        }
      }
    }

    if (!Number.isFinite(dist.get(to) ?? Number.POSITIVE_INFINITY)) {
      throw new Error(`Geen route van ${from} naar ${to}`);
    }

    const path: string[] = [];
    let cursor: string | null = to;
    while (cursor !== null) {
      path.unshift(cursor);
      cursor = prev.get(cursor) ?? null;
    }
    if (path[0] !== from) throw new Error(`Geen route van ${from} naar ${to}`);
    return path;
  }

  /** Dichtstbijzijnde waypoint voor een willekeurige positie. */
  closestWaypoint(position: Vec3): string {
    let best = "";
    let bestDist = Number.POSITIVE_INFINITY;
    for (const id of [...this.locations.keys()].sort()) {
      const p = this.locations.get(id)!.position;
      const d = Math.hypot(p.x - position.x, p.z - position.z);
      if (d < bestDist) {
        best = id;
        bestDist = d;
      }
    }
    return best;
  }
}
