"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { apiUrl } from "@/lib/api";
import {
  DRAWING_BRUSHES,
  drawingPalette,
  type DrawingBrush,
  type DrawingContent,
  type DrawingShape,
} from "@alders-hollow/shared";
import { clamp } from "@/lib/format";

/* ------------------------------ SVG renderer ------------------------------ */

function n(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function color(value: unknown, fallback = "none"): string {
  if (typeof value !== "string") return fallback;
  const clean = value.trim().slice(0, 48);
  if (!clean || clean.includes("url(") || clean.includes(";")) return fallback;
  return /^[#(),.%\sa-zA-Z0-9-]+$/.test(clean) ? clean : fallback;
}

function safePoints(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().slice(0, 2000);
  return /^[0-9eE.,\s-]+$/.test(clean) ? clean : null;
}

function safePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().slice(0, 6000);
  return /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(clean) ? clean : null;
}

function renderShape(shape: DrawingShape, index: number) {
  const shared = shape as { opacity?: number; stroke?: string; strokeWidth?: number; fill?: string; brush?: DrawingBrush };
  const opacity = shared.opacity === undefined ? 1 : clamp(n(shared.opacity, 1));
  const stroke = shared.stroke ? color(shared.stroke) : undefined;
  const strokeWidth = shared.strokeWidth === undefined ? undefined : Math.max(0, n(shared.strokeWidth, 1));
  const fill = shared.fill ? color(shared.fill) : undefined;
  const dash =
    shared.brush === "charcoal"
      ? "2 3"
      : shared.brush === "pencil"
        ? "1.5 2.5"
        : shared.brush === "stipple"
          ? "0.5 6"
          : undefined;

  switch (shape.kind) {
    case "circle":
      return (
        <circle
          key={index}
          cx={n(shape.cx, 320)}
          cy={n(shape.cy, 320)}
          r={Math.max(0, n(shape.r, 10))}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          strokeDasharray={dash}
        />
      );
    case "rect": {
      const x = n(shape.x, 0);
      const y = n(shape.y, 0);
      const width = Math.max(0, n(shape.width, 10));
      const height = Math.max(0, n(shape.height, 10));
      const rotate = shape.rotate === undefined ? 0 : n(shape.rotate, 0);
      return (
        <rect
          key={index}
          x={x}
          y={y}
          width={width}
          height={height}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          strokeDasharray={dash}
          transform={rotate ? `rotate(${rotate} ${x + width / 2} ${y + height / 2})` : undefined}
        />
      );
    }
    case "line":
      return (
        <line
          key={index}
          x1={n(shape.x1, 0)}
          y1={n(shape.y1, 0)}
          x2={n(shape.x2, 0)}
          y2={n(shape.y2, 0)}
          stroke={color(shape.stroke, "#FFB84C")}
          strokeWidth={Math.max(0.2, n(shape.strokeWidth, 2))}
          opacity={opacity}
          strokeLinecap="round"
          strokeDasharray={dash}
        />
      );
    case "polygon": {
      const points = safePoints(shape.points);
      if (!points) return null;
      return (
        <polygon
          key={index}
          points={points}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          strokeDasharray={dash}
        />
      );
    }
    case "path": {
      const d = safePath(shape.d);
      if (!d) return null;
      return (
        <path
          key={index}
          d={d}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={dash}
        />
      );
    }
    case "text":
      return (
        <text
          key={index}
          x={n(shape.x, 320)}
          y={n(shape.y, 320)}
          fill={color(shape.fill, "#E8D9B8")}
          fontSize={Math.max(6, Math.min(96, n(shape.size, 16)))}
          opacity={opacity}
          textAnchor="middle"
          style={{ fontFamily: "Georgia, Cambria, serif" }}
        >
          {String(shape.text ?? "").slice(0, 140)}
        </text>
      );
    default:
      return null;
  }
}

export function DrawingSvg({
  data,
  className = "",
  transparent = false,
}: {
  data: DrawingContent;
  className?: string;
  transparent?: boolean;
}) {
  const width = Math.max(64, Math.min(2400, n(data.width, 640)));
  const height = Math.max(64, Math.min(2400, n(data.height, 640)));
  const shapes = Array.isArray(data.shapes) ? data.shapes.slice(0, 500) : [];
  // The archive background is one full-canvas rect; skip it on fabric previews and exports.
  const printShapes = transparent
    ? shapes.filter(
        (shape) =>
          !(
            shape.kind === "rect" &&
            Math.abs(shape.x) < 0.01 &&
            Math.abs(shape.y) < 0.01 &&
            Math.abs(shape.width - width) < 0.01 &&
            Math.abs(shape.height - height) < 0.01
          ),
      )
    : shapes;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`h-auto w-full ${className}`}
      role="img"
      aria-label={`Drawing: ${String(data.motif || "untitled").slice(0, 80)}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {transparent ? null : <rect x="0" y="0" width={width} height={height} fill={color(data.background, "#0E131F")} />}
      {printShapes.map((shape, index) => renderShape(shape, index + 1))}
    </svg>
  );
}

/* ------------------------------ Color helpers ----------------------------- */

const PALETTE = drawingPalette();
const PALETTE_LABELS: Record<string, string> = {
  night: "Night",
  dusk: "Dusk",
  lantern: "Lantern",
  copper: "Copper",
  brass: "Brass",
  parchment: "Parchment",
  wood: "Wood",
  stone: "Stone",
  moss: "Moss",
  lake: "Lake",
  day: "Day",
  ink: "Ink",
};
const SWATCH_KEYS = ["lantern", "copper", "brass", "parchment", "wood", "moss", "day", "lake", "dusk", "night", "stone", "ink"] as const;

const TOOL_LABELS: Record<DrawingBrush, string> = {
  pencil: "Pencil",
  ink: "Ink pen",
  brush: "Brush",
  charcoal: "Charcoal",
  marker: "Marker",
  stipple: "Stipple",
  eraser: "Eraser",
};

function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const light = l / 100;
  const k = (value: number) => (value + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (value: number) => light - a * Math.max(-1, Math.min(k(value) - 3, Math.min(9 - k(value), 1)));
  const toHex = (value: number) =>
    Math.round(255 * value)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

function brushWidth(tool: DrawingBrush, size: number): number {
  switch (tool) {
    case "pencil":
      return Math.max(0.8, size * 0.5);
    case "ink":
      return Math.max(1, size * 0.8);
    case "brush":
      return Math.max(2, size * 1.8);
    case "charcoal":
      return Math.max(1.4, size * 1.25);
    case "marker":
      return Math.max(1.4, size * 1.1);
    case "stipple":
      return Math.max(1, size * 0.45);
    case "eraser":
      return Math.max(4, size * 2.4);
  }
}

function smoothPath(points: [number, number][]): string {
  if (points.length === 0) return "";
  const fmt = (value: number) => Math.round(value * 10) / 10;
  let d = `M ${fmt(points[0]![0])} ${fmt(points[0]![1])}`;
  for (let i = 1; i < points.length; i += 1) {
    const current = points[i]!;
    if (i < points.length - 1) {
      const next = points[i + 1]!;
      d += ` Q ${fmt(current[0])} ${fmt(current[1])} ${fmt((current[0] + next[0]) / 2)} ${fmt((current[1] + next[1]) / 2)}`;
    } else {
      d += ` L ${fmt(current[0])} ${fmt(current[1])}`;
    }
  }
  return d;
}

type ShapeMode = "free" | "line" | "rect" | "circle";
const SHAPE_MODES: { value: ShapeMode; label: string }[] = [
  { value: "free", label: "Free" },
  { value: "line", label: "Line" },
  { value: "rect", label: "Rect" },
  { value: "circle", label: "Circle" },
];

function makeShape(
  mode: ShapeMode,
  start: [number, number],
  end: [number, number],
  points: [number, number][],
  colorValue: string,
  tool: DrawingBrush,
  size: number,
  opacity: number,
  fill: boolean,
): DrawingShape | null {
  const width = brushWidth(tool, size);
  const stroke = tool === "eraser" ? "none" : colorValue;
  const effectiveOpacity =
    tool === "pencil" ? opacity * 0.85 : tool === "charcoal" ? opacity * 0.7 : tool === "stipple" ? opacity * 0.85 : opacity;
  if (mode === "free") {
    if (points.length < 2) return null;
    return {
      kind: "path",
      d: smoothPath(points),
      fill: "none",
      stroke: tool === "eraser" ? colorValue : colorValue,
      strokeWidth: width,
      opacity: tool === "eraser" ? 1 : effectiveOpacity,
      brush: tool,
    };
  }
  if (mode === "line") {
    return {
      kind: "line",
      x1: start[0],
      y1: start[1],
      x2: end[0],
      y2: end[1],
      stroke: tool === "eraser" ? colorValue : colorValue,
      strokeWidth: width,
      opacity: tool === "eraser" ? 1 : effectiveOpacity,
      brush: tool,
    };
  }
  if (mode === "rect") {
    const x = Math.min(start[0], end[0]);
    const y = Math.min(start[1], end[1]);
    const w = Math.max(1, Math.abs(end[0] - start[0]));
    const h = Math.max(1, Math.abs(end[1] - start[1]));
    return {
      kind: "rect",
      x,
      y,
      width: w,
      height: h,
      fill: fill ? colorValue : "none",
      stroke: fill && tool === "brush" ? undefined : stroke,
      strokeWidth: fill ? Math.max(1, width * 0.4) : width,
      opacity: tool === "eraser" ? 1 : effectiveOpacity,
      brush: tool,
    };
  }
  const r = Math.max(1, Math.hypot(end[0] - start[0], end[1] - start[1]));
  return {
    kind: "circle",
    cx: start[0],
    cy: start[1],
    r,
    fill: fill ? colorValue : "none",
    stroke: fill && tool === "brush" ? undefined : stroke,
    strokeWidth: fill ? Math.max(1, width * 0.4) : width,
    opacity: tool === "eraser" ? 1 : effectiveOpacity,
    brush: tool,
  };
}

/* ----------------------------- Provenance & print ------------------------- */

interface PrintCheckPayload {
  print_check: {
    ok: boolean;
    issues: string[];
    dpi: number;
    print_size_in: { width: number; height: number };
    pixels: { width: number; height: number };
    checks: {
      min_stroke_mm: { value: number; threshold: number; ok: boolean };
      light_contrast: { max_ratio: number; ok: boolean };
      dark_contrast: { max_ratio: number; ok: boolean };
      palette_count: { value: number; max: number; ok: boolean };
      safe_margin: { ok: boolean };
    };
  };
}

function ShirtMockup({ data, tone }: { data: DrawingContent; tone: "light" | "dark" }) {
  const shirt = tone === "light" ? "#EFEAE0" : "#1B1B1F";
  const shade = tone === "light" ? "#CFC5B2" : "#34343C";
  const seam = tone === "light" ? "#B9AE99" : "#40414B";
  return (
    <div className="relative aspect-square overflow-hidden rounded-xl border border-white/10 bg-[#080d16] p-2">
      <svg viewBox="0 0 300 320" className="h-full w-full" role="img" aria-label={`${tone} shirt mockup with Alder's drawing`}>
        <path
          d="M92 34 L62 48 L18 94 L52 130 L78 110 L78 294 L222 294 L222 110 L248 130 L282 94 L238 48 L208 34 Q188 56 150 56 Q112 56 92 34 Z"
          fill={shirt}
          stroke={seam}
          strokeWidth="2.5"
        />
        <path d="M84 52 Q150 82 216 52" fill="none" stroke={seam} strokeWidth="3" />
        <path d="M18 94 L52 130 M282 94 L248 130" stroke={shade} strokeWidth="3" />
        <path d="M78 286 L222 286" stroke={shade} strokeWidth="2" opacity="0.6" />
      </svg>
      <div className="absolute left-1/2 top-[49%] w-[42%] -translate-x-1/2 -translate-y-1/2">
        <DrawingSvg data={data} transparent className="h-full w-full" />
      </div>
      <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-[#080d16]/85 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-white/55">
        {tone} shirt
      </span>
    </div>
  );
}

function PrintProvenancePanel({ data, artifactId }: { data: DrawingContent; artifactId?: number }) {
  const [check, setCheck] = useState<PrintCheckPayload["print_check"] | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);

  useEffect(() => {
    if (!artifactId) return;
    let cancelled = false;
    setCheck(null);
    setCheckFailed(false);
    fetch(apiUrl(`/api/v1/artifacts/${artifactId}/print-check`), { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((payload: PrintCheckPayload) => {
        if (!cancelled) setCheck(payload.print_check);
      })
      .catch(() => {
        if (!cancelled) setCheckFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [artifactId]);

  const provenance = data.provenance;
  const author = provenance?.author ?? "Alder";
  const tool = provenance?.tool ?? data.tool ?? (data.brushes && data.brushes.length > 0 ? data.brushes.join(", ") : "ink");
  const created = provenance?.created_at ?? null;
  const planner = provenance?.planner ?? data.planner ?? null;
  const plannerLabel = planner === "small_model" ? "planned by Alder (small model)" : planner === "pad_rules" ? "Alder's pad rules (offline)" : planner === "fallback" ? "procedural fallback" : "legacy archive";
  const svgHref = artifactId ? apiUrl(`/api/v1/artifacts/${artifactId}/export.svg`) : null;
  const pngHref = artifactId ? apiUrl(`/api/v1/artifacts/${artifactId}/export.png`) : null;

  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-[#0a1019] p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/45">Authorship &amp; print</p>
        {check ? (
          <span
            className={`rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${
              check.ok ? "border-emerald-300/35 bg-emerald-300/10 text-emerald-100" : "border-rose-300/35 bg-rose-300/10 text-rose-100"
            }`}
          >
            {check.ok ? "Print ready" : `${check.issues.length} print ${check.issues.length === 1 ? "issue" : "issues"}`}
          </span>
        ) : checkFailed ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/40">Print check unavailable</span>
        ) : artifactId ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/40">Checking print…</span>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] leading-relaxed sm:grid-cols-3">
        <div><dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">Author</dt><dd className="text-hollow-parchment">{author}</dd></div>
        <div><dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">Tool</dt><dd className="text-hollow-parchment">{tool}</dd></div>
        <div><dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">Seed</dt><dd className="truncate font-mono text-hollow-parchment">{data.seed}</dd></div>
        <div className="col-span-2"><dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">Motif</dt><dd className="text-hollow-parchment">{provenance?.motif ?? data.motif}</dd></div>
        <div><dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">Source</dt><dd className="text-white/65">{plannerLabel}</dd></div>
        <div className="col-span-2 sm:col-span-3"><dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">Made</dt><dd className="text-white/65">{created ? new Date(created).toLocaleString("en-GB") : "recorded in the archive"}</dd></div>
      </dl>

      {check ? (
        <div className="grid gap-1.5 text-[11px] text-white/55 sm:grid-cols-2">
          <p>Print: {check.print_size_in.width} × {check.print_size_in.height} in · {check.dpi} DPI · {check.pixels.width} × {check.pixels.height} px · transparent</p>
          <p>Thinnest stroke {check.checks.min_stroke_mm.value} mm · {check.checks.palette_count.value}/{check.checks.palette_count.max} colours · contrast light {check.checks.light_contrast.max_ratio}:1 · dark {check.checks.dark_contrast.max_ratio}:1</p>
          {check.issues.length > 0 ? (
            <ul className="col-span-full list-inside list-disc text-rose-100/80">
              {check.issues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}

      {svgHref && pngHref ? (
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={svgHref}
            download={`alder-print-${artifactId}.svg`}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-white/15 bg-white/[0.04] px-3 text-xs text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline focus-visible:outline-2 focus-visible:outline-hollow-lantern"
          >
            Download SVG master
          </a>
          <a
            href={pngHref}
            download={`alder-print-${artifactId}.png`}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-hollow-lantern/45 bg-hollow-lantern/10 px-3 text-xs text-hollow-lantern transition hover:bg-hollow-lantern/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-hollow-lantern"
          >
            Download PNG · 300 DPI
          </a>
        </div>
      ) : null}

      <div>
        <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/40">Shirt mockup · safe print area</p>
        <div className="grid grid-cols-2 gap-2">
          <ShirtMockup data={data} tone="light" />
          <ShirtMockup data={data} tone="dark" />
        </div>
      </div>
    </div>
  );
}

/* --------------------------------- Pad UI --------------------------------- */

export default function DrawingPad({ data, artifactId }: { data: DrawingContent; artifactId?: number }) {
  const [tool, setTool] = useState<DrawingBrush>("pencil");
  const [shapeMode, setShapeMode] = useState<ShapeMode>("free");
  const [fill, setFill] = useState(false);
  const [size, setSize] = useState(6);
  const [opacity, setOpacity] = useState(0.9);
  const [hue, setHue] = useState(38);
  const [saturation, setSaturation] = useState(78);
  const [lightness, setLightness] = useState(62);
  const [colorHex, setColorHex] = useState("#F0B45A");
  const [scratch, setScratch] = useState<DrawingShape[]>([]);
  const [draft, setDraft] = useState<DrawingShape | null>(null);
  const pointer = useRef<{ start: [number, number]; points: [number, number][]; active: boolean } | null>(null);

  const activeColor = tool === "eraser" ? data.background : colorHex;
  const usedBrushes = useMemo(() => {
    const found = new Set<DrawingBrush>(Array.isArray(data.brushes) ? data.brushes : []);
    for (const shape of data.shapes) {
      if (shape.brush) found.add(shape.brush);
    }
    return [...found].filter((brush) => brush !== "eraser");
  }, [data]);
  const combined = useMemo<DrawingContent>(
    () => ({
      ...data,
      shapes: [...data.shapes, ...scratch, ...(draft ? [draft] : [])],
    }),
    [data, scratch, draft],
  );

  const pickHue = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const radius = Math.min(rect.width, rect.height) / 2;
    const distance = Math.min(1, Math.hypot(dx, dy) / radius);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    const nextHue = ((angle % 360) + 360) % 360;
    const nextSat = Math.round(25 + distance * 75);
    setHue(nextHue);
    setSaturation(nextSat);
    setColorHex(hslToHex(nextHue, nextSat, lightness));
  };

  const setWheelColor = (nextHue: number, nextSat: number, nextLight: number) => {
    setHue(nextHue);
    setSaturation(nextSat);
    setLightness(nextLight);
    setColorHex(hslToHex(nextHue, nextSat, nextLight));
  };

  const toCanvasPoint = (event: ReactPointerEvent<SVGSVGElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp(((event.clientX - rect.left) / rect.width) * 640, 0, 640);
    const y = clamp(((event.clientY - rect.top) / rect.height) * 640, 0, 640);
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== undefined && event.button !== 0) return;
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic or already-released pointer: drawing still works without capture.
    }
    const point = toCanvasPoint(event);
    pointer.current = { start: point, points: [point], active: true };
    const shape = makeShape(
      shapeMode,
      point,
      [point[0] + 1, point[1] + 1],
      [point, [point[0] + 1, point[1] + 1]],
      activeColor,
      tool,
      size,
      opacity,
      fill,
    );
    if (shape) setDraft(shape);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const state = pointer.current;
    if (!state?.active) return;
    const point = toCanvasPoint(event);
    if (shapeMode === "free") state.points.push(point);
    const shape = makeShape(
      shapeMode,
      state.start,
      point,
      shapeMode === "free" ? state.points : [state.start, point],
      activeColor,
      tool,
      size,
      opacity,
      fill,
    );
    if (shape) setDraft(shape);
  };

  const finishStroke = (event: ReactPointerEvent<SVGSVGElement>) => {
    const state = pointer.current;
    if (!state?.active) return;
    const point = toCanvasPoint(event);
    if (shapeMode === "free") state.points.push(point);
    const shape = makeShape(
      shapeMode,
      state.start,
      point,
      shapeMode === "free" ? state.points : [state.start, point],
      activeColor,
      tool,
      size,
      opacity,
      fill,
    );
    if (shape) setScratch((list) => [...list, shape].slice(-80));
    pointer.current = null;
    setDraft(null);
  };

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#080c14] p-2 shadow-inner sm:p-3">
        <div className="relative overflow-hidden rounded-lg">
          <DrawingSvg data={combined} className="rounded-lg" />
          <svg
            viewBox="0 0 640 640"
            className="absolute inset-0 h-full w-full cursor-crosshair touch-none rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-hollow-lantern"
            role="application"
            aria-label="Drawing pad: draw on top of Alder's sketch with the selected brush, colour and shape"
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          >
            <rect x="0" y="0" width="640" height="640" fill="transparent" />
          </svg>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0a1019] p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/45">Drawing pad</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-ghost !px-3 !py-1.5 !text-xs"
              onClick={() => setScratch((list) => list.slice(0, -1))}
              disabled={scratch.length === 0}
            >
              Undo
            </button>
            <button
              type="button"
              className="btn-ghost !px-3 !py-1.5 !text-xs"
              onClick={() => setScratch([])}
              disabled={scratch.length === 0}
            >
              Clear overlay
            </button>
          </div>
        </div>

        <div className="mt-3 grid gap-4 lg:grid-cols-[152px_1fr]">
          <div className="flex flex-col items-center gap-2">
            <div
              role="slider"
              tabIndex={0}
              aria-label="Colour wheel: hue and saturation"
              aria-valuemin={0}
              aria-valuemax={360}
              aria-valuenow={Math.round(hue)}
              aria-valuetext={`${colorHex}, hue ${Math.round(hue)}, saturation ${Math.round(saturation)} percent`}
              className="relative h-[136px] w-[136px] cursor-crosshair touch-none rounded-full shadow-[0_0_0_1px_rgba(255,255,255,0.12)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hollow-lantern"
              style={{
                background: "conic-gradient(from 0deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)",
              }}
              onPointerDown={pickHue}
              onPointerMove={(event) => {
                if (event.buttons === 1) pickHue(event);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") setWheelColor((hue + 345) % 360, saturation, lightness);
                if (event.key === "ArrowRight") setWheelColor((hue + 15) % 360, saturation, lightness);
                if (event.key === "ArrowUp") setWheelColor(hue, Math.min(100, saturation + 8), lightness);
                if (event.key === "ArrowDown") setWheelColor(hue, Math.max(0, saturation - 8), lightness);
              }}
            >
              <div
                className="absolute inset-[26px] rounded-full border border-white/20 shadow-inner"
                style={{ background: colorHex }}
                aria-hidden="true"
              />
              <span
                className="pointer-events-none absolute left-1/2 top-1/2 h-0 w-0"
                style={{ transform: `rotate(${hue - 90}deg)` }}
                aria-hidden="true"
              >
                <span
                  className="absolute block h-3 w-3 rounded-full border-2 border-white shadow"
                  style={{
                    transform: `translate(-50%, -50%) translateX(${Math.min(58, 28 + (saturation / 100) * 30)}px)`,
                    background: colorHex,
                  }}
                />
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-5 w-5 rounded-full border border-white/25" style={{ background: activeColor }} aria-hidden="true" />
              <span className="font-mono text-[11px] uppercase text-white/65">{tool === "eraser" ? "eraser" : colorHex}</span>
            </div>
            <label className="flex w-full items-center gap-2 text-[11px] text-white/55">
              <span className="font-mono uppercase tracking-[0.12em]">Light</span>
              <input
                type="range"
                min={18}
                max={86}
                value={lightness}
                onChange={(event) => setWheelColor(hue, saturation, Number(event.target.value))}
                className="h-1 w-full accent-hollow-lantern"
                aria-label="Colour lightness"
              />
            </label>
          </div>

          <div className="min-w-0 space-y-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/40">World palette</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {SWATCH_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    title={PALETTE_LABELS[key] ?? key}
                    aria-label={`${PALETTE_LABELS[key] ?? key} palette colour`}
                    aria-pressed={colorHex.toLowerCase() === PALETTE[key].toLowerCase()}
                    onClick={() => {
                      setColorHex(PALETTE[key]);
                      setTool((current) => (current === "eraser" ? "ink" : current));
                    }}
                    className="h-7 w-7 rounded-full border border-white/20 transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hollow-lantern aria-pressed:ring-2 aria-pressed:ring-hollow-lantern aria-pressed:ring-offset-2 aria-pressed:ring-offset-[#0a1019]"
                    style={{ background: PALETTE[key] }}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Brushes">
              {DRAWING_BRUSHES.map((brush) => (
                <button
                  key={brush}
                  type="button"
                  aria-pressed={tool === brush}
                  onClick={() => setTool(brush)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hollow-lantern ${
                    tool === brush
                      ? "border-hollow-lantern/70 bg-hollow-lantern/15 text-hollow-parchment"
                      : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white/85"
                  }`}
                >
                  {TOOL_LABELS[brush]}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Shape modes">
              {SHAPE_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  aria-pressed={shapeMode === mode.value}
                  onClick={() => setShapeMode(mode.value)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hollow-lantern ${
                    shapeMode === mode.value
                      ? "border-hollow-lantern/70 bg-hollow-lantern/15 text-hollow-parchment"
                      : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white/85"
                  }`}
                >
                  {mode.label}
                </button>
              ))}
              <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-white/65">
                <input
                  type="checkbox"
                  checked={fill}
                  onChange={(event) => setFill(event.target.checked)}
                  disabled={shapeMode === "free" || shapeMode === "line"}
                  className="accent-hollow-lantern"
                />
                Fill
              </label>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-[11px] text-white/55">
                <span className="w-10 font-mono uppercase tracking-[0.12em]">Size</span>
                <input
                  type="range"
                  min={1}
                  max={28}
                  value={size}
                  onChange={(event) => setSize(Number(event.target.value))}
                  className="h-1 w-full accent-hollow-lantern"
                  aria-label="Brush size"
                />
                <span className="w-6 text-right font-mono text-white/70">{size}</span>
              </label>
              <label className="flex items-center gap-2 text-[11px] text-white/55">
                <span className="w-12 font-mono uppercase tracking-[0.12em]">Opacity</span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={Math.round(opacity * 100)}
                  onChange={(event) => setOpacity(Number(event.target.value) / 100)}
                  className="h-1 w-full accent-hollow-lantern"
                  aria-label="Brush opacity"
                />
                <span className="w-8 text-right font-mono text-white/70">{Math.round(opacity * 100)}%</span>
              </label>
            </div>

            <p className="text-[11px] leading-relaxed text-white/40">
              Your strokes stay in this overlay only; Alder&apos;s archived drawing is unchanged.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-white/45">
        <span className="rounded-full border border-white/10 px-2.5 py-1">motif: {data.motif}</span>
        <span className="rounded-full border border-white/10 px-2.5 py-1">seed {data.seed}</span>
        {data.style ? <span className="rounded-full border border-white/10 px-2.5 py-1">{data.style}</span> : null}
        {usedBrushes.length > 0 ? (
          <span className="rounded-full border border-white/10 px-2.5 py-1">brushes: {usedBrushes.join(", ")}</span>
        ) : null}
        {Array.isArray(data.palette) && data.palette.length > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1">
            colours:
            {data.palette.slice(0, 6).map((value, index) => (
              <span key={`${value}-${index}`} className="inline-block h-2.5 w-2.5 rounded-full border border-white/20" style={{ background: value }} />
            ))}
          </span>
        ) : null}
        {data.planner ? (
          <span className="rounded-full border border-white/10 px-2.5 py-1">
            {data.planner === "small_model" ? "planned by Alder" : data.planner === "pad_rules" ? "Alder pad rules" : "Alder fallback"}
          </span>
        ) : null}
      </div>

      <PrintProvenancePanel data={data} artifactId={artifactId} />
    </div>
  );
}
