import type {
  ArtifactKind,
  DecisionSource,
  InterestStage,
  MemoryKind,
  NeedKey,
  OfferingStatus,
  WaitingRoomStatus,
} from "@alders-hollow/shared";
import { NEED_KEYS } from "@alders-hollow/shared";

export type Tone = "amber" | "teal" | "muted" | "rose" | "sky" | "violet";

export const toneClasses: Record<Tone, string> = {
  amber: "border-hollow-lantern/35 bg-hollow-lantern/10 text-hollow-lantern",
  teal: "border-cyan-300/30 bg-cyan-300/10 text-cyan-100",
  muted: "border-white/10 bg-white/[0.04] text-white/60",
  rose: "border-violet-300/30 bg-violet-300/10 text-violet-100",
  sky: "border-sky-300/25 bg-sky-300/10 text-sky-100",
  violet: "border-violet-300/30 bg-violet-300/10 text-violet-100",
};

/** Seven needs in fulfillment semantics: 0 = urgent, 1 = fully satisfied. */
export const NEED_ORDER: NeedKey[] = [...NEED_KEYS];

export const NEED_INFO: Record<NeedKey, { label: string; short: string; hint: string }> = {
  rest: { label: "Rest", short: "rest", hint: "Sleep and energy. Low means tired." },
  curiosity: { label: "Curiosity", short: "curious", hint: "Appetite for questions, scents and new places." },
  social: { label: "Social", short: "social", hint: "Need for notes, voices and company." },
  expression: { label: "Expression", short: "expressive", hint: "Urge to make something." },
  quiet: { label: "Quiet", short: "quiet", hint: "Calm in the head; low means too much noise." },
  food: { label: "Food", short: "hungry", hint: "Hunger; low means he should eat." },
  stimulation: { label: "Stimulation", short: "restless", hint: "Boredom; low means he wants to do something." },
};

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  episodic: "Event",
  social: "Visit",
  creation: "Creation",
  discovery: "Discovery",
};

export const MEMORY_KIND_TONES: Record<MemoryKind, Tone> = {
  episodic: "amber",
  social: "teal",
  creation: "sky",
  discovery: "violet",
};

export const INTEREST_STAGE_LABELS: Record<InterestStage, string> = {
  interest: "Interest",
  hobby: "Hobby",
  mastery: "Mastery",
  faded: "Faded",
};

export const INTEREST_STAGE_TONES: Record<InterestStage, Tone> = {
  interest: "muted",
  hobby: "teal",
  mastery: "amber",
  faded: "muted",
};

export const OFFERING_STATUS_LABELS: Record<OfferingStatus, string> = {
  pending: "On the altar",
  kept: "He kept it",
  rejected: "Declined",
};

export const OFFERING_STATUS_TONES: Record<OfferingStatus, Tone> = {
  pending: "amber",
  kept: "teal",
  rejected: "violet",
};

export const WAITING_STATUS_LABELS: Record<WaitingRoomStatus, string> = {
  offered: "Offered",
  accepted: "Accepted",
  completed: "Completed",
  faded: "Faded",
};

export const WAITING_STATUS_TONES: Record<WaitingRoomStatus, Tone> = {
  offered: "amber",
  accepted: "teal",
  completed: "sky",
  faded: "muted",
};

export const ARTIFACT_KIND_LABELS: Record<string, string> = {
  drawing: "Drawing",
  code: "Code brew",
  diary: "Diary",
  music_patch: "Sound patch",
  strudel_track: "Strudel track",
  wall_graffiti: "Wall glyph",
  compass: "Compass",
};

export const ARTIFACT_KIND_TONES: Record<string, Tone> = {
  drawing: "amber",
  code: "teal",
  diary: "sky",
  music_patch: "violet",
  strudel_track: "violet",
  wall_graffiti: "amber",
  compass: "muted",
};

export const SHEET_SECTION_LABELS: Record<string, string> = {
  core: "Core",
  drives: "Drives",
  quirks: "Quirks",
  fears: "Fears",
  self_added: "Self-added",
};

export const SOURCE_META: Record<DecisionSource | string, { label: string; tone: Tone; hint: string }> = {
  small_model: { label: "LLM · small", tone: "amber", hint: "Chosen by the local small model." },
  big_model: { label: "LLM · big", tone: "amber", hint: "Chosen by the heavy model." },
  queued: { label: "routed plan", tone: "muted", hint: "From a multi-step batch; no new LLM call." },
  autopilot: { label: "autopilot", tone: "sky", hint: "Deterministic rule without an LLM." },
  fallback: { label: "fallback", tone: "rose", hint: "LLM unreachable or invalid; deterministic choice." },
};

export function sourceMeta(source: string): { label: string; tone: Tone; hint: string } {
  return SOURCE_META[source] ?? { label: source, tone: "muted", hint: "" };
}

export function clamp(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function worldClockFromMinute(minute: number): string {
  const total = ((minute % 1440) + 1440) % 1440;
  const hours = Math.floor(total / 60);
  const minutes = Math.floor(total % 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatClock(minuteOrClock: number | string | null | undefined): string {
  if (typeof minuteOrClock === "string") return minuteOrClock;
  if (typeof minuteOrClock === "number" && Number.isFinite(minuteOrClock)) {
    return worldClockFromMinute(minuteOrClock);
  }
  return "—";
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Amsterdam",
    }).format(date);
  } catch {
    return iso;
  }
}

export function formatDateLong(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Europe/Amsterdam",
    }).format(date);
  } catch {
    return iso;
  }
}

export function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Europe/Amsterdam",
    }).format(date);
  } catch {
    return "—";
  }
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "0";
  try {
    return new Intl.NumberFormat("en-US").format(value);
  } catch {
    return String(value);
  }
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "0%";
  const pct = clamp(value) * 100;
  return `${pct.toFixed(digits)}%`;
}

export function formatSigned(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "0.00";
  const fixed = value.toFixed(digits);
  return value > 0 ? `+${fixed}` : fixed;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return "0s";
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

export function moodWord(mood: number): string {
  if (mood > 0.45) return "cheerful";
  if (mood > 0.12) return "calm";
  if (mood > -0.15) return "pensive";
  if (mood > -0.45) return "gloomy";
  return "heavy";
}

export function energyWord(energy: number): string {
  if (energy > 0.55) return "wide awake";
  if (energy > 0.1) return "still awake";
  if (energy > -0.35) return "sleepy";
  return "drained";
}

export function phaseLabel(sleeping: boolean): string {
  return sleeping ? "Asleep" : "Awake";
}

export function companionLabel(mode: string, name = "Tik"): string {
  return mode === "flipped" ? `${name} is on his back` : `${name} is rolling about`;
}

export function prettyId(id: string | null | undefined): string {
  if (!id) return "—";
  return id.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function parseJsonSafe<T = unknown>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function truncate(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong.";
}
