import { z } from "zod";

/**
 * Alder's Hollow v2.1 — inventory, item catalog, alchemy, active effects
 * and TRELLIS job contracts. DB columns use *_json; REST payloads expose
 * parsed fields (see docs/V2.1-CONTRACTS.md).
 */

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

export const ItemSlugSchema = z
  .string()
  .trim()
  .regex(SLUG_RE, "use a lowercase slug (a-z, 0-9, _ or -), 2-64 chars");

export const ITEM_CATEGORIES = [
  "ingredient",
  "food_drink",
  "potion_concoction",
  "crafted_item",
  "trinket_gift",
] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];
export const ItemCategorySchema = z.enum(ITEM_CATEGORIES);

export const ITEM_ASSET_STATUSES = ["placeholder", "queued", "processing", "ready", "failed"] as const;
export type ItemAssetStatus = (typeof ITEM_ASSET_STATUSES)[number];
export const ItemAssetStatusSchema = z.enum(ITEM_ASSET_STATUSES);

export const STORAGE_SLOTS = ["satchel", "roost_shelf", "atelier_bench", "world_placed"] as const;
export type StorageSlot = (typeof STORAGE_SLOTS)[number];
export const StorageSlotSchema = z.enum(STORAGE_SLOTS);

export const INVENTORY_SOURCES = [
  "scavenged",
  "brewed",
  "crafted",
  "visitor_gift",
  "tik_gift",
  "vending",
  "wish",
] as const;
export type InventorySource = (typeof INVENTORY_SOURCES)[number];
export const InventorySourceSchema = z.enum(INVENTORY_SOURCES);

export const CRAFTING_STATIONS = ["atelier", "sound_corner", "terminal_cafe", "roost"] as const;
export type CraftingStation = (typeof CRAFTING_STATIONS)[number];
export const CraftingStationSchema = z.enum(CRAFTING_STATIONS);

export const TRELLIS_TARGET_TYPES = ["item", "prop", "building"] as const;
export type TrellisTargetType = (typeof TRELLIS_TARGET_TYPES)[number];
export const TrellisTargetTypeSchema = z.enum(TRELLIS_TARGET_TYPES);

export const TRELLIS_JOB_STATUSES = ["queued", "claimed", "processing", "completed", "failed"] as const;
export type TrellisJobStatus = (typeof TRELLIS_JOB_STATUSES)[number];
export const TrellisJobStatusSchema = z.enum(TRELLIS_JOB_STATUSES);

export const VISUAL_FX_KNOWN = [
  "warm_amber_motes",
  "sleepy_steam",
  "soot_cloud",
  "hiccup_mist",
  "sparkle",
  "none",
] as const;

export const V21Vec3Schema = z.object({ x: z.number(), y: z.number(), z: z.number() }).strict();

/** Parsed modifiers_json of an active effect or catalog item. */
export const EffectModifiersSchema = z
  .object({
    need_deltas: z.record(z.number()).optional(),
    mood_delta: z.number().min(-1).max(1).optional(),
    energy_delta: z.number().min(-1).max(1).optional(),
    creativity_boost: z.number().min(-1).max(1).optional(),
    focus_boost: z.number().min(-1).max(1).optional(),
  })
  .strict();
export type EffectModifiers = z.infer<typeof EffectModifiersSchema>;

/** REST shape for a row in item_catalog (JSON columns parsed). */
export const ItemCatalogEntrySchema = z
  .object({
    slug: ItemSlugSchema,
    name: z.string().trim().min(1).max(120),
    category: ItemCategorySchema,
    description: z.string().trim().max(1000),
    alchemy_tags: z.array(z.string().trim().min(1).max(40)).max(12),
    effects: EffectModifiersSchema,
    is_custom_invented: z.boolean(),
    invented_by: z.string().trim().max(80).nullable(),
    trellis_prompt: z.string().trim().max(1000).nullable(),
    model_glb_url: z.string().trim().max(300).nullable(),
    photo_url: z.string().trim().max(300).nullable(),
    asset_status: ItemAssetStatusSchema,
    created_day: z.number().int().min(1),
    created_at: z.string().min(1),
    /** Fase 2 additieve velden (optioneel voor bestaande clients/tests). */
    item_kind: z.string().trim().min(1).max(40).optional(),
    stats: z.record(z.number()).optional(),
    enchant_slots: z.number().int().min(0).max(2).optional(),
    base_value: z.number().int().min(0).optional(),
    rarity: z.enum(["common", "uncommon", "rare"]).optional(),
  })
  .strict();
