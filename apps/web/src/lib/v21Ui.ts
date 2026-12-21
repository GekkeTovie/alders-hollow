import {
  MRI_NODE_IDS,
  MRI_RING_STAGES,
  V21_PALETTE,
  V21_PALETTE_HEXES,
  V21_SYNAPSE_ENCODING,
  type EffectModifiers,
  type InventorySource,
  type ItemAssetStatus,
  type ItemCategory,
  type MemoryPartition,
  type MriEdge,
  type MriNodeId,
  type StorageSlot,
  type SynapseMode,
} from "@alders-hollow/shared";

/**
 * Alder's Hollow v2.1 — shared UI encoding for the colorblind-safe palette.
 * Color is never the only signal: every category, effect, status and synapse
 * also carries a distinct shape/icon, pattern and text label.
 */

export const UI_PALETTE = V21_PALETTE;
export const UI_PALETTE_HEXES = V21_PALETTE_HEXES;

export type UiPattern = "solid" | "double" | "dashed";

export interface UiEncoding {
  label: string;
  color: string;
  symbol: string;
  pattern: UiPattern;
}

export const CATEGORY_UI: Record<ItemCategory, UiEncoding> = {
  ingredient: { label: "Ingredient", color: V21_PALETTE.cyan, symbol: "leaf", pattern: "solid" },
  food_drink: { label: "Food / drink", color: V21_PALETTE.amber, symbol: "cup", pattern: "solid" },
  potion_concoction: { label: "Potion", color: V21_PALETTE.violet, symbol: "flask", pattern: "double" },
  crafted_item: { label: "Crafted", color: V21_PALETTE.copper, symbol: "gear", pattern: "solid" },
  trinket_gift: { label: "Trinket", color: V21_PALETTE.slate, symbol: "feather", pattern: "dashed" },
};

export function categoryUi(category: string | null | undefined): UiEncoding {
  if (category && category in CATEGORY_UI) return CATEGORY_UI[category as ItemCategory];
  return { label: "Item", color: V21_PALETTE.slate, symbol: "mote", pattern: "solid" };
}

export const ASSET_STATUS_UI: Record<ItemAssetStatus, UiEncoding> = {
  placeholder: { label: "Alchemy icon", color: V21_PALETTE.slate, symbol: "ring", pattern: "dashed" },
  queued: { label: "Forge queued", color: V21_PALETTE.cyan, symbol: "mote", pattern: "dashed" },
  processing: { label: "Forging model", color: V21_PALETTE.amber, symbol: "gear", pattern: "double" },
  ready: { label: "3D model ready", color: V21_PALETTE.amber, symbol: "star", pattern: "solid" },
  failed: { label: "Forge failed", color: V21_PALETTE.violet, symbol: "stop", pattern: "dashed" },
};

export function assetStatusUi(status: string | null | undefined): UiEncoding {
  if (status && status in ASSET_STATUS_UI) return ASSET_STATUS_UI[status as ItemAssetStatus];
  return ASSET_STATUS_UI.placeholder;
}

export const SOURCE_UI: Record<InventorySource, UiEncoding> = {
  scavenged: { label: "Scavenged in the Hollow", color: V21_PALETTE.slate, symbol: "leaf", pattern: "solid" },
  brewed: { label: "Brewed by Alder", color: V21_PALETTE.violet, symbol: "flask", pattern: "double" },
  crafted: { label: "Crafted by Alder", color: V21_PALETTE.copper, symbol: "gear", pattern: "solid" },
  visitor_gift: { label: "Visitor Gift", color: V21_PALETTE.cyan, symbol: "heart", pattern: "double" },
  tik_gift: { label: "Gift from Tik", color: V21_PALETTE.amber, symbol: "star", pattern: "solid" },
  vending: { label: "Vending Contraption", color: V21_PALETTE.copper, symbol: "vending", pattern: "solid" },
  wish: { label: "Wish granted", color: V21_PALETTE.violet, symbol: "spark", pattern: "dashed" },
};

export function sourceUi(source: string | null | undefined): UiEncoding {
  if (source && source in SOURCE_UI) return SOURCE_UI[source as InventorySource];
  return { label: "Unknown source", color: V21_PALETTE.slate, symbol: "mote", pattern: "solid" };
}

