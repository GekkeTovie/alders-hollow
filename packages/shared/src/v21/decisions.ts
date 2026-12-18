import { z } from "zod";
import { V21ActionIdSchema, type V21ActionId } from "./locations.js";
import { CRAFTING_STATIONS, ItemSlugSchema, type CraftingStation } from "./items.js";
import { MEMORY_PARTITIONS, type MemoryPartition } from "./core.js";

/**
 * Alder's Hollow v2.1 — strict English LLM schemas.
 * DecisionV21Schema and DaytimeSleepConsolidationSchema are the Zod contracts
 * for Session 1 prompts/validation and Session 2 execution.
 */

const countWords = (value: string): number => value.trim().split(/\s+/).filter(Boolean).length;

const wordLimited = (maxWords: number, maxChars: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxChars)
    .refine((s) => countWords(s) <= maxWords, { message: `use at most ${maxWords} words` });

const ParamsSchema = z.record(z.unknown());

export const WANT_REQUEST_KINDS = ["photo", "make", "draw", "something_else"] as const;
export type WantRequestKind = (typeof WANT_REQUEST_KINDS)[number];
export const WantRequestKindSchema = z.enum(WANT_REQUEST_KINDS);

/** New bounty-board kinds plus legacy v2.1 kinds so old rows and tests still parse. */
export const WANT_REQUEST_TYPES = [
  "photo",
  "make",
  "draw",
  "something_else",
  "tool",
  "building",
  "api_ingredient",
  "trellis_prop",
] as const;
export type WantRequestType = (typeof WANT_REQUEST_TYPES)[number];
export const WantRequestTypeSchema = z.enum(WANT_REQUEST_TYPES);

export const WANT_CHANNELS = ["bounty_board", "offering_altar", "phone_booth"] as const;
export type WantChannel = (typeof WANT_CHANNELS)[number];
export const WantChannelSchema = z.enum(WANT_CHANNELS);

export const WANT_STATUSES = ["pending", "granted", "declined"] as const;
export type WantStatus = (typeof WANT_STATUSES)[number];
export const WantStatusSchema = z.enum(WANT_STATUSES);

/** Maker Protocol draft (v2.1 English field names). */
export const MakerRequestV21DraftSchema = z
  .object({
    request_type: WantRequestTypeSchema,
    title: z.string().trim().min(2).max(80),
    channel: WantChannelSchema.optional().default("bounty_board"),
    reason_boredom: z.string().trim().min(5).max(400),
    first_experiment: z.string().trim().min(5).max(400),
    world_fit: z.string().trim().min(5).max(400),
  })
  .strict();
export type MakerRequestV21Draft = z.output<typeof MakerRequestV21DraftSchema>;

function isSlug(value: unknown): value is string {
  return typeof value === "string" && ItemSlugSchema.safeParse(value).success;
}

function addParamIssue(ctx: z.RefinementCtx, path: (string | number)[], message: string): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
}

