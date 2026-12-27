import {
  drawingPalette,
  drawingStyleFor,
  type DrawingBrush,
  type DrawingContent,
  type DrawingOp,
  type DrawingPlan,
  type DrawingShape,
  type StampSymbol,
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
    case "marker":
      return Math.max(1.4, s * 1.1);
    case "stipple":
      return Math.max(1, s * 0.45);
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

interface StampStyle {
  color: string;
  bg: string;
  opacity: number;
  sw: number;
  brush: DrawingBrush;
}

/**
 * Render one compact stamp symbol as a small group of existing DrawingShape kinds,
 * centred on (cx, cy) with radius R pixels. All relative coordinates run from -1 to 1.
 */
function stampShapes(sym: StampSymbol, cx: number, cy: number, R: number, st: StampStyle): DrawingShape[] {
  const out: DrawingShape[] = [];
  const r1 = (value: number) => Math.round(value * 10) / 10;
  const X = (dx: number) => r1(cx + dx * R);
  const Y = (dy: number) => r1(cy + dy * R);
  const sw = st.sw;
  const thin = Math.max(1, r1(sw * 0.6));

  const circle = (dx: number, dy: number, r: number, fill?: string, stroke?: string, strokeWidth?: number, opacity?: number) => {
    out.push({
      kind: "circle",
      cx: X(dx),
      cy: Y(dy),
      r: r1(r * R),
      fill,
      stroke,
      strokeWidth: stroke ? (strokeWidth ?? thin) : undefined,
      opacity: opacity ?? st.opacity,
      brush: st.brush,
    });
  };
  const rect = (dx: number, dy: number, w: number, h: number, fill?: string, stroke?: string, strokeWidth?: number, opacity?: number) => {
    out.push({
      kind: "rect",
      x: X(dx),
      y: Y(dy),
      width: r1(w * R),
      height: r1(h * R),
      fill,
      stroke,
      strokeWidth: stroke ? (strokeWidth ?? thin) : undefined,
      opacity: opacity ?? st.opacity,
      brush: st.brush,
    });
  };
  const line = (dx1: number, dy1: number, dx2: number, dy2: number, stroke = st.color, strokeWidth = sw, opacity = st.opacity) => {
    out.push({ kind: "line", x1: X(dx1), y1: Y(dy1), x2: X(dx2), y2: Y(dy2), stroke, strokeWidth, opacity, brush: st.brush });
  };
  const poly = (pts: [number, number][], fill?: string, stroke?: string, strokeWidth = thin, opacity = st.opacity) => {
    out.push({
      kind: "polygon",
      points: pts.map(([dx, dy]) => `${X(dx)},${Y(dy)}`).join(" "),
      fill,
      stroke,
      strokeWidth: stroke ? strokeWidth : undefined,
      opacity,
      brush: st.brush,
    });
  };
  const path = (pts: [number, number][], stroke = st.color, strokeWidth = sw, opacity = st.opacity) => {
    out.push({
      kind: "path",
      d: smoothPath(pts.map(([dx, dy]) => [X(dx), Y(dy)] as [number, number])),
      fill: "none",
      stroke,
      strokeWidth,
      opacity,
      brush: st.brush,
    });
  };

  switch (sym) {
    case "moon": {
      circle(0, 0, 0.85, st.color, undefined, undefined, st.opacity);
      circle(0.36, -0.22, 0.72, st.bg, undefined, undefined, 1);
      break;
    }
    case "star": {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i += 1) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const radius = i % 2 === 0 ? 0.9 : 0.38;
        pts.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
      }
      poly(pts, st.color, st.color, thin);
      break;
    }
    case "owl": {
      poly([[-0.62, -0.32], [-0.42, -0.9], [-0.18, -0.5]], st.color);
      poly([[0.62, -0.32], [0.42, -0.9], [0.18, -0.5]], st.color);
      circle(0, 0.12, 0.8, st.color, undefined, undefined, st.opacity * 0.95);
      circle(-0.3, -0.12, 0.26, st.bg, undefined, undefined, 0.95);
      circle(0.3, -0.12, 0.26, st.bg, undefined, undefined, 0.95);
      circle(-0.3, -0.12, 0.11, st.color);
      circle(0.3, -0.12, 0.11, st.color);
      poly([[-0.11, 0.08], [0.11, 0.08], [0, 0.28]], st.bg);
      line(-0.22, 0.86, -0.22, 1.04, st.bg, thin, 0.9);
      line(0.22, 0.86, 0.22, 1.04, st.bg, thin, 0.9);
      break;
    }
    case "leaf": {
      poly([[-0.62, 0.55], [-0.5, -0.05], [0, -0.55], [0.62, -0.6], [0.12, 0.02], [0, 0.55]], st.color, st.color, thin);
      line(-0.62, 0.55, 0.56, -0.55, st.bg, Math.max(1, r1(sw * 0.5)), 0.85);
      line(-0.62, 0.55, -0.84, 0.84, st.color, thin);
      break;
    }
    case "door": {
      rect(-0.42, -0.75, 0.84, 1.5, st.color, st.color, thin, st.opacity * 0.35);
      rect(-0.28, -0.58, 0.56, 0.56, undefined, st.color, thin);
      rect(-0.28, 0.12, 0.56, 0.46, undefined, st.color, thin);
      circle(0.22, 0.02, 0.08, st.color);
      line(-0.62, 0.78, 0.62, 0.78, st.color, sw);
      break;
    }
    case "rune": {
      line(0, -0.85, 0, 0.85, st.color, sw * 1.15);
      line(0, -0.85, 0.6, -0.25, st.color, sw * 1.15);
      line(0, -0.05, 0.62, 0.6, st.color, sw * 1.15);
      line(0, -0.45, -0.42, -0.05, st.color, sw);
      break;
    }
    case "lantern": {
      circle(0, -0.82, 0.14, undefined, st.color, thin);
      rect(-0.46, -0.66, 0.92, 0.18, st.color);
      rect(-0.36, -0.46, 0.72, 1.0, st.color, st.color, thin, st.opacity * 0.45);
      circle(0, 0.04, 0.24, st.bg, undefined, undefined, 0.9);
      rect(-0.45, 0.52, 0.9, 0.16, st.color);
      break;
    }
    case "wave": {
      path([[-0.85, 0.2], [-0.55, -0.28], [-0.25, 0.2], [0.05, -0.28], [0.35, 0.2], [0.65, -0.28], [0.9, 0.12]], st.color, sw * 1.3);
      path([[-0.72, 0.62], [-0.42, 0.2], [-0.12, 0.62], [0.18, 0.2], [0.48, 0.62], [0.76, 0.3]], st.color, thin, st.opacity * 0.75);
      break;
    }
    case "spiral": {
      const pts: [number, number][] = [];
      for (let i = 0; i <= 28; i += 1) {
        const t = i / 28;
        const angle = t * Math.PI * 4.5;
        const radius = 0.1 + 0.8 * t;
        pts.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
      }
      path(pts, st.color, sw);
      break;
    }
    case "feather": {
      path([[-0.72, 0.72], [-0.34, 0.3], [0.08, -0.14], [0.64, -0.72]], st.color, sw * 1.1);
      line(-0.42, 0.36, -0.66, -0.02, st.color, thin);
      line(-0.42, 0.36, -0.05, 0.5, st.color, thin);
      line(-0.12, 0.04, -0.42, -0.36, st.color, thin);
      line(-0.12, 0.04, 0.22, 0.2, st.color, thin);
      line(0.2, -0.28, -0.08, -0.66, st.color, thin);
      line(0.2, -0.28, 0.5, -0.12, st.color, thin);
      line(0.48, -0.56, 0.24, -0.9, st.color, thin);
      break;
    }
    case "mushroom": {
      rect(-0.22, 0.02, 0.44, 0.78, st.color, st.color, thin, st.opacity * 0.55);
      poly([[-0.8, 0.08], [-0.62, -0.42], [0, -0.72], [0.62, -0.42], [0.8, 0.08]], st.color, st.color, thin);
      circle(-0.32, -0.28, 0.1, st.bg, undefined, undefined, 0.9);
      circle(0.18, -0.38, 0.09, st.bg, undefined, undefined, 0.9);
      circle(0.42, -0.06, 0.07, st.bg, undefined, undefined, 0.9);
      break;
    }
    case "bridge": {
      path([[-0.88, 0.42], [-0.55, -0.12], [-0.2, -0.36], [0.2, -0.36], [0.55, -0.12], [0.88, 0.42]], st.color, sw * 1.1);
      line(-0.92, 0.2, 0.92, 0.2, st.color, sw);
      line(-0.58, 0.2, -0.58, 0.62, st.color, thin);
      line(0.58, 0.2, 0.58, 0.62, st.color, thin);
      line(-0.3, 0.2, -0.3, -0.28, st.color, thin);
      line(0.3, 0.2, 0.3, -0.28, st.color, thin);
      line(-0.75, 0.72, 0.75, 0.72, st.color, thin, st.opacity * 0.6);
      break;
    }
    case "book": {
      rect(-0.72, -0.55, 1.44, 1.1, st.color, st.color, thin, st.opacity * 0.35);
      line(-0.48, -0.55, -0.48, 0.55, st.color, sw);
      line(-0.3, -0.28, 0.54, -0.28, st.color, thin);
      line(-0.3, 0, 0.54, 0, st.color, thin);
      line(-0.3, 0.28, 0.38, 0.28, st.color, thin);
      break;
    }
    case "note": {
      circle(-0.36, 0.48, 0.24, st.color);
      circle(0.34, 0.28, 0.24, st.color);
      line(-0.14, 0.42, -0.14, -0.6, st.color, sw);
      line(0.56, 0.22, 0.56, -0.8, st.color, sw);
      line(-0.14, -0.6, 0.56, -0.8, st.color, sw * 1.5);
      break;
    }
    default:
      break;
  }
  return out;
}

