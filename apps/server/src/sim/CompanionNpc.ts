import {
  TIK_TERRAIN_PROFILE,
  V21_ACTOR_RADIUS,
  isNodeOpen,
  surfaceHeightAt,
  type CompanionState,
  type TownLocation,
  type Vec3,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import { MovementSystem, type Point2D } from "./v21/Movement";

const ROAM_SPEED_UNITS_PER_SEC = 1.35;
/** Tik staat hooguit 60 seconden op zijn rug en krabbelt dan zelf overeind. */
export const COMPANION_FLIP_AUTO_RECOVER_MS = 60_000;
const FLIP_STALE_WORLD_MINUTES = 30;
const ARRIVE_EPS = 0.12;
const STUCK_REPLAN_MS = 900;

type RngSource = (() => number) | { next(): number };

export interface CompanionTickResult {
  flippedNow: boolean;
  recoveredNow: boolean;
  moved: boolean;
  state: CompanionState;
}

export interface CompanionOptions {
  movement?: MovementSystem;
  /** Huidige wereldtijd in absolute minuten; oude opgeslagen flip hiermee herstellen. */
  worldMinuteNow?: number;
}

function cloneState(state: CompanionState): CompanionState {
  return { ...state, position: { ...state.position } };
}

function shortestAngle(target: number, current: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * Tik, het opwindbare koperen kevertje.
 * Zwerft vrij rond over de kaart met dezelfde v2.1-collision als Alder (wall-sliding,
 * geen vastgeroeste waypoints) en rolt kort om. Na korte tijd of na hulp staat hij
 * betrouwbaar weer rechtop; een oude flip-state wordt bij het laden hersteld.
 */
export class CompanionNpc {
  private state: CompanionState;
  private readonly rng: () => number;
  private readonly locations = new Map<string, TownLocation>();
  private readonly nodes: { id: string; name: string; position: Vec3 }[] = [];
  private readonly nodeById = new Map<string, { id: string; name: string; position: Vec3 }>();
  private readonly flipChancePerMinute: number;
  private readonly spawnLocation: string;
  private readonly movement: MovementSystem;
  private readonly town: AppConfig["town"];
  private minuteAccumulatorMs = 0;
  private flippedElapsedMs = 0;
  private dwellTicks = 0;
  private targetPoint: Point2D | null = null;
  private route: Point2D[] | null = null;
  private routeIndex = 1;
  private stuckMs = 0;
  private replanAttempts = 0;
  private yaw = 0;
  private moving = false;
  private lastX = 0;
  private lastZ = 0;
  private duet: { instrument: string; offsetMs: number; remainingMs: number } | null = null;

  constructor(config: AppConfig, rng: RngSource, saved?: CompanionState | null, options: CompanionOptions = {}) {
    this.rng = typeof rng === "function" ? rng : () => rng.next();
    this.flipChancePerMinute = config.character.companion_npc.flip_chance_per_minute;
    this.spawnLocation = config.town.spawn_location;
    this.town = config.town;
    this.movement = options.movement ?? new MovementSystem(config);
    for (const loc of config.town.locations) {
      this.locations.set(loc.id, loc);
      const node = { id: loc.id, name: loc.name_nl, position: loc.position };
      this.nodes.push(node);
      this.nodeById.set(loc.id, node);
    }
    for (const wp of config.town.waypoints ?? []) {
      if (this.nodeById.has(wp.id)) continue;
      if (!isNodeOpen(config.town, wp.id)) continue;
      const node = { id: wp.id, name: wp.name_nl, position: wp.position };
      this.nodes.push(node);
      this.nodeById.set(wp.id, node);
    }

    const currentMinute = options.worldMinuteNow;
    if (saved && saved.id) {
      const known = this.locations.has(saved.location) || this.nodeById.has(saved.location);
      const loc = this.locations.get(saved.location) ?? config.town.locations[0]!;
      this.state = {
        id: config.character.companion_npc.id,
        name: config.character.companion_npc.name,
        color: config.character.companion_npc.color,
        mode: saved.mode === "flipped" ? "flipped" : "roaming",
        location: known ? saved.location : loc.id,
        position: known
          ? { x: saved.position.x, y: this.groundY(saved.position.x, saved.position.z), z: saved.position.z }
          : { x: loc.position.x, y: this.groundY(loc.position.x, loc.position.z), z: loc.position.z },
        target_location: saved.target_location && this.nodeById.has(saved.target_location) ? saved.target_location : null,
        flipped_since_minute: saved.flipped_since_minute ?? null,
      };
      // Vastgelopen oude flip (dagen oud) direct oprichten; een verse flip krijgt nog de korte timer.
      if (this.state.mode === "flipped") {
        const since = this.state.flipped_since_minute;
        const stale =
          typeof currentMinute === "number" &&
          Number.isFinite(currentMinute) &&
          (since === null || currentMinute - since > FLIP_STALE_WORLD_MINUTES || currentMinute < since);
        if (stale) {
          this.state.mode = "roaming";
          this.state.flipped_since_minute = null;
          this.state.target_location = null;
          this.dwellTicks = 4 + Math.floor(this.rng() * 8);
        }
      }
      // Een opgeslagen positie midden in een collider of het water altijd naar vrije grond tillen.
      if (this.state.mode === "roaming") {
        const free = this.movement.reachableFreePoint(null, this.state.position.x, this.state.position.z, this.state.position.y, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
        this.state.position = { x: round3(free.x), y: this.groundY(free.x, free.z), z: round3(free.z) };
      }
    } else {
      const startLoc = this.locations.has("shrine")
        ? this.locations.get("shrine")!
        : this.locations.get(this.spawnLocation) ?? config.town.locations[0]!;
      this.state = {
        id: config.character.companion_npc.id,
        name: config.character.companion_npc.name,
        color: config.character.companion_npc.color,
        mode: "roaming",
        location: startLoc.id,
        position: { x: startLoc.position.x, y: this.groundY(startLoc.position.x, startLoc.position.z), z: startLoc.position.z },
        target_location: null,
        flipped_since_minute: null,
      };
      this.dwellTicks = 8 + Math.floor(this.rng() * 12);
    }
    this.lastX = this.state.position.x;
    this.lastZ = this.state.position.z;
  }

  /** Tik staat met zijn voeten op dezelfde terreinhoogte als de bezoeker. */
  private groundY(x: number, z: number): number {
    return round3(surfaceHeightAt(this.town, x, z));
  }

  getState(): CompanionState {
    return cloneState(this.state);
  }

  getYaw(): number {
    return this.yaw;
  }

  isMoving(): boolean {
    return this.moving;
  }

  isFlipped(): boolean {
    return this.state.mode === "flipped";
  }

  /** Tik joins a duet as follower on the given instrument. Flipped beetles stay down. */
  startDuet(instrument: string, offsetMs: number, durationMs: number): { instrument: string; offset_ms: number; duration_ms: number } | null {
    if (this.state.mode === "flipped") return null;
    const offset = Math.max(0, Math.round(offsetMs));
    const duration = Math.max(1000, Math.round(durationMs));
    this.duet = { instrument, offsetMs: offset, remainingMs: duration + offset };
    this.targetPoint = null;
    this.route = null;
    this.routeIndex = 1;
    this.moving = false;
    this.stuckMs = 0;
    return { instrument, offset_ms: offset, duration_ms: duration };
  }

  getDuet(): { instrument: string; role: "follower"; offset_ms: number; remaining_ms: number; playing: boolean } | null {
    if (!this.duet) return null;
    return {
      instrument: this.duet.instrument,
      role: "follower",
      offset_ms: this.duet.offsetMs,
      remaining_ms: Math.max(0, this.duet.remainingMs),
      playing: this.duet.offsetMs === 0 && this.duet.remainingMs > 0,
    };
  }

  isInDuet(): boolean {
    return this.duet !== null;
  }

  distanceTo(position: Vec3): number {
    return Math.hypot(this.state.position.x - position.x, this.state.position.z - position.z);
  }

  /** Rol Tik met zekerheid op zijn rug (voor tests en interactie). */
  forceFlip(minuteAbsolute: number): boolean {
    if (this.state.mode === "flipped") return false;
    this.flip(minuteAbsolute);
    return true;
  }

  /** Zet Tik weer rechtop; geeft true als hij daadwerkelijk omgerold lag. */
  helpUp(): boolean {
    if (this.state.mode !== "flipped") return false;
    this.recoverUp();
    return true;
  }

  private recoverUp(): void {
    this.state.mode = "roaming";
    this.state.flipped_since_minute = null;
    this.state.target_location = null;
    const free = this.movement.reachableFreePoint(null, this.state.position.x, this.state.position.z, this.state.position.y, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
    this.state.position = { x: round3(free.x), y: this.groundY(free.x, free.z), z: round3(free.z) };
    this.flippedElapsedMs = 0;
    this.targetPoint = null;
    this.route = null;
    this.routeIndex = 1;
    this.stuckMs = 0;
    this.replanAttempts = 0;
    this.moving = false;
    this.dwellTicks = 5 + Math.floor(this.rng() * 10);
  }

  private nearestOpenNodeId(x: number, z: number): string | null {
    let best: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const node of this.nodes) {
      const d = Math.hypot(node.position.x - x, node.position.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = node.id;
      }
    }
    return best;
  }

  private flip(worldMinuteAbsoluteValue: number): void {
    const free = this.movement.reachableFreePoint(null, this.state.position.x, this.state.position.z, this.state.position.y, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
    this.state.position = { x: round3(free.x), y: this.groundY(free.x, free.z), z: round3(free.z) };
    this.state.mode = "flipped";
    this.state.flipped_since_minute = Math.round(worldMinuteAbsoluteValue * 100) / 100;
    this.state.target_location = null;
    const nearest = this.nearestOpenNodeId(this.state.position.x, this.state.position.z);
    if (nearest) this.state.location = nearest;
    this.flippedElapsedMs = 0;
    this.targetPoint = null;
    this.route = null;
    this.routeIndex = 1;
    this.moving = false;
    this.stuckMs = 0;
    this.replanAttempts = 0;
  }

  private chooseNewTarget(day: number, minute: number): void {
    const pos = { x: this.state.position.x, z: this.state.position.z };
    for (let attempt = 0; attempt < 6; attempt += 1) {
      let target: Point2D;
      let targetLocation: string | null = null;
      if (this.nodes.length > 0 && this.rng() < 0.3) {
        const node = this.nodes[Math.min(this.nodes.length - 1, Math.floor(this.rng() * this.nodes.length))]!;
        if (Math.hypot(node.position.x - pos.x, node.position.z - pos.z) > 2) {
          target = this.movement.nearestFreePoint(null, node.position.x, node.position.z, V21_ACTOR_RADIUS);
          targetLocation = node.id;
        } else {
          target = this.movement.randomFreePointNear(null, pos, this.rng, 3, 12, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
        }
      } else {
        target = this.movement.randomFreePointNear(null, pos, this.rng, 3, 12, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
      }
      if (Math.hypot(target.x - pos.x, target.z - pos.z) < 1.2) continue;
      const route = this.movement.planRoute(null, pos, target, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
      if (route.length < 2) continue;
      this.targetPoint = target;
      this.route = route;
      this.routeIndex = 1;
      this.stuckMs = 0;
      this.replanAttempts = 0;
      this.state.target_location = targetLocation;
      void day;
      void minute;
      return;
    }
    // Geen route gevonden: doe een korte tussenpoging naar een vrije plek dichtbij.
    this.targetPoint = this.movement.randomFreePointNear(null, pos, this.rng, 1, 3, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
    this.route = [pos, this.targetPoint];
    this.routeIndex = 1;
    this.stuckMs = 0;
    this.replanAttempts = 0;
    this.state.target_location = null;
  }

  private advanceTowardTarget(dtMs: number): boolean {
    const target = this.targetPoint;
    if (!target) return false;
    if (!this.route || this.route.length < 2) {
      this.route = this.movement.planRoute(null, { x: this.state.position.x, z: this.state.position.z }, target, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
      this.routeIndex = 1;
    }
    if (!this.route || this.route.length < 2) {
      this.targetPoint = null;
      this.route = null;
      this.state.target_location = null;
      return false;
    }
    const dt = dtMs / 1000;
    let budget = ROAM_SPEED_UNITS_PER_SEC * dt;
    if (budget <= 0) return false;
    let moved = false;
    let desiredYaw = this.yaw;

    for (let iter = 0; iter < 4 && budget > 1e-4; iter += 1) {
      if (this.routeIndex >= this.route.length) break;
      const wp = this.route[this.routeIndex]!;
      let px = this.state.position.x;
      let pz = this.state.position.z;
      let dx = wp.x - px;
      let dz = wp.z - pz;
      let dist = Math.hypot(dx, dz);
      if (dist <= 0.04) {
        this.routeIndex += 1;
        continue;
      }
      const moveDist = Math.min(budget, dist);
      desiredYaw = Math.atan2(dx, dz);
      const result = this.movement.move(null, px, pz, (dx / dist) * moveDist, (dz / dist) * moveDist, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
      const actual = Math.hypot(result.x - px, result.z - pz);
      if (actual > 0.001) {
        px = result.x;
        pz = result.z;
        this.state.position = { x: round3(px), y: this.groundY(px, pz), z: round3(pz) };
        moved = true;
      }
      budget -= Math.max(actual, 0);
      dx = wp.x - px;
      dz = wp.z - pz;
      dist = Math.hypot(dx, dz);
      if (dist <= ARRIVE_EPS) {
        this.routeIndex += 1;
        continue;
      }
      if (actual < moveDist * 0.35) {
        // Muur of hindernis: deze tick stoppen; de volgende tick herplant of schuift verder.
        break;
      }
    }

    if (moved) {
      const step = Math.hypot(this.state.position.x - this.lastX, this.state.position.z - this.lastZ);
      if (step < ROAM_SPEED_UNITS_PER_SEC * dt * 0.12) this.stuckMs += dtMs;
      else this.stuckMs = 0;
      this.yaw += shortestAngle(desiredYaw, this.yaw) * (1 - Math.exp(-9 * dt));
    } else {
      this.stuckMs += dtMs;
    }
    this.lastX = this.state.position.x;
    this.lastZ = this.state.position.z;

    const atTarget = Math.hypot(target.x - this.state.position.x, target.z - this.state.position.z) <= ARRIVE_EPS + 0.08;
    if (atTarget || this.routeIndex >= (this.route?.length ?? 1)) {
      const free = this.movement.nearestFreePoint(null, target.x, target.z, V21_ACTOR_RADIUS);
      this.state.position = { x: round3(free.x), y: this.groundY(free.x, free.z), z: round3(free.z) };
      if (this.state.target_location) this.state.location = this.state.target_location;
      else {
        const nearest = this.nearestOpenNodeId(free.x, free.z);
        if (
          nearest &&
          Math.hypot(
            free.x - this.nodeById.get(nearest)!.position.x,
            free.z - this.nodeById.get(nearest)!.position.z,
          ) < 3
        ) {
          this.state.location = nearest;
        }
      }
      this.targetPoint = null;
      this.route = null;
      this.routeIndex = 1;
      this.state.target_location = null;
      this.dwellTicks = 12 + Math.floor(this.rng() * 18);
      this.stuckMs = 0;
      this.replanAttempts = 0;
      return true;
    }
    if (this.stuckMs >= STUCK_REPLAN_MS) {
      const pos = { x: this.state.position.x, z: this.state.position.z };
      this.replanAttempts += 1;
      const replanned = this.replanAttempts <= 2
        ? this.movement.planRoute(null, pos, target, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE)
        : [];
      if (replanned.length >= 2) {
        this.route = replanned;
        this.routeIndex = 1;
        this.stuckMs = 0;
      } else {
        // Onbereikbaar of muurvast: til Tik naar vrije grond en kies straks een nieuw doel.
        const free = this.movement.reachableFreePoint(null, pos.x, pos.z, this.state.position.y, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
        this.state.position = { x: round3(free.x), y: this.groundY(free.x, free.z), z: round3(free.z) };
        this.targetPoint = null;
        this.route = null;
        this.routeIndex = 1;
        this.state.target_location = null;
        this.stuckMs = 0;
        this.replanAttempts = 0;
        this.dwellTicks = 2;
      }
    }
    return moved;
  }

  tick(day: number, minute: number, tickMs: number): CompanionTickResult {
    const dtMs = Math.max(0, tickMs);
    let flippedNow = false;
    let recoveredNow = false;
    let moved = false;

    if (this.state.mode === "flipped") {
      this.moving = false;
      this.flippedElapsedMs += dtMs;
      if (this.flippedElapsedMs >= COMPANION_FLIP_AUTO_RECOVER_MS) {
        this.recoverUp();
        recoveredNow = true;
      }
      return { flippedNow, recoveredNow, moved: false, state: this.getState() };
    }

    if (this.duet) {
      this.duet.remainingMs -= dtMs;
      this.duet.offsetMs = Math.max(0, this.duet.offsetMs - dtMs);
      this.moving = false;
      if (this.duet.remainingMs <= 0) this.duet = null;
      return { flippedNow, recoveredNow, moved: false, state: this.getState() };
    }

    // Kans per echte minuut (flip_chance_per_minute).
    this.minuteAccumulatorMs += dtMs;
    if (this.minuteAccumulatorMs >= 60000) {
      this.minuteAccumulatorMs -= 60000;
      if (this.rng() < this.flipChancePerMinute) {
        this.flip(day * 1440 + minute);
        return { flippedNow: true, recoveredNow: false, moved: false, state: this.getState() };
      }
    }

    // Herstelde staat met een bekend doel: daar weer naartoe lopen.
    if (!this.targetPoint && this.state.target_location) {
      const node = this.nodeById.get(this.state.target_location);
      if (node) {
        this.targetPoint = this.movement.nearestFreePoint(null, node.position.x, node.position.z, V21_ACTOR_RADIUS);
        this.route = this.movement.planRoute(null, this.state.position, this.targetPoint, V21_ACTOR_RADIUS, TIK_TERRAIN_PROFILE);
        this.routeIndex = 1;
      } else {
        this.state.target_location = null;
      }
    }

    if (this.targetPoint) {
      moved = this.advanceTowardTarget(dtMs);
    } else {
      this.moving = false;
      this.dwellTicks -= 1;
      if (this.dwellTicks <= 0) {
        this.chooseNewTarget(day, minute);
        if (this.targetPoint) moved = this.advanceTowardTarget(dtMs);
      }
    }

    this.moving = moved;
    if (!this.targetPoint && this.dwellTicks <= 0) this.dwellTicks = 10;
    return { flippedNow, recoveredNow, moved, state: this.getState() };
  }
}
