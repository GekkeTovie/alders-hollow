import type { BridgeZone, TownBounds, TownLayout, Vec3, WaterZone } from "./types.js";
import { isWalkable, pointInWater, pointNearBridge, pointOnBridge } from "./world.js";
import { canStepHeight, type ActorTerrainProfile } from "./terrain.js";

/**
 * Gedeeld 2D-collision- en navigatiesysteem voor Alder's Hollow.
 * Werkt voor de speler (capsule/straal met wall-sliding), voor Alder (NavGrid)
 * en voor de HTML-scene (debug-wireframes). Geen DOM- of Three.js-afhankelijkheden.
 */

export type ColliderTag =
  | "building"
  | "wall"
  | "door"
  | "prop"
  | "furniture"
  | "obstacle"
  | "lantern"
  | "fence"
  | "tree"
  | "rock"
  | "trigger";

export interface CircleCollider {
  id: string;
  type: "circle";
  x: number;
  z: number;
  radius: number;
  tag?: ColliderTag | string;
  /** Optionele hoogte voor debug-weergave. */
  height?: number;
  /** Puur decoratief (vloerkleed, muurdecoratie): blokkeert nooit. */
  walkable?: boolean;
}

export interface BoxCollider {
  id: string;
  type: "box";
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  /** Rotatie om de Y-as in radialen (standaard 0 = assen uitgelijnd). */
  rotation?: number;
  tag?: ColliderTag | string;
  height?: number;
  walkable?: boolean;
}

export type Collider2D = CircleCollider | BoxCollider;

export interface Rect2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface DoorGap {
  x: number;
  z: number;
  width: number;
  /** Zichtbare deuropening; standaard 2,25 zoals de interieurdeuren. */
  height?: number;
}

export interface DoorTrigger {
  id: string;
  building_id: string;
  x: number;
  z: number;
  radius: number;
  /** true = binnentrigger (naar buiten), false = buitentrigger (naar binnen). */
  inside?: boolean;
}

export interface ExteriorBuildingDef {
  location_id: string;
  building_id: string | null;
  label_nl?: string;
  footprint: Rect2D;
  door?: DoorGap;
  /** Muurdikte in meters (standaard 0,35). */
  wall_thickness?: number;
}

export interface ExteriorCollisionConfig {
  version: number;
  buildings: Record<string, ExteriorBuildingDef>;
  obstacles: Collider2D[];
}

export interface ExteriorCollisionResult {
  colliders: Collider2D[];
  triggers: DoorTrigger[];
}

export interface MovementWorld {
  bounds: TownBounds;
  water?: WaterZone[];
  bridges?: BridgeZone[];
  /** Als true (buitenwereld) gelden de wereldgrenzen en het water/de brug. */
  useTerrain?: boolean;
  /** Hoogte van het loopvlak (grond, brugdek, trappen) voor hoogtecollisie. */
  heightAt?: (x: number, z: number) => number;
  /** Maximale stap omhoog per beweging (standaard 0,34 m). */
  maxStepUp?: number;
  /** Maximale stap omlaag per beweging (standaard 0,72 m). */
  maxStepDown?: number;
}

export interface ResolveResult {
  x: number;
  z: number;
  collided: boolean;
  colliderIds: string[];
}

const EPS = 1e-6;
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function isActive(collider: Collider2D): boolean {
  if (collider.walkable) return false;
  if (collider.type === "circle") return Number.isFinite(collider.radius) && collider.radius > 0;
  return Number.isFinite(collider.halfW) && Number.isFinite(collider.halfD) && collider.halfW > 0 && collider.halfD > 0;
}

/** Ligt het punt (x,z) binnen de collider (met optionele marge)? */
export function pointInCollider(collider: Collider2D, x: number, z: number, margin = 0): boolean {
  if (collider.type === "circle") {
    const rr = collider.radius + margin;
    return (x - collider.x) ** 2 + (z - collider.z) ** 2 <= rr * rr;
  }
  const angle = collider.rotation ?? 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = x - collider.x;
  const dz = z - collider.z;
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  return Math.abs(lx) <= collider.halfW + margin && Math.abs(lz) <= collider.halfD + margin;
}

/**
 * Duwt een cirkel (x,z,radius) uit één collider. Geeft de nieuwe positie en of
 * er een overlap was. Voor een box wordt de kleinste uitweg gekozen; daardoor
 * glijdt de cirkel vanzelf langs muren en meubels.
 */
