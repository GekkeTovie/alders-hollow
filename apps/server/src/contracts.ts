import type {
  ActiveEffect,
  AlchemyRecipe,
  CraftingStation,
  EffectModifiers,
  InventoryItem,
  InventorySource,
  ItemCatalogEntry,
  ItemCategory,
  MakerRequestV21Draft,
  MemoryPartition,
  StorageSlot,
  TrellisAssetJob,
  TrellisJobStatus,
  TrellisTargetType,
  WantChannel,
  WantRequestType,
  WantStatus,
  WeatherKind,
  ActionLogRecord,
  ArtifactKind,
  ArtifactRecord,
  BeliefRecord,
  CausalLearningRecord,
  CharacterCore,
  CharacterSheetLine,
  CompanionState,
  Decision,
  DecisionSource,
  HelpActionRecord,
  HelpEffectRecord,
  HelpKind,
  HelpStatus,
  InterestRecord,
  InterestStage,
  LlmCallRecord,
  MemoryKind,
  MemoryRecord,
  MissingNeed,
  NeedKey,
  Needs,
  NowResponse,
  OfferingRecord,
  OfferingStatus,
  PersistedAgentState,
  RealtimeEvent,
  VisitorTaskRecord,
  WaitingRoomStatus,
  WaitingRoomTaskRecord,
} from "@alders-hollow/shared";

/* ------------------------------ Kennis-index ----------------------------- */

export type KnowledgeKind = "memory" | "sheet" | "belief" | "causal" | "interest";

export interface KnowledgeHit {
  kind: KnowledgeKind;
  ref_id: string;
  title: string;
  summary: string;
  detail: string;
  score: number;
}

/** One compact, discoverable interest in Alder's library (details fetched only on lookup). */
export interface InterestLibraryEntry {
  id: string;
  topic: string;
  summary: string;
  detail: string;
  locations: string[];
  actions: string[];
  tags: string[];
  spark: string;
  /** Short factual statements for base-library topics; returned only on lookup. */
  facts?: string[];
  /** How often Alder looked this entry up or chose it. */
  reads?: number;
  last_read_at?: string | null;
}

/* ------------------------------- Database ------------------------------- */

export interface MemoryInput {
  text: string;
  kind: MemoryKind;
  strength: number;
  created_day: number;
  created_at?: string;
  meta_json?: string | null;
  /** v2.1 hard partition. When omitted the legacy memory kind is used. */
  partition?: MemoryPartition;
}

export interface MemoryRecordV21 extends MemoryRecord {
  partition: MemoryPartition;
}

export interface MemoryEvictionRecord {
  id: number;
  evicted_memory_id: number;
  partition: MemoryPartition;
  evicted_text: string;
  final_score: number;
  replaced_by_memory_id: number | null;
  world_day: number;
  evicted_at: string;
}

export interface HobbySkillRecord {
  topic: string;
  skill_tier: number;
  xp: number;
  taste_notes: string;
  last_self_critique: string | null;
  updated_at: string;
}

export interface BrainThreadRecord {
  id: number;
  kind: "intention" | "question" | "visitor_request" | "maker_request";
  title: string;
  summary: string;
  status: "open" | "active" | "completed" | "rejected" | "faded";
  priority: number;
  created_day: number;
  updated_at: string;
}

export interface VisitorPromiseRecord {
  id: number;
  offering_id: number | null;
  visitor_name: string;
  promise_text: string;
  recalled_count: number;
  status: "open" | "fulfilled" | "faded";
  created_at: string;
}

export interface MakerRequestRecordV21 {
  id: number;
  request_type: WantRequestType;
  title: string;
  channel: WantChannel;
  reason_boredom: string;
  first_experiment: string;
  world_fit: string;
  status: WantStatus;
  maker_note: string;
  escalation_level: number;
  created_day: number;
  created_at: string;
  resolved_at: string | null;
}

export interface WishRecord {
  id: number;
  npc_event_id: string;
  wish_text: string;
  fixation_topic: string;
  fulfilled_object_id: string | null;
  status: "pending" | "granted" | "expired";
  created_day: number;
}

export interface MakerRequestStatus {
  meta: { last_request_cycle: number; cooldown_cycles: number; max_open_requests: number };
  pending_count: number;
  open_slots: number;
  can_submit: boolean;
  cooldown_remaining_cycles: number;
}

