import { describe, expect, it } from "vitest";
import {
  DecisionSchema,
  type ActionLogRecord,
  type ArtifactKind,
  type ArtifactRecord,
  type BeliefRecord,
  type CausalLearningRecord,
  type CharacterSheetLine,
  type CompanionState,
  type HelpActionRecord,
  type HelpEffectRecord,
  type HelpKind,
  type HelpStatus,
  type InterestRecord,
  type InterestStage,
  type LlmCallRecord,
  type MemoryKind,
  type MemoryRecord,
  type NeedKey,
  type OfferingRecord,
  type OfferingStatus,
  type PersistedAgentState,
  type RealtimeEvent,
  type VisitorTaskRecord,
  type WaitingRoomStatus,
  type WaitingRoomTaskRecord,
} from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type {
  ActionLogInput,
  ActionLogQuery,
  DecisionMeta,
  LlmCallInput,
  MemoryInput,
  TriggerReason,
  WorldStore,
} from "../src/contracts";
import { WorldEngine } from "../src/sim/WorldEngine";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);

class FakeStore implements WorldStore {
  agentState: PersistedAgentState | null = null;
  sheet: CharacterSheetLine[] = [];
  memories: MemoryRecord[] = [];
  beliefs: BeliefRecord[] = [];
  causal: CausalLearningRecord[] = [];
  interests: InterestRecord[] = [];
  logs: ActionLogRecord[] = [];
  offerings: OfferingRecord[] = [];
  tasks: WaitingRoomTaskRecord[] = [];
  artifacts: ArtifactRecord[] = [];
  llmCalls: LlmCallRecord[] = [];
  helpActions: HelpActionRecord[] = [];
  helpEffects: HelpEffectRecord[] = [];
  visitorTasks: VisitorTaskRecord[] = [];
  kv = new Map<string, string>();
  companion: CompanionState | null = null;
  private ids = new Map<string, number>();

  private nextId(key: string): number {
    const next = (this.ids.get(key) ?? 0) + 1;
    this.ids.set(key, next);
    return next;
  }

  getAgentState(): PersistedAgentState | null {
    return this.agentState ? { ...this.agentState } : null;
  }
  saveAgentState(state: PersistedAgentState): void {
    this.agentState = { ...state };
  }

  initLockedSheet(sheet: { core: string[]; drives: string[]; quirks: string[]; fears: string[] }, nowIso?: string): void {
    for (const section of ["core", "drives", "quirks", "fears"] as const) {
      for (const text of sheet[section]) {
        if (!this.sheet.some((l) => l.section === section && l.text === text && l.locked === 1)) {
          this.insertSheetLine({ section, text, locked: true, created_at: nowIso, active: true });
        }
      }
    }
  }
  getSheetLines(opts?: { activeOnly?: boolean }): CharacterSheetLine[] {
    return this.sheet.filter((l) => (opts?.activeOnly ? l.active === 1 : true)).map((l) => ({ ...l }));
  }
  insertSheetLine(input: {
    section: CharacterSheetLine["section"];
    text: string;
    locked?: boolean;
    evidence_nights?: number;
    last_confirmed_day?: number | null;
    active?: boolean;
    created_at?: string;
  }): CharacterSheetLine {
    const line: CharacterSheetLine = {
      id: this.nextId("sheet"),
      section: input.section,
      text: input.text,
      locked: input.locked ? 1 : 0,
      evidence_nights: input.evidence_nights ?? 0,
      last_confirmed_day: input.last_confirmed_day ?? null,
      created_at: input.created_at ?? new Date().toISOString(),
      active: input.active === false ? 0 : 1,
    };
    this.sheet.push(line);
    return { ...line };
  }
  updateSheetLine(id: number, patch: Partial<Pick<CharacterSheetLine, "evidence_nights" | "last_confirmed_day" | "active" | "text">>): void {
    const line = this.sheet.find((l) => l.id === id);
    if (line) Object.assign(line, patch);
  }

  getMemories(opts?: { includeArchived?: boolean; limit?: number }): MemoryRecord[] {
    const list = this.memories
      .filter((m) => (opts?.includeArchived ? true : (m.archived ?? 0) === 0))
      .sort((a, b) => b.id - a.id)
      .map((m) => ({ ...m }));
    return typeof opts?.limit === "number" ? list.slice(0, opts.limit) : list;
  }
  countActiveMemories(): number {
    return this.memories.filter((m) => (m.archived ?? 0) === 0).length;
  }
  countArchivedMemories(): number {
    return this.memories.filter((m) => (m.archived ?? 0) === 1).length;
  }
  insertMemory(input: MemoryInput): MemoryRecord {
    const memory: MemoryRecord = {
      id: this.nextId("memory"),
      text: input.text,
      kind: input.kind,
      strength: input.strength,
      recalled: 0,
      created_day: input.created_day,
      created_at: input.created_at ?? new Date().toISOString(),
      last_recalled_at: null,
      archived: 0,
      archived_at: null,
      meta_json: input.meta_json ?? null,
    };
    this.memories.push(memory);
    return { ...memory };
  }
  updateMemory(id: number, patch: Partial<Pick<MemoryRecord, "recalled" | "last_recalled_at" | "strength" | "archived" | "archived_at">>): void {
    const memory = this.memories.find((m) => m.id === id);
    if (memory) Object.assign(memory, patch);
  }

