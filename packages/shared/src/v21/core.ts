/**
 * Alder's Hollow v2.1 — locked design constants.
 * These are non-negotiable contracts shared by all four build sessions.
 */

/** Colorblind-safe, double-encoded alchemy palette (Bible section 5.2 / 6.1). */
export const V21_PALETTE = {
  midnight: "#0E131F",
  obsidian: "#0E0B08",
  amber: "#FFB84C",
  copper: "#C1762F",
  cyan: "#38BDF8",
  violet: "#A78BFA",
  slate: "#7C8FA6",
} as const;

export const V21_PALETTE_HEXES = [
  "#0E131F",
  "#0E0B08",
  "#FFB84C",
  "#C1762F",
  "#38BDF8",
  "#A78BFA",
] as const;

export type SynapseMode = "engine" | "ai" | "stopped";

export interface SynapseEncoding {
  mode: SynapseMode;
  label: string;
  color: string;
  line_style: "solid" | "double" | "dashed";
  icon: "gear" | "spark" | "stop";
}

/**
 * Double encoding: color is never the only signal. Engine = solid amber + gear,
 * AI call = double cyan + spark, stopped/blocked = dashed violet + stop.
 */
export const V21_SYNAPSE_ENCODING: Record<SynapseMode, SynapseEncoding> = {
  engine: { mode: "engine", label: "HIS ENGINE (NO AI)", color: V21_PALETTE.amber, line_style: "solid", icon: "gear" },
  ai: { mode: "ai", label: "AN AI CALL", color: V21_PALETTE.cyan, line_style: "double", icon: "spark" },
  stopped: { mode: "stopped", label: "STOPPED / BLOCKED", color: V21_PALETTE.violet, line_style: "dashed", icon: "stop" },
};

/** Night owl schedule: awake 16:00-09:00, asleep 09:00-16:00 in The Roost. */
export const NOCTURNAL_SCHEDULE = {
  awake_start_minute: 16 * 60,
  awake_end_minute: 9 * 60,
  sleep_start_minute: 9 * 60,
  sleep_end_minute: 16 * 60,
  active_time_scale: 4.7,
  sleep_time_scale: 30.0,
  sleep_location_id: "roost" as const,
  consolidation_runs_per_sleep_cycle: 1,
  forced_rest_threshold: 0.95,
} as const;

/** Mandatory local-LLM discipline (Bible section 2.2). */
export const V21_LLM_DISCIPLINE = {
  max_routine_input_tokens: 2200,
  min_completion_tokens: 200,
  max_completion_tokens: 350,
  single_concurrency: true,
  max_repair_retries: 1,
  static_prefix_no_timestamps: true,
  default_small_timeout_ms: 35_000,
  default_sleep_timeout_ms: 120_000,
  min_decision_interval_ms: 20_000,
  max_decision_interval_ms: 45_000,
} as const;

export const MEMORY_PARTITIONS = [
  "episodic",
  "social",
  "creation",
  "discovery",
  "maker_interaction",
] as const;

export type MemoryPartition = (typeof MEMORY_PARTITIONS)[number];

export const MEMORY_PARTITION_LIMITS: Record<MemoryPartition, number> = {
  episodic: 15,
  social: 10,
  creation: 10,
  discovery: 10,
  maker_interaction: 5,
};

export const MEMORY_TOTAL_SLOTS = 50;