export type ZoneUnlockTriggerKind = "interest" | "tik_progress";

export interface ZoneUnlockRecord {
  zone_id: string;
  gate_id: string;
  zone_name: string;
  world_day: number;
  trigger_kind: ZoneUnlockTriggerKind;
  trigger_detail: string;
  topic: string | null;
  momentum: number;
  message: string;
  created_at: string;
}

export interface ZoneUnlockInput {
  zone_id: string;
  gate_id: string;
  zone_name: string;
  world_day: number;
  trigger_kind: ZoneUnlockTriggerKind;
  trigger_detail: string;
  topic?: string | null;
  momentum: number;
  message: string;
  created_at?: string;
}

/**
 * v2.1 storage extensions implemented by AppDatabase. All methods are optional on
 * WorldStore so lightweight test doubles stay valid; brain code checks availability.
 */
export interface V21Store {
  getMemoryPartition(partition: MemoryPartition): MemoryRecordV21[];
  getMemoryPartitionCounts(): Record<MemoryPartition, number>;
  recordMemoryRecall(memoryId: number, worldDay: number, count?: number): void;
  getMemoryRecallStrip(memoryId: number, endDay: number, days?: number): number[];
  getLastMemoryRecallDay(memoryId: number): number | null;
  insertMemoryEviction(input: {
    evicted_memory_id: number;
    partition: MemoryPartition;
    evicted_text: string;
    final_score: number;
    replaced_by_memory_id?: number | null;
    world_day: number;
    evicted_at?: string;
  }): MemoryEvictionRecord;
  listMemoryEvictions(limit?: number): MemoryEvictionRecord[];

  getHobbySkills(): HobbySkillRecord[];
  getHobbySkill(topic: string): HobbySkillRecord | null;
  upsertHobbySkill(input: {
    topic: string;
    skill_tier?: number;
    xp?: number;
    taste_notes?: string;
    last_self_critique?: string | null;
    updated_at?: string;
  }): HobbySkillRecord;

  listBrainThreads(opts?: { status?: BrainThreadRecord["status"] | BrainThreadRecord["status"][]; limit?: number }): BrainThreadRecord[];
  insertBrainThread(input: {
    kind: BrainThreadRecord["kind"];
    title: string;
    summary?: string;
    status?: BrainThreadRecord["status"];
    priority?: number;
    created_day: number;
    updated_at?: string;
  }): BrainThreadRecord;
  updateBrainThread(id: number, patch: Partial<Pick<BrainThreadRecord, "title" | "summary" | "status" | "priority">>): BrainThreadRecord | null;

  listVisitorPromises(opts?: { status?: VisitorPromiseRecord["status"]; limit?: number }): VisitorPromiseRecord[];
  insertVisitorPromise(input: { offering_id?: number | null; visitor_name: string; promise_text: string; status?: VisitorPromiseRecord["status"]; created_at?: string }): VisitorPromiseRecord;
  updateVisitorPromise(id: number, patch: Partial<Pick<VisitorPromiseRecord, "status" | "promise_text" | "recalled_count">>): VisitorPromiseRecord | null;
  incrementPromiseRecalled(id: number): VisitorPromiseRecord | null;

  listMakerRequests(opts?: { status?: WantStatus; limit?: number }): MakerRequestRecordV21[];
  createMakerRequest(draft: MakerRequestV21Draft, createdDay: number, createdAt?: string): MakerRequestRecordV21;
  updateMakerRequest(id: number, patch: Partial<Pick<MakerRequestRecordV21, "status" | "maker_note" | "escalation_level" | "resolved_at">>): MakerRequestRecordV21 | null;
  getMakerRequestStatus(cycle: number, limits: { cooldownCycles: number; maxOpenRequests: number }): MakerRequestStatus;

  listWishes(opts?: { status?: WishRecord["status"]; limit?: number }): WishRecord[];
  insertWish(input: { npc_event_id: string; wish_text: string; fixation_topic: string; status?: WishRecord["status"]; created_day: number }): WishRecord;
  updateWish(id: number, patch: Partial<Pick<WishRecord, "status" | "fulfilled_object_id">>): WishRecord | null;

