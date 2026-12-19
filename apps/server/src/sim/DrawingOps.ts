import {
  drawingPalette,
  drawingStyleFor,
  type DrawingBrush,
  type DrawingContent,
  type DrawingOp,
  type DrawingPlan,
  type DrawingShape,
  type TownPalette,
} from "@alders-hollow/shared";

const CANVAS = 640;

function px(value: number): number {
  return Math.round(Math.max(0, Math.min(CANVAS, (value / 100) * CANVAS)) * 10) / 10;
}

function clampSize(value: number | undefined, fallback: number, max: number): number {
  return Math.max(0.5, Math.min(max, typeof value === "number" && Number.isFinite(value) ? value : fallback));
}

function strokeWidthFor(tool: DrawingBrush, size: number | undefined): number {
  const s = clampSize(size, 5, 24);
  switch (tool) {
    case "pencil":
      return Math.max(1.2, s * 0.55);
    case "ink":
      return Math.max(1.4, s * 0.8);
    case "brush":
      return Math.max(2, s * 1.6);
    case "charcoal":
      return Math.max(1.6, s * 1.15);
    case "eraser":
      return Math.max(3, s * 2.2);
  }
}

function clampOpacity(value: number | undefined, fallback = 0.9): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0.05, Math.min(1, value));
}

function pairs(p: number[] | undefined): [number, number][] {
  const out: [number, number][] = [];
  const list = p ?? [];
  for (let i = 0; i + 1 < list.length; i += 2) out.push([px(list[i]!), px(list[i + 1]!)]);
  return out;
}

/** Smooth quadratic path through the given points (no unsafe SVG characters). */
function smoothPath(points: [number, number][]): string {
  if (points.length === 0) return "M 0 0";
  const fmt = (value: number) => Math.round(value * 10) / 10;
  let d = `M ${fmt(points[0]![0])} ${fmt(points[0]![1])}`;
  for (let i = 1; i < points.length; i += 1) {
    const current = points[i]!;
    if (i < points.length - 1) {
      const next = points[i + 1]!;
      const midX = (current[0] + next[0]) / 2;
      const midY = (current[1] + next[1]) / 2;
      d += ` Q ${fmt(current[0])} ${fmt(current[1])} ${fmt(midX)} ${fmt(midY)}`;
    } else {
      d += ` L ${fmt(current[0])} ${fmt(current[1])}`;
    }
  }
  return d;
}

function cleanText(value: string | undefined): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