  getBeliefs(): BeliefRecord[] {
    return this.beliefs.map((b) => ({ ...b }));
  }
  upsertBelief(input: { text: string; confidence: number; evidenceDelta: number; updated_at?: string }): BeliefRecord {
    const existing = this.beliefs.find((b) => b.text.toLowerCase() === input.text.toLowerCase());
    if (existing) {
      existing.confidence = input.confidence;
      existing.evidence += input.evidenceDelta;
      existing.updated_at = input.updated_at ?? new Date().toISOString();
      return { ...existing };
    }
    const row: BeliefRecord = {
      id: this.nextId("belief"),
      text: input.text,
      confidence: input.confidence,
      evidence: Math.max(1, input.evidenceDelta),
      updated_at: input.updated_at ?? new Date().toISOString(),
    };
    this.beliefs.push(row);
    return { ...row };
  }

  getCausalLearnings(): CausalLearningRecord[] {
    return this.causal.map((c) => ({ ...c }));
  }
  upsertCausalLearning(input: {
    action_type: string;
    location_id: string;
    effect_summary: string;
    avg_mood_delta: number;
    avg_energy_delta: number;
    borne_out_count: number;
    updated_at?: string;
  }): CausalLearningRecord {
    const existing = this.causal.find((c) => c.action_type === input.action_type && c.location_id === input.location_id);
    if (existing) {
      Object.assign(existing, input, { updated_at: input.updated_at ?? new Date().toISOString() });
      return { ...existing };
    }
    const row: CausalLearningRecord = {
      id: this.nextId("causal"),
      ...input,
      updated_at: input.updated_at ?? new Date().toISOString(),
    };
    this.causal.push(row);
    return { ...row };
  }

  getInterests(): InterestRecord[] {
    return this.interests.map((i) => ({ ...i }));
  }
  upsertInterest(input: {
    topic: string;
    stage: InterestStage;
    momentum: number;
    last_touched_day: number;
    history_json: string;
  }): InterestRecord {
    const existing = this.interests.find((i) => i.topic === input.topic);
    if (existing) {
      Object.assign(existing, input);
      return { ...existing };
    }
    const row: InterestRecord = { id: this.nextId("interest"), ...input };
    this.interests.push(row);
    return { ...row };
  }
  updateInterest(id: number, patch: Partial<Pick<InterestRecord, "stage" | "momentum" | "last_touched_day" | "history_json">>): void {
    const row = this.interests.find((i) => i.id === id);
    if (row) Object.assign(row, patch);
  }

  insertActionLog(input: ActionLogInput): ActionLogRecord {
    const row: ActionLogRecord = {
      id: this.nextId("log"),
      world_day: input.world_day,
      world_minute: input.world_minute,
      action_type: input.action_type,
      target_location: input.target_location ?? null,
      payload_json: input.payload_json ?? null,
      reason_why: input.reason_why ?? null,
      speech: input.speech ?? null,
      decision_source: input.decision_source,
      model_name: input.model_name ?? null,
      prompt_tokens: input.prompt_tokens ?? null,
      completion_tokens: input.completion_tokens ?? null,
      latency_ms: input.latency_ms ?? null,
      created_at: input.created_at ?? new Date().toISOString(),
    };
    this.logs.push(row);
    return { ...row };
  }
  listActionLogs(query: ActionLogQuery = {}): ActionLogRecord[] {
    const list = this.logs
      .filter((l) => {
        if (query.day !== undefined && l.world_day !== query.day) return false;
        if (query.sinceDay !== undefined && l.world_day < query.sinceDay) return false;
        if (query.sinceIso !== undefined && l.created_at < query.sinceIso) return false;
        return true;
      })
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((l) => ({ ...l }));
    return typeof query.limit === "number" ? list.slice(0, query.limit) : list;
  }
  countActionLogsToday(worldDay: number): number {
    return this.logs.filter((l) => l.world_day === worldDay).length;
  }
  countDistinctWorldDays(): number {
    return new Set(this.logs.map((l) => l.world_day)).size;
  }

  createOffering(input: { visitor_name: string; message: string; attachment_url?: string | null }): OfferingRecord {
    const row: OfferingRecord = {
      id: this.nextId("offering"),
      visitor_name: input.visitor_name,
      message: input.message,
      attachment_url: input.attachment_url ?? null,
      status: "pending",
      agent_reply: null,
      created_at: new Date(T0).toISOString(),
      reviewed_at: null,
    };
    this.offerings.push(row);
    return { ...row };
  }
  getOffering(id: number): OfferingRecord | null {
    const row = this.offerings.find((o) => o.id === id);
    return row ? { ...row } : null;
  }
  listOfferings(opts?: { status?: OfferingStatus; limit?: number }): OfferingRecord[] {
    const list = this.offerings
      .filter((o) => (opts?.status ? o.status === opts.status : true))
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((o) => ({ ...o }));
    return typeof opts?.limit === "number" ? list.slice(0, opts.limit) : list;
  }
  updateOffering(id: number, patch: Partial<Pick<OfferingRecord, "status" | "agent_reply" | "reviewed_at">>): OfferingRecord {
    const row = this.offerings.find((o) => o.id === id);
    if (!row) throw new Error(`Offering ${id} niet gevonden`);
    Object.assign(row, patch);
    return { ...row };
  }
  countPendingOfferings(): number {
    return this.offerings.filter((o) => o.status === "pending").length;
  }
  countOfferings(): number {
    return this.offerings.length;
  }

  createWaitingRoomTask(input: {
    offering_id: number | null;
    requester_name: string;
    task_summary: string;
    status?: WaitingRoomStatus;
  }): WaitingRoomTaskRecord {
    const now = new Date(T0).toISOString();
    const row: WaitingRoomTaskRecord = {
      id: this.nextId("task"),
      offering_id: input.offering_id,
      requester_name: input.requester_name,
      task_summary: input.task_summary,
      status: input.status ?? "offered",
      created_at: now,
      updated_at: now,
    };
    this.tasks.push(row);
    return { ...row };
  }
  listWaitingRoomTasks(limit?: number): WaitingRoomTaskRecord[] {
    const list = this.tasks.slice().sort((a, b) => b.id - a.id).map((t) => ({ ...t }));
    return typeof limit === "number" ? list.slice(0, limit) : list;
  }
  updateWaitingRoomTask(id: number, patch: Partial<Pick<WaitingRoomTaskRecord, "status" | "task_summary">>): void {
    const row = this.tasks.find((t) => t.id === id);
    if (row) Object.assign(row, patch, { updated_at: new Date(T0).toISOString() });
  }

