import { z } from "zod";
import type { ApiEnvelope, NeedKey, TownLayout } from "../types.js";
import type { InteriorRoomDef } from "../interiors.js";
import type { Collider2D, DoorTrigger, ExteriorCollisionConfig } from "../collision.js";
import type { CanonicalRoomId } from "./locations.js";
import type { ProfessionRecord } from "../crafting/professions.js";
import type { EchoDayStatus, EconomyLedgerEntry } from "../crafting/economyRules.js";
import { MEMORY_PARTITIONS, type MemoryPartition, type SynapseMode } from "./core.js";
import {
  ActiveEffectSchema,
  AlchemyRecipeSchema,
  InventoryItemSchema,
  ItemCatalogEntrySchema,
  ItemSlugSchema,
  TrellisAssetJobSchema,
  type ActiveEffect,
  type AlchemyRecipe,
  type InventoryItem,
  type ItemCatalogEntry,
  type TrellisAssetJob,
} from "./items.js";
import {
  DaytimeSleepConsolidationSchema,
  DecisionV21Schema,
  MakerRequestV21DraftSchema,
  WantChannelSchema,
  WantRequestTypeSchema,
  WantStatusSchema,
  type DaytimeSleepConsolidation,
  type DecisionV21,
  type MakerRequestV21Draft,
  type WantChannel,
  type WantRequestType,
  type WantStatus,
} from "./decisions.js";
import {
  DoorwayPortalSchema,
  NavEdgeSchema,
  NavNodeSchema,
  TrellisManifestEntrySchema,
  type DoorwayPortal,
  type NavEdge,
  type NavNode,
  type TrellisManifestEntry,
} from "./world.js";

export {
  DaytimeSleepConsolidationSchema,
  DecisionV21Schema,
  MakerRequestV21DraftSchema,
};
export type { DecisionV21, DaytimeSleepConsolidation, MakerRequestV21Draft };

/* ------------------------------- Brain MRI ------------------------------- */

export const MRI_RING_STAGES = [
  "SOMETHING HAPPENS",
  "HEARTBEAT (NO AI)",
  "ANYTHING NEW? (NO AI)",
  "DECIDES (AI OR AUTOPILOT)",
  "HE ACTS",
  "THE TOWN",
  "TOWN ANSWERS",
  "WORDS WRITTEN (AI)",
  "KEPT",
  "SLEEP (ONCE A CYCLE)",
] as const;
export type MriRingStageLabel = (typeof MRI_RING_STAGES)[number];
export const MriRingStageSchema = z.number().int().min(1).max(10);

export const MRI_NODE_IDS = [
  "decision",
  "autopilot",
  "writer",
  "attention",
  "interests",
  "knowledge",
  "wants",
  "memory",
  "actions",
  "people",
  "feelings",
  "the_town",
] as const;
export type MriNodeId = (typeof MRI_NODE_IDS)[number];
export const MriNodeIdSchema = z.enum(MRI_NODE_IDS);

export const MriEdgeSchema = z
  .object({
    from: MriNodeIdSchema,
    to: MriNodeIdSchema,
    mode: z.enum(["engine", "ai", "stopped"]),
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    icon: z.enum(["gear", "spark", "stop"]),
    line_style: z.enum(["solid", "double", "dashed"]),
    active: z.boolean(),
  })
  .strict();
export type MriEdge = z.infer<typeof MriEdgeSchema>;

export const MriCalloutSchema = z
  .object({
    badge: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(400),
    source: z.enum(["engine", "ai", "stopped"]),
    station: z.string().trim().max(80).nullable(),
  })
  .strict();
export type MriCallout = z.infer<typeof MriCalloutSchema>;

export const MindFullnessSchema = z
  .object({
    slots_used: z.number().int().min(0).max(50),
    slots_total: z.number().int().min(1).max(50),
    occupancy: z.number().min(0).max(1),
    working_context_pressure: z.number().min(0).max(1),
  })
  .strict();
export type MindFullness = z.infer<typeof MindFullnessSchema>;

export interface MriLockedTrait {
  id: number;
  section: "core" | "drives" | "quirks" | "fears";
  text: string;
}

