import type { ArtifactRecord, PurseGoal, PurseSnapshot, ShopItem, ShopRecentSale } from "@alders-hollow/shared";
import type { WinkelConfig } from "../config";
import type { WorldStore } from "../contracts";
import type { EconomyEngine } from "./EconomyEngine";
import { asRows, num, rawDb, str, type Row, type SqlDb } from "./v21/db";

export type WinkelErrorCode = "not_found" | "sold_out" | "ledger_unavailable";

export type WinkelResult<T> = T | { ok: false; error: WinkelErrorCode; message: string };

interface SaleRow {
  artifact_id: number;
  buyer_name: string;
  price: number;
  world_day: number;
  sold_at: string;
}

function mapSaleRow(row: Row): SaleRow {
  return {
    artifact_id: Math.max(1, Math.floor(num(row.artifact_id, 1))),
    buyer_name: str(row.buyer_name, ""),
    price: Math.max(0, Math.floor(num(row.price, 0))),
    world_day: Math.max(1, Math.floor(num(row.world_day, 1))),
    sold_at: str(row.sold_at, new Date(0).toISOString()),
  };
}

/**
 * Alder's Winkel: one-of-one prenten van tekeningen voor Embers, en de beurs
 * die spaart voor een koperen sterrenkijker. Verkopen staan in winkel_sales en
 * worden als gewone verkoopregel in het Ember-grootboek geboekt.
 */
export class WinkelEngine {
  private readonly store: WorldStore;
  private readonly economy: EconomyEngine;
  private readonly config: WinkelConfig;

  constructor(store: WorldStore, economy: EconomyEngine, config: WinkelConfig) {
    this.store = store;
    this.economy = economy;
    this.config = config;
  }

  private db(): SqlDb | null {
    return rawDb(this.store);
  }

  private sales(): SaleRow[] {
    const db = this.db();
    if (!db) return [];
    try {
      const rows = asRows(db.prepare("SELECT * FROM winkel_sales ORDER BY id DESC").all());
      return rows.map(mapSaleRow);
    } catch {
      return [];
    }
  }

  private price(): number {
    return Math.max(1, Math.floor(this.config.price));
  }

  private offered(artifact: ArtifactRecord): boolean {
    const kinds = this.config.offered_kinds.length > 0 ? this.config.offered_kinds : ["drawing"];
    return kinds.includes(artifact.kind);
  }

  goal(): PurseGoal {
    const balance = this.economy.balance();
    const target = Math.max(1, Math.floor(this.config.goal.target_embers));
    const saved = Math.min(balance, target);
    const remaining = Math.max(0, target - balance);
    const progress = Math.round(Math.min(1, balance / target) * 10_000) / 10_000;
    return {
      id: this.config.goal.id,
      title: this.config.goal.title,
      why: this.config.goal.why,
      target_embers: target,
      balance,
      saved,
      remaining,
      progress,
      reached: balance >= target,
    };
  }

  purse(): PurseSnapshot {
    const goal = this.goal();
    return { currency: "ember", balance: goal.balance, goal };
  }

  recentSales(limit = this.config.recent_sales): ShopRecentSale[] {
    const max = Math.max(1, Math.floor(limit));
    return this.sales()
      .slice(0, max)
      .map((sale) => {
        const artifact = this.store.getArtifact(sale.artifact_id);
        return {
          artifact_id: sale.artifact_id,
          title: artifact?.title ?? `Print #${sale.artifact_id}`,
          buyer_name: sale.buyer_name,
          price: sale.price,
          world_day: sale.world_day,
          sold_at: sale.sold_at,
        };
      });
  }

