import type {
  HelpStatus,
  MissingNeed,
  NeedKey,
  NeedMeta,
  Needs,
} from "@alders-hollow/shared";
import { NEED_INFO } from "./format";
import { toPercent } from "./percent";

export const NEED_ORDER: NeedKey[] = [
  "rest",
  "curiosity",
  "social",
  "expression",
  "quiet",
  "food",
  "stimulation",
];

export interface HudNeed {
  key: NeedKey;
  label: string;
  short: string;
  percent: number;
  value: number;
  threshold: number;
  missing: boolean;
}

function clamp01(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Bouwt de 7 HUD-behoeften in vaste volgorde; gebruikt need_meta als die aanwezig is. */
export function buildHudNeeds(needs: Needs, need_meta?: NeedMeta[]): HudNeed[] {
  const metaByKey = new Map<NeedKey, NeedMeta>();
  for (const meta of need_meta ?? []) {
    if (meta && NEED_ORDER.includes(meta.key)) metaByKey.set(meta.key, meta);
  }
  return NEED_ORDER.map((key) => {
    const meta = metaByKey.get(key);
    const rawValue = meta?.value ?? needs?.[key] ?? 0;
    const value = clamp01(rawValue);
    const threshold = typeof meta?.threshold === "number" && Number.isFinite(meta.threshold) ? meta.threshold : 0.3;
    const info = NEED_INFO[key];
    return {
      key,
      label: meta?.label || info.label,
      short: meta?.short || info.short,
      percent: typeof meta?.percent === "number" && Number.isFinite(meta.percent) ? Math.round(meta.percent) : toPercent(value),
      value,
      threshold,
      missing: typeof meta?.missing === "boolean" ? meta.missing : value < threshold,
    };
  });
}

/** Samenvatting van wat Alder mist, voor HUD en panelen. */
export function missingSummary(missing: MissingNeed[]): string {
  const labels = (missing ?? []).map((item) => item.label).filter(Boolean);
  if (labels.length === 0) return "Alder heeft nu niets nodig.";
  return `Alder mist: ${labels.join(", ")}.`;
}

/** Nederlandse status voor een hulpactie. */
export function helpStatusLabel(status: HelpStatus | string): string {
  switch (status) {
    case "queued":
      return "In de rij";
    case "active":
      return "Bezig";
    case "completed":
      return "Afgerond";
    case "expired":
      return "Verlopen";
    case "cancelled":
      return "Geannuleerd";
    default:
      return String(status);
  }
}

/** "Dag 3 · 18:42" op basis van de wereldklok. */
export function formatWorldClockLabel(clock: string | null | undefined, day: number): string {
  const safeDay = typeof day === "number" && Number.isFinite(day) && day >= 1 ? Math.floor(day) : 1;
  if (typeof clock === "string" && /^\d{2}:\d{2}$/.test(clock)) {
    return `Dag ${safeDay} · ${clock}`;
  }
  return `Dag ${safeDay}`;
}

/** Is de uitspraak nog zichtbaar? Houdt rekening met lege tekst en verloop. */
export function speechVisible(
  speech: string | null | undefined,
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (typeof speech !== "string" || speech.trim().length === 0) return false;
  if (typeof expiresAt === "string" && expiresAt.trim().length > 0) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed) && parsed <= nowMs) return false;
  }
  return true;
}

/** "1 bezig · 2 in de rij (max 5)" */
export function helpQueueLabel(queue: { active: number; queued: number; limit: number }): string {
  const active = Number.isFinite(queue?.active) ? queue.active : 0;
  const queued = Number.isFinite(queue?.queued) ? queue.queued : 0;
  const limit = Number.isFinite(queue?.limit) ? queue.limit : 0;
  return `${active} bezig · ${queued} in de rij (max ${limit})`;
}
