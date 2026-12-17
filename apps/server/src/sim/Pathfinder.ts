import type { TownLayout, TownLocation, TownZone, Vec3 } from "@alders-hollow/shared";

export interface PathNode {
  id: string;
  name: string;
  position: Vec3;
  isLocation: boolean;
  zone: string | null;
  isOpen: boolean;
}

/**
 * Kortste route over de waypoint_graph uit town-layout.json.
 * De graph bevat zowel locaties (met acties) als tussenliggende waypoints
 * (kruisingen, brug, trap, poort, zones). Alle randen zijn ongericht en hebben
 * de Euclidische afstand tussen knooppunten als gewicht.
 *
 * Zones met `unlocked: false` staan klaar voor toekomstige interesses: hun
 * knooppunten bestaan fysiek, maar `isNodeOpen` is false en `findPath` loopt
 * er niet doorheen tot de zone op `unlocked: true` staat.
 */
export class Pathfinder {
  private readonly locations = new Map<string, TownLocation>();
  private readonly nodes = new Map<string, PathNode>();
  private readonly adjacency = new Map<string, Set<string>>();
  private readonly zones = new Map<string, TownZone>();

  constructor(town: TownLayout) {
    for (const zone of town.zones ?? []) this.zones.set(zone.id, zone);

    const zoneIsOpen = (zoneId: string | null | undefined): boolean => {
      if (!zoneId) return true;
      const zone = this.zones.get(zoneId);
      return zone ? zone.unlocked !== false : true;
    };

    for (const loc of town.locations) {
      this.locations.set(loc.id, loc);
      const zone = loc.zone ?? null;
      this.nodes.set(loc.id, {
        id: loc.id,
        name: loc.name_nl,
        position: loc.position,
        isLocation: true,
        zone,
        isOpen: zoneIsOpen(zone),
      });
      this.adjacency.set(loc.id, new Set());
    }
    for (const waypoint of town.waypoints ?? []) {
      if (this.nodes.has(waypoint.id)) continue;
      const zone = waypoint.zone ?? null;
      this.nodes.set(waypoint.id, {
        id: waypoint.id,
        name: waypoint.name_nl,
        position: waypoint.position,
        isLocation: false,
        zone,
        isOpen: zoneIsOpen(zone),
      });
      this.adjacency.set(waypoint.id, new Set());
    }
    for (const [from, targets] of Object.entries(town.waypoint_graph ?? {})) {
      if (!this.nodes.has(from)) continue;
      for (const to of targets) {
        if (!this.nodes.has(to)) continue;
        if (!this.adjacency.has(from)) this.adjacency.set(from, new Set());
        if (!this.adjacency.has(to)) this.adjacency.set(to, new Set());
        this.adjacency.get(from)!.add(to);
        this.adjacency.get(to)!.add(from);
      }
    }
  }

  hasLocation(id: string): boolean {
    return this.locations.has(id);
  }

  /** Bestaat het knooppunt fysiek (ook als de zone nog dicht is)? */
  hasNode(id: string): boolean {
    return this.nodes.has(id);
  }

  /** Is de zone van dit knooppunt open (of heeft het knooppunt geen zone)? */
  zoneIsOpen(zoneId: string | null | undefined): boolean {
    if (!zoneId) return true;
    const zone = this.zones.get(zoneId);
    return zone ? zone.unlocked !== false : true;
  }

  zoneOf(id: string): string | null {
    return this.nodes.get(id)?.zone ?? null;
  }

  /** Open a zone in place so its gate and nodes become reachable. Idempotent. */
  unlockZone(zoneId: string): boolean {
    const zone = this.zones.get(zoneId);
    if (!zone) return false;
    const changed = zone.unlocked === false;
    zone.unlocked = true;
    for (const node of this.nodes.values()) {
      if (node.zone === zoneId) node.isOpen = true;
    }
    return changed;
  }

  isNodeOpen(id: string): boolean {
    const node = this.nodes.get(id);
    return Boolean(node && this.zoneIsOpen(node.zone));
  }

  isLocationOpen(id: string): boolean {
    return this.locations.has(id) && this.isNodeOpen(id);
  }

