import fs from "node:fs";
import path from "node:path";
import {
  MakerRequestDraftSchema,
  MakerRequestsFileSchema,
  type MakerRequestDraftInput,
  type MakerRequestRecord,
  type MakerRequestsFile,
  type MakerRequestsMeta,
  type MakerRequestStatus,
} from "@alders-hollow/shared";

export const DEFAULT_COOLDOWN_CYCLES = 5;
export const DEFAULT_MAX_OPEN_REQUESTS = 2;

export interface MakerLimits {
  cooldownCycles: number;
  maxOpenRequests: number;
}

export interface MakerStoreStatus {
  meta: MakerRequestsMeta;
  pending_count: number;
  unacknowledged_count: number;
  can_submit: boolean;
  cooldown_remaining_cycles: number;
  open_slots: number;
}

export type MakerSubmitResult =
  | { ok: true; request: MakerRequestRecord; file: MakerRequestsFile }
  | { ok: false; reason: "validation"; message: string; issues: { path: string; message: string }[] }
  | { ok: false; reason: "max_open_requests"; message: string; pending_count: number; max_open_requests: number }
  | { ok: false; reason: "cooldown"; message: string; cooldown_remaining_cycles: number };

export type MakerReviewResult =
  | { ok: true; request: MakerRequestRecord }
  | { ok: false; reason: "not_found" | "invalid_status"; message: string };

export type MakerAckResult =
  | { ok: true; request: MakerRequestRecord; changed: boolean }
  | { ok: false; reason: "not_found" | "not_resolved"; message: string };

export interface MakerRequestStoreOptions {
  /** Pad naar maker-requests.json (standaard apps/server/config/maker-requests.json). */
  filePath: string;
  /** Grenzen uit character-core.json; vallen terug op de meta in het bestand. */
  limits?: Partial<MakerLimits>;
  nowMs?: () => number;
}

function defaultMeta(limits?: Partial<MakerLimits>): MakerRequestsMeta {
  return {
    last_request_cycle: 0,
    cooldown_cycles: limits?.cooldownCycles ?? DEFAULT_COOLDOWN_CYCLES,
    max_open_requests: limits?.maxOpenRequests ?? DEFAULT_MAX_OPEN_REQUESTS,
  };
}

