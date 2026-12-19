import type { BountyBoardCard, BountyBoardResponse, WantStatus, WantsBoardMeta } from "@alders-hollow/shared";

/** The Wants desk reads the same endpoint as the in-world and web Bounty Board. */
export const WANTS_BOARD_ENDPOINT = "/api/v1/bounty-board" as const;

export interface WantStatusView {
  /** Raw status stored on the card and returned by the API. */
  boardStatus: WantStatus;
  /** Board-facing label: Open / Placed / Taken down. */
  label: string;
  /** Short label used on stamps and legend dots. */
  shortLabel: string;
  color: string;
  icon: string;
  /** What the status means on the desk. */
  note: string;
  /** One-line explanation for the legend. */
  legendText: string;
}

export const WANT_STATUS_VIEW: Record<WantStatus, WantStatusView> = {
  pending: {
    boardStatus: "pending",
    label: "Open",
    shortLabel: "Open",
    color: "#FFB84C",
    icon: "ring",
    note: "Open on the Bounty Board. Waiting for the Maker's answer.",
    legendText: "Pinned on the Bounty Board and waiting for the Maker's decision.",
  },
  granted: {
    boardStatus: "granted",
    label: "Placed",
    shortLabel: "Placed",
    color: "#8FB8A4",
    icon: "check",
    note: "Placed. The Maker answered yes and brought it into the Hollow.",
    legendText: "Granted and placed in the world; the Maker's note stays on the board.",
  },
  declined: {
    boardStatus: "declined",
    label: "Taken down",
    shortLabel: "Taken down",
    color: "#D08770",
    icon: "stop",
    note: "Taken down. The Maker declined; the slip came off the board.",
    legendText: "Declined by the Maker; the slip is taken off the board.",
  },
};

/** Display order for the legend and the status counters. */
export const WANT_STATUS_ORDER: WantStatus[] = ["pending", "granted", "declined"];

export interface WantsCounts {
  pending: number;
  granted: number;
  declined: number;
  total: number;
}

export interface WantsSlots {
  open: number;
  used: number;
  max: number;
  /** Fraction of slots still open, 0..1. */
  openRatio: number;
}

export interface WantsView {
  endpoint: typeof WANTS_BOARD_ENDPOINT;
  requests: BountyBoardCard[];
  meta: WantsBoardMeta;
  counts: WantsCounts;
  slots: WantsSlots;
  board: BountyBoardResponse["board"];
  isEmpty: boolean;
}

/** Pending first, then newest first. Same order in which the board draws cards. */
export function sortWantsForDesk(requests: BountyBoardCard[]): BountyBoardCard[] {
  return [...requests].sort((a, b) => {
    const rank = (card: BountyBoardCard): number => (card.status === "pending" ? 0 : 1);
    return rank(a) - rank(b) || b.id - a.id;
  });
}

export function countWants(requests: BountyBoardCard[]): WantsCounts {
  const counts: WantsCounts = { pending: 0, granted: 0, declined: 0, total: requests.length };
  for (const request of requests) counts[request.status] += 1;
  return counts;
}

export function buildWantsView(data: BountyBoardResponse): WantsView {
  const requests = sortWantsForDesk(data.requests ?? data.board.cards);
  const counts = countWants(requests);
  const max = Math.max(1, Math.floor(data.meta?.max_open_requests ?? 1));
  const open = Math.max(0, Math.min(max, Math.floor(data.meta?.open_slots ?? 0)));
  const used = Math.max(0, Math.min(max, max - open));
  return {
    endpoint: WANTS_BOARD_ENDPOINT,
    requests,
    meta: data.meta,
    counts,
    slots: { open, used, max, openRatio: open / max },
    board: data.board,
    isEmpty: requests.length === 0,
  };
}

/** Ids whose status, note, escalation or presence changed between two polls. */
export function changedWantIds(previous: BountyBoardCard[], next: BountyBoardCard[]): number[] {
  const before = new Map(previous.map((card) => [card.id, card]));
  const changed: number[] = [];
  for (const card of next) {
    const old = before.get(card.id);
    if (
      !old ||
      old.status !== card.status ||
      old.maker_note !== card.maker_note ||
      old.escalation_level !== card.escalation_level
    ) {
      changed.push(card.id);
    }
  }
  return changed;
}