export function pushOutOfCollider(
  collider: Collider2D,
  x: number,
  z: number,
  radius: number,
): { x: number; z: number; hit: boolean } {
  if (!isActive(collider)) return { x, z, hit: false };

  if (collider.type === "circle") {
    const dx = x - collider.x;
    const dz = z - collider.z;
    const minDist = collider.radius + radius;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) return { x, z, hit: false };
    const dist = Math.sqrt(distSq);
    if (dist < EPS) {
      // Exact in het middelpunt: kies een vaste richting.
      return { x: collider.x + minDist, z: collider.z, hit: true };
    }
    const push = minDist - dist;
    return { x: x + (dx / dist) * push, z: z + (dz / dist) * push, hit: true };
  }

  const angle = collider.rotation ?? 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = x - collider.x;
  const dz = z - collider.z;
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  const hw = collider.halfW;
  const hd = collider.halfD;

  const closestX = clamp(lx, -hw, hw);
  const closestZ = clamp(lz, -hd, hd);
  const ox = lx - closestX;
  const oz = lz - closestZ;
  const distSq = ox * ox + oz * oz;

  let nx = lx;
  let nz = lz;
  if (distSq > EPS) {
    if (distSq >= radius * radius) return { x, z, hit: false };
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    nx = lx + (ox / dist) * push;
    nz = lz + (oz / dist) * push;
  } else {
    // Middelpunt zit in de box: duw naar de dichtstbijzijnde zijde.
    const penX = hw - Math.abs(lx);
    const penZ = hd - Math.abs(lz);
    if (penX < penZ) {
      nx = lx >= 0 ? hw + radius : -hw - radius;
    } else {
      nz = lz >= 0 ? hd + radius : -hd - radius;
    }
  }
  // Terug naar wereldcoördinaten.
  const wx = nx * c - nz * s;
  const wz = nx * s + nz * c;
  return { x: collider.x + wx, z: collider.z + wz, hit: true };
}

/** Is de cirkel vrij van alle actieve colliders? */
export function isCircleFree(colliders: Collider2D[], x: number, z: number, radius: number): boolean {
  for (const collider of colliders) {
    if (!isActive(collider)) continue;
    if (pointInCollider(collider, x, z, radius - EPS)) return false;
  }
  return true;
}

/** Terreinregel: binnen de grenzen, niet in het water en alleen op de brug over water. */
export function isTerrainWalkable(world: MovementWorld, x: number, z: number): boolean {
  const b = world.bounds;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  const water = world.water ?? [];
  const bridges = world.bridges ?? [];
  if (water.length === 0) return true;
  return isWalkable({ bounds: b, water, bridges }, x, z);
}

/**
 * Resolve een cirkel tegen alle colliders (iteratief, zodat hoeken en
 * overlappende colliders netjes tot rust komen).
 */
export function resolveCircle(
  colliders: Collider2D[],
  x: number,
  z: number,
  radius: number,
  iterations = 4,
): ResolveResult {
  let px = x;
  let pz = z;
  let collided = false;
  const hits = new Set<string>();
  for (let pass = 0; pass < iterations; pass += 1) {
    let moved = false;
    for (const collider of colliders) {
      const result = pushOutOfCollider(collider, px, pz, radius);
      if (result.hit) {
        px = result.x;
        pz = result.z;
        moved = true;
        collided = true;
        hits.add(collider.id);
      }
    }
    if (!moved) break;
  }
  return { x: px, z: pz, collided, colliderIds: [...hits] };
}

/**
 * Verplaats een cirkel met wall-sliding. De beweging wordt in kleine substappen
 * uitgevoerd; botsingen schuiven de cirkel langs de collider in plaats van
 * hem vast te zetten. In de buitenwereld blijven grenzen en water gelden.
 */
