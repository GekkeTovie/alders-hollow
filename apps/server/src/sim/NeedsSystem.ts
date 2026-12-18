import {
  NEED_KEYS,
  buildNeedMeta as buildNeedMetaShared,
  sortedMissingNeeds,
  type ActionDef,
  type MissingNeed,
  type NeedKey,
  type NeedMeta,
  type Needs,
  type NeedsConfig,
} from "@alders-hollow/shared";

/**
 * Alle behoeftes betekenen vervulling: 0 = groot tekort, 1 = volledig vervuld.
 * Positieve deltas verbeteren de vervulling; decay_per_sec wordt er per seconde afgetrokken.
 */

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function clampMood(value: number): number {
  return clamp(value, -1, 1);
}

export function initialNeeds(config: NeedsConfig): Needs {
  const next = {} as Needs;
  for (const key of NEED_KEYS) {
    const rule = config.needs[key];
    next[key] = clamp01(rule?.initial ?? 0.5);
  }
  return next;
}

export function cloneNeeds(needs: Needs): Needs {
  const next = {} as Needs;
  for (const key of NEED_KEYS) next[key] = needs[key];
  return next;
}

/**
 * Elke behoefte daalt met `decay_per_sec` per echte seconde.
 * Tijdens slapen: rust herstelt met `recovery_per_sec_sleeping` (begrensd door recovery_cap),
 * de overige behoeftes dalen met `sleep_decay_factor` (standaard 1) keer zo snel.
 */
export function applyNeedDecay(
  needs: Needs,
  deltaSeconds: number,
  sleeping: boolean,
  config: NeedsConfig,
): Needs {
  const dt = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
  const next = cloneNeeds(needs);
  for (const key of NEED_KEYS) {
    const rule = config.needs[key];
    if (!rule) continue;
    const value = clamp01(next[key]);
    if (sleeping && typeof rule.recovery_per_sec_sleeping === "number" && Number.isFinite(rule.recovery_per_sec_sleeping)) {
      const cap = clamp01(rule.recovery_cap ?? 1);
      next[key] = Math.min(cap, clamp01(value + rule.recovery_per_sec_sleeping * dt));
    } else {
      const factor = sleeping ? (typeof rule.sleep_decay_factor === "number" ? rule.sleep_decay_factor : 1) : 1;
      const decay = Number.isFinite(rule.decay_per_sec) ? rule.decay_per_sec : 0;
      next[key] = clamp01(value - decay * factor * dt);
    }
  }
  return next;
}

/** Voltooide actie: need_deltas uit town-layout toepassen (positief = vervulling stijgt). */
export function applyActionNeedDeltas(needs: Needs, action: ActionDef | undefined | null): Needs {
  if (!action) return cloneNeeds(needs);
  return applyNeedDeltas(needs, action.need_deltas);
}

export function applyNeedDeltas(
  needs: Needs,
  deltas: Partial<Record<NeedKey, number>> | undefined,
): Needs {
  const next = cloneNeeds(needs);
  if (!deltas) return next;
  for (const key of NEED_KEYS) {
    const delta = deltas[key];
    if (typeof delta === "number" && Number.isFinite(delta)) {
      next[key] = clamp01(next[key] + delta);
    }
  }
  return next;
}

/** energy = clamp(2 * rest - 1, -1, 1) */
export function computeEnergy(needs: Needs): number {
  return clampMood(2 * clamp01(needs.rest) - 1);
}

export function weightedNeedAverage(needs: Needs, config: NeedsConfig): number {
  let sum = 0;
  let totalWeight = 0;
  for (const key of NEED_KEYS) {
    const weight = config.needs[key]?.weight;
    const w = typeof weight === "number" && Number.isFinite(weight) ? weight : 1 / NEED_KEYS.length;
    sum += clamp01(needs[key]) * w;
    totalWeight += w;
  }
  return totalWeight > 0 ? clamp01(sum / totalWeight) : 0;
}

