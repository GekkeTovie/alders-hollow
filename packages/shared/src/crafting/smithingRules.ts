/**
 * Pure, deterministic smithing rules (Fase 3). No database, no Math.random:
 * every roll comes from an FNV-1a hash of (seed, day, recipe, heat, level).
 */

export type SmithQuality = "poor" | "common" | "fine" | "masterwork";
export const SMITH_QUALITIES: readonly SmithQuality[] = ["poor", "common", "fine", "masterwork"];
export type SmithKind = "material" | "tool" | "weapon" | "armor";
export type SmithFailureKind = "bent_scrap" | "quality_drop" | "lost_materials";
export type SmithOutputKind = "item" | "byproduct";

export const SMITH_QUALITY_MULTIPLIERS: Record<SmithQuality, number> = {
  poor: 0.6,
  common: 1,
  fine: 1.35,
  masterwork: 1.8,
};

export const SMITH_QUALITY_STAT_SCALE: Record<SmithQuality, number> = {
  poor: 0.9,
  common: 1,
  fine: 1.1,
  masterwork: 1.25,
};

export const SMITH_QUALITY_XP: Record<SmithQuality, number> = {
  poor: 10,
  common: 10,
  fine: 12,
  masterwork: 14,
};

const QUALITY_ORDER: SmithQuality[] = ["poor", "common", "fine", "masterwork"];

export interface SmithAttemptInput {
  recipeSlug: string;
  level: number;
  heat: number;
  missingSteps?: number;
  seed: number;
  day: number;
  bonuses?: { successChance?: number; qualityShift?: number };
  /** Material recipes (charcoal, ingots, leather) always succeed at common quality. */
  guaranteed?: boolean;
}

export interface SmithAttemptOutcome {
  success: boolean;
  /** True when the item exists but its quality dropped one tier (quality_drop). */
  item_exists: boolean;
  quality: SmithQuality;
  downgraded: boolean;
  failure_kind: SmithFailureKind | null;
  output_kind: SmithOutputKind;
  /** Slug of the item or byproduct that is produced; null only on lost_materials. */
  output_slug: string | null;
  byproduct_slug: string | null;
  success_chance: number;
  roll: number;
  heat: number;
  durability: number;
  max_durability: number;
}

export function smithHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function hashUnit(parts: Array<string | number>): number {
  return smithHash(parts.join("|")) / 0x100000000;
}

/** p = clamp(0.55 + 0.06*level + 0.05*(heat-1) - 0.15*missingSteps + bonus, 0.15, 0.95) */
export function smithSuccessChance(input: {
  level: number;
  heat: number;
  missingSteps?: number;
  bonuses?: { successChance?: number };
}): number {
  const level = clamp(Math.floor(input.level), 1, 5);
  const heat = clamp(Math.floor(input.heat), 1, 3);
  const missing = Math.max(0, Math.floor(input.missingSteps ?? 0));
  return clamp(0.55 + 0.06 * level + 0.05 * (heat - 1) - 0.15 * missing + (input.bonuses?.successChance ?? 0), 0.15, 0.95);
}

export function smithQualityForRoll(roll: number, level: number, heat: number, qualityShift = 0): SmithQuality {
  const lvl = clamp(Math.floor(level), 1, 5);
  const h = clamp(Math.floor(heat), 1, 3);
  const poorChance = clamp(0.1 - 0.015 * lvl - 0.02 * (h - 1), 0.02, 0.2);
  const masterChance = clamp(0.05 + 0.015 * lvl + 0.03 * (h - 1) + qualityShift, 0.01, 0.35);
  const fineChance = clamp(0.25 + 0.025 * lvl + 0.03 * (h - 1) + qualityShift, 0.05, 0.55);
  if (roll < poorChance) return "poor";
  if (roll > 1 - masterChance) return "masterwork";
  if (roll > 1 - masterChance - fineChance) return "fine";
  return "common";
}

export function downgradeQuality(quality: SmithQuality): SmithQuality {
  const index = QUALITY_ORDER.indexOf(quality);
  return QUALITY_ORDER[Math.max(0, index - 1)]!;
}

export function durabilityFor(input: { baseMax: number; quality: SmithQuality }): { durability: number; max_durability: number } {
  const max = Math.max(1, Math.round(Math.max(1, input.baseMax) * SMITH_QUALITY_MULTIPLIERS[input.quality]));
  return { durability: max, max_durability: max };
}

export function qualityScaledStats(stats: Record<string, number>, quality: SmithQuality): Record<string, number> {
  const scale = SMITH_QUALITY_STAT_SCALE[quality];
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(stats)) {
    if (!Number.isFinite(value)) continue;
    out[key] = Math.round(value * scale * 10) / 10;
  }
  return out;
}