export const STORAGE_SLOT_UI: Record<StorageSlot, { label: string; color: string; symbol: string }> = {
  satchel: { label: "Satchel", color: V21_PALETTE.amber, symbol: "satchel" },
  roost_shelf: { label: "Roost Shelf", color: V21_PALETTE.copper, symbol: "shelf" },
  atelier_bench: { label: "Atelier Bench", color: V21_PALETTE.cyan, symbol: "hammer" },
  world_placed: { label: "Placed in the World", color: V21_PALETTE.violet, symbol: "map" },
};

export const PARTITION_UI: Record<MemoryPartition, { label: string; color: string; symbol: string }> = {
  episodic: { label: "Episodic", color: V21_PALETTE.amber, symbol: "mote" },
  social: { label: "Social", color: V21_PALETTE.cyan, symbol: "heart" },
  creation: { label: "Creation", color: V21_PALETTE.violet, symbol: "star" },
  discovery: { label: "Discovery", color: V21_PALETTE.copper, symbol: "gear" },
  maker_interaction: { label: "Maker interaction", color: V21_PALETTE.slate, symbol: "feather" },
};

export function partitionUi(partition: string): { label: string; color: string; symbol: string } {
  if (partition in PARTITION_UI) return PARTITION_UI[partition as MemoryPartition];
  return { label: partition, color: V21_PALETTE.slate, symbol: "ring" };
}

export const EFFECT_FX_UI: Record<string, UiEncoding> = {
  warm_amber_motes: { label: "Warm amber motes", color: V21_PALETTE.amber, symbol: "mote", pattern: "solid" },
  sleepy_steam: { label: "Sleepy steam", color: V21_PALETTE.slate, symbol: "cloud", pattern: "dashed" },
  soot_cloud: { label: "Soot cloud", color: V21_PALETTE.obsidian, symbol: "cloud", pattern: "solid" },
  hiccup_mist: { label: "Hiccup mist", color: V21_PALETTE.cyan, symbol: "drop", pattern: "double" },
  sparkle: { label: "Sparkle", color: V21_PALETTE.cyan, symbol: "star", pattern: "double" },
  none: { label: "No aura", color: V21_PALETTE.slate, symbol: "ring", pattern: "solid" },
};

export function effectFxUi(visualFx: string | null | undefined): UiEncoding {
  if (visualFx && visualFx in EFFECT_FX_UI) return EFFECT_FX_UI[visualFx]!;
  return EFFECT_FX_UI.sparkle!;
}

/** Double-encoded synapse legend: solid amber + gear, double cyan + spark, dashed violet + stop. */
export const SYNAPSE_UI: Record<SynapseMode, { label: string; color: string; lineStyle: UiPattern; icon: string }> = {
  engine: {
    label: V21_SYNAPSE_ENCODING.engine.label,
    color: V21_SYNAPSE_ENCODING.engine.color,
    lineStyle: V21_SYNAPSE_ENCODING.engine.line_style,
    icon: V21_SYNAPSE_ENCODING.engine.icon,
  },
  ai: {
    label: V21_SYNAPSE_ENCODING.ai.label,
    color: V21_SYNAPSE_ENCODING.ai.color,
    lineStyle: V21_SYNAPSE_ENCODING.ai.line_style,
    icon: V21_SYNAPSE_ENCODING.ai.icon,
  },
  stopped: {
    label: V21_SYNAPSE_ENCODING.stopped.label,
    color: V21_SYNAPSE_ENCODING.stopped.color,
    lineStyle: V21_SYNAPSE_ENCODING.stopped.line_style,
    icon: V21_SYNAPSE_ENCODING.stopped.icon,
  },
};

export function synapseUi(mode: SynapseMode | string): { label: string; color: string; lineStyle: UiPattern; icon: string } {
  if (mode === "ai" || mode === "stopped" || mode === "engine") return SYNAPSE_UI[mode];
  return SYNAPSE_UI.engine;
}

export type BrainLinkTransport = "connecting" | "websocket" | "poll" | "offline";

/** One live-status suffix for /brain: never "Waiting for live signal" beside a connected socket. */
export function brainSignalSuffix(liveMode: SynapseMode | null, transport: BrainLinkTransport): string {
  if (liveMode) return ` · Signal: ${synapseUi(liveMode).label}`;
  return transport === "websocket" ? "" : " · Waiting for live signal";
}

