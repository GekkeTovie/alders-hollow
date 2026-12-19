import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { BountiesResponse, BountyWithSubmissions } from "@alders-hollow/shared";
import {
  BOUNTY_MARK_LEGEND,
  BOUNTY_STATUS_LEGEND,
  BOUNTY_STATUS_META,
  RING_CIRCUMFERENCE,
  boardSignature,
  computeBountyStats,
  countLabel,
  deriveBoardView,
  isExampleBounty,
  ringProgress,
  safeHttpUrl,
  sortBounties,
} from "../src/lib/bountyBoard";

function makeBounty(overrides: Partial<BountyWithSubmissions> & { id: number }): BountyWithSubmissions {
  return {
    title: `Bounty ${overrides.id}`,
    prompt_text: "Make something small for the Hollow.",
    status: "open",
    created_day: 1,
    is_example: false,
    submission_count: 0,
    approved_submissions: [],
    ...overrides,
  };
}

function response(items: BountyWithSubmissions[]): BountiesResponse {
  return { v: 1, at: "2026-12-19T23:00:00.000Z", items, count: items.length };
}

const APPROVED = {
  id: 11,
  bounty_id: 3,
  visitor_name: "Merlijn",
  image_url: "https://example.com/print.png",
  caption: "A rain drawing.",
  moderation_status: "approved" as const,
  alder_reaction: "The ripples look right.",
  created_at: "2026-12-18T12:00:00.000Z",
};

describe("bounty board view model — filled board", () => {
  const items = [
    makeBounty({ id: 1, status: "closed", title: "Closed prompt" }),
    makeBounty({ id: 2, status: "open", is_example: true, title: "Rain on the pond" }),
    makeBounty({
      id: 3,
      status: "fulfilled",
      title: "A small clockwork thing",
      submission_count: 2,
      approved_submissions: [APPROVED],
    }),
    makeBounty({ id: 4, status: "open", title: "Alder's own prompt", is_example: false }),
  ];

  it("shows three seeded samples beside Alder's prompts and orders open first", () => {
    const view = deriveBoardView(response(items), false, null);
    expect(view.state).toBe("filled");
    expect(view.isEmpty).toBe(false);
    expect(view.ordered.map((item) => item.id)).toEqual([4, 2, 3, 1]);
    expect(view.ordered.filter(isExampleBounty).map((item) => item.id)).toEqual([2]);
    expect(isExampleBounty(items[3]!)).toBe(false);
  });

  it("counts statuses, entries, pinned prints and the open ring share", () => {
    const stats = computeBountyStats(items);
    expect(stats).toMatchObject({
      total: 4,
      open: 2,
      fulfilled: 1,
      closed: 1,
      examples: 1,
      received: 2,
      pinned: 1,
    });
    expect(stats.openShare).toBe(0.5);
    expect(stats.fulfilledShare).toBe(0.25);
  });

  it("keeps status labels and legend copy in sync with the board", () => {
    expect(BOUNTY_STATUS_META.open.label).toBe("Open");
    expect(BOUNTY_STATUS_META.fulfilled.label).toBe("Fulfilled");
    expect(BOUNTY_STATUS_META.closed.label).toBe("Closed");
    expect(BOUNTY_STATUS_LEGEND.map((entry) => entry.status)).toEqual(["open", "fulfilled", "closed"]);
    expect(BOUNTY_MARK_LEGEND.example).toMatch(/Sample prompt/i);
    expect(BOUNTY_MARK_LEGEND.pinned).toMatch(/Pinned entry/i);
    expect(BOUNTY_MARK_LEGEND.review).toMatch(/review/i);
  });

  it("produces a stable signature that changes when the board changes", () => {
    const first = boardSignature(items);
    expect(boardSignature([...items].reverse())).toBe(first);
    const changed = items.map((item) =>
      item.id === 4 ? { ...item, submission_count: 1 } : item,
    );
    expect(boardSignature(changed)).not.toBe(first);
  });
});

describe("bounty board view model — empty board", () => {
  const empty = response([]);

  it("renders the honest empty state with zero counts", () => {
    const view = deriveBoardView(empty, false, null);
    expect(view.state).toBe("empty");
    expect(view.isEmpty).toBe(true);
    expect(view.ordered).toEqual([]);
    expect(view.stats).toMatchObject({ total: 0, open: 0, fulfilled: 0, closed: 0, received: 0, pinned: 0 });
    expect(view.stats.openShare).toBe(0);
    expect(ringProgress(view.stats.openShare).dashOffset).toBeCloseTo(RING_CIRCUMFERENCE, 5);
  });

  it("distinguishes loading and error from the empty board", () => {
    expect(deriveBoardView(null, true, null).state).toBe("loading");
    expect(deriveBoardView(null, false, "Offline").state).toBe("error");
    // A failed refresh keeps the last snapshot rendered instead of blanking the board.
    expect(deriveBoardView(empty, false, "Offline").state).toBe("empty");
    expect(deriveBoardView(response([makeBounty({ id: 9 })]), false, "Offline").state).toBe("filled");
  });
});

describe("bounty board helpers", () => {
  it("clamps the ring progress between 0 and 1", () => {
    expect(ringProgress(0).dashOffset).toBeCloseTo(RING_CIRCUMFERENCE, 5);
    expect(ringProgress(1).dashOffset).toBeCloseTo(0, 5);
    expect(ringProgress(0.25).dashOffset).toBeCloseTo(RING_CIRCUMFERENCE * 0.75, 5);
    expect(ringProgress(-3).dashOffset).toBeCloseTo(RING_CIRCUMFERENCE, 5);
    expect(ringProgress(9).dashOffset).toBeCloseTo(0, 5);
    expect(ringProgress(Number.NaN).dashOffset).toBeCloseTo(RING_CIRCUMFERENCE, 5);
  });

  it("formats counts and only accepts http(s) image links", () => {
    expect(countLabel(1, "bounty", "bounties")).toBe("1 bounty");
    expect(countLabel(3, "bounty", "bounties")).toBe("3 bounties");
    expect(safeHttpUrl("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });

  it("sorts without mutating the server list", () => {
    const source = [makeBounty({ id: 1, status: "closed" }), makeBounty({ id: 2, status: "open" })];
    const sorted = sortBounties(source);
    expect(sorted.map((item) => item.id)).toEqual([2, 1]);
    expect(source.map((item) => item.id)).toEqual([1, 2]);
  });

  it("keeps the component wired to the legend, sample tag and empty/filled states", () => {
    const source = fs.readFileSync(
      fileURLToPath(new URL("../src/components/BountyBoard.tsx", import.meta.url)),
      "utf8",
    );
    expect(source).toContain("data-testid=\"bounty-legend\"");
    expect(source).toContain("Sample prompt");
    expect(source).toContain("view.state === \"empty\"");
    expect(source).toContain("view.state === \"filled\"");
    expect(source).toContain("data-testid=\"bounty-ring\"");
    expect(source).toContain("boardFresh");
  });
});
