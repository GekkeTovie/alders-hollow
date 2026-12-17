import { NEED_KEYS, type ActionDef, type CharacterCore, type NeedKey, type Needs } from "@alders-hollow/shared";

/** Gewichten voor de gewogen gemiddelde behoeftedruk (som = 1). */
export const NEED_WEIGHTS: Needs = {
  rest: 0.3,
  curiosity: 0.2,
  social: 0.2,
  expression: 0.15,
  quiet: 0.15,
};

export const NEED_LABELS_NL: Record<NeedKey, string> = {
  rest: "rust",
  curiosity: "nieuwsgierigheid",
  social: "gezelschap",
  expression: "expressie",
  quiet: "stilte",
};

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

export function initialNeeds(character: CharacterCore): Needs {
  const n = character.initial_needs;
  return {
    rest: clamp01(n.rest),
    curiosity: clamp01(n.curiosity),
    social: clamp01(n.social),
    expression: clamp01(n.expression),
    quiet: clamp01(n.quiet),
  };
}

export function cloneNeeds(needs: Needs): Needs {
  return {
    rest: needs.rest,
    curiosity: needs.curiosity,
    social: needs.social,
    expression: needs.expression,
    quiet: needs.quiet,
  };
}

/**
 * Elke behoefte loopt op richting 1.0 volgens need_decay_per_world_minute.
 * `rest` daalt tijdens slapen (rest_sleeping is negatief).
 */
export function applyNeedDecay(
  needs: Needs,
  worldMinutes: number,
  sleeping: boolean,
  character: CharacterCore,
): Needs {
  const rates = character.need_decay_per_world_minute;
  const dt = Math.max(0, worldMinutes);
  const decay: Record<NeedKey, number> = {
    rest: sleeping ? rates.rest_sleeping : rates.rest_awake,
    curiosity: rates.curiosity,
    social: rates.social,
    expression: rates.expression,
    quiet: rates.quiet,
  };
  const next = cloneNeeds(needs);
  for (const key of NEED_KEYS) {
    next[key] = clamp01(next[key] + decay[key] * dt);
  }
  return next;
}

/** Voltooide actie: need_deltas uit town-layout toepassen (negatief = behoefte verlicht). */
export function applyActionNeedDeltas(needs: Needs, action: ActionDef | undefined | null): Needs {
  const next = cloneNeeds(needs);
  if (!action) return next;
  for (const key of NEED_KEYS) {
    const delta = action.need_deltas[key];
    if (typeof delta === "number" && Number.isFinite(delta)) {
      next[key] = clamp01(next[key] + delta);
    }
  }
  return next;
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

/** energy = clamp(1 - 2 * need_rest, -1, 1) */
export function computeEnergy(needs: Needs): number {
  return clampMood(1 - 2 * needs.rest);
}

export function weightedNeedAverage(needs: Needs, weights: Needs = NEED_WEIGHTS): number {
  let sum = 0;
  let totalWeight = 0;
  for (const key of NEED_KEYS) {
    sum += needs[key] * weights[key];
    totalWeight += weights[key];
  }
  return totalWeight > 0 ? clamp01(sum / totalWeight) : 0;
}

/** mood = clamp(1 - 2 * weighted_average(needs) + recent_event_bonus + weather_mood_modifier, -1, 1) */
export function computeMood(needs: Needs, recentEventBonus: number, weatherMoodModifier: number): number {
  return clampMood(1 - 2 * weightedNeedAverage(needs) + recentEventBonus + weatherMoodModifier);
}

/** Hoeveel druk een actie verlicht (0..1), gebruikt voor recent_event_bonus. */
export function actionRelief(before: Needs, after: Needs): number {
  let relief = 0;
  for (const key of NEED_KEYS) {
    relief += Math.max(0, before[key] - after[key]);
  }
  return clamp01(relief);
}

export function bonusForRelief(relief: number): number {
  return clamp(relief * 0.25, 0, 0.2);
}

/** Korte, droge Nederlandse gevoelswoorden als deterministische noodgreep. */
export function describeFeeling(mood: number, energy: number): string {
  if (energy < -0.35 && mood < -0.2) return "Zwaar van vermoeidheid en stil ongenoegen";
  if (energy < -0.15) return "Moe, maar nog helder genoeg";
  if (mood < -0.25) return "Onrustig en naar binnen gekeerd";
  if (mood > 0.35) return "Kalm en helder";
  if (mood > 0.1) return "Wakker en bedachtzaam";
  return "Stil en afwachtend";
}

export function topNeed(needs: Needs): { key: NeedKey; value: number } {
  const order: NeedKey[] = ["rest", "curiosity", "social", "expression", "quiet"];
  let bestKey: NeedKey = order[0]!;
  let bestValue = -Infinity;
  for (const key of order) {
    if (needs[key] > bestValue) {
      bestKey = key;
      bestValue = needs[key];
    }
  }
  return { key: bestKey, value: bestValue };
}