function validateInventoryParams(
  action: V21ActionId,
  params: Record<string, unknown>,
  ctx: z.RefinementCtx,
): void {
  const base = ["params"];
  switch (action) {
    case "use_item":
    case "eat_drink_item":
    case "give_item_tik": {
      if (!isSlug(params.item_slug)) addParamIssue(ctx, [...base, "item_slug"], `${action} requires params.item_slug`);
      break;
    }
    case "place_item_display": {
      if (!isSlug(params.item_slug)) addParamIssue(ctx, [...base, "item_slug"], "place_item_display requires params.item_slug");
      if (
        typeof params.storage_slot !== "string" ||
        !["roost_shelf", "atelier_bench", "world_placed"].includes(params.storage_slot)
      ) {
        addParamIssue(
          ctx,
          [...base, "storage_slot"],
          "place_item_display requires params.storage_slot (roost_shelf | atelier_bench | world_placed)",
        );
      }
      break;
    }
    case "brew_potion": {
      const ingredients = params.ingredients;
      if (
        !Array.isArray(ingredients) ||
        ingredients.length < 2 ||
        ingredients.length > 3 ||
        !ingredients.every(isSlug)
      ) {
        addParamIssue(ctx, [...base, "ingredients"], "brew_potion requires params.ingredients with 2-3 item slugs");
      }
      if (params.station !== undefined) {
        if (typeof params.station !== "string" || !(CRAFTING_STATIONS as readonly string[]).includes(params.station)) {
          addParamIssue(ctx, [...base, "station"], "brew_potion params.station must be a crafting station");
        }
      }
      break;
    }
    case "craft_at_station": {
      if (typeof params.station !== "string" || !(CRAFTING_STATIONS as readonly string[]).includes(params.station)) {
        addParamIssue(ctx, [...base, "station"], "craft_at_station requires params.station");
      }
      const ingredients = params.ingredients;
      if (
        !Array.isArray(ingredients) ||
        ingredients.length < 1 ||
        ingredients.length > 3 ||
        !ingredients.every(isSlug)
      ) {
        addParamIssue(ctx, [...base, "ingredients"], "craft_at_station requires params.ingredients with 1-3 item slugs");
      }
      break;
    }
    case "walk_to_room":
    case "walk_to":
    case "roam": {
      if (params.room_id !== undefined && (typeof params.room_id !== "string" || !params.room_id.trim())) {
        addParamIssue(ctx, [...base, "room_id"], `${action} params.room_id must be a place id`);
      }
      const hasX = params.x !== undefined;
      const hasZ = params.z !== undefined;
      if (hasX !== hasZ) {
        addParamIssue(ctx, base, `${action} free point needs both params.x and params.z`);
      }
      if (hasX && hasZ) {
        if (typeof params.x !== "number" || !Number.isFinite(params.x) || typeof params.z !== "number" || !Number.isFinite(params.z)) {
          addParamIssue(ctx, base, `${action} params.x and params.z must be finite numbers`);
        }
      }
      break;
    }
    case "submit_maker_request": {
      const parsed = MakerRequestV21DraftSchema.safeParse(params);
      if (!parsed.success) {
        addParamIssue(
          ctx,
          base,
          "submit_maker_request requires maker request params (request_type, title, reason_boredom, first_experiment, world_fit)",
        );
      }
      break;
    }
    case "smith_item": {
      if (typeof params.recipe_slug !== "string" || !params.recipe_slug.trim()) {
        addParamIssue(ctx, [...base, "recipe_slug"], "smith_item requires params.recipe_slug");
      }
      break;
    }
    case "repair_item":
    case "equip_item":
    case "unequip_item": {
      if (!isSlug(params.item_slug)) addParamIssue(ctx, [...base, "item_slug"], `${action} requires params.item_slug`);
      break;
    }
    case "spar":
      break;
    case "craft_rune": {
      const recipe = typeof params.recipe === "string" ? params.recipe.trim() : typeof params.recipe_slug === "string" ? params.recipe_slug.trim() : "";
      if (!recipe) addParamIssue(ctx, [...base, "recipe"], "craft_rune requires params.recipe");
      break;
    }
    case "enchant_item": {
      if (!isSlug(params.item_slug)) addParamIssue(ctx, [...base, "item_slug"], "enchant_item requires params.item_slug");
      if (!isSlug(params.rune_slug)) addParamIssue(ctx, [...base, "rune_slug"], "enchant_item requires params.rune_slug");
      if (params.slot !== undefined && (typeof params.slot !== "number" || !Number.isInteger(params.slot) || params.slot < 0 || params.slot > 1)) {
        addParamIssue(ctx, [...base, "slot"], "enchant_item params.slot must be 0 or 1");
      }
      break;
    }
    case "disenchant_item": {
      if (!isSlug(params.item_slug)) addParamIssue(ctx, [...base, "item_slug"], "disenchant_item requires params.item_slug");
      if (typeof params.slot !== "number" || !Number.isInteger(params.slot) || params.slot < 0 || params.slot > 1) {
        addParamIssue(ctx, [...base, "slot"], "disenchant_item requires params.slot (0 or 1)");
      }
      break;
    }
    case "transfer_rune": {
      if (!isSlug(params.from_slug)) addParamIssue(ctx, [...base, "from_slug"], "transfer_rune requires params.from_slug");
      if (!isSlug(params.to_slug)) addParamIssue(ctx, [...base, "to_slug"], "transfer_rune requires params.to_slug");
      if (typeof params.slot !== "number" || !Number.isInteger(params.slot) || params.slot < 0 || params.slot > 1) {
        addParamIssue(ctx, [...base, "slot"], "transfer_rune requires params.slot (0 or 1)");
      }
      break;
    }
    case "sell_item":
    case "buy_item": {
      if (!isSlug(params.item_slug)) addParamIssue(ctx, [...base, "item_slug"], `${action} requires params.item_slug`);
      if (params.quantity !== undefined && (typeof params.quantity !== "number" || !Number.isInteger(params.quantity) || params.quantity < 1 || params.quantity > 3)) {
        addParamIssue(ctx, [...base, "quantity"], `${action} params.quantity must be 1-3`);
      }
      break;
    }
    default:
      break;
  }
}