function opToShape(op: DrawingOp, colors: Record<string, string>, background: string): DrawingShape | null {
  const brush: DrawingBrush = op.t;
  const color = brush === "eraser" ? background : (colors[op.c ?? "parchment"] ?? colors.lantern ?? "#E8D9B8");
  const opacity = clampOpacity(op.o, brush === "pencil" ? 0.82 : brush === "charcoal" ? 0.7 : 0.95);
  const strokeWidth = strokeWidthFor(brush, op.s);
  const p = op.p ?? [];
  const filled = Boolean(op.f);

  switch (op.k) {
    case "line": {
      if (p.length < 4) return null;
      return {
        kind: "line",
        x1: px(p[0]!),
        y1: px(p[1]!),
        x2: px(p[2]!),
        y2: px(p[3]!),
        stroke: color,
        strokeWidth,
        opacity,
        brush,
      };
    }
    case "path": {
      const points = pairs(p);
      if (points.length < 3) return null;
      return {
        kind: "path",
        d: smoothPath(points),
        fill: "none",
        stroke: color,
        strokeWidth,
        opacity,
        brush,
      };
    }
    case "rect": {
      if (p.length < 4) return null;
      const x = Math.min(px(p[0]!), px(p[0]! + p[2]!));
      const y = Math.min(px(p[1]!), px(p[1]! + p[3]!));
      const width = Math.max(1, Math.min(CANVAS - x, Math.abs(px(p[2]!))));
      const height = Math.max(1, Math.min(CANVAS - y, Math.abs(px(p[3]!))));
      return {
        kind: "rect",
        x,
        y,
        width,
        height,
        fill: filled ? color : undefined,
        stroke: filled && brush !== "brush" ? undefined : color,
        strokeWidth: filled ? (brush === "brush" ? undefined : Math.max(1, strokeWidth * 0.5)) : strokeWidth,
        opacity,
        brush,
      };
    }
    case "circle": {
      if (p.length < 3) return null;
      const r = Math.max(1, Math.min(320, Math.abs(px(p[2]!))));
      return {
        kind: "circle",
        cx: px(p[0]!),
        cy: px(p[1]!),
        r,
        fill: filled ? color : undefined,
        stroke: filled && brush === "brush" ? undefined : color,
        strokeWidth: filled ? (brush === "brush" ? undefined : Math.max(1, strokeWidth * 0.5)) : strokeWidth,
        opacity,
        brush,
      };
    }
    case "poly": {
      const points = pairs(p);
      if (points.length < 3) return null;
      return {
        kind: "polygon",
        points: points.map(([x, y]) => `${x},${y}`).join(" "),
        fill: filled ? color : undefined,
        stroke: color,
        strokeWidth: filled ? Math.max(1, strokeWidth * 0.4) : strokeWidth,
        opacity,
        brush,
      };
    }
    case "text": {
      const text = cleanText(op.text);
      if (!text || op.x === undefined || op.y === undefined) return null;
      return {
        kind: "text",
        x: Math.max(80, Math.min(CANVAS - 80, px(op.x))),
        y: Math.max(24, Math.min(CANVAS - 12, px(op.y))),
        text,
        fill: color,
        size: Math.max(12, Math.min(42, clampSize(op.s, 5, 12) * 4)),
        opacity,
        brush: "ink",
      };
    }
    default:
      return null;
  }
}

export interface PlanBuildMeta {
  motif: string;
  seed: number;
  palette?: Partial<TownPalette> | null;
}

/** Convert a validated compact LLM drawing plan into renderable DrawingContent. */
export function buildDrawingFromPlan(plan: DrawingPlan, meta: PlanBuildMeta): DrawingContent {
  const colors = drawingPalette(meta.palette);
  const background = colors[plan.bg ?? "night"] ?? colors.night;
  const shapes: DrawingShape[] = [
    { kind: "rect", x: 0, y: 0, width: CANVAS, height: CANVAS, fill: background, opacity: 1, brush: "brush" },
  ];
  const usedBrushes: DrawingBrush[] = [];
  const usedColors = new Set<string>();
  let hasLabel = false;

  for (const op of plan.ops) {
    const shape = opToShape(op, colors, background);
    if (!shape) continue;
    shapes.push(shape);
    const brush = shape.brush ?? "ink";
    if (!usedBrushes.includes(brush)) usedBrushes.push(brush);
    if (op.k === "text") hasLabel = true;
    const fill = "fill" in shape ? shape.fill : undefined;
    const stroke = "stroke" in shape ? shape.stroke : undefined;
    for (const value of [fill, stroke]) {
      if (value && value !== "none") usedColors.add(value);
    }
  }

  if (!hasLabel) {
    shapes.push({
      kind: "text",
      x: CANVAS / 2,
      y: 598,
      text: meta.motif.replace(/\s+/g, " ").trim().slice(0, 30).toUpperCase(),
      fill: colors.parchment,
      size: 15,
      opacity: 0.88,
      brush: "ink",
    });
  }
  shapes.push({
    kind: "text",
    x: CANVAS / 2,
    y: 624,
    text: `Alder's Hollow · pad study ${meta.seed.toString(16).slice(0, 6)}`,
    fill: colors.day,
    size: 10,
    opacity: 0.5,
    brush: "pencil",
  });

  return {
    v: 1,
    type: "drawing",
    width: CANVAS,
    height: CANVAS,
    background,
    motif: meta.motif,
    seed: meta.seed,
    shapes,
    brushes: usedBrushes,
    palette: [...usedColors].slice(0, 12),
    style: plan.style?.trim() || drawingStyleFor(meta.seed),
    planner: "small_model",
  };
}
