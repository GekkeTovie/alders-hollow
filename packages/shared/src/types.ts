/** Gedeelde types voor simulatie, brein, API en web. */

export type NeedKey = "rest" | "curiosity" | "social" | "expression" | "quiet" | "food" | "stimulation";
export type Needs = Record<NeedKey, number>;
export const NEED_KEYS: NeedKey[] = ["rest", "curiosity", "social", "expression", "quiet", "food", "stimulation"];

export interface NeedRule {
  label_nl: string;
  short_nl: string;
  hint_nl: string;
  /** Positief getal: hoeveel vervulling per seconde daalt wanneer wakker. */
  decay_per_sec: number;
  /** Alleen voor rust: hoeveel vervulling per seconde stijgt tijdens slaap. */
  recovery_per_sec_sleeping?: number;
  /** Vermenigvuldiger voor decay tijdens slaap (standaard 1). */
  sleep_decay_factor?: number;
  shortage_threshold: number;
  recovery_cap: number;
  initial: number;
  weight: number;
  shortage_speech_nl: string;
  priority: number;
}

export interface NeedsConfig {
  version: number;
  scale_note?: string;
  needs: Record<NeedKey, NeedRule>;
}

export type DecisionSource =
  | "small_model"
  | "big_model"
  | "queued"
  | "autopilot"
  | "fallback"
  | "want_plan";

export type ArtifactKind = "drawing" | "code" | "diary" | "music_patch" | "compass";
export type MemoryKind = "episodic" | "social" | "creation" | "discovery";
export type InterestStage = "interest" | "hobby" | "mastery" | "faded";
export type OfferingStatus = "pending" | "kept" | "rejected";
export type WaitingRoomStatus = "offered" | "accepted" | "completed" | "faded";
export type SheetSection = "core" | "drives" | "quirks" | "fears" | "self_added";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CharacterCore {
  version: number;
  id: string;
  name: string;
  species: string;
  world_name: string;
  language: string;
  rhythm: {
    type: "nocturnal" | string;
    active_start_hour: number;
    active_end_hour: number;
    active_time_scale: number;
    sleep_time_scale: number;
    day_length_sec: number;
    timezone: string;
  };
  speech_ttl_sec: number;
  visuals: {
    silhouette: string;
    primary_color: string;
    accent_color: string;
    hat_color: string;
    emissive_monocle_color: string;
    accessories: string[];
    mood_animations: Record<string, string>;
  };
  companion_npc: {
    id: string;
    name: string;
    species: string;
    color: string;
    behavior: string;
    flip_chance_per_minute: number;
  };
  character_sheet_locked: {
    core: string[];
    drives: string[];
    quirks: string[];
    fears: string[];
  };
  evolution_rules: {
    min_evidence_cycles_to_add_trait: number;
    cycles_without_evidence_to_prune: number;
    max_self_added_traits: number;
    max_long_term_memories: number;
  };
}

export interface ActionDef {
  id: string;
  label: string;
  duration_sec: number;
  /** Positief = vervulling stijgt; negatief = kost vervulling. */
  need_deltas: Partial<Record<NeedKey, number>>;
  requires_pending_offering?: boolean;
  requires_companion_flipped?: boolean;
  creates_artifact?: Exclude<ArtifactKind, "diary" | "compass">;
  /** Korte, droge Nederlandse reacties bij deze actie. */
  reactions_nl?: string[];
  night_only?: boolean;
  /** Optionele oogstopbrengst (Fase 2): items die deze actie oplevert, met daglimiet. */
  yields?: ActionYieldDef;
}

export interface ActionYieldItemDef {
  slug: string;
  qty?: number;
  /** Kans 0-1 voor een extra/bonusitem (deterministisch via hash). */
  chance?: number;
}

export interface ActionYieldDef {
  /** Vaste opbrengst per uitvoering. */
  items?: ActionYieldItemDef[];
  /** Kies één item uit deze pool (deterministisch via hash). */
  pool?: ActionYieldItemDef[];
  /** Maximaal aantal keren per werelddag dat deze bron oogst. */
  daily_limit: number;
  /** Optioneel nachtvenster in werelduren [start, eind), bijv. 20..6. */
  time_window?: { start_hour: number; end_hour: number };
  /** Professie die xp krijgt (standaard gathering). */
  profession?: string;
}

