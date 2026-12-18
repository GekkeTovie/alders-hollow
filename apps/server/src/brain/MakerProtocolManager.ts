import { MakerRequestV21DraftSchema, type MakerRequestV21Draft } from "@alders-hollow/shared";
import type { MakerRequestRecordV21, MakerRequestStatus, V21Store, WorldStore } from "../contracts";

export interface MakerProtocolLimits {
  cooldownCycles: number;
  maxOpenRequests: number;
}

export interface MakerSubmitResult {
  ok: boolean;
  request?: MakerRequestRecordV21;
  reason?: string;
}

function v21(store: WorldStore): Partial<V21Store> {
  return store as Partial<V21Store>;
}

export function escalationForRequest(request: Pick<MakerRequestRecordV21, "status" | "created_day" | "escalation_level">, currentDay: number): number {
  if (request.status !== "pending") return request.escalation_level;
  const waitingDays = Math.max(0, currentDay - request.created_day);
  // Dryly polite first, deadpan impatient after several in-world days.
  return Math.min(3, Math.max(request.escalation_level, waitingDays >= 6 ? 3 : waitingDays >= 3 ? 2 : waitingDays >= 1 ? 1 : 0));
}

export function makerToneForEscalation(level: number): string {
  if (level >= 3) return "Deadpan, clipped, visibly impatient beneath the formal wording.";
  if (level >= 2) return "Dry and pointed; the politeness has thinned.";
  if (level >= 1) return "Still polite, with a faint edge of expectation.";
  return "Dry, polite, curious, and lightly philosophical.";
}

/**
 * v2.1 Maker Protocol: SQLite-backed requests addressed to the Maker via the
 * Offering Altar or Phone Booth, enforcing cooldown and max open requests,
 * escalation tone, and open brain threads.
 */
export class MakerProtocolManager {
  private readonly store: WorldStore;
  private readonly limits: MakerProtocolLimits;
  private readonly nowMs: () => number;

  constructor(store: WorldStore, limits: Partial<MakerProtocolLimits> = {}, options: { nowMs?: () => number } = {}) {
    this.store = store;
    this.limits = {
      cooldownCycles: limits.cooldownCycles ?? 1,
      maxOpenRequests: limits.maxOpenRequests ?? 6,
    };
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  status(cycle: number): MakerRequestStatus {
    const store = v21(this.store);
    if (store.getMakerRequestStatus) return store.getMakerRequestStatus(cycle, this.limits);
    return {
      meta: {
        last_request_cycle: 0,
        cooldown_cycles: this.limits.cooldownCycles,
        max_open_requests: this.limits.maxOpenRequests,
      },
      pending_count: 0,
      open_slots: this.limits.maxOpenRequests,
      can_submit: true,
      cooldown_remaining_cycles: 0,
    };
  }

  list(opts: { status?: MakerRequestRecordV21["status"]; limit?: number } = {}): MakerRequestRecordV21[] {
    return v21(this.store).listMakerRequests?.(opts) ?? [];
  }

  pending(currentDay?: number): MakerRequestRecordV21[] {
    return this.list({ status: "pending", limit: 20 }).map((request) => ({
      ...request,
      escalation_level: currentDay === undefined ? request.escalation_level : escalationForRequest(request, currentDay),
    }));
  }

  recentAnswers(currentDay?: number): { request: MakerRequestRecordV21; tone: string; acknowledged_by_alder: boolean }[] {
    return this.list({ limit: 10 })
      .filter((request) => request.status === "granted" || request.status === "declined")
      .slice(0, 3)
      .map((request) => ({
        request,
        tone: makerToneForEscalation(currentDay === undefined ? request.escalation_level : escalationForRequest(request, currentDay)),
        acknowledged_by_alder: false,
      }));
  }

  submit(raw: unknown, worldDay: number): MakerSubmitResult {
    const parsed = MakerRequestV21DraftSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: "invalid_maker_request" };
    const draft: MakerRequestV21Draft = parsed.data;
    const store = v21(this.store);
    if (!store.createMakerRequest || !store.listMakerRequests) {
      return { ok: false, reason: "maker_store_unavailable" };
    }
    const status = this.status(worldDay);
    if (!status.can_submit) {
      return { ok: false, reason: status.pending_count >= status.meta.max_open_requests ? "max_open_requests" : "cooldown" };
    }
    const created = store.createMakerRequest(draft, Math.max(1, Math.trunc(worldDay)), new Date(this.nowMs()).toISOString());
    try {
      store.insertBrainThread?.({
        kind: "maker_request",
        title: created.title,
        summary: `${created.request_type} via ${created.channel}: ${created.reason_boredom}`,
        status: "open",
        priority: 2,
        created_day: created.created_day,
        updated_at: created.created_at,
      });
    } catch {
      // thread is helpful metadata; the request itself is stored
    }
    return { ok: true, request: created };
  }

  resolve(id: number, status: "granted" | "declined", makerNote = ""): MakerRequestRecordV21 | null {
    const store = v21(this.store);
    const updated = store.updateMakerRequest?.(id, {
      status,
      maker_note: makerNote,
      resolved_at: new Date(this.nowMs()).toISOString(),
    });
    if (updated && store.listBrainThreads && store.updateBrainThread) {
      try {
        for (const thread of store.listBrainThreads({ status: "open", limit: 100 })) {
          if (thread.kind === "maker_request" && thread.title === updated.title) {
            store.updateBrainThread(thread.id, { status: status === "granted" ? "completed" : "rejected" });
          }
        }
      } catch {
        // non-critical
      }
    }
    return updated ?? null;
  }

  /** Increase stored escalation_level for pending requests as in-world days pass. */
  refreshEscalations(currentDay: number): number {
    const store = v21(this.store);
    let changed = 0;
    if (!store.listMakerRequests || !store.updateMakerRequest) return 0;
    for (const request of store.listMakerRequests({ status: "pending", limit: 100 })) {
      const level = escalationForRequest(request, currentDay);
      if (level !== request.escalation_level) {
        store.updateMakerRequest(request.id, { escalation_level: level });
        changed += 1;
      }
    }
    return changed;
  }
}