export function edgeEncoding(edge: MriEdge): UiEncoding & { lineStyle: UiPattern; icon: string } {
  const mode = synapseUi(edge.mode);
  return {
    label: mode.label,
    color: /^#[0-9A-Fa-f]{6}$/.test(edge.color) ? edge.color : mode.color,
    symbol: edge.icon === "gear" ? "gear" : edge.icon === "spark" ? "spark" : "stop",
    pattern: edge.line_style,
    lineStyle: edge.line_style,
    icon: edge.icon,
  };
}

/* ------------------------------- MRI geometry ------------------------------- */

export interface MriPoint {
  x: number;
  y: number;
}

export const MRI_VIEWBOX = 480;
export const MRI_CENTER: MriPoint = { x: 240, y: 246 };
export const MRI_RING_RADIUS = 212;
export const MRI_SLICE = { rx: 148, ry: 116 };

export const MRI_NODE_POSITIONS: Record<MriNodeId, MriPoint> = {
  attention: { x: 240, y: 100 },
  decision: { x: 166, y: 120 },
  autopilot: { x: 96, y: 164 },
  writer: { x: 318, y: 118 },
  interests: { x: 108, y: 224 },
  knowledge: { x: 372, y: 220 },
  memory: { x: 114, y: 286 },
  wants: { x: 368, y: 282 },
  actions: { x: 172, y: 330 },
  people: { x: 308, y: 328 },
  feelings: { x: 240, y: 238 },
  the_town: { x: 240, y: 398 },
};

export const MRI_NODE_LABELS: Record<MriNodeId, string> = {
  decision: "DECISION (AI)",
  autopilot: "AUTOPILOT (NO AI)",
  writer: "WRITER (AI)",
  attention: "ATTENTION",
  interests: "INTERESTS",
  knowledge: "KNOWLEDGE",
  wants: "WANTS",
  memory: "MEMORY",
  actions: "ACTIONS",
  people: "PEOPLE",
  feelings: "FEELINGS",
  the_town: "THE TOWN",
};

/** Node kind drives its color+symbol; engine and AI nodes stay distinct without color. */
export const MRI_NODE_KIND: Record<MriNodeId, "ai" | "engine" | "core" | "town"> = {
  decision: "ai",
  autopilot: "engine",
  writer: "ai",
  attention: "engine",
  interests: "engine",
  knowledge: "engine",
  wants: "ai",
  memory: "engine",
  actions: "engine",
  people: "engine",
  feelings: "core",
  the_town: "town",
};

export const MRI_NODE_ENCODING: Record<"ai" | "engine" | "core" | "town", { color: string; symbol: string; label: string }> = {
  ai: { color: V21_PALETTE.cyan, symbol: "spark", label: "AI call" },
  engine: { color: V21_PALETTE.amber, symbol: "gear", label: "His engine" },
  core: { color: V21_PALETTE.copper, symbol: "heart", label: "Feelings core" },
  town: { color: V21_PALETTE.violet, symbol: "ring", label: "The town" },
};

export function nodeEncoding(id: MriNodeId) {
  return MRI_NODE_ENCODING[MRI_NODE_KIND[id]];
}

/** Clockwise position for stage 1..10, starting at the top (12 o'clock). */
export function ringStageAngle(stage: number): number {
  const clamped = Math.max(1, Math.min(10, Math.round(stage)));
  return -Math.PI / 2 + ((clamped - 1) / 10) * Math.PI * 2;
}

export function ringStagePoint(stage: number, radius = MRI_RING_RADIUS, center: MriPoint = MRI_CENTER): MriPoint {
  const angle = ringStageAngle(stage);
  return {
    x: center.x + Math.cos(angle) * radius,
    y: center.y + Math.sin(angle) * radius,
  };
}

export function ringStageLabel(stage: number): string {
  const index = Math.max(1, Math.min(10, Math.round(stage))) - 1;
  return MRI_RING_STAGES[index] ?? MRI_RING_STAGES[0];
}

export function ringStageIndex(stage: number): number {
  return Math.max(0, Math.min(9, Math.round(stage) - 1));
}

