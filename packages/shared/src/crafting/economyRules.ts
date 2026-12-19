/**
 * Pure, deterministic economy rules (Fase 5). One currency (Ember), one buyer
 * (Echo at the night market), integer balances and a ledger that always sums.
 */

export const EMBER_CURRENCY = "ember" as const;
export type EconomyCurrency = typeof EMBER_CURRENCY;

export const ECONOMY_LEDGER_KINDS = ["sale", "purchase", "fee", "repair", "blueprint", "adjust"] as const;
export type EconomyLedgerKind = (typeof ECONOMY_LEDGER_KINDS)[number];

export interface EconomyLedgerEntry {
  id: number;
  ts: string;
  day: number;
  kind: EconomyLedgerKind;
  item_slug: string | null;
  quantity: number;
  unit_price: number;
  amount: number;
  balance_after: number;
  counterparty: string;
  note: string | null;
}

export const ECHO_MARGIN = 0.85;
export const ECHO_DAILY_BUDGET = 120;
export const ECHO_BASE_SALES_PER_DAY = 6;
export const ECHO_DAILY_FEE = 2;
export const ECHO_MATERIAL_MARKUP = 1.5;
export const ECHO_BASE_TRADE_PRICE_BONUS = 0.05;
export const ECHO_MASTER_TRADE_PRICE_BONUS = 0.1;

export const QUALITY_PRICE_MULTIPLIER: Record<string, number> = {
  poor: 0.6,
  common: 1,
  fine: 1.35,
  masterwork: 1.8,
};

export const RARITY_PRICE_MULTIPLIER: Record<string, number> = {
  common: 1,
  uncommon: 1.2,
  rare: 1.5,
};

/** Enchant multiplier by rune tier. */
export function enchantPriceMultiplier(tier: number): number {
  if (tier >= 3) return 1.7;
  if (tier === 2) return 1.45;
  if (tier === 1) return 1.25;
  return 1;
}

/** Craft factor by item kind: alchemy 1.6, smithing 1.8, rune craft 2.2. */
export function craftFactorFor(itemKind: string | null | undefined): number {
  switch (itemKind) {
    case "potion":
      return 1.6;
    case "weapon":
    case "armor":
    case "tool":
      return 1.8;
    case "rune":
      return 2.2;
    default:
      return 1;
  }
}

export function saturationMultiplier(soldToday: number): number {
  const sold = Math.max(0, Math.floor(soldToday));
  return Math.max(0.6, 1 - 0.1 * sold);
}

/** Mastery bonuses for trading: extra sales at level 2 and 4, price at level 3 and 5. */
export function tradeMastery(level: number): { extra_sales: number; price_bonus: number } {
  const lv = Math.max(1, Math.min(5, Math.floor(level)));
  const extra_sales = (lv >= 2 ? 1 : 0) + (lv >= 4 ? 2 : 0);
  const price_bonus = lv >= 5 ? ECHO_MASTER_TRADE_PRICE_BONUS : lv >= 3 ? ECHO_BASE_TRADE_PRICE_BONUS : 0;
  return { extra_sales, price_bonus };
}

export function echoDailySalesLimit(tradeLevel: number): number {
  return ECHO_BASE_SALES_PER_DAY + tradeMastery(tradeLevel).extra_sales;
}

export interface PriceInput {
  materialCost: number;
  craftFactor: number;
  durationSec: number;
  quality?: string | null;
  rarity?: string | null;
  enchantTier?: number;
  inDemand?: boolean;
  soldToday?: number;
}

/**
 * price = ceil((materialCost * craftFactor + ceil(duration / 120))
 *   * quality * rarity * enchant * demand * saturation)
 */
export function computeItemPrice(input: PriceInput): number {
  const materialCost = Math.max(0, input.materialCost);
  const craftFactor = Math.max(0, input.craftFactor);
  const timeValue = Math.ceil(Math.max(0, input.durationSec) / 120);
  const quality = QUALITY_PRICE_MULTIPLIER[input.quality ?? "common"] ?? 1;
  const rarity = RARITY_PRICE_MULTIPLIER[input.rarity ?? "common"] ?? 1;
  const enchant = enchantPriceMultiplier(Math.max(0, Math.floor(input.enchantTier ?? 0)));
  const demand = input.inDemand ? 1.2 : 1;
  const saturation = saturationMultiplier(input.soldToday ?? 0);
  const raw = (materialCost * craftFactor + timeValue) * quality * rarity * enchant * demand * saturation;
  return Math.max(1, Math.ceil(raw));
}

/** Echo pays 85% of the price, plus the trading mastery price bonus. */
export function computeEchoPayout(input: PriceInput & { tradeLevel?: number }): {
  price: number;
  payout: number;
  price_bonus: number;
} {
  const price = computeItemPrice(input);
  const price_bonus = tradeMastery(input.tradeLevel ?? 1).price_bonus;
  const payout = Math.max(1, Math.floor(price * ECHO_MARGIN * (1 + price_bonus)));
  return { price, payout, price_bonus };
}

/** Echo sells raw materials at 1.5x reference value. */
export function computeEchoBuyPrice(baseValue: number): number {
  return Math.max(1, Math.ceil(Math.max(1, Math.floor(baseValue)) * ECHO_MATERIAL_MARKUP));
}

export interface EchoDayStatus {
  sales_today: number;
  max_sales_today: number;
  remaining_sales: number;
  budget_spent: number;
  daily_budget: number;
  remaining_budget: number;
  daily_fee: number;
}

export function summarizeEchoDay(input: { salesCount: number; budgetSpent: number; tradeLevel: number }): EchoDayStatus {
  const sales = Math.max(0, Math.floor(input.salesCount));
  const spent = Math.max(0, Math.floor(input.budgetSpent));
  const maxSales = echoDailySalesLimit(input.tradeLevel);
  return {
    sales_today: sales,
    max_sales_today: maxSales,
    remaining_sales: Math.max(0, maxSales - sales),
    budget_spent: spent,
    daily_budget: ECHO_DAILY_BUDGET,
    remaining_budget: Math.max(0, ECHO_DAILY_BUDGET - spent),
    daily_fee: ECHO_DAILY_FEE,
  };
}

/** Ledger invariant: the sum of all amounts equals the account balance. */
export function ledgerBalance(entries: Array<{ amount: number }>): number {
  return entries.reduce((sum, entry) => sum + Math.floor(entry.amount), 0);
}
