import type { NeedKey } from "./types.js";

/** Tempo- en aandachtssysteem voor Alder's Hollow (data-driven via pacing.json). */

export type PaceCategory =
  | "rest"
  | "creative_drawing"
  | "creative_music"
  | "creative_code"
  | "observe"
  | "social"
  | "craft"
  | "care"
  | "move"
  | "inventory"
  | "default";

export interface PaceCategoryConfig {
  id: PaceCategory;
  label: string;
  /** Ondergrens in seconden voor één actie in deze categorie (vóór profielschaal). */
  min_duration_sec: number;
  /** Pauze na de actie in seconden (vóór profielschaal). */
  pause_after_sec: number;
  /** Gewicht in de aandachtsscore (0-1). */
  attention_weight: number;
  /** Tempobudget-kosten per actie. */
  budget_cost: number;
}

export interface PaceProfileConfig {
  label: string;
  description: string;
  /** Vermenigvuldiger op de basisduur van een actie. */
  duration_scale: number;
  /** Vermenigvuldiger op de ondergrens per categorie. */
  min_duration_scale: number;
  /** Vermenigvuldiger op de pauze na een actie. */
  pause_scale: number;
  /** Na zoveel acties zonder rust volgt een echte rustpauze. */
  rest_after_actions: number;
  /** Duur van de rustpauze in seconden. */
  rest_pause_sec: number;
  /** Maximaal aantal acties per uur voordat een rustpauze wordt ingelast. */
  hourly_action_budget: number;
  /** Wandelsnelheid ten opzichte van de oude snelheid. */
  walk_speed_scale: number;
  /** Kans (0-1) dat een pauze een idlemicrogedrag krijgt in plaats van stilte. */
  idle_micro_chance: number;
  /** Aandachtsfocus (0-1): hoe sterk de prompt één ding tegelijk kiest. */
  attention_focus: number;
}

export interface IdleMicroBehavior {
  id: string;
  label: string;
  thought: string;
  duration_sec: number;
  /** Rustmicrogedrag (langzamer, herstelt rust). */
  rest?: boolean;
  /** Alleen na deze categorieën; leeg = overal. */
  after_categories?: PaceCategory[];
  need_deltas?: Partial<Record<NeedKey, number>>;
}

export interface AttentionRule {
  id: string;
  when: string;
  guidance: string;
}

export interface DayShapeBlock {
  start_hour: number;
  end_hour: number;
  label: string;
  guidance: string;
}

export interface PacingConfig {
  version: number;
  active_profile: string;
  profiles: Record<string, PaceProfileConfig>;
  categories: Record<PaceCategory, PaceCategoryConfig>;
  action_categories: Record<string, PaceCategory>;
  idle_micro: IdleMicroBehavior[];
  attention_rules: AttentionRule[];
  day_shape: DayShapeBlock[];
}

export interface TempoPlan {
  action: string;
  category: PaceCategory;
  base_duration_sec: number;
  duration_sec: number;
  min_duration_sec: number;
  pause_after_sec: number;
  budget_cost: number;
  attention_weight: number;
  profile: string;
}

export interface TempoRuntimeState {
  profile: string;
  actions_since_rest: number;
  action_timestamps_ms: number[];
  budget_spent_hour: number;
  last_action_at_ms: number | null;
  last_category: PaceCategory | null;
  last_micro_id: string | null;
  rest_count: number;
  pause_count: number;
  micro_count: number;
  total_action_ms: number;
  total_pause_ms: number;
}

export interface TempoContext {
  profile: string;
  label: string;
  actions_since_rest: number;
  rest_due: boolean;
  actions_last_hour: number;
  hourly_action_budget: number;
  attention_focus: number;
  guidance: string;
}

export interface TempoMetrics {
  actions: number;
  actions_per_hour: number;
  median_gap_sec: number;
  p10_gap_sec: number;
  pause_count: number;
  rest_count: number;
  micro_count: number;
  rest_share: number;
  attention_share: number;
  total_action_sec: number;
  total_pause_sec: number;
  tempo_score: number;
}

export interface TempoTraceLog {
  action_type: string;
  created_at: string;
  payload_json?: string | null;
}