/** Stage number (1..10) nearest to an angle in radians. */
export function stageNearAngle(angle: number): number {
  const normalized = ((angle + Math.PI / 2) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  return Math.min(10, Math.floor(normalized / (Math.PI / 10)) + 1);
}

export interface SynapseCurve {
  d: string;
  mid: MriPoint;
  control: MriPoint;
}

/**
 * Quadratic Bézier between two nodes, bowed away from the brain center so the
 * synapse arcs wrap around the slice. `offset` shifts the curve sideways for
 * the double-line AI encoding.
 */
export function synapseCurve(from: MriPoint, to: MriPoint, offset = 0, curvature = 0.24): SynapseCurve {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / length;
  const ny = dx / length;
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  // Choose the perpendicular direction that points away from the center.
  const awaySign = nx * (midX - MRI_CENTER.x) + ny * (midY - MRI_CENTER.y) >= 0 ? 1 : -1;
  const bow = length * curvature;
  const shiftX = nx * offset;
  const shiftY = ny * offset;
  const a = { x: from.x + shiftX, y: from.y + shiftY };
  const b = { x: to.x + shiftX, y: to.y + shiftY };
  const control = {
    x: midX + nx * awaySign * bow + shiftX,
    y: midY + ny * awaySign * bow + shiftY,
  };
  const mid = {
    x: 0.25 * a.x + 0.5 * control.x + 0.25 * b.x,
    y: 0.25 * a.y + 0.5 * control.y + 0.25 * b.y,
  };
  return {
    d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${control.x.toFixed(1)} ${control.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
    mid,
    control,
  };
}

/** Two parallel curves for the double-line (AI) synapse encoding. */
export function doubleSynapsePaths(from: MriPoint, to: MriPoint, separation = 2.6): [SynapseCurve, SynapseCurve] {
  return [synapseCurve(from, to, separation / 2), synapseCurve(from, to, -separation / 2)];
}

/* ----------------------------- Memory recall ----------------------------- */

/** Returns exactly 30 non-negative integer recall counts, oldest day first. */
export function normalizeRecallStrip(strip: number[] | null | undefined): number[] {
  const out = new Array<number>(30).fill(0);
  if (Array.isArray(strip)) {
    for (let index = 0; index < 30; index += 1) {
      const value = Number(strip[index]);
      out[index] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    }
  }
  return out;
}

/** 0 = never recalled, 1..4 = rising recall density. Height and marker double-encode the value. */
export function recallBlockLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

const RECALL_HEIGHTS = [14, 40, 60, 80, 100] as const;

export function recallBlockHeight(level: number): number {
  const safe = Math.max(0, Math.min(4, Math.round(level)));
  return RECALL_HEIGHTS[safe] ?? RECALL_HEIGHTS[0];
}

export function recallMarked(level: number): boolean {
  return level >= 2;
}

export function recallStripTotal(strip: number[] | null | undefined): number {
  return normalizeRecallStrip(strip).reduce((sum, value) => sum + value, 0);
}

/* ------------------------- Effects & modifiers text ------------------------- */

const NEED_LABELS: Record<string, string> = {
  rest: "Rest",
  curiosity: "Curiosity",
  social: "Social",
  expression: "Expression",
  quiet: "Quiet",
  food: "Food",
  stimulation: "Stimulation",
};

function signedPercent(value: number): string {
  const pct = Math.round(value * 100);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

/** Human-readable modifier lines in English, e.g. "Quiet +16%", "Focus +25%". */
export function effectModifierLines(modifiers: EffectModifiers | null | undefined): string[] {
  if (!modifiers) return [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(modifiers.need_deltas ?? {})) {
    if (typeof value === "number" && Number.isFinite(value) && value !== 0) {
      const label = NEED_LABELS[key] ?? key.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
      lines.push(`${label} ${signedPercent(value)}`);
    }
  }
  const scalars: Array<[keyof EffectModifiers, string]> = [
    ["mood_delta", "Mood"],
    ["energy_delta", "Energy"],
    ["creativity_boost", "Creativity"],
    ["focus_boost", "Focus"],
  ];
  for (const [key, label] of scalars) {
    const value = modifiers[key];
    if (typeof value === "number" && Number.isFinite(value) && value !== 0) {
      lines.push(`${label} ${signedPercent(value)}`);
    }
  }
  return lines;
}

export function effectRemainingMs(expiresAt: string | null | undefined, nowMs: number = Date.now()): number {
  if (!expiresAt) return 0;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, parsed - nowMs);
}

/** "34m 05s", "12s" or "expired". */
export function formatRemaining(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "expired";
  const total = Math.ceil(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

/** Ordered list of MRI nodes for legends/tests. */
export const MRI_ORDERED_NODES: MriNodeId[] = [...MRI_NODE_IDS];
