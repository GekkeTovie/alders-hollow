import { WALL_ART_CAPACITY } from "@alders-hollow/shared";
import type {
  Bounty,
  BountyModerationStatus,
  BountyStatus,
  BountySubmission,
  BountyWithSubmissions,
  WantChannel,
  WantRecord,
  WantRequestType,
  WantStatus,
} from "@alders-hollow/shared";
import type { WorldStore } from "../../contracts";
import { asRow, asRows, nullableStr, num, rawDb, str, type Row, type SqlDb } from "./db";

/**
 * Database-access voor de v2.1 tabellen die niet bij de inventory horen:
 * Maker wants, bounties, offering likes, boundary_curiosity, wall slots,
 * vending events en companion gifts. Leest/schrijft via AppDatabase.raw.
 */
export class V21Repository {
  private readonly db: SqlDb | null;
  private readonly store: WorldStore;

  constructor(store: WorldStore) {
    this.store = store;
    this.db = rawDb(store);
  }

  get available(): boolean {
    return this.db !== null;
  }

  /* -------------------------------- Wants ---------------------------------- */

  private mapWant(row: Row): WantRecord {
    return {
      id: Math.max(1, Math.floor(num(row.id, 1))),
      request_type: (str(row.request_type, "something_else") as WantRequestType) || "something_else",
      title: str(row.title),
      channel: (str(row.channel, "bounty_board") as WantChannel) || "bounty_board",
      reason_boredom: str(row.reason_boredom),
      first_experiment: str(row.first_experiment),
      world_fit: str(row.world_fit),
      status: (str(row.status, "pending") as WantStatus) || "pending",
      maker_note: str(row.maker_note),
      escalation_level: Math.max(0, Math.floor(num(row.escalation_level))),
      created_day: Math.max(1, Math.floor(num(row.created_day, 1))),
      created_at: str(row.created_at) || new Date(0).toISOString(),
      resolved_at: nullableStr(row.resolved_at),
    };
  }

  listMakerRequests(limit = 50): WantRecord[] {
    if (!this.db) return [];
    const rows = asRows(
      this.db.prepare("SELECT * FROM maker_requests ORDER BY created_at DESC, id DESC LIMIT ?").all(limit),
    );
    return rows.map((row) => this.mapWant(row));
  }

