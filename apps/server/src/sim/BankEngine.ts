import { computeEchoBuyPrice } from "@alders-hollow/shared";
import type { BankConfig } from "../config";
import type { WorldStore } from "../contracts";
import type { EconomyEngine } from "./EconomyEngine";
import type { InventoryEngine } from "./v21/InventoryEngine";
import { asRow, asRows, num, rawDb, str, type Row, type SqlDb } from "./v21/db";

export type BankErrorCode =
  | "invalid_amount"
  | "invalid_goal"
  | "insufficient_spendable"
  | "insufficient_savings"
  | "unknown_item"
  | "unavailable"
  | "ledger_unavailable";

export type BankResult<T> = T | { ok: false; error: BankErrorCode; message: string };

export interface BankGoal {
  id: string;
  title: string;
  why: string;
  target_embers: number;
  savings: number;
  remaining: number;
  progress: number;
  reached: boolean;
}

export interface BankLedgerEntry {
  id: number;
  ts: string;
  day: number;
  kind: "deposit" | "withdraw" | "goal" | "order";
  amount: number;
  savings_after: number;
  note: string | null;
}

export interface BankOrder {
  id: number;
  ts: string;
  day: number;
  item_slug: string;
  item_name: string | null;
  quantity: number;
  unit_price: number;
  total: number;
  status: "placed";
}

export interface BankSnapshot {
  name: string;
  tagline: string;
  currency: "ember";
  total: number;
  savings: number;
  spendable: number;
  goal: BankGoal;
  ledger: BankLedgerEntry[];
  orders: BankOrder[];
}

interface AccountRow {
  savings: number;
  goal_id: string;
  goal_title: string;
  goal_why: string;
  goal_target: number;
}

const BANK_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS bank_account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  savings INTEGER NOT NULL DEFAULT 0,
  goal_id TEXT NOT NULL DEFAULT 'brass_spyglass',
  goal_title TEXT NOT NULL DEFAULT 'A brass spyglass for The Roost',
  goal_why TEXT NOT NULL DEFAULT '',
  goal_target INTEGER NOT NULL DEFAULT 500,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bank_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  day INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('deposit','withdraw','goal','order')),
  amount INTEGER NOT NULL DEFAULT 0,
  savings_after INTEGER NOT NULL DEFAULT 0,
  note TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_bank_ledger_created ON bank_ledger(id);