export function moveCircle(
  colliders: Collider2D[],
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  world?: MovementWorld,
): ResolveResult {
  const useTerrain = Boolean(world?.useTerrain && world.bounds);
  const length = Math.hypot(dx, dz);
  if (length < EPS) {
    return resolveCircle(colliders, x, z, radius);
  }
  const maxStep = Math.max(0.04, Math.min(radius * 0.5, 0.18));
  const steps = Math.min(96, Math.max(1, Math.ceil(length / maxStep)));
  let px = x;
  let pz = z;
  let collided = false;
  const hits = new Set<string>();
  const sx = dx / steps;
  const sz = dz / steps;

  const trySpot = (tx: number, tz: number): { x: number; z: number; ok: boolean } => {
    let cx = tx;
    let cz = tz;
    if (useTerrain && world && !isTerrainWalkable(world, cx, cz)) {
      return { x: px, z: pz, ok: false };
    }
    const resolved = resolveCircle(colliders, cx, cz, radius);
    if (resolved.collided) {
      for (const id of resolved.colliderIds) hits.add(id);
    }
    cx = resolved.x;
    cz = resolved.z;
    if (useTerrain && world && !isTerrainWalkable(world, cx, cz)) {
      return { x: px, z: pz, ok: false };
    }
    if (useTerrain && world?.heightAt) {
      const h0 = world.heightAt(px, pz);
      const h1 = world.heightAt(cx, cz);
      const maxUp = world.maxStepUp ?? 0.34;
      const maxDown = world.maxStepDown ?? 0.72;
      if (h1 - h0 > maxUp + 1e-6 || h0 - h1 > maxDown + 1e-6) {
        return { x: px, z: pz, ok: false };
      }
    }
    return { x: cx, z: cz, ok: true };
  };

  for (let i = 0; i < steps; i += 1) {
    const targetX = px + sx;
    const targetZ = pz + sz;
    const direct = trySpot(targetX, targetZ);
    if (direct.ok && Math.hypot(direct.x - targetX, direct.z - targetZ) < 0.02) {
      if (Math.hypot(direct.x - targetX, direct.z - targetZ) > 0.005) collided = true;
      px = direct.x;
      pz = direct.z;
      continue;
    }
    // Geen schone directe stap: probeer de assen apart (wall-sliding).
    const xFirst = trySpot(targetX, pz);
    const zFirst = trySpot(px, targetZ);
    let bestX = px;
    let bestZ = pz;
    if (xFirst.ok && zFirst.ok) {
      const dX = Math.hypot(xFirst.x - targetX, xFirst.z - pz);
      const dZ = Math.hypot(zFirst.x - px, zFirst.z - targetZ);
      if (dX <= dZ + EPS) {
        bestX = xFirst.x;
        bestZ = xFirst.z;
      } else {
        bestX = zFirst.x;
        bestZ = zFirst.z;
      }
    } else if (xFirst.ok) {
      bestX = xFirst.x;
      bestZ = xFirst.z;
    } else if (zFirst.ok) {
      bestX = zFirst.x;
      bestZ = zFirst.z;
    } else if (direct.ok) {
      bestX = direct.x;
      bestZ = direct.z;
    }
    if (Math.hypot(bestX - px, bestZ - pz) < EPS) {
      collided = true;
      break;
    }
    if (Math.hypot(bestX - targetX, bestZ - targetZ) > 0.02) collided = true;
    px = bestX;
    pz = bestZ;
  }
  return { x: px, z: pz, collided, colliderIds: [...hits] };
}

/**
 * Snijdt een rechthoekige voetafdruk in wandboxen met een vrije deuropening.
 * De deurzijde wordt bepaald door de kleinste afstand van de deur tot een zijde.
 */
