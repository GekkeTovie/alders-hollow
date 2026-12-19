import type { WeatherKind } from "../api-schemas.js";
import type { DecisionSource, Vec3 } from "../types.js";
import type { CanonicalRoomId } from "./locations.js";
import type { MriEdge, MriNodeId, MindFullness } from "./rest.js";
import type {
  InventorySource,
  ItemAssetStatus,
  StorageSlot,
  TrellisTargetType,
} from "./items.js";
import type { SynapseMode } from "./core.js";
import type { BountyBoardPayload, WorldSpaceState } from "./coCreation.js";

/**
 * Alder's Hollow v2.1 — WebSocket `/ws/world` events.
 * Envelope is always { type, at, data }, matching the existing RealtimeEvent.
 */

export const V21_WORLD_EVENT_TYPES = [
  "world_tick",
  "brain_mri_tick",
  "action_toast",
  "vending_jam",
  "companion_gift",
  "interior_transition",
  "wall_art_updated",
  "inventory_updated",
  "effect_started",
  "item_asset_ready",
  "economy_updated",
  "bounty_board_updated",
  "world_space_updated",
] as const;
export type V21WorldEventType = (typeof V21_WORLD_EVENT_TYPES)[number];

export interface WorldTickData {
  alder: {
    position: Vec3;
    location_id: string;
    room_id: CanonicalRoomId | string | null;
    action: string | null;
    speech: string | null;
    sleeping: boolean;
  };
  tik: {
    position: Vec3;
    location_id: string;
    mode: "roaming" | "flipped";
  };
  time: {
    world_day: number;
    world_minute: number;
    clock: string;
    phase: "active" | "sleep";
  };
  weather: {
    weather: string;
    weather_kind?: WeatherKind;
    weather_prev?: WeatherKind | null;
    weather_blend?: number;
    temperature_c?: number;
    mood_modifier: number;
  };
}

export interface BrainMriTickData {
  ring_stage: number;
  active_nodes: MriNodeId[];
  edges: MriEdge[];
  mode: SynapseMode;
  callout_badge: string;
  callout_text: string;
  mind_fullness: MindFullness;
}

export interface ActionToastData {
  icon: string;
  label: string;
  world_time: string;
  action: string | null;
  source: DecisionSource | null;
}

export interface VendingJamData {
  item_slug: string | null;
  buyer_type: "alder" | "visitor";
  buyer_name: string | null;
  stuck: boolean;
  shaken_count: number;
  message: string | null;
}

export interface CompanionGiftData {
  item_name: string;
  item_slug: string | null;
  found_location: string;
  gifted_at: string;
}

export interface InteriorTransitionData {
  building_id: string;
  location_id: string;
  room_id: CanonicalRoomId;
  direction: "inside" | "outside";
  position: Vec3;
}

export interface WallArtUpdatedData {
  artifact_id: number;
  wall_slot: number | null;
  title: string;
  image_url: string | null;
  archived_to_ruins: boolean;
}

export interface InventoryUpdatedData {
  reason: "acquired" | "consumed" | "brewed" | "crafted" | "placed" | "gifted";
  item_slug: string;
  quantity: number;
  storage_slot: StorageSlot;
  source: InventorySource | null;
}

export interface EffectStartedData {
  effect_key: string;
  source_item_slug: string | null;
  label: string;
  visual_fx: string | null;
  started_at: string;
  expires_at: string;
}

export interface ItemAssetReadyData {
  item_slug: string;
  target_type: TrellisTargetType;
  model_glb_url: string | null;
  photo_url: string | null;
  asset_status: ItemAssetStatus;
}

export interface EconomyUpdatedData {
  balance: number;
  delta: number;
  kind: string;
  item_slug: string | null;
}
export type BountyBoardUpdatedData = BountyBoardPayload;
export type WorldSpaceUpdatedData = WorldSpaceState;

export type V21WorldEventMap = {
  world_tick: WorldTickData;
  brain_mri_tick: BrainMriTickData;
  action_toast: ActionToastData;
  vending_jam: VendingJamData;
  companion_gift: CompanionGiftData;
  interior_transition: InteriorTransitionData;
  wall_art_updated: WallArtUpdatedData;
  inventory_updated: InventoryUpdatedData;
  effect_started: EffectStartedData;
  item_asset_ready: ItemAssetReadyData;
  economy_updated: EconomyUpdatedData;
  bounty_board_updated: BountyBoardUpdatedData;
  world_space_updated: WorldSpaceUpdatedData;
};

export type V21WorldEvent = {
  [K in V21WorldEventType]: { type: K; at: string; data: V21WorldEventMap[K] };
}[V21WorldEventType];
