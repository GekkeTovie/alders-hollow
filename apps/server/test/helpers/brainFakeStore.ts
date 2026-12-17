import type {
  ActionLogRecord,
  ArtifactKind,
  ArtifactRecord,
  BeliefRecord,
  CausalLearningRecord,
  CharacterCore,
  CharacterSheetLine,
  CompanionState,
  HelpActionRecord,
  HelpEffectRecord,
  HelpKind,
  HelpStatus,
  InterestRecord,
  InterestStage,
  LlmCallRecord,
  MemoryRecord,
  NeedKey,
  OfferingRecord,
  PersistedAgentState,
  VisitorTaskRecord,
  WaitingRoomTaskRecord,
} from "@alders-hollow/shared";
import type {
  ActionLogInput,
  ActionLogQuery,
  LlmCallInput,
  MemoryInput,
  WorldStore,
} from "../../src/contracts";

/** In-memory WorldStore voor breintests; volgt dezelfde semantiek als de SQLite-store. */
export class FakeBrainStore implements WorldStore {
  private nextId = 1;
  private agentState: PersistedAgentState | null = null;
  sheetLines: CharacterSheetLine[] = [];
  memories: MemoryRecord[] = [];
  beliefs: BeliefRecord[] = [];
  causalLearnings: CausalLearningRecord[] = [];
  interests: InterestRecord[] = [];
  actionLogs: ActionLogRecord[] = [];
  offerings: OfferingRecord[] = [];
  waitingRoom: WaitingRoomTaskRecord[] = [];
  artifacts: ArtifactRecord[] = [];
  llmCalls: LlmCallRecord[] = [];
  helpActions: HelpActionRecord[] = [];
  helpEffects: HelpEffectRecord[] = [];
  visitorTasks: VisitorTaskRecord[] = [];
  kv = new Map<string, string>();
  companion: CompanionState | null = null;

  private id(): number {
    const value = this.nextId;
    this.nextId += 1;
    return value;
  }

  private now(): string {
    return new Date().toISOString();
  }

  getAgentState(): PersistedAgentState | null {
    return this.agentState ? { ...this.agentState } : null;
  }

  saveAgentState(state: PersistedAgentState): void {
    this.agentState = { ...state };
  }

  initLockedSheet(sheet: CharacterCore["character_sheet_locked"], nowIso: string = this.now()): void {
    for (const section of ["core", "drives", "quirks", "fears"] as const) {
      for (const text of sheet[section]) {
        if (this.sheetLines.some((l) => l.locked === 1 && l.text === text)) continue;
        this.insertSheetLine({ section, text, locked: true, active: true, created_at: nowIso });
      }
    }
  }

  getSheetLines(opts?: { activeOnly?: boolean }): CharacterSheetLine[] {
    return this.sheetLines
      .filter((l) => (opts?.activeOnly ? l.active === 1 : true))
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((l) => ({ ...l }));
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
    const row: CharacterSheetLine = {
      id: this.id(),
      section: input.section,
      text: input.text,
      locked: input.locked ? 1 : 0,
      evidence_nights: input.evidence_nights ?? 0,
      last_confirmed_day: input.last_confirmed_day ?? null,
      created_at: input.created_at ?? this.now(),
      active: input.active === false ? 0 : 1,
    };
    this.sheetLines.push(row);
    return { ...row };
  }

  updateSheetLine(id: number, patch: Partial<Pick<CharacterSheetLine, "evidence_nights" | "last_confirmed_day" | "active" | "text">>): void {
    const row = this.sheetLines.find((l) => l.id === id);
    if (!row) return;
    Object.assign(row, patch);
  }

  getMemories(opts?: { includeArchived?: boolean; limit?: number }): MemoryRecord[] {
    const rows = this.memories
      .filter((m) => (opts?.includeArchived ? true : !m.archived))
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((m) => ({ ...m }));
    return opts?.limit ? rows.slice(0, opts.limit) : rows;
  }

