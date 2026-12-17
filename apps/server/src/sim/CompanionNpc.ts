import type { AppConfig } from "../config";
import type { CompanionState, TownLocation, Vec3 } from "@alders-hollow/shared";

const ROAM_SPEED_UNITS_PER_SEC = 1.35;

type RngSource = (() => number) | { next(): number };

export interface CompanionTickResult {
  flippedNow: boolean;
  moved: boolean;
  state: CompanionState;
}

function cloneState(state: CompanionState): CompanionState {
  return { ...state, position: { ...state.position } };
}

/**
 * Tik, het opwindbare koperen kevertje.
 * Zwerft deterministisch over de waypoints en rolt met een kleine kans per minuut om.
 */
export class CompanionNpc {
  private state: CompanionState;
  private readonly rng: () => number;
  private readonly locations = new Map<string, TownLocation>();
  private readonly adjacency: Record<string, string[]>;
  private readonly flipChancePerMinute: number;
  private readonly spawnLocation: string;
  private minuteAccumulatorMs = 0;
  private dwellTicks = 0;

  constructor(config: AppConfig, rng: RngSource, saved?: CompanionState | null) {
    this.rng = typeof rng === "function" ? rng : () => rng.next();
    this.flipChancePerMinute = config.character.companion_npc.flip_chance_per_minute;
    this.spawnLocation = config.town.spawn_location;
    for (const loc of config.town.locations) this.locations.set(loc.id, loc);
    this.adjacency = config.town.waypoint_graph;

    if (saved && saved.id) {
      const known = this.locations.has(saved.location);
      const loc = known ? this.locations.get(saved.location)! : config.town.locations[0]!;
      this.state = {
        id: config.character.companion_npc.id,
        name: config.character.companion_npc.name,
        color: config.character.companion_npc.color,
        mode: saved.mode === "flipped" ? "flipped" : "roaming",
        location: loc.id,
        position: known
          ? { x: saved.position.x, y: saved.position.y, z: saved.position.z }
          : { ...loc.position },
        target_location: saved.target_location && this.locations.has(saved.target_location) ? saved.target_location : null,
        flipped_since_minute: saved.flipped_since_minute ?? null,
      };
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
        position: { ...startLoc.position },
        target_location: null,
        flipped_since_minute: null,
      };
      this.dwellTicks = 8 + Math.floor(this.rng() * 12);
    }
  }

  getState(): CompanionState {
    return cloneState(this.state);
  }

  isFlipped(): boolean {
    return this.state.mode === "flipped";
  }

  distanceTo(position: Vec3): number {
    return Math.hypot(this.state.position.x - position.x, this.state.position.z - position.z);
  }

  /** Rol Tik met zekerheid op zijn rug (voor tests en interactie). */
  forceFlip(worldMinuteAbsolute: number): boolean {
    if (this.state.mode === "flipped") return false;
    this.flip(worldMinuteAbsolute);
    return true;
  }

  /** Zet Tik weer rechtop; geeft true als hij daadwerkelijk omgerold lag. */
  helpUp(): boolean {
    if (this.state.mode !== "flipped") return false;
    this.state.mode = "roaming";
    this.state.flipped_since_minute = null;
    this.state.target_location = null;
    const loc = this.locations.get(this.state.location);
    if (loc) this.state.position = { ...loc.position };
    this.dwellTicks = 5 + Math.floor(this.rng() * 10);
    return true;
  }

  private flip(worldMinuteAbsolute: number): void {
    this.state.mode = "flipped";
    this.state.flipped_since_minute = Math.round(worldMinuteAbsolute * 100) / 100;
    this.state.target_location = null;
    const loc = this.locations.get(this.state.location);
    if (loc) this.state.position = { ...loc.position };
  }

  tick(day: number, minute: number, tickMs: number): CompanionTickResult {
    const dt = Math.max(0, tickMs) / 1000;
    let flippedNow = false;
    let moved = false;

    // Kans per echte minuut (flip_chance_per_minute).
    if (this.state.mode === "roaming") {
      this.minuteAccumulatorMs += Math.max(0, tickMs);
      if (this.minuteAccumulatorMs >= 60000) {
        this.minuteAccumulatorMs -= 60000;
        if (this.rng() < this.flipChancePerMinute) {
          this.flip(day * 1440 + minute);
          return { flippedNow: true, moved: false, state: this.getState() };
        }
      }
    } else {
      return { flippedNow: false, moved: false, state: this.getState() };
    }

    if (this.state.target_location) {
      const target = this.locations.get(this.state.target_location);
      if (!target) {
        this.state.target_location = null;
      } else {
        const dx = target.position.x - this.state.position.x;
        const dz = target.position.z - this.state.position.z;
        const dist = Math.hypot(dx, dz);
        const step = ROAM_SPEED_UNITS_PER_SEC * dt;
        if (dist <= step || dist < 0.001) {
          this.state.position = { ...target.position };
          this.state.location = target.id;
          this.state.target_location = null;
          this.dwellTicks = 12 + Math.floor(this.rng() * 18);
          moved = true;
        } else {
          this.state.position = {
            x: this.state.position.x + (dx / dist) * step,
            y: target.position.y,
            z: this.state.position.z + (dz / dist) * step,
          };
          moved = true;
        }
      }
    } else {
      this.dwellTicks -= 1;
      if (this.dwellTicks <= 0) {
        const neighbors = (this.adjacency[this.state.location] ?? []).filter((id) => this.locations.has(id));
        if (neighbors.length > 0) {
          const index = Math.min(neighbors.length - 1, Math.floor(this.rng() * neighbors.length));
          this.state.target_location = neighbors[index]!;
        } else {
          this.dwellTicks = 10;
        }
      }
    }

    return { flippedNow, moved, state: this.getState() };
  }
}
