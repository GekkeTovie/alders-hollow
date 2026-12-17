/**
 * Procentuele weergave voor behoeften (0..1), stemming/energie (-1..1) en voortgang.
 * Pure helpers zodat ze los te testen zijn.
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function clampSigned(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(-1, value));
}

/** 0..1 -> afgerond percentage 0..100. */
export function toPercent(value: number): number {
  return Math.round(clamp01(value) * 100);
}

/** 0..1 -> "72%". */
export function formatPercent(value: number): string {
  return `${toPercent(value)}%`;
}

/** Energie (-1..1) -> 0..100%, waarbij -1 = 0% en +1 = 100%. */
export function energyPercent(energy: number): number {
  return Math.round(((clampSigned(energy) + 1) / 2) * 100);
}

/** Stemming (-1..1) -> 0..100%. */
export function moodPercent(mood: number): number {
  return Math.round(((clampSigned(mood) + 1) / 2) * 100);
}

/** Voortgang (0..1 of null) -> percentage of null. */
export function progressPercent(progress: number | null | undefined): number | null {
  if (progress === null || progress === undefined || !Number.isFinite(progress)) return null;
  return Math.round(clamp01(progress) * 100);
}
