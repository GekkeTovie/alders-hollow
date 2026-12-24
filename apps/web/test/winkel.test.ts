import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CLAIM_SHOP_ENDPOINT,
  SHOP_CLAIM_ENDPOINT,
  SHOP_ENDPOINT,
  claimErrorText,
  formatEmber,
  formatSaleDay,
  goalPercent,
  goalRemainingCopy,
  parseShopDrawing,
  validateVisitorName,
  type WinkelGoal,
} from "../src/lib/winkel";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const goal: WinkelGoal = {
  id: "brass_spyglass",
  title: "A brass spyglass for The Roost",
  why: "To watch the stars come up over the Hollow.",
  target_embers: 500,
  balance: 384,
  saved: 384,
  remaining: 116,
  progress: 0.768,
  reached: false,
};

describe("winkel view helpers", () => {
  it("points the page and API helper at the shop endpoints", () => {
    expect(SHOP_ENDPOINT).toBe("/api/v1/shop");
    expect(SHOP_CLAIM_ENDPOINT).toBe("/api/v1/shop/claim");
    expect(CLAIM_SHOP_ENDPOINT).toBe(SHOP_CLAIM_ENDPOINT);
    const page = fs.readFileSync(path.join(ROOT, "src/app/winkel/page.tsx"), "utf8");
    expect(page).toContain("fetchShop");
    expect(page).toContain("claimShopItem");
    expect(page).toContain("Alder&apos;s Winkel");
  });

  it("formats Ember amounts and goal progress safely", () => {
    expect(formatEmber(12)).toBe("12 Ember");
    expect(formatEmber(12.4)).toBe("12 Ember");
    expect(formatEmber(-3)).toBe("0 Ember");
    expect(formatEmber(Number.NaN)).toBe("0 Ember");
    expect(goalPercent(goal)).toBe(77);
    expect(goalPercent({ ...goal, balance: 700, progress: 1, remaining: 0, reached: true })).toBe(100);
    expect(goalPercent({ ...goal, target_embers: 0, progress: 0, reached: false })).toBe(0);
    expect(goalRemainingCopy(goal)).toBe("116 Ember to go.");
    expect(goalRemainingCopy({ ...goal, reached: true, remaining: 0 })).toContain("Put by");
  });

  it("validates visitor names with the same rule as shrine notes", () => {
    expect(validateVisitorName("Merlijn")).toBeNull();
    expect(validateVisitorName("  Anne-Marie O'Connor  ")).toBeNull();
    expect(validateVisitorName("")).toContain("Leave a name");
    expect(validateVisitorName("x".repeat(41))).toContain("40 characters");
    expect(validateVisitorName("bad <script>")).toContain("letters, numbers");
  });

  it("parses valid drawing content and rejects other artifacts", () => {
    const drawing = {
      v: 1,
      type: "drawing",
      width: 640,
      height: 640,
      background: "#0E131F",
      motif: "a lantern sigil",
      shapes: [{ type: "circle", x: 320, y: 320, r: 80, fill: "#FFB84C" }],
    };
    expect(parseShopDrawing(JSON.stringify(drawing))?.motif).toBe("a lantern sigil");
    expect(parseShopDrawing(JSON.stringify({ ...drawing, shapes: [] }))).toBeNull();
    expect(parseShopDrawing(JSON.stringify({ ...drawing, type: "music_patch" }))).toBeNull();
    expect(parseShopDrawing("not json")).toBeNull();
  });

  it("gives clear messages for claim errors and sale days", () => {
    expect(claimErrorText("SOLD_OUT", "gone")).toContain("already gone");
    expect(claimErrorText("RATE_LIMITED", "slow down")).toContain("Too many claims");
    expect(claimErrorText("VALIDATION_ERROR", "bad name")).toBe("bad name");
    expect(claimErrorText("UNKNOWN", "fallback")).toBe("fallback");
    expect(formatSaleDay(23)).toBe("day 23");
    expect(formatSaleDay(null)).toBe("an earlier day");
  });

  it("shows both new pages in the header and footer navigation", () => {
    const header = fs.readFileSync(path.join(ROOT, "src/components/SiteHeader.tsx"), "utf8");
    const footer = fs.readFileSync(path.join(ROOT, "src/components/SiteFooter.tsx"), "utf8");
    for (const source of [header, footer]) {
      expect(source).toContain('href: "/winkel"');
      expect(source).toContain('href: "/dagboek"');
    }
  });
});
