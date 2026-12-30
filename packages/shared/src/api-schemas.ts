import { z } from "zod";
import { MakerRequestDraftSchema } from "./maker.js";
import type { CraftingLimitsStatus } from "./v21/rest.js";
import type { MicroNpcView } from "./microNpcs.js";
import type { ProfessionRecord } from "./crafting/professions.js";
import type {
  ApiEnvelope,
  ArtifactRecord,
  BeliefRecord,
  CausalLearningRecord,
  CompanionState,
  HelpActionRecord,
  InterestRecord,
  MemoryRecord,
  MissingNeed,
  NeedMeta,
  Needs,
  OfferingRecord,
  WaitingRoomTaskRecord,
} from "./types.js";

const countWords = (value: string): number => value.trim().split(/\s+/).filter(Boolean).length;

const wordLimited = (maxWords: number, maxChars: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxChars)
    .refine((s) => countWords(s) <= maxWords, { message: `gebruik maximaal ${maxWords} woorden` });

/** Strikt LLM-beslissingscontract (Observe -> Synthesize -> Decide -> Act). */
export const DecisionMoveSchema = z
  .object({
    action: z.string().trim().min(1).max(60),
    target: z.string().trim().min(1).max(60).nullable().optional().default(null),
    params: z.record(z.unknown()).optional().default({}),
    why: z.string().trim().min(1).max(240),
    speech: z.string().trim().max(300).nullable().optional().default(null),
  })
  .strict();

export const DecisionSchema = z
  .object({
    feeling_words: wordLimited(12, 160),
    thought: wordLimited(25, 300),
    moves: z.array(DecisionMoveSchema).min(1).max(3),
    /** Optionele refs (max 3) uit herinneringen/feiten waarvan het brein de volledige details wil zien. */
    lookup: z.array(z.string().trim().min(2).max(80)).max(3).optional(),
    /** Optioneel Maker-verzoek dat Alder in deze beslissing indient (cooldown/max gecontroleerd door de worker). */
    maker_request: MakerRequestDraftSchema.nullable().optional(),
    /** Optionele interesse uit de interessebibliotheek of een nieuw onderwerp dat Alder wil volgen. */
    interest_choice: z.string().trim().min(2).max(60).nullable().optional(),
  })
  .strict();

export type DecisionMove = z.infer<typeof DecisionMoveSchema>;
export type Decision = z.infer<typeof DecisionSchema>;

/** Slaapconsolidatie-contract. */
export const SleepMemorySchema = z
  .object({
    text: z.string().trim().min(3).max(240),
    kind: z.enum(["episodic", "social", "creation", "discovery"]),
    strength: z.number().min(0).max(1),
  })
  .strict();

export const BeliefUpdateSchema = z
  .object({
    text: z.string().trim().min(3).max(220),
    confidence: z.number().min(0).max(1),
    evidence_delta: z.number().int().min(0).max(10).optional().default(1),
  })
  .strict();

export const SheetProposalSchema = z
  .object({
    text: z.string().trim().min(5).max(180),
    evidence_cycles: z.number().int().min(6).max(60),
  })
  .strict();

export const SleepConsolidationSchema = z
  .object({
    diary_entry: z.string().trim().min(20).max(2500),
    new_memories: z.array(SleepMemorySchema).min(0).max(3),
    belief_updates: z.array(BeliefUpdateSchema).min(0).max(4),
    sheet_proposal: SheetProposalSchema.nullable().optional().default(null),
    compass_update: z.string().trim().min(8).max(400),
  })
  .strict();

export type SleepConsolidation = z.infer<typeof SleepConsolidationSchema>;

/** Shrine-inzending. */
export const OfferingInputSchema = z
  .object({
    visitor_name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} ._'’-]+$/u, "gebruik alleen letters, cijfers en eenvoudige leestekens"),
    message: z.string().trim().min(2).max(500),
    attachment_url: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((u) => /^https?:\/\//i.test(u), "alleen http(s)-links")
      .nullable()
      .optional(),
  })
  .strict();

export type OfferingInput = z.infer<typeof OfferingInputSchema>;

export type WeatherKind =
  | "clear"
  | "partly_cloudy"
  | "overcast"
  | "mist"
  | "drizzle"
  | "rain"
  | "thunderstorm";

