import { describe, expect, it } from "vitest";
import {
  ECHO_DAILY_BUDGET,
  ECHO_DAILY_FEE,
  ECHO_MARGIN,
  computeEchoBuyPrice,
  computeEchoPayout,
  computeItemPrice,
  craftFactorFor,
  echoDailySalesLimit,
  enchantPriceMultiplier,
  ledgerBalance,
  saturationMultiplier,
  summarizeEchoDay,
  tradeMastery,
} from "../src/index.js";

describe("Fase 5: economy rules", () => {
  it("uses craft factors for alchemy, smithing and runes", () => {
    expect(craftFactorFor("potion")).toBe(1.6);
    expect(craftFactorFor("tool")).toBe(1.8);
    expect(craftFactorFor("weapon")).toBe(1.8);
    expect(craftFactorFor("armor")).toBe(1.8);
    expect(craftFactorFor("rune")).toBe(2.2);
    expect(craftFactorFor("material")).toBe(1);
  });

  it("computes the plan price formula with ceil and integer time value", () => {
    expect(computeItemPrice({ materialCost: 15, craftFactor: 1.8, durationSec: 80 })).toBe(28);
    expect(computeItemPrice({ materialCost: 15, craftFactor: 1.8, durationSec: 120 })).toBe(28);
    expect(computeItemPrice({ materialCost: 15, craftFactor: 1.8, durationSec: 121 })).toBe(29);
  });

  it("applies quality, rarity, enchant, demand and saturation multipliers", () => {
    const base = { materialCost: 15, craftFactor: 1.8, durationSec: 80 };
    expect(computeItemPrice({ ...base, quality: "poor" })).toBe(17);
    expect(computeItemPrice({ ...base, quality: "fine" })).toBe(38);
    expect(computeItemPrice({ ...base, quality: "masterwork" })).toBe(51);
    expect(computeItemPrice({ ...base, rarity: "uncommon" })).toBe(34);
    expect(computeItemPrice({ ...base, rarity: "rare" })).toBe(42);
    expect(enchantPriceMultiplier(0)).toBe(1);
    expect(enchantPriceMultiplier(1)).toBe(1.25);
    expect(enchantPriceMultiplier(2)).toBe(1.45);
    expect(enchantPriceMultiplier(3)).toBe(1.7);
    expect(computeItemPrice({ ...base, enchantTier: 1 })).toBe(35);
    expect(computeItemPrice({ ...base, inDemand: true })).toBe(34);
    expect(computeItemPrice({ ...base, soldToday: 1 })).toBe(26);
    expect(computeItemPrice({ ...base, soldToday: 9 })).toBe(17);
    expect(saturationMultiplier(0)).toBe(1);
    expect(saturationMultiplier(4)).toBeCloseTo(0.6, 10);
    expect(saturationMultiplier(10)).toBe(0.6);
  });

  it("pays Echo 85% with trading mastery price bonus and enforces limits", () => {
    const input = { materialCost: 15, craftFactor: 1.8, durationSec: 80 };
    expect(computeEchoPayout(input)).toEqual({ price: 28, payout: Math.floor(28 * ECHO_MARGIN), price_bonus: 0 });
    expect(ECHO_MARGIN).toBe(0.85);
    expect(computeEchoPayout({ ...input, tradeLevel: 3 }).payout).toBe(Math.floor(28 * 0.85 * 1.05));
    expect(computeEchoPayout({ ...input, tradeLevel: 5 }).payout).toBe(Math.floor(28 * 0.85 * 1.1));
    expect(tradeMastery(1)).toEqual({ extra_sales: 0, price_bonus: 0 });
    expect(tradeMastery(2)).toEqual({ extra_sales: 1, price_bonus: 0 });
    expect(tradeMastery(4)).toEqual({ extra_sales: 3, price_bonus: 0.05 });
    expect(tradeMastery(5)).toEqual({ extra_sales: 3, price_bonus: 0.1 });
    expect(echoDailySalesLimit(1)).toBe(6);
    expect(echoDailySalesLimit(2)).toBe(7);
    expect(echoDailySalesLimit(4)).toBe(9);
    expect(echoDailySalesLimit(5)).toBe(9);
    expect(ECHO_DAILY_BUDGET).toBe(120);
    expect(ECHO_DAILY_FEE).toBe(2);
  });

  it("summarizes the Echo day and charges 1.5x base value for materials", () => {
    expect(computeEchoBuyPrice(1)).toBe(2);
    expect(computeEchoBuyPrice(3)).toBe(5);
    expect(computeEchoBuyPrice(4)).toBe(6);
    expect(summarizeEchoDay({ salesCount: 2, budgetSpent: 50, tradeLevel: 1 })).toEqual({
      sales_today: 2,
      max_sales_today: 6,
      remaining_sales: 4,
      budget_spent: 50,
      daily_budget: 120,
      remaining_budget: 70,
      daily_fee: 2,
    });
  });

  it("ledger sum equals balance", () => {
    const entries = [{ amount: 23 }, { amount: -2 }, { amount: -6 }, { amount: -2 }];
    expect(ledgerBalance(entries)).toBe(13);
  });
});