export function wallBoxesWithDoor(
  prefix: string,
  rect: Rect2D,
  door: DoorGap | undefined,
  thickness = 0.35,
  tag: ColliderTag | string = "wall",
): BoxCollider[] {
  const { minX, maxX, minZ, maxZ } = rect;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const halfT = Math.max(0.08, thickness / 2);
  const boxes: BoxCollider[] = [];

  if (!door) {
    // Geen deur: een gesloten blok (open buitenlocaties zijn niet betreedbaar).
    boxes.push({ id: `${prefix}:solid`, type: "box", x: cx, z: cz, halfW: width / 2, halfD: depth / 2, tag });
    return boxes;
  }

  const dSouth = Math.abs(door.z - maxZ);
  const dNorth = Math.abs(door.z - minZ);
  const dEast = Math.abs(door.x - maxX);
  const dWest = Math.abs(door.x - minX);
  const side = Math.min(dSouth, dNorth, dEast, dWest);
  const gapHalf = Math.max(0.45, door.width / 2);

  if (side === dSouth || side === dNorth) {
    const z = side === dSouth ? maxZ : minZ;
    const name = side === dSouth ? "south" : "north";
    const leftEnd = clamp(door.x - gapHalf, minX, maxX);
    const rightStart = clamp(door.x + gapHalf, minX, maxX);
    if (leftEnd - minX > 0.05) {
      boxes.push({
        id: `${prefix}:${name}:left`,
        type: "box",
        x: (minX + leftEnd) / 2,
        z,
        halfW: (leftEnd - minX) / 2 + halfT,
        halfD: halfT,
        tag,
      });
    }
    if (maxX - rightStart > 0.05) {
      boxes.push({
        id: `${prefix}:${name}:right`,
        type: "box",
        x: (rightStart + maxX) / 2,
        z,
        halfW: (maxX - rightStart) / 2 + halfT,
        halfD: halfT,
        tag,
      });
    }
    const otherZ = side === dSouth ? minZ : maxZ;
    boxes.push({
      id: `${prefix}:${side === dSouth ? "north" : "south"}`,
      type: "box",
      x: cx,
      z: otherZ,
      halfW: width / 2 + halfT,
      halfD: halfT,
      tag,
    });
    boxes.push(
      { id: `${prefix}:west`, type: "box", x: minX, z: cz, halfW: halfT, halfD: depth / 2 + halfT, tag },
      { id: `${prefix}:east`, type: "box", x: maxX, z: cz, halfW: halfT, halfD: depth / 2 + halfT, tag },
    );
    return boxes;
  }

  // Deur op oost- of westzijde.
  const x = side === dEast ? maxX : minX;
  const name = side === dEast ? "east" : "west";
  const frontEnd = clamp(door.z - gapHalf, minZ, maxZ);
  const backStart = clamp(door.z + gapHalf, minZ, maxZ);
  if (frontEnd - minZ > 0.05) {
    boxes.push({
      id: `${prefix}:${name}:front`,
      type: "box",
      x,
      z: (minZ + frontEnd) / 2,
      halfW: halfT,
      halfD: (frontEnd - minZ) / 2 + halfT,
      tag,
    });
  }
  if (maxZ - backStart > 0.05) {
    boxes.push({
      id: `${prefix}:${name}:back`,
      type: "box",
      x,
      z: (backStart + maxZ) / 2,
      halfW: halfT,
      halfD: (maxZ - backStart) / 2 + halfT,
      tag,
    });
  }
  const otherX = side === dEast ? minX : maxX;
  boxes.push({
    id: `${prefix}:${side === dEast ? "west" : "east"}`,
    type: "box",
    x: otherX,
    z: cz,
    halfW: halfT,
    halfD: depth / 2 + halfT,
    tag,
  });
  boxes.push(
    { id: `${prefix}:north`, type: "box", x: cx, z: minZ, halfW: width / 2 + halfT, halfD: halfT, tag },
    { id: `${prefix}:south`, type: "box", x: cx, z: maxZ, halfW: width / 2 + halfT, halfD: halfT, tag },
  );
  return boxes;
}

/** Lantaarnpalen die TownWorld altijd plaatst (los van locatie-/waypointlantaarns). */
export const FIXED_LANTERN_SPOTS: ReadonlyArray<{ x: number; z: number; height?: number }> = [
  { x: -4.75, z: -20.5, height: 2.9 },
  { x: 5.25, z: -20.5, height: 2.9 },
  { x: -13.5, z: -20, height: 2.8 },
  { x: 13.5, z: -20, height: 2.85 },
  { x: -8.25, z: 9.5, height: 2.7 },
  { x: 8.75, z: 8, height: 2.8 },
  { x: -21, z: 20.25, height: 2.75 },
  { x: 20.75, z: 22, height: 2.8 },
];

/** Alle lantaarnposities die de scene tekent (zelfde dedupe als TownWorld). */
export function collectLanternSpots(town: Pick<TownLayout, "locations" | "waypoints">): { x: number; z: number }[] {
  const spots: { x: number; z: number }[] = [];
  const seen = new Set<string>();
  const add = (x: number, z: number): void => {
    const key = `${Math.round(x * 10)}|${Math.round(z * 10)}`;
    if (seen.has(key)) return;
    seen.add(key);
    spots.push({ x, z });
  };
  for (const spot of FIXED_LANTERN_SPOTS) add(spot.x, spot.z);
  for (const wp of town.waypoints ?? []) if (wp.lantern) add(wp.position.x, wp.position.z);
  for (const loc of town.locations) for (const spot of loc.lanterns ?? []) add(spot.x, spot.z);
  return spots;
}

/**
 * Bouwt de buitenwereld-colliders uit config + lantaarnposities uit town-layout.
 * Gebouwen krijgen stevige muren met een vrije deuropening; de deurtrigger wijst
 * naar binnen als het gebouw een interieur heeft.
 */