export interface MriAdaptiveTrait {
  id: number;
  text: string;
  origin_day: number | null;
  evidence_cycles: number;
  last_confirmed_day: number | null;
  cycles_unconfirmed: number;
  /** 0 = fresh, 1 = due for pruning after 30 unconfirmed cycles. */
  pruning_decay: number;
  active: boolean;
}

export interface MriCharacterSheet {
  locked: MriLockedTrait[];
  adaptive: MriAdaptiveTrait[];
}

export interface MriMemoryCard {
  id: number;
  text: string;
  strength: number;
  recalled: number;
  created_day: number;
  last_recalled_at: string | null;
  /** 30 integers, oldest day first; recall count per day for the 30-day recall strip. */
  recall_strip: number[];
}

export interface MriMemoryPartition {
  partition: MemoryPartition;
  limit: number;
  used: number;
  memories: MriMemoryCard[];
}

export interface MriEviction {
  id: number;
  evicted_memory_id: number;
  partition: MemoryPartition;
  evicted_text: string;
  final_score: number;
  replaced_by_memory_id: number | null;
  world_day: number;
  evicted_at: string;
}

export interface MriOpenThread {
  id: number;
  kind: "intention" | "question" | "visitor_request" | "maker_request";
  title: string;
  summary: string;
  status: "open" | "active" | "completed" | "rejected" | "faded";
  priority: number;
  created_day: number;
  updated_at: string;
}

export interface MriPromise {
  id: number;
  offering_id: number | null;
  visitor_name: string;
  promise_text: string;
  recalled_count: number;
  status: "open" | "fulfilled" | "faded";
  created_at: string;
}

export interface BrainMriResponse extends ApiEnvelope {
  ring_stage: number;
  active_nodes: MriNodeId[];
  edges: MriEdge[];
  callout: MriCallout;
  mind_fullness: MindFullness;
  vitals: { energy: number; mood: number };
  character_sheet: MriCharacterSheet;
  memory_partitions: MriMemoryPartition[];
  evictions: MriEviction[];
  open_threads: MriOpenThread[];
  promises: MriPromise[];
}

/* --------------------------------- Wants --------------------------------- */

export interface WantRecord {
  id: number;
  request_type: WantRequestType;
  title: string;
  channel: WantChannel;
  reason_boredom: string;
  first_experiment: string;
  world_fit: string;
  status: WantStatus;
  maker_note: string;
  escalation_level: number;
  created_day: number;
  created_at: string;
  resolved_at: string | null;
}

export const WantRecordSchema = z
  .object({
    id: z.number().int().positive(),
    request_type: WantRequestTypeSchema,
    title: z.string().trim().min(1).max(120),
    channel: WantChannelSchema,
    reason_boredom: z.string().trim().max(400),
    first_experiment: z.string().trim().max(400),
    world_fit: z.string().trim().max(400),
    status: WantStatusSchema,
    maker_note: z.string().trim().max(600),
    escalation_level: z.number().int().min(0).max(20),
    created_day: z.number().int().min(1),
    created_at: z.string().min(1),
    resolved_at: z.string().nullable(),
  })
  .strict();

export interface WantsResponse extends ApiEnvelope {
  meta: {
    last_request_cycle: number;
    cooldown_cycles: number;
    max_open_requests: number;
  };
  requests: WantRecord[];
  pending_count: number;
  open_slots: number;
  can_submit: boolean;
  residents: ResidentSummary[];
  resident_wants: ResidentWantRecord[];
}

/* --------------------------- Resident wants ------------------------------ */

export const RESIDENT_WANT_STATUSES = ["planned", "active", "fulfilled", "blocked", "expired"] as const;
export type ResidentWantStatus = (typeof RESIDENT_WANT_STATUSES)[number];

export interface ResidentWantStep {
  index: number;
  action_id: string;
  location_id: string;
  label: string;
  duration_sec: number;
  need_deltas: Partial<Record<NeedKey, number>>;
}

