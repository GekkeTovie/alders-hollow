import fs from "node:fs";
import path from "node:path";
import {
  ALDER_TERRAIN_PROFILE,
  V21_ACTOR_RADIUS,
  buildV21Collision,
  canStepHeight,
  terrainWorldFor,
  canonicalizeRoomId,
  filterMovementColliders,
  findNavPath,
  findNearestNavNode,
  indexNavGraph,
  isCircleFree,
  isTerrainWalkable,
  moveCircleV21,
  NavGrid,
  parseInteriorRoom,
  segmentIsFree,
  type ActorTerrainProfile,
  type Collider2D,
  type ExteriorCollisionConfig,
  type InteriorRoomDef,
  type MovementWorld,
  type NavNode,
  type ResolveResult,
  type V21CollisionBundle,
} from "@alders-hollow/shared";
import type { AppConfig } from "../../config";

export interface Point2D {
  x: number;
  z: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function loadExteriorConfig(configDir: string): ExteriorCollisionConfig {
  const raw = readJson(path.join(configDir, "collision-world.json"));
  if (isRecord(raw) && isRecord(raw.buildings) && Array.isArray(raw.obstacles)) {
    return raw as unknown as ExteriorCollisionConfig;
  }
  return { version: 1, buildings: {}, obstacles: [] };
}

function loadRooms(configDir: string): InteriorRoomDef[] {
  const dir = path.join(configDir, "interiors");
  if (!fs.existsSync(dir)) return [];
  const rooms: InteriorRoomDef[] = [];
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".json")).sort()) {
    const raw = readJson(path.join(dir, file));
    if (!isRecord(raw) || raw.has_interior === false) continue;
    try {
      rooms.push(parseInteriorRoom(raw));
    } catch {
      // Ongeldige kamer overslaan; de bestaande runtime blijft leidend.
    }
  }
  return rooms;
}

/**
 * Vrije beweging voor Alder en Tik op basis van de v2.1 collision-bundel.
 * Elke stap gebruikt moveCircleV21 (wall-sliding, deurportalen en hoogtefilter);
 * de nav-graaf en het navgrid zijn alleen richtinghint/fallback voor langere routes.
 */
export class MovementSystem {
  readonly bundle: V21CollisionBundle;
  /** Beweegwereld van Alder (gelijk aan het bezoekersprofiel). */
  readonly world: MovementWorld;
  private readonly town: AppConfig["town"];
  private readonly worlds = new Map<string, MovementWorld>();
  private readonly exteriorColliders: Collider2D[];
  private readonly roomColliders = new Map<string, Collider2D[]>();
  private readonly roomBounds = new Map<string, { minX: number; maxX: number; minZ: number; maxZ: number }>();
  private readonly roomNav = new Map<string, NavGrid>();
  private readonly exteriorNavs = new Map<string, NavGrid>();
  private navIndex: ReturnType<typeof indexNavGraph> | null = null;

  constructor(config: AppConfig, rooms?: InteriorRoomDef[]) {
    const configDir = path.join(config.rootDir, "apps", "server", "config");
    const exteriorConfig = loadExteriorConfig(configDir);
    const interiorRooms = rooms ?? loadRooms(configDir);
    this.bundle = buildV21Collision(config.town, exteriorConfig, interiorRooms);
    this.town = config.town;
    this.world = terrainWorldFor(config.town, ALDER_TERRAIN_PROFILE) as MovementWorld;
    this.worlds.set(ALDER_TERRAIN_PROFILE.id, this.world);
    this.exteriorColliders = filterMovementColliders(this.bundle.exterior);
    for (const [roomId, room] of Object.entries(this.bundle.interior_rooms)) {
      this.roomColliders.set(roomId, filterMovementColliders(room.colliders));
    }
    for (const room of interiorRooms) {
      const roomId = canonicalizeRoomId(room.building_id) ?? canonicalizeRoomId(room.location_id);
      if (roomId && !this.roomBounds.has(roomId)) {
        this.roomBounds.set(roomId, { ...room.room_bounds });
      }
    }
  }

  /** Fase 4 rune_pebble: extra staphoogte voor Alder buiten (max +0.04). */
  setExtraStepUp(amount: number): void {
    const extra = Math.max(0, Math.min(0.04, amount));
    const maxStepUp = ALDER_TERRAIN_PROFILE.maxStepUp + extra;
    for (const world of this.worlds.values()) world.maxStepUp = maxStepUp;
    this.world.maxStepUp = maxStepUp;
    this.exteriorNavs.clear();
  }

