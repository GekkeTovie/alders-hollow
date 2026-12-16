/** Gedeelde types voor simulatie, brein, API en web. */

export type NeedKey = "rest" | "curiosity" | "social" | "expression" | "quiet";
export type Needs = Record<NeedKey, number>;
export const NEED_KEYS: NeedKey[] = ["rest", "curiosity", "social", "expression", "quiet"];

export type DecisionSource =
  | "small_model"
  | "big_model"
  | "queued"
  | "autopilot"
  | "fallback";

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
  };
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
  initial_needs: Needs;
  need_decay_per_world_minute: {
    rest_awake: number;
    rest_sleeping: number;
    curiosity: number;
    social: number;
    expression: number;
    quiet: number;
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
  need_deltas: Partial<Record<NeedKey, number>>;
  requires_pending_offering?: boolean;
  requires_companion_flipped?: boolean;
  creates_artifact?: Exclude<ArtifactKind, "diary" | "compass">;
}

export interface TownLocation {
  id: string;
  name: string;
  description: string;
  position: Vec3;
  prop_style: string;
  interactive_for_visitors?: boolean;
  actions: ActionDef[];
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
  locations: TownLocation[];
  global_actions: ActionDef[];
  waypoint_graph: Record<string, string[]>;
}

/** Database-rijen (snake_case, gelijk aan SQLite-kolommen). */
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
  need_rest: number;
  need_curiosity: number;
  need_social: number;
  need_expression: number;
  need_quiet: number;
  mood: number;
  energy: number;
  feeling_words: string;
  weather_mood_modifier: number;
  updated_at: string;
}

/** Procedurele tekening: veilig als React-SVG te renderen. */
export type DrawingShape =
  | { kind: "circle"; cx: number; cy: number; r: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { kind: "rect"; x: number; y: number; width: number; height: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number; rotate?: number }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string; strokeWidth?: number; opacity?: number }
  | { kind: "polygon"; points: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { kind: "path"; d: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { kind: "text"; x: number; y: number; text: string; fill?: string; size?: number; opacity?: number };

export interface DrawingContent {
  v: 1;
  type: "drawing";
  width: number;
  height: number;
  background: string;
  motif: string;
  seed: number;
  shapes: DrawingShape[];
}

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
  | "companion";

export interface RealtimeEvent<T = unknown> {
  type: RealtimeEventType;
  at: string;
  data: T;
}