  insertArtifact(input: { kind: ArtifactKind; title: string; content: string; world_day: number; created_at?: string }): ArtifactRecord {
    const row: ArtifactRecord = {
      id: this.nextId("artifact"),
      kind: input.kind,
      title: input.title,
      content: input.content,
      world_day: input.world_day,
      created_at: input.created_at ?? new Date(T0).toISOString(),
    };
    this.artifacts.push(row);
    return { ...row };
  }
  listArtifacts(opts?: { kind?: ArtifactKind; limit?: number }): ArtifactRecord[] {
    const list = this.artifacts
      .filter((a) => (opts?.kind ? a.kind === opts.kind : true))
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((a) => ({ ...a }));
    return typeof opts?.limit === "number" ? list.slice(0, opts.limit) : list;
  }
  getArtifact(id: number): ArtifactRecord | null {
    const row = this.artifacts.find((a) => a.id === id);
    return row ? { ...row } : null;
  }
  getLatestArtifact(kind: ArtifactKind): ArtifactRecord | null {
    const row = this.artifacts.filter((a) => a.kind === kind).sort((a, b) => b.id - a.id)[0];
    return row ? { ...row } : null;
  }
  countArtifacts(): number {
    return this.artifacts.length;
  }

  insertLlmCall(input: LlmCallInput): void {
    this.llmCalls.push({
      id: this.nextId("llm"),
      world_day: input.world_day,
      tier: input.tier,
      model_name: input.model_name,
      prompt_tokens: input.prompt_tokens,
      completion_tokens: input.completion_tokens,
      latency_ms: input.latency_ms,
      ok: input.ok ? 1 : 0,
      outcome: input.outcome,
      created_at: input.created_at ?? new Date(T0).toISOString(),
    });
  }
  listLlmCallsSince(sinceIso: string): LlmCallRecord[] {
    return this.llmCalls.filter((c) => c.created_at >= sinceIso).map((c) => ({ ...c }));
  }
  countLlmCallsToday(worldDay: number): { calls: number; prompt: number; completion: number } {
    const rows = this.llmCalls.filter((c) => c.world_day === worldDay);
    return {
      calls: rows.length,
      prompt: rows.reduce((sum, r) => sum + r.prompt_tokens, 0),
      completion: rows.reduce((sum, r) => sum + r.completion_tokens, 0),
    };
  }
  countDecisionSourcesSince(sinceIso: string): { source: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const row of this.logs) {
      if (row.created_at < sinceIso) continue;
      counts.set(row.decision_source, (counts.get(row.decision_source) ?? 0) + 1);
    }
    return [...counts.entries()].map(([source, count]) => ({ source, count }));
  }

  insertHelpAction(input: {
    id: string;
    visitor_id: string;
    kind: HelpKind;
    status?: HelpStatus;
    created_tick: number;
    target_location: string;
    payload: Record<string, unknown>;
    idempotency_key: string;
    created_at?: string;
  }): HelpActionRecord {
    const now = input.created_at ?? new Date(T0).toISOString();
    const row: HelpActionRecord = {
      id: input.id,
      visitor_id: input.visitor_id,
      kind: input.kind,
      status: input.status ?? "queued",
      created_tick: input.created_tick,
      start_tick: null,
      end_tick: null,
      target_location: input.target_location,
      payload: { ...(input.payload ?? {}) },
      applied: false,
      idempotency_key: input.idempotency_key,
      result_text: null,
      created_at: now,
      updated_at: now,
    };
    this.helpActions.push(row);
    return { ...row, payload: { ...row.payload } };
  }
  getHelpAction(id: string): HelpActionRecord | null {
    const row = this.helpActions.find((a) => a.id === id);
    return row ? { ...row, payload: { ...row.payload } } : null;
  }
  getHelpActionByIdempotencyKey(key: string): HelpActionRecord | null {
    const row = this.helpActions.find((a) => a.idempotency_key === key);
    return row ? { ...row, payload: { ...row.payload } } : null;
  }
  listHelpActions(opts: { statuses?: HelpStatus[]; kind?: HelpKind; limit?: number } = {}): HelpActionRecord[] {
    let list = this.helpActions
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => (opts.statuses && opts.statuses.length > 0 ? opts.statuses.includes(row.status) : true))
      .filter(({ row }) => (opts.kind ? row.kind === opts.kind : true))
      .sort((a, b) => b.row.created_at.localeCompare(a.row.created_at) || b.index - a.index)
      .map(({ row }) => ({ ...row, payload: { ...row.payload } }));
    if (opts.limit !== undefined) list = list.slice(0, Math.max(0, opts.limit));
    return list;
  }
  countHelpActions(statuses: HelpStatus[]): number {
    return this.helpActions.filter((a) => statuses.includes(a.status)).length;
  }
  updateHelpAction(
    id: string,
    patch: Partial<
      Pick<HelpActionRecord, "status" | "start_tick" | "end_tick" | "target_location" | "applied" | "result_text" | "payload">
    >,
  ): HelpActionRecord | null {
    const row = this.helpActions.find((a) => a.id === id);
    if (!row) return null;
    Object.assign(row, patch);
    if (patch.payload !== undefined) row.payload = { ...patch.payload };
    row.updated_at = new Date(T0).toISOString();
    return { ...row, payload: { ...row.payload } };
  }
  insertHelpEffect(input: {
    help_action_id: string;
    effect_type: string;
    need_key?: NeedKey | null;
    delta?: number | null;
    applied_at?: string;
  }): { inserted: boolean; effect: HelpEffectRecord } {
    const existing = this.helpEffects.find((e) => e.help_action_id === input.help_action_id && e.effect_type === input.effect_type);
    if (existing) return { inserted: false, effect: { ...existing } };
    const row: HelpEffectRecord = {
      id: this.nextId("help_effect"),
      help_action_id: input.help_action_id,
      effect_type: input.effect_type,
      need_key: input.need_key ?? null,
      delta: input.delta ?? null,
      applied_at: input.applied_at ?? new Date(T0).toISOString(),
    };
    this.helpEffects.push(row);
    return { inserted: true, effect: { ...row } };
  }
  listHelpEffects(helpActionId: string): HelpEffectRecord[] {
    return this.helpEffects.filter((e) => e.help_action_id === helpActionId).map((e) => ({ ...e }));
  }
  createVisitorTask(input: {
    visitor_id: string;
    kind: VisitorTaskRecord["kind"];
    title: string;
    status?: VisitorTaskRecord["status"];
    progress?: number;
    payload_json?: string | null;
    created_at?: string;
  }): VisitorTaskRecord {
    const now = input.created_at ?? new Date(T0).toISOString();
    const row: VisitorTaskRecord = {
      id: this.nextId("visitor_task"),
      visitor_id: input.visitor_id,
      kind: input.kind,
      title: input.title,
      status: input.status ?? "queued",
      progress: input.progress ?? 0,
      payload_json: input.payload_json ?? null,
      created_at: now,
      updated_at: now,
      completed_at: null,
    };
    this.visitorTasks.push(row);
    return { ...row };
  }
  getVisitorTask(id: number): VisitorTaskRecord | null {
    const row = this.visitorTasks.find((t) => t.id === id);
    return row ? { ...row } : null;
  }
  listVisitorTasks(opts: { kind?: VisitorTaskRecord["kind"]; status?: VisitorTaskRecord["status"]; limit?: number } = {}): VisitorTaskRecord[] {
    let list = this.visitorTasks
      .filter((t) => (opts.kind ? t.kind === opts.kind : true))
      .filter((t) => (opts.status ? t.status === opts.status : true))
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((t) => ({ ...t }));
    if (opts.limit !== undefined) list = list.slice(0, Math.max(0, opts.limit));
    return list;
  }
  updateVisitorTask(
    id: number,
    patch: Partial<Pick<VisitorTaskRecord, "status" | "progress" | "title" | "payload_json" | "completed_at">>,
  ): VisitorTaskRecord | null {
    const row = this.visitorTasks.find((t) => t.id === id);
    if (!row) return null;
    Object.assign(row, patch);
    row.updated_at = new Date(T0).toISOString();
    return { ...row };
  }

  getKv(key: string): string | null {
    return this.kv.get(key) ?? null;
  }
  setKv(key: string, value: string): void {
    this.kv.set(key, value);
  }
  getCompanionState(): CompanionState | null {
    return this.companion ? { ...this.companion, position: { ...this.companion.position } } : null;
  }
  saveCompanionState(state: CompanionState): void {
    this.companion = { ...state, position: { ...state.position } };
  }
  close(): void {}
}