  /** Beweegwereld voor een profiel: dezelfde hoogtefunctie, eigen stapregels. */
  worldFor(profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): MovementWorld {
    const cached = this.worlds.get(profile.id);
    if (cached) return cached;
    const world = terrainWorldFor(this.town, profile) as MovementWorld;
    this.worlds.set(profile.id, world);
    return world;
  }

  /** Hoogte van het loopvlak binnen/buiten (binnen is de vloer vlak op 0). */
  heightAt(scope: string | null, x: number, z: number, profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): number {
    if (scope) return 0;
    const heightAt = this.worldFor(profile).heightAt;
    return heightAt ? heightAt(x, z) : 0;
  }

  roomKey(buildingId: string | null | undefined): string | null {
    if (!buildingId) return null;
    const canonical = canonicalizeRoomId(buildingId) ?? buildingId;
    return this.roomColliders.has(canonical) ? canonical : null;
  }

  private collidersFor(scope: string | null): Collider2D[] {
    if (!scope) return this.exteriorColliders;
    return this.roomColliders.get(scope) ?? [];
  }

  isFree(scope: string | null, x: number, z: number, radius = V21_ACTOR_RADIUS, profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): boolean {
    if (scope) {
      const bounds = this.roomBounds.get(scope);
      if (bounds && (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ)) return false;
      return isCircleFree(this.collidersFor(scope), x, z, radius);
    }
    if (!isTerrainWalkable(this.worldFor(profile), x, z)) return false;
    return isCircleFree(this.exteriorColliders, x, z, radius);
  }

