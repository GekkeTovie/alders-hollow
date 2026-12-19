import fs from "node:fs";
import path from "node:path";
import {
  AdminLearningRequestUpdateSchema,
  LearningRequestDraftSchema,
  type AdminLearningRequestUpdate,
  type LearningPackSummary,
  type LearningRequestRecord,
  type LearningResponse,
  type MakerRequestStatus,
} from "@alders-hollow/shared";

export const DEFAULT_LEARNING_MAX_OPEN = 1;
export const DEFAULT_LEARNING_COOLDOWN_CYCLES = 2;

export interface LearningPack {
  id: string;
  topic: string;
  summary: string;
  body: string;
  tags: string[];
  location: string | null;
}

export interface LearningReadProgress {
  reads: number;
  minutes: number;
  last_read_day: number | null;
  last_read_at: string | null;
}

interface LearningStateFile {
  meta: {
    last_request_cycle: number;
    cooldown_cycles: number;
    max_open_requests: number;
  };
  requests: LearningRequestRecord[];
}

export interface LearningLibraryOptions {
  /** Folder with packs/ and the learning state files. */
  dir: string;
  maxOpenRequests?: number;
  cooldownCycles?: number;
  nowMs?: () => number;
}

export type LearningSubmitResult =
  | { ok: true; request: LearningRequestRecord }
  | { ok: false; reason: "validation"; message: string }
  | { ok: false; reason: "already_in_library"; message: string; pack_id: string }
  | { ok: false; reason: "max_open_requests"; message: string; pending_count: number; max_open_requests: number }
  | { ok: false; reason: "cooldown"; message: string; cooldown_remaining_cycles: number }
  | { ok: false; reason: "duplicate_topic"; message: string; request_id: string; status: MakerRequestStatus };

export type LearningReviewResult =
  | { ok: true; request: LearningRequestRecord; pack: LearningPack | null }
  | { ok: false; reason: "not_found" | "invalid_status" | "pack_missing"; message: string };

export function normalizeTopic(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifyTopic(value: string): string {
  return normalizeTopic(value).replace(/\s+/g, "-").slice(0, 60) || "pack";
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function parseMarkdownPack(id: string, raw: string): LearningPack | null {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  let topic = "";
  let summary = "";
  let location: string | null = null;
  let tags: string[] = [];
  const bodyLines: string[] = [];
  let bodyStarted = false;
  for (const line of lines) {
    if (!bodyStarted) {
      const heading = /^#\s+(.+)$/.exec(line.trim());
      if (heading && !topic) {
        topic = heading[1]!.trim();
        continue;
      }
      const summaryMatch = /^(?:summary|abstract)\s*:\s*(.+)$/i.exec(line.trim());
      if (summaryMatch) {
        summary = summaryMatch[1]!.trim();
        continue;
      }
      const locationMatch = /^(?:location|place)\s*:\s*(.+)$/i.exec(line.trim());
      if (locationMatch) {
        location = locationMatch[1]!.trim().toLowerCase();
        continue;
      }
      const tagsMatch = /^(?:tags|keywords)\s*:\s*(.+)$/i.exec(line.trim());
      if (tagsMatch) {
        tags = tagsMatch[1]!
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean);
        continue;
      }
      if (line.trim() === "") continue;
    }
    bodyStarted = true;
    bodyLines.push(line);
  }
  const body = bodyLines.join("\n").trim();
  if (!topic || !body) return null;
  return {
    id,
    topic,
    summary: summary || body.replace(/\s+/g, " ").slice(0, 160),
    body,
    tags,
    location,
  };
}

function parseJsonPack(id: string, raw: unknown): LearningPack | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const topic = asString(record.topic) || asString(record.title);
  const body = asString(record.body) || asString(record.text) || asString(record.content);
  if (!topic || !body) return null;
  const summary = asString(record.summary) || body.replace(/\s+/g, " ").slice(0, 160);
  const tags = Array.isArray(record.tags)
    ? record.tags.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0).map((tag) => tag.trim())
    : [];
  const locationRaw = asString(record.location) || asString(record.place);
  return {
    id: asString(record.id) || id,
    topic,
    summary,
    body,
    tags,
    location: locationRaw ? locationRaw.toLowerCase() : null,
  };
}

function defaultState(limits: { maxOpenRequests: number; cooldownCycles: number }): LearningStateFile {
  return {
    meta: {
      last_request_cycle: 0,
      cooldown_cycles: limits.cooldownCycles,
      max_open_requests: limits.maxOpenRequests,
    },
    requests: [],
  };
}