  updateOfferingSorter(id: number, score: number, status: "passed" | "filtered_noise"): void;

  getItemCatalogEntry(slug: string): ItemCatalogEntry | null;
  listItemCatalog(opts?: { category?: ItemCategory; limit?: number }): ItemCatalogEntry[];
  upsertItemCatalog(input: {
    slug: string;
    name: string;
    category: ItemCategory;
    description: string;
    alchemy_tags: string[];
    effects: EffectModifiers;
    is_custom_invented?: boolean;
    invented_by?: string | null;
    trellis_prompt?: string | null;
    model_glb_url?: string | null;
    photo_url?: string | null;
    asset_status?: ItemCatalogEntry["asset_status"];
    created_day: number;
    created_at?: string;
  }): ItemCatalogEntry;
  updateItemAsset(slug: string, patch: Partial<Pick<ItemCatalogEntry, "asset_status" | "model_glb_url" | "photo_url">>): ItemCatalogEntry | null;
  listInventory(opts?: { slot?: StorageSlot }): InventoryItem[];
  addInventoryItem(input: {
    item_slug: string;
    quantity?: number;
    storage_slot?: StorageSlot;
    placed_pos?: { x: number; y: number; z: number } | null;
    source: InventorySource;
    source_note?: string | null;
    acquired_day: number;
  }): InventoryItem;
  consumeInventoryItem(itemSlug: string, quantity?: number, slot?: StorageSlot): boolean;
  moveInventoryItem(itemSlug: string, toSlot: StorageSlot, placedPos?: { x: number; y: number; z: number } | null, quantity?: number): InventoryItem | null;
  ensureTrellisItemJob(itemSlug: string): TrellisAssetJob | null;

  listAlchemyRecipes(): AlchemyRecipe[];
  findAlchemyRecipe(ingredients: string[], station: CraftingStation): AlchemyRecipe | null;
  upsertAlchemyRecipe(input: { ingredients: string[]; station: CraftingStation; result_item_slug: string; discovery_note?: string; discovered_day: number; increment?: boolean }): AlchemyRecipe;

  listActiveEffects(nowIso?: string): ActiveEffect[];
  insertActiveEffect(input: {
    effect_key: string;
    source_item_slug?: string | null;
    label: string;
    modifiers: EffectModifiers;
    visual_fx?: string | null;
    started_at: string;
    expires_at: string;
  }): ActiveEffect;
  removeActiveEffect(id: number): void;
  expireActiveEffects(nowIso?: string): number;

  listTrellisJobs(opts?: { status?: TrellisJobStatus; target_type?: TrellisTargetType; limit?: number }): TrellisAssetJob[];
  getTrellisJob(id: number): TrellisAssetJob | null;
  claimNextTrellisJob(workerId: string): TrellisAssetJob | null;
  completeTrellisJob(id: number, patch: Partial<Pick<TrellisAssetJob, "status" | "glb_path" | "photo_path" | "error_msg" | "completed_at">>): TrellisAssetJob | null;

  listZoneUnlocks(): ZoneUnlockRecord[];
  getZoneUnlock(zoneId: string): ZoneUnlockRecord | null;
  insertZoneUnlock(input: ZoneUnlockInput): ZoneUnlockRecord;
}

export interface ActionLogInput {
  world_day: number;
  world_minute: number;
  action_type: string;
  target_location?: string | null;
  payload_json?: string | null;
  reason_why?: string | null;
  speech?: string | null;
  decision_source: DecisionSource;
  model_name?: string | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  latency_ms?: number | null;
  created_at?: string;
}

export interface LlmCallInput {
  world_day: number;
  tier: "small" | "big";
  model_name: string;
  prompt_tokens: number;
  completion_tokens: number;
  latency_ms: number;
  ok: boolean;
  outcome: string;
  created_at?: string;
}

export interface ActionLogQuery {
  limit?: number;
  /** Alleen logs met world_day >= sinceDay. */
  sinceDay?: number;
  /** Alleen logs van exact deze world_day. */
  day?: number;
  /** Alleen logs met created_at >= sinceIso. */
  sinceIso?: string;
}

