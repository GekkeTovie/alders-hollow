import {
  ECHO_DAILY_BUDGET,
  ECHO_DAILY_FEE,
  EMBER_CURRENCY,
  computeEchoBuyPrice,
  computeEchoPayout,
  craftFactorFor,
  echoDailySalesLimit,
  ledgerBalance,
  parseEnchantments,
  summarizeEchoDay,
  type EconomyLedgerEntry,
  type EconomyLedgerKind,
  type EchoDayStatus,
  type RuneRecipeDef,
  type SmithRecipeDef,
} from "@alders-hollow/shared";
import type { WorldStore } from "../contracts";
import { InventoryEngine } from "./v21/InventoryEngine";
import { asRow, asRows, num, parseJson, rawDb, str, type Row, type SqlDb } from "./v21/db";

export interface EconomyEngineOptions {
  recipes?: SmithRecipeDef[];
  runes?: RuneRecipeDef[];
}

export interface EconomyDayTotals {
  income: number;
  expenses: number;
  net: number;
  sales_count: number;
}

export interface EconomySnapshot {
  balance: number;
  currency: typeof EMBER_CURRENCY;
  ledger: EconomyLedgerEntry[];
  day_totals: EconomyDayTotals;
  echo: EchoDayStatus;
}

export interface SaleResult {
  ok: true;
  item_slug: string;
  quantity: number;
  unit_prices: number[];
  payout: number;
  fee: number;
  demand: boolean;
  balance: number;
  entries: EconomyLedgerEntry[];
  echo: EchoDayStatus;
}

export interface BuyResult {
  ok: true;
  item_slug: string;
  quantity: number;
  unit_price: number;
  total: number;
  balance: number;
  entries: EconomyLedgerEntry[];
  echo: EchoDayStatus;
}

export type EconomyErrorCode =
  | "unknown_item"
  | "not_sellable"
  | "not_in_satchel"
  | "not_enough_items"
  | "invalid_quantity"
  | "daily_sales_limit"
  | "daily_budget"
  | "not_material"
  | "insufficient_funds"
  | "ledger_unavailable";

export type EconomyResult<T> = T | { ok: false; error: EconomyErrorCode; message: string };

const SELLABLE_KINDS = new Set(["potion", "weapon", "armor", "tool", "rune"]);

function mapLedgerRow(row: Row): EconomyLedgerEntry {
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    ts: str(row.ts) || new Date(0).toISOString(),
    day: Math.max(1, Math.floor(num(row.day, 1))),
    kind: (str(row.kind, "adjust") as EconomyLedgerKind) || "adjust",
    item_slug: row.item_slug === null || row.item_slug === undefined ? null : str(row.item_slug),
    quantity: Math.max(1, Math.floor(num(row.quantity, 1))),
    unit_price: Math.max(0, Math.floor(num(row.unit_price, 0))),
    amount: Math.floor(num(row.amount, 0)),
    balance_after: Math.floor(num(row.balance_after, 0)),
    counterparty: str(row.counterparty, "echo") || "echo",
    note: row.note === null || row.note === undefined ? null : String(row.note),
  };
}

/**
 * Ember economy: account balance, ledger, pricing and Echo trades (Fase 5).
 * Reads and writes the economy_account / economy_ledger tables.
 */
export class EconomyEngine {
  private readonly store: WorldStore;
  private readonly inventory: InventoryEngine | null;
  private readonly recipes: SmithRecipeDef[];
  private readonly runes: RuneRecipeDef[];

  constructor(store: WorldStore, inventory?: InventoryEngine, options: EconomyEngineOptions = {}) {
    this.store = store;
    this.inventory = inventory ?? null;
    this.recipes = options.recipes ?? [];
    this.runes = options.runes ?? [];
  }

  private db(): SqlDb | null {
    return rawDb(this.store);
  }

  private ensureAccount(db: SqlDb): void {
    db.prepare("INSERT OR IGNORE INTO economy_account (id, balance, updated_at) VALUES (1, 0, ?)").run(
      new Date(0).toISOString(),
    );
  }

  balance(): number {
    const db = this.db();
    if (!db) return 0;
    this.ensureAccount(db);
    const row = asRow(db.prepare("SELECT balance FROM economy_account WHERE id = 1").get());
    return Math.max(0, Math.floor(num(row?.balance, 0)));
  }

