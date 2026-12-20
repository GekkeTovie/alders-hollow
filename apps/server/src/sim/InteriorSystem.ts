import fs from "node:fs";
import path from "node:path";
import {
  INTERIOR_ACTION_IDS,
  NavGrid,
  applyTrellisPlacements,
  parseTrellisPlacements,
  buildExteriorColliders,
  buildRoomColliders,
  parseInteriorRoom,
  type ActionDef,
  type BoxCollider,
  type Collider2D,
  type DoorTrigger,
  type ExteriorCollisionConfig,
  type InteriorInteractionDef,
  type InteriorPropDef,
  type InteriorRoomDef,
  type NeedKey,
  type TownLayout,
  terrainWorldFor,
  ALDER_TERRAIN_PROFILE,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import { canonicalRoomId } from "./v21/db";

export interface InteriorState {
  building_id: string;
  prop_id: string | null;
}

export interface RoomRuntime {
  room: InteriorRoomDef;
  colliders: Collider2D[];
  nav: NavGrid;
}

export interface InteriorMoveLike {
  action: string;
  target: string | null;
  params: Record<string, unknown>;
}

const ROOM_RADIUS = 0.34;
const ROOM_CELL = 0.22;
const EXTERIOR_RADIUS = 0.34;
const EXTERIOR_CELL = 0.4;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Laadt de interieurdefinities en de buitenwereld-colliders, bouwt per kamer
 * de colliders + navgrid en levert de gedeelde collision aan WorldEngine en
 * (via dezelfde JSON's) aan de webapp.
 */
export class InteriorSystem {
  private readonly rooms = new Map<string, RoomRuntime>();
  private readonly roomByProp = new Map<string, { buildingId: string; prop: InteriorPropDef }>();
  private readonly exteriorColliders: Collider2D[];
  private readonly exteriorTriggers: DoorTrigger[];
  private readonly exteriorByBuilding = new Map<string, DoorTrigger>();
  private readonly exteriorNav: NavGrid;
  private readonly town: TownLayout;

  constructor(config: AppConfig) {
    const configDir = path.join(config.rootDir, "apps", "server", "config");
    this.town = config.town;

    const collisionPath = path.join(configDir, "collision-world.json");
    const collisionConfig = fs.existsSync(collisionPath)
      ? (readJson(collisionPath) as ExteriorCollisionConfig)
      : { version: 1, buildings: {}, obstacles: [] };
    const exterior = buildExteriorColliders(config.town, collisionConfig);
    this.exteriorColliders = exterior.colliders;
    this.exteriorTriggers = exterior.triggers;
    for (const trigger of exterior.triggers) {
      if (!trigger.inside) this.exteriorByBuilding.set(trigger.building_id, trigger);
    }

    const placementsPath = path.join(configDir, "trellis-placements.json");
    const trellisPlacements = fs.existsSync(placementsPath) ? parseTrellisPlacements(readJson(placementsPath)) : [];
    const interiorsDir = path.join(configDir, "interiors");
    if (fs.existsSync(interiorsDir)) {
      const files = fs
        .readdirSync(interiorsDir)
        .filter((name) => name.endsWith(".json"))
        .sort();
      for (const file of files) {
        const raw = readJson(path.join(interiorsDir, file));
        if (!isRecord(raw) || raw.has_interior === false) continue;
        const room = parseInteriorRoom(applyTrellisPlacements(parseInteriorRoom(raw), trellisPlacements));
        const colliders = buildRoomColliders(room);
        const nav = new NavGrid({
          bounds: room.room_bounds,
          colliders,
          radius: ROOM_RADIUS,
          cell: ROOM_CELL,
        });
        this.rooms.set(room.building_id, { room, colliders, nav });
        for (const prop of room.props) {
          this.roomByProp.set(`${room.building_id}:${prop.id}`, { buildingId: room.building_id, prop });
          this.roomByProp.set(prop.id, { buildingId: room.building_id, prop });
        }
      }
    }

    const b = config.town.bounds;
    this.exteriorNav = new NavGrid({
      bounds: { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ },
      colliders: this.exteriorColliders,
      radius: EXTERIOR_RADIUS,
      cell: EXTERIOR_CELL,
      world: terrainWorldFor(config.town, ALDER_TERRAIN_PROFILE),
    });
  }

  /* ------------------------------- opvragen ------------------------------- */

  listRooms(): InteriorRoomDef[] {
    return [...this.rooms.values()].map((entry) => entry.room);
  }

  getRoom(buildingId: string): InteriorRoomDef | null {
    return this.rooms.get(buildingId)?.room ?? null;
  }

  /** Resolve an actual building id, location id or canonical/legacy room alias to the configured room. */
  resolveRoom(identifier: string | null | undefined): InteriorRoomDef | null {
    const key = typeof identifier === "string" ? identifier.trim().toLowerCase() : "";
    if (!key) return null;
    const direct = this.rooms.get(key)?.room;
    if (direct) return direct;
    const canonical = canonicalRoomId(key);
    for (const entry of this.rooms.values()) {
      const room = entry.room;
      if (room.location_id.toLowerCase() === key || room.building_id.toLowerCase() === key) return room;
      if (canonical && (canonicalRoomId(room.building_id) === canonical || canonicalRoomId(room.location_id) === canonical)) {
        return room;
      }
    }
    return null;
  }

  getRuntime(buildingId: string): RoomRuntime | null {
    return this.rooms.get(buildingId) ?? null;
  }

  hasInterior(buildingId: string): boolean {
    return this.rooms.has(buildingId);
  }

  isInteriorAction(action: string): boolean {
    return (INTERIOR_ACTION_IDS as readonly string[]).includes(action);
  }

  /** Zoekt een prop op (buildingId:propId of unieke propId). */
  findProp(propId: string, buildingId?: string | null): { buildingId: string; prop: InteriorPropDef } | null {
    if (buildingId) {
      const scoped = this.roomByProp.get(`${buildingId}:${propId}`);
      return scoped ?? null;
    }
    return this.roomByProp.get(propId) ?? null;
  }

  exteriorCollidersFor(): Collider2D[] {
    return this.exteriorColliders;
  }

  exteriorDoorTriggers(): DoorTrigger[] {
    return this.exteriorTriggers;
  }

  exteriorDoorFor(buildingId: string): DoorTrigger | null {
    return this.exteriorByBuilding.get(buildingId) ?? null;
  }

  interiorDoorTrigger(buildingId: string): DoorTrigger | null {
    const room = this.getRoom(buildingId);
    if (!room) return null;
    return {
      id: `door:${buildingId}:inside`,
      building_id: buildingId,
      x: room.exit_trigger.x,
      z: room.exit_trigger.z,
      radius: room.exit_trigger.radius,
      inside: true,
    };
  }

  /** Navgrid-pad in de buitenwereld (respecteert muren, obstakels, water en grenzen). */
  exteriorPath(from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number }[] {
    return this.exteriorNav.findPath(from, to);
  }

  isExteriorFree(x: number, z: number): boolean {
    return this.exteriorNav.isFreePoint(x, z);
  }

  /** Kies een vrij punt in de buurt (voor posities die net tegen een muur staan). */
  nearestExteriorFree(x: number, z: number): { x: number; z: number } {
    return this.exteriorNav.nearestFreePoint(x, z);
  }

  /** Colliders voor debug-weergave in de webapp (zelfde vorm als de JSON). */
  debugData(): {
    exterior: { colliders: Collider2D[]; triggers: DoorTrigger[] };
    rooms: Record<string, { bounds: InteriorRoomDef["room_bounds"]; colliders: Collider2D[]; exit: DoorTrigger | null }>;
  } {
    const rooms: Record<string, { bounds: InteriorRoomDef["room_bounds"]; colliders: Collider2D[]; exit: DoorTrigger | null }> = {};
    for (const [id, entry] of this.rooms.entries()) {
      rooms[id] = { bounds: entry.room.room_bounds, colliders: entry.colliders, exit: this.interiorDoorTrigger(id) };
    }
    return {
      exterior: { colliders: this.exteriorColliders, triggers: this.exteriorTriggers },
      rooms,
    };
  }

  /* ------------------------------ actie-helpers ----------------------------- */

  private syntheticDef(
    id: string,
    label: string,
    duration_sec: number,
    need_deltas: Partial<Record<NeedKey, number>> = {},
    reactions_nl: string[] = [],
  ): ActionDef {
    return { id, label, duration_sec, need_deltas, reactions_nl };
  }

  /** Synthetische ActionDef voor een interieur-interactie (zelfde vorm als town-acties). */
  interactionDef(interaction: InteriorInteractionDef): ActionDef {
    const label = interaction.label;
    return this.syntheticDef(
      "interact_with_prop",
      label,
      interaction.duration_sec,
      interaction.need_deltas ?? {},
      interaction.reactions_nl ?? [],
    );
  }

  enterDef(room: InteriorRoomDef): ActionDef {
    return this.syntheticDef("enter_building", `Step inside ${room.name_nl}`, 1, {}, [
      "It is quieter inside.",
      "The door falls shut behind me.",
      "Letting my eyes adjust to the light.",
    ]);
  }

  exitDef(room: InteriorRoomDef): ActionDef {
    return this.syntheticDef("exit_building", `Leave ${room.name_nl}`, 1, {}, [
      "Outside, the night smells sharp again.",
      "The door clicks shut behind me.",
      "Back in the open air.",
    ]);
  }

  walkDef(): ActionDef {
    return this.syntheticDef("walk_to_prop", "Walk to a prop", 1, {});
  }

  /**
   * Bepaalt de effectieve actie en het benodigde beweegdoel voor een
   * interieur-actie. Geeft ook de InteractionDef terug voor interacties.
   */
  describeInteriorMove(move: InteriorMoveLike):
    | {
        ok: true;
        kind: "enter" | "walk" | "interact" | "exit";
        room: InteriorRoomDef;
        prop: InteriorPropDef | null;
        interaction: InteriorInteractionDef | null;
      }
    | { ok: false; reason: string } {
    const action = move.action;
    if (action === "enter_building") {
      const buildingId = (move.target ?? "").trim();
      const room = this.getRoom(buildingId);
      if (!room) return { ok: false, reason: `Onbekend interieur: ${buildingId}` };
      return { ok: true, kind: "enter", room, prop: null, interaction: null };
    }
    if (action === "exit_building") {
      const buildingId =
        typeof move.params.building_id === "string" && move.params.building_id.trim()
          ? move.params.building_id.trim()
          : (move.target ?? "").trim();
      const room = this.getRoom(buildingId);
      if (!room) return { ok: false, reason: `Onbekend interieur: ${buildingId}` };
      return { ok: true, kind: "exit", room, prop: null, interaction: null };
    }
    if (action === "walk_to_prop" || action === "interact_with_prop") {
      const buildingParam = typeof move.params.building_id === "string" ? move.params.building_id : null;
      const propId = (move.target ?? "").trim();
      const found = this.findProp(propId, buildingParam);
      if (!found) return { ok: false, reason: `Onbekende prop: ${propId}` };
      const room = this.getRoom(found.buildingId);
      if (!room) return { ok: false, reason: `Onbekende kamer: ${found.buildingId}` };
      if (action === "walk_to_prop") {
        return { ok: true, kind: "walk", room, prop: found.prop, interaction: null };
      }
      const wanted = typeof move.params.interaction === "string" ? move.params.interaction : null;
      const interaction =
        found.prop.interactions.find((item) => item.action === wanted) ?? found.prop.interactions[0] ?? null;
      if (!interaction) return { ok: false, reason: `Prop ${propId} heeft geen interactie` };
      return { ok: true, kind: "interact", room, prop: found.prop, interaction };
    }
    return { ok: false, reason: `Geen interieur-actie: ${action}` };
  }

  /** Kamerpad van het ene naar het andere punt (respecteert kamercolliders). */
  roomPath(room: InteriorRoomDef, from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number }[] {
    const runtime = this.getRuntime(room.building_id);
    if (!runtime) return [];
    return runtime.nav.findPath(from, to);
  }

  /** Controleert of een prop-interactiepunt bereikbaar is (voor tests/diagnose). */
  isReachable(buildingId: string, x: number, z: number): boolean {
    const runtime = this.getRuntime(buildingId);
    if (!runtime) return false;
    return runtime.nav.isFreePoint(x, z);
  }

  /** Publieke hulpfunctie: kamer- en propcolliders voor de webapp/debug. */
  roomColliders(buildingId: string): Collider2D[] {
    return this.getRuntime(buildingId)?.colliders ?? [];
  }
}

export function interiorBoxCollider(
  id: string,
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  rotation = 0,
  height = 1.2,
): BoxCollider {
  return { id, type: "box", x: round3(x), z: round3(z), halfW, halfD, rotation, height, tag: "furniture" };
}

export function compileInteriorActionIds(): string[] {
  return [...INTERIOR_ACTION_IDS];
}