/**
 * Een facade voor alle opslag. `AppDatabase` in db/Database.ts implementeert deze interface.
 * Alle lijstfuncties geven nieuwste eerst terug, tenzij anders vermeld.
 */
export interface WorldStore {
  getAgentState(): PersistedAgentState | null;
  saveAgentState(state: PersistedAgentState): void;

  /** Optionele FTS5-zoeklaag (aanwezig op de echte database; tests mogen dit weglaten). */
  searchKnowledge?(
    query: string,
    opts?: { kinds?: KnowledgeKind[]; limit?: number },
  ): KnowledgeHit[];
  getKnowledgeDetail?(kind: KnowledgeKind, refId: string): KnowledgeHit | null;
  listInterestLibrary?(): InterestLibraryEntry[];
  getInterestLibraryEntry?(id: string): InterestLibraryEntry | null;
  noteInterestLibraryRead?(id: string): number;

  initLockedSheet(sheet: CharacterCore["character_sheet_locked"], nowIso?: string): void;
  getSheetLines(opts?: { activeOnly?: boolean }): CharacterSheetLine[];
  insertSheetLine(input: {
    section: CharacterSheetLine["section"];
    text: string;
    locked?: boolean;
    evidence_nights?: number;
    last_confirmed_day?: number | null;
    active?: boolean;
    created_at?: string;
  }): CharacterSheetLine;
  updateSheetLine(
    id: number,
    patch: Partial<Pick<CharacterSheetLine, "evidence_nights" | "last_confirmed_day" | "active" | "text">>,
  ): void;

  getMemories(opts?: { includeArchived?: boolean; limit?: number }): MemoryRecord[];
  countActiveMemories(): number;
  countArchivedMemories(): number;
  insertMemory(input: MemoryInput): MemoryRecord;
  updateMemory(
    id: number,
    patch: Partial<Pick<MemoryRecord, "recalled" | "last_recalled_at" | "strength" | "archived" | "archived_at">>,
  ): void;

  getBeliefs(): BeliefRecord[];
  upsertBelief(input: { text: string; confidence: number; evidenceDelta: number; updated_at?: string }): BeliefRecord;

  getCausalLearnings(): CausalLearningRecord[];
  upsertCausalLearning(input: {
    action_type: string;
    location_id: string;
    effect_summary: string;
    avg_mood_delta: number;
    avg_energy_delta: number;
    borne_out_count: number;
    updated_at?: string;
  }): CausalLearningRecord;

  getInterests(): InterestRecord[];
  upsertInterest(input: {
    topic: string;
    stage: InterestStage;
    momentum: number;
    last_touched_day: number;
    history_json: string;
  }): InterestRecord;
  updateInterest(id: number, patch: Partial<Pick<InterestRecord, "stage" | "momentum" | "last_touched_day" | "history_json">>): void;

  insertActionLog(input: ActionLogInput): ActionLogRecord;
  listActionLogs(query?: ActionLogQuery): ActionLogRecord[];
  countActionLogsToday(worldDay: number): number;
  countDistinctWorldDays(): number;

  createOffering(input: { visitor_name: string; message: string; attachment_url?: string | null }): OfferingRecord;
  getOffering(id: number): OfferingRecord | null;
  listOfferings(opts?: { status?: OfferingStatus; limit?: number }): OfferingRecord[];
  updateOffering(id: number, patch: Partial<Pick<OfferingRecord, "status" | "agent_reply" | "reviewed_at">>): OfferingRecord;
  countPendingOfferings(): number;
  countOfferings(): number;

  createWaitingRoomTask(input: {
    offering_id: number | null;
    requester_name: string;
    task_summary: string;
    status?: WaitingRoomStatus;
  }): WaitingRoomTaskRecord;
  listWaitingRoomTasks(limit?: number): WaitingRoomTaskRecord[];
  updateWaitingRoomTask(id: number, patch: Partial<Pick<WaitingRoomTaskRecord, "status" | "task_summary">>): void;

  insertArtifact(input: { kind: ArtifactKind; title: string; content: string; world_day: number; created_at?: string }): ArtifactRecord;
  listArtifacts(opts?: { kind?: ArtifactKind; limit?: number }): ArtifactRecord[];
  getArtifact(id: number): ArtifactRecord | null;
  getLatestArtifact(kind: ArtifactKind): ArtifactRecord | null;
  countArtifacts(): number;

