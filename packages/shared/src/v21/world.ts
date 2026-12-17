import { z } from "zod";
import { V21Vec3Schema, TrellisTargetTypeSchema } from "./items.js";
import { CanonicalRoomIdSchema, type CanonicalRoomId } from "./locations.js";

/**
 * Alder's Hollow v2.1 — collider, doorway, navigation and TRELLIS manifest
 * contracts. Existing 2D collision helpers stay in packages/shared/src/collision.ts.
 */

export const NAV_NODE_KINDS = [
  "outdoor_waypoint",
  "building_entrance",
  "door",
  "indoor_waypoint",
  "prop_interact",
] as const;
export type NavNodeKind = (typeof NAV_NODE_KINDS)[number];
export const NavNodeKindSchema = z.enum(NAV_NODE_KINDS);

export const NavNodeSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    kind: NavNodeKindSchema,
    location_id: z.string().trim().min(1).max(80),
    room_id: CanonicalRoomIdSchema.nullable(),
    prop_id: z.string().trim().max(80).nullable(),
    position: V21Vec3Schema,
    label: z.string().trim().max(120).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  })
  .strict();
export type NavNode = z.infer<typeof NavNodeSchema>;

export const NAV_EDGE_KINDS = ["outdoor_path", "doorway", "indoor_path", "prop_access"] as const;
export type NavEdgeKind = (typeof NAV_EDGE_KINDS)[number];
export const NavEdgeKindSchema = z.enum(NAV_EDGE_KINDS);

export const NavEdgeSchema = z
  .object({
    from: z.string().trim().min(1).max(80),
    to: z.string().trim().min(1).max(80),
    kind: NavEdgeKindSchema,
    cost: z.number().positive().optional(),
    bidirectional: z.boolean().optional(),
  })
  .strict();
export type NavEdge = z.infer<typeof NavEdgeSchema>;

export const DoorGapV21Schema = z
  .object({
    x: z.number(),
    z: z.number(),
    width: z.number().positive(),
    height: z.number().positive().optional(),
  })
  .strict();

export const DoorwayPortalSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    building_id: z.string().trim().min(1).max(80),
    location_id: z.string().trim().min(1).max(80),
    room_id: CanonicalRoomIdSchema,
    exterior: z.object({ x: z.number(), z: z.number(), radius: z.number().positive() }).strict(),
    interior: z.object({ x: z.number(), z: z.number(), radius: z.number().positive() }).strict(),
    door: DoorGapV21Schema,
    wall_thickness: z.number().positive().optional(),
  })
  .strict();
export type DoorwayPortal = z.infer<typeof DoorwayPortalSchema>;

export const AnchorTransformSchema = z
  .object({
    position: V21Vec3Schema,
    rotation: V21Vec3Schema,
    scale: V21Vec3Schema,
  })
  .strict();
export type AnchorTransform = z.infer<typeof AnchorTransformSchema>;

/** One entry in assets/trellis-manifest.json (Bible section 5.3). */
export const TrellisManifestEntrySchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    target_type: TrellisTargetTypeSchema,
    prompt: z.string().trim().min(3).max(1200),
    target_building: z.string().trim().max(80).nullable(),
    anchor_transform: AnchorTransformSchema,
    interactable_actions: z.array(z.string().trim().min(1).max(60)).max(20),
    glb_path: z.string().trim().min(1).max(300),
  })
  .strict();
export type TrellisManifestEntry = z.infer<typeof TrellisManifestEntrySchema>;

/** Canonical room lookup used by layout/collision consumers. */
export type RoomId = CanonicalRoomId;