export type ItemCatalogEntry = z.infer<typeof ItemCatalogEntrySchema>;

/** REST shape for inventory_items joined with item_catalog. */
export const InventoryItemSchema = z
  .object({
    id: z.number().int().positive(),
    item_slug: ItemSlugSchema,
    quantity: z.number().int().min(0),
    storage_slot: StorageSlotSchema,
    placed_pos: V21Vec3Schema.nullable(),
    source: InventorySourceSchema,
    source_note: z.string().trim().max(240).nullable(),
    acquired_day: z.number().int().min(1),
    updated_at: z.string().min(1),
    item: ItemCatalogEntrySchema,
    /** Fase 2 additieve velden. */
    quality: z.enum(["poor", "common", "fine", "masterwork"]).optional(),
    durability: z.number().int().min(0).nullable().optional(),
    enchantments: z.array(z.record(z.unknown())).optional(),
    equipped_slot: z.enum(["weapon", "armor", "tool"]).nullable().optional(),
  })
  .strict();
export type InventoryItem = z.infer<typeof InventoryItemSchema>;

/** REST shape for a grimoire row in alchemy_recipes joined with the result item. */
export const AlchemyRecipeSchema = z
  .object({
    id: z.number().int().positive(),
    ingredients: z.array(ItemSlugSchema).min(2).max(3),
    station: CraftingStationSchema,
    result_item_slug: ItemSlugSchema,
    discovery_note: z.string().trim().max(1000),
    times_crafted: z.number().int().min(0),
    discovered_day: z.number().int().min(1),
    result_item: ItemCatalogEntrySchema,
    /** Fase 2 grimoire-velden. */
    last_crafted_day: z.number().int().min(1).nullable().optional(),
    is_favorite: z.boolean().optional(),
    recipe_kind: z.enum(["brew", "smith", "rune"]).optional(),
  })
  .strict();
export type AlchemyRecipe = z.infer<typeof AlchemyRecipeSchema>;

export const ActiveEffectSchema = z
  .object({
    id: z.number().int().positive(),
    effect_key: z.string().trim().min(1).max(80),
    source_item_slug: ItemSlugSchema.nullable(),
    label: z.string().trim().min(1).max(120),
    modifiers: EffectModifiersSchema,
    visual_fx: z.string().trim().max(60).nullable(),
    started_at: z.string().min(1),
    expires_at: z.string().min(1),
  })
  .strict();
export type ActiveEffect = z.infer<typeof ActiveEffectSchema>;

/** Structured design brief stored with a TRELLIS job (style guide v1). */
export const TrellisItemBriefSchema = z
  .object({
    slug: z.string().trim().min(1).max(120),
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000),
    category: ItemCategorySchema,
    materials: z.array(z.string().trim().min(1).max(60)).min(1).max(8),
    size: z
      .object({
        size_class: z.string().trim().min(1).max(40),
        max_dim_m: z.number().positive().max(10),
        triangle_budget: z.number().int().positive().max(20000),
        texture_size: z.number().int().positive().max(2048),
      })
      .strict(),
    style: z
      .object({
        style_id: z.string().trim().min(1).max(80),
        style_version: z.number().int().positive(),
        palette: z.record(z.string().regex(/^#[0-9A-Fa-f]{6}$/)),
      })
      .strict(),
    prompt: z.string().trim().min(1).max(1200),
    negative_prompt: z.string().trim().min(1).max(1200),
    seed: z.number().int().min(1),
  })
  .strict();
export type TrellisItemBrief = z.infer<typeof TrellisItemBriefSchema>;

export const TrellisAssetJobSchema = z
  .object({
    id: z.number().int().positive(),
    target_type: TrellisTargetTypeSchema,
    target_slug: z.string().trim().min(1).max(120),
    prompt: z.string().trim().max(1200),
    brief: TrellisItemBriefSchema.nullable(),
    status: TrellisJobStatusSchema,
    attempts: z.number().int().min(0),
    max_attempts: z.number().int().min(1).max(10),
    claimed_by: z.string().trim().max(80).nullable(),
    glb_path: z.string().trim().max(300).nullable(),
    photo_path: z.string().trim().max(300).nullable(),
    error_msg: z.string().trim().max(500).nullable(),
    created_at: z.string().min(1),
    completed_at: z.string().nullable(),
  })
  .strict();
export type TrellisAssetJob = z.infer<typeof TrellisAssetJobSchema>;