  /** Alle knooppunt-ids (locaties en waypoints, ook afgesloten), gesorteerd. */
  allNodeIds(): string[] {
    return [...this.nodes.keys()].sort();
  }

  /** Locaties alleen (voor UI/overzichten), gesorteerd. */
  allLocationIds(): string[] {
    return [...this.locations.keys()].sort();
  }

  /** Alleen knooppunten in een open zone, gesorteerd. */
  openNodeIds(): string[] {
    return this.allNodeIds().filter((id) => this.isNodeOpen(id));
  }

  /** Alleen locaties in een open zone, gesorteerd. */
  openLocationIds(): string[] {
    return this.allLocationIds().filter((id) => this.isNodeOpen(id));
  }

  getLocation(id: string): TownLocation {
    const loc = this.locations.get(id);
    if (!loc) throw new Error(`Onbekende locatie: ${id}`);
    return loc;
  }

  /** Knooppunt (locatie of waypoint) met positie en naam. */
  getNode(id: string): PathNode {
    const node = this.nodes.get(id);
    if (!node) throw new Error(`Onbekende locatie: ${id}`);
    return node;
  }

  locationName(id: string): string {
    return this.nodes.get(id)?.name ?? id;
  }

  /** Alle fysieke buren (ook afgesloten), gesorteerd. */
  neighbors(id: string): string[] {
    return [...(this.adjacency.get(id) ?? new Set<string>())].sort();
  }

  /** Alleen buren in open zones, gesorteerd. */
  openNeighbors(id: string): string[] {
    return this.neighbors(id).filter((neighbor) => this.isNodeOpen(neighbor));
  }

  distanceBetween(a: string, b: string): number {
    const pa = this.getNode(a).position;
    const pb = this.getNode(b).position;
    return Math.hypot(pa.x - pb.x, pa.z - pb.z);
  }

  pathDistance(path: string[]): number {
    let total = 0;
    for (let i = 1; i < path.length; i += 1) {
      total += this.distanceBetween(path[i - 1]!, path[i]!);
    }
    return total;
  }

  /** Dijkstra over open knooppunten; geeft het pad inclusief start- en eindpunt terug. */
  findPath(from: string, to: string): string[] {
    if (!this.nodes.has(from)) throw new Error(`Onbekende locatie: ${from}`);
    if (!this.nodes.has(to)) throw new Error(`Onbekende locatie: ${to}`);
    if (!this.isNodeOpen(from)) throw new Error(`Afgesloten zone: ${from}`);
    if (!this.isNodeOpen(to)) throw new Error(`Afgesloten zone: ${to}`);
    if (from === to) return [from];

    const openNodes = this.openNodeIds();
    const dist = new Map<string, number>();
    const prev = new Map<string, string | null>();
    const visited = new Set<string>();

    for (const id of openNodes) {
      dist.set(id, Number.POSITIVE_INFINITY);
      prev.set(id, null);
    }
    dist.set(from, 0);

    while (visited.size < openNodes.length) {
      let current: string | null = null;
      let currentDist = Number.POSITIVE_INFINITY;
      for (const id of openNodes) {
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

      for (const next of this.openNeighbors(current)) {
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

  /** Dichtstbijzijnde knooppunt (standaard alleen open knooppunten) voor een positie. */
  closestWaypoint(position: Vec3, openOnly = true): string {
    let best = "";
    let bestDist = Number.POSITIVE_INFINITY;
    for (const id of openOnly ? this.openNodeIds() : this.allNodeIds()) {
      const p = this.nodes.get(id)!.position;
      const d = Math.hypot(p.x - position.x, p.z - position.z);
      if (d < bestDist) {
        best = id;
        bestDist = d;
      }
    }
    return best;
  }

  /** Dichtstbijzijnde open locatie (voor o.a. `$alder`-hulpdoelen als Alder op een waypoint staat). */
  closestOpenLocation(position: Vec3): string {
    let best = "";
    let bestDist = Number.POSITIVE_INFINITY;
    for (const id of this.openLocationIds()) {
      const p = this.nodes.get(id)!.position;
      const d = Math.hypot(p.x - position.x, p.z - position.z);
      if (d < bestDist) {
        best = id;
        bestDist = d;
      }
    }
    return best;
  }
}
