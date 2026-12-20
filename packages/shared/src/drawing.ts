import { z } from "zod";
import type { DrawingBrush, TownPalette } from "./types.js";

/** Brushes Alder can use on the drawing pad. */
const BRUSH_VALUES = ["pencil", "ink", "brush", "charcoal", "marker", "stipple", "eraser"] as const;
export const DRAWING_BRUSHES: readonly DrawingBrush[] = BRUSH_VALUES;

/** Recognisable Hollow symbols that can be stamped onto the drawing pad. */
export const STAMP_SYMBOLS = [
  "moon",
  "star",
  "owl",
  "leaf",
  "door",
  "rune",
  "lantern",
  "wave",
  "spiral",
  "feather",
  "mushroom",
  "bridge",
  "book",
  "note",
] as const;
export type StampSymbol = (typeof STAMP_SYMBOLS)[number];

/** Palette keys shared by the small drawing planner and the pad UI. */
export const DRAWING_COLOR_KEYS = [
  "night",
  "dusk",
  "day",
  "lantern",
  "copper",
  "brass",
  "parchment",
  "ink",
  "wood",
  "stone",
  "moss",
  "lake",
] as const;
export type DrawingColorKey = (typeof DRAWING_COLOR_KEYS)[number];

export type DrawingPalette = Record<DrawingColorKey, string>;

export function drawingPalette(palette?: Partial<TownPalette> | null): DrawingPalette {
  return {
    night: palette?.night_sky ?? "#0E131F",
    dusk: palette?.dusk_sky ?? "#2B2438",
    day: palette?.day_sky ?? "#7C8FA6",
    lantern: palette?.lantern_glow ?? "#FFB84C",
    copper: "#C88A3B",
    brass: "#D49B54",
    parchment: "#E8D9B8",
    ink: "#17130F",
    wood: "#4A3B32",
    stone: "#3D434C",
    moss: "#3E5A4A",
    lake: "#16263A",
  };
}

const coord = z.number().finite().min(-8).max(108);

/**
 * One compact drawing op for the small model. Coordinates are 0-100 (x right, y down)
 * and are converted to the 640x640 canvas by the drawing composer.
 */
export const DrawingOpSchema = z
  .object({
    t: z.enum(BRUSH_VALUES),
    k: z.enum(["line", "path", "rect", "circle", "poly", "stamp", "text"]),
    c: z.enum(DRAWING_COLOR_KEYS).optional(),
    s: z.number().finite().min(0.2).max(24).optional(),
    o: z.number().finite().min(0).max(1).optional(),
    p: z.array(coord).max(36).optional(),
    x: coord.optional(),
    y: coord.optional(),
    sym: z.enum(STAMP_SYMBOLS).optional(),
    text: z.string().trim().min(1).max(24).optional(),
    f: z.boolean().optional(),
  })
  .superRefine((op, ctx) => {
    const p = op.p ?? [];
    const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["p"], message });
    if (op.k === "line" && p.length !== 4) fail("line needs p=[x1,y1,x2,y2]");
    if (op.k === "rect" && p.length !== 4) fail("rect needs p=[x,y,w,h]");
    if (op.k === "circle" && p.length !== 3) fail("circle needs p=[cx,cy,r]");
    if (op.k === "path" || op.k === "poly") {
      if (p.length < 6 || p.length > 32 || p.length % 2 !== 0) fail(`${op.k} needs 3-16 x,y pairs`);
    }
    if (op.k === "stamp") {
      if (p.length !== 3) fail("stamp needs p=[x,y,size]");
      else if (p[2]! < 2 || p[2]! > 60) fail("stamp size 2..60");
      if (!op.sym) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sym"], message: "stamp needs sym" });
      }
    }
    if (op.k === "text") {
      if (op.x === undefined || op.y === undefined || !op.text) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["text"], message: "text needs x, y and text" });
      }
    }
  });

export type DrawingOp = z.infer<typeof DrawingOpSchema>;

export const DrawingPlanSchema = z
  .object({
    bg: z.enum(DRAWING_COLOR_KEYS).optional(),
    style: z.string().trim().min(1).max(40).optional(),
    ops: z.array(DrawingOpSchema).min(4).max(18),
  })
  .superRefine((plan, ctx) => {
    const visible = plan.ops.filter((op) => op.t !== "eraser" && op.k !== "text");
    if (visible.length < 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["ops"], message: "drawing needs at least two visible shapes" });
    }
    if (
      !plan.ops.some(
        (op) => op.t === "ink" || op.t === "pencil" || op.t === "brush" || op.t === "charcoal" || op.t === "marker" || op.t === "stipple",
      )
    ) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["ops"], message: "drawing needs at least one drawing brush" });
    }
  });

export type DrawingPlan = z.infer<typeof DrawingPlanSchema>;

/** Short style hints used to vary composition without changing the motif's subject. */
export const DRAWING_STYLES = [
  "straight-on study",
  "three-quarter view",
  "close-up detail",
  "night scene with wide framing",
] as const;

export function drawingStyleFor(seed: number, offset = 0): string {
  const index = Math.abs(Math.floor(seed + offset)) % DRAWING_STYLES.length;
  return DRAWING_STYLES[index] ?? DRAWING_STYLES[0];
}
