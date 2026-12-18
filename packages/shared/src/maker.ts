import { z } from "zod";
import type { CharacterCore } from "./types.js";

/** Verzoeken van Alder aan de Maker (Offer-Altaar / Telefooncel). */

export const MAKER_REQUEST_TYPES = ["tool", "building", "api_ingredient", "interior_prop"] as const;
export type MakerRequestType = (typeof MAKER_REQUEST_TYPES)[number];

export const MAKER_REQUEST_STATUSES = ["pending", "granted", "declined"] as const;
export type MakerRequestStatus = (typeof MAKER_REQUEST_STATUSES)[number];

export const MAKER_CHANNELS = ["offer_altaar", "telefooncel"] as const;
export type MakerChannel = (typeof MAKER_CHANNELS)[number];

export const MAKER_REQUEST_TYPE_LABELS: Record<MakerRequestType, string> = {
  tool: "Gereedschap",
  building: "Gebouw",
  api_ingredient: "API-ingrediënt",
  interior_prop: "Interieur-prop",
};

export const MAKER_REQUEST_STATUS_LABELS: Record<MakerRequestStatus, string> = {
  pending: "Wacht op Maker",
  granted: "Toegekend",
  declined: "Afgewezen",
};

export const MAKER_CHANNEL_LABELS: Record<MakerChannel, string> = {
  offer_altaar: "Offer-Altaar",
  telefooncel: "Telefooncel",
};

export interface MakerRequestRecord {
  id: string;
  timestamp: string;
  type: MakerRequestType;
  title: string;
  channel: MakerChannel;
  reason_boredom: string;
  first_experiment: string;
  world_fit: string;
  status: MakerRequestStatus;
  maker_note: string;
  acknowledged_by_alder: boolean;
}

export interface MakerRequestsMeta {
  last_request_cycle: number;
  cooldown_cycles: number;
  max_open_requests: number;
}

export interface MakerRequestsFile {
  meta: MakerRequestsMeta;
  requests: MakerRequestRecord[];
}

/** Inhoud van een nieuw verzoek dat Alder indient (zonder id/status/timestamp). */
export const MakerRequestDraftSchema = z
  .object({
    type: z.enum(MAKER_REQUEST_TYPES),
    title: z.string().trim().min(2).max(80),
    channel: z.enum(MAKER_CHANNELS).optional().default("offer_altaar"),
    reason_boredom: z.string().trim().min(5).max(400),
    first_experiment: z.string().trim().min(5).max(400),
    world_fit: z.string().trim().min(5).max(400),
  })
  .strict();

export type MakerRequestDraftInput = z.input<typeof MakerRequestDraftSchema>;
export type MakerRequestDraft = z.output<typeof MakerRequestDraftSchema>;

export const MakerRequestRecordSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    timestamp: z.string().trim().min(1).max(40),
    type: z.enum(MAKER_REQUEST_TYPES),
    title: z.string().trim().min(2).max(80),
    channel: z.enum(MAKER_CHANNELS),
    reason_boredom: z.string().trim().min(1).max(400),
    first_experiment: z.string().trim().min(1).max(400),
    world_fit: z.string().trim().min(1).max(400),
    status: z.enum(MAKER_REQUEST_STATUSES),
    maker_note: z.string().trim().max(600),
    acknowledged_by_alder: z.boolean(),
  })
  .strict();

export const MakerRequestsFileSchema = z
  .object({
    meta: z
      .object({
        last_request_cycle: z.number().int().min(0),
        cooldown_cycles: z.number().int().min(0),
        max_open_requests: z.number().int().min(1),
      })
      .strict(),
    requests: z.array(MakerRequestRecordSchema),
  })
  .strict();

export interface MakerRequestsResponse {
  v: 1;
  at: string;
  meta: MakerRequestsMeta;
  requests: MakerRequestRecord[];
  pending_count: number;
  unacknowledged_count: number;
  can_submit: boolean;
  cooldown_remaining_cycles: number;
  open_slots: number;
}

/* ------------------------- Configblokken in character-core ------------------------- */

export interface CuriosityEngineConfig {
  anti_repetition: {
    rule: string;
    saturation_threshold: number;
    boredom_response: string;
  };
  interest_evolution: {
    current_craft: string[];
    latent_sparks: string[];
    discovery_rule: string;
  };
}

export interface MakerProtocolConfig {
  address_as: string;
  channel: string;
  tone: string;
  cooldown_cycles: number;
  max_open_requests: number;
  required_fields: string[];
}

/* ------------------------------ Character voice ------------------------------ */

export const CHARACTER_VOICE_MODES = ["calm", "spicy", "unhinged"] as const;
export type CharacterVoiceMode = (typeof CHARACTER_VOICE_MODES)[number];

export const CHARACTER_VOICE_LABELS: Record<CharacterVoiceMode, string> = {
  calm: "Calm",
  spicy: "Spicy",
  unhinged: "Unhinged",
};

export interface CharacterVoiceLevel {
  label: string;
  guidance: string;
}

export interface CharacterVoiceConfig {
  /** Active stance. Default is "spicy"; switch to calm or unhinged in character-core.json. */
  mode: CharacterVoiceMode;
  modes: Record<CharacterVoiceMode, CharacterVoiceLevel>;
}

export const DEFAULT_CHARACTER_VOICE_MODE: CharacterVoiceMode = "spicy";

export function resolveCharacterVoice(raw?: CharacterVoiceConfig | null): {
  mode: CharacterVoiceMode;
  label: string;
  guidance: string;
} {
  const mode: CharacterVoiceMode =
    raw && (CHARACTER_VOICE_MODES as readonly string[]).includes(raw.mode) ? raw.mode : DEFAULT_CHARACTER_VOICE_MODE;
  const level = raw?.modes?.[mode];
  return {
    mode,
    label: level?.label ?? CHARACTER_VOICE_LABELS[mode],
    guidance: level?.guidance ?? "",
  };
}

/** Karakterbladbestand met de optionele uitbreidingsblokken. */
export interface CharacterCoreExtensions {
  curiosity_engine?: CuriosityEngineConfig;
  maker_protocol?: MakerProtocolConfig;
  character_voice?: CharacterVoiceConfig;
}

/** CharacterCore inclusief de optionele curiosity_engine- en maker_protocol-blokken. */
export type CharacterCoreWithExtensions = CharacterCore & CharacterCoreExtensions;
