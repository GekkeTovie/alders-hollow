/**
 * Shared profession progression rules (Fase 2, answer 1d).
 * One table and one config for every activity: 5 levels, xp thresholds 0/20/50/100/200.
 */

export const PROFESSION_LEVEL_THRESHOLDS = [0, 20, 50, 100, 200] as const;
export const PROFESSION_MAX_LEVEL = PROFESSION_LEVEL_THRESHOLDS.length;

export interface ProfessionProgress {
  level: number;
  xp: number;
  /** XP inside the current level (0 at the start of the level). */
  xp_into_level: number;
  /** XP needed to reach the next level, or null at max level. */
  xp_for_next: number | null;
  next_threshold: number | null;
  max_level: boolean;
}

export function professionLevelForXp(xp: number): number {
  const safe = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  let level = 1;
  for (let i = 0; i < PROFESSION_LEVEL_THRESHOLDS.length; i += 1) {
    if (safe >= PROFESSION_LEVEL_THRESHOLDS[i]!) level = i + 1;
  }
  return level;
}

export function professionProgress(xp: number): ProfessionProgress {
  const safe = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  const level = professionLevelForXp(safe);
  const currentThreshold = PROFESSION_LEVEL_THRESHOLDS[level - 1]!;
  const nextThreshold = level < PROFESSION_MAX_LEVEL ? PROFESSION_LEVEL_THRESHOLDS[level]! : null;
  return {
    level,
    xp: safe,
    xp_into_level: safe - currentThreshold,
    xp_for_next: nextThreshold === null ? null : nextThreshold - currentThreshold,
    next_threshold: nextThreshold,
    max_level: nextThreshold === null,
  };
}

export interface ProfessionBonusConfig {
  /** Extra success chance per level (0.05 = +5% per level). */
  success_chance_per_level?: number;
  /** Extra chance per level for one bonus item on a gathering action. */
  extra_yield_chance_per_level?: number;
  /** Extra quality shift per level for crafted items. */
  quality_shift_per_level?: number;
  /** Extra byproduct chance per level for alchemy. */
  byproduct_chance_per_level?: number;
  /** Multiplier on earned xp per level (0.05 = +5% per level). */
  xp_multiplier_per_level?: number;
}

export function professionBonusValue(
  bonuses: ProfessionBonusConfig | undefined,
  key: keyof ProfessionBonusConfig,
  level: number,
): number {
  const perLevel = bonuses?.[key];
  if (typeof perLevel !== "number" || !Number.isFinite(perLevel)) return 0;
  const lvl = Math.min(PROFESSION_MAX_LEVEL, Math.max(1, Math.floor(level)));
  return perLevel * (lvl - 1);
}

export interface ProfessionConfigEntry {
  id: string;
  label: string;
  actions: string[];
  xp_per_success: number;
  xp_per_new_discovery: number;
  xp_per_failure: number;
  daily_xp_cap: number;
  bonuses?: ProfessionBonusConfig;
  unlocks?: Record<string, string>;
}

export interface ProfessionsConfig {
  version: number;
  thresholds?: number[];
  professions: ProfessionConfigEntry[];
}

export interface ProfessionRecord {
  profession: string;
  label: string;
  level: number;
  xp: number;
  xp_into_level: number;
  xp_for_next: number | null;
  next_threshold: number | null;
  max_level: boolean;
  unlocks: Record<string, string>;
  next_unlock: string | null;
}