  ledger(limit = 50): EconomyLedgerEntry[] {
    const db = this.db();
    if (!db) return [];
    const rows = asRows(db.prepare("SELECT * FROM economy_ledger ORDER BY id DESC LIMIT ?").all(Math.max(1, Math.floor(limit))));
    return rows.map(mapLedgerRow);
  }

  ledgerForDay(day: number): EconomyLedgerEntry[] {
    const db = this.db();
    if (!db) return [];
    const rows = asRows(
      db.prepare("SELECT * FROM economy_ledger WHERE day = ? ORDER BY id ASC").all(Math.max(1, Math.floor(day))),
    );
    return rows.map(mapLedgerRow);
  }

  dayTotals(day: number): EconomyDayTotals {
    const entries = this.ledgerForDay(day);
    const income = entries.filter((e) => e.amount > 0).reduce((sum, e) => sum + e.amount, 0);
    const expenses = entries.filter((e) => e.amount < 0).reduce((sum, e) => sum - e.amount, 0);
    const salesCount = entries.filter((e) => e.kind === "sale").reduce((sum, e) => sum + e.quantity, 0);
    return { income, expenses, net: income - expenses, sales_count: salesCount };
  }

  echoStatus(day: number, tradeLevel: number): EchoDayStatus {
    const entries = this.ledgerForDay(day);
    const salesCount = entries.filter((e) => e.kind === "sale").reduce((sum, e) => sum + e.quantity, 0);
    const budgetSpent = entries.filter((e) => e.kind === "sale").reduce((sum, e) => sum + e.amount, 0);
    return summarizeEchoDay({ salesCount, budgetSpent, tradeLevel });
  }

  snapshot(day: number, tradeLevel: number): EconomySnapshot {
    return {
      balance: this.balance(),
      currency: EMBER_CURRENCY,
      ledger: this.ledger(50),
      day_totals: this.dayTotals(day),
      echo: this.echoStatus(day, tradeLevel),
    };
  }