  shop(): {
    name: string;
    tagline: string;
    currency: "ember";
    goal: PurseGoal;
    items: ShopItem[];
    available_count: number;
    sold_count: number;
    recent_sales: ShopRecentSale[];
  } {
    const maxItems = Math.max(1, Math.floor(this.config.max_items));
    const sales = this.sales();
    const saleByArtifact = new Map(sales.map((sale) => [sale.artifact_id, sale]));
    const offeredKinds = this.config.offered_kinds.length > 0 ? this.config.offered_kinds : ["drawing"];
    const artifacts = offeredKinds
      .flatMap((kind) => this.store.listArtifacts({ kind: kind as ArtifactRecord["kind"], limit: maxItems }))
      .sort((a, b) => b.id - a.id)
      .slice(0, maxItems);
    const price = this.price();
    const items: ShopItem[] = artifacts.map((artifact) => {
      const sale = saleByArtifact.get(artifact.id);
      return {
        artifact_id: artifact.id,
        title: artifact.title,
        kind: "drawing",
        created_day: artifact.world_day,
        created_at: artifact.created_at,
        price: sale?.price ?? price,
        status: sale ? "sold" : "available",
        claimed_by: sale?.buyer_name ?? null,
        claimed_at: sale?.sold_at ?? null,
        sold_day: sale?.world_day ?? null,
        content: artifact.content,
      };
    });
    return {
      name: this.config.name,
      tagline: this.config.tagline,
      currency: "ember",
      goal: this.goal(),
      items,
      available_count: items.filter((item) => item.status === "available").length,
      sold_count: sales.length,
      recent_sales: this.recentSales(),
    };
  }

  /** Claim one one-of-one print for a visitor. Books the Embers and marks the print gone. */
  claim(input: {
    artifact_id: number;
    visitor_name: string;
    nowIso: string;
    day: number;
  }): WinkelResult<{ sale: ShopRecentSale; purse: PurseSnapshot }> {
    const db = this.db();
    const artifactId = Math.floor(input.artifact_id);
    const artifact = this.store.getArtifact(artifactId);
    if (!artifact) return { ok: false, error: "not_found", message: "That print is not in the shop." };
    if (!this.offered(artifact)) {
      return { ok: false, error: "not_found", message: "That creation is not offered as a print." };
    }
    if (!db) return { ok: false, error: "ledger_unavailable", message: "The till is not available." };
    const existing = db.prepare("SELECT artifact_id FROM winkel_sales WHERE artifact_id = ?").get(artifactId);
    if (existing) return { ok: false, error: "sold_out", message: "This one-of-one print is already gone." };
    const price = this.price();
    const day = Math.max(1, Math.floor(input.day));
    const title = artifact.title;
    const buyer = input.visitor_name.trim();
    let sale: SaleRow | null = null;
    let booked = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      db.prepare(
        "INSERT INTO winkel_sales (artifact_id, buyer_name, price, world_day, sold_at) VALUES (?, ?, ?, ?, ?)",
      ).run(artifactId, buyer, price, day, input.nowIso);
      const ledger = this.economy.recordVisitorSale({
        artifact_id: artifactId,
        title,
        buyer_name: buyer,
        price,
        day,
        nowIso: input.nowIso,
      });
      if ("error" in ledger) {
        db.exec("ROLLBACK");
        return { ok: false, error: "ledger_unavailable", message: ledger.message };
      }
      const row = asRows(db.prepare("SELECT * FROM winkel_sales WHERE artifact_id = ?").all(artifactId))[0];
      if (row) sale = mapSaleRow(row);
      db.exec("COMMIT");
      booked = true;
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // transaction was already closed
      }
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|constraint/i.test(message)) {
        return { ok: false, error: "sold_out", message: "This one-of-one print is already gone." };
      }
      return { ok: false, error: "ledger_unavailable", message: "The sale could not be booked." };
    }
    if (!booked || !sale) return { ok: false, error: "ledger_unavailable", message: "The sale could not be booked." };
    return {
      sale: {
        artifact_id: artifactId,
        title,
        buyer_name: sale.buyer_name,
        price: sale.price,
        world_day: sale.world_day,
        sold_at: sale.sold_at,
      },
      purse: this.purse(),
    };
  }
}