  countActiveMemories(): number {
    return this.memories.filter((m) => !m.archived).length;
  }

  countArchivedMemories(): number {
    return this.memories.filter((m) => !!m.archived).length;
  }

  insertMemory(input: MemoryInput): MemoryRecord {
    const row: MemoryRecord = {
      id: this.id(),
      text: input.text,
      kind: input.kind,
      strength: input.strength,
      recalled: 0,
      created_day: input.created_day,
      created_at: input.created_at ?? this.now(),
      last_recalled_at: null,
      archived: 0,
      archived_at: null,
      meta_json: input.meta_json ?? null,
    };
    if (input.partition) (row as MemoryRecord & { partition?: string }).partition = input.partition;
    this.memories.push(row);
    return { ...row };
  }

  updateMemory(id: number, patch: Partial<Pick<MemoryRecord, "recalled" | "last_recalled_at" | "strength" | "archived" | "archived_at">>): void {
    const row = this.memories.find((m) => m.id === id);
    if (!row) return;
    Object.assign(row, patch);
  }

  getBeliefs(): BeliefRecord[] {
    return this.beliefs.slice().sort((a, b) => b.evidence - a.evidence || b.confidence - a.confidence).map((b) => ({ ...b }));
  }

  upsertBelief(input: { text: string; confidence: number; evidenceDelta: number; updated_at?: string }): BeliefRecord {
    const text = input.text.replace(/\s+/g, " ").trim();
    const confidence = Math.max(0, Math.min(1, input.confidence));
    const existing = this.beliefs.find((b) => b.text.toLowerCase() === text.toLowerCase());
    if (existing) {
      existing.confidence = confidence;
      existing.evidence += Math.max(0, Math.round(input.evidenceDelta));
      existing.updated_at = input.updated_at ?? this.now();
      return { ...existing };
    }
    const row: BeliefRecord = {
      id: this.id(),
      text,
      confidence,
      evidence: Math.max(1, Math.round(input.evidenceDelta)),
      updated_at: input.updated_at ?? this.now(),
    };
    this.beliefs.push(row);
    return { ...row };
  }

  getCausalLearnings(): CausalLearningRecord[] {
    return this.causalLearnings.slice().sort((a, b) => b.borne_out_count - a.borne_out_count).map((c) => ({ ...c }));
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
    const existing = this.causalLearnings.find((c) => c.action_type === input.action_type && c.location_id === input.location_id);
    if (existing) {
      Object.assign(existing, input, { updated_at: input.updated_at ?? this.now() });
      return { ...existing };
    }
    const row: CausalLearningRecord = {
      id: this.id(),
      action_type: input.action_type,
      location_id: input.location_id,
      effect_summary: input.effect_summary,
      avg_mood_delta: input.avg_mood_delta,
      avg_energy_delta: input.avg_energy_delta,
      borne_out_count: input.borne_out_count,
      updated_at: input.updated_at ?? this.now(),
    };
    this.causalLearnings.push(row);
    return { ...row };
  }

  getInterests(): InterestRecord[] {
    return this.interests.slice().sort((a, b) => b.momentum - a.momentum || a.topic.localeCompare(b.topic)).map((i) => ({ ...i }));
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
    const row: InterestRecord = { id: this.id(), ...input };
    this.interests.push(row);
    return { ...row };
  }

  updateInterest(id: number, patch: Partial<Pick<InterestRecord, "stage" | "momentum" | "last_touched_day" | "history_json">>): void {
    const row = this.interests.find((i) => i.id === id);
    if (row) Object.assign(row, patch);
  }

  insertActionLog(input: ActionLogInput): ActionLogRecord {
    const row: ActionLogRecord = {
      id: this.id(),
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
      created_at: input.created_at ?? this.now(),
    };
    this.actionLogs.push(row);
    return { ...row };
  }

