/**
 * Pure, deterministic runecrafting rules (Fase 4). No database, no Math.random:
 * every roll comes from an FNV-1a hash of the inputs.
 */

export type RuneTier = 1 | 2 | 3;
export type RuneSlug =
  | "rune_ember"
  | "rune_quill"
  | "rune_pebble"
  | "rune_spark"
  | "rune_ward"
  | "rune_tide";

export type RuneEffectKey =
  | "harvest_extra"
  | "xp_learning"
  | "step_up"
  | "alchemy_success"
  | "armor_protection"
  | "tide_yield_price";

export interface RuneDef {
  slug: RuneSlug;
  name: string;
  tier: RuneTier;
  effect_key: RuneEffectKey;
  base_value: number;
}

export const RUNE_DEFS: readonly RuneDef[] = [
  { slug: "rune_ember", name: "Rune of Ember", tier: 1, effect_key: "harvest_extra", base_value: 8 },
  { slug: "rune_quill", name: "Rune of the Quill", tier: 1, effect_key: "xp_learning", base_value: 8 },
  { slug: "rune_pebble", name: "Rune of the Pebble", tier: 1, effect_key: "step_up", base_value: 10 },
  { slug: "rune_spark", name: "Rune of Spark", tier: 2, effect_key: "alchemy_success", base_value: 18 },
  { slug: "rune_ward", name: "Rune of Ward", tier: 2, effect_key: "armor_protection", base_value: 20 },
  { slug: "rune_tide", name: "Rune of the Tide", tier: 3, effect_key: "tide_yield_price", base_value: 36 },
] as const;

export function isRuneSlug(value: unknown): value is RuneSlug {
  return typeof value === "string" && RUNE_DEFS.some((r) => r.slug === value);
}

export function runeDef(slug: string): RuneDef | null {
  return RUNE_DEFS.find((r) => r.slug === slug) ?? null;
}

export function runeTier(slug: string): RuneTier | null {
  return runeDef(slug)?.tier ?? null;
}

/** Minimum runecrafting level to carve a rune: I at 1, II at 2, III at 4. */
export function runeCraftMinLevel(tier: RuneTier): number {
  if (tier === 1) return 1;
  if (tier === 2) return 2;
  return 4;
}

export interface RuneRecipeInput {
  slug: string;
  qty: number;
}

export interface RuneRecipeDef {
  slug: RuneSlug;
  output_slug: RuneSlug;
  tier: RuneTier;
  station: "rune_table";
  duration_sec: number;
  inputs: RuneRecipeInput[];
  enabled?: boolean;
}

export interface RunesConfig {
  version: number;
  recipes: RuneRecipeDef[];
}

export interface EnchantmentSlot {
  slot: number;
  rune_slug: RuneSlug;
  tier: RuneTier;
  stable: boolean;
}

export type EnchantOutcomeKind = "stable" | "weak" | "discharge" | "break";

export interface EnchantOutcome {
  kind: EnchantOutcomeKind;
  stable: boolean;
  rune_slug: RuneSlug;
  tier: RuneTier;
  /** Weak runes give half the effect and cost 10 durability. */
  effect_scale: number;
  durability_loss: number;
  success_chance: number;
  roll: number;
}

export type DisenchantOutcome = "rune_returned" | "rune_dust";

export type TransferOutcome =
  | { kind: "transferred"; enchant: EnchantOutcome }
  | { kind: "lost"; rune_slug: RuneSlug; reason: "discharge" | "break" };

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export function runeHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hashUnit(parts: Array<string | number>): number {
  return runeHash(parts.join("|")) / 0x100000000;
}

/** p_stable = clamp(0.70 + 0.05*level - 0.10*(tier-1) - 0.10*filled + bonus, 0.25, 0.95) */
export function runeStabilityChance(input: {
  level: number;
  tier: RuneTier;
  filledSlots: number;
  bonuses?: { stability?: number };
}): number {
  const level = Math.max(1, Math.min(5, Math.floor(input.level)));
  const filled = Math.max(0, Math.floor(input.filledSlots));
  return clamp(
    0.7 + 0.05 * level - 0.1 * (input.tier - 1) - 0.1 * filled + (input.bonuses?.stability ?? 0),
    0.25,
    0.95,
  );
}

