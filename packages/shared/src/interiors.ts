import { z } from "zod";
import type { DecorPlacementDef, NeedKey, Vec3 } from "./types.js";
import {
  wallBoxesWithDoor,
  type BoxCollider,
  type CircleCollider,
  type Collider2D,
  type DoorTrigger,
  type Rect2D,
} from "./collision.js";

/**
 * Interieurdefinities voor Alder's Hollow.
 * Elk gebouw met een binnenruimte heeft een eigen JSON-bestand in
 * `apps/server/config/interiors/<building_id>.json`.
 */

export const INTERIOR_ACTIONS = {
  enter: "enter_building",
  walk: "walk_to_prop",
  interact: "interact_with_prop",
  exit: "exit_building",
} as const;

export type InteriorActionKind = (typeof INTERIOR_ACTIONS)[keyof typeof INTERIOR_ACTIONS];

export interface InteriorColliderDef {
  type: "box" | "cylinder";
  width?: number;
  depth?: number;
  radius?: number;
  height?: number;
  padding?: number;
  auto_from_mesh?: boolean;
}

export interface InteriorInteractionDef {
  action: string;
  label: string;
  duration_sec: number;
  mood_effect?: string;
  need_deltas?: Partial<Record<NeedKey, number>>;
  reactions_nl?: string[];
}

export interface InteriorPropDef {
  id: string;
  name: string;
  name_nl?: string;
  /** Pad relatief ten opzichte van apps/web/public, bijv. assets/models/interiors/roost/roost_desk.glb */
  model: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  rotation_y?: number;
  scale?: [number, number, number];
  /** Vloerkleden, wanddecoratie en spullen op tafelbladen: geen blokkade. */
  walkable?: boolean;
  collider?: InteriorColliderDef;
  interact_point: [number, number, number];
  interactions: InteriorInteractionDef[];
  /** Naam van de low-poly placeholder-builder in de webapp. */
  placeholder?: string;
}

export interface InteriorAmbience {
  floor_color: string;
  wall_color: string;
  trim_color?: string;
  ceiling_color?: string;
  light_color?: string;
  fog_color?: string;
}

export interface InteriorLightDef {
  x: number;
  y: number;
  z: number;
  color?: string;
  intensity?: number;
  distance?: number;
}

export interface InteriorRoomDef {
  building_id: string;
  location_id: string;
  name_nl: string;
  has_interior: boolean;
  room_bounds: Rect2D;
  wall_height?: number;
  entry_point: Vec3;
  exit_point?: Vec3;
  exit_trigger: { x: number; z: number; radius: number };
  /** Waar de speler/Alder buiten voor de deur verschijnt. */
  outside_door: Vec3;
  /** Deuropening in de zuidwand (maxZ) van de kamer. */
  door?: { x: number; z: number; width: number; height?: number };
  ambience?: InteriorAmbience;
  lights?: InteriorLightDef[];
  props: InteriorPropDef[];
  /** Decoratieve TRELLIS-props zonder interactie (wanddecor, vloerspullen). */
  decor?: DecorPlacementDef[];
}

const Vec3Schema = z.object({ x: z.number(), y: z.number().default(0), z: z.number() });

const InteractionSchema = z
  .object({
    action: z.string().trim().min(1).max(60),
    label: z.string().trim().min(2).max(160),
    duration_sec: z.number().min(1).max(600),
    mood_effect: z.string().trim().max(40).optional(),
    need_deltas: z.record(z.number()).optional(),
    reactions_nl: z.array(z.string().trim().min(1).max(240)).max(8).optional(),
  })
  .strict();