export function enchantSlotsFor(input: { kind: string; quality: SmithQuality }): number {
  if (input.kind === "weapon") return input.quality === "masterwork" ? 2 : 1;
  if (input.kind === "armor") return 1;
  if (input.kind === "tool") return 1;
  return 0;
}

export function repairDurability(current: number, max: number): number {
  const safeMax = Math.max(1, Math.floor(max));
  const safeCurrent = clamp(Math.floor(current), 0, safeMax);
  return Math.min(safeMax, safeCurrent + Math.ceil(safeMax * 0.5));
}

export function smithXpForQuality(quality: SmithQuality): number {
  return SMITH_QUALITY_XP[quality] ?? 10;
}

export function resolveSmithAttempt(input: SmithAttemptInput & { baseMaxDurability?: number }): SmithAttemptOutcome {
  const level = clamp(Math.floor(input.level), 1, 5);
  const heat = clamp(Math.floor(input.heat), 1, 3);
  const missing = Math.max(0, Math.floor(input.missingSteps ?? 0));
  const key = `${input.seed}|${input.day}|${input.recipeSlug}|smith|${heat}|${level}`;
  const successChance = smithSuccessChance({ level, heat, missingSteps: missing, bonuses: input.bonuses });
  const baseMax = Math.max(1, input.baseMaxDurability ?? 40);
  if (input.guaranteed) {
    const d = durabilityFor({ baseMax, quality: "common" });
    return {
      success: true,
      item_exists: true,
      quality: "common",
      downgraded: false,
      failure_kind: null,
      output_kind: "item",
      output_slug: null,
      byproduct_slug: null,
      success_chance: 1,
      roll: 0,
      heat,
      durability: d.durability,
      max_durability: d.max_durability,
    };
  }
  const roll = hashUnit([key, "success"]);
  const qualityRoll = hashUnit([key, "quality"]);
  const quality = smithQualityForRoll(qualityRoll, level, heat, input.bonuses?.qualityShift ?? 0);
  if (roll < successChance) {
    const d = durabilityFor({ baseMax, quality });
    return {
      success: true,
      item_exists: true,
      quality,
      downgraded: false,
      failure_kind: null,
      output_kind: "item",
      output_slug: null,
      byproduct_slug: null,
      success_chance: successChance,
      roll,
      heat,
      durability: d.durability,
      max_durability: d.max_durability,
    };
  }
  const failRoll = hashUnit([key, "failure"]);
  if (failRoll < 0.5) {
    return {
      success: false,
      item_exists: false,
      quality: "poor",
      downgraded: false,
      failure_kind: "bent_scrap",
      output_kind: "byproduct",
      output_slug: "bent_scrap",
      byproduct_slug: "bent_scrap",
      success_chance: successChance,
      roll,
      heat,
      durability: 0,
      max_durability: 0,
    };
  }
  if (failRoll < 0.8) {
    const lower = downgradeQuality(quality);
    const d = durabilityFor({ baseMax, quality: lower });
    return {
      success: true,
      item_exists: true,
      quality: lower,
      downgraded: true,
      failure_kind: "quality_drop",
      output_kind: "item",
      output_slug: null,
      byproduct_slug: null,
      success_chance: successChance,
      roll,
      heat,
      durability: d.durability,
      max_durability: d.max_durability,
    };
  }
  return {
    success: false,
    item_exists: false,
    quality: "poor",
    downgraded: false,
    failure_kind: "lost_materials",
    output_kind: "byproduct",
    output_slug: "slag",
    byproduct_slug: "slag",
    success_chance: successChance,
    roll,
    heat,
    durability: 0,
    max_durability: 0,
  };
}

export interface SmithRecipeInput {
  slug: string;
  qty: number;
}

export interface SmithRecipeDef {
  slug: string;
  kind: SmithKind;
  output_slug: string;
  inputs: SmithRecipeInput[];
  station: "smithy";
  min_level: number;
  duration_sec: number;
  fuel_slug?: string | null;
  blueprint_cost?: number | null;
  enabled?: boolean;
  guaranteed?: boolean;
  heat?: number;
  metal_weight?: number;
  stats?: Record<string, number>;
  base_value?: number;
  max_durability?: number;
  rarity?: "common" | "uncommon" | "rare";
  enchant_slots?: number;
}

export function equipSlotForKind(kind: string | null | undefined): "weapon" | "armor" | "tool" | null {
  if (kind === "weapon") return "weapon";
  if (kind === "armor") return "armor";
  if (kind === "tool") return "tool";
  return null;
}
