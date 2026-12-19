import type { ItemCategory } from "../v21/items.js";

/**
 * Pure, deterministic alchemy rules (Fase 2). No database, no randomness:
 * every roll comes from a hash of (seed, day, station, ingredients).
 */

export type AlchemyQuality = "poor" | "common" | "fine" | "masterwork";
export const ALCHEMY_QUALITIES: readonly AlchemyQuality[] = ["poor", "common", "fine", "masterwork"];

export interface AlchemyIngredientInput {
  slug: string;
  category?: ItemCategory;
  tags?: string[];
  /** Optional override; default potency is 1 per ingredient. */
  potency?: number;
  volatile?: boolean;
}

export interface AlchemyBrewInput {
  ingredients: AlchemyIngredientInput[];
  seed: number;
  day: number;
  station: string;
  /** Alchemy profession level (1-5). */
  level?: number;
  bonuses?: {
    successChance?: number;
    qualityShift?: number;
    byproductChance?: number;
  };
}

export interface AlchemyEffectProfile {
  effect_key: string;
  label: string;
  duration_minutes: number;
  visual_fx: string;
}

export interface AlchemyBrewOutcome {
  /** Dominant input category (reagent > food > potion > curio). */
  dominant_category: "reagent" | "food" | "potion" | "curio";
  strength: number;
  stability: number;
  duration_minutes: number;
  success_chance: number;
  roll: number;
  success: boolean;
  quality: AlchemyQuality;
  /** Existing catalog slug of a fun miss (soot_puff / hiccup_mist) on failure. */
  miss_slug: "soot_puff" | "hiccup_mist" | null;
  /** Existing catalog slug of a byproduct (soot / sludge / rune_dust). */
  byproduct_slug: "soot" | "sludge" | "rune_dust" | null;
  /** What the brew attempt produces: a new potion, a miss, or only a byproduct. */
  output_kind: "potion" | "miss" | "byproduct";
  /** Deterministic slug for a new potion (brew_<hash8>); existing slug for miss/byproduct. */
  slug: string;
  effect_profile: AlchemyEffectProfile;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** FNV-1a 32-bit hash, stable across platforms. */
export function alchemyHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hashUnit(parts: Array<string | number>): number {
  return alchemyHash(parts.join("|")) / 0x100000000;
}

function hashHex8(value: string): string {
  return alchemyHash(value).toString(16).padStart(8, "0").slice(0, 8);
}

function dominantCategory(items: AlchemyIngredientInput[]): AlchemyBrewOutcome["dominant_category"] {
  const rank: Record<AlchemyBrewOutcome["dominant_category"], number> = { reagent: 0, food: 1, potion: 2, curio: 3 };
  let best: AlchemyBrewOutcome["dominant_category"] = "curio";
  for (const item of items) {
    const cat: AlchemyBrewOutcome["dominant_category"] =
      item.category === "ingredient"
        ? "reagent"
        : item.category === "food_drink"
          ? "food"
          : item.category === "potion_concoction"
            ? "potion"
            : "curio";
    if (rank[cat] < rank[best]) best = cat;
  }
  return best;
}

function hasTag(item: AlchemyIngredientInput, tag: string): boolean {
  return (item.tags ?? []).some((t) => t.toLowerCase() === tag);
}

function effectProfileFor(items: AlchemyIngredientInput[], strength: number): AlchemyEffectProfile {
  const tags = new Set(items.flatMap((item) => (item.tags ?? []).map((t) => t.toLowerCase())));
  const duration = 6 + 3 * strength;
  if (tags.has("sleep") || tags.has("sleepy")) {
    return { effect_key: "sleepy_steam", label: "Sleepy Steam", duration_minutes: duration, visual_fx: "sleepy_steam" };
  }
  if (tags.has("night") || tags.has("dew") || tags.has("moon")) {
    return { effect_key: "night_vision", label: "Night Vision", duration_minutes: duration, visual_fx: "warm_amber_motes" };
  }
  if (tags.has("glow") || tags.has("light") || tags.has("amber")) {
    return { effect_key: "warm_glow", label: "Warm Glow", duration_minutes: duration, visual_fx: "warm_amber_motes" };
  }
  if (tags.has("calm") || tags.has("quiet") || tags.has("herbal")) {
    return { effect_key: "calm_brew", label: "Calm Brew", duration_minutes: duration, visual_fx: "sparkle" };
  }
  return { effect_key: "hollow_brew", label: "Hollow Brew", duration_minutes: duration, visual_fx: "sparkle" };
}

function qualityFor(roll: number, level: number, qualityShift: number): AlchemyQuality {
  const lvl = clamp(Math.floor(level), 1, 5);
  const poorChance = clamp(0.1 - 0.015 * lvl, 0.02, 0.2);
  const masterChance = clamp(0.05 + 0.01 * lvl + qualityShift, 0.01, 0.3);
  const fineChance = clamp(0.25 + 0.02 * lvl + qualityShift, 0.05, 0.5);
  if (roll < poorChance) return "poor";
  if (roll > 1 - masterChance) return "masterwork";
  if (roll > 1 - masterChance - fineChance) return "fine";
  return "common";
}

export function resolveAlchemyBrew(input: AlchemyBrewInput): AlchemyBrewOutcome {
  const items = input.ingredients;
  const level = clamp(Math.floor(input.level ?? 1), 1, 5);
  const sortedSlugs = items.map((item) => item.slug).sort();
  const key = `${input.seed}|${input.day}|${input.station}|alchemy|${sortedSlugs.join(",")}`;

  const dominant = dominantCategory(items);
  const strength = clamp(
    items.reduce((sum, item) => sum + (Number.isFinite(item.potency) ? Number(item.potency) : 1), 0),
    0,
    3,
  );
  const distinctReagents = new Set(items.filter((item) => item.category === "ingredient").map((item) => item.slug)).size;
  const volatileCount = items.filter((item) => item.volatile === true || hasTag(item, "volatile")).length;
  const stability = clamp(1 - Math.max(0, distinctReagents - 1) * 0.12 - volatileCount * 0.15, 0.25, 1);
  const durationMinutes = 6 + 3 * strength;
  const successChance = clamp(
    0.35 + 0.4 * stability + 0.05 * level + (input.bonuses?.successChance ?? 0),
    0.2,
    0.95,
  );
  const roll = hashUnit([key, "success"]);
  const success = roll < successChance;
  const qualityRoll = hashUnit([key, "quality"]);
  const quality = qualityFor(qualityRoll, level, input.bonuses?.qualityShift ?? 0);
  const effectProfile = effectProfileFor(items, strength);

  if (success) {
    const byproductRoll = hashUnit([key, "byproduct"]);
    const byproductChance = clamp(0.3 + (input.bonuses?.byproductChance ?? 0), 0, 0.9);
    const runeLike = items.some(
      (item) =>
        ["strange_stone", "glass_shard", "copper_wire", "iron_ore", "copper_scrap"].includes(item.slug) ||
        hasTag(item, "stone") ||
        hasTag(item, "metal") ||
        hasTag(item, "glass"),
    );
    const byproduct = byproductRoll < byproductChance ? (runeLike ? "rune_dust" : "soot") : null;
    return {
      dominant_category: dominant,
      strength,
      stability,
      duration_minutes: durationMinutes,
      success_chance: successChance,
      roll,
      success: true,
      quality,
      miss_slug: null,
      byproduct_slug: byproduct,
      output_kind: "potion",
      slug: `brew_${hashHex8(`${sortedSlugs.join(",")}|${input.station}`)}`,
      effect_profile: effectProfile,
    };
  }

  const failureRoll = hashUnit([key, "failure"]);
  if (failureRoll < 0.6) {
    const missSlug = hashUnit([key, "miss"]) < 0.5 ? "soot_puff" : "hiccup_mist";
    return {
      dominant_category: dominant,
      strength,
      stability,
      duration_minutes: durationMinutes,
      success_chance: successChance,
      roll,
      success: false,
      quality: "poor",
      miss_slug: missSlug,
      byproduct_slug: null,
      output_kind: "miss",
      slug: missSlug,
      effect_profile: effectProfile,
    };
  }
  const byproductSlug = hashUnit([key, "failby"]) < 0.5 ? "soot" : "sludge";
  return {
    dominant_category: dominant,
    strength,
    stability,
    duration_minutes: durationMinutes,
    success_chance: successChance,
    roll,
    success: false,
    quality: "poor",
    miss_slug: null,
    byproduct_slug: byproductSlug,
    output_kind: "byproduct",
    slug: byproductSlug,
    effect_profile: effectProfile,
  };
}