export interface ResidentWantRecord {
  id: number;
  resident_id: string;
  resident_name: string;
  kind: "alder" | "companion" | "merchant";
  need_key: NeedKey;
  title: string;
  zone_id: string | null;
  location_id: string;
  action_id: string;
  status: ResidentWantStatus;
  plan: ResidentWantStep[];
  current_step: number;
  progress_sec: number;
  created_day: number;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  reason: string;
  reaction: string;
  speech: string;
}

export interface ResidentSummary {
  id: string;
  name: string;
  kind: "alder" | "companion" | "merchant";
  role: string;
  needs: Partial<Record<NeedKey, number>>;
  active_want_id: number | null;
  last_reaction: string;
}

export interface ResidentWantsResponse extends ApiEnvelope {
  residents: ResidentSummary[];
  wants: ResidentWantRecord[];
  active_count: number;
  fulfilled_count: number;
}

/** POST /api/v1/admin/wants/:id (Maker approve/decline). */
export const AdminWantUpdateInputSchema = z
  .object({
    status: z.enum(["granted", "declined"]),
    maker_note: z.string().trim().max(600).optional().default(""),
  })
  .strict();
export type AdminWantUpdateInput = z.output<typeof AdminWantUpdateInputSchema>;

/* -------------------------------- Bounties -------------------------------- */

export const BOUNTY_STATUSES = ["open", "fulfilled", "closed"] as const;
export type BountyStatus = (typeof BOUNTY_STATUSES)[number];

export const BOUNTY_MODERATION_STATUSES = ["pending", "approved", "rejected"] as const;
export type BountyModerationStatus = (typeof BOUNTY_MODERATION_STATUSES)[number];

export interface BountySubmission {
  id: number;
  bounty_id: number;
  visitor_name: string;
  image_url: string;
  caption: string;
  moderation_status: BountyModerationStatus;
  alder_reaction: string | null;
  review_note?: string;
  reviewed_at?: string | null;
  created_at: string;
}

export interface Bounty {
  id: number;
  title: string;
  prompt_text: string;
  status: BountyStatus;
  created_day: number;
  /** Embers paid to the first approved entry; paid at most once. */
  reward_embers?: number;
  /** True for the small starter set seeded with the world; false for prompts from Alder. */
  is_example?: boolean;
}

export interface BountyWithSubmissions extends Bounty {
  submission_count: number;
  approved_submissions: BountySubmission[];
}

export interface BountiesResponse extends ApiEnvelope {
  items: BountyWithSubmissions[];
  count: number;
}

export const BountySubmissionInputSchema = z
  .object({
    visitor_name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} ._'’-]+$/u, "use letters, digits and simple punctuation"),
    image_url: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((u) => /^https?:\/\//i.test(u), "use an http(s) URL"),
    caption: z.string().trim().max(300).optional().default(""),
  })
  .strict();
export type BountySubmissionInput = z.output<typeof BountySubmissionInputSchema>;

export interface CreateBountySubmissionResponse extends ApiEnvelope {
  submission: BountySubmission;
}

export interface BountyRewardRecord {
  bounty_id: number;
  submission_id: number;
  visitor_name: string;
  amount_embers: number;
  paid_at: string;
}

export const BountyReviewInputSchema = z
  .object({
    submission_id: z.number().int().positive(),
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(300).optional().default(""),
    alder_reaction: z.string().trim().max(280).nullable().optional(),
  })
  .strict();
export type BountyReviewInput = z.output<typeof BountyReviewInputSchema>;

export const BountyCloseInputSchema = z
  .object({
    note: z.string().trim().max(300).optional().default(""),
  })
  .strict();
export type BountyCloseInput = z.output<typeof BountyCloseInputSchema>;

export interface BountyReviewResponse extends ApiEnvelope {
  bounty: BountyWithSubmissions;
  submission: BountySubmission;
  reward: BountyRewardRecord | null;
}

export interface BountyCloseResponse extends ApiEnvelope {
  bounty: BountyWithSubmissions;
  rejected_entries: number;
}

/* ------------------------------ Vending gift ------------------------------ */

