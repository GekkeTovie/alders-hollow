import {
  DRAWING_BRUSHES,
  DrawingPlanSchema,
  drawingStyleFor,
  type DrawingBrush,
  type DrawingOp,
  type DrawingPlan,
  type DrawingColorKey,
  type StampSymbol,
} from "@alders-hollow/shared";

export type PadTool = DrawingBrush | "stamp";

export interface PadPlanRequest {
  motif: string;
  seed: number;
  preferredTool?: string;
  recentStyles?: string[];
}

/** Deterministic tool choice from the pad, used when the small model is offline or did not pick one. */
export function choosePadTool(motif: string, seed: number, requested?: string): PadTool {
  const cleaned = String(requested ?? "").trim().toLowerCase();
  if (cleaned === "stamp") return "stamp";
  if ((DRAWING_BRUSHES as readonly string[]).includes(cleaned)) return cleaned as DrawingBrush;
  const text = motif.toLowerCase();
  const options: PadTool[] = /(rune|door|deur|poort|lantern|lantaarn|moon|maan|owl|uil|bridge|brug)/.test(text)
    ? ["stamp", "ink", "marker", "brush"]
    : ["ink", "brush", "marker", "pencil", "charcoal"];
  return options[Math.abs(Math.floor(seed)) % options.length] ?? "ink";
}

function toolBrush(tool: PadTool, fallback: DrawingBrush = "ink"): DrawingBrush {
  return tool === "stamp" ? "ink" : tool;
}

function pickStamp(motif: string): StampSymbol {
  const text = motif.toLowerCase();
  if (/(deur|door|poort|gate|hinged|scharnier)/.test(text)) return "door";
  if (/(rune|glyph|tablet|parchment|perkament)/.test(text)) return "rune";
  if (/(lantern|lantaarn|moth|mot\b|vuurvlieg)/.test(text)) return "lantern";
  if (/(maan|moon|ster|star|nacht|night)/.test(text)) return "moon";
  if (/(uil|owl|alder)/.test(text)) return "owl";
  if (/(brug|bridge|vijver|pond)/.test(text)) return "bridge";
  if (/(blad|leaf|tuin|garden|moss|mos)/.test(text)) return "leaf";
  if (/(veer|feather)/.test(text)) return "feather";
  if (/(piano|klank|sound|note|muziek)/.test(text)) return "note";
  if (/(boek|book|archief|archive)/.test(text)) return "book";
  if (/(paddenstoel|mushroom)/.test(text)) return "mushroom";
  if (/(golf|wave|water|riet)/.test(text)) return "wave";
  return "star";
}

const BG_BY_SEED: DrawingColorKey[] = ["night", "dusk", "stone", "lake"];

/**
 * Rule-based pad draughtsman for Alder. It makes the same compact plan a small
 * model would make: motif symbol, ground, main outline, details and a label.
 * Every shape sits inside the safe print area and uses the fixed pad palette.
 */
