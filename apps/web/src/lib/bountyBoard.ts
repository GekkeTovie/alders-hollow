import type { BountiesResponse, BountyStatus, BountyWithSubmissions } from "@alders-hollow/shared";

export interface BountyStatusMeta {
  label: string;
  mark: string;
  icon: string;
  stampKey: "stampOpen" | "stampFulfilled" | "stampClosed";
}

export const BOUNTY_STATUS_META: Record<BountyStatus, BountyStatusMeta> = {
  open: { label: "Open", mark: "Open", icon: "ring", stampKey: "stampOpen" },
  fulfilled: { label: "Fulfilled", mark: "Fulfilled", icon: "check", stampKey: "stampFulfilled" },
  closed: { label: "Closed", mark: "Closed", icon: "stop", stampKey: "stampClosed" },
};

export const BOUNTY_STATUS_ORDER: Record<BountyStatus, number> = { open: 0, fulfilled: 1, closed: 2 };

export const BOUNTY_STATUS_LEGEND: ReadonlyArray<{ status: BountyStatus; meaning: string }> = [
  { status: "open", meaning: "Open: still taking entries." },
  { status: "fulfilled", meaning: "Fulfilled: closed by the Maker; pinned entries stay up." },
  { status: "closed", meaning: "Closed: no longer takes new entries." },
];

export const BOUNTY_MARK_LEGEND = {
  example: "Sample prompt: one of the three starter questions, not posted by Alder.",
  pinned: "Pinned entry: an approved visitor entry, shown as a print under its prompt.",
  review:
    "Entries under review stay hidden until the Maker approves them; a rejected entry pays nothing and the reward is paid once on the first approval.",
} as const;

export const RING_RADIUS = 22;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : null;
}

export function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function bountyRewardEmbers(bounty: Pick<BountyWithSubmissions, "reward_embers">): number {
  const amount = Number(bounty.reward_embers ?? 0);
  return Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
}

export function formatBountyReward(bounty: Pick<BountyWithSubmissions, "reward_embers">): string {
  const amount = bountyRewardEmbers(bounty);
  return amount > 0 ? `${amount} Embers` : "No Ember reward";
}

export function isExampleBounty(bounty: Pick<BountyWithSubmissions, "is_example">): boolean {
  return bounty.is_example === true;
}

export function sortBounties(items: BountyWithSubmissions[]): BountyWithSubmissions[] {
  return [...items].sort(
    (a, b) => BOUNTY_STATUS_ORDER[a.status] - BOUNTY_STATUS_ORDER[b.status] || b.id - a.id,
  );
}

export interface BountyStats {
  total: number;
  open: number;
  fulfilled: number;
  closed: number;
  examples: number;
  received: number;
  pinned: number;
  /** Share of prompts that still take entries (0 when there are no prompts). */
  openShare: number;
  /** Share of prompts that are fulfilled (0 when there are no prompts). */
  fulfilledShare: number;
}

export function computeBountyStats(items: BountyWithSubmissions[]): BountyStats {
  let open = 0;
  let fulfilled = 0;
  let closed = 0;
  let examples = 0;
  let received = 0;
  let pinned = 0;
  for (const item of items) {
    if (item.status === "open") open += 1;
    else if (item.status === "fulfilled") fulfilled += 1;
    else if (item.status === "closed") closed += 1;
    if (isExampleBounty(item)) examples += 1;
    received += Math.max(0, item.submission_count);
    pinned += item.approved_submissions.length;
  }
  const total = open + fulfilled + closed;
  return {
    total,
    open,
    fulfilled,
    closed,
    examples,
    received,
    pinned,
    openShare: total === 0 ? 0 : open / total,
    fulfilledShare: total === 0 ? 0 : fulfilled / total,
  };
}

export type BoardState = "loading" | "error" | "empty" | "filled";

export interface BoardView {
  state: BoardState;
  ordered: BountyWithSubmissions[];
  stats: BountyStats;
  isEmpty: boolean;
}

/** Derives the rendered board state so filled, empty, loading and error share one truth. */
export function deriveBoardView(
  data: BountiesResponse | null,
  loading: boolean,
  error: string | null,
): BoardView {
  const items = data?.items ?? [];
  const stats = computeBountyStats(items);
  let state: BoardState;
  if (!data) state = loading || !error ? "loading" : "error";
  else state = items.length === 0 ? "empty" : "filled";
  return {
    state,
    ordered: sortBounties(items),
    stats,
    isEmpty: state === "empty",
  };
}

/** Radius/offset pair for the SVG ring: ratio 0..1 maps to a clockwise progress arc. */
export function ringProgress(ratio: number, circumference = RING_CIRCUMFERENCE): { dashArray: number; dashOffset: number } {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return {
    dashArray: circumference,
    dashOffset: circumference * (1 - clamped),
  };
}

/** Stable signature of the visible board content, used to animate only real updates. */
export function boardSignature(items: BountyWithSubmissions[]): string {
  return JSON.stringify(
    [...items]
      .sort((a, b) => a.id - b.id)
      .map((item) => [
        item.id,
        item.status,
        item.submission_count,
        item.approved_submissions.map((submission) => submission.id),
      ]),
  );
}
