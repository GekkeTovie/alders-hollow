import type { FactsResponse } from "@alders-hollow/shared";
import { clamp, type Tone } from "./format";

export interface FactsSourceCount {
  source: string;
  count: number;
}

export interface ModelStatus {
  offline: boolean;
  label: string;
  detail: string;
  modelSources24h: number;
}

export interface RawEndpoint {
  path: string;
  label: string;
  detail: string;
}

/** Public read-only endpoints shown in "The raw data" on /facts. */
export const RAW_ENDPOINTS: RawEndpoint[] = [
  { path: "/api/v1/now", label: "Now", detail: "How Alder feels right now and what he is doing." },
  { path: "/api/v1/feed", label: "Feed", detail: "Every move he makes, with his reason and its source." },
  { path: "/api/v1/mind", label: "Mind", detail: "Compass, beliefs, waiting room, interests and learned effects." },
  { path: "/api/v1/memories", label: "Memories", detail: "What he believes and what he remembers." },
  { path: "/api/v1/who", label: "Who", detail: "His locked character sheet and the lines he added himself." },
  { path: "/api/v1/facts", label: "Facts", detail: "Model calls, tokens, decision sources and lived days." },
  { path: "/api/v1/learning", label: "Learning", detail: "His learning paths and how far along he is." },
  { path: "/api/v1/brain/mri", label: "Brain MRI", detail: "Memory partitions, evictions, threads and attention." },
  { path: "/api/v1/artifacts", label: "Creations", detail: "Drawings, code, music patches, diary and compass." },
  { path: "/api/v1/shop", label: "Winkel", detail: "One-of-one prints on the shelf, with prices in Ember." },
  { path: "/api/v1/purse", label: "Purse", detail: "What he is saving for, and how much is put by." },
  { path: "/api/v1/economy", label: "Economy", detail: "Ember balance, the ledger and Echo's day status." },
  { path: "/api/v1/world/layout", label: "World", detail: "Places, paths, rooms, zones and the asset manifest." },
];

export const SOURCE_LABELS: Record<string, string> = {
  small_model: "Model · small",
  big_model: "Model · big",
  queued: "Queued move",
  autopilot: "Autopilot",
  fallback: "Fallback",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

export function sourceTone(source: string): Tone {
  if (source === "small_model" || source === "big_model") return "teal";
  if (source === "queued") return "sky";
  if (source === "fallback") return "amber";
  return "muted";
}

export function modelSourceCount(sources24h: FactsSourceCount[] | null | undefined): number {
  if (!Array.isArray(sources24h)) return 0;
  return sources24h
    .filter((entry) => entry && (entry.source === "small_model" || entry.source === "big_model"))
    .reduce((sum, entry) => sum + (Number.isFinite(entry.count) ? Math.max(0, entry.count) : 0), 0);
}

/** The model is offline when the circuit is open, it is disabled, or it chose nothing in 24 hours. */
export function modelIsOffline(
  facts: Pick<FactsResponse, "llm" | "decision_sources_24h"> | null | undefined,
): boolean {
  if (!facts?.llm) return true;
  if (!facts.llm.enabled) return true;
  if (facts.llm.circuit_open) return true;
  return modelSourceCount(facts.decision_sources_24h) === 0;
}

export function modelStatus(
  facts: Pick<FactsResponse, "llm" | "decision_sources_24h"> | null | undefined,
): ModelStatus {
  const offline = modelIsOffline(facts);
  const modelSources24h = modelSourceCount(facts?.decision_sources_24h);
  if (offline) {
    return {
      offline: true,
      label: "Model offline",
      detail:
        "The model is offline right now. Alder is carrying on from queued moves, autopilot and fallback; needs, feelings and valid moves are still worked out without it.",
      modelSources24h,
    };
  }
  return {
    offline: false,
    label: "Model live",
    detail: `The model is answering. It chose ${modelSources24h} moves in the last 24 hours; the rest came from queued moves, autopilot and fallback.`,
    modelSources24h,
  };
}

export function sourceBreakdown(
  sources: FactsSourceCount[] | null | undefined,
): Array<{ source: string; label: string; count: number; share: number }> {
  const list = Array.isArray(sources) ? sources.filter((entry) => entry && typeof entry.source === "string") : [];
  const total = list.reduce((sum, entry) => sum + (Number.isFinite(entry.count) ? Math.max(0, entry.count) : 0), 0);
  return list
    .map((entry) => {
      const count = Number.isFinite(entry.count) ? Math.max(0, entry.count) : 0;
      return { source: entry.source, label: sourceLabel(entry.source), count, share: total > 0 ? count / total : 0 };
    })
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
}

export function ratioPercent(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0%";
  return `${Math.round(clamp(value, 0, 1) * 100)}%`;
}

/** Mood and energy arrive as -1..1 and are shown as 0..100%. */
export function feelingPercent(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "50%";
  return `${Math.round(((clamp(value, -1, 1) + 1) / 2) * 100)}%`;
}

/** World minute 0..1439 as HH:MM. */
export function formatWorldMinute(minute: number | null | undefined): string {
  const safe = typeof minute === "number" && Number.isFinite(minute) ? Math.round(minute) : 0;
  const wrapped = ((safe % 1440) + 1440) % 1440;
  const hours = Math.floor(wrapped / 60);
  const minutes = wrapped % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function compactNumber(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0";
  return Math.max(0, Math.round(value)).toLocaleString("en-US");
}

export function formatSigned(value: number | null | undefined, digits = 2): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "+0.00";
  const fixed = value.toFixed(digits);
  return value >= 0 && Number(fixed) !== 0 ? `+${fixed}` : fixed;
}

export function sleepLabel(sleeping: boolean): string {
  return sleeping ? "Asleep in The Roost" : "Awake";
}