export function resolveEnchant(input: {
  itemSlug: string;
  runeSlug: RuneSlug;
  level: number;
  filledSlots: number;
  slot?: number;
  seed: number;
  day: number;
  bonuses?: { stability?: number };
}): EnchantOutcome {
  const tier = runeTier(input.runeSlug) ?? 1;
  const chance = runeStabilityChance({
    level: input.level,
    tier,
    filledSlots: input.filledSlots,
    bonuses: input.bonuses,
  });
  const key = `${input.seed}|${input.day}|${input.itemSlug}|${input.slot ?? input.filledSlots}|rune`;
  const roll = hashUnit([key, "stable"]);
  if (roll < chance) {
    return {
      kind: "stable",
      stable: true,
      rune_slug: input.runeSlug,
      tier,
      effect_scale: 1,
      durability_loss: 0,
      success_chance: chance,
      roll,
    };
  }
  const failRoll = hashUnit([key, "fail"]);
  if (failRoll < 0.5) {
    return {
      kind: "discharge",
      stable: false,
      rune_slug: input.runeSlug,
      tier,
      effect_scale: 0,
      durability_loss: 0,
      success_chance: chance,
      roll,
    };
  }
  if (failRoll < 0.8) {
    return {
      kind: "break",
      stable: false,
      rune_slug: input.runeSlug,
      tier,
      effect_scale: 0,
      durability_loss: 0,
      success_chance: chance,
      roll,
    };
  }
  return {
    kind: "weak",
    stable: false,
    rune_slug: input.runeSlug,
    tier,
    effect_scale: 0.5,
    durability_loss: 10,
    success_chance: chance,
    roll,
  };
}

/** 50% the rune comes back whole, otherwise it crumbles into rune_dust. */
export function resolveDisenchant(input: { itemSlug: string; slot: number; seed: number; day: number }): DisenchantOutcome {
  const roll = hashUnit([`${input.seed}|${input.day}|${input.itemSlug}|${input.slot}`, "disenchant"]);
  return roll < 0.5 ? "rune_returned" : "rune_dust";
}

/** Transfer keeps the same instability rules as a fresh enchant on the target item. */
export function resolveTransfer(input: {
  fromSlug: string;
  toSlug: string;
  runeSlug: RuneSlug;
  level: number;
  targetFilledSlots: number;
  targetSlot?: number;
  seed: number;
  day: number;
  bonuses?: { stability?: number };
}): TransferOutcome {
  const outcome = resolveEnchant({
    itemSlug: input.toSlug,
    runeSlug: input.runeSlug,
    level: input.level,
    filledSlots: input.targetFilledSlots,
    slot: input.targetSlot,
    seed: input.seed,
    day: input.day,
    bonuses: input.bonuses,
  });
  if (outcome.kind === "discharge" || outcome.kind === "break") {
    return { kind: "lost", rune_slug: input.runeSlug, reason: outcome.kind };
  }
  return { kind: "transferred", enchant: outcome };
}

/** Active enchant effects read from an equipment item's enchantments_json. */
export function parseEnchantments(value: unknown): EnchantmentSlot[] {
  if (!Array.isArray(value)) return [];
  const out: EnchantmentSlot[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const slug = entry.rune_slug;
    const def = typeof slug === "string" ? runeDef(slug) : null;
    if (!def) continue;
    const slot = Number(entry.slot);
    out.push({
      slot: Number.isFinite(slot) && slot >= 0 ? Math.floor(slot) : out.length,
      rune_slug: def.slug,
      tier: def.tier,
      stable: entry.stable !== false,
    });
  }
  return out;
}

export interface ActiveRuneEffect {
  rune_slug: RuneSlug;
  effect_key: RuneEffectKey;
  effect_scale: number;
}

/** Collect active rune effects from all equipped items (stable or weak). */
export function activeRuneEffects(
  equipped: Array<{ enchantments?: unknown; durability?: number | null }>,
): ActiveRuneEffect[] {
  const out: ActiveRuneEffect[] = [];
  for (const item of equipped) {
    if (typeof item.durability === "number" && item.durability <= 0) continue;
    for (const ench of parseEnchantments(item.enchantments)) {
      const def = runeDef(ench.rune_slug);
      if (!def) continue;
      out.push({ rune_slug: def.slug, effect_key: def.effect_key, effect_scale: ench.stable ? 1 : 0.5 });
    }
  }
  return out;
}

/** Max number of enchant slots for a piece of gear (weapon 1, masterwork weapon 2, armor/tool 1). */
export function maxEnchantSlotsFor(item: { item_kind?: string; enchant_slots?: number; quality?: string }): number {
  const base = Math.max(0, Math.floor(item.enchant_slots ?? 0));
  if (base === 0) {
    if (item.item_kind === "weapon" || item.item_kind === "armor" || item.item_kind === "tool") return 1;
    return 0;
  }
  if (item.item_kind === "weapon" && item.quality === "masterwork") return Math.max(2, base);
  return base;
}