  insertLlmCall(input: LlmCallInput): void;
  listLlmCallsSince(sinceIso: string): LlmCallRecord[];
  countLlmCallsToday(worldDay: number): { calls: number; prompt: number; completion: number };
  countDecisionSourcesSince(sinceIso: string): { source: string; count: number }[];

  getKv(key: string): string | null;
  setKv(key: string, value: string): void;

  /* ------------------------------ Hulpacties ------------------------------ */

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
  }): HelpActionRecord;
  getHelpAction(id: string): HelpActionRecord | null;
  getHelpActionByIdempotencyKey(key: string): HelpActionRecord | null;
  listHelpActions(opts?: { statuses?: HelpStatus[]; kind?: HelpKind; limit?: number }): HelpActionRecord[];
  countHelpActions(statuses: HelpStatus[]): number;
  updateHelpAction(
    id: string,
    patch: Partial<Pick<HelpActionRecord, "status" | "start_tick" | "end_tick" | "target_location" | "applied" | "result_text" | "payload">>,
  ): HelpActionRecord | null;

  insertHelpEffect(input: {
    help_action_id: string;
    effect_type: string;
    need_key?: NeedKey | null;
    delta?: number | null;
    applied_at?: string;
  }): { inserted: boolean; effect: HelpEffectRecord };
  listHelpEffects(helpActionId: string): HelpEffectRecord[];

  createVisitorTask(input: {
    visitor_id: string;
    kind: "task" | "project" | "message";
    title: string;
    status?: VisitorTaskRecord["status"];
    progress?: number;
    payload_json?: string | null;
    created_at?: string;
  }): VisitorTaskRecord;
  getVisitorTask(id: number): VisitorTaskRecord | null;
  listVisitorTasks(opts?: {
    kind?: "task" | "project" | "message";
    status?: VisitorTaskRecord["status"];
    limit?: number;
  }): VisitorTaskRecord[];
  updateVisitorTask(
    id: number,
    patch: Partial<Pick<VisitorTaskRecord, "status" | "progress" | "title" | "payload_json" | "completed_at">>,
  ): VisitorTaskRecord | null;

  getCompanionState(): CompanionState | null;
  saveCompanionState(state: CompanionState): void;

  close(): void;
}

/* ------------------------------ Engine / Brain ------------------------------ */

export type TriggerReason =
  | "startup"
  | "action_complete"
  | "offering"
  | "companion_flipped"
  | "weather_shift"
  | "new_art"
  | "visitor_point"
  | "idle";

export type PropEventKind = "workbench" | "nest" | "notebook" | "care" | "pot";

export type WorldEventKind =
  | "weather_shift"
  | "new_art"
  | "help_completed"
  | "zone_unlocked"
  | "visitor_point"
  | "night_side_quest"
  | "pot_cleaned"
  | PropEventKind;

/** Extra context for a visitor prop action recorded as event, log line and memory. */
export interface PropEventOptions {
  location?: string | null;
  visitor_id?: string | null;
  partition?: "episodic" | "social" | "creation" | "discovery";
  meta?: Record<string, unknown>;
}

/** One neutral, factual world change for the decision prompt. No feelings, no jokes. */
export interface WorldEvent {
  kind: WorldEventKind;
  text: string;
  world_day: number;
  world_minute: number;
}

export interface AvailableAction {
  action: string;
  label: string;
  target: string | null;
  duration_sec?: number;
  requires?: string;
  kind: "walk" | "location" | "global" | "special";
  /** Extra parameters die bij de actie horen (bijv. interieur-interactie). */
  params?: Record<string, unknown>;
  /** Behoefte-effect van een interieur-interactie (voor de autopilot). */
  needs?: Partial<Record<NeedKey, number>>;
}

export interface CraftingLimits {
  max_new_items_per_day: number;
  max_brewed_per_day: number;
  max_crafted_per_day: number;
  max_total_items: number;
  messages: Record<string, string>;
}

export interface CraftingLimitsStatus {
  brewed_today: number;
  crafted_today: number;
  new_items_today: number;
  total_items: number;
  max_new_items_per_day: number;
  max_brewed_per_day: number;
  max_crafted_per_day: number;
  max_total_items: number;
  room_new_today: number;
  room_stock: number;
  can_brew: boolean;
  can_craft: boolean;
  limit_code: "stock_full" | "daily_new" | "daily_brew" | "daily_craft" | null;
  message: string | null;
}