function nextRequestId(requests: LearningRequestRecord[]): string {
  let max = 0;
  for (const request of requests) {
    const match = /^learn-(\d+)$/i.exec(request.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `learn-${String(max + 1).padStart(3, "0")}`;
}

/**
 * Offline learning library for Alder.
 * Packs are plain JSON or Markdown files in <dir>/packs. Learning requests and
 * reading progress live next to them as JSON, so no network or database schema
 * change is needed and Merlijn can add/approve a pack by hand.
 */
export class LearningLibrary {
  readonly dir: string;
  readonly packsDir: string;
  readonly requestsPath: string;
  readonly progressPath: string;
  private readonly limits: { maxOpenRequests: number; cooldownCycles: number };
  private readonly nowMs: () => number;

  constructor(options: LearningLibraryOptions) {
    this.dir = options.dir;
    this.packsDir = path.join(options.dir, "packs");
    this.requestsPath = path.join(options.dir, "learning-requests.json");
    this.progressPath = path.join(options.dir, "learning-progress.json");
    this.limits = {
      maxOpenRequests: Math.max(1, Math.floor(options.maxOpenRequests ?? DEFAULT_LEARNING_MAX_OPEN)),
      cooldownCycles: Math.max(0, Math.floor(options.cooldownCycles ?? DEFAULT_LEARNING_COOLDOWN_CYCLES)),
    };
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  /** Read every valid pack from <dir>/packs (JSON or Markdown). */
  listPacks(): LearningPack[] {
    if (!fs.existsSync(this.packsDir)) return [];
    const files = fs
      .readdirSync(this.packsDir)
      .filter((name) => /\.(json|md)$/i.test(name) && !name.startsWith("."))
      .sort((a, b) => a.localeCompare(b));
    const seen = new Set<string>();
    const packs: LearningPack[] = [];
    for (const file of files) {
      const stem = path.basename(file, path.extname(file));
      try {
        const raw = fs.readFileSync(path.join(this.packsDir, file), "utf8");
        const ext = path.extname(file).toLowerCase();
        const pack = ext === ".json" ? parseJsonPack(stem, JSON.parse(raw)) : parseMarkdownPack(stem, raw);
        if (!pack) continue;
        const id = pack.id.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || stem;
        if (seen.has(id)) continue;
        seen.add(id);
        packs.push({ ...pack, id });
      } catch {
        // A broken pack must never block the library or the server.
      }
    }
    return packs.sort((a, b) => a.topic.localeCompare(b.topic) || a.id.localeCompare(b.id));
  }

  getPack(idOrTopic: string | null | undefined): LearningPack | null {
    const wanted = normalizeTopic(String(idOrTopic ?? ""));
    if (!wanted) return null;
    const wantedSlug = wanted.replace(/\s+/g, "-");
    return (
      this.listPacks().find((pack) => {
        const id = normalizeTopic(pack.id);
        return id === wanted || id.replace(/\s+/g, "-") === wantedSlug || normalizeTopic(pack.topic) === wanted;
      }) ?? null
    );
  }

  private readJson<T>(filePath: string, fallback: T): T {
    if (!fs.existsSync(filePath)) return fallback;
    try {
      return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(filePath: string, value: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fs.renameSync(tmpPath, filePath);
  }

  readState(): LearningStateFile {
    const raw = this.readJson<Partial<LearningStateFile> | null>(this.requestsPath, null);
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.requests)) {
      return this.effectiveState(defaultState(this.limits));
    }
    const requests: LearningRequestRecord[] = [];
    for (const item of raw.requests) {
      if (!item || typeof item !== "object") continue;
      const r = item as Partial<LearningRequestRecord>;
      if (typeof r.id !== "string" || typeof r.topic !== "string" || typeof r.reason !== "string") continue;
      const status: MakerRequestStatus =
        r.status === "granted" || r.status === "declined" ? r.status : "pending";
      requests.push({
        id: r.id,
        topic: r.topic,
        reason: r.reason,
        status,
        pack_id: typeof r.pack_id === "string" ? r.pack_id : null,
        maker_note: typeof r.maker_note === "string" ? r.maker_note : "",
        created_day: Number.isFinite(Number(r.created_day)) ? Math.max(1, Math.floor(Number(r.created_day))) : 1,
        created_at: typeof r.created_at === "string" ? r.created_at : new Date(0).toISOString(),
        resolved_at: typeof r.resolved_at === "string" ? r.resolved_at : null,
      });
    }
    return this.effectiveState({
      meta: {
        last_request_cycle: Math.max(0, Math.floor(Number(raw.meta?.last_request_cycle ?? 0))),
        cooldown_cycles: Math.max(0, Math.floor(Number(raw.meta?.cooldown_cycles ?? this.limits.cooldownCycles))),
        max_open_requests: Math.max(1, Math.floor(Number(raw.meta?.max_open_requests ?? this.limits.maxOpenRequests))),
      },
      requests,
    });
  }

  private effectiveState(file: LearningStateFile): LearningStateFile {
    return {
      meta: {
        last_request_cycle: file.meta.last_request_cycle,
        cooldown_cycles: this.limits.cooldownCycles,
        max_open_requests: this.limits.maxOpenRequests,
      },
      requests: file.requests,
    };
  }

  private cooldownRemaining(state: LearningStateFile, cycle: number): number {
    if (state.meta.last_request_cycle <= 0) return 0;
    return Math.max(0, state.meta.last_request_cycle + state.meta.cooldown_cycles - Math.max(0, Math.floor(cycle)));
  }

  status(cycle: number): LearningResponse["meta"] & { open_slots: number } {
    const state = this.readState();
    const pendingCount = state.requests.filter((request) => request.status === "pending").length;
    const cooldownRemaining = this.cooldownRemaining(state, cycle);
    const openSlots = Math.max(0, this.limits.maxOpenRequests - pendingCount);
    return {
      last_request_cycle: state.meta.last_request_cycle,
      cooldown_cycles: this.limits.cooldownCycles,
      max_open_requests: this.limits.maxOpenRequests,
      pending_count: pendingCount,
      can_request: openSlots > 0 && cooldownRemaining === 0,
      cooldown_remaining_cycles: cooldownRemaining,
      open_slots: openSlots,
    };
  }

  listRequests(): LearningRequestRecord[] {
    return this.readState().requests.map((request) => ({ ...request }));
  }

  pendingRequests(): LearningRequestRecord[] {
    return this.listRequests().filter((request) => request.status === "pending");
  }

  submitRequest(input: unknown, cycle: number): LearningSubmitResult {
    const parsed = LearningRequestDraftSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, reason: "validation", message: "A learning request needs a topic and a reason." };
    }
    const draft = parsed.data;
    const existingPack = this.getPack(draft.topic);
    if (existingPack) {
      return {
        ok: false,
        reason: "already_in_library",
        message: `"${existingPack.topic}" is already in the library. Study that pack first.`,
        pack_id: existingPack.id,
      };
    }
    const state = this.readState();
    const wanted = normalizeTopic(draft.topic);
    const duplicate = state.requests.find(
      (request) =>
        (request.status === "pending" || request.status === "granted") && normalizeTopic(request.topic) === wanted,
    );
    if (duplicate) {
      return {
        ok: false,
        reason: "duplicate_topic",
        message:
          duplicate.status === "granted"
            ? `"${duplicate.topic}" was already granted; study that pack and repeat what you learned.`
            : `"${duplicate.topic}" is already waiting for the Maker.`,
        request_id: duplicate.id,
        status: duplicate.status,
      };
    }
    const pendingCount = state.requests.filter((request) => request.status === "pending").length;
    if (pendingCount >= this.limits.maxOpenRequests) {
      return {
        ok: false,
        reason: "max_open_requests",
        message: `There are already ${pendingCount} learning requests waiting for the Maker (max ${this.limits.maxOpenRequests}).`,
        pending_count: pendingCount,
        max_open_requests: this.limits.maxOpenRequests,
      };
    }
    const currentCycle = Math.max(0, Math.floor(Number.isFinite(cycle) ? cycle : 0));
    const cooldownRemaining = this.cooldownRemaining(state, currentCycle);
    if (cooldownRemaining > 0) {
      return {
        ok: false,
        reason: "cooldown",
        message: `A new learning request can wait ${cooldownRemaining} day(s); the last one is still settling.`,
        cooldown_remaining_cycles: cooldownRemaining,
      };
    }
    const record: LearningRequestRecord = {
      id: nextRequestId(state.requests),
      topic: draft.topic,
      reason: draft.reason,
      status: "pending",
      pack_id: null,
      maker_note: "",
      created_day: Math.max(1, Math.floor(currentCycle)),
      created_at: new Date(this.nowMs()).toISOString(),
      resolved_at: null,
    };
    this.writeJson(this.requestsPath, {
      meta: { ...state.meta, last_request_cycle: currentCycle },
      requests: [...state.requests, record],
    });
    return { ok: true, request: { ...record } };
  }

  /** Maker side: grant or decline a request. Granting needs a matching pack in packs/. */
  reviewRequest(id: string, input: unknown): LearningReviewResult {
    const parsed = AdminLearningRequestUpdateSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, reason: "invalid_status", message: "Status must be granted or declined." };
    }
    const update: AdminLearningRequestUpdate = parsed.data;
    const state = this.readState();
    const index = state.requests.findIndex((request) => request.id === id);
    if (index < 0) return { ok: false, reason: "not_found", message: `Learning request ${id} does not exist.` };
    const existing = state.requests[index]!;
    let pack: LearningPack | null = null;
    if (update.status === "granted") {
      pack = this.getPack(update.pack_id ?? existing.topic);
      if (!pack && update.pack_id) pack = this.getPack(existing.topic);
      if (!pack) {
        return {
          ok: false,
          reason: "pack_missing",
          message: `No pack matches "${existing.topic}". Add a JSON or Markdown file to the packs folder first, then approve.`,
        };
      }
    }
    const updated: LearningRequestRecord = {
      ...existing,
      status: update.status,
      pack_id: pack ? pack.id : existing.pack_id,
      maker_note: update.maker_note.trim().slice(0, 600),
      resolved_at: new Date(this.nowMs()).toISOString(),
    };
    const requests = state.requests.slice();
    requests[index] = updated;
    this.writeJson(this.requestsPath, { meta: { ...state.meta }, requests });
    return { ok: true, request: { ...updated }, pack };
  }

  listProgress(): Record<string, LearningReadProgress> {
    const raw = this.readJson<Record<string, Partial<LearningReadProgress>> | null>(this.progressPath, null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Record<string, LearningReadProgress> = {};
    for (const [packId, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== "object") continue;
      out[packId] = {
        reads: Math.max(0, Math.floor(Number(entry.reads ?? 0))),
        minutes: Math.max(0, Number(entry.minutes ?? 0)),
        last_read_day: entry.last_read_day === null || entry.last_read_day === undefined ? null : Number(entry.last_read_day),
        last_read_at: typeof entry.last_read_at === "string" ? entry.last_read_at : null,
      };
    }
    return out;
  }

  progressFor(packId: string): LearningReadProgress {
    return (
      this.listProgress()[packId] ?? { reads: 0, minutes: 0, last_read_day: null, last_read_at: null }
    );
  }

  /** Record one completed study activity; grows reads and minutes for this pack. */
  recordStudy(packId: string, day: number, minutes: number, nowIso?: string): LearningReadProgress {
    const progress = this.listProgress();
    const previous = progress[packId] ?? { reads: 0, minutes: 0, last_read_day: null, last_read_at: null };
    const next: LearningReadProgress = {
      reads: previous.reads + 1,
      minutes: Math.round((previous.minutes + Math.max(0, minutes)) * 10) / 10,
      last_read_day: Math.max(1, Math.floor(day)),
      last_read_at: nowIso ?? new Date(this.nowMs()).toISOString(),
    };
    progress[packId] = next;
    this.writeJson(this.progressPath, progress);
    return { ...next };
  }

  summaries(): LearningPackSummary[] {
    const progress = this.listProgress();
    return this.listPacks().map((pack) => {
      const p = progress[pack.id];
      const reads = p?.reads ?? 0;
      return {
        id: pack.id,
        topic: pack.topic,
        summary: pack.summary,
        tags: pack.tags,
        location: pack.location,
        reads,
        mastery: Math.round(Math.min(1, reads / 5) * 100) / 100,
        last_read_day: p?.last_read_day ?? null,
      };
    });
  }

  response(cycle: number): LearningResponse {
    const status = this.status(cycle);
    return {
      packs: this.summaries(),
      requests: this.listRequests(),
      meta: {
        last_request_cycle: status.last_request_cycle,
        cooldown_cycles: status.cooldown_cycles,
        max_open_requests: status.max_open_requests,
        pending_count: status.pending_count,
        can_request: status.can_request,
        cooldown_remaining_cycles: status.cooldown_remaining_cycles,
      },
    };
  }
}