const PropSchema = z
  .object({
    id: z.string().trim().min(2).max(60),
    name: z.string().trim().min(1).max(80),
    name_nl: z.string().trim().min(1).max(80).optional(),
    model: z.string().trim().min(1).max(200),
    position: z.tuple([z.number(), z.number(), z.number()]),
    rotation: z.tuple([z.number(), z.number(), z.number()]).optional(),
    rotation_y: z.number().optional(),
    scale: z.tuple([z.number(), z.number(), z.number()]).optional(),
    walkable: z.boolean().optional(),
    collider: z
      .object({
        type: z.enum(["box", "cylinder"]),
        width: z.number().positive().optional(),
        depth: z.number().positive().optional(),
        radius: z.number().positive().optional(),
        height: z.number().positive().optional(),
        padding: z.number().min(0).max(2).optional(),
        auto_from_mesh: z.boolean().optional(),
      })
      .strict()
      .optional(),
    interact_point: z.tuple([z.number(), z.number(), z.number()]),
    interactions: z.array(InteractionSchema).min(1),
    placeholder: z.string().trim().max(60).optional(),
  })
  .strict();

const DecorColliderSchema = z
  .object({
    type: z.enum(["box", "cylinder"]),
    width: z.number().positive().optional(),
    depth: z.number().positive().optional(),
    radius: z.number().positive().optional(),
    height: z.number().positive().optional(),
    padding: z.number().min(0).max(2).optional(),
  })
  .strict();

const DecorSchema = z
  .object({
    id: z.string().trim().min(1).max(60),
    asset: z.string().regex(/^[a-z0-9_]+$/),
    position: z.tuple([z.number(), z.number(), z.number()]),
    rotation_y: z.number().optional(),
    scale: z.number().positive().max(5).optional(),
    collider: DecorColliderSchema.optional(),
  })
  .strict();

export const InteriorRoomSchema = z
  .object({
    building_id: z.string().trim().min(1).max(60),
    location_id: z.string().trim().min(1).max(60),
    name_nl: z.string().trim().min(1).max(80),
    has_interior: z.boolean(),
    room_bounds: z
      .object({ minX: z.number(), maxX: z.number(), minZ: z.number(), maxZ: z.number() })
      .strict()
      .refine((b) => b.maxX - b.minX >= 2 && b.maxZ - b.minZ >= 2, { message: "kamer is te klein" }),
    wall_height: z.number().min(1.5).max(8).optional(),
    entry_point: Vec3Schema,
    exit_point: Vec3Schema.optional(),
    exit_trigger: z.object({ x: z.number(), z: z.number(), radius: z.number().positive().max(4) }).strict(),
    outside_door: Vec3Schema,
    door: z
      .object({
        x: z.number(),
        z: z.number(),
        width: z.number().min(0.8).max(4),
        height: z.number().min(1.8).max(3.2).default(2.25),
      })
      .strict()
      .optional(),
    ambience: z
      .object({
        floor_color: z.string(),
        wall_color: z.string(),
        trim_color: z.string().optional(),
        ceiling_color: z.string().optional(),
        light_color: z.string().optional(),
        fog_color: z.string().optional(),
      })
      .strict()
      .optional(),
    lights: z
      .array(
        z
          .object({
            x: z.number(),
            y: z.number(),
            z: z.number(),
            color: z.string().optional(),
            intensity: z.number().optional(),
            distance: z.number().optional(),
          })
          .strict(),
      )
      .optional(),
    props: z.array(PropSchema).min(1),
    decor: z.array(DecorSchema).max(24).optional(),
  })
  .strict();

export function parseInteriorRoom(raw: unknown): InteriorRoomDef {
  return InteriorRoomSchema.parse(raw) as unknown as InteriorRoomDef;
}

/** One row of the data-driven TRELLIS placement table for interior rooms. */
export interface TrellisPlacementDef {
  asset: string;
  building_id: string;
  mode: "add" | "replace";
  /** Existing prop id when mode is "replace". */
  prop_id?: string;
  /** New prop definition when mode is "add"; model is filled from asset. */
  prop?: Omit<InteriorPropDef, "model">;
}