function opToShapes(op: DrawingOp, colors: Record<string, string>, background: string): DrawingShape[] {
  const brush: DrawingBrush = op.t;
  const color = brush === "eraser" ? background : (colors[op.c ?? "parchment"] ?? colors.lantern ?? "#E8D9B8");
  const opacity = clampOpacity(op.o, brush === "pencil" ? 0.82 : brush === "charcoal" ? 0.7 : brush === "stipple" ? 0.85 : 0.95);
  const strokeWidth = strokeWidthFor(brush, op.s);
  const p = op.p ?? [];
  const filled = Boolean(op.f);

  switch (op.k) {
    case "line": {
      if (p.length < 4) return [];
      return [
        {
          kind: "line",
          x1: px(p[0]!),
          y1: px(p[1]!),
          x2: px(p[2]!),
          y2: px(p[3]!),
          stroke: color,
          strokeWidth,
          opacity,
          brush,
        },
      ];
    }
    case "path": {
      const points = pairs(p);
      if (points.length < 3) return [];
      return [
        {
          kind: "path",
          d: smoothPath(points),
          fill: "none",
          stroke: color,
          strokeWidth,
          opacity,
          brush,
        },
      ];
    }
    case "rect": {
      if (p.length < 4) return [];
      const x = Math.min(px(p[0]!), px(p[0]! + p[2]!));
      const y = Math.min(px(p[1]!), px(p[1]! + p[3]!));
      const width = Math.max(1, Math.min(CANVAS - x, Math.abs(px(p[2]!))));
      const height = Math.max(1, Math.min(CANVAS - y, Math.abs(px(p[3]!))));
      return [
        {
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
        },
      ];
    }
    case "circle": {
      if (p.length < 3) return [];
      const r = Math.max(1, Math.min(320, Math.abs(px(p[2]!))));
      return [
        {
          kind: "circle",
          cx: px(p[0]!),
          cy: px(p[1]!),
          r,
          fill: filled ? color : undefined,
          stroke: filled && brush === "brush" ? undefined : color,
          strokeWidth: filled ? (brush === "brush" ? undefined : Math.max(1, strokeWidth * 0.5)) : strokeWidth,
          opacity,
          brush,
        },
      ];
    }
    case "poly": {
      const points = pairs(p);
      if (points.length < 3) return [];
      return [
        {
          kind: "polygon",
          points: points.map(([x, y]) => `${x},${y}`).join(" "),
          fill: filled ? color : undefined,
          stroke: color,
          strokeWidth: filled ? Math.max(1, strokeWidth * 0.4) : strokeWidth,
          opacity,
          brush,
        },
      ];
    }
    case "stamp": {
      if (!op.sym || p.length < 3) return [];
      const cx = px(p[0]!);
      const cy = px(p[1]!);
      const radius = px(clampSize(p[2], 10, 60));
      return stampShapes(op.sym, cx, cy, radius, { color, bg: background, opacity, sw: strokeWidth, brush });
    }
    case "text": {
      const text = cleanText(op.text);
      if (!text || op.x === undefined || op.y === undefined) return [];
      return [
        {
          kind: "text",
          x: Math.max(80, Math.min(CANVAS - 80, px(op.x))),
          y: Math.max(24, Math.min(CANVAS - 12, px(op.y))),
          text,
          fill: color,
          size: Math.max(12, Math.min(42, clampSize(op.s, 5, 12) * 4)),
          opacity,
          brush: "ink",
        },
      ];
    }
    default:
      return [];
  }
}