  listActionLogs(query: ActionLogQuery = {}): ActionLogRecord[] {
    let rows = this.actionLogs.slice();
    if (query.sinceDay !== undefined) rows = rows.filter((l) => l.world_day >= query.sinceDay!);
    if (query.day !== undefined) rows = rows.filter((l) => l.world_day === query.day);
    if (query.sinceIso !== undefined) rows = rows.filter((l) => l.created_at >= query.sinceIso!);
    rows.sort((a, b) => b.id - a.id);
    if (query.limit !== undefined) rows = rows.slice(0, Math.max(0, query.limit));
    return rows.map((l) => ({ ...l }));
  }

  countActionLogsToday(worldDay: number): number {
    return this.actionLogs.filter((l) => l.world_day === worldDay).length;
  }

  countDistinctWorldDays(): number {
    return new Set(this.actionLogs.map((l) => l.world_day)).size;
  }

  createOffering(input: { visitor_name: string; message: string; attachment_url?: string | null }): OfferingRecord {
    const row: OfferingRecord = {
      id: this.id(),
      visitor_name: input.visitor_name,
      message: input.message,
      attachment_url: input.attachment_url ?? null,
      status: "pending",
      agent_reply: null,
      created_at: this.now(),
      reviewed_at: null,
    };
    this.offerings.push(row);
    return { ...row };
  }

  getOffering(id: number): OfferingRecord | null {
    const row = this.offerings.find((o) => o.id === id);
    return row ? { ...row } : null;
  }

  listOfferings(opts?: { status?: OfferingRecord["status"]; limit?: number }): OfferingRecord[] {
    let rows = this.offerings.slice().sort((a, b) => b.id - a.id);
    if (opts?.status) rows = rows.filter((o) => o.status === opts.status);
    if (opts?.limit !== undefined) rows = rows.slice(0, Math.max(0, opts.limit));
    return rows.map((o) => ({ ...o }));
  }

