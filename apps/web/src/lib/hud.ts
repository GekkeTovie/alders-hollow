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

/** Builds the 7 HUD needs in fixed order; uses need_meta when present. */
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

const RAW_ACTION_ID = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;

/** True when a string is a raw snake_case action id, not a readable sentence. */
export function isRawActionId(value: string | null | undefined): boolean {
  return typeof value === "string" && RAW_ACTION_ID.test(value.trim());
}

/** Human title for a log entry: never show a raw action id to a visitor. */
export function logActionTitle(
  item: { action_type: string; text?: string | null },
  label: string,
): string {
  const text = (item.text ?? "").trim();
  if (!text || text === item.action_type || isRawActionId(text)) return label;
  return text;
}

/** Summary of what Alder needs, for HUD and panels. */
export function missingSummary(missing: MissingNeed[]): string {
  const labels = (missing ?? []).map((item) => item.label).filter(Boolean);
  if (labels.length === 0) return "Alder needs nothing right now.";
  return `Alder needs: ${labels.join(", ")}.`;
}

/** English status label for a help action. */
export function helpStatusLabel(status: HelpStatus | string): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "active":
      return "Active";
    case "completed":
      return "Completed";
    case "expired":
      return "Expired";
    case "cancelled":
      return "Cancelled";
    default:
      return String(status);
  }
}

/** "Day 3 · 18:42" from the world clock. */
export function formatWorldClockLabel(clock: string | null | undefined, day: number): string {
  const safeDay = typeof day === "number" && Number.isFinite(day) && day >= 1 ? Math.floor(day) : 1;
  if (typeof clock === "string" && /^\d{2}:\d{2}$/.test(clock)) {
    return `Day ${safeDay} · ${clock}`;
  }
  return `Day ${safeDay}`;
}

/** Is the utterance still visible? Accounts for empty text and expiry. */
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

/** "1 active · 2 queued (max 5)" */
export function helpQueueLabel(queue: { active: number; queued: number; limit: number }): string {
  const active = Number.isFinite(queue?.active) ? queue.active : 0;
  const queued = Number.isFinite(queue?.queued) ? queue.queued : 0;
  const limit = Number.isFinite(queue?.limit) ? queue.limit : 0;
  return `${active} active · ${queued} queued (max ${limit})`;
}

/** Bottom-center status pill copy for Alder's current state. */
export function alderStatusLabel(input: {
  sleeping: boolean;
  action: string | null;
  label: string;
}): string {
  if (input.sleeping) return "Alder is fast asleep";
  if (input.label.trim()) return input.label.trim();
  if (input.action) return "Alder is busy";
  return "Alder is having a think";
}
