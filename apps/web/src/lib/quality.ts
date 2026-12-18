"use client";

export type QualityLevel = "low" | "medium" | "high";
export type QualityPreference = "auto" | QualityLevel;

export const QUALITY_STORAGE_KEY = "alders-hollow-quality";

export function isQualityPreference(value: unknown): value is QualityPreference {
  return value === "auto" || value === "low" || value === "medium" || value === "high";
}

/** Automatische keuze: mobiel of zwakke GPU = laag, anders hoog. */
export function detectAutoQuality(): QualityLevel {
  if (typeof window === "undefined") return "high";
  const mobile =
    window.matchMedia("(max-width: 768px)").matches ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 1024);
  if (mobile) return "low";
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined;
  const cores = typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : undefined;
  if ((memory !== undefined && memory <= 4) || (cores !== undefined && cores <= 4)) return "low";
  return "high";
}

export function resolveQuality(preference: QualityPreference): QualityLevel {
  return preference === "auto" ? detectAutoQuality() : preference;
}

export function readQualityPreference(): QualityPreference {
  if (typeof window === "undefined") return "auto";
  try {
    const stored = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    return isQualityPreference(stored) ? stored : "auto";
  } catch {
    return "auto";
  }
}

export function writeQualityPreference(preference: QualityPreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, preference);
  } catch {
    // localStorage kan ontbreken in privatemodus; de keuze geldt dan alleen deze sessie.
  }
}

export const QUALITY_LABELS: Record<QualityPreference, string> = {
  auto: "Auto",
  low: "Low",
  medium: "Medium",
  high: "High",
};

export const QUALITY_OPTIONS: readonly QualityPreference[] = ["auto", "low", "medium", "high"];
