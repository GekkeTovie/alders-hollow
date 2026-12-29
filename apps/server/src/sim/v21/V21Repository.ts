import { WALL_ART_CAPACITY } from "@alders-hollow/shared";
import type {
  Bounty,
  BountyModerationStatus,
  BountyRewardRecord,
  BountyStatus,
  BountySubmission,
  BountyWithSubmissions,
  ResidentWantRecord,
  ResidentWantStatus,
  ResidentWantStep,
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
      review_note: str(row.review_note),
      reviewed_at: nullableStr(row.reviewed_at),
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
      reward_embers: Math.max(0, Math.floor(num(row.reward_embers, 0))),
      is_example: num(row.is_example, 0) === 1,
    };
  }

  private mapReward(row: Row): BountyRewardRecord {
    return {
      bounty_id: Math.max(1, Math.floor(num(row.bounty_id, 1))),
      submission_id: Math.max(1, Math.floor(num(row.submission_id, 1))),
      visitor_name: str(row.visitor_name),
      amount_embers: Math.max(0, Math.floor(num(row.amount_embers, 0))),
      paid_at: str(row.paid_at) || new Date(0).toISOString(),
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

  getBountyWithSubmissions(id: number): BountyWithSubmissions | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM bounties WHERE id = ?").get(id));
    if (!row) return null;
    const bounty = this.mapBounty(row);
    const submissions = asRows(
      this.db.prepare("SELECT * FROM bounty_submissions WHERE bounty_id = ? ORDER BY id ASC").all(bounty.id),
    ).map((r) => this.mapSubmission(r));
    return {
      ...bounty,
      submission_count: submissions.length,
      approved_submissions: submissions.filter((s) => s.moderation_status === "approved"),
    };
  }

  getBountySubmission(id: number): BountySubmission | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM bounty_submissions WHERE id = ?").get(id));
    return row ? this.mapSubmission(row) : null;
  }

  getBountyReward(bountyId: number): BountyRewardRecord | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM bounty_rewards WHERE bounty_id = ?").get(bountyId));
    return row ? this.mapReward(row) : null;
  }

  listBountyRewards(limit = 50): BountyRewardRecord[] {
    if (!this.db) return [];
    return asRows(this.db.prepare("SELECT * FROM bounty_rewards ORDER BY paid_at DESC, id DESC LIMIT ?").all(limit)).map(
      (row) => this.mapReward(row),
    );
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
          (bounty_id, visitor_name, image_url, caption, moderation_status, alder_reaction, review_note, reviewed_at, created_at)
         VALUES (?, ?, ?, ?, 'pending', NULL, '', NULL, ?)`,
      )
      .run(bountyId, input.visitor_name, input.image_url, input.caption, nowIso);
    const row = asRow(
      this.db.prepare("SELECT * FROM bounty_submissions WHERE id = ?").get(Number(result.lastInsertRowid ?? 0)),
    );
    return row ? this.mapSubmission(row) : null;
  }

  /**
   * Fair review: a rejected entry never pays and leaves the bounty open; the first approved
   * entry pays the reward once and fulfils the bounty. Closed/fulfilled bounties cannot be reviewed.
   */
  reviewBountySubmission(
    bountyId: number,
    input: { submission_id: number; decision: "approved" | "rejected"; note: string; alder_reaction?: string | null },
    nowIso: string,
  ):
    | { ok: true; bounty: BountyWithSubmissions; submission: BountySubmission; reward: BountyRewardRecord | null }
    | { ok: false; error: "not_found" | "submission_not_found" | "bounty_closed" | "already_reviewed"; message: string } {
    if (!this.db) return { ok: false, error: "not_found", message: "Bounty not found." };
    const bountyRow = asRow(this.db.prepare("SELECT * FROM bounties WHERE id = ?").get(bountyId));
    if (!bountyRow) return { ok: false, error: "not_found", message: "Bounty not found." };
    const bounty = this.mapBounty(bountyRow);
    const submissionRow = asRow(
      this.db.prepare("SELECT * FROM bounty_submissions WHERE id = ? AND bounty_id = ?").get(input.submission_id, bountyId),
    );
    if (!submissionRow) {
      return { ok: false, error: "submission_not_found", message: "Entry not found on this bounty." };
    }
    const submission = this.mapSubmission(submissionRow);
    if (submission.moderation_status !== "pending") {
      return { ok: false, error: "already_reviewed", message: "This entry has already been reviewed." };
    }
    if (bounty.status !== "open") {
      return { ok: false, error: "bounty_closed", message: "This bounty is no longer open for review." };
    }

    if (input.decision === "rejected") {
      const result = this.db
        .prepare(
          `UPDATE bounty_submissions
           SET moderation_status = 'rejected', alder_reaction = ?, review_note = ?, reviewed_at = ?
           WHERE id = ? AND moderation_status = 'pending'`,
        )
        .run(input.alder_reaction ?? null, input.note, nowIso, input.submission_id);
      if (result.changes === 0) {
        return { ok: false, error: "already_reviewed", message: "This entry has already been reviewed." };
      }
      return {
        ok: true,
        bounty: this.getBountyWithSubmissions(bountyId)!,
        submission: this.getBountySubmission(input.submission_id)!,
        reward: null,
      };
    }

    if (this.getBountyReward(bountyId)) {
      return { ok: false, error: "bounty_closed", message: "This bounty already paid its reward." };
    }
    const updatedSubmission = this.db
      .prepare(
        `UPDATE bounty_submissions
         SET moderation_status = 'approved', alder_reaction = ?, review_note = ?, reviewed_at = ?
         WHERE id = ? AND moderation_status = 'pending'`,
      )
      .run(input.alder_reaction ?? null, input.note, nowIso, input.submission_id);
    if (updatedSubmission.changes === 0) {
      return { ok: false, error: "already_reviewed", message: "This entry has already been reviewed." };
    }
    const fulfilled = this.db
      .prepare("UPDATE bounties SET status = 'fulfilled' WHERE id = ? AND status = 'open'")
      .run(bountyId);
    if (fulfilled.changes === 0) {
      this.db
        .prepare("UPDATE bounty_submissions SET moderation_status = 'pending', alder_reaction = NULL, review_note = '', reviewed_at = NULL WHERE id = ?")
        .run(input.submission_id);
      return { ok: false, error: "bounty_closed", message: "This bounty is no longer open for review." };
    }
    try {
      this.db
        .prepare(
          `INSERT INTO bounty_rewards (bounty_id, submission_id, visitor_name, amount_embers, paid_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(bountyId, input.submission_id, submission.visitor_name, bounty.reward_embers, nowIso);
    } catch {
      this.db.prepare("UPDATE bounties SET status = 'open' WHERE id = ?").run(bountyId);
      this.db
        .prepare("UPDATE bounty_submissions SET moderation_status = 'pending', alder_reaction = NULL, review_note = '', reviewed_at = NULL WHERE id = ?")
        .run(input.submission_id);
      return { ok: false, error: "bounty_closed", message: "This bounty already paid its reward." };
    }
    return {
      ok: true,
      bounty: this.getBountyWithSubmissions(bountyId)!,
      submission: this.getBountySubmission(input.submission_id)!,
      reward: this.getBountyReward(bountyId),
    };
  }

  /**
   * Close an open or fulfilled bounty; pending entries become rejected with a fair note and no
   * reward. Fulfilled bounties keep their existing bounty_rewards row as proof of payment.
   */
  closeBounty(
    bountyId: number,
    note: string,
    nowIso: string,
  ):
    | { ok: true; bounty: BountyWithSubmissions; rejected_entries: number }
    | { ok: false; error: "not_found" | "not_open"; message: string } {
    if (!this.db) return { ok: false, error: "not_found", message: "Bounty not found." };
    const bountyRow = asRow(this.db.prepare("SELECT * FROM bounties WHERE id = ?").get(bountyId));
    if (!bountyRow) return { ok: false, error: "not_found", message: "Bounty not found." };
    const bounty = this.mapBounty(bountyRow);
    if (bounty.status !== "open" && bounty.status !== "fulfilled") {
      return { ok: false, error: "not_open", message: "Only an open or fulfilled bounty can be closed." };
    }
    const reason = note || "The bounty closed before this entry was reviewed.";
    const rejected = this.db
      .prepare(
        `UPDATE bounty_submissions
         SET moderation_status = 'rejected', alder_reaction = NULL, review_note = ?, reviewed_at = ?
         WHERE bounty_id = ? AND moderation_status = 'pending'`,
      )
      .run(reason, nowIso, bountyId);
    this.db
      .prepare("UPDATE bounties SET status = 'closed' WHERE id = ? AND status IN ('open', 'fulfilled')")
      .run(bountyId);
    return {
      ok: true,
      bounty: this.getBountyWithSubmissions(bountyId)!,
      rejected_entries: Number(rejected.changes ?? 0),
    };
  }

  /* ----------------------------- Resident wants ---------------------------- */

  private mapResidentWant(row: Row): ResidentWantRecord {
    let plan: ResidentWantStep[] = [];
    try {
      const parsed = JSON.parse(str(row.plan_json, "[]")) as unknown;
      if (Array.isArray(parsed)) plan = parsed as ResidentWantStep[];
    } catch {
      plan = [];
    }
    return {
      id: Math.max(1, Math.floor(num(row.id, 1))),
      resident_id: str(row.resident_id),
      resident_name: str(row.resident_name),
      kind: (str(row.kind, "companion") as ResidentWantRecord["kind"]) || "companion",
      need_key: str(row.need_key, "curiosity") as ResidentWantRecord["need_key"],
      title: str(row.title),
      zone_id: nullableStr(row.zone_id),
      location_id: str(row.location_id),
      action_id: str(row.action_id),
      status: (str(row.status, "planned") as ResidentWantStatus) || "planned",
      plan,
      current_step: Math.max(0, Math.floor(num(row.current_step, 0))),
      progress_sec: Math.max(0, Number(row.progress_sec ?? 0)),
      created_day: Math.max(1, Math.floor(num(row.created_day, 1))),
      created_at: str(row.created_at) || new Date(0).toISOString(),
      updated_at: str(row.updated_at) || str(row.created_at) || new Date(0).toISOString(),
      resolved_at: nullableStr(row.resolved_at),
      reason: str(row.reason),
      reaction: str(row.reaction),
      speech: str(row.speech),
    };
  }

  createResidentWant(input: {
    resident_id: string;
    resident_name: string;
    kind: ResidentWantRecord["kind"];
    need_key: ResidentWantRecord["need_key"];
    title: string;
    zone_id: string | null;
    location_id: string;
    action_id: string;
    status: ResidentWantStatus;
    plan: ResidentWantStep[];
    created_day: number;
    created_at: string;
    speech: string;
  }): ResidentWantRecord | null {
    if (!this.db) return null;
    const result = this.db
      .prepare(
        `INSERT INTO resident_wants
          (resident_id, resident_name, kind, need_key, title, zone_id, location_id, action_id, status, plan_json, current_step, progress_sec, created_day, created_at, updated_at, resolved_at, reason, reaction, speech)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, NULL, '', '', ?)`,
      )
      .run(
        input.resident_id,
        input.resident_name,
        input.kind,
        input.need_key,
        input.title,
        input.zone_id,
        input.location_id,
        input.action_id,
        input.status,
        JSON.stringify(input.plan),
        input.created_day,
        input.created_at,
        input.created_at,
        input.speech,
      );
    return this.getResidentWant(Number(result.lastInsertRowid ?? 0));
  }

  getResidentWant(id: number): ResidentWantRecord | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM resident_wants WHERE id = ?").get(id));
    return row ? this.mapResidentWant(row) : null;
  }

  listResidentWants(limit = 60): ResidentWantRecord[] {
    if (!this.db) return [];
    return asRows(this.db.prepare("SELECT * FROM resident_wants ORDER BY id DESC LIMIT ?").all(limit)).map((row) =>
      this.mapResidentWant(row),
    );
  }

  activeResidentWant(residentId: string): ResidentWantRecord | null {
    if (!this.db) return null;
    const row = asRow(
      this.db
        .prepare(
          "SELECT * FROM resident_wants WHERE resident_id = ? AND status IN ('planned','active') ORDER BY id DESC LIMIT 1",
        )
        .get(residentId),
    );
    return row ? this.mapResidentWant(row) : null;
  }

  lastResidentWant(residentId: string): ResidentWantRecord | null {
    if (!this.db) return null;
    const row = asRow(
      this.db.prepare("SELECT * FROM resident_wants WHERE resident_id = ? ORDER BY id DESC LIMIT 1").get(residentId),
    );
    return row ? this.mapResidentWant(row) : null;
  }

  updateResidentWant(
    id: number,
    patch: Partial<{
      status: ResidentWantStatus;
      plan: ResidentWantStep[];
      current_step: number;
      progress_sec: number;
      updated_at: string;
      resolved_at: string | null;
      reason: string;
      reaction: string;
      speech: string;
    }>,
  ): ResidentWantRecord | null {
    if (!this.db) return null;
    const sets: string[] = [];
    const values: unknown[] = [];
    const columns: Array<[keyof typeof patch, string]> = [
      ["status", "status"],
      ["plan", "plan_json"],
      ["current_step", "current_step"],
      ["progress_sec", "progress_sec"],
      ["updated_at", "updated_at"],
      ["resolved_at", "resolved_at"],
      ["reason", "reason"],
      ["reaction", "reaction"],
      ["speech", "speech"],
    ];
    for (const [key, column] of columns) {
      if (!(key in patch)) continue;
      sets.push(`${column} = ?`);
      const value = patch[key];
      values.push(key === "plan" ? JSON.stringify(value ?? []) : value);
    }
    if (sets.length === 0) return this.getResidentWant(id);
    values.push(id);
    const result = this.db.prepare(`UPDATE resident_wants SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    if (result.changes === 0) return null;
    return this.getResidentWant(id);
  }

  hasZoneUnlock(zoneId: string): boolean {
    const getter = (this.store as unknown as { getZoneUnlock?: (id: string) => unknown }).getZoneUnlock;
    if (typeof getter === "function") {
      try {
        return Boolean(getter.call(this.store, zoneId));
      } catch {
        return false;
      }
    }
    return false;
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