export interface DecisionContext {
  trigger: TriggerReason;
  world_day: number;
  world_minute: number;
  clock: string;
  sleeping: boolean;
  weather: string;
  weather_kind?: WeatherKind;
  weather_prev?: WeatherKind | null;
  weather_blend?: number;
  temperature_c?: number;
  location: string;
  nearby: string[];
  needs: Needs;
  mood: number;
  energy: number;
  feeling_words: string;
  companion: CompanionState;
  recent_moves: { action_type: string; target_location: string | null; why: string | null; world_day: number; world_minute: number }[];
  /** Neutral recent world events (weather shift, new art hung, help completed, zone unlocked, visitor point). */
  recent_events?: WorldEvent[];
  /** Last distinct thoughts/sentences to block back-to-back repetition in prompt and fallback. */
  recent_thoughts?: string[];
  recent_speech?: string[];
  top_memories: { text: string; kind: MemoryKind; strength: number }[];
  causal_hints: { action_type: string; location_id: string; effect_summary: string; avg_mood_delta: number; avg_energy_delta: number; borne_out_count: number }[];
  active_requests: { id: number; offering_id: number; visitor_name: string; message: string }[];
  available_actions: AvailableAction[];
  current_compass: string | null;
  current_beliefs: { text: string; confidence: number }[];
  missing_needs?: MissingNeed[];
  recent_creations?: { kind: ArtifactKind; title: string }[];
  /** Huidige positie (x,z) voor de kaart in de prompt. */
  position?: { x: number; z: number };
  /** Open knooppunten (locaties + waypoints) die Alder nu mag kiezen. */
  reachable_nodes?: string[];
  /** Compacte, relevante samenvattingen uit de FTS5-zoeklaag (eerst samenvatting, detail op verzoek). */
  retrieved_memories?: { ref: string; kind: MemoryKind; summary: string; strength: number }[];
  retrieved_facts?: { ref: string; kind: KnowledgeKind; summary: string }[];
  /** Details die het model met lookup heeft opgevraagd (alleen in de tweede beslisronde). */
  looked_up_details?: { ref: string; kind: string; detail: string }[];
  /** Huidige binnenruimte van Alder (null als hij buiten is). */
  interior?: { building_id: string; name_nl: string; prop_id: string | null } | null;
  /** Remaining room for new brews/crafts today and total stock. */
  crafting_limits?: CraftingLimitsStatus;
  /** Compact economy, Echo and profession status for crafting/trade decisions. */
  crafting_trade?: {
    balance: number;
    echo_open: boolean;
    echo_budget_left: number;
    echo_sales_left: number;
    professions: { profession: string; level: number; xp: number }[];
  };
  /** Tempostatus: profiel, restbudget en aandacht. */
  tempo?: {
    profile: string;
    label: string;
    actions_since_rest: number;
    rest_due: boolean;
    actions_last_hour: number;
    hourly_action_budget: number;
    attention_focus: number;
    guidance: string;
    focus_session?: {
      domain: string;
      label: string;
      goal: string;
      planned_minutes: number;
      remaining_sec: number;
      actions_completed: number;
    } | null;
  };
  /** Affordances: wat Alder hier en nu kan doen met tekenen en muziek. */
  affordances?: { action: string; label: string; location: string; category: string; available: boolean }[];
  /** Compacte beschrijving van alle interieurs voor de kaart in de prompt. */
  interiors?: {
    building_id: string;
    location_id: string;
    name_nl: string;
    props: { id: string; name_nl: string; interactions: { action: string; label: string; duration_sec: number }[] }[];
  }[];
}

export interface DecisionMeta {
  source: DecisionSource;
  model_name?: string | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  latency_ms?: number | null;
  trigger?: TriggerReason;
  /** Voor tests/diagnose: korte toelichting bij fallback. */
  note?: string;
}

export interface ApplyDecisionResult {
  accepted: number;
  rejected: { action: string; reason: string }[];
}