export const VendingGiftInputSchema = z
  .object({
    visitor_name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} ._'’-]+$/u, "use letters, digits and simple punctuation"),
    item_slug: ItemSlugSchema,
    note: z.string().trim().max(160).nullable().optional(),
  })
  .strict();
export type VendingGiftInput = z.output<typeof VendingGiftInputSchema>;

export interface VendingGiftResponse extends ApiEnvelope {
  granted: true;
  guaranteed_drop: true;
  catalog_item: ItemCatalogEntry;
  inventory_item: InventoryItem;
  vending_event_id: number | null;
}

/* ------------------------------- Inventory ------------------------------- */

export interface CraftingLimitsStatus {
  brewed_today: number;
  crafted_today: number;
  new_items_today: number;
  total_items: number;
  max_new_items_per_day: number;
  max_brewed_per_day: number;
  max_crafted_per_day: number;
  max_total_items: number;
  room_new_today: number;
  room_stock: number;
  can_brew: boolean;
  can_craft: boolean;
  limit_code: "stock_full" | "daily_new" | "daily_brew" | "daily_craft" | null;
  message: string | null;
}

export interface InventoryResponse extends ApiEnvelope {
  satchel: InventoryItem[];
  roost_shelf: InventoryItem[];
  atelier_bench: InventoryItem[];
  world_placed: InventoryItem[];
  active_effects: ActiveEffect[];
  recipes: AlchemyRecipe[];
  known_recipes_count: number;
  catalog: ItemCatalogEntry[];
  crafting_limits?: CraftingLimitsStatus;
  /** Fase 5: equipped gear and profession progress. */
  equipped?: InventoryItem[];
  professions?: ProfessionRecord[];
}

/* -------------------------- Fase 5: crafting/economy ---------------------- */

export interface CraftingRecipeView {
  slug: string;
  name: string;
  profession: "alchemy" | "smithing" | "runecrafting";
  output_slug: string;
  output_name: string;
  output_item_kind: string;
  inputs: Array<{ slug: string; name: string; quantity: number }>;
  duration_sec: number;
  description: string | null;
}

export interface CraftingResponse extends ApiEnvelope {
  recipes: {
    alchemy: CraftingRecipeView[];
    smithing: CraftingRecipeView[];
    runecrafting: CraftingRecipeView[];
  };
  professions: ProfessionRecord[];
  daily_yields_status: CraftingLimitsStatus;
}

export interface EconomyResponse extends ApiEnvelope {
  balance: number;
  currency: "ember";
  ledger: EconomyLedgerEntry[];
  day_totals: { income: number; expenses: number; net: number; sales_count: number };
  echo: EchoDayStatus;
}

export const EconomySellInputSchema = z
  .object({
    item_slug: ItemSlugSchema,
    quantity: z.number().int().min(1).max(3).optional(),
  })
  .strict();
export type EconomySellInput = z.output<typeof EconomySellInputSchema>;

export const EconomyBuyInputSchema = z
  .object({
    item_slug: ItemSlugSchema,
    quantity: z.number().int().min(1).max(2).optional(),
  })
  .strict();
export type EconomyBuyInput = z.output<typeof EconomyBuyInputSchema>;

export interface EconomyTradeResponse extends ApiEnvelope {
  ok: true;
  kind: "sale" | "purchase";
  item_slug: string;
  quantity: number;
  unit_prices: number[];
  total: number;
  fee: number;
  balance: number;
  entries: EconomyLedgerEntry[];
  echo: EchoDayStatus;
}

/* --------------------------- Alder's Winkel & purse ---------------------- */

export interface PurseGoal {
  id: string;
  title: string;
  why: string;
  target_embers: number;
  balance: number;
  saved: number;
  remaining: number;
  progress: number;
  reached: boolean;
}

export interface PurseSnapshot {
  currency: "ember";
  balance: number;
  goal: PurseGoal;
}

export interface ShopItem {
  artifact_id: number;
  title: string;
  kind: "drawing";
  created_day: number;
  created_at: string;
  price: number;
  status: "available" | "sold";
  claimed_by: string | null;
  claimed_at: string | null;
  sold_day: number | null;
  content: string;
}