const PlacementPropSchema = PropSchema.omit({ model: true });
const TrellisPlacementSchema = z
  .object({
    asset: z.string().trim().regex(/^[a-z0-9_]+$/),
    building_id: z.string().trim().min(1).max(60),
    mode: z.enum(["add", "replace"]).default("add"),
    prop_id: z.string().trim().min(1).max(60).optional(),
    prop: PlacementPropSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode === "replace" && !value.prop_id) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "replace placement needs prop_id" });
    }
    if (value.mode === "add" && !value.prop) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "add placement needs prop" });
    }
  });

export const TrellisPlacementsFileSchema = z
  .object({
    version: z.number(),
    note: z.string().optional(),
    placements: z.array(TrellisPlacementSchema),
  })
  .strict();

/** Validate the placement table (config JSON) and return typed rows. */
export function parseTrellisPlacements(raw: unknown): TrellisPlacementDef[] {
  return TrellisPlacementsFileSchema.parse(raw).placements as unknown as TrellisPlacementDef[];
}

/**
 * Merge the TRELLIS placement table into a room: "replace" swaps the model of an
 * existing prop (keeping its collider and interactions), "add" appends a new prop
 * backed by assets/trellis/<asset>.glb. Server and web use this same function.
 */
export function applyTrellisPlacements(
  room: InteriorRoomDef,
  placements: readonly TrellisPlacementDef[],
): InteriorRoomDef {
  const own = placements.filter((row) => row.building_id === room.building_id);
  if (own.length === 0) return room;
  const props: InteriorPropDef[] = room.props.map((prop) => ({ ...prop }));
  for (const row of own) {
    const model = `assets/trellis/${row.asset}.glb`;
    if (row.mode === "replace") {
      const index = props.findIndex((prop) => prop.id === row.prop_id);
      if (index >= 0) props[index] = { ...props[index]!, model };
      continue;
    }
    if (!row.prop || props.some((prop) => prop.id === row.prop!.id)) continue;
    props.push({ ...row.prop, model });
  }
  return { ...room, props };
}

/* ------------------------------- Hulpberekeningen ------------------------------ */

export function interiorDoorTrigger(room: InteriorRoomDef): DoorTrigger {
  return {
    id: `door:${room.building_id}:inside`,
    building_id: room.building_id,
    x: room.exit_trigger.x,
    z: room.exit_trigger.z,
    radius: room.exit_trigger.radius,
    inside: true,
  };
}

export function roomExitPoint(room: InteriorRoomDef): Vec3 {
  if (room.exit_point) return { ...room.exit_point };
  return { x: room.exit_trigger.x, y: 0, z: room.exit_trigger.z };
}

/** Colliders binnen een kamer: muren met een gat bij de deur + alle vaste props. */
export function buildRoomColliders(room: InteriorRoomDef, wallThickness = 0.3): Collider2D[] {
  const colliders: Collider2D[] = [];
  const bounds = room.room_bounds;
  const door = room.door ?? {
    x: room.exit_trigger.x,
    z: bounds.maxZ,
    width: 1.7,
  };
  colliders.push(...wallBoxesWithDoor(`room:${room.building_id}`, bounds, door, wallThickness, "wall"));
  const gap = Math.min(2.2, Math.max(0.9, door.width));
  colliders.push(
    {
      id: `room:${room.building_id}:jamb:left`,
      type: "box",
      x: door.x - gap / 2 - 0.12,
      z: bounds.maxZ,
      halfW: 0.12,
      halfD: wallThickness / 2 + 0.04,
      tag: "door",
    },
    {
      id: `room:${room.building_id}:jamb:right`,
      type: "box",
      x: door.x + gap / 2 + 0.12,
      z: bounds.maxZ,
      halfW: 0.12,
      halfD: wallThickness / 2 + 0.04,
      tag: "door",
    },
  );

  for (const prop of room.props) {
    if (prop.walkable) continue;
    const c = propCollider(room, prop);
    if (c) colliders.push(c);
  }
  for (const decor of room.decor ?? []) {
    const id = `decor:${room.building_id}:${decor.id}`;
    const padding = decor.collider?.padding ?? 0.05;
    if (!decor.collider) continue;
    const [dx, , dz] = decor.position;
    const scale = decor.scale ?? 1;
    if (decor.collider.type === "cylinder") {
      const radius = Math.max(0.08, (decor.collider.radius ?? 0.25) * scale + padding);
      colliders.push({ id, type: "circle", x: dx, z: dz, radius, height: decor.collider.height ?? 1, tag: "prop" });
    } else {
      colliders.push({
        id,
        type: "box",
        x: dx,
        z: dz,
        halfW: Math.max(0.05, ((decor.collider.width ?? 0.6) * scale) / 2 + padding),
        halfD: Math.max(0.05, ((decor.collider.depth ?? 0.6) * scale) / 2 + padding),
        rotation: decor.rotation_y ?? 0,
        height: decor.collider.height ?? 1,
        tag: "prop",
      });
    }
  }
  return colliders;
}