function makeEngine(
  store = new FakeStore(),
  options: { nowMs?: number; seed?: number } = {},
): WorldEngine {
  return new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 42, ...options });
}

function makeDecision(moves: Array<Record<string, unknown>>, thought = "Ik kijk rustig rond.") {
  return DecisionSchema.parse({
    feeling_words: "Wakker en bedachtzaam",
    thought,
    moves: moves.map((m) => ({ params: {}, speech: null, target: null, why: "Omdat het stil is.", ...m })),
  });
}

const MODEL_META: DecisionMeta = {
  source: "small_model",
  model_name: "test-model",
  prompt_tokens: 100,
  completion_tokens: 50,
  latency_ms: 1234,
  trigger: "startup",
};

function parsePayload(log: ActionLogRecord): Record<string, unknown> {
  return log.payload_json ? (JSON.parse(log.payload_json) as Record<string, unknown>) : {};
}

describe("WorldEngine", () => {
  it("initialiseert op dag 1 18:00 in De Roost met de config-waarden", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    const now = engine.getNow(new Date(T0 + 1000).toISOString());

    expect(now.v).toBe(1);
    expect(now.world.day).toBe(1);
    expect(now.world.clock).toBe("18:00");
    expect(now.world.sleeping).toBe(false);
    expect(now.world.phase).toBe("active");
    expect(now.world.time_scale).toBe(3);
    expect(now.position).toMatchObject({ x: 0, z: -30, location: "roost" });
    expect(now.needs).toEqual({ rest: 0.85, curiosity: 0.55, social: 0.7, expression: 0.65, quiet: 0.8, food: 0.7, stimulation: 0.55 });
    expect(now.doing.action).toBeNull();
    expect(now.doing.label).toBe("Quietly thinking");
    expect(now.doing.progress).toBeNull();
    expect(now.doing.progress_percent).toBeNull();
    expect(now.need_meta).toHaveLength(7);
    expect(now.need_meta.find((m) => m.key === "food")).toMatchObject({ label: "Food", percent: 70, missing: false });
    expect(now.missing).toEqual([]);
    expect(now.help_actions).toEqual([]);
    expect(now.speech_expires_at).toBeNull();
    expect(now.companion.id).toBe("tik");
    expect(now.active_offering_count).toBe(0);
    expect(engine.isSleeping()).toBe(false);
    expect(engine.getWorldDay()).toBe(1);
    expect(store.getAgentState()).not.toBeNull();
  });

  it("laat de wereldklok met 1Hz en 3× snelheid lopen zonder te blokkeren", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    const triggers: TriggerReason[] = [];
    engine.setCallbacks({ onDecisionNeeded: (t) => triggers.push(t) });
    engine.advance(60);
    const now = engine.getNow();
    expect(now.world.minute).toBeCloseTo(1080 + 3, 6);
    expect(now.world.clock).toBe("18:03");
    expect(engine.getTicks()).toBe(60);
    expect(triggers).toContain("idle");
    expect(store.logs.length).toBe(0);
    expect(engine.getNow().position.location).toBe("roost");
  });

  it("draait autonoom door met deterministische fallback en haalt >55% nul-LLM-acties", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    engine.advance(2);
    expect(engine.getNow().doing.action).not.toBeNull();
    engine.advance(500);

    expect(store.logs.length).toBeGreaterThan(2);
    expect(store.logs.some((l) => l.decision_source === "fallback")).toBe(true);
    expect(store.logs.some((l) => l.decision_source === "queued")).toBe(true);
    const zeroLlm = store.logs.filter((l) => l.decision_source !== "small_model" && l.decision_source !== "big_model").length;
    expect(zeroLlm / store.logs.length).toBeGreaterThan(0.55);
    expect(store.logs.every((l) => ["fallback", "queued", "autopilot"].includes(l.decision_source))).toBe(true);
    expect(engine.getTicks()).toBe(502);
  });

  it("voert een LLM-beslissing met auto-walk, tekening, artifact en queued vervolgstap uit", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    const triggers: TriggerReason[] = [];
    const events: RealtimeEvent[] = [];
    engine.setCallbacks({
      onDecisionNeeded: (t) => triggers.push(t),
      onEvent: (e) => events.push(e),
    });

    const decision = makeDecision([
      { action: "draw_in_atelier", target: "atelier", why: "Inkt trekt.", speech: "Even de lijnen laten ademen." },
      { action: "speak_aloud", why: "De gedachte wil naar buiten.", speech: "De nacht is stil." },
    ]);
    const result = engine.applyDecision(decision, MODEL_META);
    expect(result.accepted).toBe(2);
    expect(result.rejected).toEqual([]);
    expect(engine.getNow().doing.action).toBe("walk_to");
    expect(events.some((e) => e.type === "decision")).toBe(true);

    let walkGuard = 0;
    while (engine.getNow().doing.action !== "draw_in_atelier" && walkGuard < 120) {
      engine.advance(1);
      walkGuard += 1;
    }
    expect(engine.getNow().position.location).toBe("atelier");
    expect(engine.getNow().doing.action).toBe("draw_in_atelier");
    expect(store.logs.some((l) => l.action_type === "walk_to" && l.decision_source === "queued" && l.target_location === "atelier")).toBe(true);

    engine.advance(90);
    expect(store.artifacts.length).toBe(1);
    const artifact = store.artifacts[0]!;
    expect(artifact.kind).toBe("drawing");
    expect(artifact.world_day).toBe(1);
    expect(artifact.title.startsWith("Schets:")).toBe(true);
    const drawing = JSON.parse(artifact.content) as { type: string; shapes: unknown[] };
    expect(drawing.type).toBe("drawing");
    expect(drawing.shapes.length).toBeGreaterThan(10);

    const drawLog = store.logs.find((l) => l.action_type === "draw_in_atelier")!;
    expect(drawLog.decision_source).toBe("small_model");
    expect(drawLog.model_name).toBe("test-model");
    expect(drawLog.prompt_tokens).toBe(100);
    expect(drawLog.completion_tokens).toBe(50);
    expect(drawLog.latency_ms).toBe(1234);
    expect(drawLog.speech).toBe("Even de lijnen laten ademen.");
    expect(drawLog.reason_why).toBe("Inkt trekt.");
    const payload = parsePayload(drawLog);
    expect(payload.artifact_id).toBe(artifact.id);
    const outcome = payload.outcome as { mood_before: number; mood_after: number; energy_before: number; energy_after: number };
    expect(outcome.mood_after).toBeGreaterThan(outcome.mood_before);
    // Tekenen verlaagt de rust licht (rest -0.08), dus energy daalt mee.
    expect(outcome.energy_after).toBeLessThan(outcome.energy_before);
    expect(events.some((e) => e.type === "artifact")).toBe(true);
    expect(events.some((e) => e.type === "speech")).toBe(true);
    expect(events.some((e) => e.type === "state")).toBe(true);

    // Na de tekenactie volgt eerst een pauze; daarna start de queued stap.
    expect(engine.getNow().doing.action).toBe("idle_micro");
    engine.advance(22);
    expect(engine.getNow().doing.action).toBe("speak_aloud");
    engine.advance(15);
    const speakLog = store.logs.find((l) => l.action_type === "speak_aloud")!;
    expect(speakLog.decision_source).toBe("queued");
    expect(speakLog.model_name).toBeNull();
    expect(speakLog.prompt_tokens).toBeNull();
    expect(speakLog.speech).toBe("De nacht is stil.");
    expect(triggers).toContain("action_complete");
    expect(engine.getNow().speech).toBe("De nacht is stil.");
  });

  it("weigert ongeldige acties en voert alleen geldige moves uit", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    const triggers: TriggerReason[] = [];
    engine.setCallbacks({ onDecisionNeeded: (t) => triggers.push(t) });

    const invalid = engine.applyDecision(
      makeDecision([
        { action: "reply_to_offering", target: "shrine" },
        { action: "help_tik" },
        { action: "walk_to", target: "roost" },
      ]),
      MODEL_META,
    );
    expect(invalid.accepted).toBe(0);
    expect(invalid.rejected).toHaveLength(3);
    expect(invalid.rejected.map((r) => r.reason).join(" | ")).toMatch(/openstaand|Tik|al op die locatie/);
    expect(engine.getNow().doing.action).toBeNull();

    const mixed = engine.applyDecision(
      makeDecision([
        { action: "draw_in_atelier", target: "pond" },
        { action: "verzin_een_actie" },
        { action: "speak_aloud", speech: "Ik zei iets." },
      ]),
      { source: "fallback", trigger: "idle" },
    );
    expect(mixed.accepted).toBe(1);
    expect(mixed.rejected).toHaveLength(2);
    expect(engine.getNow().doing.action).toBe("speak_aloud");
    engine.advance(15);
    const log = store.logs.find((l) => l.action_type === "speak_aloud")!;
    expect(log.decision_source).toBe("fallback");
  });

  it("verwerkt een bezoekersbriefje met antwoord, Waiting Room-taak en afwijzing", () => {
    const store = new FakeStore();
    const offering = store.createOffering({
      visitor_name: "Merlijn",
      message: "Kun je een tekening van de maan maken?",
      attachment_url: null,
    });
    const engine = makeEngine(store);
    const triggers: TriggerReason[] = [];
    const events: RealtimeEvent[] = [];
    engine.setCallbacks({ onDecisionNeeded: (t) => triggers.push(t), onEvent: (e) => events.push(e) });

    const available = engine.getAvailableActions().map((a) => a.action);
    expect(available).toContain("reply_to_offering");
    expect(engine.getDecisionContext("offering").active_requests).toEqual([
      {
        id: offering.id,
        offering_id: offering.id,
        visitor_name: "Merlijn",
        message: "Kun je een tekening van de maan maken?",
      },
    ]);

    const res = engine.applyDecision(
      makeDecision([
        {
          action: "reply_to_offering",
          target: "shrine",
          params: { offering_id: offering.id },
          why: "Dit briefje vraagt om antwoord.",
          speech: "I will catch the moon in copper.",
        },
      ]),
      { ...MODEL_META, trigger: "offering" },
    );
    expect(res.accepted).toBe(1);
    expect(engine.getNow().doing.action).toBe("walk_to");
    engine.advance(180);

    const updated = store.getOffering(offering.id)!;
    expect(updated.status).toBe("kept");
    expect(updated.agent_reply).toBe("I will catch the moon in copper.");
    expect(updated.reviewed_at).not.toBeNull();
    expect(store.tasks).toHaveLength(1);
    expect(store.tasks[0]).toMatchObject({
      offering_id: offering.id,
      requester_name: "Merlijn",
      status: "accepted",
    });
    expect(store.tasks[0]!.task_summary).toContain("maan");
    const replyLog = store.logs.find((l) => l.action_type === "reply_to_offering")!;
    expect(replyLog.decision_source).toBe("small_model");
    expect(parsePayload(replyLog).offering_id).toBe(offering.id);
    expect(parsePayload(replyLog).waiting_room_task_id).toBe(store.tasks[0]!.id);
    expect(events.some((e) => e.type === "offering")).toBe(true);

    // Tweede briefje wordt afgewezen en levert geen taak op.
    const second = store.createOffering({ visitor_name: "Bezoeker", message: "Kun je dit doen?", attachment_url: null });
    const rejectDecision = engine.applyDecision(
      makeDecision([
        {
          action: "reply_to_offering",
          params: { offering_id: second.id, reject: true },
          why: "Dit is geen echte vraag.",
          speech: "Nee.",
        },
      ]),
      { ...MODEL_META, trigger: "offering" },
    );
    expect(rejectDecision.accepted).toBe(1);
    engine.advance(62);
    const rejected = store.getOffering(second.id)!;
    expect(rejected.status).toBe("rejected");
    expect(rejected.agent_reply).toBe("Nee.");
    expect(store.tasks).toHaveLength(1);
  });

  it("ontgrendelt help_tik pas als Tik omgerold is en zet hem weer rechtop", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    const triggers: TriggerReason[] = [];
    engine.setCallbacks({ onDecisionNeeded: (t) => triggers.push(t) });
    expect(engine.getAvailableActions().some((a) => a.action === "help_tik")).toBe(false);

    const flipped = engine.forceCompanionFlip();
    expect(flipped.mode).toBe("flipped");
    expect(triggers).toContain("companion_flipped");
    const helpAction = engine.getAvailableActions().find((a) => a.action === "help_tik");
    expect(helpAction).toBeDefined();
    expect(helpAction!.target).toBe(flipped.location);

    const res = engine.applyDecision(
      makeDecision([{ action: "help_tik", why: "Tik ligt op zijn rug." }]),
      { ...MODEL_META, trigger: "companion_flipped" },
    );
    expect(res.accepted).toBe(1);
    // De grotere wereld kan een langere wandeling naar Tik vragen; laat de actie afronden.
    engine.advance(150);
    expect(engine.getCompanionState().mode).toBe("roaming");
    expect(engine.getCompanionState().flipped_since_minute).toBeNull();
    const log = store.logs.find((l) => l.action_type === "help_tik")!;
    expect(log).toBeDefined();
    expect(log.decision_source).toBe("small_model");
    const extra = parsePayload(log);
    expect((extra.companion as CompanionState).mode).toBe("roaming");

    const again = engine.applyDecision(makeDecision([{ action: "help_tik" }]), MODEL_META);
    expect(again.accepted).toBe(0);
    expect(again.rejected[0]!.reason).toMatch(/Tik ligt niet op zijn rug/);
  });

  it("gaat om 09:00 slapen, roept onSleepBegan eenmalig per cyclus en wordt om 16:00 wakker", () => {
    const store = new FakeStore();
    // Versnelde testklok (24×, day_length_sec 3600) zodat de cyclus in duizend ticks past;
    // productie draait op 3× (day_length_sec 28800, zie sim.time.test.ts).
    const fastConfig = {
      ...config,
      character: {
        ...config.character,
        rhythm: { ...config.character.rhythm, day_length_sec: 3600 },
      },
    };
    const engine = new WorldEngine(fastConfig, store, { nowMs: T0, tickMs: 1000, seed: 42 });
    const sleepCycles: number[] = [];
    engine.setCallbacks({
      onSleepBegan: (day) => sleepCycles.push(day),
      onDecisionNeeded: (trigger) => engine.applyFallback(trigger),
    });

    let guard = 0;
    while (!engine.isSleeping() && guard < 20000) {
      engine.tick();
      guard += 1;
    }
    expect(engine.isSleeping()).toBe(true);
    expect(sleepCycles).toHaveLength(1);
    expect(sleepCycles[0]).toBe(2);

    const asleep = engine.getNow();
    expect(asleep.world.day).toBe(2);
    expect(asleep.world.sleeping).toBe(true);
    expect(asleep.world.phase).toBe("sleep");
    expect(asleep.world.time_scale).toBe(24);
    expect(asleep.doing.action).toBe("rest_at_roost");
    expect(asleep.world.clock).toMatch(/^09:0/);
    expect(asleep.position.location).toBe("roost");
    expect(engine.getAvailableActions()).toEqual([]);
    const restAtSleep = asleep.needs.rest;

    engine.advance(100);
    expect(sleepCycles).toHaveLength(1);
    // Rust herstelt tijdens slaap (vervulling stijgt).
    expect(engine.getNow().needs.rest).toBeGreaterThanOrEqual(restAtSleep);
    expect(engine.getNow().world.sleeping).toBe(true);

    let wakeGuard = 0;
    while (engine.isSleeping() && wakeGuard < 3000) {
      engine.tick();
      wakeGuard += 1;
    }
    expect(engine.isSleeping()).toBe(false);
    expect(sleepCycles).toHaveLength(1);
    const awake = engine.getNow();
    expect(awake.world.day).toBe(2);
    expect(awake.world.time_scale).toBe(24);
    expect(awake.world.clock).toMatch(/^16:0/);
    expect(awake.world.sleeping).toBe(false);
  });

  it("herstelt een lopende wandeling en actie na een herstart", () => {
    const store = new FakeStore();
    const engine1 = makeEngine(store);
    engine1.setCallbacks({ onDecisionNeeded: () => {} });
    const res = engine1.applyDecision(makeDecision([{ action: "draw_in_atelier", why: "Verder met de schets." }]), MODEL_META);
    expect(res.accepted).toBe(1);
    engine1.advance(3);
    expect(engine1.getNow().doing.action).toBe("walk_to");
    expect(store.getAgentState()!.current_action).toBe("walk_to");

    const engine2 = makeEngine(store, { nowMs: T0 + 3000 });
    expect(engine2.getTicks()).toBe(3);
    expect(engine2.getNow().doing.action).toBe("walk_to");
    engine2.setCallbacks({ onDecisionNeeded: () => {} });
    let resumeGuard = 0;
    while (engine2.getNow().doing.action !== "draw_in_atelier" && resumeGuard < 120) {
      engine2.advance(1);
      resumeGuard += 1;
    }
    expect(engine2.getNow().position.location).toBe("atelier");
    expect(engine2.getNow().doing.action).toBe("draw_in_atelier");
    engine2.advance(90);
    expect(store.artifacts.filter((a) => a.kind === "drawing")).toHaveLength(1);
    const drawLog = store.logs.find((l) => l.action_type === "draw_in_atelier")!;
    expect(drawLog.model_name).toBe("test-model");
    expect(drawLog.decision_source).toBe("small_model");

    // Ook een lopende gewone actie hervat correct.
    const storeB = new FakeStore();
    const a = makeEngine(storeB);
    a.setCallbacks({ onDecisionNeeded: () => {} });
    a.applyDecision(makeDecision([{ action: "speak_aloud", speech: "Blijf staan." }]), MODEL_META);
    a.advance(5);
    expect(a.getNow().doing.action).toBe("speak_aloud");
    const b = makeEngine(storeB, { nowMs: T0 + 5000 });
    b.setCallbacks({ onDecisionNeeded: () => {} });
    b.advance(10);
    const speak = storeB.logs.find((l) => l.action_type === "speak_aloud")!;
    expect(speak).toBeDefined();
    expect(speak.speech).toBe("Blijf staan.");
    expect(storeB.logs.filter((l) => l.action_type === "speak_aloud")).toHaveLength(1);
  });

  it("accepteert canonieke v2.1-acties direct", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    engine.setCallbacks({ onDecisionNeeded: () => undefined });
    const res = engine.applyDecision(
      makeDecision([{ action: "sketch_atelier", target: "atelier", why: "I want to sketch what I noticed." }]),
      MODEL_META,
    );
    expect(res.accepted).toBe(1);
    expect(res.rejected).toEqual([]);
    expect(engine.getNow().doing.action).toBe("walk_to");
  });

  it("is deterministisch voor dezelfde seed en invoer", () => {
    const storeA = new FakeStore();
    const storeB = new FakeStore();
    const a = makeEngine(storeA, { seed: 777 });
    const b = makeEngine(storeB, { seed: 777 });
    a.advance(420);
    b.advance(420);
    expect(a.getNow()).toEqual(b.getNow());
    expect(a.getCompanionState()).toEqual(b.getCompanionState());
    expect(storeA.logs.map((l) => [l.action_type, l.world_day, l.world_minute, l.decision_source])).toEqual(
      storeB.logs.map((l) => [l.action_type, l.world_day, l.world_minute, l.decision_source]),
    );
    expect(storeA.artifacts.map((x) => [x.kind, x.title, x.content])).toEqual(storeB.artifacts.map((x) => [x.kind, x.title, x.content]));
  });

  it("levert een volledige DecisionContext met beschikbare acties en begrensde lijsten", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    store.insertMemory({ text: "De vijver was stil vandaag.", kind: "episodic" as MemoryKind, strength: 0.8, created_day: 1 });
    store.upsertBelief({ text: "Stilte helpt om te zien.", confidence: 0.7, evidenceDelta: 2 });
    store.upsertCausalLearning({
      action_type: "draw_in_atelier",
      location_id: "atelier",
      effect_summary: "Tekenen maakt de geest lichter.",
      avg_mood_delta: 0.2,
      avg_energy_delta: 0.05,
      borne_out_count: 3,
    });
    store.insertArtifact({ kind: "compass", title: "Kompas", content: "Waar gaat de nacht heen?", world_day: 1 });

    const ctx = engine.getDecisionContext("action_complete");
    expect(ctx.location).toBe("roost");
    expect(ctx.nearby).toEqual(expect.arrayContaining(["roost", "market_junction", "pond"]));
    expect(ctx.available_actions.some((a) => a.action === "draw_in_atelier" && a.target === "atelier")).toBe(true);
    expect(ctx.available_actions.some((a) => a.action === "walk_to" && a.target === "pond")).toBe(true);
    expect(ctx.available_actions.some((a) => a.action === "reply_to_offering")).toBe(false);
    expect(ctx.available_actions.some((a) => a.action === "help_tik")).toBe(false);
    expect(ctx.top_memories).toHaveLength(1);
    expect(ctx.top_memories[0]!.text).toContain("vijver");
    expect(ctx.causal_hints).toHaveLength(1);
    expect(ctx.causal_hints[0]!.borne_out_count).toBe(3);
    expect(ctx.current_compass).toContain("Waar gaat de nacht");
    expect(ctx.current_beliefs[0]!.text).toContain("Stilte");
    expect(ctx.recent_moves.length).toBeLessThanOrEqual(5);
    expect(ctx.sleeping).toBe(false);
    expect(ctx.clock).toBe("18:00");
  });

  it("maakt bij run_floppy een zichtbaar Mandelbrot-floppy-artifact", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    const result = engine.applyDecision(
      makeDecision([{ action: "run_floppy", target: "terminal", why: "De floppy zoemt." }]),
      MODEL_META,
    );
    expect(result.accepted).toBe(1);
    let guard = 0;
    while (engine.getNow().doing.action !== "run_floppy" && guard < 300) {
      engine.advance(1);
      guard += 1;
    }
    expect(engine.getNow().doing.action).toBe("run_floppy");
    guard = 0;
    while (engine.getNow().doing.action === "run_floppy" && guard < 200) {
      engine.advance(1);
      guard += 1;
    }
    expect(store.artifacts.length).toBeGreaterThanOrEqual(1);
    const artifact = store.artifacts.find((a) => a.title.startsWith("Floppy:"));
    expect(artifact).toBeTruthy();
    expect(artifact!.kind).toBe("code");
    const content = JSON.parse(artifact!.content) as { type: string; title: string; html: string; description: string };
    expect(content.type).toBe("code");
    expect(content.title).toMatch(/Mandelbrot/);
    expect(content.html).toContain("Mandelbrot");
    expect(content.html).toContain("<pre id=\"ascii\"");
    expect(content.description).toMatch(/floppy/i);
    const floppyLog = store.logs.find((l) => l.action_type === "run_floppy")!;
    expect(floppyLog.speech).toBeTruthy();
    const payload = JSON.parse(floppyLog.payload_json ?? "{}") as { artifact_id?: number; floppy?: { mandelbrot?: boolean } };
    expect(payload.artifact_id).toBe(artifact!.id);
    expect(payload.floppy?.mandelbrot).toBe(true);
  });

  it("geeft use_payphone echte gespreksinhoud in spraak en payload", () => {
    const store = new FakeStore();
    const engine = makeEngine(store);
    const result = engine.applyDecision(
      makeDecision([{ action: "use_payphone", target: "payphone", why: "De telefoon gaat." }]),
      MODEL_META,
    );
    expect(result.accepted).toBe(1);
    let guard = 0;
    while (engine.getNow().doing.action !== "use_payphone" && guard < 400) {
      engine.advance(1);
      guard += 1;
    }
    expect(engine.getNow().doing.action).toBe("use_payphone");
    guard = 0;
    while (engine.getNow().doing.action === "use_payphone" && guard < 200) {
      engine.advance(1);
      guard += 1;
    }
    const log = store.logs.find((l) => l.action_type === "use_payphone");
    expect(log).toBeTruthy();
    expect((log!.speech ?? "").length).toBeGreaterThan(10);
    const payload = JSON.parse(log!.payload_json ?? "{}") as {
      payphone?: { caller?: string; line?: string; transcript?: string[] };
    };
    expect(payload.payphone?.caller).toBeTruthy();
    expect(payload.payphone?.line?.length ?? 0).toBeGreaterThan(20);
    expect(payload.payphone?.line).toMatch(/[A-Za-z].*[.,!]/);
    expect(payload.payphone?.line).not.toBe("The horn cracks. Someone is far away.");
    expect((payload.payphone?.transcript ?? []).length).toBeGreaterThanOrEqual(2);
    expect(log!.speech).toBe(payload.payphone?.line);
  });
});
