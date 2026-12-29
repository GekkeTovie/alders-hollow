import { z } from "zod";
import { VisitorIdSchema } from "./api-schemas.js";
import type { ApiEnvelope, WorldPropRecord } from "./types.js";

/** Golf 8: Alder's thirst and hunger, water butt, ditch and feed trough on world_props_state. */
export const CARE_ID = "care:alder";
export const WATER_BUTT_ID = "water:butt";
export const WATER_DITCH_ID = "water:ditch";
export const TROUGH_ID = "trough:roost";

export const CARE_WARN_THRESHOLD = 0.7;
export const CARE_SLOW_THRESHOLD = 0.5;
export const THIRST_RISE_PER_SEC = 1 / 3600;
export const HUNGER_RISE_PER_SEC = 1 / 5400;
export const CARE_DRINK_RESTORE = 0.45;
export const CARE_EAT_RESTORE = 0.45;
export const WATER_BUTT_COST = 0.08;
export const WATER_DITCH_COST = 0.04;
export const WATER_MIN_LEVEL = 0.05;
export const TROUGH_CAPACITY = 4;
export const TROUGH_INITIAL_FEED = 2;
export const POCKET_INITIAL_FEED = 3;

export const CARE_SEED_POSITION = { x: 0, z: -30 };
export const WATER_BUTT_SEED_POSITION = { x: -3.2, z: -29.8 };
export const WATER_DITCH_SEED_POSITION = { x: 33.8, z: -16.5 };
export const TROUGH_SEED_POSITION = { x: 3, z: -28 };

export const CareMeterSchema = z.number().finite().min(0).max(1);

export const CareStoredStateSchema = z
  .object({
    thirst: CareMeterSchema,
    hunger: CareMeterSchema,
    last_tick_at: z.string().trim().min(1).max(40),
    last_drink_at: z.string().trim().max(40).nullable(),
    last_eat_at: z.string().trim().max(40).nullable(),
  })
  .strict();
export type CareStoredState = z.infer<typeof CareStoredStateSchema>;

export const TroughStoredStateSchema = z
  .object({
    feed: z.number().int().min(0).max(TROUGH_CAPACITY),
    capacity: z.number().int().min(1).max(TROUGH_CAPACITY),
    pocket_feed: z.number().int().min(0).max(99),
    last_filled_at: z.string().trim().max(40).nullable(),
    last_emptied_at: z.string().trim().max(40).nullable(),
  })
  .strict();
export type TroughStoredState = z.infer<typeof TroughStoredStateSchema>;

export const CareWaterSourceSchema = z.enum(["butt", "ditch"]);
export type CareWaterSource = z.infer<typeof CareWaterSourceSchema>;

export const CareDrinkInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
    source: CareWaterSourceSchema,
  })
  .strict();
export type CareDrinkInput = z.infer<typeof CareDrinkInputSchema>;

export const CareVisitorInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
  })
  .strict();
export type CareVisitorInput = z.infer<typeof CareVisitorInputSchema>;

export interface CareEffects {
  quiet: boolean;
  movement_scale: number;
  pace_scale: number;
  label: string;
}

export interface CareWarning {
  active: boolean;
  kind: "thirst" | "hunger" | "both" | null;
  message: string | null;
}

export interface CareWaterView {
  prop_id: string;
  source: CareWaterSource;
  label: string;
  level: number;
  cost: number;
  can_drink: boolean;
}

export interface CareTroughView {
  prop_id: string;
  label: string;
  x: number;
  z: number;
  feed: number;
  capacity: number;
  pocket_feed: number;
  can_eat: boolean;
  can_fill: boolean;
  can_empty: boolean;
}

export interface CareView {
  prop_id: string;
  label: string;
  x: number;
  z: number;
  thirst: number;
  hunger: number;
  thresholds: { warn: number; slow: number };
  effects: CareEffects;
  warning: CareWarning;
  waters: CareWaterView[];
  trough: CareTroughView;
  updated_at: string;
}

export interface CareResponse extends ApiEnvelope {
  care: CareView;
}

export interface CareActionResponse extends ApiEnvelope {
  care: CareView;
  note: string;
  changed_props: WorldPropRecord[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Advance stored thirst and hunger by real elapsed seconds since last_tick_at. */
export function advanceCareMeters(
  thirst: number,
  hunger: number,
  elapsedSeconds: number,
): { thirst: number; hunger: number } {
  const dt = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  return {
    thirst: clamp01(clamp01(thirst) + THIRST_RISE_PER_SEC * dt),
    hunger: clamp01(clamp01(hunger) + HUNGER_RISE_PER_SEC * dt),
  };
}

/** Read care meters from a stored prop state, optionally advancing to nowMs without writing. */
export function careValuesFromStored(
  raw: Record<string, unknown> | null | undefined,
  nowMs?: number,
): { thirst: number; hunger: number } {
  const baseThirst = clamp01(Number(raw?.thirst ?? 0.12));
  const baseHunger = clamp01(Number(raw?.hunger ?? 0.15));
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) return { thirst: baseThirst, hunger: baseHunger };
  const last = typeof raw?.last_tick_at === "string" ? Date.parse(raw.last_tick_at) : Number.NaN;
  if (!Number.isFinite(last)) return { thirst: baseThirst, hunger: baseHunger };
  const elapsed = Math.max(0, (nowMs - last) / 1000);
  const next = advanceCareMeters(baseThirst, baseHunger, elapsed);
  return { thirst: round3(next.thirst), hunger: round3(next.hunger) };
}

/** Gentle effect: no illness, no death; only quieter and slower movement. */
export function careEffects(thirst: number, hunger: number): CareEffects {
  const load = Math.max(clamp01(thirst), clamp01(hunger));
  if (load <= CARE_SLOW_THRESHOLD) {
    return { quiet: false, movement_scale: 1, pace_scale: 1, label: "Steady" };
  }
  const span = clamp01((load - CARE_SLOW_THRESHOLD) / (1 - CARE_SLOW_THRESHOLD));
  const movementScale = round2(1 - 0.45 * span);
  const paceScale = round2(1 + 0.6 * span);
  return {
    quiet: true,
    movement_scale: movementScale,
    pace_scale: paceScale,
    label: `Quiet and slowed (movement ×${movementScale.toFixed(2)})`,
  };
}

export function careWarning(thirst: number, hunger: number): CareWarning {
  const thirsty = clamp01(thirst) >= CARE_WARN_THRESHOLD;
  const hungry = clamp01(hunger) >= CARE_WARN_THRESHOLD;
  if (!thirsty && !hungry) return { active: false, kind: null, message: null };
  if (thirsty && hungry) {
    return {
      active: true,
      kind: "both",
      message: "Alder is getting thirsty and hungry. A drink and a bite would help.",
    };
  }
  if (thirsty) {
    return {
      active: true,
      kind: "thirst",
      message: "Alder is getting thirsty. A drink from the water butt or ditch would help.",
    };
  }
  return {
    active: true,
    kind: "hunger",
    message: "Alder is getting hungry. A little feed in the trough would help.",
  };
}

export function carePercentText(value: number): string {
  return `${Math.round(clamp01(value) * 100)}%`;
}

export { round2 as roundCare2, round3 as roundCare3 };