CREATE TABLE IF NOT EXISTS bank_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  day INTEGER NOT NULL,
  item_slug TEXT NOT NULL,
  item_name TEXT NULL,
  quantity INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('placed'))
);
`;

function mapLedgerRow(row: Row): BankLedgerEntry {
  const kind = str(row.kind, "deposit");
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    ts: str(row.ts, new Date(0).toISOString()),
    day: Math.max(1, Math.floor(num(row.day, 1))),
    kind: kind === "withdraw" || kind === "goal" || kind === "order" ? kind : "deposit",
    amount: Math.floor(num(row.amount, 0)),
    savings_after: Math.max(0, Math.floor(num(row.savings_after, 0))),
    note: row.note === null || row.note === undefined ? null : str(row.note),
  };
}

function mapOrderRow(row: Row): BankOrder {
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    ts: str(row.ts, new Date(0).toISOString()),
    day: Math.max(1, Math.floor(num(row.day, 1))),
    item_slug: str(row.item_slug, ""),
    item_name: row.item_name === null || row.item_name === undefined ? null : str(row.item_name),
    quantity: Math.max(1, Math.floor(num(row.quantity, 1))),
    unit_price: Math.max(0, Math.floor(num(row.unit_price, 0))),
    total: Math.max(0, Math.floor(num(row.total, 0))),
    status: "placed",
  };
}

/**
 * The Ember Bank: keeps an earmarked savings part of Alder's existing Ember
 * balance and a bank ledger of every deposit, withdrawal, goal change and
 * order. Savings stay inside economy_account, so the Ember ledger invariant is
 * unchanged; spendable = total - savings.
 */
export class BankEngine {
  private readonly store: WorldStore;
  private readonly economy: EconomyEngine;
  private readonly config: BankConfig;
  private readonly inventory: InventoryEngine | null;
  private schemaReadyFor: SqlDb | null = null;

  constructor(store: WorldStore, economy: EconomyEngine, config: BankConfig, inventory?: InventoryEngine) {
    this.store = store;
    this.economy = economy;
    this.config = config;
    this.inventory = inventory ?? null;
  }

  private db(): SqlDb | null {
    const db = rawDb(this.store);
    if (!db) return null;
    if (this.schemaReadyFor !== db) {
      db.exec(BANK_SCHEMA_SQL);
      this.schemaReadyFor = db;
    }
    return db;
  }

  private ensureAccount(db: SqlDb, nowIso: string): void {
    db.prepare(
      `INSERT OR IGNORE INTO bank_account
        (id, savings, goal_id, goal_title, goal_why, goal_target, updated_at)
       VALUES (1, 0, ?, ?, ?, ?, ?)`,
    ).run(
      this.config.default_goal.id,
      this.config.default_goal.title,
      this.config.default_goal.why,
      Math.max(1, Math.floor(this.config.default_goal.target_embers)),
      nowIso,
    );
  }

  private readAccount(db: SqlDb, nowIso: string): AccountRow {
    this.ensureAccount(db, nowIso);
    const row = asRow(db.prepare("SELECT * FROM bank_account WHERE id = 1").get());
    return {
      savings: Math.max(0, Math.floor(num(row?.savings, 0))),
      goal_id: str(row?.goal_id, this.config.default_goal.id),
      goal_title: str(row?.goal_title, this.config.default_goal.title),
      goal_why: str(row?.goal_why, this.config.default_goal.why),
      goal_target: Math.max(1, Math.floor(num(row?.goal_target, this.config.default_goal.target_embers))),
    };
  }

  private goalFrom(account: AccountRow): BankGoal {
    const target = Math.max(1, account.goal_target);
    const savings = Math.min(account.savings, this.economy.balance());
    const remaining = Math.max(0, target - savings);
    const progress = Math.round(Math.min(1, savings / target) * 10_000) / 10_000;
    return {
      id: account.goal_id,
      title: account.goal_title,
      why: account.goal_why,
      target_embers: target,
      savings,
      remaining,
      progress,
      reached: savings >= target,
    };
  }

  private writeLedger(
    db: SqlDb,
    input: { ts: string; day: number; kind: BankLedgerEntry["kind"]; amount: number; savingsAfter: number; note?: string | null },
  ): BankLedgerEntry | null {
    const result = db
      .prepare(
        "INSERT INTO bank_ledger (ts, day, kind, amount, savings_after, note) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        input.ts,
        Math.max(1, Math.floor(input.day)),
        input.kind,
        Math.floor(input.amount),
        Math.max(0, Math.floor(input.savingsAfter)),
        input.note ?? null,
      );
    const row = asRow(db.prepare("SELECT * FROM bank_ledger WHERE id = ?").get(Number(result.lastInsertRowid ?? 0)));
    return row ? mapLedgerRow(row) : null;
  }

  private recentLedger(db: SqlDb): BankLedgerEntry[] {
    const limit = Math.max(1, Math.floor(this.config.max_recent_ledger));
    return asRows(db.prepare("SELECT * FROM bank_ledger ORDER BY id DESC LIMIT ?").all(limit)).map(mapLedgerRow);
  }

  private orders(db: SqlDb): BankOrder[] {
    return asRows(db.prepare("SELECT * FROM bank_orders ORDER BY id DESC LIMIT 20").all()).map(mapOrderRow);
  }

  goal(): BankGoal {
    const db = this.db();
    if (!db) {
      const target = Math.max(1, Math.floor(this.config.default_goal.target_embers));
      return {
        id: this.config.default_goal.id,
        title: this.config.default_goal.title,
        why: this.config.default_goal.why,
        target_embers: target,
        savings: 0,
        remaining: target,
        progress: 0,
        reached: false,
      };
    }
    return this.goalFrom(this.readAccount(db, new Date(0).toISOString()));
  }

  checkBalance(nowIso = new Date().toISOString()): BankSnapshot {
    const total = this.economy.balance();
    const db = this.db();
    if (!db) {
      return {
        name: this.config.name,
        tagline: this.config.tagline,
        currency: "ember",
        total,
        savings: 0,
        spendable: total,
        goal: { ...this.goal(), savings: 0, remaining: this.goal().target_embers, progress: 0, reached: false },
        ledger: [],
        orders: [],
      };
    }
    const account = this.readAccount(db, nowIso);
    const savings = Math.min(account.savings, total);
    const goal = this.goalFrom({ ...account, savings });
    return {
      name: this.config.name,
      tagline: this.config.tagline,
      currency: "ember",
      total,
      savings,
      spendable: Math.max(0, total - savings),
      goal,
      ledger: this.recentLedger(db),
      orders: this.orders(db),
    };
  }

  deposit(input: { amount?: number; day: number; nowIso: string }): BankResult<BankSnapshot> {
    const db = this.db();
    if (!db) return { ok: false, error: "ledger_unavailable", message: "The bank vault is not available." };
    const amount = Math.floor(input.amount ?? this.config.default_deposit);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, error: "invalid_amount", message: "A deposit must be a positive whole number of Embers." };
    }
    const total = this.economy.balance();
    const account = this.readAccount(db, input.nowIso);
    const savings = Math.min(account.savings, total);
    const spendable = Math.max(0, total - savings);
    if (amount > spendable) {
      return {
        ok: false,
        error: "insufficient_spendable",
        message: `Only ${spendable} spendable Embers are available; ${savings} Embers are already set aside.`,
      };
    }
    const next = savings + amount;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE bank_account SET savings = ?, updated_at = ? WHERE id = 1").run(next, input.nowIso);
      this.writeLedger(db, {
        ts: input.nowIso,
        day: input.day,
        kind: "deposit",
        amount,
        savingsAfter: next,
        note: `Set aside ${amount} Embers in the vault`,
      });
      db.exec("COMMIT");
    } catch {
      try {
        db.exec("ROLLBACK");
      } catch {
        // transaction already closed
      }
      return { ok: false, error: "unavailable", message: "The deposit could not be booked." };
    }
    return this.checkBalance(input.nowIso);
  }

  withdraw(input: { amount?: number; day: number; nowIso: string }): BankResult<BankSnapshot> {
    const db = this.db();
    if (!db) return { ok: false, error: "ledger_unavailable", message: "The bank vault is not available." };
    const amount = Math.floor(input.amount ?? this.config.default_deposit);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, error: "invalid_amount", message: "A withdrawal must be a positive whole number of Embers." };
    }
    const total = this.economy.balance();
    const account = this.readAccount(db, input.nowIso);
    const savings = Math.min(account.savings, total);
    if (amount > savings) {
      return { ok: false, error: "insufficient_savings", message: `Only ${savings} Embers are set aside in savings.` };
    }
    const next = savings - amount;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE bank_account SET savings = ?, updated_at = ? WHERE id = 1").run(next, input.nowIso);
      this.writeLedger(db, {
        ts: input.nowIso,
        day: input.day,
        kind: "withdraw",
        amount: -amount,
        savingsAfter: next,
        note: `Took ${amount} Embers back into the spendable purse`,
      });
      db.exec("COMMIT");
    } catch {
      try {
        db.exec("ROLLBACK");
      } catch {
        // transaction already closed
      }
      return { ok: false, error: "unavailable", message: "The withdrawal could not be booked." };
    }
    return this.checkBalance(input.nowIso);
  }

  setSavingsGoal(input: { title?: string; target_embers?: number; why?: string; day: number; nowIso: string }): BankResult<BankSnapshot> {
    const db = this.db();
    if (!db) return { ok: false, error: "ledger_unavailable", message: "The bank ledger is not available." };
    const title = (input.title ?? this.config.default_goal.title).replace(/\s+/g, " ").trim().slice(0, 80);
    const why = (input.why ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    const target = input.target_embers === undefined ? this.config.default_goal.target_embers : Math.floor(input.target_embers);
    if (title.length < 3) {
      return { ok: false, error: "invalid_goal", message: "Give the savings goal a short title." };
    }
    if (!Number.isFinite(target) || target < 1 || target > 1_000_000) {
      return { ok: false, error: "invalid_goal", message: "A savings goal must be between 1 and 1,000,000 Embers." };
    }
    const account = this.readAccount(db, input.nowIso);
    const savings = Math.min(account.savings, this.economy.balance());
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "UPDATE bank_account SET goal_id = ?, goal_title = ?, goal_why = ?, goal_target = ?, updated_at = ? WHERE id = 1",
      ).run("savings_goal", title, why, target, input.nowIso);
      this.writeLedger(db, {
        ts: input.nowIso,
        day: input.day,
        kind: "goal",
        amount: 0,
        savingsAfter: savings,
        note: `Savings goal set to "${title}" (${target} Embers)`,
      });
      db.exec("COMMIT");
    } catch {
      try {
        db.exec("ROLLBACK");
      } catch {
        // transaction already closed
      }
      return { ok: false, error: "unavailable", message: "The goal could not be saved." };
    }
    return this.checkBalance(input.nowIso);
  }

  /**
   * Place a small order from the spendable purse (not from reserved savings).
   * No external payment or shipping is done; the order is recorded in bank_orders
   * and debited in the Ember ledger. Catalog items that can be carried are added
   * to the satchel.
   */
  placeOrder(input: { item_slug: string; quantity?: number; day: number; nowIso: string }): BankResult<{ order: BankOrder; balance: number; snapshot: BankSnapshot }> {
    const db = this.db();
    if (!db) return { ok: false, error: "ledger_unavailable", message: "The bank ledger is not available." };
    const slug = input.item_slug.trim();
    const quantity = Math.max(1, Math.min(10, Math.floor(input.quantity ?? 1)));
    if (!slug) return { ok: false, error: "unknown_item", message: "Choose an item to order." };
    const catalog = this.inventory?.getCatalogItem(slug) ?? null;
    if (!catalog) return { ok: false, error: "unknown_item", message: `That item is not in the Hollow's catalog: ${slug}.` };
    const baseValue = Math.max(1, Math.floor((catalog as unknown as { base_value?: number }).base_value ?? 1));
    const unitPrice = computeEchoBuyPrice(baseValue);
    const total = unitPrice * quantity;
    const snapshot = this.checkBalance(input.nowIso);
    if (total > snapshot.spendable) {
      return {
        ok: false,
        error: "insufficient_spendable",
        message: `The order costs ${total} Embers, but only ${snapshot.spendable} Embers are spendable.`,
      };
    }
    const paid = this.economy.purchaseOrder({
      item_slug: slug,
      quantity,
      unit_price: unitPrice,
      day: input.day,
      nowIso: input.nowIso,
      max_spendable: snapshot.spendable,
      label: catalog.name,
    });
    if ("error" in paid) {
      return {
        ok: false,
        error: paid.error === "unknown_item" ? "unknown_item" : "insufficient_spendable",
        message: paid.message,
      };
    }
    const itemName = catalog.name ?? slug;
    const result = db
      .prepare(
        "INSERT INTO bank_orders (ts, day, item_slug, item_name, quantity, unit_price, total, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'placed')",
      )
      .run(input.nowIso, Math.max(1, Math.floor(input.day)), slug, itemName, quantity, unitPrice, total);
    const orderRow = asRow(db.prepare("SELECT * FROM bank_orders WHERE id = ?").get(Number(result.lastInsertRowid ?? 0)));
    const order: BankOrder = orderRow
      ? mapOrderRow(orderRow)
      : { id: 0, ts: input.nowIso, day: input.day, item_slug: slug, item_name: itemName, quantity, unit_price: unitPrice, total, status: "placed" };
    this.writeLedger(db, {
      ts: input.nowIso,
      day: input.day,
      kind: "order",
      amount: -total,
      savingsAfter: snapshot.savings,
      note: `Ordered ${quantity} x ${itemName} for ${total} Embers`,
    });
    if (this.inventory) {
      this.inventory.addItem({
        slug,
        quantity,
        storage_slot: "satchel",
        source: "scavenged",
        source_note: `Ordered through The Ember Bank: ${quantity} x ${itemName}`,
        day: input.day,
        nowIso: input.nowIso,
      });
    }
    return { order, balance: paid.balance, snapshot: this.checkBalance(input.nowIso) };
  }

  /** Run one of Alder's bank counter/vault actions and return the line he says. */
  applyAlderAction(
    action: string,
    input: { day: number; nowIso: string; params?: Record<string, unknown> },
  ): { ok: boolean; message: string; snapshot: BankSnapshot } | null {
    if (action !== "deposit" && action !== "check_balance" && action !== "set_savings_goal" && action !== "withdraw") return null;
    if (action === "check_balance") {
      const snap = this.checkBalance(input.nowIso);
      const message = `I have ${snap.total} Embers: ${snap.savings} set aside in the bank and ${snap.spendable} spendable. ${snap.goal.reached ? "My goal is reached." : `${snap.goal.remaining} to go for ${snap.goal.title}.`}`;
      return { ok: true, message, snapshot: snap };
    }
    if (action === "set_savings_goal") {
      const title = typeof input.params?.title === "string" ? input.params.title : undefined;
      const target = typeof input.params?.target_embers === "number" ? input.params.target_embers : undefined;
      const result = this.setSavingsGoal({ title, target_embers: target, day: input.day, nowIso: input.nowIso });
      if ("error" in result) return { ok: false, message: result.message, snapshot: this.checkBalance(input.nowIso) };
      return {
        ok: true,
        message: `My savings goal is now "${result.goal.title}" at ${result.goal.target_embers} Embers.`,
        snapshot: result,
      };
    }
    const amount = typeof input.params?.amount === "number" ? input.params.amount : undefined;
    const result =
      action === "withdraw"
        ? this.withdraw({ amount, day: input.day, nowIso: input.nowIso })
        : this.deposit({ amount, day: input.day, nowIso: input.nowIso });
    if ("error" in result) return { ok: false, message: result.message, snapshot: this.checkBalance(input.nowIso) };
    const message =
      action === "withdraw"
        ? `I took ${result.ledger[0]?.amount ? -result.ledger[0].amount : 0} Embers back from savings; ${result.savings} still set aside.`
        : `I set Embers aside in the bank; ${result.savings} saved and ${result.spendable} spendable.`;
    return { ok: true, message, snapshot: result };
  }
}
