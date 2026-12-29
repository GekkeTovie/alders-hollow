import { z } from "zod";
import { VisitorIdSchema } from "./api-schemas.js";
import type { ApiEnvelope } from "./types.js";

/** Roost nest and its gifts, pots and favorite. State lives on world_props_state. */
export const NEST_ID = "nest:roost";
export const NEST_SEED_POSITION = { x: 0, z: -29.4 };

export const NEST_GIFT_IDS = ["gift:roost:bell", "gift:roost:leaf", "gift:roost:tin"] as const;
export const NestGiftIdSchema = z.enum(NEST_GIFT_IDS);
export type NestGiftId = z.infer<typeof NestGiftIdSchema>;

export const NestPositionSchema = z
  .object({
    x: z.number().finite().min(-500).max(500),
    z: z.number().finite().min(-500).max(500),
  })
  .strict();
export type NestPosition = z.infer<typeof NestPositionSchema>;

export const NestGiftDefSchema = z
  .object({
    id: NestGiftIdSchema,
    slug: z.string().trim().regex(/^[a-z][a-z0-9_]{2,32}$/, "use a lowercase gift slug"),
    label: z.string().trim().min(1).max(60),
    blurb: z.string().trim().min(1).max(140),
    waiting: NestPositionSchema,
    approved: NestPositionSchema,
  })
  .strict();
export type NestGiftDef = z.infer<typeof NestGiftDefSchema>;

/** Fixed gift whitelist: waiting spots in the nest and fixed approved spots in the Roost. */
export const NEST_GIFTS: NestGiftDef[] = z
  .array(NestGiftDefSchema)
  .length(3)
  .superRefine((gifts, ctx) => {
    const ids = new Set<string>();
    const slugs = new Set<string>();
    const slots = new Set<string>();
    gifts.forEach((gift, index) => {
      if (ids.has(gift.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "id"], message: "duplicate gift id" });
      }
      ids.add(gift.id);
      if (slugs.has(gift.slug)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "slug"], message: "duplicate gift slug" });
      }
      slugs.add(gift.slug);
      const slotKey = `${gift.approved.x},${gift.approved.z}`;
      if (slots.has(slotKey)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "approved"], message: "duplicate fixed slot" });
      }
      slots.add(slotKey);
    });
  })
  .parse([
    {
      id: "gift:roost:bell",
      slug: "bell",
      label: "Little brass bell",
      blurb: "A tiny bell with a warm chime.",
      waiting: { x: -1.4, z: -29.2 },
      approved: { x: 2.2, z: -28.9 },
    },
    {
      id: "gift:roost:leaf",
      slug: "leaf",
      label: "Pressed moon leaf",
      blurb: "A silver-green leaf pressed flat between two pages.",
      waiting: { x: 0, z: -28.7 },
      approved: { x: 2.8, z: -29.2 },
    },
    {
      id: "gift:roost:tin",
      slug: "tin",
      label: "Tiny tea tin",
      blurb: "A dented tin that still smells of mint.",
      waiting: { x: 1.4, z: -29.2 },
      approved: { x: 3.4, z: -29.5 },
    },
  ]);

export const NEST_POT_IDS = ["pot:roost:clay", "pot:roost:glazed"] as const;
export const NestPotIdSchema = z.enum(NEST_POT_IDS);
export type NestPotId = z.infer<typeof NestPotIdSchema>;

export const NestPotDefSchema = z
  .object({
    id: NestPotIdSchema,
    slug: z.string().trim().regex(/^[a-z][a-z0-9_]{2,32}$/, "use a lowercase pot slug"),
    label: z.string().trim().min(1).max(60),
    x: z.number().finite().min(-500).max(500),
    z: z.number().finite().min(-500).max(500),
    shards: z.number().int().min(2).max(5),
  })
  .strict();
export type NestPotDef = z.infer<typeof NestPotDefSchema>;

/** Fixed pots in the Roost: placing one breaks it and leaves its shards on the ground. */
export const NEST_POTS: NestPotDef[] = z
  .array(NestPotDefSchema)
  .length(2)
  .superRefine((pots, ctx) => {
    const ids = new Set<string>();
    pots.forEach((pot, index) => {
      if (ids.has(pot.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "id"], message: "duplicate pot id" });
      ids.add(pot.id);
    });
  })
  .parse([
    {
      id: "pot:roost:clay",
      slug: "clay",
      label: "Terracotta herb pot",
      x: -1.9,
      z: -28.3,
      shards: 3,
    },
    {
      id: "pot:roost:glazed",
      slug: "glazed",
      label: "Blue-glazed pot",
      x: -2.5,
      z: -28.9,
      shards: 4,
    },
  ]);

/** Strict gift action input (inspect, approve, toss, pick). */
export const NestGiftActionInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
    gift_id: NestGiftIdSchema,
  })
  .strict();
export type NestGiftActionInput = z.infer<typeof NestGiftActionInputSchema>;

/** Strict pot place input: the pot breaks at the given valid ground position. */
export const NestPotPlaceInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
    pot_id: NestPotIdSchema,
    x: z.number().finite().min(-1000).max(1000),
    z: z.number().finite().min(-1000).max(1000),
  })
  .strict();
export type NestPotPlaceInput = z.infer<typeof NestPotPlaceInputSchema>;

/** Strict pot clean input. */
export const NestPotCleanInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
    pot_id: NestPotIdSchema,
  })
  .strict();
export type NestPotCleanInput = z.infer<typeof NestPotCleanInputSchema>;

export type NestGiftStatus = "waiting" | "approved" | "tossed";
export type NestPotStatus = "intact" | "broken" | "cleaned";

export interface NestFavorite {
  gift_id: NestGiftId;
  slug: string;
  label: string;
  pick_count: number;
  line: string;
  obsession: string;
  chosen_at: string;
}

export interface NestGiftView extends NestGiftDef {
  status: NestGiftStatus;
  inspected: boolean;
  inspected_by: string | null;
  inspected_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  pick_count: number;
  /** Current visual spot: waiting spot, fixed approved spot, or waiting spot (hidden) when tossed. */
  x: number;
  z: number;
  visible: boolean;
  message: string | null;
}

export interface NestPotView extends NestPotDef {
  status: NestPotStatus;
  shard_count: number;
  placed_by: string | null;
  placed_at: string | null;
  cleaned_by: string | null;
  cleaned_at: string | null;
  visible: boolean;
  message: string | null;
}

export interface NestView {
  prop_id: string;
  label: string;
  x: number;
  z: number;
  gifts: NestGiftView[];
  pots: NestPotView[];
  favorite: NestFavorite | null;
  counts: {
    waiting: number;
    approved: number;
    tossed: number;
    intact: number;
    broken: number;
    cleaned: number;
    shards_remaining: number;
  };
}

export interface NestResponse extends ApiEnvelope {
  nest: NestView;
}

export interface NestGiftActionResponse extends ApiEnvelope {
  gift: NestGiftView;
  nest: NestView;
}

export interface NestPotActionResponse extends ApiEnvelope {
  pot: NestPotView;
  nest: NestView;
}

export function getNestGift(id: NestGiftId): NestGiftDef {
  const gift = NEST_GIFTS.find((entry) => entry.id === id);
  if (!gift) throw new Error(`Unknown nest gift: ${id}`);
  return gift;
}

export function getNestPot(id: NestPotId): NestPotDef {
  const pot = NEST_POTS.find((entry) => entry.id === id);
  if (!pot) throw new Error(`Unknown nest pot: ${id}`);
  return pot;
}