  getMakerRequest(id: number): WantRecord | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM maker_requests WHERE id = ?").get(id));
    return row ? this.mapWant(row) : null;
  }

  updateMakerRequest(
    id: number,
    status: "granted" | "declined",
    makerNote: string,
    nowIso: string,
  ): WantRecord | null {
    if (!this.db) return null;
    const result = this.db
      .prepare("UPDATE maker_requests SET status = ?, maker_note = ?, resolved_at = ? WHERE id = ?")
      .run(status, makerNote, nowIso, id);
    if (result.changes === 0) return null;
    return this.getMakerRequest(id);
  }

  lastWantDay(): number {
    if (!this.db) return 0;
    const row = asRow(this.db.prepare("SELECT COALESCE(MAX(created_day), 0) AS d FROM maker_requests").get());
    return row ? Math.floor(num(row.d)) : 0;
  }

  /* ------------------------------- Bounties -------------------------------- */

  private mapSubmission(row: Row): BountySubmission {
    return {
      id: Math.max(1, Math.floor(num(row.id, 1))),
      bounty_id: Math.max(1, Math.floor(num(row.bounty_id, 1))),
      visitor_name: str(row.visitor_name),
      image_url: str(row.image_url),
      caption: str(row.caption),
      moderation_status: (str(row.moderation_status, "pending") as BountyModerationStatus) || "pending",
      alder_reaction: nullableStr(row.alder_reaction),
      created_at: str(row.created_at) || new Date(0).toISOString(),
    };
  }

  private mapBounty(row: Row): Bounty {
    return {
      id: Math.max(1, Math.floor(num(row.id, 1))),
      title: str(row.title),
      prompt_text: str(row.prompt_text),
      status: (str(row.status, "open") as BountyStatus) || "open",
      created_day: Math.max(1, Math.floor(num(row.created_day, 1))),
      is_example: num(row.is_example, 0) === 1,
    };
  }

  listBounties(): BountyWithSubmissions[] {
    if (!this.db) return [];
    const rows = asRows(this.db.prepare("SELECT * FROM bounties ORDER BY id DESC").all());
    const out: BountyWithSubmissions[] = [];
    for (const row of rows) {
      const bounty = this.mapBounty(row);
      const submissions = asRows(
        this.db.prepare("SELECT * FROM bounty_submissions WHERE bounty_id = ? ORDER BY id ASC").all(bounty.id),
      ).map((r) => this.mapSubmission(r));
      out.push({
        ...bounty,
        submission_count: submissions.length,
        approved_submissions: submissions.filter((s) => s.moderation_status === "approved"),
      });
    }
    return out;
  }

  getBounty(id: number): Bounty | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM bounties WHERE id = ?").get(id));
    return row ? this.mapBounty(row) : null;
  }

  createBountySubmission(
    bountyId: number,
    input: { visitor_name: string; image_url: string; caption: string },
    nowIso: string,
  ): BountySubmission | null {
    if (!this.db) return null;
    const result = this.db
      .prepare(
        `INSERT INTO bounty_submissions
          (bounty_id, visitor_name, image_url, caption, moderation_status, alder_reaction, created_at)
         VALUES (?, ?, ?, ?, 'pending', NULL, ?)`,
      )
      .run(bountyId, input.visitor_name, input.image_url, input.caption, nowIso);
    const row = asRow(
      this.db.prepare("SELECT * FROM bounty_submissions WHERE id = ?").get(Number(result.lastInsertRowid ?? 0)),
    );
    return row ? this.mapSubmission(row) : null;
  }

  /* ------------------------- Shrine offering likes -------------------------- */

  incrementOfferingLike(id: number): number | null {
    if (!this.db) return null;
    const exists = asRow(this.db.prepare("SELECT id FROM shrine_offerings WHERE id = ?").get(id));
    if (!exists) return null;
    this.db.prepare("UPDATE shrine_offerings SET like_count = COALESCE(like_count, 0) + 1 WHERE id = ?").run(id);
    const row = asRow(this.db.prepare("SELECT like_count FROM shrine_offerings WHERE id = ?").get(id));
    return row ? Math.max(0, Math.floor(num(row.like_count))) : null;
  }

  /* --------------------------- Agent state extras --------------------------- */

  getBoundaryCuriosity(): number {
    if (!this.db) return 0;
    const row = asRow(this.db.prepare("SELECT boundary_curiosity FROM agent_state WHERE id = 1").get());
    return row ? Math.max(0, num(row.boundary_curiosity)) : 0;
  }

  addBoundaryCuriosity(delta = 1): number {
    if (!this.db) return 0;
    const row = asRow(this.db.prepare("SELECT id FROM agent_state WHERE id = 1").get());
    if (row) {
      this.db
        .prepare("UPDATE agent_state SET boundary_curiosity = COALESCE(boundary_curiosity, 0) + ? WHERE id = 1")
        .run(delta);
    }
    return this.getBoundaryCuriosity();
  }

  setAgentRoom(roomId: string | null): void {
    if (!this.db) return;
    const row = asRow(this.db.prepare("SELECT id FROM agent_state WHERE id = 1").get());
    if (row) this.db.prepare("UPDATE agent_state SET current_room = ? WHERE id = 1").run(roomId);
  }

  /* -------------------------------- Wall art -------------------------------- */

  assignWallSlot(artifactId: number): { wall_slot: number | null; archived_to_ruins: boolean } {
    if (!this.db) return { wall_slot: null, archived_to_ruins: false };
    const current = asRow(this.db.prepare("SELECT wall_slot FROM artifacts WHERE id = ?").get(artifactId));
    if (current && current.wall_slot !== null && current.wall_slot !== undefined) {
      return { wall_slot: Math.floor(num(current.wall_slot)), archived_to_ruins: false };
    }
    const used = new Set(
      asRows(this.db.prepare("SELECT wall_slot FROM artifacts WHERE wall_slot IS NOT NULL").all()).map((row) =>
        Math.floor(num(row.wall_slot)),
      ),
    );
    let slot: number | null = null;
    for (let i = 1; i <= WALL_ART_CAPACITY; i += 1) {
      if (!used.has(i)) {
        slot = i;
        break;
      }
    }
    if (slot === null) return { wall_slot: null, archived_to_ruins: true };
    this.db.prepare("UPDATE artifacts SET wall_slot = ? WHERE id = ? AND wall_slot IS NULL").run(slot, artifactId);
    return { wall_slot: slot, archived_to_ruins: false };
  }

  /* -------------------------------- Vending --------------------------------- */

  recordVendingEvent(input: {
    item_key: string;
    buyer_type: "alder" | "visitor";
    buyer_name: string | null;
    stuck: boolean;
    shaken_count?: number;
    resolved?: boolean;
    nowIso: string;
  }): number | null {
    if (!this.db) return null;
    const result = this.db
      .prepare(
        `INSERT INTO vending_events (item_key, buyer_type, buyer_name, stuck, shaken_count, resolved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.item_key,
        input.buyer_type,
        input.buyer_name,
        input.stuck ? 1 : 0,
        Math.max(0, Math.floor(input.shaken_count ?? 0)),
        input.resolved ? 1 : 0,
        input.nowIso,
      );
    return Number(result.lastInsertRowid ?? 0) || null;
  }

  latestStuckAlderVendingEvent(): { id: number; item_key: string; shaken_count: number } | null {
    if (!this.db) return null;
    const row = asRow(
      this.db
        .prepare(
          "SELECT * FROM vending_events WHERE buyer_type = 'alder' AND stuck = 1 AND resolved = 0 ORDER BY id DESC LIMIT 1",
        )
        .get(),
    );
    if (!row) return null;
    return {
      id: Math.floor(num(row.id)),
      item_key: str(row.item_key),
      shaken_count: Math.floor(num(row.shaken_count)),
    };
  }

  shakeVendingEvent(id: number): number {
    if (!this.db) return 0;
    this.db.prepare("UPDATE vending_events SET shaken_count = shaken_count + 1 WHERE id = ?").run(id);
    const row = asRow(this.db.prepare("SELECT shaken_count FROM vending_events WHERE id = ?").get(id));
    return row ? Math.floor(num(row.shaken_count)) : 0;
  }

  /* ----------------------------- Companion gifts ---------------------------- */

  recordCompanionGift(input: {
    item_name: string;
    found_location: string;
    gifted_at: string;
    alder_reaction?: string | null;
  }): number | null {
    if (!this.db) return null;
    const result = this.db
      .prepare("INSERT INTO companion_gifts (item_name, found_location, gifted_at, alder_reaction) VALUES (?, ?, ?, ?)")
      .run(input.item_name, input.found_location, input.gifted_at, input.alder_reaction ?? null);
    return Number(result.lastInsertRowid ?? 0) || null;
  }

  /* --------------------------------- KV ------------------------------------- */

  getKv(key: string): string | null {
    return this.store.getKv(key);
  }

  setKv(key: string, value: string): void {
    this.store.setKv(key, value);
  }
}