export const DecisionMoveV21Schema = z
  .object({
    action: V21ActionIdSchema,
    target: z.string().trim().min(1).max(80).nullable().optional().default(null),
    params: ParamsSchema.optional().default({}),
    why: z.string().trim().min(1).max(240),
    speech: z.string().trim().max(300).nullable().optional().default(null),
  })
  .strict()
  .superRefine((move, ctx) => validateInventoryParams(move.action, move.params ?? {}, ctx));

export type DecisionMoveV21 = z.output<typeof DecisionMoveV21Schema>;

export const DecisionV21Schema = z
  .object({
    feeling_words: wordLimited(12, 160),
    thought: wordLimited(25, 300),
    moves: z.array(DecisionMoveV21Schema).min(1).max(3),
    lookup: z.array(z.string().trim().min(2).max(80)).max(3).optional(),
    maker_request: MakerRequestV21DraftSchema.nullable().optional(),
    /** Optional interest from interest_library (id/topic) or a new interest label Alder wants to follow. */
    interest_choice: z.string().trim().min(2).max(60).nullable().optional(),
  })
  .strict();

export type DecisionV21 = z.output<typeof DecisionV21Schema>;

/* ---------------------- Daytime Sleep Consolidation ---------------------- */

export const MemoryPartitionSchema = z.enum(MEMORY_PARTITIONS);

export const SleepMemoryV21Schema = z
  .object({
    partition: MemoryPartitionSchema,
    text: z.string().trim().min(3).max(240),
    strength: z.number().min(0.3).max(0.95),
  })
  .strict();
export type SleepMemoryV21 = z.output<typeof SleepMemoryV21Schema>;

export const BeliefUpdateV21Schema = z
  .object({
    text: z.string().trim().min(3).max(220),
    confidence: z.number().min(0).max(1),
    evidence_delta: z.number().int().min(0).max(10).optional().default(1),
  })
  .strict();
export type BeliefUpdateV21 = z.output<typeof BeliefUpdateV21Schema>;

export const SheetProposalV21Schema = z
  .object({
    text: z.string().trim().min(5).max(180),
    evidence_cycles: z.number().int().min(6).max(60),
  })
  .strict();
export type SheetProposalV21 = z.output<typeof SheetProposalV21Schema>;

export const CrossPollinationSchema = z
  .object({
    title: z.string().trim().min(3).max(80),
    hypothesis: z.string().trim().min(10).max(300),
    first_experiment: z.string().trim().min(5).max(300),
    source_interests: z.tuple([z.string().trim().min(1).max(80), z.string().trim().min(1).max(80)]),
  })
  .strict();
export type CrossPollination = z.output<typeof CrossPollinationSchema>;

export const DaytimeSleepConsolidationSchema = z
  .object({
    diary_entry: z.string().trim().min(20).max(2500),
    new_memories: z.array(SleepMemoryV21Schema).min(1).max(3),
    belief_updates: z.array(BeliefUpdateV21Schema).min(0).max(4),
    sheet_proposal: SheetProposalV21Schema.nullable().optional().default(null),
    cross_pollination: CrossPollinationSchema.nullable().optional().default(null),
    compass_update: z.string().trim().min(8).max(400),
  })
  .strict();
export type DaytimeSleepConsolidation = z.output<typeof DaytimeSleepConsolidationSchema>;

/** Convenience aliases for code that works with partitions/stations. */
export type SleepPartition = MemoryPartition;
export type SleepCraftingStation = CraftingStation;