export interface VisitorPointResult {
  ok: boolean;
  error?: "locked_zone" | "outside_bounds" | "unavailable";
  text?: string;
  place?: string;
  trigger?: TriggerReason;
}

export interface HelpReactionRequest {
  help_action_id: string;
  kind: HelpKind;
  actor: string;
  effect_summary: string;
  fallback_text: string;
  note: string | null;
}

export interface EngineCallbacks {
  onDecisionNeeded(trigger: TriggerReason): void;
  onSleepBegan(worldDay: number): void;
  onEvent(event: RealtimeEvent): void;
  onHelpCompleted?(input: HelpReactionRequest): void;
}

export interface EnginePort {
  getDecisionContext(trigger: TriggerReason): DecisionContext;
  applyDecision(decision: Decision, meta: DecisionMeta): ApplyDecisionResult;
  applyFallback(trigger: TriggerReason, meta?: Partial<DecisionMeta> & { error?: string }): ApplyDecisionResult;
  /** Optionele LLM-geformuleerde reactie op een afgeronde hulpactie; alleen tekst, nooit needs of paden. */
  applyHelpReaction?(helpActionId: string, text: string): boolean | void;
  /** Optionele droge reactie op een granted/declined Maker-antwoord; alleen spraak, gedachte en herinnering. */
  applyMakerResponse?(requestId: string, status: "granted" | "declined", text: string): boolean | void;
  /** Optioneel: ontgrendel een zone in de simulatie (gate open, pad/kaart bijwerken). */
  unlockZone?(zoneId: string, details: { gate_id: string; zone_name: string; message: string; world_day: number; trigger_kind: ZoneUnlockTriggerKind }): boolean | void;
  /** Optioneel: een neutrale wereldgebeurtenis vastleggen en zo nodig een beslissing vragen. */
  recordWorldEvent?(kind: WorldEventKind, text: string, trigger?: TriggerReason): void;
  /** Optioneel: een bezoekers-propactie (werkbank, nest, notitieboek, verzorging) vastleggen als event, feedregel en herinnering. */
  recordPropEvent?(kind: PropEventKind, text: string, options?: PropEventOptions): void;
  /** Optioneel: bezoeker wijst een punt in de wereld aan; cooldown en validatie zitten in de route. */
  receiveVisitorPoint?(input: { x: number; z: number; visitor_id?: string | null }): VisitorPointResult;
}

export interface WorldEnginePort extends EnginePort {
  setCallbacks(callbacks: Partial<EngineCallbacks>): void;
  start(): void;
  stop(): void;
  /** Een deterministische simulatietick (1 seconde echte tijd, tenzij tickMs anders is). */
  tick(): void;
  /** Versnelde testloop: `seconds` ticks achter elkaar, zonder echte timers. */
  advance(seconds: number, options?: { persistEvery?: number }): void;
  getNow(nowIso?: string): NowResponse;
  isSleeping(): boolean;
  getWorldDay(): number;
  getTicks(): number;
}

/* --------------------------------- LLM --------------------------------- */

export type LlmTier = "small" | "big" | "creative";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  tier: LlmTier;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  content: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

export interface LlmRuntimeStatus {
  enabled: boolean;
  endpoint_host: string;
  small_model: string;
  big_model: string;
  timeout_ms: number;
  circuit_open: boolean;
  last_latency_ms: number | null;
  last_success_at: string | null;
  /** Optionele creative-tier info; backward-compatible voor bestaande clients. */
  creative_model?: string;
  creative_endpoint_host?: string;
  creative_configured?: boolean;
  creative_timeout_ms?: number;
  creative_circuit_open?: boolean;
  tiers?: Record<LlmTier, { circuit_open: boolean; last_latency_ms: number | null; last_success_at: string | null }>;
}

export interface LlmClientPort {
  chat(request: ChatRequest): Promise<ChatResult>;
  getStatus(): LlmRuntimeStatus;
}

/* ------------------------------ Decision worker ------------------------------ */

export interface DecisionWorkerPort {
  start(): void;
  stop(): void;
  /** Non-blocking; hoge prioriteit voor offering en companion_flipped. */
  requestDecision(trigger: TriggerReason): void;
  /** Non-blocking; een keer per slaapcyclus aanroepen. */
  requestConsolidation(worldDay: number): void;
}