/** mood = clamp(2 * weighted_average(needs) - 1 + recent_event_bonus + weather_mood_modifier, -1, 1) */
export function computeMood(
  needs: Needs,
  recentEventBonus: number,
  weatherMoodModifier: number,
  config: NeedsConfig,
): number {
  return clampMood(2 * weightedNeedAverage(needs, config) - 1 + recentEventBonus + weatherMoodModifier);
}

/** Hoeveel een actie de vervulling verbeterde (0..1), gebruikt voor recent_event_bonus. */
export function actionRelief(before: Needs, after: Needs): number {
  let relief = 0;
  for (const key of NEED_KEYS) {
    relief += Math.max(0, after[key] - before[key]);
  }
  return clamp01(relief);
}

export function bonusForRelief(relief: number): number {
  return clamp(relief * 0.25, 0, 0.2);
}

/** Short, dry English feeling words as a deterministic fallback. */
export function describeFeeling(mood: number, energy: number): string {
  if (energy < -0.35 && mood < -0.2) return "Heavy with tiredness and quiet displeasure";
  if (energy < -0.15) return "Tired, but clear enough";
  if (mood < -0.25) return "Restless and turned inward";
  if (mood > 0.35) return "Calm and clear";
  if (mood > 0.1) return "Awake and thoughtful";
  return "Quiet and watchful";
}

const LEGACY_DUTCH_MARKER = /\b(ik|het|een|niet|van|voor|maar|zijn|wordt|naar|ook|nog|wel|geen|mijn|jouw|denkt|voelt|zou|wil|kan|ben|bent|waren|heeft|hebben|dit|deze|die|wat|wie|hoe|waar|waarom|wanneer|weer|mij|hem|haar|ons|onze|jullie|hun|door|over|tot|kon|moet|mag|aan|uit|schets|klankpatch|dagboek|kompas|bezoeker|tekening|gedachte|herinnering|overtuiging|stilte|maan|vijver|hemel|lantaarn|briefje|altaar|toren|ochtend|avond|regen|koud|binnen|onweer|mist|motregen|kalm|rustig|helder|oplettend|nieuwsgierig|tevreden|voldaan|verveeld|gespannen|eenzaam|onrustig|somber|vrolijk|bedachtzaam|wakker|zacht|zwaar|moe|blij)\b|[à-ÿ]/i;

/** True when text still looks like a legacy Dutch thought/speech from before the English prompt. */
export function isLegacyDutchText(text: string | null | undefined): boolean {
  return typeof text === "string" && LEGACY_DUTCH_MARKER.test(text);
}

/** Alle zeven behoeftes als HUD-metadata (label, percentage, drempel, tekortvlag). */
export function buildNeedMeta(needs: Needs, config: NeedsConfig): NeedMeta[] {
  return buildNeedMetaShared(needs, config);
}

/** Alleen behoeftes onder hun drempel, gesorteerd op grootste tekort eerst. */
export function missingNeeds(needs: Needs, config: NeedsConfig): MissingNeed[] {
  return sortedMissingNeeds(needs, config);
}

/** De behoefte met de laagste vervulling (grootste tekort). */
export function topNeed(needs: Needs, config: NeedsConfig): { key: NeedKey; value: number } {
  let bestKey: NeedKey = NEED_KEYS[0]!;
  let bestValue = Number.POSITIVE_INFINITY;
  let bestPriority = Number.POSITIVE_INFINITY;
  for (const key of NEED_KEYS) {
    const value = clamp01(needs[key]);
    const priority = config.needs[key]?.priority ?? 99;
    if (value < bestValue - 1e-9 || (Math.abs(value - bestValue) <= 1e-9 && priority < bestPriority)) {
      bestKey = key;
      bestValue = value;
      bestPriority = priority;
    }
  }
  return { key: bestKey, value: bestValue };
}

/** Stabiele hash voor deterministische keuzes uit reactiebanken. */
export function stableHash(parts: Array<string | number>): number {
  const text = parts.join("|");
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Kies deterministisch een korte reactie uit een lijst (of "" als de lijst leeg is). */
export function pickReaction(lines: readonly string[] | undefined, seedParts: Array<string | number>): string {
  if (!lines || lines.length === 0) return "";
  const index = stableHash(seedParts) % lines.length;
  return lines[index] ?? lines[0]!;
}