export interface NowResponse extends ApiEnvelope {
  doing: {
    action: string | null;
    label: string;
    location: string;
    started_at: string | null;
    ends_at: string | null;
    progress: number | null;
    progress_percent: number | null;
    /** "action" = bezig, "pause" = idlemicrogedrag of rust tussen acties. */
    mode?: "action" | "pause" | "sleep";
    /** Naam van het actieve tempo-profiel (steady/attentive). */
    pace?: string;
    /** Idlemicrogedrag tijdens een pauze. */
    micro?: { id: string; label: string; rest: boolean } | null;
    /** Echte interactie-actie tijdens interact_with_prop (bijv. play_piano) voor de animatie. */
    interaction_action?: string | null;
    /** Kamer waarin Alder is, of null buiten. */
    room_id?: string | null;
    /** Actieve interieurprop tijdens interactie of wandeling. */
    prop_id?: string | null;
  };
  /** Compacte tempostatus voor de UI en API. */
  tempo?: {
    profile: string;
    label: string;
    actions_since_rest: number;
    rest_due: boolean;
    actions_last_hour: number;
    hourly_action_budget: number;
    attention_focus: number;
    guidance: string;
    focus_session?: {
      domain: string;
      label: string;
      goal: string;
      planned_minutes: number;
      remaining_sec: number;
      actions_completed: number;
    } | null;
  };
  /** Actieve focus-sessie (alchemy/muziek) in echte tijd. */
  focus?: {
    domain: string;
    label: string;
    goal: string;
    planned_minutes: number;
    started_at: string;
    ends_at: string;
    remaining_sec: number;
    actions_completed: number;
  } | null;
  thought: string;
  speech: string | null;
  speech_expires_at: string | null;
  feeling: { mood: number; energy: number; words: string };
  needs: Needs;
  need_meta: NeedMeta[];
  missing: MissingNeed[];
  help_actions: HelpActionRecord[];
  world: {
    day: number;
    minute: number;
    clock: string;
    phase: "active" | "sleep";
    weather: string;
    weather_kind?: WeatherKind;
    weather_prev?: WeatherKind | null;
    /** 0 = mostly the previous weather type, 1 = fully the current type. */
    weather_blend?: number;
    temperature_c?: number;
    mood_modifier?: number;
    sleeping: boolean;
    time_scale: number;
    /** Rare nightly side quest for this world day, or null when none is planned. */
    night_quest?: {
      id: string;
      label: string;
      location_id: string;
      minute: number;
      done: boolean;
    } | null;
  };
  position: { x: number; y: number; z: number; location: string };
  companion: CompanionState;
  /** Ambient micro-NPCs with their round position and short reaction, when present. */
  micro_npcs?: MicroNpcView[];
  active_offering_count: number;
  /** Interieurstatus van Alder (null als hij buiten is). */
  interior?: { building_id: string; name_nl: string; prop_id: string | null } | null;
  /** Daily and stock crafting limits for Alder's own creations. */
  crafting_limits?: CraftingLimitsStatus;
  /** Fase 5: Ember balance and profession progress. */
  economy?: { balance: number; currency: "ember" };
  professions?: ProfessionRecord[];
}

export interface FeedItem {
  id: number;
  action_type: string;
  text: string;
  target_location: string | null;
  why: string | null;
  speech: string | null;
  source: string;
  world_day: number;
  world_minute: number;
  created_at: string;
  payload: Record<string, unknown> | null;
}

export interface FeedResponse extends ApiEnvelope {
  items: FeedItem[];
  count: number;
}

export interface WaitingRoomTaskDto extends WaitingRoomTaskRecord {
  offering_message?: string | null;
}

export interface MindResponse extends ApiEnvelope {
  thought: string;
  speech: string | null;
  feeling_words: string;
  compass: { day: number; text: string; updated_at: string } | null;
  beliefs: BeliefRecord[];
  waiting_room: WaitingRoomTaskDto[];
  interests: InterestRecord[];
  causal_learnings: CausalLearningRecord[];
  recent_offerings: OfferingRecord[];
  self_added: { id: number; text: string; evidence_nights: number; last_confirmed_day: number | null }[];
}

export interface MemoriesResponse extends ApiEnvelope {
  beliefs: BeliefRecord[];
  long: MemoryRecord[];
  archived_count: number;
}

export interface WhoResponse extends ApiEnvelope {
  name: string;
  species: string;
  core: string[];
  sheet_locked: { id: number; section: string; text: string }[];
  sheet_self_added: { id: number; text: string; evidence_nights: number; last_confirmed_day: number | null; created_at: string }[];
  /** Fase 5: profession progress and Ember balance. */
  professions?: ProfessionRecord[];
  balance?: number;
}

export interface FactsResponse extends ApiEnvelope {
  model_calls_today: number;
  tokens_today: { prompt: number; completion: number; total: number };
  decision_sources_24h: { source: string; count: number }[];
  zero_llm_share_24h: number;
  lived_days: number;
  actions_today: number;
  llm: {
    enabled: boolean;
    endpoint_host: string;
    small_model: string;
    big_model: string;
    timeout_ms: number;
    circuit_open: boolean;
    last_latency_ms: number | null;
    last_success_at: string | null;
    fallbacks_today: number;
  };
  world: {
    ticks: number;
    uptime_seconds: number;
    memories_active: number;
    artifacts_total: number;
    offerings_total: number;
  };
  /** Fase 5: crafting overview and Ember economy summary. */
  crafting?: {
    recipes_total: number;
    masterworks_total: number;
    favorite_profession: string | null;
  };
  economy?: {
    balance: number;
    currency: "ember";
    last_sale: { item_slug: string; amount: number; day: number } | null;
    ledger_rows: number;
  };
}