export interface ShopRecentSale {
  artifact_id: number;
  title: string;
  buyer_name: string;
  price: number;
  world_day: number;
  sold_at: string;
}

export interface ShopResponse extends ApiEnvelope {
  shop: {
    name: string;
    tagline: string;
    currency: "ember";
    goal: PurseGoal;
    items: ShopItem[];
    available_count: number;
    sold_count: number;
    recent_sales: ShopRecentSale[];
  };
}

export interface PurseResponse extends ApiEnvelope {
  purse: PurseSnapshot;
}

export const ShopClaimInputSchema = z
  .object({
    artifact_id: z.number().int().min(1).max(2_147_483_647),
    visitor_name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} ._'’-]+$/u, "use only letters, digits and simple punctuation"),
  })
  .strict();
export type ShopClaimInput = z.output<typeof ShopClaimInputSchema>;

export interface ShopClaimResponse extends ApiEnvelope {
  sale: ShopRecentSale;
  purse: PurseSnapshot;
}

export {
  ActiveEffectSchema,
  AlchemyRecipeSchema,
  InventoryItemSchema,
  ItemCatalogEntrySchema,
  TrellisAssetJobSchema,
};
export type { ActiveEffect, AlchemyRecipe, InventoryItem, ItemCatalogEntry, TrellisAssetJob };

/* -------------------------------- TRELLIS -------------------------------- */

export const TrellisJobNextQuerySchema = z
  .object({
    worker_id: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
export type TrellisJobNextQuery = z.output<typeof TrellisJobNextQuerySchema>;

export interface TrellisJobNextResponse extends ApiEnvelope {
  job: TrellisAssetJob | null;
}

/** GET /api/v1/trellis/jobs?status=failed&limit=50 (bearer-authenticated worker view). */
export interface TrellisJobsResponse extends ApiEnvelope {
  jobs: TrellisAssetJob[];
  counts: Record<string, number>;
}

/** POST /api/v1/trellis/jobs/:id/complete (bearer-authenticated home GPU worker). */
export const TrellisJobCompleteInputSchema = z
  .object({
    worker_id: z.string().trim().min(1).max(80),
    status: z.enum(["completed", "failed"]),
    glb_base64: z.string().min(1).optional(),
    photo_base64: z.string().min(1).optional(),
    photo_mime: z.enum(["image/webp", "image/png"]).optional(),
    error_msg: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.status === "completed") {
      if (!value.glb_base64) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["glb_base64"], message: "completed jobs require glb_base64" });
      }
      if (!value.photo_base64) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["photo_base64"], message: "completed jobs require photo_base64" });
      }
    } else if (!value.error_msg) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["error_msg"], message: "failed jobs require error_msg" });
    }
  });
export type TrellisJobCompleteInput = z.output<typeof TrellisJobCompleteInputSchema>;

export interface TrellisJobCompleteResponse extends ApiEnvelope {
  job: TrellisAssetJob;
  catalog_item: ItemCatalogEntry | null;
}

/* ------------------------------ World layout ------------------------------ */

export interface WorldLayoutColliders {
  exterior_config: ExteriorCollisionConfig;
  exterior: Collider2D[];
  interior_rooms: Record<
    string,
    {
      room_id: CanonicalRoomId | string;
      colliders: Collider2D[];
      door_triggers: DoorTrigger[];
    }
  >;
  portals: DoorwayPortal[];
  nav_nodes: NavNode[];
  nav_edges: NavEdge[];
}

export interface WorldLayoutResponse extends ApiEnvelope {
  layout: TownLayout;
  interiors: InteriorRoomDef[];
  trellis_manifest: TrellisManifestEntry[];
  colliders: WorldLayoutColliders;
}

export {
  DoorwayPortalSchema,
  NavEdgeSchema,
  NavNodeSchema,
  TrellisManifestEntrySchema,
};

/** Runtime-only reminder that MemoryPartitionSchema equals MemoryPartition. */
export const V21_MEMORY_PARTITION_VALUES: readonly MemoryPartition[] = MEMORY_PARTITIONS;
export type { MemoryPartition, SynapseMode };