/** Bouwt de collider van één prop (box of cilinder) op basis van zijn definitie. */
export function propCollider(room: InteriorRoomDef, prop: InteriorPropDef): BoxCollider | CircleCollider | null {
  if (prop.walkable || !prop.collider) return null;
  const padding = prop.collider.padding ?? 0.05;
  const [px, , pz] = prop.position;
  const rotation = prop.rotation_y ?? prop.rotation?.[1] ?? 0;
  const scaleX = prop.scale?.[0] ?? 1;
  const scaleZ = prop.scale?.[2] ?? 1;
  if (prop.collider.type === "cylinder") {
    const radius = Math.max(0.08, (prop.collider.radius ?? 0.3) * Math.max(scaleX, scaleZ) + padding);
    return {
      id: `prop:${room.building_id}:${prop.id}`,
      type: "circle",
      x: px,
      z: pz,
      radius,
      height: prop.collider.height ?? 1.2,
      tag: "furniture",
    };
  }
  const halfW = Math.max(0.05, ((prop.collider.width ?? 0.8) * scaleX) / 2 + padding);
  const halfD = Math.max(0.05, ((prop.collider.depth ?? 0.8) * scaleZ) / 2 + padding);
  return {
    id: `prop:${room.building_id}:${prop.id}`,
    type: "box",
    x: px,
    z: pz,
    halfW,
    halfD,
    rotation,
    height: prop.collider.height ?? 1.2,
    tag: "furniture",
  };
}

export function propById(room: InteriorRoomDef, propId: string): InteriorPropDef | null {
  return room.props.find((prop) => prop.id === propId) ?? null;
}

export function interactionById(
  prop: InteriorPropDef,
  action: string | null | undefined,
): InteriorInteractionDef | null {
  if (!action) return prop.interactions[0] ?? null;
  return prop.interactions.find((item) => item.action === action) ?? null;
}

/** Lijst van alle interacties in een kamer (voor prompt/UI). */
export function listRoomInteractions(room: InteriorRoomDef): Array<{
  prop_id: string;
  prop_name: string;
  action: string;
  label: string;
  duration_sec: number;
}> {
  const out: Array<{ prop_id: string; prop_name: string; action: string; label: string; duration_sec: number }> = [];
  for (const prop of room.props) {
    for (const interaction of prop.interactions) {
      out.push({
        prop_id: prop.id,
        prop_name: prop.name_nl ?? prop.name,
        action: interaction.action,
        label: interaction.label,
        duration_sec: interaction.duration_sec,
      });
    }
  }
  return out;
}

/** True als een punt binnen de loopbare kamer valt (met marge). */
export function pointInRoom(room: InteriorRoomDef, x: number, z: number, margin = 0): boolean {
  const b = room.room_bounds;
  return x >= b.minX + margin && x <= b.maxX - margin && z >= b.minZ + margin && z <= b.maxZ - margin;
}