export interface TownBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  previous_width: number;
  previous_depth: number;
}

export interface WaterZone {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
}

export interface BridgeZone {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

export interface TownWaypoint {
  id: string;
  name_nl: string;
  position: Vec3;
  kind?: string;
  lantern?: boolean;
  zone?: string;
}

/** Vrij te geven gebied. `unlocked: false` houdt de zone (met bijbehorende knooppunten) dicht tot een interesse hem opent. */
export interface TownZone {
  id: string;
  name_nl: string;
  description_nl: string;
  unlocked: boolean;
  future_interest?: string | null;
  center: Vec3;
  radius: number;
}

export interface LanternSpot {
  x: number;
  z: number;
  height?: number;
}

export interface DecorColliderDef {
  type: "box" | "cylinder";
  width?: number;
  depth?: number;
  radius?: number;
  height?: number;
  padding?: number;
}

/** Decoratieve TRELLIS-prop (asset-id uit assets/trellis/manifest.json) op de grond. */
export interface DecorPlacementDef {
  id: string;
  asset: string;
  /** Kamerlokaal (interieur) of offset ten opzichte van locatie.position (buiten). */
  position: [number, number, number];
  rotation_y?: number;
  scale?: number;
  /** Alleen voor meubels en obstakels; kleine props laten dit weg. */
  collider?: DecorColliderDef;
}

export interface TownLocation {
  id: string;
  name_nl: string;
  description_nl: string;
  position: Vec3;
  prop_style: string;
  interactive_for_visitors?: boolean;
  waypoints: string[];
  lanterns: LanternSpot[];
  actions: ActionDef[];
  zone?: string;
  decor?: DecorPlacementDef[];
}

export interface TerrainHill {
  id: string;
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface TerrainFlat {
  id: string;
  x: number;
  z: number;
  inner: number;
  outer: number;
  height: number;
}

export interface TerrainStepRing {
  radius: number;
  height: number;
}

export interface TerrainStepStack {
  id: string;
  x: number;
  z: number;
  rings: TerrainStepRing[];
}

/** Deterministische terreinreliëfdata: heuvels, vlakke bouwplekken, vijverbed en altaartrappen. */
export interface TownTerrain {
  base: number;
  edgeMargin: number;
  waterLevel: number;
  bridgeDeckY: number;
  water?: Array<{ x: number; z: number; rx: number; rz: number }>;
  hills: TerrainHill[];
  flats: TerrainFlat[];
  steps: TerrainStepStack[];
}

export interface TownPalette {
  night_sky: string;
  dusk_sky: string;
  day_sky: string;
  ground: string;
  path: string;
  lantern_glow: string;
  dither_color_levels: number;
}

export interface TownLayout {
  version: number;
  town_name: string;
  palette: TownPalette;
  spawn_location: string;
  bounds: TownBounds;
  water: WaterZone[];
  bridges: BridgeZone[];
  locations: TownLocation[];
  waypoints: TownWaypoint[];
  zones?: TownZone[];
  terrain?: TownTerrain;
  global_actions: ActionDef[];
  waypoint_graph: Record<string, string[]>;
}

/* --------------------------------- Needs-ui --------------------------------- */

export interface MissingNeed {
  key: NeedKey;
  label: string;
  value: number;
  percent: number;
  threshold: number;
  shortage: number;
  speech: string;
}

export interface NeedMeta {
  key: NeedKey;
  label: string;
  short: string;
  value: number;
  percent: number;
  threshold: number;
  missing: boolean;
  speech: string;
}

/* ---------------------------------- Help ---------------------------------- */

export type HelpKind = "food" | "gift" | "message" | "task" | "company" | "project";
export const HELP_KINDS: HelpKind[] = ["food", "gift", "message", "task", "company", "project"];

export type HelpStatus = "queued" | "active" | "completed" | "expired" | "cancelled";

export interface HelpActionConfig {
  kind: HelpKind;
  action_id: string;
  label_nl: string;
  description_nl: string;
  effect_summary_nl: string;
  /** Locatie-id of "$alder" (huidige plek van Alder) of "$task" (locatie van de taak). */
  target_location: string;
  duration_sec: number;
  cooldown_sec: number;
  need_deltas: Partial<Record<NeedKey, number>>;
  action_label_nl: string;
  reaction_nl: string[];
  memory_template_nl: string;
}

export interface HelpTaskConfig {
  id: string;
  label_nl: string;
  location: string;
  note_nl: string;
  duration_sec: number;
}

export interface HelpProjectConfig {
  id: string;
  label_nl: string;
  location: string;
  steps: number;
  step_delta: number;
}

export interface HelpActionsConfig {
  version: number;
  queue_limit: number;
  max_message_length: number;
  actions: Record<HelpKind, HelpActionConfig>;
  tasks: HelpTaskConfig[];
  projects: HelpProjectConfig[];
}

export interface HelpActionRecord {
  id: string;
  visitor_id: string;
  kind: HelpKind;
  status: HelpStatus;
  created_tick: number;
  start_tick: number | null;
  end_tick: number | null;
  target_location: string;
  payload: Record<string, unknown>;
  applied: boolean;
  idempotency_key: string;
  result_text: string | null;
  created_at: string;
  updated_at: string;
}

export interface HelpEffectRecord {
  id: number;
  help_action_id: string;
  effect_type: string;
  need_key: NeedKey | null;
  delta: number | null;
  applied_at: string;
}

export interface VisitorTaskRecord {
  id: number;
  visitor_id: string;
  kind: "task" | "project" | "message";
  title: string;
  status: "queued" | "active" | "completed" | "cancelled";
  progress: number;
  payload_json: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface HelpActionOption {
  kind: HelpKind;
  action_id: string;
  label: string;
  description: string;
  effect_summary: string;
  need_deltas: Partial<Record<NeedKey, number>>;
  target_location: string;
  duration_sec: number;
  cooldown_sec: number;
  cooldown_remaining_sec: number;
  available: boolean;
  reason: string | null;
  action_label: string;
}

/* ------------------------------ API-response ------------------------------ */

/** API-responsvormen (camelCase voor de browser). */
export interface ApiEnvelope {
  v: 1;
  at: string;
}

export interface HelpActionsResponse extends ApiEnvelope {
  actions: HelpActionOption[];
  tasks: { id: string; label: string; location: string; note: string }[];
  projects: { id: string; label: string; location: string; progress: number; steps: number }[];
  recent: HelpActionRecord[];
  queue: { active: number; queued: number; limit: number };
  sleeping: boolean;
  missing: MissingNeed[];
}

export interface CreateHelpActionResponse extends ApiEnvelope {
  help_action: HelpActionRecord;
  created: boolean;
}

export interface HelpActionStatusResponse extends ApiEnvelope {
  help_action: HelpActionRecord;
  effects: HelpEffectRecord[];
  visitor_task: VisitorTaskRecord | null;
}

/* ------------------------------ Database-rijen ------------------------------ */

export interface CharacterSheetLine {
  id: number;
  section: SheetSection;
  text: string;
  locked: number;
  evidence_nights: number;
  last_confirmed_day: number | null;
  created_at: string;
  active: number;
}

export interface MemoryRecord {
  id: number;
  text: string;
  kind: MemoryKind;
  strength: number;
  recalled: number;
  created_day: number;
  created_at: string;
  last_recalled_at: string | null;
  archived?: number;
  archived_at?: string | null;
  meta_json?: string | null;
}

export interface BeliefRecord {
  id: number;
  text: string;
  confidence: number;
  evidence: number;
  updated_at: string;
}

export interface CausalLearningRecord {
  id: number;
  action_type: string;
  location_id: string;
  effect_summary: string;
  avg_mood_delta: number;
  avg_energy_delta: number;
  borne_out_count: number;
  updated_at: string;
}

export interface InterestRecord {
  id: number;
  topic: string;
  stage: InterestStage;
  momentum: number;
  last_touched_day: number;
  history_json: string;
}

export interface ActionLogRecord {
  id: number;
  world_day: number;
  world_minute: number;
  action_type: string;
  target_location: string | null;
  payload_json: string | null;
  reason_why: string | null;
  speech: string | null;
  decision_source: DecisionSource;
  model_name: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  latency_ms: number | null;
  created_at: string;
}

export interface OfferingRecord {
  id: number;
  visitor_name: string;
  message: string;
  attachment_url: string | null;
  status: OfferingStatus;
  agent_reply: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface WaitingRoomTaskRecord {
  id: number;
  offering_id: number | null;
  requester_name: string;
  task_summary: string;
  status: WaitingRoomStatus;
  created_at: string;
  updated_at: string;
}

export interface ArtifactRecord {
  id: number;
  kind: ArtifactKind;
  title: string;
  content: string;
  world_day: number;
  created_at: string;
  /** Gallery slot (1..40) once a drawing hangs on the art wall in The Ruins. */
  wall_slot?: number | null;
}

export interface LlmCallRecord {
  id: number;
  world_day: number;
  tier: "small" | "big";
  model_name: string;
  prompt_tokens: number;
  completion_tokens: number;
  latency_ms: number;
  ok: number;
  outcome: string;
  created_at: string;
}

export type CompanionMode = "roaming" | "flipped";

export interface CompanionState {
  id: string;
  name: string;
  color: string;
  mode: CompanionMode;
  location: string;
  position: Vec3;
  target_location: string | null;
  flipped_since_minute: number | null;
}

export interface PersistedAgentState {
  world_day: number;
  world_minute: number;
  is_sleeping: number;
  current_location: string;
  pos_x: number;
  pos_y: number;
  pos_z: number;
  current_action: string | null;
  action_started_at: string | null;
  action_ends_at: string | null;
  thought: string;
  speech: string | null;
  speech_expires_at?: string | null;
  need_rest: number;
  need_curiosity: number;
  need_social: number;
  need_expression: number;
  need_quiet: number;
  need_food: number;
  need_stimulation: number;
  mood: number;
  energy: number;
  feeling_words: string;
  weather_mood_modifier: number;
  updated_at: string;
}

/** Procedurele of op het tekenbord geplande tekening: veilig als React-SVG te renderen. */
export type DrawingShape =
  | { kind: "circle"; cx: number; cy: number; r: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number; brush?: DrawingBrush }
  | { kind: "rect"; x: number; y: number; width: number; height: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number; rotate?: number; brush?: DrawingBrush }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string; strokeWidth?: number; opacity?: number; brush?: DrawingBrush }
  | { kind: "polygon"; points: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number; brush?: DrawingBrush }
  | { kind: "path"; d: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number; brush?: DrawingBrush }
  | { kind: "text"; x: number; y: number; text: string; fill?: string; size?: number; opacity?: number; brush?: DrawingBrush };

export interface DrawingProvenance {
  version: 1;
  /** The artist is always Alder. */
  author: "Alder";
  seed: number;
  motif: string;
  /** Main tool chosen for the sketch (stamp, marker, ink, brush...). */
  tool: string;
  /** All tools/brushes that left a mark on the canvas. */
  tools: string[];
  palette: string[];
  style: string;
  /** ISO timestamp when the drawing was made. */
  created_at: string;
  planner: "small_model" | "pad_rules" | "fallback";
  /** Number of saved vector shapes (strokes and fills), excluding the background. */
  strokes: number;
}

export interface DrawingContent {
  v: 1;
  type: "drawing";
  width: number;
  height: number;
  background: string;
  motif: string;
  seed: number;
  shapes: DrawingShape[];
  /** Brushes Alder used, in order of first use. */
  brushes?: DrawingBrush[];
  /** Palette colours Alder used (palette keys or hex values). */
  palette?: string[];
  /** Composition variant, for anti-repetition. */
  style?: string;
  /** Where the composition came from. Legacy drawings have no value. */
  planner?: "small_model" | "pad_rules" | "fallback";
  /** Chosen drawing tool from the sketch title/action (stamp, marker, stipple...). */
  tool?: string;
  /** Authorship record: who made this drawing, with which seed, motif, tools and data. */
  provenance?: DrawingProvenance;
  /** Honest label when no model plan could be made and the procedural fallback stays. */
  fallback_label?: string;
  /** Snapshot of the procedural fallback content before a successful re-plan. */
  fallback_archive?: { archived_at?: string; previous_planner?: string; batch_id?: string; content: Record<string, unknown> };
  /** When a fallback drawing was upgraded from Alder's own drawing plan. */
  replanned_at?: string;
}

export type DrawingBrush = "pencil" | "ink" | "brush" | "charcoal" | "marker" | "stipple" | "eraser";

export interface CodeContent {
  v: 1;
  type: "code";
  language: "html";
  title: string;
  description: string;
  html: string;
}

export interface MusicPatchNote {
  step: number;
  freq: number;
  duration: number;
  velocity: number;
}

export interface MusicPatchLayer {
  instrument: string;
  wave: "sine" | "triangle" | "square" | "sawtooth";
  filterHz: number;
  notes: MusicPatchNote[];
  role?: "lead" | "accompaniment";
}

export interface MusicPatchContent {
  v: 1;
  type: "music_patch";
  name: string;
  description: string;
  bpm: number;
  root: string;
  scale: string;
  wave: "sine" | "triangle" | "square" | "sawtooth";
  filterHz: number;
  notes: MusicPatchNote[];
  instrument?: string;
  with?: string;
  layers?: MusicPatchLayer[];
}

/* --------------------------- World prop state --------------------------- */

export type WorldPropKind = "door" | "cabinet" | "shard" | "water" | "storage" | "item" | "hat" | "letter_board" | "workbench" | "nest" | "gift" | "pot" | "notebook" | "care" | "trough";

/** Hand slot for carrying a movable world prop. */
export type HandName = "left" | "right";

export interface WorldPropStoredItem {
  slug: string;
  quantity: number;
}

export interface WorldPropRecord {
  id: string;
  kind: WorldPropKind;
  zone_id: string | null;
  building_id: string | null;
  location_id: string | null;
  label: string;
  state: Record<string, unknown>;
  /** True while the surrounding future zone is still locked; updates return 409 ZONE_LOCKED. */
  locked: boolean;
  updated_at: string;
  updated_by: string;
}

export interface WorldPropsResponse {
  props: WorldPropRecord[];
}

export interface HandsView {
  visitor_id: string;
  hands: { left: WorldPropRecord | null; right: WorldPropRecord | null };
  hat_on_alder: boolean;
  movable_props: WorldPropRecord[];
  /** Alder's live position on the server; pickup and place require him within reach. */
  alder: { x: number; z: number };
  /** Maximum distance in meters between Alder and a prop to pick up or place. */
  reach: number;
}

export interface HandsResponse extends ApiEnvelope, HandsView {}

export interface HandsActionResponse extends ApiEnvelope, HandsView {
  prop: WorldPropRecord;
}

export interface LetterBoardLetter {
  id: string;
  visitor_id: string;
  text: string;
  created_at: string;
  priority: number;
}

export interface LetterBoardReadLetter extends LetterBoardLetter {
  read_at: string;
  read_by: string;
}

export interface LetterBoardView {
  prop_id: string;
  label: string;
  x: number;
  z: number;
  capacity: number;
  count: number;
  remaining: number;
  max_length: number;
  rate_limit: { max: number; window_sec: number };
  letters: LetterBoardLetter[];
  read_count: number;
  read_letters: LetterBoardReadLetter[];
  visitor?: { remaining: number; retry_after_sec: number };
}

export interface LetterBoardResponse extends ApiEnvelope {
  board: LetterBoardView;
}

export interface LetterBoardPostResponse extends ApiEnvelope {
  letter: LetterBoardLetter;
  board: LetterBoardView;
}

export interface LetterBoardReadResponse extends ApiEnvelope {
  requested: boolean;
  action: "read_letter_board";
  board: LetterBoardView;
}

export interface LetterBoardRemoveResponse extends ApiEnvelope {
  removed: number;
  removed_ids: string[];
  board: LetterBoardView;
}

export type RealtimeEventType =
  | "hello"
  | "state"
  | "action_started"
  | "action_completed"
  | "decision"
  | "speech"
  | "offering"
  | "sleep"
  | "artifact"
  | "companion"
  | "help"
  // v2.1 `/ws/world` events (payloads in v21/events.ts).
  | "world_tick"
  | "brain_mri_tick"
  | "action_toast"
  | "vending_jam"
  | "companion_gift"
  | "interior_transition"
  | "wall_art_updated"
  | "visitor_point"
  | "world_props_updated"
  | "inventory_updated"
  | "effect_started"
  | "item_asset_ready"
  | "economy_updated"
  | "actor_positions"
  | "bounty_board_updated"
  | "world_space_updated"
  | "resident_wants_updated";

export interface RealtimeEvent<T = unknown> {
  type: RealtimeEventType;
  at: string;
  data: T;
}
