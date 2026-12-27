import zlib from "node:zlib";
import type { DrawingBrush, DrawingContent, DrawingPlan, DrawingShape, TownPalette } from "@alders-hollow/shared";
import { buildDrawingFromPlan } from "./DrawingOps";
import { buildPadPlan } from "../brain/PadPlanner";

export interface PrintArea {
  /** Print width in inches. */
  width_in: number;
  /** Print height in inches. */
  height_in: number;
  dpi: number;
  /** Safe margin on each side in inches. */
  safe_margin_in: number;
}

export const DEFAULT_PRINT_AREA: PrintArea = {
  width_in: 6,
  height_in: 6,
  dpi: 300,
  safe_margin_in: 0.5,
};

export const SHIRT_FABRICS = {
  light: { name: "natural / light shirt", hex: "#F4F1EA" },
  dark: { name: "charcoal / dark shirt", hex: "#161616" },
} as const;

export interface PrintCheck {
  ok: boolean;
  issues: string[];
  checks: {
    min_stroke_mm: { value: number; threshold: number; ok: boolean };
    stroke_width_units: { value: number; threshold: number; ok: boolean };
    light_contrast: { max_ratio: number; passing_colors: number; ok: boolean };
    dark_contrast: { max_ratio: number; passing_colors: number; ok: boolean };
    palette_count: { value: number; max: number; ok: boolean };
    safe_margin: { ok: boolean; outside: string[] };
    transparent_background: { ok: boolean };
  };
  dpi: number;
  print_size_in: { width: number; height: number };
  pixels: { width: number; height: number };
  colors: string[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function cleanColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const color = value.trim();
  if (!color || color === "none" || color.includes("url(") || color.includes(";")) return null;
  if (!/^#[0-9a-fA-F]{3,8}$/.test(color) && !/^[a-zA-Z]+$/.test(color)) return null;
  return color;
}

function hexToRgb(value: string): [number, number, number] | null {
  const color = value.trim().toLowerCase();
  const named: Record<string, string> = { white: "#ffffff", black: "#000000" };
  const raw = named[color] ?? color;
  const match = /^#([0-9a-f]{3,8})$/.exec(raw);
  if (!match) return null;
  let hex = match[1]!;
  if (hex.length === 3) hex = hex.split("").map((c) => `${c}${c}`).join("");
  if (hex.length === 4) hex = hex.split("").map((c) => `${c}${c}`).join("");
  if (hex.length === 6 || hex.length === 8) {
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  return null;
}

function relativeLuminance(hex: string): number | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number | null {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  const bright = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (bright + 0.05) / (dark + 0.05);
}

/** The padded canvas background rect is for the screen, not for fabric. */
function isBackgroundRect(shape: DrawingShape, content: DrawingContent): boolean {
  if (shape.kind !== "rect") return false;
  const eps = 0.01;
  return (
    Math.abs(shape.x) <= eps &&
    Math.abs(shape.y) <= eps &&
    Math.abs(shape.width - content.width) <= eps &&
    Math.abs(shape.height - content.height) <= eps
  );
}

function visibleShapes(content: DrawingContent): DrawingShape[] {
  return (Array.isArray(content.shapes) ? content.shapes : []).filter((shape) => !isBackgroundRect(shape, content));
}

function safeNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function dashFor(brush?: DrawingBrush): string | undefined {
  if (brush === "charcoal") return "2 3";
  if (brush === "pencil") return "1.5 2.5";
  if (brush === "stipple") return "0.5 6";
  return undefined;
}

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shapeToSvg(shape: DrawingShape): string {
  const shared = shape as { opacity?: number; stroke?: string; strokeWidth?: number; fill?: string; brush?: DrawingBrush };
  const opacity = shared.opacity === undefined ? 1 : clamp(shared.opacity, 0, 1);
  const stroke = cleanColor(shared.stroke);
  const fill = cleanColor(shared.fill);
  const strokeWidth = shared.strokeWidth === undefined ? undefined : Math.max(0, shared.strokeWidth);
  const dash = dashFor(shared.brush);
  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
  const opacityAttr = opacity < 1 ? ` opacity="${round(opacity, 4)}"` : "";
  const strokeAttr = stroke ? ` stroke="${stroke}"` : "";
  const strokeWidthAttr = stroke && strokeWidth !== undefined ? ` stroke-width="${round(strokeWidth, 3)}"` : "";
  const fillAttr = ` fill="${fill ?? "none"}"`;

  switch (shape.kind) {
    case "circle":
      return `<circle cx="${round(safeNumber(shape.cx, 320))}" cy="${round(safeNumber(shape.cy, 320))}" r="${round(Math.max(0, safeNumber(shape.r, 10)))}"${fillAttr}${strokeAttr}${strokeWidthAttr}${opacityAttr}${dashAttr}/>`;
    case "rect": {
      const x = safeNumber(shape.x);
      const y = safeNumber(shape.y);
      const w = Math.max(0, safeNumber(shape.width, 10));
      const h = Math.max(0, safeNumber(shape.height, 10));
      const rotate = safeNumber(shape.rotate);
      const transform = rotate ? ` transform="rotate(${round(rotate)} ${round(x + w / 2)} ${round(y + h / 2)})"` : "";
      return `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}"${fillAttr}${strokeAttr}${strokeWidthAttr}${opacityAttr}${dashAttr}${transform}/>`;
    }
    case "line":
      return `<line x1="${round(safeNumber(shape.x1))}" y1="${round(safeNumber(shape.y1))}" x2="${round(safeNumber(shape.x2))}" y2="${round(safeNumber(shape.y2))}" stroke="${cleanColor(shape.stroke) ?? "#FFB84C"}" stroke-width="${round(Math.max(0.2, safeNumber(shape.strokeWidth, 2)))}" stroke-linecap="round"${opacityAttr}${dashAttr}/>`;
    case "polygon": {
      const points = String(shape.points ?? "").trim().slice(0, 2000);
      if (!/^[0-9eE.,\s-]+$/.test(points)) return "";
      return `<polygon points="${escapeXml(points)}"${fillAttr}${strokeAttr}${strokeWidthAttr}${opacityAttr}${dashAttr}/>`;
    }
    case "path": {
      const d = String(shape.d ?? "").trim().slice(0, 6000);
      if (!/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(d)) return "";
      return `<path d="${escapeXml(d)}"${fillAttr}${strokeAttr}${strokeWidthAttr}${opacityAttr} stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`;
    }
    case "text": {
      const x = round(safeNumber(shape.x, 320));
      const y = round(safeNumber(shape.y, 320));
      const size = clamp(safeNumber(shape.size, 16), 6, 96);
      const fillText = cleanColor(shape.fill) ?? "#E8D9B8";
      return `<text x="${x}" y="${y}" fill="${fillText}" font-size="${round(size)}" opacity="${round(opacity, 4)}" text-anchor="middle" font-family="Georgia, Cambria, serif">${escapeXml(String(shape.text ?? "").slice(0, 140))}</text>`;
    }
    default:
      return "";
  }
}

/** Transparent, print-ready SVG with a fixed safe margin and physical size. */
export function buildPrintSvg(content: DrawingContent, area: PrintArea = DEFAULT_PRINT_AREA): string {
  const margin = clamp(area.safe_margin_in, 0, Math.min(area.width_in, area.height_in) / 2 - 0.05);
  const innerW = Math.max(0.1, area.width_in - margin * 2);
  const innerH = Math.max(0.1, area.height_in - margin * 2);
  const contentW = Math.max(1, safeNumber(content.width, 640));
  const contentH = Math.max(1, safeNumber(content.height, 640));
  const scale = Math.min(innerW / contentW, innerH / contentH);
  const tx = (area.width_in - contentW * scale) / 2;
  const ty = (area.height_in - contentH * scale) / 2;
  const shapes = visibleShapes(content).map(shapeToSvg).filter(Boolean).join("\n    ");
  const title = escapeXml(content.motif || "Untitled drawing");
  const author = escapeXml(content.provenance?.author ?? "Alder");
  const extra = content.provenance?.created_at ? ` · ${escapeXml(content.provenance.created_at)}` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${round(area.width_in, 2)}in" height="${round(area.height_in, 2)}in" viewBox="0 0 ${round(area.width_in, 2)} ${round(area.height_in, 2)}" role="img" aria-label="${title}">
  <title>${title} — ${author}${extra}</title>
  <desc>Print-ready artwork by Alder. Transparent background, ${round(margin, 2)} in safe margin, ${area.dpi} DPI target.</desc>
  <g transform="translate(${round(tx, 4)} ${round(ty, 4)}) scale(${round(scale, 6)})">
    ${shapes}
  </g>
</svg>
`;
}

/* --------------------------------- PNG ----------------------------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(width: number, height: number, rgba: Uint8ClampedArray, dpi: number): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const ppm = Math.round(dpi / 0.0254);
  const phys = Buffer.alloc(9);
  phys.writeUInt32BE(ppm, 0);
  phys.writeUInt32BE(ppm, 4);
  phys[8] = 1;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("pHYs", phys),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

type PathCommand = { cmd: string; values: number[] };

function parsePath(d: string): PathCommand[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const commands: PathCommand[] = [];
  let current: PathCommand | null = null;
  for (const token of tokens) {
    if (/^[a-zA-Z]$/.test(token)) {
      if (current) commands.push(current);
      current = { cmd: token, values: [] };
    } else if (current) {
      current.values.push(Number(token));
    }
  }
  if (current) commands.push(current);
  return commands;
}

/** Flatten an SVG path to polylines and closed subpaths. */
function flattenPath(d: string): { points: [number, number][]; closed: boolean }[] {
  const subpaths: { points: [number, number][]; closed: boolean }[] = [];
  let points: [number, number][] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastQ: [number, number] | null = null;
  let lastC: [number, number] | null = null;
  const finish = (closed: boolean) => {
    if (points.length > 1) subpaths.push({ points, closed });
    points = [];
    lastQ = null;
    lastC = null;
  };
  const lineTo = (x: number, y: number) => {
    points.push([x, y]);
    cx = x;
    cy = y;
  };
  const quadTo = (qx: number, qy: number, ex: number, ey: number) => {
    const startX = cx;
    const startY = cy;
    for (let s = 1; s <= 12; s += 1) {
      const t = s / 12;
      const mt = 1 - t;
      lineTo(mt * mt * startX + 2 * mt * t * qx + t * t * ex, mt * mt * startY + 2 * mt * t * qy + t * t * ey);
    }
  };
  const cubicTo = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => {
    const startX = cx;
    const startY = cy;
    for (let s = 1; s <= 16; s += 1) {
      const t = s / 16;
      const mt = 1 - t;
      lineTo(
        mt ** 3 * startX + 3 * mt ** 2 * t * x1 + 3 * mt * t ** 2 * x2 + t ** 3 * x,
        mt ** 3 * startY + 3 * mt ** 2 * t * y1 + 3 * mt * t ** 2 * y2 + t ** 3 * y,
      );
    }
  };

  for (const { cmd, values } of parsePath(d)) {
    const relative = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();
    const ox = relative ? cx : 0;
    const oy = relative ? cy : 0;
    if (upper === "M") {
      finish(false);
      if (values.length >= 2) {
        cx = ox + values[0]!;
        cy = oy + values[1]!;
        sx = cx;
        sy = cy;
        points = [[cx, cy]];
      }
      for (let i = 2; i + 1 < values.length; i += 2) lineTo(ox + values[i]!, oy + values[i + 1]!);
      lastQ = null;
      lastC = null;
    } else if (upper === "L") {
      for (let i = 0; i + 1 < values.length; i += 2) lineTo(ox + values[i]!, oy + values[i + 1]!);
      lastQ = null;
      lastC = null;
    } else if (upper === "H") {
      for (const value of values) lineTo(relative ? cx + value : value, cy);
      lastQ = null;
      lastC = null;
    } else if (upper === "V") {
      for (const value of values) lineTo(cx, relative ? cy + value : value);
      lastQ = null;
      lastC = null;
    } else if (upper === "Q") {
      for (let i = 0; i + 3 < values.length; i += 4) {
        const qx = ox + values[i]!;
        const qy = oy + values[i + 1]!;
        quadTo(qx, qy, ox + values[i + 2]!, oy + values[i + 3]!);
        lastQ = [qx, qy];
      }
      lastC = null;
    } else if (upper === "T") {
      for (let i = 0; i + 1 < values.length; i += 2) {
        const prevQ: [number, number] | null = lastQ;
        const qx: number = prevQ ? 2 * cx - prevQ[0] : cx;
        const qy: number = prevQ ? 2 * cy - prevQ[1] : cy;
        quadTo(qx, qy, ox + values[i]!, oy + values[i + 1]!);
        lastQ = [qx, qy];
      }
      lastC = null;
    } else if (upper === "C") {
      for (let i = 0; i + 5 < values.length; i += 6) {
        const x1 = ox + values[i]!;
        const y1 = oy + values[i + 1]!;
        const x2 = ox + values[i + 2]!;
        const y2 = oy + values[i + 3]!;
        cubicTo(x1, y1, x2, y2, ox + values[i + 4]!, oy + values[i + 5]!);
        lastC = [x2, y2];
      }
      lastQ = null;
    } else if (upper === "S") {
      for (let i = 0; i + 3 < values.length; i += 4) {
        const x1 = lastC ? 2 * cx - lastC[0] : cx;
        const y1 = lastC ? 2 * cy - lastC[1] : cy;
        const x2 = ox + values[i]!;
        const y2 = oy + values[i + 1]!;
        cubicTo(x1, y1, x2, y2, ox + values[i + 2]!, oy + values[i + 3]!);
        lastC = [x2, y2];
      }
      lastQ = null;
    } else if (upper === "Z") {
      if (points.length > 1) lineTo(sx, sy);
      finish(true);
    }
  }
  if (points.length > 1) finish(false);
  return subpaths;
}

function parsePoints(value: unknown): [number, number][] {
  const nums = String(value ?? "")
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i]!, nums[i + 1]!]);
  return out;
}

interface RasterCanvas {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  toPx(x: number, y: number): [number, number];
}

function blend(canvas: RasterCanvas, ix: number, iy: number, sr: number, sg: number, sb: number, alpha: number): void {
  if (ix < 0 || iy < 0 || ix >= canvas.width || iy >= canvas.height || alpha <= 0) return;
  const idx = (iy * canvas.width + ix) * 4;
  const dstA = canvas.data[idx + 3]! / 255;
  const outA = alpha + dstA * (1 - alpha);
  if (outA <= 0) return;
  canvas.data[idx] = Math.round((sr * alpha + canvas.data[idx]! * dstA * (1 - alpha)) / outA);
  canvas.data[idx + 1] = Math.round((sg * alpha + canvas.data[idx + 1]! * dstA * (1 - alpha)) / outA);
  canvas.data[idx + 2] = Math.round((sb * alpha + canvas.data[idx + 2]! * dstA * (1 - alpha)) / outA);
  canvas.data[idx + 3] = Math.round(outA * 255);
}

function fillPolygon(canvas: RasterCanvas, pts: [number, number][], color: string, opacity: number): void {
  if (pts.length < 3) return;
  const rgb = hexToRgb(color);
  if (!rgb) return;
  const scaled = pts.map(([x, y]) => canvas.toPx(x, y));
  const minY = clamp(Math.floor(Math.min(...scaled.map((p) => p[1]))), 0, canvas.height - 1);
  const maxY = clamp(Math.ceil(Math.max(...scaled.map((p) => p[1]))), 0, canvas.height - 1);
  for (let y = minY; y <= maxY; y += 1) {
    const sy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < scaled.length; i += 1) {
      const a = scaled[i]!;
      const b = scaled[(i + 1) % scaled.length]!;
      if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) {
        xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = clamp(Math.round(xs[i]!), 0, canvas.width - 1);
      const x1 = clamp(Math.round(xs[i + 1]!), 0, canvas.width - 1);
      for (let x = x0; x < x1; x += 1) blend(canvas, x, y, rgb[0], rgb[1], rgb[2], opacity);
    }
  }
}

function strokeSegment(
  canvas: RasterCanvas,
  a: [number, number],
  b: [number, number],
  widthPx: number,
  color: string,
  opacity: number,
): void {
  const rgb = hexToRgb(color);
  if (!rgb || widthPx <= 0) return;
  const half = Math.max(0.5, widthPx / 2);
  const minX = clamp(Math.floor(Math.min(a[0], b[0]) - half - 1), 0, canvas.width - 1);
  const maxX = clamp(Math.ceil(Math.max(a[0], b[0]) + half + 1), 0, canvas.width - 1);
  const minY = clamp(Math.floor(Math.min(a[1], b[1]) - half - 1), 0, canvas.height - 1);
  const maxY = clamp(Math.ceil(Math.max(a[1], b[1]) + half + 1), 0, canvas.height - 1);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      let t = lenSq > 0 ? ((px - a[0]) * dx + (py - a[1]) * dy) / lenSq : 0;
      t = clamp(t, 0, 1);
      const qx = a[0] + dx * t;
      const qy = a[1] + dy * t;
      const dist = Math.hypot(px - qx, py - qy);
      if (dist <= half) {
        const alpha = opacity * clamp(half - dist + 0.5, 0, 1);
        blend(canvas, x, y, rgb[0], rgb[1], rgb[2], alpha);
      }
    }
  }
}

function strokePolyline(
  canvas: RasterCanvas,
  pts: [number, number][],
  widthPx: number,
  color: string,
  opacity: number,
  closed: boolean,
): void {
  if (pts.length < 2) return;
  const scaled = pts.map(([x, y]) => canvas.toPx(x, y));
  for (let i = 1; i < scaled.length; i += 1) strokeSegment(canvas, scaled[i - 1]!, scaled[i]!, widthPx, color, opacity);
  if (closed) strokeSegment(canvas, scaled[scaled.length - 1]!, scaled[0]!, widthPx, color, opacity);
}

function drawShape(canvas: RasterCanvas, shape: DrawingShape): void {
  const shared = shape as { opacity?: number; stroke?: string; strokeWidth?: number; fill?: string };
  const opacity = shared.opacity === undefined ? 1 : clamp(shared.opacity, 0, 1);
  const stroke = cleanColor(shared.stroke);
  const fill = cleanColor(shared.fill);
  const strokeWidth = Math.max(0, safeNumber(shared.strokeWidth, 1));
  const pxPerUnit = canvas.scale;
  const widthPx = strokeWidth * pxPerUnit;

  switch (shape.kind) {
    case "circle": {
      const cx = safeNumber(shape.cx, 320);
      const cy = safeNumber(shape.cy, 320);
      const r = Math.max(0, safeNumber(shape.r, 10));
      if (fill) {
        const pts: [number, number][] = [];
        const steps = Math.max(24, Math.min(180, Math.round(r * 2)));
        for (let i = 0; i < steps; i += 1) {
          const a = (Math.PI * 2 * i) / steps;
          pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
        fillPolygon(canvas, pts, fill, opacity);
      }
      if (stroke && strokeWidth > 0) {
        const pts: [number, number][] = [];
        const steps = Math.max(32, Math.min(220, Math.round((r + strokeWidth) * 2)));
        for (let i = 0; i < steps; i += 1) {
          const a = (Math.PI * 2 * i) / steps;
          pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
        strokePolyline(canvas, pts, widthPx, stroke, opacity, true);
      }
      break;
    }
    case "rect": {
      const x = safeNumber(shape.x);
      const y = safeNumber(shape.y);
      const w = Math.max(0, safeNumber(shape.width, 10));
      const h = Math.max(0, safeNumber(shape.height, 10));
      const rot = (safeNumber(shape.rotate) * Math.PI) / 180;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const mx = x + w / 2;
      const my = y + h / 2;
      const transform = ([pxv, pyv]: [number, number]): [number, number] =>
        rot ? [mx + (pxv - mx) * cos - (pyv - my) * sin, my + (pxv - mx) * sin + (pyv - my) * cos] : [pxv, pyv];
      const corners: [number, number][] = [
        transform([x, y]),
        transform([x + w, y]),
        transform([x + w, y + h]),
        transform([x, y + h]),
      ];
      if (fill) fillPolygon(canvas, corners, fill, opacity);
      if (stroke && strokeWidth > 0) strokePolyline(canvas, corners, widthPx, stroke, opacity, true);
      break;
    }
    case "line": {
      const color = cleanColor(shape.stroke);
      if (!color) break;
      const width = Math.max(0.2, safeNumber(shape.strokeWidth, 2));
      strokeSegment(
        canvas,
        canvas.toPx(safeNumber(shape.x1), safeNumber(shape.y1)),
        canvas.toPx(safeNumber(shape.x2), safeNumber(shape.y2)),
        width * pxPerUnit,
        color,
        opacity,
      );
      break;
    }
    case "polygon": {
      const pts = parsePoints(shape.points);
      if (pts.length < 3) break;
      if (fill) fillPolygon(canvas, pts, fill, opacity);
      if (stroke && strokeWidth > 0) strokePolyline(canvas, pts, widthPx, stroke, opacity, true);
      break;
    }
    case "path": {
      const subpaths = flattenPath(String(shape.d ?? ""));
      for (const sub of subpaths) {
        if (fill && sub.points.length >= 3) fillPolygon(canvas, sub.points, fill, opacity);
        if (stroke && strokeWidth > 0) strokePolyline(canvas, sub.points, widthPx, stroke, opacity, sub.closed || fill !== null);
      }
      break;
    }
    case "text":
      // Text stays in the SVG master. The transparent print PNG keeps the drawn shapes.
      break;
    default:
      break;
  }
}

export interface RasterOptions {
  /** Override output pixel width for fast previews/tests; DPI metadata still applies. */
  pixelSize?: number;
  area?: PrintArea;
}

/** Render a transparent print PNG at 300 DPI (1800 x 1800 px by default = 6 in square). */
export function renderPrintPng(content: DrawingContent, options: RasterOptions = {}): Buffer {
  const area = options.area ?? DEFAULT_PRINT_AREA;
  const width = Math.max(64, Math.round(options.pixelSize ?? area.width_in * area.dpi));
  const height = Math.max(64, Math.round(options.pixelSize ?? area.height_in * area.dpi));
  const marginPx = Math.round((area.safe_margin_in / area.width_in) * width);
  const innerW = Math.max(1, width - marginPx * 2);
  const innerH = Math.max(1, height - marginPx * 2);
  const contentW = Math.max(1, safeNumber(content.width, 640));
  const contentH = Math.max(1, safeNumber(content.height, 640));
  const scale = Math.min(innerW / contentW, innerH / contentH);
  const offsetX = (width - contentW * scale) / 2;
  const offsetY = (height - contentH * scale) / 2;
  const data = new Uint8ClampedArray(width * height * 4);
  const canvas: RasterCanvas = {
    data,
    width,
    height,
    offsetX,
    offsetY,
    scale,
    toPx: (x, y) => [offsetX + x * scale, offsetY + y * scale],
  };
  for (const shape of visibleShapes(content)) drawShape(canvas, shape);
  return encodePng(width, height, data, area.dpi);
}

function shapeBounds(shape: DrawingShape): { x: number; y: number; w: number; h: number } | null {
  switch (shape.kind) {
    case "circle": {
      const r = Math.max(0, safeNumber(shape.r, 10)) + Math.max(0, safeNumber(shape.strokeWidth, 0)) / 2;
      return { x: safeNumber(shape.cx, 320) - r, y: safeNumber(shape.cy, 320) - r, w: r * 2, h: r * 2 };
    }
    case "rect": {
      const pad = Math.max(0, safeNumber(shape.strokeWidth, 0)) / 2;
      return {
        x: safeNumber(shape.x) - pad,
        y: safeNumber(shape.y) - pad,
        w: safeNumber(shape.width, 10) + pad * 2,
        h: safeNumber(shape.height, 10) + pad * 2,
      };
    }
    case "line": {
      const pad = Math.max(0.2, safeNumber(shape.strokeWidth, 2)) / 2;
      const x1 = safeNumber(shape.x1);
      const y1 = safeNumber(shape.y1);
      const x2 = safeNumber(shape.x2);
      const y2 = safeNumber(shape.y2);
      return {
        x: Math.min(x1, x2) - pad,
        y: Math.min(y1, y2) - pad,
        w: Math.abs(x2 - x1) + pad * 2,
        h: Math.abs(y2 - y1) + pad * 2,
      };
    }
    case "polygon": {
      const pts = parsePoints(shape.points);
      if (pts.length === 0) return null;
      const pad = Math.max(0, safeNumber(shape.strokeWidth, 0)) / 2;
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      return {
        x: Math.min(...xs) - pad,
        y: Math.min(...ys) - pad,
        w: Math.max(...xs) - Math.min(...xs) + pad * 2,
        h: Math.max(...ys) - Math.min(...ys) + pad * 2,
      };
    }
    case "path": {
      const pts = flattenPath(String(shape.d ?? "")).flatMap((sub) => sub.points);
      if (pts.length === 0) return null;
      const pad = Math.max(0, safeNumber(shape.strokeWidth, 0)) / 2;
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      return {
        x: Math.min(...xs) - pad,
        y: Math.min(...ys) - pad,
        w: Math.max(...xs) - Math.min(...xs) + pad * 2,
        h: Math.max(...ys) - Math.min(...ys) + pad * 2,
      };
    }
    case "text": {
      const x = safeNumber(shape.x, 320);
      const y = safeNumber(shape.y, 320);
      const size = clamp(safeNumber(shape.size, 16), 6, 96);
      const chars = String(shape.text ?? "").length;
      const w = Math.min(600, chars * size * 0.62);
      return { x: x - w / 2, y: y - size, w, h: size * 1.05 };
    }
    default:
      return null;
  }
}

/** Print-readiness report for apparel: strokes, contrast, palette and safe margin. */
export function checkPrintReady(content: DrawingContent, area: PrintArea = DEFAULT_PRINT_AREA): PrintCheck {
  const shapes = visibleShapes(content);
  const issues: string[] = [];
  const widthUnits = Math.max(1, safeNumber(content.width, 640));
  const heightUnits = Math.max(1, safeNumber(content.height, 640));
  const scale = Math.min((area.width_in - area.safe_margin_in * 2) / widthUnits, (area.height_in - area.safe_margin_in * 2) / heightUnits);
  const mmPerUnit = scale * 25.4;
  const strokeValues: number[] = [];
  const colors = new Set<string>();
  const colorWeight = new Map<string, number>();
  const addColor = (color: string | null, weight = 1) => {
    if (!color) return;
    colors.add(color.toLowerCase());
    colorWeight.set(color.toLowerCase(), (colorWeight.get(color.toLowerCase()) ?? 0) + weight);
  };

  for (const shape of shapes) {
    const shared = shape as { stroke?: string; fill?: string; strokeWidth?: number; opacity?: number };
    if ((shared.opacity ?? 1) <= 0.08) continue;
    const stroke = cleanColor(shared.stroke);
    const fill = cleanColor(shared.fill);
    addColor(fill, 1);
    addColor(stroke, 1);
    if (shape.kind === "line") {
      strokeValues.push(Math.max(0.2, safeNumber(shape.strokeWidth, 2)));
    } else if (stroke && typeof shared.strokeWidth === "number" && shared.strokeWidth > 0) {
      strokeValues.push(shared.strokeWidth);
    }
  }

  const strokeUnit = strokeValues.length > 0 ? Math.min(...strokeValues) : 0;
  const minStrokeMm = round(strokeUnit * mmPerUnit, 3);
  const strokeThresholdUnits = 2;
  const strokeOk = strokeValues.length > 0 && minStrokeMm >= 0.5 && strokeUnit >= strokeThresholdUnits - 0.01;
  if (!strokeOk) issues.push(`Thin stroke: thinnest stroke is ${minStrokeMm} mm (needs at least 0.5 mm / 2 canvas units).`);

  const maxContrast = (fabric: string) => {
    let best = 0;
    let passing = 0;
    for (const color of colors) {
      const ratio = contrastRatio(color, fabric) ?? 0;
      if (ratio > best) best = ratio;
      if (ratio >= 3 && (colorWeight.get(color) ?? 0) >= 1) passing += 1;
    }
    return { max_ratio: round(best, 2), passing_colors: passing };
  };
  const light = maxContrast(SHIRT_FABRICS.light.hex);
  const dark = maxContrast(SHIRT_FABRICS.dark.hex);
  const lightOk = light.passing_colors >= 1 && light.max_ratio >= 3;
  const darkOk = dark.passing_colors >= 1 && dark.max_ratio >= 3;
  if (!lightOk) issues.push("Low contrast on a light shirt: no artwork colour reaches 3:1 against natural fabric.");
  if (!darkOk) issues.push("Low contrast on a dark shirt: no artwork colour reaches 3:1 against charcoal fabric.");

  const paletteOk = colors.size <= 8;
  if (!paletteOk) issues.push(`Palette has ${colors.size} colours; keep it to 8 or fewer for clean screen printing.`);

  const marginUnitsX = (area.safe_margin_in / area.width_in) * widthUnits;
  const marginUnitsY = (area.safe_margin_in / area.height_in) * heightUnits;
  const outside: string[] = [];
  for (const [index, shape] of shapes.entries()) {
    const bounds = shapeBounds(shape);
    if (!bounds) continue;
    const minX = marginUnitsX - 0.01;
    const minY = marginUnitsY - 0.01;
    const maxX = widthUnits - marginUnitsX + 0.01;
    const maxY = heightUnits - marginUnitsY + 0.01;
    if (bounds.x < minX || bounds.y < minY || bounds.x + bounds.w > maxX || bounds.y + bounds.h > maxY) {
      outside.push(`${shape.kind}#${index + 1}`);
    }
  }
  const marginOk = outside.length === 0 && shapes.length > 0;
  if (!marginOk) {
    issues.push(outside.length > 0 ? `${outside.length} shape(s) cross the ${area.safe_margin_in} in safe margin.` : "Drawing has no visible shapes.");
  }

  return {
    ok: strokeOk && lightOk && darkOk && paletteOk && marginOk && shapes.length > 0,
    issues,
    checks: {
      min_stroke_mm: { value: minStrokeMm, threshold: 0.5, ok: strokeOk },
      stroke_width_units: { value: round(strokeUnit, 2), threshold: strokeThresholdUnits, ok: strokeOk },
      light_contrast: { ...light, ok: lightOk },
      dark_contrast: { ...dark, ok: darkOk },
      palette_count: { value: colors.size, max: 8, ok: paletteOk },
      safe_margin: { ok: marginOk, outside },
      transparent_background: { ok: true },
    },
    dpi: area.dpi,
    print_size_in: { width: area.width_in, height: area.height_in },
    pixels: { width: Math.round(area.width_in * area.dpi), height: Math.round(area.height_in * area.dpi) },
    colors: [...colors].sort(),
  };
}

export interface AlderPadSampleRequest {
  motif?: string;
  seed?: number;
  palette?: Partial<TownPalette> | null;
  nowIso?: string;
}

/** Build one real Alder-authored pad drawing from the offline pad rules. */
export function buildAlderPadSample(request: AlderPadSampleRequest = {}): { plan: DrawingPlan; drawing: DrawingContent } {
  const motif = request.motif ?? "a lantern sigil with a moth at its centre";
  const seed = (request.seed ?? 0x51f15e) >>> 0;
  const palette = request.palette ?? null;
  const tool = /(lantern|lantaarn|rune|door|deur)/i.test(motif) ? "stamp" : "ink";
  const plan = buildPadPlan({ motif, seed, preferredTool: tool });
  const drawing = buildDrawingFromPlan(plan, {
    motif,
    seed,
    palette,
    tool,
    planner: "pad_rules",
    created_at: request.nowIso ?? new Date().toISOString(),
  });
  return { plan, drawing };
}