export interface PlanBuildMeta {
  motif: string;
  seed: number;
  palette?: Partial<TownPalette> | null;
  tool?: string;
  planner?: "small_model" | "pad_rules";
  created_at?: string;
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
    if (op.k === "text") hasLabel = true;
    for (const shape of opToShapes(op, colors, background)) {
      shapes.push(shape);
      const brush = shape.brush ?? "ink";
      if (!usedBrushes.includes(brush)) usedBrushes.push(brush);
      const fill = "fill" in shape ? shape.fill : undefined;
      const stroke = "stroke" in shape ? shape.stroke : undefined;
      for (const value of [fill, stroke]) {
        if (value && value !== "none") usedColors.add(value);
      }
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
    y: 584,
    text: `Alder's Hollow · pad study ${meta.seed.toString(16).slice(0, 6)}`,
    fill: colors.day,
    size: 10,
    opacity: 0.5,
    brush: "pencil",
  });

  const planner = meta.planner ?? "small_model";
  const style = plan.style?.trim() || drawingStyleFor(meta.seed);
  const tool = meta.tool?.trim() || usedBrushes[0] || "ink";
  const tools = [...new Set([...(meta.tool?.trim() ? [meta.tool.trim()] : []), ...usedBrushes])];
  const palette = [...usedColors].slice(0, 12);
  const createdAt = meta.created_at ?? new Date().toISOString();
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
    palette,
    style,
    planner,
    tool,
    provenance: {
      version: 1,
      author: "Alder",
      seed: meta.seed,
      motif: meta.motif,
      tool,
      tools,
      palette,
      style,
      created_at: createdAt,
      planner,
      strokes: Math.max(0, shapes.length - 1),
    },
  };
}