function nextRequestId(requests: MakerRequestRecord[]): string {
  let max = 0;
  for (const request of requests) {
    const match = /^req-(\d+)$/i.exec(request.id.trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `req-${String(max + 1).padStart(3, "0")}`;
}

/**
 * Centrale opslag voor Alder's verzoeken aan de Maker.
 * Leest en schrijft `maker-requests.json` atomair en houdt de status-flow
 * pending -> granted/declined -> acknowledged_by_alder bij.
 */
export class MakerRequestStore {
  readonly filePath: string;
  private readonly limits?: Partial<MakerLimits>;
  private readonly nowMs: () => number;

  constructor(options: MakerRequestStoreOptions) {
    this.filePath = options.filePath;
    this.limits = options.limits;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private effectiveLimits(file: MakerRequestsFile): MakerLimits {
    return {
      cooldownCycles: Math.max(0, Math.floor(this.limits?.cooldownCycles ?? file.meta.cooldown_cycles)),
      maxOpenRequests: Math.max(1, Math.floor(this.limits?.maxOpenRequests ?? file.meta.max_open_requests)),
    };
  }

  /** Leest het bestand, valideert en zet de effectieve grenzen in meta. */
  readFile(): MakerRequestsFile {
    if (!fs.existsSync(this.filePath)) {
      return { meta: defaultMeta(this.limits), requests: [] };
    }
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "onbekende fout";
      throw new Error(`maker-requests.json bevat geen geldige JSON: ${reason}`);
    }
    const parsed = MakerRequestsFileSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new Error(
        `maker-requests.json voldoet niet aan het schema: ${first ? `${first.path.join(".")} ${first.message}` : "ongeldige inhoud"}`,
      );
    }
    const file = parsed.data;
    const limits = this.effectiveLimits(file);
    return {
      meta: {
        last_request_cycle: file.meta.last_request_cycle,
        cooldown_cycles: limits.cooldownCycles,
        max_open_requests: limits.maxOpenRequests,
      },
      requests: file.requests.map((request) => ({ ...request })),
    };
  }

  private writeFile(file: MakerRequestsFile): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(file, null, 2)}\n`, "utf8");
    fs.renameSync(tmpPath, this.filePath);
  }

  private cooldownRemaining(meta: MakerRequestsMeta, cycle: number): number {
    if (meta.last_request_cycle <= 0) return 0;
    return Math.max(0, meta.last_request_cycle + meta.cooldown_cycles - Math.max(0, Math.floor(cycle)));
  }

  status(cycle: number): MakerStoreStatus {
    const file = this.readFile();
    const pendingCount = file.requests.filter((request) => request.status === "pending").length;
    const unacknowledgedCount = file.requests.filter(
      (request) => request.status !== "pending" && !request.acknowledged_by_alder,
    ).length;
    const cooldownRemaining = this.cooldownRemaining(file.meta, cycle);
    return {
      meta: { ...file.meta },
      pending_count: pendingCount,
      unacknowledged_count: unacknowledgedCount,
      can_submit: pendingCount < file.meta.max_open_requests && cooldownRemaining === 0,
      cooldown_remaining_cycles: cooldownRemaining,
      open_slots: Math.max(0, file.meta.max_open_requests - pendingCount),
    };
  }

  listRequests(options: { status?: MakerRequestStatus } = {}): MakerRequestRecord[] {
    const file = this.readFile();
    return file.requests
      .filter((request) => (options.status ? request.status === options.status : true))
      .map((request) => ({ ...request }));
  }

  getRequest(id: string): MakerRequestRecord | null {
    const found = this.readFile().requests.find((request) => request.id === id);
    return found ? { ...found } : null;
  }

  pendingRequests(): MakerRequestRecord[] {
    return this.listRequests({ status: "pending" });
  }

  /** Antwoorden van de Maker (granted/declined) waarop Alder nog niet reageerde. */
  unacknowledgedResponses(): MakerRequestRecord[] {
    return this.readFile()
      .requests.filter((request) => request.status !== "pending" && !request.acknowledged_by_alder)
      .map((request) => ({ ...request }));
  }

  /**
   * Dient een nieuw verzoek in met controle op max_open_requests en cooldown_cycles.
   * `cycle` is de huidige werelddag (of besliscyclus) als teller.
   */
  submitRequest(input: MakerRequestDraftInput | unknown, cycle: number): MakerSubmitResult {
    const parsed = MakerRequestDraftSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        reason: "validation",
        message: "Het verzoek mist verplichte velden of heeft ongeldige waarden.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      };
    }
    const draft = parsed.data;
    const currentCycle = Math.max(0, Math.floor(Number.isFinite(cycle) ? cycle : 0));
    const file = this.readFile();
    const limits = this.effectiveLimits(file);

    const pendingCount = file.requests.filter((request) => request.status === "pending").length;
    if (pendingCount >= limits.maxOpenRequests) {
      return {
        ok: false,
        reason: "max_open_requests",
        message: `Er staan al ${pendingCount} open verzoeken; het maximum is ${limits.maxOpenRequests}.`,
        pending_count: pendingCount,
        max_open_requests: limits.maxOpenRequests,
      };
    }

    const cooldownRemaining = this.cooldownRemaining(file.meta, currentCycle);
    if (cooldownRemaining > 0) {
      return {
        ok: false,
        reason: "cooldown",
        message: `De cooldown duurt nog ${cooldownRemaining} cycli; een nieuw verzoek mag pas daarna.`,
        cooldown_remaining_cycles: cooldownRemaining,
      };
    }

    const record: MakerRequestRecord = {
      id: nextRequestId(file.requests),
      timestamp: new Date(this.nowMs()).toISOString(),
      type: draft.type,
      title: draft.title,
      channel: draft.channel,
      reason_boredom: draft.reason_boredom,
      first_experiment: draft.first_experiment,
      world_fit: draft.world_fit,
      status: "pending",
      maker_note: "",
      acknowledged_by_alder: false,
    };
    const nextFile: MakerRequestsFile = {
      meta: {
        last_request_cycle: currentCycle,
        cooldown_cycles: limits.cooldownCycles,
        max_open_requests: limits.maxOpenRequests,
      },
      requests: [...file.requests, record],
    };
    this.writeFile(nextFile);
    return { ok: true, request: { ...record }, file: nextFile };
  }

  /** Maker-zijde: keurt een verzoek goed of wijst het af en schrijft een note. */
  reviewRequest(id: string, input: { status: "granted" | "declined"; makerNote: string }): MakerReviewResult {
    if (input.status !== "granted" && input.status !== "declined") {
      return { ok: false, reason: "invalid_status", message: "Status moet granted of declined zijn." };
    }
    const file = this.readFile();
    const index = file.requests.findIndex((request) => request.id === id);
    if (index < 0) return { ok: false, reason: "not_found", message: `Verzoek ${id} bestaat niet.` };
    const existing = file.requests[index]!;
    const updated: MakerRequestRecord = {
      ...existing,
      status: input.status,
      maker_note: input.makerNote.trim().slice(0, 600),
      acknowledged_by_alder: false,
    };
    const requests = file.requests.slice();
    requests[index] = updated;
    this.writeFile({ meta: { ...file.meta }, requests });
    return { ok: true, request: { ...updated } };
  }

  /** Alder reageert op een granted/declined antwoord: zet acknowledged_by_alder op true. */
  acknowledgeRequest(id: string): MakerAckResult {
    const file = this.readFile();
    const index = file.requests.findIndex((request) => request.id === id);
    if (index < 0) return { ok: false, reason: "not_found", message: `Verzoek ${id} bestaat niet.` };
    const existing = file.requests[index]!;
    if (existing.status === "pending") {
      return { ok: false, reason: "not_resolved", message: "Er is nog geen antwoord van de Maker op dit verzoek." };
    }
    if (existing.acknowledged_by_alder) {
      return { ok: true, request: { ...existing }, changed: false };
    }
    const updated: MakerRequestRecord = { ...existing, acknowledged_by_alder: true };
    const requests = file.requests.slice();
    requests[index] = updated;
    this.writeFile({ meta: { ...file.meta }, requests });
    return { ok: true, request: { ...updated }, changed: true };
  }
}