export function buildExteriorColliders(
  town: Pick<TownLayout, "locations" | "waypoints" | "bounds">,
  config: ExteriorCollisionConfig,
): ExteriorCollisionResult {
  const colliders: Collider2D[] = [];
  const triggers: DoorTrigger[] = [];

  for (const [key, building] of Object.entries(config.buildings)) {
    const prefix = `building:${key}`;
    const wallThickness = building.wall_thickness ?? 0.35;
    colliders.push(...wallBoxesWithDoor(prefix, building.footprint, building.door, wallThickness, "building"));
    if (building.door) {
      const { door } = building;
      triggers.push({
        id: `door:${key}:outside`,
        building_id: building.building_id ?? key,
        x: door.x,
        z: door.z,
        // Zelfde standaardstraal als de binnendeurtrigger uit interieurs/*.json.
        radius: Math.min(0.85, Math.max(0.45, door.width * 0.55)),
        inside: false,
      });
      // Onzichtbare deurlatei: alleen voor debug (niet blokkerend).
      colliders.push({
        id: `${prefix}:doorlintel`,
        type: "box",
        x: door.x,
        z: door.z,
        halfW: door.width / 2,
        halfD: wallThickness / 2,
        height: door.height ?? 2.25,
        tag: "door",
        walkable: true,
      });
    }
  }

  for (const obstacle of config.obstacles ?? []) {
    if (obstacle.walkable) continue;
    colliders.push(obstacle);
  }

  // Decoratieve TRELLIS-props buiten: alleen meubels/obstakels met een collider blokkeren.
  for (const loc of town.locations ?? []) {
    for (const decor of loc.decor ?? []) {
      if (!decor.collider) continue;
      const id = `decor:${loc.id}:${decor.id}`;
      const padding = decor.collider.padding ?? 0.05;
      const x = loc.position.x + decor.position[0];
      const z = loc.position.z + decor.position[2];
      const scale = decor.scale ?? 1;
      if (decor.collider.type === "cylinder") {
        colliders.push({
          id,
          type: "circle",
          x,
          z,
          radius: Math.max(0.08, (decor.collider.radius ?? 0.25) * scale + padding),
          height: decor.collider.height ?? 1,
          tag: "prop",
        });
      } else {
        colliders.push({
          id,
          type: "box",
          x,
          z,
          halfW: Math.max(0.05, ((decor.collider.width ?? 0.6) * scale) / 2 + padding),
          halfD: Math.max(0.05, ((decor.collider.depth ?? 0.6) * scale) / 2 + padding),
          rotation: decor.rotation_y ?? 0,
          height: decor.collider.height ?? 1,
          tag: "prop",
        });
      }
    }
  }

  for (const spot of collectLanternSpots(town)) {
    colliders.push({
      id: `lantern:${Math.round(spot.x * 10)}:${Math.round(spot.z * 10)}`,
      type: "circle",
      x: spot.x,
      z: spot.z,
      radius: 0.21,
      height: 3.2,
      tag: "lantern",
    });
  }

  return { colliders, triggers };
}

/** True als een lijnstuk vrij is voor een cirkel (voor NavGrid-string-pulling). */
export function segmentIsFree(
  colliders: Collider2D[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
  world?: MovementWorld,
): boolean {
  const length = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(length / 0.14));
  const useTerrain = Boolean(world?.useTerrain && world.bounds);
  const heightAt = world?.heightAt;
  const maxUp = world?.maxStepUp ?? 0.34;
  const maxDown = world?.maxStepDown ?? 0.72;
  let prevH: number | null = null;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (useTerrain && world && !isTerrainWalkable(world, x, z)) return false;
    if (!isCircleFree(colliders, x, z, radius)) return false;
    if (heightAt) {
      const h = heightAt(x, z);
      if (prevH !== null && (h - prevH > maxUp + 1e-6 || prevH - h > maxDown + 1e-6)) return false;
      prevH = h;
    }
  }
  return true;
}

export interface NavGridOptions {
  bounds: Rect2D;
  colliders: Collider2D[];
  /** Karakterstraal (standaard 0,34). */
  radius?: number;
  /** Celgrootte in meters (standaard 0,3). */
  cell?: number;
  /** Optionele terreinregels (buitenwereld: water/brug). */
  world?: MovementWorld;
}

interface GridNode {
  gx: number;
  gz: number;
}

/**
 * Eenvoudige 2D-navgrid met A* (8 richtingen, geen diagonale hoekafsnijding) en
 * string-pulling. Wordt gebruikt door Alder binnen kamers en door de server
 * voor collision-bewuste routes in de buitenwereld.
 */
export class NavGrid {
  readonly bounds: Rect2D;
  readonly cell: number;
  readonly radius: number;
  readonly cols: number;
  readonly rows: number;
  private readonly blocked: Uint8Array;
  /** Hoogte per cel (alleen buitenwereld met heightAt); gebruikt voor stapregels in A*. */
  private readonly heights: Float32Array | null;
  /** Cellen dicht bij water/brug of bij een geblokkeerde cel: daar extra randcontrole. */
  private readonly nearWater: Uint8Array | null;
  private readonly nearBlocked: Uint8Array;
  private readonly colliders: Collider2D[];
  private readonly world?: MovementWorld;