export interface ArtifactsResponse extends ApiEnvelope {
  items: ArtifactRecord[];
  count: number;
}

/** Number of hanging spots on the art wall in The Ruins. */
export const WALL_ART_CAPACITY = 40;

export interface WallArtEntry extends ArtifactRecord {
  wall_slot: number;
}

export interface WallArtResponse extends ApiEnvelope {
  items: WallArtEntry[];
  capacity: number;
}

export interface OfferingsResponse extends ApiEnvelope {
  items: OfferingRecord[];
  count: number;
}

export interface CreateOfferingResponse extends ApiEnvelope {
  offering: OfferingRecord;
  queued: boolean;
}

/** Visitor points at a spot on the ground. World bounds and zone gating are checked by the engine. */
export const InteractPointInputSchema = z
  .object({
    x: z.number().finite().min(-1000).max(1000),
    z: z.number().finite().min(-1000).max(1000),
    visitor_id: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} ._'’-]+$/u, "use only letters, digits and simple punctuation")
      .optional(),
  })
  .strict();

export type InteractPointInput = z.infer<typeof InteractPointInputSchema>;

/** Stored item entry inside a cabinet or storage prop. */
export const WorldPropStoredItemSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9_]{2,48}$/),
    quantity: z.number().int().min(1).max(99),
  })
  .strict();

/** Patch for one world prop. Allowed keys depend on the prop kind and are checked by the server. */
export const WorldPropPatchSchema = z
  .object({
    open: z.boolean().optional(),
    stored_items: z.array(WorldPropStoredItemSchema).max(24).optional(),
    items: z.array(WorldPropStoredItemSchema).max(24).optional(),
    count: z.number().int().min(0).max(500).optional(),
    level: z.number().finite().min(0).max(1).optional(),
    visitor_id: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} ._'’-]+$/u, "use only letters, digits and simple punctuation")
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== "visitor_id"), {
    message: "at least one state field is required",
  });

export type WorldPropPatch = z.infer<typeof WorldPropPatchSchema>;

/** Visitor id used in hands routes and the world WebSocket query. */
export const VisitorIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[\p{L}\p{N} ._'’-]+$/u, "use only letters, digits and simple punctuation");

/** Pick up one movable prop into a hand. */
export const HandsPickupInputSchema = z
  .object({
    prop_id: z.string().trim().min(1).max(80),
    hand: z.enum(["left", "right"]).optional(),
  })
  .strict();

export type HandsPickupInput = z.infer<typeof HandsPickupInputSchema>;

/** Place the prop in one hand at a valid world position. */
export const HandsPlaceInputSchema = z
  .object({
    hand: z.enum(["left", "right"]),
    x: z.number().finite().min(-1000).max(1000),
    z: z.number().finite().min(-1000).max(1000),
  })
  .strict();

export type HandsPlaceInput = z.infer<typeof HandsPlaceInputSchema>;

/** Put a carried hat on Alder or take Alder's hat into a free hand. */
export const HandsHatInputSchema = z
  .object({
    action: z.enum(["put_on", "take_off"]),
    hand: z.enum(["left", "right"]).optional(),
  })
  .strict();

export type HandsHatInput = z.infer<typeof HandsHatInputSchema>;

/** Leave one short letter on the Roost letter board. */
export const LetterBoardPostInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
    text: z
      .string()
      .trim()
      .min(1, "write a short letter")
      .max(140, "keep the letter to 140 characters")
      .refine((value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value), "use plain text only"),
    priority: z.number().int().min(0).max(2).optional(),
  })
  .strict();

export type LetterBoardPostInput = z.infer<typeof LetterBoardPostInputSchema>;

export const LetterBoardReadInputSchema = z
  .object({
    visitor_id: VisitorIdSchema.optional(),
  })
  .strict();

export type LetterBoardReadInput = z.infer<typeof LetterBoardReadInputSchema>;

export const LetterBoardRemoveInputSchema = z
  .object({
    ids: z.array(z.string().trim().min(1).max(64)).min(1).max(24),
  })
  .strict();

export type LetterBoardRemoveInput = z.infer<typeof LetterBoardRemoveInputSchema>;

/** WebSocket-berichten. */
export type ClientWsMessage = { type: "ping" } | { type: "subscribe" };