export function buildPadPlan(request: PadPlanRequest): DrawingPlan {
  const seed = request.seed >>> 0;
  const motif = request.motif.trim() || "a star over the Hollow";
  const tool = choosePadTool(motif, seed, request.preferredTool);
  const main = toolBrush(tool, "ink");
  const text = motif.toLowerCase();
  const bg = BG_BY_SEED[seed % BG_BY_SEED.length] ?? "night";
  const style = drawingStyleFor(seed, request.recentStyles?.length ?? 0);
  const stamp = pickStamp(motif);
  const shift = (seed % 7) - 3;
  const cx = 50 + shift;
  const cy = 47 + (seed % 5) - 2;
  const ops: DrawingOp[] = [];

  // Warm ground line and a framed subject. All coordinates stay in 8..92.
  ops.push({ t: "brush", k: "rect", p: [12, 74, 76, 5], f: true, c: "wood", o: 0.75 });
  ops.push({ t: "brush", k: "circle", p: [cx, cy, 28], f: true, c: seed % 2 === 0 ? "dusk" : "lake", o: 0.6 });

  // A stamp for a clear single symbol, or a bold brush shape for other subjects.
  if (tool === "stamp") {
    ops.push({ t: "ink", k: "stamp", sym: stamp, p: [cx, cy, 22], c: "lantern", s: 8, o: 0.98 });
  } else {
    ops.push({ t: main, k: "path", p: [cx - 22, cy + 12, cx - 14, cy - 18, cx, cy - 28, cx + 16, cy - 15, cx + 23, cy + 12], c: "lantern", s: 9, o: 0.95 });
  }

  // Main subject details (door, lantern, owl, landscape or abstract study).
  if (/(deur|door|poort|gate|hinged|scharnier)/.test(text)) {
    ops.push({ t: "brush", k: "rect", p: [cx - 15, cy - 22, 30, 45], f: true, c: "wood" });
    ops.push({ t: "ink", k: "rect", p: [cx - 15, cy - 22, 30, 45], c: "copper", s: 6 });
    ops.push({ t: "ink", k: "line", p: [cx, cy - 20, cx, cy + 21], c: "ink", s: 5 });
    ops.push({ t: "ink", k: "circle", p: [cx + 8, cy + 2, 3], f: true, c: "brass", s: 8 });
  } else if (/(lantaarn|lantern|moth|mot\b|vuurvlieg)/.test(text)) {
    ops.push({ t: "ink", k: "line", p: [cx, cy - 34, cx, cy - 20], c: "copper", s: 5 });
    ops.push({ t: "brush", k: "rect", p: [cx - 11, cy - 18, 22, 34], f: true, c: "parchment" });
    ops.push({ t: "ink", k: "rect", p: [cx - 11, cy - 18, 22, 34], c: "copper", s: 6 });
    ops.push({ t: "brush", k: "circle", p: [cx, cy + 1, 7], f: true, c: "lantern" });
  } else if (/(uil|owl|alder)/.test(text)) {
    ops.push({ t: "brush", k: "circle", p: [cx, cy + 6, 17], f: true, c: "wood" });
    ops.push({ t: "ink", k: "circle", p: [cx - 7, cy - 1, 5], f: true, c: "parchment", s: 8 });
    ops.push({ t: "ink", k: "circle", p: [cx + 7, cy - 1, 5], f: true, c: "parchment", s: 8 });
    ops.push({ t: "brush", k: "poly", p: [cx - 14, cy - 16, cx, cy - 34, cx + 14, cy - 16], f: true, c: "dusk" });
  } else if (/(brug|bridge|vijver|pond|water|riet)/.test(text)) {
    ops.push({ t: "brush", k: "rect", p: [10, 52, 80, 20], f: true, c: "lake", o: 0.9 });
    ops.push({ t: "ink", k: "path", p: [14, 54, 34, 42, 58, 38, 86, 50], c: "copper", s: 9 });
    ops.push({ t: "pencil", k: "path", p: [18, 64, 36, 68, 54, 63, 78, 67], c: "lantern", s: 4 });
  } else if (/(toren|tower|uitkijk|lookout)/.test(text)) {
    ops.push({ t: "brush", k: "rect", p: [cx - 12, cy - 12, 24, 38], f: true, c: "stone" });
    ops.push({ t: "brush", k: "poly", p: [cx - 19, cy - 12, cx, cy - 36, cx + 19, cy - 12], f: true, c: "dusk" });
    ops.push({ t: "ink", k: "circle", p: [cx, cy + 4, 4], f: true, c: "lantern", s: 8 });
  } else {
    ops.push({ t: main, k: "circle", p: [cx, cy, 15], c: "copper", s: 7 });
    ops.push({ t: "pencil", k: "line", p: [cx - 28, cy + 20, cx + 28, cy + 20], c: "parchment", s: 4 });
    ops.push({ t: "marker", k: "line", p: [cx, cy - 26, cx, cy + 26], c: "brass", s: 4 });
  }

  // Texture, label and signature; keeps the composition readable on fabric.
  ops.push({ t: "charcoal", k: "line", p: [14, 82, 86, 82], c: "parchment", s: 3, o: 0.7 });
  ops.push({ t: "ink", k: "text", x: 50, y: 87, text: motif.replace(/\s+/g, " ").slice(0, 20).toUpperCase(), c: "parchment", s: 6, o: 0.95 });
  ops.push({ t: "pencil", k: "text", x: 50, y: 90.5, text: `ALDER · ${seed.toString(16).slice(0, 6).toUpperCase()}`, c: "day", s: 5, o: 0.75 });

  return DrawingPlanSchema.parse({ bg, style, ops: ops.slice(0, 18) });
}

/** Summarize the tools that left a mark, for provenance and titles. */
export function padPlanTools(plan: DrawingPlan): string[] {
  const found: string[] = [];
  for (const op of plan.ops) {
    const name = op.k === "stamp" ? "stamp" : op.t;
    if (!found.includes(name)) found.push(name);
  }
  return found;
}