  private applyEntry(
    db: SqlDb,
    input: {
      ts: string;
      day: number;
      kind: EconomyLedgerKind;
      item_slug: string | null;
      quantity: number;
      unit_price: number;
      amount: number;
      counterparty?: string;
      note?: string | null;
    },
  ): EconomyLedgerEntry | null {
    this.ensureAccount(db);
    const current = this.balance();
    const next = current + Math.floor(input.amount);
    if (next < 0) return null;
    db.prepare("UPDATE economy_account SET balance = ?, updated_at = ? WHERE id = 1").run(next, input.ts);
    const result = db
      .prepare(
        `INSERT INTO economy_ledger
          (ts, day, kind, item_slug, quantity, unit_price, amount, balance_after, counterparty, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.ts,
        Math.max(1, Math.floor(input.day)),
        input.kind,
        input.item_slug,
        Math.max(1, Math.floor(input.quantity)),
        Math.max(0, Math.floor(input.unit_price)),
        Math.floor(input.amount),
        next,
        input.counterparty ?? "echo",
        input.note ?? null,
      );
    const row = asRow(db.prepare("SELECT * FROM economy_ledger WHERE id = ?").get(Number(result.lastInsertRowid ?? 0)));
    return row ? mapLedgerRow(row) : null;
  }

  /** Sum of all ledger rows; must equal the balance (used by tests and health checks). */
  invariantOk(): boolean {
    const entries = this.ledger(1_000_000);
    return ledgerBalance(entries) === this.balance();
  }

  private catalogRow(slug: string): Row | null {
    const db = this.db();
    if (!db) return null;
    return asRow(db.prepare("SELECT * FROM item_catalog WHERE slug = ?").get(slug));
  }

  private baseValueFor(slug: string): number {
    const row = this.catalogRow(slug);
    return Math.max(1, Math.floor(num(row?.base_value, 1)));
  }

  private materialCostFor(recipeInputs: Array<{ slug: string; qty: number }>): number {
    return recipeInputs.reduce((sum, entry) => sum + this.baseValueFor(entry.slug) * Math.max(1, Math.floor(entry.qty)), 0);
  }

  /** Material cost and craft duration for an item, from smith/rune recipes or alchemy_recipes. */
  pricingRecipe(slug: string): { materialCost: number; durationSec: number } {
    const smith = this.recipes.find((r) => r.output_slug === slug || r.slug === slug);
    if (smith) {
      return { materialCost: this.materialCostFor(smith.inputs ?? []), durationSec: Math.max(1, smith.duration_sec) };
    }
    const rune = this.runes.find((r) => r.output_slug === slug || r.slug === slug);
    if (rune) {
      return { materialCost: this.materialCostFor(rune.inputs ?? []), durationSec: Math.max(1, rune.duration_sec) };
    }
    const db = this.db();
    if (db) {
      const recipe = asRow(
        db.prepare("SELECT * FROM alchemy_recipes WHERE result_item_slug = ? ORDER BY id ASC LIMIT 1").get(slug),
      );
      if (recipe) {
        const raw = parseJson<unknown>(recipe.ingredients_json, []);
        const ingredients = Array.isArray(raw)
          ? raw
              .filter((v): v is string => typeof v === "string")
              .map((s) => ({ slug: s, qty: 1 }))
          : [];
        return { materialCost: this.materialCostFor(ingredients), durationSec: 60 };
      }
    }
    return { materialCost: 0, durationSec: 60 };
  }

  private enchantTierFor(row: Row): number {
    const parsed = parseJson<unknown>(row.enchantments_json, []);
    const enchantments = parseEnchantments(parsed);
    return enchantments.reduce((max, e) => Math.max(max, e.tier), 0);
  }

  private isInDemand(slug: string, name: string): boolean {
    const db = this.db();
    if (!db) return false;
    const slugLike = `%${slug.toLowerCase()}%`;
    const nameLike = `%${name.toLowerCase()}%`;
    try {
      const wants = asRow(
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM maker_requests
             WHERE status = 'pending' AND (LOWER(title) LIKE ? OR LOWER(request_type) LIKE ? OR LOWER(first_experiment) LIKE ?)`,
          )
          .get(slugLike, nameLike, nameLike),
      );
      const bounties = asRow(
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM bounties
             WHERE status = 'open' AND (LOWER(title) LIKE ? OR LOWER(prompt_text) LIKE ?)`,
          )
          .get(slugLike, nameLike),
      );
      return num(wants?.c, 0) + num(bounties?.c, 0) > 0;
    } catch {
      return false;
    }
  }

  private sellableRow(slug: string): Row | null {
    const db = this.db();
    if (!db) return null;
    return asRow(
      db
        .prepare(
          `SELECT * FROM inventory_items
           WHERE item_slug = ? AND storage_slot = 'satchel' AND quantity > 0
             AND (equipped_slot IS NULL OR equipped_slot = '')
           ORDER BY id ASC LIMIT 1`,
        )
        .get(slug),
    );
  }

  sellItem(input: {
    item_slug: string;
    quantity?: number;
    day: number;
    nowIso: string;
    tradeLevel?: number;
  }): EconomyResult<SaleResult> {
    const db = this.db();
    if (!db) return { ok: false, error: "unknown_item", message: "The ledger is not available." };
    const slug = input.item_slug;
    const quantity = Math.max(1, Math.min(3, Math.floor(input.quantity ?? 1)));
    const catalog = this.catalogRow(slug);
    if (!catalog) return { ok: false, error: "unknown_item", message: `Unknown item: ${slug}` };
    const itemKind = str(catalog.item_kind, "misc");
    if (!SELLABLE_KINDS.has(itemKind)) {
      return { ok: false, error: "not_sellable", message: "Echo only buys crafted goods." };
    }
    const row = this.sellableRow(slug);
    if (!row) return { ok: false, error: "not_in_satchel", message: "That item is not in the satchel." };
    const have = Math.floor(num(row.quantity, 0));
    if (have < quantity) return { ok: false, error: "not_enough_items", message: "Not enough copies in the satchel." };
    const day = Math.max(1, Math.floor(input.day));
    const tradeLevel = input.tradeLevel ?? 1;
    const ledgerDay = this.ledgerForDay(day);
    const salesBefore = ledgerDay.filter((e) => e.kind === "sale").reduce((sum, e) => sum + e.quantity, 0);
    const spentBefore = ledgerDay.filter((e) => e.kind === "sale").reduce((sum, e) => sum + e.amount, 0);
    const maxSales = echoDailySalesLimit(tradeLevel);
    if (salesBefore + quantity > maxSales) {
      return { ok: false, error: "daily_sales_limit", message: "Echo has bought enough items from me today." };
    }
    const recipe = this.pricingRecipe(slug);
    const name = str(catalog.name, slug);
    const inDemand = this.isInDemand(slug, name);
    const soldTodayBase = ledgerDay
      .filter((e) => e.kind === "sale" && e.item_slug === slug)
      .reduce((sum, e) => sum + e.quantity, 0);
    const quality = str(row.quality, "common");
    const rarity = str(catalog.rarity, "common");
    const enchantTier = this.enchantTierFor(row);
    const craftFactor = craftFactorFor(itemKind);
    const payouts: Array<{ price: number; payout: number }> = [];
    for (let i = 0; i < quantity; i += 1) {
      payouts.push(
        computeEchoPayout({
          materialCost: recipe.materialCost,
          craftFactor,
          durationSec: recipe.durationSec,
          quality,
          rarity,
          enchantTier,
          inDemand,
          soldToday: soldTodayBase + i,
          tradeLevel,
        }),
      );
    }
    const totalPayout = payouts.reduce((sum, p) => sum + p.payout, 0);
    if (spentBefore + totalPayout > ECHO_DAILY_BUDGET) {
      return { ok: false, error: "daily_budget", message: "Echo's coin purse is empty for today." };
    }

    const ts = input.nowIso;
    let remaining = have;
    const rowId = Math.floor(num(row.id));
    const entries: EconomyLedgerEntry[] = [];
    let paid = 0;
    for (const p of payouts) {
      remaining -= 1;
      if (remaining <= 0) db.prepare("DELETE FROM inventory_items WHERE id = ?").run(rowId);
      else db.prepare("UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE id = ?").run(remaining, ts, rowId);
      const entry = this.applyEntry(db, {
        ts,
        day,
        kind: "sale",
        item_slug: slug,
        quantity: 1,
        unit_price: p.payout,
        amount: p.payout,
        counterparty: "echo",
        note: `Sold ${name} to Echo`,
      });
      if (!entry) return { ok: false, error: "daily_budget", message: "Echo cannot pay for that." };
      entries.push(entry);
      paid += p.payout;
    }

    let fee = 0;
    const paidFeeToday = ledgerDay.some((e) => e.kind === "fee" && e.note === "Night market stand fee");
    if (!paidFeeToday && this.balance() >= ECHO_DAILY_FEE) {
      const feeEntry = this.applyEntry(db, {
        ts,
        day,
        kind: "fee",
        item_slug: null,
        quantity: 1,
        unit_price: ECHO_DAILY_FEE,
        amount: -ECHO_DAILY_FEE,
        counterparty: "echo",
        note: "Night market stand fee",
      });
      if (feeEntry) {
        entries.push(feeEntry);
        fee = ECHO_DAILY_FEE;
      }
    }

    return {
      ok: true,
      item_slug: slug,
      quantity,
      unit_prices: payouts.map((p) => p.payout),
      payout: paid,
      fee,
      demand: inDemand,
      balance: this.balance(),
      entries,
      echo: this.echoStatus(day, tradeLevel),
    };
  }

  buyItem(input: {
    item_slug: string;
    quantity?: number;
    day: number;
    nowIso: string;
    tradeLevel?: number;
  }): EconomyResult<BuyResult> {
    const db = this.db();
    if (!db) return { ok: false, error: "unknown_item", message: "The ledger is not available." };
    const slug = input.item_slug;
    const quantityRaw = Math.floor(input.quantity ?? 1);
    if (quantityRaw < 1 || quantityRaw > 2) {
      return { ok: false, error: "invalid_quantity", message: "Echo sells at most two of a material at a time." };
    }
    const quantity = quantityRaw;
    const catalog = this.catalogRow(slug);
    if (!catalog) return { ok: false, error: "unknown_item", message: `Unknown item: ${slug}` };
    const category = str(catalog.category, "ingredient");
    if (str(catalog.item_kind, "misc") !== "material" || category !== "ingredient") {
      return { ok: false, error: "not_material", message: "Echo sells raw materials, not finished goods." };
    }
    const unitPrice = computeEchoBuyPrice(num(catalog.base_value, 1));
    const total = unitPrice * quantity;
    if (this.balance() < total) {
      return { ok: false, error: "insufficient_funds", message: "Not enough Embers." };
    }
    if (!this.inventory) return { ok: false, error: "insufficient_funds", message: "The satchel is not available." };
    const day = Math.max(1, Math.floor(input.day));
    const ts = input.nowIso;
    const added = this.inventory.addItem({
      slug,
      quantity,
      storage_slot: "satchel",
      source: "scavenged",
      source_note: `Bought from Echo: ${quantity} x ${str(catalog.name, slug)}`,
      day,
      nowIso: ts,
      enqueueAsset: true,
    });
    if (!added) return { ok: false, error: "not_material", message: "That item cannot be carried right now." };
    const entry = this.applyEntry(db, {
      ts,
      day,
      kind: "purchase",
      item_slug: slug,
      quantity,
      unit_price: unitPrice,
      amount: -total,
      counterparty: "echo",
      note: `Bought ${quantity} x ${str(catalog.name, slug)} from Echo`,
    });
    if (!entry) {
      this.inventory.removeQuantity(slug, quantity, "satchel");
      return { ok: false, error: "insufficient_funds", message: "Not enough Embers." };
    }
    const tradeLevel = input.tradeLevel ?? 1;
    return {
      ok: true,
      item_slug: slug,
      quantity,
      unit_price: unitPrice,
      total,
      balance: this.balance(),
      entries: [entry],
      echo: this.echoStatus(day, tradeLevel),
    };
  }

  /**
   * Pay for an order from Alder's spendable purse. The bank reserves part of the
   * balance as savings, so an order may never dip into those reserved Embers.
   * Records a normal purchase line in the ledger (balance and ledger stay in sync).
   */
  purchaseOrder(input: {
    item_slug: string;
    quantity: number;
    unit_price: number;
    day: number;
    nowIso: string;
    max_spendable?: number;
    label?: string;
  }): EconomyResult<{ ok: true; entry: EconomyLedgerEntry; balance: number; total: number }> {
    const db = this.db();
    if (!db) return { ok: false, error: "ledger_unavailable", message: "The ledger is not available." };
    const slug = input.item_slug.trim();
    const quantity = Math.floor(input.quantity);
    const unitPrice = Math.floor(input.unit_price);
    if (!slug) return { ok: false, error: "unknown_item", message: "Choose an item to order." };
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 10) {
      return { ok: false, error: "invalid_quantity", message: "Order between one and ten items at a time." };
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      return { ok: false, error: "invalid_quantity", message: "The order price must be positive." };
    }
    const total = unitPrice * quantity;
    if (input.max_spendable !== undefined && total > Math.max(0, Math.floor(input.max_spendable))) {
      return {
        ok: false,
        error: "insufficient_funds",
        message: "Not enough spendable Embers; part of the purse is set aside in savings.",
      };
    }
    if (this.balance() < total) {
      return { ok: false, error: "insufficient_funds", message: "Not enough Embers." };
    }
    const entry = this.applyEntry(db, {
      ts: input.nowIso,
      day: Math.max(1, Math.floor(input.day)),
      kind: "purchase",
      item_slug: slug,
      quantity,
      unit_price: unitPrice,
      amount: -total,
      counterparty: "bank",
      note: `Ordered ${quantity} x ${input.label?.trim() || slug} via The Ember Bank`,
    });
    if (!entry) return { ok: false, error: "insufficient_funds", message: "Not enough Embers." };
    return { ok: true, entry, balance: this.balance(), total };
  }

  /**
   * Credit a visitor purchase into Alder's purse (Alder's Winkel). The amount is
   * positive Embers and is recorded as a normal sale in the ledger, so the
   * ledger sum keeps matching the balance.
   */
  recordVisitorSale(input: {
    artifact_id: number;
    title: string;
    buyer_name: string;
    price: number;
    day: number;
    nowIso: string;
  }): EconomyResult<{ entry: EconomyLedgerEntry; balance: number }> {
    const db = this.db();
    if (!db) return { ok: false, error: "ledger_unavailable", message: "The ledger is not available." };
    const price = Math.floor(input.price);
    if (!Number.isFinite(price) || price <= 0) {
      return { ok: false, error: "invalid_quantity", message: "The print price must be positive." };
    }
    const title = input.title.replace(/\s+/g, " ").trim().slice(0, 120);
    const entry = this.applyEntry(db, {
      ts: input.nowIso,
      day: input.day,
      kind: "sale",
      item_slug: `print_${Math.floor(input.artifact_id)}`,
      quantity: 1,
      unit_price: price,
      amount: price,
      counterparty: input.buyer_name,
      note: `Sold print #${Math.floor(input.artifact_id)} "${title}" to ${input.buyer_name}`,
    });
    if (!entry) return { ok: false, error: "ledger_unavailable", message: "The sale could not be booked." };
    return { entry, balance: this.balance() };
  }

  /** Open wants/bounties raising the price for an item (exposed for tests and UI). */
  isDemanded(slug: string): boolean {
    const catalog = this.catalogRow(slug);
    return this.isInDemand(slug, str(catalog?.name, slug));
  }
}
