import type { CareEffects, CareWarning } from "@alders-hollow/shared";

/** Small pure helpers for the care HUD; easy to test without a browser. */
export function careStatusText(effects: CareEffects): string {
  return effects.quiet ? effects.label : "Steady · no slowdown";
}

export function careWarningText(warning: CareWarning): string | null {
  return warning.active ? warning.message : null;
}

export function careMeterPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(1, Math.max(0, value)) * 100);
}
