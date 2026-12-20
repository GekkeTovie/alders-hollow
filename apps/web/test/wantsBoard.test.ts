import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { BountyBoardCard, BountyBoardResponse } from "@alders-hollow/shared";
import {
  WANT_STATUS_ORDER,
  WANT_STATUS_VIEW,
  WANTS_BOARD_ENDPOINT,
  buildWantsView,
  changedWantIds,
  countWants,
  sortWantsForDesk,
} from "../src/lib/wantsView";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function card(overrides: Partial<BountyBoardCard> & Pick<BountyBoardCard, "id" | "status">): BountyBoardCard {
  return {
    request_type: "something_else",
    title: `Request ${overrides.id}`,
    channel: "bounty_board",
    reason_boredom: "A wish keeps pulling.",
    first_experiment: "Try the small version first.",
    world_fit: "Fits the Hollow.",
    maker_note: "",
    escalation_level: 0,
    created_day: 7,
    created_at: "2026-12-18T10:00:00.000Z",
    resolved_at: null,
    kind: "something_else",
    kind_label: "Something else",
    form_label: "Open request",
    icon: "spark",
    color: "#C1762F",
    position_on_board: 0,
    ...overrides,
  };
}

function response(requests: BountyBoardCard[], openSlots: number): BountyBoardResponse {
  return {
    v: 1,
    at: "2026-12-19T12:00:00.000Z",
    board: {
      id: "bounty_board",
      name: "Bounty Board",
      location_id: "bounty_board",
      prop_style: "bounty_board_with_pinned_cards",
      position: { x: -14, y: 0, z: 8 },
      capacity: 12,
      occupied: requests.length,
      cards: requests,
    },
    requests,
    meta: {
      last_request_cycle: 7,
      cooldown_cycles: 1,
      max_open_requests: 6,
      pending_count: requests.filter((item) => item.status === "pending").length,
      open_slots: openSlots,
      can_submit: openSlots > 0,
    },
  };
}

describe("wants desk view — mirror of the bounty board", () => {
  it("reads the same endpoint as the board and never the legacy wants endpoint", () => {
    expect(WANTS_BOARD_ENDPOINT).toBe("/api/v1/bounty-board");
    const page = fs.readFileSync(path.join(ROOT, "src/app/wants/page.tsx"), "utf8");
    expect(page).toContain("fetchBountyBoard");
    expect(page).not.toContain("fetchWants");
    expect(page).not.toContain("/api/v1/wants\"");
  });

  it("maps the three board statuses to clear Open / Placed / Taken down labels", () => {
    expect(WANT_STATUS_ORDER).toEqual(["pending", "granted", "declined"]);
    expect(WANT_STATUS_VIEW.pending).toMatchObject({ label: "Open", boardStatus: "pending" });
    expect(WANT_STATUS_VIEW.granted).toMatchObject({ label: "Placed", boardStatus: "granted" });
    expect(WANT_STATUS_VIEW.declined).toMatchObject({ label: "Taken down", boardStatus: "declined" });
    for (const status of WANT_STATUS_ORDER) {
      expect(WANT_STATUS_VIEW[status].legendText.length).toBeGreaterThan(20);
      expect(WANT_STATUS_VIEW[status].note.length).toBeGreaterThan(20);
    }
    expect(WANT_STATUS_VIEW.pending.color).not.toBe(WANT_STATUS_VIEW.granted.color);
    expect(WANT_STATUS_VIEW.granted.color).not.toBe(WANT_STATUS_VIEW.declined.color);
  });

  it("renders an honest empty desk without inventing cards", () => {
    const view = buildWantsView(response([], 6));
    expect(view.isEmpty).toBe(true);
    expect(view.requests).toEqual([]);
    expect(view.counts).toEqual({ pending: 0, granted: 0, declined: 0, total: 0 });
    expect(view.slots).toEqual({ open: 6, used: 0, max: 6, openRatio: 1 });
    expect(view.meta.can_submit).toBe(true);
    expect(view.endpoint).toBe("/api/v1/bounty-board");
  });

  it("renders filled board data with counts, sorting and slot ring values", () => {
    const requests = [
      card({ id: 1, status: "granted", title: "Clockwork glyph tool", position_on_board: 0 }),
      card({ id: 2, status: "pending", title: "Interior rain-reading corner", position_on_board: 1 }),
      card({ id: 3, status: "declined", title: "Paper boat regatta", position_on_board: 2 }),
      card({ id: 4, status: "pending", title: "Brass moth weather vane", position_on_board: 3 }),
    ];
    const view = buildWantsView(response(requests, 4));
    expect(view.isEmpty).toBe(false);
    expect(view.requests.map((item) => item.id)).toEqual([4, 2, 3, 1]);
    expect(view.counts).toEqual({ pending: 2, granted: 1, declined: 1, total: 4 });
    expect(view.slots).toEqual({ open: 4, used: 2, max: 6, openRatio: 4 / 6 });
    expect(view.board.capacity).toBe(12);
    expect(sortWantsForDesk(requests).map((item) => item.id)).toEqual([4, 2, 3, 1]);
    expect(countWants(requests)).toEqual({ pending: 2, granted: 1, declined: 1, total: 4 });
  });

  it("detects only the cards that changed between two polls", () => {
    const before = [card({ id: 1, status: "pending" }), card({ id: 2, status: "granted", maker_note: "done" })];
    const after = [
      card({ id: 1, status: "granted", maker_note: "placed at atelier" }),
      card({ id: 2, status: "granted", maker_note: "done" }),
    ];
    expect(changedWantIds(before, after)).toEqual([1]);
    expect(changedWantIds(before, before)).toEqual([]);
    expect(changedWantIds(before, [...before, card({ id: 3, status: "pending" })])).toEqual([3]);
  });

  it("keeps the status legend anchored to real counts and clamps slot values", () => {
    const requests = [card({ id: 1, status: "pending" }), card({ id: 2, status: "declined" })];
    const view = buildWantsView(response(requests, 99));
    expect(view.slots.open).toBe(6);
    expect(view.slots.used).toBe(0);
    expect(view.counts.declined).toBe(1);
    const clamped = buildWantsView(response(requests, -3));
    expect(clamped.slots.open).toBe(0);
    expect(clamped.slots.used).toBe(6);
  });
});
