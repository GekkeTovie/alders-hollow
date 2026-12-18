import type { MriNodeId } from "@alders-hollow/shared";

/** Fixed geometry for the owl-brain graph. Labels sit outside the brain so they never overlap. */
export const BRAIN_VIEWBOX = { width: 760, height: 620 } as const;
export const BRAIN_CENTER = { x: 380, y: 292 } as const;

export interface BrainNodeLayout {
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  anchor: "start" | "middle" | "end";
  title: string;
}

export const BRAIN_NODE_LAYOUT: Record<MriNodeId, BrainNodeLayout> = {
  decision: { x: 150, y: 112, labelX: 126, labelY: 116, anchor: "end", title: "Decision (AI)" },
  autopilot: { x: 150, y: 190, labelX: 126, labelY: 194, anchor: "end", title: "Autopilot (no AI)" },
  interests: { x: 150, y: 268, labelX: 126, labelY: 272, anchor: "end", title: "Interests" },
  memory: { x: 150, y: 346, labelX: 126, labelY: 350, anchor: "end", title: "Memory" },
  actions: { x: 150, y: 424, labelX: 126, labelY: 428, anchor: "end", title: "Actions" },
  attention: { x: 610, y: 112, labelX: 634, labelY: 116, anchor: "start", title: "Attention" },
  writer: { x: 610, y: 190, labelX: 634, labelY: 194, anchor: "start", title: "Writer (AI)" },
  knowledge: { x: 610, y: 268, labelX: 634, labelY: 272, anchor: "start", title: "Knowledge" },
  wants: { x: 610, y: 346, labelX: 634, labelY: 350, anchor: "start", title: "Wants" },
  people: { x: 610, y: 424, labelX: 634, labelY: 428, anchor: "start", title: "People" },
  feelings: { x: 380, y: 300, labelX: 380, labelY: 356, anchor: "middle", title: "Feelings" },
  the_town: { x: 380, y: 552, labelX: 380, labelY: 590, anchor: "middle", title: "The town" },
};

/** Compact phone layout: short labels outside the brain, all visible at 390 px. */
export const BRAIN_MOBILE_VIEWBOX = { width: 420, height: 520 } as const;
export const BRAIN_MOBILE_CENTER = { x: 210, y: 232 } as const;

export const BRAIN_MOBILE_NODE_LAYOUT: Record<MriNodeId, BrainNodeLayout> = {
  decision: { x: 78, y: 92, labelX: 64, labelY: 96, anchor: "end", title: "Decision" },
  autopilot: { x: 78, y: 152, labelX: 64, labelY: 156, anchor: "end", title: "Autopilot" },
  interests: { x: 78, y: 212, labelX: 64, labelY: 216, anchor: "end", title: "Interests" },
  memory: { x: 78, y: 272, labelX: 64, labelY: 276, anchor: "end", title: "Memory" },
  actions: { x: 78, y: 332, labelX: 64, labelY: 336, anchor: "end", title: "Actions" },
  attention: { x: 342, y: 92, labelX: 356, labelY: 96, anchor: "start", title: "Attention" },
  writer: { x: 342, y: 152, labelX: 356, labelY: 156, anchor: "start", title: "Writer" },
  knowledge: { x: 342, y: 212, labelX: 356, labelY: 216, anchor: "start", title: "Knowledge" },
  wants: { x: 342, y: 272, labelX: 356, labelY: 276, anchor: "start", title: "Wants" },
  people: { x: 342, y: 332, labelX: 356, labelY: 336, anchor: "start", title: "People" },
  feelings: { x: 210, y: 232, labelX: 210, labelY: 284, anchor: "middle", title: "Feelings" },
  the_town: { x: 210, y: 438, labelX: 210, labelY: 474, anchor: "middle", title: "The town" },
};

export interface BrainEdgeCurve {
  d: string;
  midX: number;
  midY: number;
}

/** Quadratic curve between two brain nodes, bowed away from the centre. */
export function brainEdgeCurveFor(
  from: MriNodeId,
  to: MriNodeId,
  layout: Record<MriNodeId, BrainNodeLayout> = BRAIN_NODE_LAYOUT,
  center: { x: number; y: number } = BRAIN_CENTER,
  curvature = 0.14,
): BrainEdgeCurve {
  const a = layout[from];
  const b = layout[to];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / length;
  const ny = dx / length;
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  const away = nx * (midX - center.x) + ny * (midY - center.y) >= 0 ? 1 : -1;
  const bow = length * curvature;
  const cx = midX + nx * away * bow;
  const cy = midY + ny * away * bow;
  return {
    d: `M ${a.x} ${a.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`,
    midX: 0.25 * a.x + 0.5 * cx + 0.25 * b.x,
    midY: 0.25 * a.y + 0.5 * cy + 0.25 * b.y,
  };
}

export function brainEdgeCurve(from: MriNodeId, to: MriNodeId, curvature = 0.14): BrainEdgeCurve {
  return brainEdgeCurveFor(from, to, BRAIN_NODE_LAYOUT, BRAIN_CENTER, curvature);
}

/** Approximate label box for overlap checks (SVG units). */
export function brainLabelBox(
  id: MriNodeId,
  layout: Record<MriNodeId, BrainNodeLayout> = BRAIN_NODE_LAYOUT,
  charWidth = 6.1,
): { x1: number; y1: number; x2: number; y2: number } {
  const node = layout[id];
  const width = node.title.length * charWidth;
  const height = 14;
  const x1 = node.anchor === "end" ? node.labelX - width : node.anchor === "middle" ? node.labelX - width / 2 : node.labelX;
  return { x1, y1: node.labelY - height + 2, x2: x1 + width, y2: node.labelY + 2 };
}