  updateOffering(id: number, patch: Partial<Pick<OfferingRecord, "status" | "agent_reply" | "reviewed_at">>): OfferingRecord {
    const row = this.offerings.find((o) => o.id === id);
    if (!row) throw new Error(`offerings.id ${id} bestaat niet`);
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
    status?: WaitingRoomTaskRecord["status"];
  }): WaitingRoomTaskRecord {
    const now = this.now();
    const row: WaitingRoomTaskRecord = {
      id: this.id(),
      offering_id: input.offering_id,
      requester_name: input.requester_name,
      task_summary: input.task_summary,
      status: input.status ?? "offered",
      created_at: now,
      updated_at: now,
    };
    this.waitingRoom.push(row);
    return { ...row };
  }

  listWaitingRoomTasks(limit = 20): WaitingRoomTaskRecord[] {
    return this.waitingRoom.slice().sort((a, b) => b.id - a.id).slice(0, limit).map((t) => ({ ...t }));
  }

  updateWaitingRoomTask(id: number, patch: Partial<Pick<WaitingRoomTaskRecord, "status" | "task_summary">>): void {
    const row = this.waitingRoom.find((t) => t.id === id);
    if (row) Object.assign(row, patch, { updated_at: this.now() });
  }

  insertArtifact(input: { kind: ArtifactKind; title: string; content: string; world_day: number; created_at?: string }): ArtifactRecord {
    const row: ArtifactRecord = {
      id: this.id(),
      kind: input.kind,
      title: input.title,
      content: input.content,
      world_day: input.world_day,
      created_at: input.created_at ?? this.now(),
    };
    this.artifacts.push(row);
    return { ...row };
  }

  listArtifacts(opts?: { kind?: ArtifactKind; limit?: number }): ArtifactRecord[] {
    let rows = this.artifacts.slice().sort((a, b) => b.id - a.id);
    if (opts?.kind) rows = rows.filter((a) => a.kind === opts.kind);
    if (opts?.limit !== undefined) rows = rows.slice(0, Math.max(0, opts.limit));
    return rows.map((a) => ({ ...a }));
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
      id: this.id(),
      world_day: input.world_day,
      tier: input.tier,
      model_name: input.model_name,
      prompt_tokens: input.prompt_tokens,
      completion_tokens: input.completion_tokens,
      latency_ms: input.latency_ms,
      ok: input.ok ? 1 : 0,
      outcome: input.outcome,
      created_at: input.created_at ?? this.now(),
    });
  }

  listLlmCallsSince(sinceIso: string): LlmCallRecord[] {
    return this.llmCalls.filter((c) => c.created_at >= sinceIso).sort((a, b) => b.id - a.id).map((c) => ({ ...c }));
  }

  countLlmCallsToday(worldDay: number): { calls: number; prompt: number; completion: number } {
    const rows = this.llmCalls.filter((c) => c.world_day === worldDay);
    return {
      calls: rows.length,
      prompt: rows.reduce((sum, c) => sum + c.prompt_tokens, 0),
      completion: rows.reduce((sum, c) => sum + c.completion_tokens, 0),
    };
  }

  countDecisionSourcesSince(sinceIso: string): { source: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const log of this.actionLogs) {
      if (log.created_at < sinceIso) continue;
      counts.set(log.decision_source, (counts.get(log.decision_source) ?? 0) + 1);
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
    const now = input.created_at ?? this.now();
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
    let rows = this.helpActions
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => (opts.statuses && opts.statuses.length > 0 ? opts.statuses.includes(row.status) : true))
      .filter(({ row }) => (opts.kind ? row.kind === opts.kind : true))
      .sort((a, b) => b.row.created_at.localeCompare(a.row.created_at) || b.index - a.index)
      .map(({ row }) => ({ ...row, payload: { ...row.payload } }));
    if (opts.limit !== undefined) rows = rows.slice(0, Math.max(0, opts.limit));
    return rows;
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
    row.updated_at = this.now();
    return { ...row, payload: { ...row.payload } };
  }

  insertHelpEffect(input: {
    help_action_id: string;
    effect_type: string;
    need_key?: NeedKey | null;
    delta?: number | null;
    applied_at?: string;
  }): { inserted: boolean; effect: HelpEffectRecord } {
    const existing = this.helpEffects.find(
      (e) => e.help_action_id === input.help_action_id && e.effect_type === input.effect_type,
    );
    if (existing) return { inserted: false, effect: { ...existing } };
    const row: HelpEffectRecord = {
      id: this.id(),
      help_action_id: input.help_action_id,
      effect_type: input.effect_type,
      need_key: input.need_key ?? null,
      delta: input.delta ?? null,
      applied_at: input.applied_at ?? this.now(),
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
    const now = input.created_at ?? this.now();
    const row: VisitorTaskRecord = {
      id: this.id(),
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
    let rows = this.visitorTasks
      .filter((t) => (opts.kind ? t.kind === opts.kind : true))
      .filter((t) => (opts.status ? t.status === opts.status : true))
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((t) => ({ ...t }));
    if (opts.limit !== undefined) rows = rows.slice(0, Math.max(0, opts.limit));
    return rows;
  }

  updateVisitorTask(
    id: number,
    patch: Partial<Pick<VisitorTaskRecord, "status" | "progress" | "title" | "payload_json" | "completed_at">>,
  ): VisitorTaskRecord | null {
    const row = this.visitorTasks.find((t) => t.id === id);
    if (!row) return null;
    Object.assign(row, patch);
    row.updated_at = this.now();
    return { ...row };
  }

  getKv(key: string): string | null {
    return this.kv.get(key) ?? null;
  }

  setKv(key: string, value: string): void {
    this.kv.set(key, value);
  }

  getCompanionState(): CompanionState | null {
    return this.companion ? structuredClone(this.companion) : null;
  }

  saveCompanionState(state: CompanionState): void {
    this.companion = structuredClone(state);
  }

  close(): void {
    // niets op te ruimen
  }
}