  constructor(options: NavGridOptions) {
    this.bounds = { ...options.bounds };
    this.colliders = options.colliders;
    this.radius = Math.max(0.05, options.radius ?? 0.34);
    this.cell = Math.max(0.12, options.cell ?? 0.3);
    const width = Math.max(0, this.bounds.maxX - this.bounds.minX);
    const depth = Math.max(0, this.bounds.maxZ - this.bounds.minZ);
    this.cols = Math.max(1, Math.ceil(width / this.cell) + 1);
    this.rows = Math.max(1, Math.ceil(depth / this.cell) + 1);
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.world = options.world;
    const heightAt = options.world?.heightAt;
    this.heights = heightAt ? new Float32Array(this.cols * this.rows) : null;

    for (let gz = 0; gz < this.rows; gz += 1) {
      for (let gx = 0; gx < this.cols; gx += 1) {
        const { x, z } = this.cellCenter(gx, gz);
        const outside = x < this.bounds.minX || x > this.bounds.maxX || z < this.bounds.minZ || z > this.bounds.maxZ;
        let free = !outside;
        if (free && options.world?.useTerrain && !isTerrainWalkable(options.world, x, z)) free = false;
        if (free) free = isCircleFree(this.colliders, x, z, this.radius);
        const idx = gz * this.cols + gx;
        this.blocked[idx] = free ? 0 : 1;
        if (this.heights && heightAt) this.heights[idx] = heightAt(x, z);
      }
    }
    this.nearBlocked = new Uint8Array(this.cols * this.rows);
    for (let gz = 0; gz < this.rows; gz += 1) {
      for (let gx = 0; gx < this.cols; gx += 1) {
        let near = false;
        for (let dz = -1; dz <= 1 && !near; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (this.isBlocked(gx + dx, gz + dz)) {
              near = true;
              break;
            }
          }
        }
        this.nearBlocked[gz * this.cols + gx] = near ? 1 : 0;
      }
    }
    const world = options.world;
    if (world?.useTerrain && ((world.water?.length ?? 0) > 0 || (world.bridges?.length ?? 0) > 0)) {
      this.nearWater = new Uint8Array(this.cols * this.rows);
      for (let gz = 0; gz < this.rows; gz += 1) {
        for (let gx = 0; gx < this.cols; gx += 1) {
          const { x, z } = this.cellCenter(gx, gz);
          const wet = (world.water ?? []).some((w) => {
            const nx = (x - w.x) / Math.max(0.001, w.rx);
            const nz = (z - w.z) / Math.max(0.001, w.rz);
            return nx * nx + nz * nz <= 1.6 * 1.6;
          });
          const bridge = (world.bridges ?? []).some((br) => pointOnBridge({ bridges: [br] }, x, z));
          this.nearWater[gz * this.cols + gx] = wet || bridge ? 1 : 0;
        }
      }
    } else {
      this.nearWater = null;
    }
  }

  /**
   * Mag een stap van cel a naar cel b qua hoogte? De stapregels gelden per
   * bewegingssubstap (max ~0,17 m); een cel is groter, dus het toegestane
   * hoogteverschil schaalt mee met de afstand. Zo blijven echte hellingen
   * beloopbaar en blokkeren kliffen nog steeds.
   */
  private heightStepAllowedValues(from: number, to: number, distance: number): boolean {
    const subStep = Math.max(0.04, Math.min(this.radius * 0.5, 0.18));
    const scale = distance > subStep ? distance / subStep : 1;
    const up = to - from;
    const maxUp = (this.world?.maxStepUp ?? 0.34) * scale;
    const maxDown = (this.world?.maxStepDown ?? 0.72) * scale;
    return up <= maxUp + 1e-6 && -up <= maxDown + 1e-6;
  }

  /** Mag een celovergang qua hoogte, water en brug? */
  private edgeAllowed(from: GridNode, dx: number, dz: number): boolean {
    const fromIdx = from.gz * this.cols + from.gx;
    const toGx = from.gx + dx;
    const toGz = from.gz + dz;
    const toIdx = toGz * this.cols + toGx;
    const edgeDist = Math.hypot(dx, dz) * this.cell;
    // Snelle hoogtecheck op de celhoogten (schaalt mee met de celafstand).
    if (this.heights && !this.heightStepAllowedValues(this.heights[fromIdx]!, this.heights[toIdx]!, edgeDist)) {
      return false;
    }
    const fromCenter = this.cellCenter(from.gx, from.gz);
    const checkCollider = this.nearBlocked[fromIdx] === 1 || this.nearBlocked[toIdx] === 1;
    const checkTerrain = this.nearWater !== null && (this.nearWater[fromIdx] === 1 || this.nearWater[toIdx] === 1);
    if (!checkCollider && !checkTerrain) return true;
    const midX = fromCenter.x + dx * this.cell * 0.5;
    const midZ = fromCenter.z + dz * this.cell * 0.5;
    if (checkCollider && !isCircleFree(this.colliders, midX, midZ, this.radius)) return false;
    if (checkTerrain) {
      const heightAt = this.world?.heightAt;
      let prevH: number | null = this.heights ? this.heights[fromIdx]! : null;
      for (let i = 1; i <= 4; i += 1) {
        const t = i / 4;
        const x = fromCenter.x + dx * this.cell * t;
        const z = fromCenter.z + dz * this.cell * t;
        if (this.world?.useTerrain && !isTerrainWalkable(this.world, x, z)) return false;
        if (heightAt) {
          const h = heightAt(x, z);
          if (prevH !== null && !this.heightStepAllowedValues(prevH, h, edgeDist / 4)) return false;
          prevH = h;
        }
      }
    }
    return true;
  }

  private cellCenter(gx: number, gz: number): { x: number; z: number } {
    return {
      x: this.bounds.minX + gx * this.cell,
      z: this.bounds.minZ + gz * this.cell,
    };
  }

  private toCell(x: number, z: number): GridNode {
    return {
      gx: clamp(Math.round((x - this.bounds.minX) / this.cell), 0, this.cols - 1),
      gz: clamp(Math.round((z - this.bounds.minZ) / this.cell), 0, this.rows - 1),
    };
  }

  private isBlocked(gx: number, gz: number): boolean {
    if (gx < 0 || gz < 0 || gx >= this.cols || gz >= this.rows) return true;
    return this.blocked[gz * this.cols + gx] === 1;
  }

  /** Dichtstbijzijnde vrije cel rond een punt (spiraalzoektocht). */
  nearestFreeCell(x: number, z: number, maxRing = 8): GridNode | null {
    const start = this.toCell(x, z);
    if (!this.isBlocked(start.gx, start.gz)) return start;
    let best: GridNode | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let ring = 1; ring <= maxRing; ring += 1) {
      for (let dz = -ring; dz <= ring; dz += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const gx = start.gx + dx;
          const gz = start.gz + dz;
          if (this.isBlocked(gx, gz)) continue;
          const c = this.cellCenter(gx, gz);
          const dist = Math.hypot(c.x - x, c.z - z);
          if (dist < bestDist) {
            bestDist = dist;
            best = { gx, gz };
          }
        }
      }
      if (best) return best;
    }
    return best;
  }

  /** Is de exacte positie vrij (inclusief terreinregels)? */
  isFreePoint(x: number, z: number): boolean {
    if (x < this.bounds.minX || x > this.bounds.maxX || z < this.bounds.minZ || z > this.bounds.maxZ) return false;
    if (this.world?.useTerrain && !isTerrainWalkable(this.world, x, z)) return false;
    return isCircleFree(this.colliders, x, z, this.radius);
  }

  /** Trekt een vrije startpositie zoveel mogelijk naar het gewenste punt toe. */
  nearestFreePoint(x: number, z: number, maxRing = 8): { x: number; z: number } {
    if (this.isFreePoint(x, z)) return { x, z };
    const cell = this.nearestFreeCell(x, z, maxRing);
    if (!cell) return { x, z };
    return this.cellCenter(cell.gx, cell.gz);
  }

  /** A*-pad tussen twee wereldpunten; geeft een gesmoothde lijst punten (incl. eindpunt). */
  findPath(
    from: { x: number; z: number },
    to: { x: number; z: number },
    maxVisited = 12000,
  ): { x: number; z: number }[] {
    const target = this.nearestFreePoint(to.x, to.z);
    const startPoint = this.nearestFreePoint(from.x, from.z);
    if (segmentIsFree(this.colliders, startPoint.x, startPoint.z, target.x, target.z, this.radius, this.world)) {
      return [startPoint, target];
    }
    const start = this.toCell(startPoint.x, startPoint.z);
    const goal = this.toCell(target.x, target.z);
    if (this.isBlocked(start.gx, start.gz) || this.isBlocked(goal.gx, goal.gz)) {
      return [startPoint, target];
    }

    const total = this.cols * this.rows;
    const gScore = new Float32Array(total).fill(Number.POSITIVE_INFINITY);
    const fScore = new Float32Array(total).fill(Number.POSITIVE_INFINITY);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const open: number[] = [];
    const startIdx = start.gz * this.cols + start.gx;
    const goalIdx = goal.gz * this.cols + goal.gx;
    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(goal.gx - start.gx, goal.gz - start.gz);
    open.push(startIdx);

    const dirs = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, Math.SQRT2],
      [1, -1, Math.SQRT2],
      [-1, 1, Math.SQRT2],
      [-1, -1, Math.SQRT2],
    ] as const;

    let visited = 0;
    let found = false;
    while (open.length > 0 && visited < maxVisited) {
      let bestIndex = 0;
      for (let i = 1; i < open.length; i += 1) {
        if (fScore[open[i]!]! < fScore[open[bestIndex]!]!) bestIndex = i;
      }
      const current = open.splice(bestIndex, 1)[0]!;
      if (closed[current]) continue;
      closed[current] = 1;
      visited += 1;
      if (current === goalIdx) {
        found = true;
        break;
      }
      const cgx = current % this.cols;
      const cgz = Math.floor(current / this.cols);
      for (const [dx, dz, cost] of dirs) {
        const nx = cgx + dx;
        const nz = cgz + dz;
        if (this.isBlocked(nx, nz)) continue;
        // Geen diagonale hoekafsnijding door een dichte buurcel.
        if (dx !== 0 && dz !== 0) {
          if (this.isBlocked(cgx + dx, cgz) || this.isBlocked(cgx, cgz + dz)) continue;
        }
        const next = nz * this.cols + nx;
        if (closed[next]) continue;
        if (!this.edgeAllowed({ gx: cgx, gz: cgz }, dx, dz)) continue;
        const tentative = gScore[current]! + cost;
        if (tentative < gScore[next]!) {
          cameFrom[next] = current;
          gScore[next] = tentative;
          fScore[next] = tentative + Math.hypot(goal.gx - nx, goal.gz - nz);
          open.push(next);
        }
      }
    }
    if (!found) return [];

    const cells: number[] = [];
    let cursor = goalIdx;
    while (cursor !== -1) {
      cells.push(cursor);
      cursor = cameFrom[cursor]!;
    }
    cells.reverse();
    const raw: { x: number; z: number }[] = cells.map((idx) =>
      this.cellCenter(idx % this.cols, Math.floor(idx / this.cols)),
    );
    if (raw.length > 0) {
      raw[0] = startPoint;
      raw[raw.length - 1] = target;
    }

    // String-pulling: sla punten over zolang het segment vrij is.
    const smoothed: { x: number; z: number }[] = [];
    let anchor = 0;
    smoothed.push(raw[0]!);
    while (anchor < raw.length - 1) {
      let next = anchor + 1;
      for (let probe = raw.length - 1; probe > anchor + 1; probe -= 1) {
        if (
          segmentIsFree(
            this.colliders,
            raw[anchor]!.x,
            raw[anchor]!.z,
            raw[probe]!.x,
            raw[probe]!.z,
            this.radius,
            this.world,
          )
        ) {
          next = probe;
          break;
        }
      }
      smoothed.push(raw[next]!);
      anchor = next;
    }
    return smoothed;
  }

  /** Tekenbare debugdata (voor tests/diagnose). */
  blockedCells(): { x: number; z: number; cell: number }[] {
    const result: { x: number; z: number; cell: number }[] = [];
    for (let gz = 0; gz < this.rows; gz += 1) {
      for (let gx = 0; gx < this.cols; gx += 1) {
        if (this.blocked[gz * this.cols + gx] === 1) {
          const c = this.cellCenter(gx, gz);
          result.push({ x: c.x, z: c.z, cell: this.cell });
        }
      }
    }
    return result;
  }
}

/** Koppel een rij waypoint-id's om naar punten. */
export function pathPointsFromIds(nodes: { id: string; position: Vec3 }[], path: string[]): Vec3[] {
  const byId = new Map(nodes.map((node) => [node.id, node.position]));
  return path
    .map((id) => byId.get(id))
    .filter((p): p is Vec3 => Boolean(p))
    .map((p) => ({ ...p }));
}

/** Hulp: controleert of een punt op de brug of in het water ligt (voor server/AI). */
export function terrainAtPoint(
  town: Pick<TownLayout, "water" | "bridges">,
  x: number,
  z: number,
): "land" | "water" | "bridge" {
  if (pointInWater(town, x, z)) return pointNearBridge(town, x, z, 0.1) ? "bridge" : "water";
  return pointNearBridge(town, x, z, 0.1) ? "bridge" : "land";
}