  nearestFreePoint(scope: string | null, x: number, z: number, radius = V21_ACTOR_RADIUS): Point2D {
    if (this.isFree(scope, x, z, radius)) return { x, z };
    for (let ring = 1; ring <= 32; ring += 1) {
      const r = ring * 0.2;
      const steps = ring <= 8 ? 12 : 24;
      for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        const px = x + Math.cos(angle) * r;
        const pz = z + Math.sin(angle) * r;
        if (this.isFree(scope, px, pz, radius)) return { x: px, z: pz };
      }
    }
    return { x, z };
  }

  segmentClear(scope: string | null, ax: number, az: number, bx: number, bz: number, radius = V21_ACTOR_RADIUS, profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): boolean {
    return segmentIsFree(
      this.collidersFor(scope),
      ax,
      az,
      bx,
      bz,
      radius,
      scope ? undefined : this.worldFor(profile),
    );
  }

  move(
    scope: string | null,
    x: number,
    z: number,
    dx: number,
    dz: number,
    radius = V21_ACTOR_RADIUS,
    profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE,
  ): ResolveResult {
    if (scope) {
      return moveCircleV21(this.roomColliders.get(scope) ?? [], x, z, dx, dz, radius);
    }
    return moveCircleV21(this.bundle.exterior, x, z, dx, dz, radius, { world: this.worldFor(profile) });
  }

  /**
   * Dichtstbijzijnde vrije plek die qua hoogte bereikbaar is vanaf fromY.
   * Voorkomt een herstelstap of teleport over een klif.
   */
  reachableFreePoint(
    scope: string | null,
    x: number,
    z: number,
    fromY: number,
    radius = V21_ACTOR_RADIUS,
    profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE,
  ): Point2D {
    if (scope) return this.nearestFreePoint(scope, x, z, radius);
    const okAt = (px: number, pz: number): boolean =>
      this.isFree(null, px, pz, radius, profile) && canStepHeight(profile, fromY, this.heightAt(null, px, pz, profile));
    if (okAt(x, z)) return { x, z };
    for (let ring = 1; ring <= 48; ring += 1) {
      const r = ring * 0.2;
      const steps = ring <= 8 ? 12 : 24;
      for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        const px = x + Math.cos(angle) * r;
        const pz = z + Math.sin(angle) * r;
        if (okAt(px, pz)) return { x: px, z: pz };
      }
    }
    return { x, z };
  }

  private getExteriorNav(profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): NavGrid {
    const cached = this.exteriorNavs.get(profile.id);
    if (cached) return cached;
    const world = this.worldFor(profile);
    const nav = new NavGrid({
      bounds: {
        minX: world.bounds.minX,
        maxX: world.bounds.maxX,
        minZ: world.bounds.minZ,
        maxZ: world.bounds.maxZ,
      },
      colliders: this.exteriorColliders,
      radius: profile.radius,
      cell: 0.5,
      world,
    });
    this.exteriorNavs.set(profile.id, nav);
    return nav;
  }

  private getRoomNav(roomId: string): NavGrid | null {
    const existing = this.roomNav.get(roomId);
    if (existing) return existing;
    const bounds = this.roomBounds.get(roomId);
    if (!bounds) return null;
    const nav = new NavGrid({
      bounds,
      colliders: this.collidersFor(roomId),
      radius: V21_ACTOR_RADIUS,
      cell: 0.22,
    });
    this.roomNav.set(roomId, nav);
    return nav;
  }

  /** Kleine lokale omweg om een lantaarn/paal wanneer een rechte been net niet vrij is. */
  private detourLeg(from: Point2D, to: Point2D, radius: number, profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): Point2D[] | null {
    let best: Point2D[] | null = null;
    let bestLength = Number.POSITIVE_INFINITY;
    const anchors = [to, { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 }];
    for (const anchor of anchors) {
      for (const r of [0.65, 1.0, 1.5, 2.2]) {
        for (let i = 0; i < 16; i += 1) {
          const angle = (i / 16) * Math.PI * 2;
          const p = { x: anchor.x + Math.cos(angle) * r, z: anchor.z + Math.sin(angle) * r };
          if (!this.isFree(null, p.x, p.z, radius, profile)) continue;
          if (!this.segmentClear(null, from.x, from.z, p.x, p.z, radius, profile)) continue;
          if (!this.segmentClear(null, p.x, p.z, to.x, to.z, radius, profile)) continue;
          const length = Math.hypot(p.x - from.x, p.z - from.z) + Math.hypot(to.x - p.x, to.z - p.z);
          if (length < bestLength) {
            bestLength = length;
            best = [p, { ...to }];
          }
        }
      }
      if (best) return best;
    }
    return best;
  }

  private navGraphHint(from: Point2D, target: Point2D, radius: number, profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): Point2D[] | null {
    if (!this.navIndex) {
      this.navIndex = indexNavGraph({ nodes: this.bundle.nav_nodes, edges: this.bundle.nav_edges });
    }
    const startNode = findNearestNavNode(
      { nodes: this.bundle.nav_nodes, edges: this.bundle.nav_edges },
      from.x,
      from.z,
    );
    const endNode = findNearestNavNode(
      { nodes: this.bundle.nav_nodes, edges: this.bundle.nav_edges },
      target.x,
      target.z,
    );
    if (!startNode || !endNode || startNode.id === endNode.id) return null;
    const path = findNavPath(this.navIndex, startNode.id, endNode.id);
    if (path.length < 1) return null;
    // Navknopen kunnen op een lantaarnpaal of waypoint-midden staan; Til ze naar vrije grond.
    const points = path.map((node: NavNode) =>
      this.nearestFreePoint(null, node.position.x, node.position.z, radius),
    );
    const cleaned: Point2D[] = [];
    let cursor = from;
    for (const point of [...points, target]) {
      if (Math.hypot(point.x - cursor.x, point.z - cursor.z) < 0.05) continue;
      if (!this.segmentClear(null, cursor.x, cursor.z, point.x, point.z, radius, profile)) {
        const detour = this.detourLeg(cursor, point, radius, profile);
        if (!detour) return null;
        cleaned.push(...detour);
        cursor = detour[detour.length - 1]!;
        continue;
      }
      cleaned.push(point);
      cursor = point;
    }
    return cleaned;
  }

  private pathIsClear(scope: string | null, path: Point2D[], radius: number, profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): boolean {
    for (let i = 1; i < path.length; i += 1) {
      if (!this.segmentClear(scope, path[i - 1]!.x, path[i - 1]!.z, path[i]!.x, path[i]!.z, radius, profile)) return false;
    }
    return true;
  }

  /**
   * NavGrid werkt met celmiddens. Ligt het vrije einddoel in een cel waarvan het
   * midden net naast een collider valt, zoek dan een naburig vrij celmiddel met
   * vrij zicht op het doel.
   */
  private gridStandPoint(
    nav: NavGrid,
    scope: string | null,
    target: Point2D,
    radius: number,
    profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE,
  ): Point2D | null {
    const gx0 = Math.round((target.x - nav.bounds.minX) / nav.cell);
    const gz0 = Math.round((target.z - nav.bounds.minZ) / nav.cell);
    let best: Point2D | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let ring = 0; ring <= 3; ring += 1) {
      for (let dz = -ring; dz <= ring; dz += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const cx = nav.bounds.minX + (gx0 + dx) * nav.cell;
          const cz = nav.bounds.minZ + (gz0 + dz) * nav.cell;
          if (!nav.isFreePoint(cx, cz)) continue;
          if (!this.segmentClear(scope, cx, cz, target.x, target.z, radius, profile)) continue;
          const dist = Math.hypot(cx - target.x, cz - target.z);
          if (dist < bestDist) {
            bestDist = dist;
            best = { x: cx, z: cz };
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  private gridRoute(scope: string | null, nav: NavGrid, start: Point2D, target: Point2D, radius: number, profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE): Point2D[] {
    // Een vrij punt kan in een cel vallen waarvan het celmiddel door een collider
    // bezet is (bijv. naast een lantaarn). Snap het startpunt naar een vrij
    // celmiddel met vrij zicht, anders valt NavGrid.findPath terug op een
    // rechte lijn die niet vrij is.
    const startStand = this.gridStandPoint(nav, scope, start, radius, profile);
    if (!startStand) return [];
    const withStart = (path: Point2D[]): Point2D[] => {
      if (path.length === 0) return path;
      const first = path[0]!;
      if (Math.hypot(first.x - start.x, first.z - start.z) <= 0.01) return path;
      return [start, ...path];
    };
    const direct = nav.findPath(startStand, target, 12_000);
    const directPath = withStart(direct);
    if (direct.length >= 2 && this.pathIsClear(scope, directPath, radius, profile)) {
      const last = directPath[directPath.length - 1]!;
      if (Math.hypot(last.x - target.x, last.z - target.z) <= 0.01) return directPath;
      if (this.segmentClear(scope, last.x, last.z, target.x, target.z, radius, profile)) return [...directPath, target];
    }
    const stand = this.gridStandPoint(nav, scope, target, radius, profile);
    if (!stand) return [];
    const base = nav.findPath(startStand, stand, 12_000);
    const basePath = withStart(base);
    if (base.length < 2 || !this.pathIsClear(scope, basePath, radius, profile)) return [];
    const last = basePath[basePath.length - 1]!;
    if (Math.hypot(last.x - target.x, last.z - target.z) <= 0.01) return basePath;
    if (this.segmentClear(scope, last.x, last.z, target.x, target.z, radius, profile)) return [...basePath, target];
    return [];
  }

  /**
   * Route van A naar B: eerst rechtstreeks als de lijn vrij is, anders de
   * nav-graaf als richtinghint en als laatste het navgrid (string-pulling).
   * Geeft punten inclusief start- en eindpunt, of [] als er geen route is.
   */
  planRoute(
    scope: string | null,
    from: Point2D,
    to: Point2D,
    radius = V21_ACTOR_RADIUS,
    profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE,
  ): Point2D[] {
    const start = this.nearestFreePoint(scope, from.x, from.z, radius);
    const target = this.nearestFreePoint(scope, to.x, to.z, radius);
    if (this.segmentClear(scope, start.x, start.z, target.x, target.z, radius, profile)) {
      return [start, target];
    }
    if (!scope) {
      const hint = this.navGraphHint(start, target, radius, profile);
      if (hint) {
        const hinted = [start, ...hint];
        const lastHint = hinted[hinted.length - 1]!;
        if (Math.hypot(lastHint.x - target.x, lastHint.z - target.z) > 0.05) hinted.push(target);
        if (this.pathIsClear(null, hinted, radius, profile)) return hinted;
      }
      return this.gridRoute(null, this.getExteriorNav(profile), start, target, radius, profile);
    }
    const nav = this.getRoomNav(scope);
    if (!nav) return [];
    return this.gridRoute(scope, nav, start, target, radius, profile);
  }

  /** Eerste vrije plek in de buurt voor een willekeurig zwerfdoel. */
  randomFreePointNear(
    scope: string | null,
    around: Point2D,
    rng: () => number,
    minRadius = 3,
    maxRadius = 12,
    radius = V21_ACTOR_RADIUS,
    profile: ActorTerrainProfile = ALDER_TERRAIN_PROFILE,
  ): Point2D {
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const distance = minRadius + rng() * Math.max(0.1, maxRadius - minRadius);
      const angle = rng() * Math.PI * 2;
      const x = around.x + Math.cos(angle) * distance;
      const z = around.z + Math.sin(angle) * distance;
      if (
        this.isFree(scope, x, z, radius, profile) &&
        (scope || canStepHeight(profile, this.heightAt(null, around.x, around.z, profile), this.heightAt(null, x, z, profile)))
      ) {
        return { x, z };
      }
    }
    return this.nearestFreePoint(scope, around.x + (rng() - 0.5) * 4, around.z + (rng() - 0.5) * 4, radius);
  }
}
