import {
  NEED_KEYS,
  type MissingNeed,
  type NeedKey,
  type NeedMeta,
  type Needs,
  type NeedsConfig,
} from "./types.js";

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** 0..1 -> afgerond percentage 0..100. */
export function needPercent(value: number): number {
  return Math.round(clamp01(value) * 100);
}

/** Alleen behoeftes onder hun drempel, gesorteerd op grootste tekort (laagste vervulling) eerst. */
export function sortedMissingNeeds(needs: Needs, config: NeedsConfig): MissingNeed[] {
  const missing: MissingNeed[] = [];
  for (const key of NEED_KEYS) {
    const rule = config.needs[key];
    if (!rule) continue;
    const value = clamp01(needs[key]);
    if (value < rule.shortage_threshold) {
      missing.push({
        key,
        label: rule.label_nl,
        value,
        percent: needPercent(value),
        threshold: rule.shortage_threshold,
        shortage: Number((rule.shortage_threshold - value).toFixed(4)),
        speech: rule.shortage_speech_nl,
      });
    }
  }
  return missing.sort((a, b) => a.value - b.value || b.shortage - a.shortage);
}

export function shortageNeedKeys(needs: Needs, config: NeedsConfig): NeedKey[] {
  return sortedMissingNeeds(needs, config).map((m) => m.key);
}

export function buildNeedMeta(needs: Needs, config: NeedsConfig): NeedMeta[] {
  return NEED_KEYS.map((key) => {
    const rule = config.needs[key];
    const value = clamp01(needs[key]);
    return {
      key,
      label: rule?.label_nl ?? key,
      short: rule?.short_nl ?? key,
      value,
      percent: needPercent(value),
      threshold: rule?.shortage_threshold ?? 0.3,
      missing: value < (rule?.shortage_threshold ?? 0.3),
      speech: rule?.shortage_speech_nl ?? "",
    };
  });
}
