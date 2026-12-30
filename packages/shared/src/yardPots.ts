import { z } from "zod";
import type { ApiEnvelope } from "./types.js";
import { VisitorIdSchema } from "./api-schemas.js";

/**
 * Breakable yard pots on the Offering Altar plaza and by the Kitchen Garden.
 * A visitor can push or throw an intact pot; it breaks and its shards stay on the
 * ground until Alder or a visitor sweeps them up. State lives on world_props_state
 * (kind "pot"), so the 3D movable-props rig draws pots and shards without a
 * second source. All texts are neutral English.
 */

export const YARD_POT_IDS = [
  "pot:shrine:clay",
  "pot:shrine:glaze",
  "pot:garden:clay",
  "pot:garden:glaze",
] as const;
export const YardPotIdSchema = z.enum(YARD_POT_IDS);
export type YardPotId = z.infer<typeof YardPotIdSchema>;

export type YardPotLocationId = "shrine" | "kitchen_garden";

export interface YardPotDef {
  id: YardPotId;
  location_id: YardPotLocationId;
  slug: string;
  label: string;
  x: number;
  z: number;
  /** Number of shards left on the ground when the pot breaks. */
  shards: number;
  /** Colour hint for the shards model (the scene draws clay and glaze). */
  material: "clay" | "glaze";
}

export const YARD_POTS: YardPotDef[] = [
  {
    id: "pot:shrine:clay",
    location_id: "shrine",
    slug: "shrine_clay",
    label: "Terracotta pot by the altar",
    x: 5.2,
    z: 6.2,
    shards: 3,
    material: "clay",
  },
  {
    id: "pot:shrine:glaze",
    location_id: "shrine",
    slug: "shrine_glaze",
    label: "Blue-glazed pot by the altar",
    x: -5.4,
    z: 5.6,
    shards: 4,
    material: "glaze",
  },
  {
    id: "pot:garden:clay",
    location_id: "kitchen_garden",
    slug: "garden_clay",
    label: "Clay flower pot by the garden",
    x: 36.4,
    z: -11.6,
    shards: 3,
    material: "clay",
  },
  {
    id: "pot:garden:glaze",
    location_id: "kitchen_garden",
    slug: "garden_glaze",
    label: "Glazed planter by the garden",
    x: 38.8,
    z: -12.3,
    shards: 4,
    material: "glaze",
  },
];

export function getYardPot(id: string): YardPotDef | null {
  return YARD_POTS.find((entry) => entry.id === id) ?? null;
}

export type YardPotStatus = "intact" | "broken" | "cleaned";
export type YardPotBreakAction = "push" | "throw";

/** Maximum distance a thrown pot can travel from its resting spot. */
export const YARD_POT_THROW_RANGE = 9;

export const YardPotBreakInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
    pot_id: YardPotIdSchema,
    action: z.enum(["push", "throw"]),
    x: z.number().finite().min(-1000).max(1000).optional(),
    z: z.number().finite().min(-1000).max(1000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.action === "throw" && (typeof value.x !== "number" || typeof value.z !== "number")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["x"],
        message: "Throwing a pot needs a target x and z.",
      });
    }
  });
export type YardPotBreakInput = z.infer<typeof YardPotBreakInputSchema>;

export interface YardPotView extends YardPotDef {
  status: YardPotStatus;
  shard_count: number;
  broken_by: string | null;
  broken_at: string | null;
  broken_action: YardPotBreakAction | null;
  cleaned_by: string | null;
  cleaned_at: string | null;
  message: string | null;
}

export interface YardPotsResponse extends ApiEnvelope {
  pots: YardPotView[];
}

export interface YardPotBreakResponse extends ApiEnvelope {
  pot: YardPotView;
  pots: YardPotView[];
}
