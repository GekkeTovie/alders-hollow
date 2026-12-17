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
  teal: "border-teal-300/25 bg-teal-300/10 text-teal-200",
  muted: "border-white/10 bg-white/[0.04] text-white/60",
  rose: "border-rose-300/25 bg-rose-300/10 text-rose-200",
  sky: "border-sky-300/25 bg-sky-300/10 text-sky-200",
  violet: "border-violet-300/25 bg-violet-300/10 text-violet-200",
};

/** 7 behoeften in fulfillment-semantiek: 0 = groot tekort, 1 = volledig vervuld. */
export const NEED_ORDER: NeedKey[] = [...NEED_KEYS];

export const NEED_INFO: Record<NeedKey, { label: string; short: string; hint: string }> = {
  rest: { label: "Rust", short: "rust", hint: "Slaap en energie. Laag betekent moe." },
  curiosity: { label: "Nieuwsgierigheid", short: "nieuwsgierig", hint: "Trek in vragen, snufjes en nieuwe plekken." },
  social: { label: "Sociaal", short: "sociaal", hint: "Behoefte aan briefjes, stemmen en gezelschap." },
  expression: { label: "Expressie", short: "expressie", hint: "Drang om iets te maken." },
  quiet: { label: "Stilte", short: "stilte", hint: "Rust in je hoofd; laag betekent te veel prikkels." },
  food: { label: "Voeding", short: "voeding", hint: "Honger; laag betekent dat je moet eten." },
  stimulation: { label: "Prikkels", short: "prikkels", hint: "Verveling; laag betekent dat je iets wilt doen." },
};

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  episodic: "gebeurtenis",
  social: "bezoek",
  creation: "maaksel",
  discovery: "ontdekking",
};

export const MEMORY_KIND_TONES: Record<MemoryKind, Tone> = {
  episodic: "amber",
  social: "teal",
  creation: "sky",
  discovery: "violet",
};

export const INTEREST_STAGE_LABELS: Record<InterestStage, string> = {
  interest: "interesse",
  hobby: "hobby",
  mastery: "meesterschap",
  faded: "vervaagd",
};

export const INTEREST_STAGE_TONES: Record<InterestStage, Tone> = {
  interest: "muted",
  hobby: "teal",
  mastery: "amber",
  faded: "muted",
};

export const OFFERING_STATUS_LABELS: Record<OfferingStatus, string> = {
  pending: "ligt op het altaar",
  kept: "bewaard",
  rejected: "afgewezen",
};

export const OFFERING_STATUS_TONES: Record<OfferingStatus, Tone> = {
  pending: "amber",
  kept: "teal",
  rejected: "rose",
};

export const WAITING_STATUS_LABELS: Record<WaitingRoomStatus, string> = {
  offered: "aangeboden",
  accepted: "aangenomen",
  completed: "voltooid",
  faded: "vervaagd",
};

export const WAITING_STATUS_TONES: Record<WaitingRoomStatus, Tone> = {
  offered: "amber",
  accepted: "teal",
  completed: "sky",
  faded: "muted",
};

export const ARTIFACT_KIND_LABELS: Record<ArtifactKind, string> = {
  drawing: "tekening",
  code: "code-brouwsel",
  diary: "dagboek",
  music_patch: "klankpatch",
  compass: "kompas",
};

export const ARTIFACT_KIND_TONES: Record<ArtifactKind, Tone> = {
  drawing: "amber",
  code: "teal",
  diary: "sky",
  music_patch: "violet",
  compass: "muted",
};

export const SHEET_SECTION_LABELS: Record<string, string> = {
  core: "Kern",
  drives: "Drijfveren",
  quirks: "Eigenaardigheden",
  fears: "Angsten",
  self_added: "Zelf toegevoegd",
};

export const SOURCE_META: Record<DecisionSource | string, { label: string; tone: Tone; hint: string }> = {
  small_model: { label: "LLM · klein", tone: "amber", hint: "Gekozen door het lokale Pi-model." },
  big_model: { label: "LLM · groot", tone: "amber", hint: "Gekozen door het zware model." },
  queued: { label: "routine", tone: "muted", hint: "Uit een meerstappenplan; geen nieuwe LLM-call." },
  autopilot: { label: "automatische piloot", tone: "sky", hint: "Deterministische regel zonder LLM." },
  fallback: { label: "terugval", tone: "rose", hint: "LLM niet bereikbaar of ongeldig; deterministische keuze." },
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
    return new Intl.DateTimeFormat("nl-NL", {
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
    return new Intl.DateTimeFormat("nl-NL", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Europe/Amsterdam",
    }).format(date);
  } catch {
    return iso;
  }
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "0";
  try {
    return new Intl.NumberFormat("nl-NL").format(value);
  } catch {
    return String(value);
  }
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "0%";
  const pct = clamp(value) * 100;
  return `${pct.toFixed(digits).replace(".", ",")}%`;
}

export function formatSigned(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "0,00";
  const fixed = value.toFixed(digits).replace(".", ",");
  return value > 0 ? `+${fixed}` : fixed;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return "0s";
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) return `${days}d ${hours}u`;
  if (hours > 0) return `${hours}u ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

export function moodWord(mood: number): string {
  if (mood > 0.45) return "opgewekt";
  if (mood > 0.12) return "rustig";
  if (mood > -0.15) return "bedachtzaam";
  if (mood > -0.45) return "mistroostig";
  return "zwaarmoedig";
}

export function energyWord(energy: number): string {
  if (energy > 0.55) return "klaarwakker";
  if (energy > 0.1) return "nog wakker";
  if (energy > -0.35) return "slaperig";
  return "uitgeput";
}

export function phaseLabel(sleeping: boolean): string {
  return sleeping ? "Slaap" : "Nachtwake";
}

export function companionLabel(mode: string, name = "Tik"): string {
  return mode === "flipped" ? `${name} ligt op zijn rug` : `${name} rolt rond`;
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
  return "Er ging iets mis.";
}
