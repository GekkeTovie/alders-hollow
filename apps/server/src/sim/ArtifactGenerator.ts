import { DrawingPlanSchema, drawingStyleFor } from "@alders-hollow/shared";
import type {
  CodeContent,
  DrawingBrush,
  DrawingContent,
  DrawingShape,
  MusicPatchContent,
  MusicPatchNote,
  TownPalette,
} from "@alders-hollow/shared";
import { buildDrawingFromPlan } from "./DrawingOps";
import { hashSeed, SeededRng } from "./rng";

export type CreativeArtifactKind = "drawing" | "code" | "music_patch";

export interface ArtifactDraft {
  kind: CreativeArtifactKind;
  title: string;
  content: string;
}

export interface ArtifactGenerationArgs {
  seed: number;
  palette: TownPalette;
  params?: Record<string, unknown>;
  thought?: string;
  speech?: string | null;
  /** Motieven/titels die recent al gebruikt zijn; de generator kiest dan iets anders. */
  avoidMotifs?: string[];
}

/** Brede motievenbank voor tekeningen: de nieuwe wereld, Alder en zijn gereedschap. */
export const MOTIF_POOL: readonly string[] = [
  "de maan boven de vijver",
  "de oude stenen brug",
  "de nachtmarkt met lantaarns",
  "de moestuin na regen",
  "de donkere bosjespoort",
  "de houten uitkijktoren",
  "het nachtarchief",
  "Tik op zijn rug",
  "het koperen kompas",
  "de telefooncel aan de rand",
  "de piano in de klankhoek",
  "de oude terminal",
  "de vijver met riet",
  "het offer-altaar",
  "de rand van de wereld",
  "een briefje op het altaar",
  "de sterren boven de toren",
  "een koperen sleutel",
  "Alder onder zijn puntmuts",
  "de klank van een synth",
  "een geleende maatbeker",
  "het pad naar de markt",
  "a hinged rune that opens like a door",
  "a lantern sigil with a moth at its centre",
  "a rune tablet propped against a stone",
  "a spiral ward for quiet sleep",
];

export const CODE_IDEA_POOL: readonly string[] = [
  "sterrenkaart",
  "koperen klok",
  "tik-loop",
  "alchemie-brouwsel",
  "lantaarn-teller",
  "brugspiegel",
  "maanfase-rader",
  "vijver-rimpel",
];

export const SMALL_MOTIF_POOL: readonly string[] = [
  "de hoek van de tekentafel",
  "een gevallen veer",
  "de rand van een inktpot",
  "een koperen schroefje",
  "het licht op de deurpost",
  "een kleinood op de vensterbank",
  "de schaduw van een lamp",
  "een blad naast de vijver",
];

export const MUSIC_NAME_POOL: readonly string[] = [
  "Copper Dusk",
  "Pond Waltz",
  "Tik in Gear",
  "Alchemist's Step",
  "Moonlight Trill",
  "Rusty Spring",
  "Bridge of Stone",
  "Night Market Echo",
  "Garden Miniature",
  "Owl Post",
];

const TEMPLATE_POOL = [
  "owl",
  "moon_sky",
  "pond_bridge",
  "market",
  "garden",
  "archive",
  "grove",
  "tower",
  "shrine",
  "tik",
  "sound",
  "door",
  "rune_sheet",
  "lantern",
  "abstract",
] as const;

type DrawingTemplate = (typeof TEMPLATE_POOL)[number];

function safeText(value: unknown, maxLength = 48): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function isAvoided(motif: string, avoid: readonly string[]): boolean {
  const key = normalizeKey(motif);
  return avoid.some((a) => {
    const other = normalizeKey(a);
    if (!other) return false;
    return other === key || other.includes(key) || key.includes(other);
  });
}

/** Kies een motief dat past bij de context, maar herhaal recente motieven niet. */
export function pickMotif(seed: number, args: ArtifactGenerationArgs): string {
  const avoid = (args.avoidMotifs ?? []).map(normalizeKey).filter(Boolean);
  const fromParams = safeText(args.params?.motif, 44);
  if (fromParams && !isAvoided(fromParams, avoid)) return fromParams;
  if (String(args.params?.size ?? "").toLowerCase() === "small") {
    const smallFresh = SMALL_MOTIF_POOL.filter((m) => !isAvoided(m, avoid));
    const smallPool = smallFresh.length > 0 ? smallFresh : SMALL_MOTIF_POOL;
    return new SeededRng(seed ^ 0x5a11).pick(smallPool);
  }

  const clue = `${args.thought ?? ""} ${args.speech ?? ""}`.toLowerCase();
  const clueChoices: [RegExp, string][] = [
    [/(deur|door|hinged|scharnier|poort|gate|rune)/, "a hinged rune that opens like a door"],
    [/(lantaarn|lantern|vuurvlieg|moth)/, "a lantern sigil with a moth at its centre"],
    [/(vijver|water|pond|plas|riet)/, "de maan boven de vijver"],
    [/(brug)/, "de oude stenen brug"],
    [/(markt|kraam|stall)/, "de nachtmarkt met lantaarns"],
    [/(tuin|moestuin|groente|oogst)/, "de moestuin na regen"],
    [/(bosje|grove|bos|struik)/, "de donkere bosjespoort"],
    [/(toren|uitkijk)/, "de houten uitkijktoren"],
    [/(archief|boek|papier)/, "het nachtarchief"],
    [/(maan|ster|nacht|lucht)/, "de sterren boven de toren"],
    [/(rand|leegte|horizon)/, "de rand van de wereld"],
    [/(tik|kever|sleutel|veer)/, "Tik op zijn rug"],
    [/(brief|altaar|shrine|bezoeker)/, "het offer-altaar"],
    [/(klank|piano|synth|toon)/, "de klank van een synth"],
  ];
  for (const [pattern, motif] of clueChoices) {
    if (pattern.test(clue)) {
      if (!isAvoided(motif, avoid)) return motif;
      // The clue's motif was used recently: vary with another subject from the same family.
      const family = MOTIF_POOL.filter((m) => pattern.test(m));
      const freshFamily = family.filter((m) => !isAvoided(m, avoid));
      if (freshFamily.length > 0) return new SeededRng(seed ^ 0x5a11).pick(freshFamily);
    }
  }

  const fresh = MOTIF_POOL.filter((m) => !isAvoided(m, avoid));
  const pool = fresh.length > 0 ? fresh : MOTIF_POOL;
  return new SeededRng(seed ^ 0x51f15e).pick(pool);
}

/** Deterministic motif -> subject matching. The seed never replaces the subject. */
export function chooseTemplate(motif: string, thought?: string): DrawingTemplate {
  const text = `${motif} ${thought ?? ""}`.toLowerCase();
  // A hinged rune / door must become a door with the rune on it.
  if (/(deur|door|poort|gate|hinged|scharnier|drempel|deuropening|portaal|portal)/.test(text)) return "door";
  if (/(rune|runen|glyph|inscript|tablet|rol|sheet|perkament|parchment|steen met tekens)/.test(text)) return "rune_sheet";
  if (/(lantaarn|lantern|vuurvlieg|firefly|mot\b|moth|kaarsvlam)/.test(text)) return "lantern";
  if (/(brug|bridge|vijver|pond|water|riet|reed|plas)/.test(text)) return "pond_bridge";
  if (/(markt|market|kraam|stall|stalletje|lantaarnpaal)/.test(text)) return "market";
  if (/(moestuin|groente|voedsel|brood|oogst|tuin|maatbeker|garden|harvest|bread|vegetable)/.test(text)) return "garden";
  if (/(archief|archive|boek|book|papier|paper|patroon|pattern|bibliotheek|library|terminal|floppy|code|toetsenbord|keyboard|scherm|screen|boekenkast|bookshelf)/.test(text)) return "archive";
  if (/(bosje|bos|grove|bomen|struik|forest|wood|trees|bush)/.test(text)) return "grove";
  if (/(toren|tower|uitkijk|lookout|horizon|rand van de wereld|edge of the world)/.test(text)) return "tower";
  if (/(maan|moon|sterren|stars|nachtlucht|sterrenhemel|night sky)/.test(text)) return "moon_sky";
  if (/(altaar|altar|briefje|note|kaars|candle|shrine|offer|offering)/.test(text)) return "shrine";
  if (/(tik|kever|beetle|sleutel|key|veer|feather|opwind|wind-up)/.test(text)) return "tik";
  if (/(piano|klank|sound|synth|toon|tone|muziek|music|melodie|melody)/.test(text)) return "sound";
  if (/(uil|owl|alder|puntmuts|schets|sketch)/.test(text)) return "owl";
  if (/(kompas|compass|ring|alchemie|alchemy|koper|copper)/.test(text)) return "abstract";
  // Unknown motif: a motif-driven abstract study, never a random unrelated scene.
  return "abstract";
}

function circle(cx: number, cy: number, r: number, fill?: string, stroke?: string, strokeWidth?: number, opacity?: number, brush: DrawingBrush = "ink"): DrawingShape {
  return { kind: "circle", cx, cy, r, fill, stroke, strokeWidth, opacity, brush };
}

function line(x1: number, y1: number, x2: number, y2: number, stroke: string, strokeWidth = 1.5, opacity = 0.7, brush: DrawingBrush = "ink"): DrawingShape {
  return { kind: "line", x1, y1, x2, y2, stroke, strokeWidth, opacity, brush };
}

function rect(
  x: number,
  y: number,
  width: number,
  height: number,
  fill?: string,
  extra: { stroke?: string; strokeWidth?: number; opacity?: number; rotate?: number; brush?: DrawingBrush } = {},
): DrawingShape {
  return { kind: "rect", x, y, width, height, fill, brush: "brush", ...extra };
}

function polygon(
  points: string,
  fill?: string,
  extra: { stroke?: string; strokeWidth?: number; opacity?: number; brush?: DrawingBrush } = {},
): DrawingShape {
  return { kind: "polygon", points, fill, brush: "ink", ...extra };
}

function pathShape(
  d: string,
  stroke: string,
  strokeWidth = 1.5,
  opacity = 0.7,
  fill = "none",
  brush: DrawingBrush = "ink",
): DrawingShape {
  return { kind: "path", d, fill, stroke, strokeWidth, opacity, brush };
}

/** Procedurele alchemie-tekening: deterministisch, gevarieerd per motief en seed. */
export function generateDrawingContent(args: ArtifactGenerationArgs): DrawingContent {
  const seed = args.seed >>> 0;
  const rng = new SeededRng(seed);
  const palette = args.palette;
  const glow = palette.lantern_glow;
  const ink = palette.day_sky;
  const night = palette.night_sky;
  const dusk = palette.dusk_sky;
  const parchment = "#E8D9B8";
  const copper = "#D49B54";
  const brass = "#D49B54";
  const dark = "#17130F";
  const brown = "#4A3B32";
  const hat = "#2C2E43";
  const lake = "#16263A";
  const green = "#3E5A4A";
  const greenDark = "#243A33";
  const stone = "#3D434C";

  const motif = pickMotif(seed, args);
  const planParam = args.params?.drawing_plan;
  if (planParam && typeof planParam === "object") {
    const parsedPlan = DrawingPlanSchema.safeParse(planParam);
    if (parsedPlan.success) {
      const tool = safeText(args.params?.tool, 20) || undefined;
      const planner = args.params?.drawing_planner === "pad_rules" ? "pad_rules" : "small_model";
      const createdAt = safeText(args.params?.provenance_at, 40) || undefined;
      return buildDrawingFromPlan(parsedPlan.data, { motif, seed, palette, tool, planner, created_at: createdAt });
    }
  }
  const template = chooseTemplate(motif, args.thought);
  const background = rng.chance(0.32) ? dusk : night;
  const shapes: DrawingShape[] = [];

  shapes.push(rect(0, 0, 640, 640, background));

  const addStars = (count: number) => {
    for (let i = 0; i < count; i += 1) {
      shapes.push(
        circle(
          18 + rng.next() * 604,
          18 + rng.next() * 430,
          rng.range(0.8, 2.2),
          rng.chance(0.28) ? glow : ink,
          undefined,
          undefined,
          rng.range(0.25, 0.8),
        ),
      );
    }
  };

  const addMoon = (cx: number, cy: number, r: number) => {
    const crescent = rng.chance(0.45);
    shapes.push(circle(cx, cy, r, copper, glow, 2.2, 0.92));
    if (crescent) shapes.push(circle(cx - r * 0.3, cy - r * 0.18, r * 0.82, background, undefined, undefined, 0.95));
    shapes.push(circle(cx, cy, r + 11, undefined, glow, 1, 0.3));
    for (let i = 0; i < 3; i += 1) {
      shapes.push(circle(cx + rng.range(-r * 0.4, r * 0.4), cy + rng.range(-r * 0.35, r * 0.35), rng.range(1.4, 3.4), undefined, ink, 0.8, 0.35));
    }
  };

  const addConstellation = (startX: number, startY: number, count: number, spreadX: number, spreadY: number) => {
    let px = startX;
    let py = startY;
    for (let i = 0; i < count; i += 1) {
      const x = Math.min(610, Math.max(24, px + rng.range(12, spreadX)));
      const y = Math.min(580, Math.max(36, py + rng.range(-spreadY, spreadY)));
      shapes.push(line(px, py, x, y, glow, 1, 0.4));
      shapes.push(circle(x, y, rng.range(2.2, 4.4), glow, undefined, undefined, 0.95));
      px = x;
      py = y;
    }
  };

  const addWaves = (baseY: number, count: number, color: string, opacity = 0.32) => {
    for (let i = 0; i < count; i += 1) {
      const y = baseY + i * 12;
      shapes.push(pathShape(`M 30 ${y} Q 120 ${y - 13} 210 ${y} T 390 ${y} T 610 ${y}`, color, 1.4, Math.max(0.1, opacity - i * 0.06)));
    }
  };

  const addOwl = (cx: number, cy: number, scale: number) => {
    const s = scale;
    // Puntmuts en rand.
    shapes.push(polygon(`${cx - 18 * s},${cy - 52 * s} ${cx + 8 * s},${cy - 168 * s} ${cx + 38 * s},${cy - 52 * s}`, hat, { stroke: glow, strokeWidth: 1.5, opacity: 0.95 }));
    shapes.push(polygon(`${cx - 18 * s},${cy - 52 * s} ${cx + 38 * s},${cy - 52 * s} ${cx + 58 * s},${cy - 36 * s} ${cx - 36 * s},${cy - 36 * s}`, hat, { stroke: copper, strokeWidth: 1, opacity: 0.95 }));
    // Lijf, ogen en monocle.
    shapes.push(circle(cx, cy + 12 * s, 62 * s, brown, copper, 2, 0.96));
    shapes.push(circle(cx - 24 * s, cy - 4 * s, 19 * s, parchment, undefined, undefined, 0.95));
    shapes.push(circle(cx + 24 * s, cy - 4 * s, 19 * s, parchment, undefined, undefined, 0.95));
    shapes.push(circle(cx - 24 * s, cy - 4 * s, 9 * s, dark));
    shapes.push(circle(cx + 24 * s, cy - 4 * s, 9 * s, dark));
    const monocleLeft = rng.chance(0.5);
    const mx = monocleLeft ? cx - 24 * s : cx + 24 * s;
    shapes.push(circle(mx, cy - 4 * s, 28 * s, undefined, glow, 3, 0.95));
    shapes.push(line(mx + (monocleLeft ? -20 : 20) * s, cy - 8 * s, mx + (monocleLeft ? -48 : 48) * s, cy + 18 * s, glow, 1.4, 0.6));
    shapes.push(polygon(`${cx - 8 * s},${cy + 14 * s} ${cx + 8 * s},${cy + 14 * s} ${cx},${cy + 32 * s}`, "#FFB84C", { opacity: 0.95 }));
    shapes.push(pathShape(`M ${cx - 56 * s} ${cy + 26 * s} Q ${cx} ${cy + 84 * s} ${cx + 56 * s} ${cy + 26 * s}`, ink, 2, 0.5));
    shapes.push(rect(cx + 46 * s, cy + 38 * s, 34 * s, 26 * s, "#C88A3B", { stroke: dark, strokeWidth: 1.5, opacity: 0.95, rotate: 12 }));
    shapes.push(line(cx + 22 * s, cy + 22 * s, cx + 50 * s, cy + 44 * s, copper, 2, 0.8));
    shapes.push(line(cx - 18 * s, cy + 70 * s, cx - 24 * s, cy + 92 * s, copper, 2.4, 0.85));
    shapes.push(line(cx + 18 * s, cy + 70 * s, cx + 24 * s, cy + 92 * s, copper, 2.4, 0.85));
  };

  const addRuneGlyph = (cx: number, cy: number, size: number, color: string, width = 3, opacity = 0.95) => {
    const s = size;
    shapes.push(pathShape(`M ${cx} ${cy - s} L ${cx} ${cy + s}`, color, width, opacity, "none", "ink"));
    shapes.push(pathShape(`M ${cx - s * 0.72} ${cy - s * 0.42} L ${cx - s * 0.16} ${cy} L ${cx - s * 0.72} ${cy + s * 0.42}`, color, width, opacity, "none", "ink"));
    shapes.push(pathShape(`M ${cx + s * 0.72} ${cy - s * 0.42} L ${cx + s * 0.16} ${cy} L ${cx + s * 0.72} ${cy + s * 0.42}`, color, width, opacity, "none", "ink"));
    shapes.push(circle(cx, cy - s * 1.12, Math.max(2, s * 0.1), color, undefined, undefined, opacity, "ink"));
  };

  /** A real door with a hinged leaf and a rune carved into the wood. */
  const addDoor = () => {
    const w = 124;
    const h = 388;
    const x = 258 + rng.range(-18, 18);
    const y = 122 + rng.range(-8, 8);
    const hingeRight = rng.chance(0.5);
    const open = rng.chance(0.55);
    addStars(16 + (seed % 6));
    if (rng.chance(0.6)) addMoon(rng.range(500, 580), rng.range(70, 120), rng.range(26, 38));
    // Soft lantern glow behind the doorway and a dark threshold floor.
    shapes.push(circle(x + w / 2, y + h / 2, 238, undefined, glow, 1.4, 0.16));
    shapes.push(rect(0, 512, 640, 128, dark, { opacity: 0.94, brush: "brush" }));
    shapes.push(rect(0, 506, 640, 12, stone, { opacity: 0.9, brush: "brush" }));
    // Stone portal frame with rounded arch.
    shapes.push(circle(x + w / 2, y, w / 2 + 34, stone, dark, 2.4, 0.98, "brush"));
    shapes.push(rect(x - 34, y, w + 68, h + 6, stone, { stroke: dark, strokeWidth: 2.4, opacity: 0.98, brush: "brush" }));
    for (let i = 0; i < 5; i += 1) {
      const by = y + 46 + i * 72;
      shapes.push(line(x - 34, by, x, by, dark, 1.4, 0.45, "charcoal"));
      shapes.push(line(x + w, by + 24, x + w + 34, by + 24, dark, 1.4, 0.45, "charcoal"));
    }
    // Warm gap when the hinged door stands ajar.
    const leafW = open ? w * 0.56 : w;
    const leafX = hingeRight ? x + w - leafW : x;
    if (open) {
      shapes.push(rect(hingeRight ? x : x + leafW, y + 6, w - leafW, h - 14, glow, { opacity: 0.92, brush: "brush" }));
      shapes.push(rect(hingeRight ? x + 10 : x + leafW + 10, y + 20, w - leafW - 20, h - 42, "#FFE2A8", { opacity: 0.55, brush: "brush" }));
    }
    // Wooden leaf, planks and iron hinges.
    shapes.push(circle(leafX + leafW / 2, y + 6, leafW / 2, brown, copper, 3.4, 0.98, "brush"));
    shapes.push(rect(leafX, y + 6, leafW, h - 10, brown, { stroke: copper, strokeWidth: 3.4, opacity: 0.98, brush: "brush" }));
    for (let i = 1; i < 4; i += 1) {
      const px = leafX + (leafW * i) / 4;
      shapes.push(line(px, y + 14, px, y + h - 12, dark, 1.6, 0.42, "charcoal"));
    }
    const hingeEdge = hingeRight ? leafX + leafW : leafX;
    const strapDir = hingeRight ? -1 : 1;
    shapes.push(rect(hingeRight ? leafX + leafW - 44 : leafX - 10, y + 74, 54, 15, dark, { stroke: copper, strokeWidth: 1.8, opacity: 0.95, brush: "ink" }));
    shapes.push(rect(hingeRight ? leafX + leafW - 44 : leafX - 10, y + 292, 54, 15, dark, { stroke: copper, strokeWidth: 1.8, opacity: 0.95, brush: "ink" }));
    shapes.push(circle(hingeEdge + strapDir * 6, y + 82, 5, copper, dark, 1.2, 0.96, "ink"));
    shapes.push(circle(hingeEdge + strapDir * 6, y + 300, 5, copper, dark, 1.2, 0.96, "ink"));
    // Carved rune panel: the motif's rune sits large and glowing on the leaf.
    const runeX = leafX + leafW / 2;
    shapes.push(rect(runeX - 38, y + 96, 76, 118, dark, { stroke: copper, strokeWidth: 2.2, opacity: 0.85, brush: "ink" }));
    shapes.push(circle(runeX, y + 155, 54, undefined, glow, 1.2, 0.35, "ink"));
    addRuneGlyph(runeX, y + 152, 40, glow, 5.5, 0.98);
    addRuneGlyph(runeX, y + 266, 22, copper, 3.4, 0.92);
    // Brass handle on the opening side.
    const knobX = hingeRight ? leafX + 18 : leafX + leafW - 18;
    shapes.push(circle(knobX, y + 236, 9, copper, dark, 1.6, 0.98, "ink"));
    shapes.push(circle(knobX - 2, y + 233, 3, glow, undefined, undefined, 0.8, "ink"));
    // Stone steps at the threshold, sketched with charcoal and ink.
    shapes.push(rect(x - 34, y + h + 6, w + 68, 16, stone, { stroke: dark, strokeWidth: 1.8, opacity: 0.98, brush: "brush" }));
    shapes.push(rect(x - 58, y + h + 22, w + 116, 18, stone, { stroke: dark, strokeWidth: 1.8, opacity: 0.94, brush: "brush" }));
    shapes.push(rect(x - 82, y + h + 40, w + 164, 16, "#2E333A", { opacity: 0.9, brush: "brush" }));
    for (let i = 0; i < 7; i += 1) {
      const gx = rng.range(70, 570);
      shapes.push(pathShape(`M ${gx} 540 Q ${gx + 8} 520 ${gx + 2} 492`, green, 2, 0.55, "none", "pencil"));
    }
  };

  /** A parchment rune sheet with a large glyph and rows of smaller runes. */
  const addRuneSheet = () => {
    addStars(18 + (seed % 6));
    if (rng.chance(0.6)) addMoon(520 + rng.range(-30, 30), 92 + rng.range(-18, 18), rng.range(28, 40));
    const x = 150 + rng.range(-12, 12);
    const y = 96 + rng.range(-8, 8);
    const w = 340;
    const h = 430;
    shapes.push(rect(x + 10, y + 12, w, h, dark, { opacity: 0.5, rotate: 2, brush: "charcoal" }));
    shapes.push(rect(x, y, w, h, parchment, { stroke: copper, strokeWidth: 3, opacity: 0.97, brush: "brush" }));
    shapes.push(rect(x + 14, y + 14, w - 28, h - 28, undefined, { stroke: brown, strokeWidth: 1.4, opacity: 0.5, brush: "pencil" }));
    // Rolled scroll ends.
    shapes.push(rect(x - 18, y - 10, 22, h + 20, "#CBB98F", { stroke: brown, strokeWidth: 1.6, opacity: 0.96, brush: "brush" }));
    shapes.push(rect(x + w - 4, y - 10, 22, h + 20, "#CBB98F", { stroke: brown, strokeWidth: 1.6, opacity: 0.96, brush: "brush" }));
    // Large main rune with a copper ring and glowing ink.
    const rx = x + w / 2;
    const ry = y + 138;
    shapes.push(circle(rx, ry, 82, undefined, copper, 2, 0.55, "ink"));
    shapes.push(circle(rx, ry, 72, undefined, glow, 1.2, 0.35, "ink"));
    addRuneGlyph(rx, ry, 54, "#8A2E1E", 7, 0.98);
    addRuneGlyph(rx, ry, 54, glow, 2.4, 0.8);
    // Rows of smaller rune glyphs, like a sheet of runes.
    for (let row = 0; row < 3; row += 1) {
      const gy = y + 262 + row * 48;
      shapes.push(line(x + 38, gy + 24, x + w - 38, gy + 24, brown, 1.2, 0.4, "pencil"));
      for (let col = 0; col < 4; col += 1) {
        addRuneGlyph(x + 68 + col * 68, gy, 15, dark, 2.8, 0.9);
      }
    }
    // Small notes and a quill resting across the bottom right.
    shapes.push(pathShape(`M ${x + 22} ${y + h - 34} Q ${x + 90} ${y + h - 46} ${x + 158} ${y + h - 34}`, ink, 1.6, 0.55, "none", "pencil"));
    shapes.push(pathShape(`M ${x + 24} ${y + h - 22} Q ${x + 84} ${y + h - 32} ${x + 132} ${y + h - 22}`, ink, 1.4, 0.45, "none", "pencil"));
    shapes.push(pathShape(`M ${x + w - 92} ${y + h + 12} Q ${x + w - 54} ${y + h - 58} ${x + w + 6} ${y + h - 86} Q ${x + w - 26} ${y + h - 34} ${x + w - 92} ${y + h + 12} Z`, parchment, 1.8, 0.9, "#D8C7A2", "pencil"));
    shapes.push(line(x + w - 92, y + h + 12, x + w + 2, y + h - 84, copper, 1.4, 0.7, "pencil"));
    // Wooden table edge below the sheet.
    shapes.push(rect(0, 554, 640, 86, brown, { opacity: 0.9, brush: "brush" }));
    shapes.push(line(0, 554, 640, 554, copper, 2, 0.55, "ink"));
  };

  /** A brass lantern on a branch with a moth circling its light. */
  const addLantern = () => {
    addStars(20 + (seed % 6));
    if (rng.chance(0.5)) addMoon(500 + rng.range(-40, 40), 104 + rng.range(-20, 20), rng.range(30, 42));
    const cx = 306 + rng.range(-16, 16);
    const cy = 326 + rng.range(-12, 12);
    // Branch and hook.
    shapes.push(pathShape("M 420 70 Q 380 150 372 232", brown, 5, 0.95, "none", "charcoal"));
    shapes.push(pathShape("M 372 232 Q 368 262 344 244", copper, 4, 0.95, "none", "ink"));
    // Light beam and halo.
    shapes.push(polygon(`${cx - 30},${cy - 20} ${cx + 30},${cy - 20} ${cx + 150},620 ${cx - 150},620`, glow, { opacity: 0.13, brush: "brush" }));
    shapes.push(circle(cx, cy, 148, undefined, glow, 1.4, 0.22, "ink"));
    shapes.push(circle(cx, cy, 92, glow, undefined, undefined, 0.2, "brush"));
    // Top ring and cap.
    shapes.push(circle(cx, cy - 132, 22, undefined, copper, 5, 0.95, "ink"));
    shapes.push(polygon(`${cx - 54},${cy - 86} ${cx + 54},${cy - 86} ${cx + 34},${cy - 112} ${cx - 34},${cy - 112}`, copper, { stroke: dark, strokeWidth: 2, opacity: 0.98, brush: "brush" }));
    // Glass body with warm flame.
    shapes.push(rect(cx - 48, cy - 86, 96, 148, "#FFE2A8", { stroke: brass, strokeWidth: 3, opacity: 0.92, brush: "brush" }));
    shapes.push(pathShape(`M ${cx} ${cy - 34} Q ${cx - 30} ${cy + 10} ${cx} ${cy + 44} Q ${cx + 30} ${cy + 10} ${cx} ${cy - 34} Z`, glow, 2, 0.98, "#FFD27A", "brush"));
    shapes.push(pathShape(`M ${cx} ${cy - 8} Q ${cx - 12} ${cy + 16} ${cx} ${cy + 34} Q ${cx + 12} ${cy + 16} ${cx} ${cy - 8} Z`, "#FFF3D2", 1, 0.95, "#FFF3D2", "brush"));
    shapes.push(line(cx - 22, cy - 62, cx - 18, cy + 46, "#FFF3D2", 2.4, 0.7, "pencil"));
    // Bars, base and brass details.
    shapes.push(line(cx, cy - 86, cx, cy + 62, dark, 2, 0.35, "charcoal"));
    shapes.push(rect(cx - 58, cy + 62, 116, 16, copper, { stroke: dark, strokeWidth: 2, opacity: 0.98, brush: "brush" }));
    shapes.push(rect(cx - 44, cy + 78, 88, 12, brass, { stroke: dark, strokeWidth: 1.8, opacity: 0.98, brush: "brush" }));
    shapes.push(circle(cx, cy + 96, 7, copper, dark, 1.4, 0.98, "ink"));
    // Moth with spread wings near the glow.
    const mx = cx + 112 + rng.range(-16, 16);
    const my = cy - 36 + rng.range(-18, 18);
    shapes.push(polygon(`${mx},${my} ${mx - 46},${my - 26} ${mx - 32},${my + 10}`, parchment, { stroke: copper, strokeWidth: 1.6, opacity: 0.95, brush: "ink" }));
    shapes.push(polygon(`${mx},${my} ${mx + 46},${my - 26} ${mx + 32},${my + 10}`, parchment, { stroke: copper, strokeWidth: 1.6, opacity: 0.95, brush: "ink" }));
    shapes.push(polygon(`${mx},${my + 2} ${mx - 30},${my + 28} ${mx - 8},${my + 20}`, copper, { opacity: 0.9, brush: "ink" }));
    shapes.push(polygon(`${mx},${my + 2} ${mx + 30},${my + 28} ${mx + 8},${my + 20}`, copper, { opacity: 0.9, brush: "ink" }));
    shapes.push(circle(mx, my, 4, dark, undefined, undefined, 0.95, "ink"));
    shapes.push(line(mx - 4, my - 3, mx - 14, my - 18, dark, 1.4, 0.8, "pencil"));
    shapes.push(line(mx + 4, my - 3, mx + 14, my - 18, dark, 1.4, 0.8, "pencil"));
    // Dark ground and a few grass strokes.
    shapes.push(rect(0, 560, 640, 80, dark, { opacity: 0.92, brush: "brush" }));
    for (let i = 0; i < 6; i += 1) {
      const gx = rng.range(60, 580);
      shapes.push(pathShape(`M ${gx} 562 Q ${gx + 8} 538 ${gx + 2} 512`, green, 2, 0.5, "none", "pencil"));
    }
  };

  switch (template) {
    case "door": {
      addDoor();
      break;
    }
    case "rune_sheet": {
      addRuneSheet();
      break;
    }
    case "lantern": {
      addLantern();
      break;
    }
    case "owl": {
      addStars(18 + (seed % 8));
      if (rng.chance(0.5)) addMoon(rng.range(430, 560), rng.range(90, 160), rng.range(34, 52));
      const cx = 320 + rng.range(-70, 50);
      const cy = 360 + rng.range(-25, 20);
      const scale = rng.range(0.82, 1.12);
      if (rng.chance(0.65)) {
        shapes.push(circle(cx, cy + 10, 132 * scale, undefined, ink, 2, 0.4));
        shapes.push(circle(cx, cy + 10, 96 * scale, undefined, glow, 1.3, 0.32));
      }
      // Heuvel onder de uil.
      shapes.push(pathShape(`M 30 560 Q 200 ${rng.range(510, 545)} 360 548 T 610 556 L 610 640 L 30 640 Z`, ink, 1.2, 0.28, greenDark));
      addOwl(cx, cy, scale);
      addConstellation(60, rng.range(260, 420), 4 + (seed % 3), 40, 28);
      addWaves(576, 3, ink, 0.28);
      break;
    }
    case "moon_sky": {
      addStars(28 + (seed % 10));
      shapes.push(rect(0, 430, 640, 210, rng.chance(0.5) ? dusk : night, { opacity: 0.65 }));
      const mx = rng.range(170, 470);
      const my = rng.range(150, 260);
      const mr = rng.range(62, 96);
      addMoon(mx, my, mr);
      addConstellation(rng.range(50, 130), rng.range(340, 470), 6 + (seed % 4), 62, 42);
      shapes.push(pathShape(`M 0 ${rng.range(520, 560)} Q 150 ${rng.range(470, 520)} 310 ${rng.range(520, 548)} T 640 ${rng.range(505, 548)} L 640 640 L 0 640 Z`, ink, 1.4, 0.4, "#101722"));
      // Kleine toren- of boomcontour op de horizon.
      const hx = rng.range(80, 520);
      shapes.push(rect(hx - 12, 470, 24, 70, "#0B1018", { opacity: 0.85 }));
      shapes.push(polygon(`${hx - 22},474 ${hx},440 ${hx + 22},474`, "#0B1018", { opacity: 0.85 }));
      shapes.push(circle(hx, 492, 4, glow, undefined, undefined, 0.9));
      // Vallende ster.
      shapes.push(line(rng.range(60, 200), rng.range(40, 90), rng.range(220, 360), rng.range(100, 150), glow, 1.6, 0.6));
      shapes.push(circle(0, 0, 0.1, undefined));
      addWaves(590, 3, ink, 0.2);
      break;
    }
    case "pond_bridge": {
      addStars(16 + (seed % 6));
      if (rng.chance(0.6)) addMoon(rng.range(440, 540), rng.range(90, 150), rng.range(30, 46));
      // Water met weerspiegeling.
      shapes.push(rect(0, 372, 640, 268, lake, { opacity: 0.95 }));
      addWaves(400, 7, ink, 0.4);
      const reflX = rng.range(120, 520);
      for (let i = 0; i < 5; i += 1) {
        shapes.push(line(reflX - 34 + i * 6, 452 + i * 14, reflX + 34 - i * 6, 452 + i * 14, glow, 1.6, 0.22 + i * 0.03));
      }
      // Oude stenen brug over het water.
      const by = rng.range(400, 440);
      shapes.push(pathShape(`M 60 ${by + 46} Q 320 ${by - 62} 580 ${by + 46}`, stone, 16, 0.96));
      shapes.push(pathShape(`M 60 ${by + 44} Q 320 ${by - 64} 580 ${by + 44}`, copper, 2, 0.55));
      shapes.push(rect(54, by - 8, 42, 84, stone, { opacity: 0.98 }));
      shapes.push(rect(544, by - 8, 42, 84, stone, { opacity: 0.98 }));
      for (let i = 0; i < 7; i += 1) {
        const x = 120 + i * 62;
        shapes.push(line(x, by + 20 - Math.sin((i / 6) * Math.PI) * 40, x, by + 62 - Math.sin((i / 6) * Math.PI) * 40, dark, 2, 0.45));
      }
      // Rietpolen links en rechts.
      for (let side = 0; side < 2; side += 1) {
        const baseX = side === 0 ? 70 : 570;
        for (let i = 0; i < 4; i += 1) {
          const x = baseX + i * 8 * (side === 0 ? 1 : -1);
          shapes.push(line(x, 610, x + rng.range(-8, 8), 500 - rng.range(0, 30), green, 2.4, 0.85));
          shapes.push(circle(x + rng.range(-4, 4), 498 - rng.range(0, 26), rng.range(3, 5), brown, undefined, undefined, 0.9));
        }
      }
      // Lantaarn op de brug.
      const lx = rng.chance(0.5) ? 92 : 540;
      shapes.push(line(lx, by - 4, lx, by - 76, dark, 4, 0.9));
      shapes.push(circle(lx, by - 84, 10, glow, copper, 1.5, 0.95));
      shapes.push(circle(lx, by - 84, 22, undefined, glow, 1, 0.28));
      break;
    }
    case "market": {
      addStars(14 + (seed % 6));
      shapes.push(rect(0, 500, 640, 140, "#101722", { opacity: 0.9 }));
      // Slinger lantaarns.
      shapes.push(pathShape("M 20 150 Q 320 230 620 140", dark, 2.4, 0.8));
      for (let i = 0; i < 6; i += 1) {
        const x = 70 + i * 98;
        const y = 168 + Math.sin((i / 5) * Math.PI) * 38;
        shapes.push(circle(x, y + 14, 8, glow, copper, 1.4, 0.95));
        shapes.push(circle(x, y + 14, 19, undefined, glow, 1, 0.25));
      }
      // Twee of drie kramen.
      const stallCount = 2 + (seed % 2);
      for (let i = 0; i < stallCount; i += 1) {
        const cx = 130 + i * (380 / Math.max(1, stallCount - 1));
        const baseY = 470 + rng.range(-8, 8);
        const w = 96 + rng.range(-6, 10);
        const canopy = [copper, glow, ink][i % 3]!;
        shapes.push(line(cx - w / 2, baseY, cx - w / 2, baseY - 150, dark, 4, 0.9));
        shapes.push(line(cx + w / 2, baseY, cx + w / 2, baseY - 150, dark, 4, 0.9));
        shapes.push(polygon(`${cx - w / 2 - 14},${baseY - 132} ${cx},${baseY - 186} ${cx + w / 2 + 14},${baseY - 132}`, canopy, { stroke: glow, strokeWidth: 1.4, opacity: 0.92 }));
        shapes.push(rect(cx - w / 2, baseY - 62, w, 46, brown, { stroke: copper, strokeWidth: 1.2, opacity: 0.95 }));
        for (let j = 0; j < 3; j += 1) {
          shapes.push(circle(cx - w / 4 + j * (w / 4), baseY - 70, rng.range(7, 11), j === 1 ? glow : parchment, undefined, undefined, 0.85));
        }
        shapes.push(rect(cx - w / 2 - 8, baseY - 16, w + 16, 16, "#2B2F37", { opacity: 0.95 }));
      }
      // Kratten op de voorgrond.
      for (let i = 0; i < 3; i += 1) {
        const x = 60 + i * 190 + rng.range(-20, 20);
        shapes.push(rect(x, 556 + rng.range(-8, 8), 44, 34, dark, { stroke: copper, strokeWidth: 1.2, opacity: 0.85 }));
      }
      addConstellation(420, 240, 4, 34, 22);
      break;
    }
    case "garden": {
      addStars(16 + (seed % 6));
      if (rng.chance(0.5)) addMoon(rng.range(450, 560), rng.range(80, 140), rng.range(30, 46));
      shapes.push(rect(0, 420, 640, 220, "#1B241F", { opacity: 0.95 }));
      // Moestuinbedden met gewassen.
      for (let bed = 0; bed < 3; bed += 1) {
        const by = 448 + bed * 58;
        shapes.push(rect(50 + bed * 14, by, 540 - bed * 28, 40, "#2E2A22", { stroke: copper, strokeWidth: 1.2, opacity: 0.95 }));
        const count = 7 - bed;
        for (let i = 0; i < count; i += 1) {
          const x = 84 + bed * 14 + i * ((472 - bed * 28) / Math.max(1, count - 1));
          shapes.push(line(x, by + 6, x, by - 8, green, 2, 0.85));
          shapes.push(circle(x, by - 12, rng.range(6, 9), i % 3 === 0 ? glow : green, undefined, undefined, 0.88));
          if (rng.chance(0.35)) shapes.push(circle(x + 7, by - 6, rng.range(4, 6), copper, undefined, undefined, 0.85));
        }
      }
      // Broodmand en gieter.
      shapes.push(pathShape("M 430 590 Q 480 632 530 590 Z", copper, 1.6, 0.9, brown));
      shapes.push(pathShape("M 436 588 Q 480 560 524 588", parchment, 2.4, 0.85));
      shapes.push(line(474, 590, 486, 562, copper, 2, 0.7));
      shapes.push(line(500, 590, 488, 562, copper, 2, 0.7));
      shapes.push(rect(96, 566, 46, 34, stone, { stroke: ink, strokeWidth: 1.4, opacity: 0.9 }));
      shapes.push(pathShape("M 142 572 Q 172 570 176 590 L 156 592", stone, 5, 0.9));
      // Hek op de achtergrond.
      for (let i = 0; i < 9; i += 1) {
        const x = 50 + i * 68;
        shapes.push(line(x, 424, x, 386, "#2B2F37", 3, 0.6));
      }
      shapes.push(line(46, 404, 600, 404, "#2B2F37", 2, 0.5));
      break;
    }
    case "archive": {
      addStars(12);
      const terminalVariant = /(terminal|floppy|code|toetsenbord|scherm)/.test(`${motif} ${args.thought ?? ""}`.toLowerCase());
      if (terminalVariant) {
        shapes.push(rect(120, 140, 400, 290, "#232830", { stroke: stone, strokeWidth: 3, opacity: 0.98 }));
        shapes.push(rect(148, 168, 344, 214, "#0B1512", { stroke: green, strokeWidth: 2, opacity: 0.95 }));
        for (let i = 0; i < 8; i += 1) {
          const y = 190 + i * 22;
          shapes.push(line(170, y, 170 + rng.range(110, 290), y, "#6FBF8B", 2, 0.55 + (rng.chance(0.25) ? 0.3 : 0)));
        }
        shapes.push(rect(230, 438, 180, 26, stone, { stroke: ink, strokeWidth: 1.4, opacity: 0.95 }));
        shapes.push(rect(274, 466, 92, 58, "#1C2028", { stroke: copper, strokeWidth: 1.4, opacity: 0.95 }));
        // Floppy's naast de monitor.
        for (let i = 0; i < 3; i += 1) {
          shapes.push(rect(540 + (i % 2) * 6, 420 + i * 34, 58, 48, i === 1 ? copper : "#2B313B", { stroke: ink, strokeWidth: 1.2, opacity: 0.95, rotate: rng.range(-6, 6) }));
          shapes.push(rect(552, 430 + i * 34, 30, 14, parchment, { opacity: 0.6, rotate: rng.range(-6, 6) }));
        }
        shapes.push(line(40, 540, 600, 540, copper, 2.4, 0.6));
        shapes.push(circle(320, 555, 8, glow, undefined, undefined, 0.9));
      } else {
        // Boekenkast met archief.
        shapes.push(rect(70, 90, 500, 470, "#241E1A", { stroke: copper, strokeWidth: 2, opacity: 0.96 }));
        const bookColors = [ink, copper, glow, parchment, green, stone];
        for (let shelf = 0; shelf < 4; shelf += 1) {
          const sy = 112 + shelf * 112;
          shapes.push(rect(84, sy + 84, 472, 10, "#3A2C25", { opacity: 0.95 }));
          let bx = 96;
          while (bx < 530) {
            const w = rng.range(14, 28);
            const h = rng.range(52, 78);
            if (bx + w > 548) break;
            shapes.push(rect(bx, sy + 84 - h, w, h, bookColors[rng.int(0, bookColors.length - 1)]!, { opacity: 0.82 + rng.next() * 0.15 }));
            bx += w + rng.range(2, 7);
          }
        }
        // Losse papieren en een lessenaar.
        shapes.push(rect(110, 500, 130, 70, parchment, { stroke: ink, strokeWidth: 1.2, opacity: 0.9, rotate: rng.range(-9, 9) }));
        shapes.push(line(128, 520, 216, 520, dark, 1.4, 0.5));
        shapes.push(line(128, 538, 196, 538, dark, 1.4, 0.5));
        // Hanglamp.
        shapes.push(line(540, 60, 540, 120, dark, 2.4, 0.8));
        shapes.push(circle(540, 132, 12, glow, copper, 1.4, 0.95));
        shapes.push(circle(540, 132, 26, undefined, glow, 1, 0.25));
      }
      break;
    }
    case "grove": {
      addStars(18 + (seed % 6));
      shapes.push(rect(0, 520, 640, 120, "#0B1018", { opacity: 0.95 }));
      // Donkere bomen.
      for (let i = 0; i < 5; i += 1) {
        const x = 70 + i * 124 + rng.range(-24, 24);
        const h = rng.range(270, 420);
        shapes.push(rect(x - 12, 640 - h, 24, h, "#191512", { opacity: 0.95 }));
        shapes.push(circle(x, 640 - h, rng.range(52, 82), i % 2 === 0 ? "#1C2E28" : greenDark, undefined, undefined, 0.95));
        shapes.push(circle(x - 30, 640 - h + 34, rng.range(30, 46), greenDark, undefined, undefined, 0.9));
        shapes.push(circle(x + 32, 640 - h + 28, rng.range(28, 44), "#1C2E28", undefined, undefined, 0.9));
      }
      // Bosjespoort.
      shapes.push(rect(270, 360, 30, 200, "#2A211B", { stroke: copper, strokeWidth: 1.4, opacity: 0.95 }));
      shapes.push(rect(340, 360, 30, 200, "#2A211B", { stroke: copper, strokeWidth: 1.4, opacity: 0.95 }));
      shapes.push(pathShape("M 260 366 Q 320 290 380 366", copper, 6, 0.9));
      // Glinsterende uilenogen in de bladeren.
      for (let i = 0; i < 2; i += 1) {
        const ex = 150 + i * 320 + rng.range(-40, 40);
        const ey = 300 + rng.range(-40, 40);
        shapes.push(circle(ex, ey, 11, glow, dark, 1.6, 0.95));
        shapes.push(circle(ex, ey, 4.5, dark));
        shapes.push(circle(ex, ey, 22, undefined, glow, 1, 0.25));
      }
      // Vuurvliegjes en pad.
      for (let i = 0; i < 12; i += 1) shapes.push(circle(rng.range(40, 600), rng.range(240, 580), rng.range(1.5, 3.2), glow, undefined, undefined, rng.range(0.35, 0.85)));
      shapes.push(pathShape("M 250 620 Q 320 560 390 620 Z", ink, 1.2, 0.3, "#1A1F27"));
      break;
    }
    case "tower": {
      addStars(24 + (seed % 8));
      addConstellation(60, 110, 6, 50, 34);
      addMoon(rng.range(500, 570), rng.range(80, 130), rng.range(28, 40));
      shapes.push(pathShape(`M 0 ${rng.range(500, 540)} Q 170 ${rng.range(450, 500)} 330 ${rng.range(500, 530)} T 640 ${rng.range(495, 535)} L 640 640 L 0 640 Z`, ink, 1.4, 0.35, "#101722"));
      const tx = 320 + rng.range(-40, 40);
      // Houten uitkijktoren: poten, schoren, platform, dak, ladder.
      shapes.push(line(tx - 74, 560, tx - 40, 270, "#3A2C25", 7, 0.95));
      shapes.push(line(tx + 74, 560, tx + 40, 270, "#3A2C25", 7, 0.95));
      shapes.push(line(tx - 64, 470, tx + 52, 370, copper, 3, 0.8));
      shapes.push(line(tx + 64, 470, tx - 52, 370, copper, 3, 0.8));
      shapes.push(line(tx - 54, 540, tx + 44, 430, copper, 2.4, 0.6));
      shapes.push(rect(tx - 58, 252, 116, 20, "#4A3B32", { stroke: copper, strokeWidth: 1.4, opacity: 0.98 }));
      shapes.push(line(tx - 52, 252, tx - 52, 208, "#3A2C25", 4, 0.9));
      shapes.push(line(tx + 52, 252, tx + 52, 208, "#3A2C25", 4, 0.9));
      shapes.push(polygon(`${tx - 72},210 ${tx},158 ${tx + 72},210`, hat, { stroke: glow, strokeWidth: 1.6, opacity: 0.95 }));
      shapes.push(line(tx, 160, tx, 132, copper, 2, 0.8));
      shapes.push(circle(tx, 158, 5, glow, undefined, undefined, 0.95));
      for (let i = 0; i < 5; i += 1) {
        const y = 300 + i * 36;
        shapes.push(line(tx - 26 + i * 5, y, tx - 16 + i * 5, y, copper, 2.2, 0.75));
      }
      shapes.push(circle(tx, 240, 8, glow, undefined, undefined, 0.9));
      break;
    }
    case "shrine": {
      addStars(20 + (seed % 8));
      addMoon(rng.range(90, 180), rng.range(90, 150), rng.range(30, 44));
      shapes.push(rect(0, 500, 640, 140, "#101722", { opacity: 0.9 }));
      // Altaar.
      shapes.push(rect(150, 400, 340, 42, stone, { stroke: copper, strokeWidth: 1.6, opacity: 0.98 }));
      shapes.push(rect(190, 442, 44, 120, "#2F343C", { opacity: 0.96 }));
      shapes.push(rect(406, 442, 44, 120, "#2F343C", { opacity: 0.96 }));
      // Kaarsen met vlammen.
      for (let i = 0; i < 5; i += 1) {
        const cx = 190 + i * 64 + rng.range(-8, 8);
        const h = rng.range(26, 54);
        shapes.push(rect(cx - 7, 400 - h, 14, h, parchment, { stroke: copper, strokeWidth: 1, opacity: 0.9 }));
        shapes.push(circle(cx, 400 - h - 12, rng.range(5, 8), glow, undefined, undefined, 0.95));
        shapes.push(circle(cx, 400 - h - 12, 18, undefined, glow, 1, 0.24));
      }
      // Offerkom en briefjes.
      shapes.push(pathShape("M 286 372 Q 320 420 354 372 Z", copper, 1.8, 0.92, brown));
      shapes.push(rect(250, 300, 56, 40, parchment, { stroke: ink, strokeWidth: 1.2, opacity: 0.92, rotate: -8 }));
      shapes.push(rect(334, 290, 52, 36, parchment, { stroke: ink, strokeWidth: 1.2, opacity: 0.9, rotate: 7 }));
      shapes.push(line(260, 314, 294, 310, dark, 1.2, 0.5));
      shapes.push(line(342, 304, 376, 300, dark, 1.2, 0.5));
      shapes.push(circle(320, 340, 110, undefined, ink, 1.5, 0.28));
      shapes.push(circle(320, 340, 82, undefined, glow, 1.1, 0.22));
      break;
    }
    case "tik": {
      addStars(20 + (seed % 6));
      addConstellation(50, 420, 5, 44, 30);
      shapes.push(pathShape("M 0 560 Q 320 520 640 560 L 640 640 L 0 640 Z", ink, 1.2, 0.25, "#121821"));
      const bx = 320 + rng.range(-30, 30);
      const by = 390 + rng.range(-15, 15);
      // Groot koperen keverlijf met hoofd, poten, antennes en opwindsleutel.
      shapes.push(circle(bx, by, 96, copper, dark, 2.4, 0.96));
      shapes.push(circle(bx - 8, by - 12, 56, "#C88A3B", undefined, undefined, 0.85));
      shapes.push(circle(bx + 96, by - 6, 40, hat, glow, 1.8, 0.96));
      shapes.push(circle(bx + 108, by - 16, 12, parchment, undefined, undefined, 0.9));
      shapes.push(circle(bx + 112, by - 16, 5.5, dark));
      shapes.push(pathShape(`M ${bx + 96} ${by - 46} Q ${bx + 120} ${by - 84} ${bx + 140} ${by - 90}`, dark, 3, 0.8));
      shapes.push(pathShape(`M ${bx + 84} ${by - 40} Q ${bx + 96} ${by - 82} ${bx + 112} ${by - 96}`, dark, 3, 0.8));
      for (let i = 0; i < 3; i += 1) {
        const lx = bx - 48 + i * 44;
        shapes.push(line(lx, by + 78, lx - 30 + i * 22, by + 150, dark, 5, 0.82));
        shapes.push(line(lx, by - 78, lx - 28 + i * 20, by - 140, dark, 4, 0.65));
      }
      // Sleutel op de rug.
      shapes.push(line(bx - 60, by - 70, bx - 60, by - 152, copper, 6, 0.95));
      shapes.push(circle(bx - 60, by - 164, 18, undefined, copper, 6, 0.95));
      shapes.push(line(bx - 60, by - 92, bx - 82, by - 92, copper, 5, 0.95));
      shapes.push(line(bx - 60, by - 110, bx - 76, by - 110, copper, 4, 0.95));
      for (let i = 0; i < 5; i += 1) shapes.push(circle(rng.range(50, 590), rng.range(90, 520), rng.range(2, 5), glow, undefined, undefined, rng.range(0.3, 0.8)));
      break;
    }
    case "sound": {
      addStars(16 + (seed % 6));
      // Klankgolven.
      for (let i = 0; i < 4; i += 1) {
        shapes.push(pathShape(`M ${60 + i * 26} 250 Q ${120 + i * 26} ${180 - i * 14} ${180 + i * 26} 250`, glow, 1.6, 0.45 - i * 0.07));
        shapes.push(pathShape(`M ${460 - i * 26} 250 Q ${520 - i * 26} ${180 - i * 14} ${580 - i * 26} 250`, ink, 1.6, 0.4 - i * 0.06));
      }
      // Pianoklavier.
      shapes.push(rect(90, 420, 460, 112, parchment, { stroke: copper, strokeWidth: 2, opacity: 0.96 }));
      for (let i = 1; i < 14; i += 1) shapes.push(line(90 + i * (460 / 14), 420, 90 + i * (460 / 14), 532, dark, 1.6, 0.55));
      for (let i = 0; i < 13; i += 1) {
        if (i % 7 === 2 || i % 7 === 6) continue;
        shapes.push(rect(90 + i * (460 / 14) + 22, 420, 16, 62, dark, { opacity: 0.95 }));
      }
      // Losse synth met knoppen.
      shapes.push(rect(370, 130, 200, 120, "#2B313B", { stroke: ink, strokeWidth: 2, opacity: 0.95 }));
      for (let i = 0; i < 4; i += 1) {
        shapes.push(circle(400 + i * 46, 170, 11, i === 1 ? glow : copper, dark, 1.2, 0.95));
      }
      for (let i = 0; i < 3; i += 1) shapes.push(rect(390, 202 + i * 0, 160, 4, stone, { opacity: 0.6 }));
      shapes.push(rect(392, 214, 158, 22, stone, { stroke: ink, strokeWidth: 1.2, opacity: 0.9 }));
      // Noten op een notenbalk.
      for (let i = 0; i < 5; i += 1) shapes.push(line(70, 340 + i * 9, 300, 340 + i * 9, ink, 1, 0.4));
      for (let i = 0; i < 4; i += 1) {
        const nx = 100 + i * 50;
        const ny = 344 + (i % 3) * 11;
        shapes.push(circle(nx, ny, 7, glow, undefined, undefined, 0.95));
        shapes.push(line(nx + 7, ny, nx + 7, ny - 30, glow, 2, 0.9));
      }
      shapes.push(circle(320, 300, 100, undefined, ink, 1.2, 0.22));
      break;
    }
    case "abstract":
    default: {
      addStars(22 + (seed % 8));
      const cx = 320 + rng.range(-30, 30);
      const cy = 330 + rng.range(-24, 24);
      const baseR = rng.range(112, 152);
      shapes.push(circle(cx, cy, baseR, undefined, ink, 2, 0.55));
      shapes.push(circle(cx, cy, baseR * 0.72, undefined, glow, 1.4, 0.45));
      shapes.push(circle(cx, cy, baseR * 0.4, undefined, copper, 1.2, 0.5));
      const sides = 5 + (seed % 3);
      for (let i = 0; i < sides; i += 1) {
        const a = (Math.PI * 2 * i) / sides + rng.range(-0.08, 0.08);
        const b = (Math.PI * 2 * ((i + 2) % sides)) / sides;
        shapes.push(line(cx + Math.cos(a) * baseR, cy + Math.sin(a) * baseR, cx + Math.cos(b) * baseR, cy + Math.sin(b) * baseR, ink, 1.2, 0.38));
      }
      // Kompasnaald.
      shapes.push(polygon(`${cx},${cy - baseR * 0.62} ${cx + 14},${cy} ${cx},${cy + baseR * 0.2} ${cx - 14},${cy}`, glow, { opacity: 0.9 }));
      shapes.push(circle(cx, cy, 10, copper, dark, 1.4, 0.95));
      // Alchemistische driehoek en cirkels.
      shapes.push(polygon(`${cx},${cy + baseR + 42} ${cx - 78},${cy + baseR + 128} ${cx + 78},${cy + baseR + 128}`, undefined, { stroke: glow, strokeWidth: 1.6, opacity: 0.5 }));
      for (let i = 0; i < 4; i += 1) {
        const a = (Math.PI / 2) * i + seed * 0.01;
        shapes.push(circle(cx + Math.cos(a) * (baseR + 60), cy + Math.sin(a) * (baseR + 60), 5, i === 0 ? glow : ink, undefined, undefined, 0.75));
      }
      addConstellation(430, 420, 5 + (seed % 3), 40, 30);
      addWaves(580, 3, ink, 0.26);
      break;
    }
  }

  // Motieftekst en zegel.
  shapes.push({ kind: "text", x: 42, y: 606, text: motif.toUpperCase(), fill: parchment, size: 17, opacity: 0.9 });
  shapes.push({ kind: "text", x: 42, y: 622, text: `Alder's Hollow · schets ${seed.toString(16).slice(0, 6)} · ${template}`, fill: ink, size: 10, opacity: 0.55 });
  for (let i = 0; i < 4; i += 1) {
    shapes.push(circle(60 + i * 16, 36, 2, i === 0 ? glow : ink, undefined, undefined, 0.55));
  }

  const usedBrushes: DrawingBrush[] = [];
  const usedColors = new Set<string>();
  for (const shape of shapes) {
    const brush = shape.brush ?? (shape.kind === "text" ? "ink" : "brush");
    if (!usedBrushes.includes(brush)) usedBrushes.push(brush);
    const fill = "fill" in shape ? shape.fill : undefined;
    const stroke = "stroke" in shape ? shape.stroke : undefined;
    for (const value of [fill, stroke]) {
      if (value && value !== "none") usedColors.add(value);
    }
  }
  const style = drawingStyleFor(seed ^ hashSeed(template), seed % 4);
  const usedPalette = [...usedColors].slice(0, 12);
  const tool = safeText(args.params?.tool, 20) || usedBrushes[0] || "ink";
  const createdAt = safeText(args.params?.provenance_at, 40) || new Date().toISOString();

  return {
    v: 1,
    type: "drawing",
    width: 640,
    height: 640,
    background,
    motif,
    seed,
    shapes,
    brushes: usedBrushes,
    palette: usedPalette,
    style,
    planner: "fallback",
    tool,
    provenance: {
      version: 1,
      author: "Alder",
      seed,
      motif,
      tool,
      tools: [...new Set([tool, ...usedBrushes])],
      palette: usedPalette,
      style,
      created_at: createdAt,
      planner: "fallback",
      strokes: Math.max(0, shapes.length - 1),
    },
  };
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

/** Kleine, veilige HTML/JS-creatie voor de Oude Terminal. */
export function generateCodeContent(args: ArtifactGenerationArgs & { idea?: string }): CodeContent {
  const seed = args.seed >>> 0;
  const rng = new SeededRng(seed);
  const avoid = (args.avoidMotifs ?? []).map(normalizeKey).filter(Boolean);
  const ideaFromParams = safeText(args.params?.idea ?? args.idea, 40);
  const freshIdeas = CODE_IDEA_POOL.filter((idea) => !isAvoided(idea, avoid));
  const idea =
    ideaFromParams && !isAvoided(ideaFromParams, avoid)
      ? ideaFromParams
      : new SeededRng(seed ^ 0xc0de).pick(freshIdeas.length > 0 ? freshIdeas : CODE_IDEA_POOL);
  const clue = `${idea} ${args.thought ?? ""}`.toLowerCase();
  const template = /ster|nacht|maan/.test(clue) ? 0 : /tik|kever|loop/.test(clue) ? 1 : /klok|tijd|uur/.test(clue) ? 2 : seed % 3;
  const accent = rng.chance(0.5) ? "#FFB84C" : "#D49B54";
  const title = `Klein brouwsel: ${idea}`;

  let body: string;
  if (template === 0) {
    body = `
  <canvas id="veld" width="640" height="320" aria-label="Sterrenkaart"></canvas>
  <button id="opnieuw" type="button">Nieuwe sterren</button>
  <p class="uitleg" id="uitleg"></p>
  <script>
    (function () {
      var c = document.getElementById('veld'), g = c.getContext('2d');
      var naam = ${safeJsonForScript(idea)};
      var seed = ${seed};
      function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
      function teken() {
        g.fillStyle = '#0E131F'; g.fillRect(0, 0, c.width, c.height);
        for (var i = 0; i < 120; i++) {
          var r = rnd() * 1.8 + 0.3;
          g.fillStyle = rnd() > 0.78 ? '${accent}' : '#7C8FA6';
          g.globalAlpha = 0.35 + rnd() * 0.6;
          g.beginPath(); g.arc(rnd() * c.width, rnd() * c.height, r, 0, 6.3); g.fill();
        }
        g.globalAlpha = 1; g.strokeStyle = '${accent}'; g.lineWidth = 1;
        g.beginPath();
        var x = rnd() * 140 + 40, y = rnd() * 100 + 40;
        g.moveTo(x, y);
        for (var j = 0; j < 6; j++) { x += rnd() * 70 + 22; y += rnd() * 70 - 35; y = Math.max(20, Math.min(290, y)); g.lineTo(x, y); }
        g.stroke();
        document.getElementById('uitleg').textContent = naam + ' — aldus Alder, in de stilte van de nacht.';
      }
      document.getElementById('opnieuw').addEventListener('click', teken);
      teken();
    })();
  </script>`;
  } else if (template === 1) {
    body = `
  <canvas id="veld" width="640" height="320" aria-label="Tik loop"></canvas>
  <button id="wissel" type="button">Wind Tik op</button>
  <p class="uitleg" id="uitleg"></p>
  <script>
    (function () {
      var c = document.getElementById('veld'), g = c.getContext('2d');
      var t = 0, richting = 1, vaart = 0.02 + ${rng.range(0.004, 0.016).toFixed(4)};
      var naam = ${safeJsonForScript(idea)};
      function rnd() { return (Math.sin(t * 12.9898) * 43758.5453) % 1; }
      function frame() {
        t += vaart;
        g.fillStyle = '#17130F'; g.fillRect(0, 0, c.width, c.height);
        g.strokeStyle = '#353B45'; g.lineWidth = 1;
        for (var i = 0; i < 16; i++) { g.beginPath(); g.moveTo(i * 42, 0); g.lineTo(i * 42, 320); g.stroke(); }
        var x = 320 + Math.sin(t * 2.2) * 210, y = 190 + Math.cos(t * 3.1) * 26;
        g.save(); g.translate(x, y); g.rotate(Math.sin(t * 3.1) * 0.16);
        g.fillStyle = '#C88A3B'; g.beginPath(); g.ellipse(0, 0, 34, 22, 0, 0, 6.3); g.fill();
        g.fillStyle = '#2C2E43'; g.beginPath(); g.arc(34, -4, 14, 0, 6.3); g.fill();
        g.strokeStyle = '#FFB84C'; g.lineWidth = 3;
        for (var l = -1; l <= 1; l++) { g.beginPath(); g.moveTo(l * 16 - 4, 16); g.lineTo(l * 16 + 4 + Math.sin(t * 9 + l) * 5, 34); g.stroke(); }
        g.beginPath(); g.arc(0, 0, 40 + Math.sin(t * 5) * 3, 0, 6.3); g.globalAlpha = 0.25; g.stroke(); g.globalAlpha = 1;
        g.restore();
        var vonk = Math.abs(rnd());
        g.fillStyle = '${accent}'; g.globalAlpha = 0.25 + vonk * 0.4;
        g.beginPath(); g.arc(x - richting * 48, y + 10, 3 + vonk * 3, 0, 6.3); g.fill(); g.globalAlpha = 1;
        document.getElementById('uitleg').textContent = naam + ' · Tik tikt vrolijk verder.';
        requestAnimationFrame(frame);
      }
      document.getElementById('wissel').addEventListener('click', function () { richting *= -1; vaart = 0.018 + Math.abs(rnd()) * 0.03; });
      frame();
    })();
  </script>`;
  } else {
    body = `
  <canvas id="veld" width="640" height="320" aria-label="Koperen klok"></canvas>
  <button id="tik" type="button">Tik het uur</button>
  <p class="uitleg" id="uitleg"></p>
  <script>
    (function () {
      var c = document.getElementById('veld'), g = c.getContext('2d');
      var naam = ${safeJsonForScript(idea)};
      var hoek = ${rng.range(0, 6.28).toFixed(3)};
      var kleur = '${accent}';
      function teken() {
        g.fillStyle = '#0E131F'; g.fillRect(0, 0, c.width, c.height);
        g.save(); g.translate(320, 160);
        for (var r = 120; r > 20; r -= 24) {
          g.strokeStyle = r % 48 === 0 ? kleur : '#353B45';
          g.lineWidth = r % 48 === 0 ? 2 : 1; g.globalAlpha = 0.7;
          g.beginPath(); g.arc(0, 0, r, 0, 6.3); g.stroke();
        }
        g.globalAlpha = 1;
        for (var i = 0; i < 12; i++) {
          var a = i * Math.PI / 6; g.strokeStyle = '#7C8FA6';
          g.beginPath(); g.moveTo(Math.cos(a) * 100, Math.sin(a) * 100); g.lineTo(Math.cos(a) * 114, Math.sin(a) * 114); g.stroke();
        }
        g.rotate(hoek); g.fillStyle = '#D49B54'; g.beginPath();
        g.moveTo(0, -82); g.lineTo(12, 16); g.lineTo(0, 8); g.lineTo(-12, 16); g.closePath(); g.fill();
        g.fillStyle = kleur; g.beginPath(); g.arc(0, 0, 9, 0, 6.3); g.fill();
        g.restore();
        g.fillStyle = '#E8D9B8'; g.font = '16px Georgia, serif'; g.textAlign = 'center';
        g.fillText(naam, 320, 304);
      }
      document.getElementById('tik').addEventListener('click', function () { hoek += 0.5236; teken(); });
      teken();
    })();
  </script>`;
  }

  const cleanIdea = idea.replace(/[<>&]/g, "");
  const html = `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${cleanIdea}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; background: #0b0f18; color: #e8d9b8; font-family: ui-monospace, Consolas, monospace; display: flex; flex-direction: column; align-items: center; gap: 10px; }
  canvas { width: 100%; max-width: 640px; height: auto; border: 1px solid #353b45; border-radius: 6px; display: block; background: #0e131f; }
  button { background: ${accent}; color: #17130f; border: 0; border-radius: 4px; padding: 7px 12px; font: inherit; font-weight: 700; cursor: pointer; }
  button:hover { filter: brightness(1.08); }
  .uitleg { margin: 0; font-size: 12px; color: #7c8fa6; text-align: center; max-width: 560px; }
</style>
</head>
<body>
  <h1 style="font: 18px Georgia, serif; margin: 0; letter-spacing: 0.02em;">${cleanIdea}</h1>${body}
</body>
</html>`;

  return {
    v: 1,
    type: "code",
    language: "html",
    title,
    description: `Een klein zelfstandig HTML/JS-brouwsel van Alder: ${idea}.`,
    html,
  };
}

/**
 * Oude floppy uit de Oude Terminal: een Mandelbrot die zowel als ASCII-tekst
 * (direct leesbaar in de viewer) als op een groen fosfor-canvas verschijnt.
 */
export function generateFloppyContent(args: ArtifactGenerationArgs): CodeContent {
  const seed = args.seed >>> 0;
  const rng = new SeededRng(seed);
  const disk = 10 + (seed % 90);
  const centerX = -0.65 + rng.range(-0.14, 0.14);
  const centerY = rng.range(-0.08, 0.08);
  const span = rng.range(2.5, 3.1);
  const width = 56;
  const height = 20;
  const chars = " .,:;+*#%@";
  const rows: string[] = [];
  for (let row = 0; row < height; row += 1) {
    let line = "";
    for (let col = 0; col < width; col += 1) {
      const x0 = centerX + (col / (width - 1) - 0.5) * span;
      const y0 = centerY + (row / (height - 1) - 0.5) * span * 0.62;
      let x = 0;
      let y = 0;
      let iter = 0;
      while (x * x + y * y <= 4 && iter < 60) {
        const xt = x * x - y * y + x0;
        y = 2 * x * y + y0;
        x = xt;
        iter += 1;
      }
      const idx = iter >= 60 ? chars.length - 1 : Math.min(chars.length - 1, Math.floor((iter / 60) * (chars.length - 1)));
      line += chars[idx];
    }
    rows.push(line);
  }
  const ascii = rows.join("\n");
  const title = `Floppy: Mandelbrot, disk ${disk}`;
  const html = `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body { margin: 0; padding: 16px; background: #050b07; color: #7dfc9b; font-family: ui-monospace, Consolas, monospace; display: flex; flex-direction: column; align-items: center; gap: 10px; }
  canvas { width: 100%; max-width: 640px; height: auto; border: 1px solid #1f6b3a; border-radius: 6px; display: block; background: #020604; }
  pre { margin: 0; font-size: 9px; line-height: 1.05; color: #58e07a; background: #020604; border: 1px solid #143d22; border-radius: 6px; padding: 8px; overflow-x: auto; max-width: 100%; }
  p { margin: 0; font-size: 12px; color: #4f9a65; text-align: center; max-width: 560px; }
</style>
</head>
<body>
  <h1 style="font: 16px ui-monospace, Consolas, monospace; margin: 0; color: #b7ffc8;">${title}</h1>
  <canvas id="veld" width="640" height="360" aria-label="Mandelbrot op een oude floppy"></canvas>
  <pre id="ascii" aria-label="Mandelbrot als ASCII">${ascii}</pre>
  <p id="uitleg">Oude floppy, nieuw beeld: Mandelbrot in groen fosfor. Alder bewaart wat de terminal nog weet.</p>
  <script>
    (function () {
      var c = document.getElementById('veld'), g = c.getContext('2d');
      var w = c.width, h = c.height;
      var img = g.createImageData(w, h);
      var cx = ${centerX.toFixed(4)}, cy = ${centerY.toFixed(4)}, span = ${span.toFixed(4)};
      var data = img.data;
      for (var py = 0; py < h; py++) {
        for (var px = 0; px < w; px++) {
          var x0 = cx + (px / w - 0.5) * span;
          var y0 = cy + (py / h - 0.5) * span * 0.5625;
          var x = 0, y = 0, it = 0;
          while (x * x + y * y <= 4 && it < 120) { var xt = x * x - y * y + x0; y = 2 * x * y + y0; x = xt; it++; }
          var i = (py * w + px) * 4;
          if (it >= 120) { data[i] = 4; data[i + 1] = 18; data[i + 2] = 10; }
          else { data[i] = Math.floor(20 + it * 1.7); data[i + 1] = Math.floor(90 + it * 3.1) % 256; data[i + 2] = Math.floor(40 + it * 1.1); }
          data[i + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    })();
  </script>
</body>
</html>`;
  return {
    v: 1,
    type: "code",
    language: "html",
    title,
    description: "An old floppy disk from The Old Terminal spins up: a Mandelbrot set in green phosphor and ASCII, saved as a small HTML page.",
    html,
  };
}

export const MUSIC_INSTRUMENTS = [
  "kalimba",
  "glockenspiel",
  "handpan",
  "ocarina",
  "frame_drum",
  "piano",
  "harp",
  "synth",
] as const;
export type MusicInstrument = (typeof MUSIC_INSTRUMENTS)[number];

interface MusicTone {
  wave: "sine" | "triangle" | "square" | "sawtooth";
  bpm: [number, number];
  notes: [number, number];
  filter: [number, number];
}

const MUSIC_TONES: Record<MusicInstrument, MusicTone> = {
  kalimba: { wave: "triangle", bpm: [72, 88], notes: [8, 12], filter: [900, 1800] },
  glockenspiel: { wave: "sine", bpm: [76, 96], notes: [8, 12], filter: [1400, 2600] },
  handpan: { wave: "sine", bpm: [58, 74], notes: [6, 10], filter: [600, 1200] },
  ocarina: { wave: "sine", bpm: [64, 80], notes: [7, 11], filter: [700, 1400] },
  frame_drum: { wave: "triangle", bpm: [56, 72], notes: [6, 9], filter: [300, 800] },
  piano: { wave: "triangle", bpm: [64, 84], notes: [10, 15], filter: [720, 1900] },
  harp: { wave: "triangle", bpm: [58, 74], notes: [7, 11], filter: [700, 1600] },
  synth: { wave: "square", bpm: [68, 92], notes: [10, 15], filter: [720, 1900] },
};

const MUSIC_ROOTS: readonly { root: string; midi: number; scaleName: string; intervals: number[] }[] = [
  { root: "D", midi: 50, scaleName: "minor pentatonic", intervals: [0, 3, 5, 7, 10, 12, 15] },
  { root: "A", midi: 45, scaleName: "minor pentatonic", intervals: [0, 3, 5, 7, 10, 12, 15] },
  { root: "E", midi: 52, scaleName: "dorian", intervals: [0, 2, 3, 5, 7, 9, 10, 12] },
  { root: "G", midi: 55, scaleName: "major pentatonic", intervals: [0, 2, 4, 7, 9, 12, 14] },
  { root: "C", midi: 48, scaleName: "dorian", intervals: [0, 2, 3, 5, 7, 9, 10, 12] },
  { root: "F", midi: 53, scaleName: "major pentatonic", intervals: [0, 2, 4, 7, 9, 12, 14] },
];

const MUSIC_MOOD_ROOTS: ReadonlyArray<{ test: RegExp; root: string; scale: string }> = [
  { test: /calm|quiet|soft|sleep|lullaby|night/, root: "A", scale: "minor pentatonic" },
  { test: /bright|joy|play|bell|morning|light/, root: "G", scale: "major pentatonic" },
  { test: /dark|mystery|deep|low|drum|shadow/, root: "D", scale: "minor pentatonic" },
  { test: /curio|wander|open|wind|strange/, root: "E", scale: "dorian" },
  { test: /warm|home|folk|handpan|gentle/, root: "F", scale: "major pentatonic" },
];

function midiToFreq(midi: number): number {
  return Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(2));
}

/** Normalise an instrument name from the small model or an action id to a known instrument. */
export function normalizeInstrument(raw: unknown): MusicInstrument | null {
  const clean = safeText(raw, 28).toLowerCase().replace(/[\s-]+/g, "_");
  if (!clean) return null;
  const aliases: Record<string, MusicInstrument> = {
    kalimba: "kalimba",
    thumb_piano: "kalimba",
    glockenspiel: "glockenspiel",
    glock: "glockenspiel",
    bells: "glockenspiel",
    handpan: "handpan",
    hang: "handpan",
    pan: "handpan",
    ocarina: "ocarina",
    flute: "ocarina",
    frame_drum: "frame_drum",
    drum: "frame_drum",
    piano: "piano",
    keys: "piano",
    harp: "harp",
    lyre: "harp",
    synth: "synth",
    synthesizer: "synth",
  };
  if ((MUSIC_INSTRUMENTS as readonly string[]).includes(clean)) return clean as MusicInstrument;
  return aliases[clean] ?? null;
}

/** True when a duet partner name asks for Tik, the wind-up companion, instead of a second instrument. */
export function isCompanionDuetPartner(raw: unknown): boolean {
  const clean = safeText(raw, 28).toLowerCase().replace(/[\s-]+/g, "_");
  return clean === "tik" || clean === "beetle" || clean === "kever" || clean === "companion" || clean === "tik_beat";
}

function clampBpm(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.round(Math.max(50, Math.min(110, value)));
}

function parseMotifDegrees(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const nums = raw
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .map((value) => Math.round(value));
  if (nums.length < 3) return null;
  return nums.slice(0, 8);
}

interface BuildNotesOptions {
  motifDegrees?: number[] | null;
  noteCount?: number;
  stepOffset?: number;
  maxStep?: number;
  velocity: [number, number];
  octaveChance: number;
  octaveDown?: number;
  degreeStart?: number;
  slow?: boolean;
  duration?: [number, number];
}

function buildMusicNotes(
  rng: SeededRng,
  universe: { root: string; midi: number; scaleName: string; intervals: number[] },
  tone: MusicTone,
  opts: BuildNotesOptions,
): MusicPatchNote[] {
  const notes: MusicPatchNote[] = [];
  const maxStep = opts.maxStep ?? 30;
  const count = Math.max(
    1,
    opts.noteCount ?? (opts.motifDegrees ? Math.min(24, opts.motifDegrees.length * 2) : rng.int(tone.notes[0], tone.notes[1])),
  );
  const len = universe.intervals.length;
  let step = opts.stepOffset ?? 0;
  let degree = opts.degreeStart ?? rng.int(0, len - 1);
  const octaveDown = opts.octaveDown ?? 0;
  const durMin = opts.duration?.[0] ?? 1;
  const durMax = opts.duration?.[1] ?? 2.6;
  for (let i = 0; i < count && step <= maxStep; i += 1) {
    if (opts.motifDegrees) {
      const raw = opts.motifDegrees[i % opts.motifDegrees.length]!;
      degree = ((raw % len) + len) % len;
    } else {
      const jump = rng.pick([-2, -1, 1, 1, 2, 0]);
      degree = Math.max(0, Math.min(len - 1, degree + jump));
    }
    const octave = rng.chance(opts.octaveChance) ? 12 : 0;
    const midi = universe.midi + universe.intervals[degree]! + octave - octaveDown;
    notes.push({
      step,
      freq: midiToFreq(midi),
      duration: Number(rng.range(durMin, durMax).toFixed(2)),
      velocity: Number(rng.range(opts.velocity[0], opts.velocity[1]).toFixed(2)),
    });
    if (opts.slow) step += 2;
    else if (opts.motifDegrees) step += i % 2 === 0 ? 2 : 1;
    else step += rng.chance(0.3) ? 2 : 1;
  }
  if (notes.length === 0) {
    notes.push({
      step: opts.stepOffset ?? 0,
      freq: midiToFreq(universe.midi - octaveDown),
      duration: 2,
      velocity: 0.6,
    });
  }
  return notes;
}

function comboKey(instrument: string, root: string, scaleName: string): string {
  return `combo:${instrument}|${root}|${scaleName}`.toLowerCase();
}

function pickUniverseByMood(raw: string): { root: string; midi: number; scaleName: string; intervals: number[] } | null {
  if (!raw) return null;
  const rootMatch = raw.match(/\b([a-g])\b/);
  const scaleMatch = /minor|major|dorian|pentatonic/.exec(raw);
  if (rootMatch || scaleMatch) {
    const root = rootMatch?.[1]?.toUpperCase();
    const scaleWord = scaleMatch?.[0] ?? "";
    const scale = /minor/.test(scaleWord) || /pentatonic/.test(scaleWord) && !/major/.test(raw)
      ? "minor pentatonic"
      : /major/.test(scaleWord) || /major/.test(raw)
        ? "major pentatonic"
        : /dorian/.test(raw)
          ? "dorian"
          : "";
    const exact = MUSIC_ROOTS.find(
      (u) => (!root || u.root === root) && (!scale || u.scaleName === scale || (scale === "minor pentatonic" && u.scaleName === "minor pentatonic")),
    );
    if (exact) return exact;
    if (root) {
      const byRoot = MUSIC_ROOTS.find((u) => u.root === root);
      if (byRoot) return byRoot;
    }
  }
  const mood = MUSIC_MOOD_ROOTS.find((m) => m.test.test(raw));
  if (!mood) return null;
  return MUSIC_ROOTS.find((u) => u.root === mood.root && u.scaleName === mood.scale) ?? null;
}

/** Compact synth patch with piano-roll notes for the Sound Corner. */
export function generateMusicPatchContent(args: ArtifactGenerationArgs): MusicPatchContent {
  const seed = args.seed >>> 0;
  const rng = new SeededRng(seed ^ 0xa11ce);
  const avoidTokens = (args.avoidMotifs ?? []).map(normalizeKey).filter(Boolean);
  const avoid = avoidTokens;
  const avoidedInstruments = new Set(
    avoidTokens.filter((token) => token.startsWith("instrument:")).map((token) => token.slice("instrument:".length)),
  );
  const avoidedCombos = new Set(avoidTokens.filter((token) => token.startsWith("combo:")));
  const idea = safeText(args.params?.idea ?? args.params?.name, 36);
  const explicitInstrument = normalizeInstrument(args.params?.instrument);
  let instrument: MusicInstrument | null = explicitInstrument;
  if (!instrument && avoidedInstruments.size > 0) {
    const choices = MUSIC_INSTRUMENTS.filter((name) => !avoidedInstruments.has(name));
    if (choices.length > 0) instrument = rng.pick(choices as MusicInstrument[]);
  }
  // Combine two instruments when the model asks for a different second voice,
  // or let Tik join as follower on the same instrument when it names the companion.
  let second: MusicInstrument | null = null;
  let companionDuet = false;
  if (args.params?.with !== undefined && args.params?.with !== null && safeText(args.params?.with, 40)) {
    const rawWith = safeText(args.params?.with, 40);
    if (isCompanionDuetPartner(rawWith)) companionDuet = true;
    const tokens = rawWith
      .toLowerCase()
      .split(/[\s,+&/]+/)
      .filter(Boolean);
    for (const token of tokens) {
      const candidate = normalizeInstrument(token);
      if (candidate && candidate !== instrument) {
        second = candidate;
        break;
      }
    }
  }
  if (second && !instrument) {
    const choices = MUSIC_INSTRUMENTS.filter((name) => name !== second && !avoidedInstruments.has(name));
    instrument = (choices.length > 0 ? choices : MUSIC_INSTRUMENTS.filter((name) => name !== second))[0] ?? null;
  }
  if (companionDuet && !instrument) {
    const choices = MUSIC_INSTRUMENTS.filter((name) => !avoidedInstruments.has(name));
    instrument = (choices.length > 0 ? choices : MUSIC_INSTRUMENTS)[0] ?? null;
  }
  if (companionDuet && instrument === second) second = null;
  const freshNames = MUSIC_NAME_POOL.filter((name) => !isAvoided(name, avoid));
  const nameFromSeed = rng.pick(freshNames.length > 0 ? freshNames : MUSIC_NAME_POOL);
  const name = idea && !isAvoided(idea, avoid) ? idea : nameFromSeed;
  const defaultTone: MusicTone = {
    wave: rng.pick(["triangle", "sine", "sine", "square"] as const),
    bpm: [68, 92],
    notes: [10, 15],
    filter: [720, 1900],
  };
  const tone = instrument ? MUSIC_TONES[instrument] : defaultTone;
  const bpm = clampBpm(args.params?.bpm ?? args.params?.tempo, rng.int(tone.bpm[0], tone.bpm[1]));
  const wave = tone.wave;
  const filterHz = Math.round(rng.range(tone.filter[0], tone.filter[1]));
  const moodRaw = safeText(args.params?.mood ?? args.params?.key ?? args.params?.scale, 30).toLowerCase();
  const preferred = pickUniverseByMood(moodRaw);
  let universe = preferred ?? undefined;
  if (!universe) {
    const offset = rng.int(0, MUSIC_ROOTS.length - 1);
    const rotated = [...MUSIC_ROOTS.slice(offset), ...MUSIC_ROOTS.slice(0, offset)];
    universe = rotated[0]!;
    if (instrument) {
      universe = rotated.find((u) => !avoidedCombos.has(comboKey(instrument!, u.root, u.scaleName))) ?? universe;
    }
  } else if (instrument && avoidedCombos.has(comboKey(instrument, universe.root, universe.scaleName))) {
    const alternatives = MUSIC_ROOTS.filter((u) => !avoidedCombos.has(comboKey(instrument!, u.root, u.scaleName)));
    universe = alternatives[0] ?? universe;
  }
  const motifDegrees = parseMotifDegrees(args.params?.motif ?? args.params?.notes);
  const notes = buildMusicNotes(rng, universe, tone, {
    motifDegrees,
    velocity: [0.42, 0.82],
    octaveChance: 0.22,
  });
  let layers: MusicPatchContent["layers"];
  let secondFilter: number | null = null;
  const accompanimentInstrument = second ?? (companionDuet ? instrument : null);
  if (accompanimentInstrument) {
    const secondTone = second ? MUSIC_TONES[second] : tone;
    const secondRng = new SeededRng(seed ^ 0x51f1e2);
    secondFilter = second ? Math.round(secondRng.range(secondTone.filter[0], secondTone.filter[1])) : filterHz;
    const secondUniverse = { ...universe };
    const secondNotes = buildMusicNotes(secondRng, secondUniverse, secondTone, {
      noteCount: Math.max(4, Math.round(secondRng.int(secondTone.notes[0], secondTone.notes[1]) * 0.6)),
      stepOffset: accompanimentInstrument === "frame_drum" ? 0 : 2,
      velocity: [0.32, 0.6],
      octaveChance: 0.12,
      octaveDown: accompanimentInstrument === "frame_drum" ? 12 : /handpan|piano|harp/.test(accompanimentInstrument) ? 12 : 0,
      degreeStart: 0,
      slow: true,
      duration: [1.4, 3.2],
    });
    layers = [
      { instrument: instrument ?? accompanimentInstrument, wave, filterHz, notes, role: "lead" },
      {
        instrument: accompanimentInstrument,
        wave: secondTone.wave,
        filterHz: secondFilter,
        notes: secondNotes,
        role: "accompaniment",
      },
    ];
  }
  const leadLabel = instrument ? instrument.replace(/_/g, " ") : "soft synth";
  const secondLabel = second ? second.replace(/_/g, " ") : "";
  const description = companionDuet
    ? `A short duet on ${leadLabel} with Tik joining in ${universe.root} ${universe.scaleName}, ${bpm} bpm, ${wave} lead and ${wave} follower.`
    : second
      ? `A short duet on ${leadLabel} with ${secondLabel} in ${universe.root} ${universe.scaleName}, ${bpm} bpm, ${wave} lead and ${MUSIC_TONES[second].wave} accompaniment.`
      : `A short piece on ${leadLabel} in ${universe.root} ${universe.scaleName}, ${bpm} bpm, ${wave} wave, filtered at ${filterHz} Hz.`;
  return {
    v: 1,
    type: "music_patch",
    name,
    description,
    bpm,
    root: universe.root,
    scale: universe.scaleName,
    wave,
    filterHz,
    notes,
    ...(instrument ? { instrument } : {}),
    ...(second ? { with: second } : {}),
    ...(companionDuet ? { with: "tik" } : {}),
    ...(layers ? { layers } : {}),
  };
}

export function createArtifactDraft(kind: CreativeArtifactKind, args: ArtifactGenerationArgs): ArtifactDraft {
  if (kind === "drawing") {
    const content = generateDrawingContent(args);
    const tool = safeText(args.params?.tool, 20);
    const paper = safeText(args.params?.paper, 20);
    const small = String(args.params?.size ?? "").toLowerCase() === "small";
    const detail = [small ? "klein" : "", tool, paper].filter(Boolean).join(", ");
    return { kind, title: `Schets: ${content.motif}${detail ? ` (${detail})` : ""}`, content: JSON.stringify(content) };
  }
  if (kind === "code") {
    const content = generateCodeContent(args);
    return { kind, title: content.title, content: JSON.stringify(content) };
  }
  const content = generateMusicPatchContent(args);
  return { kind, title: `Sound patch: ${content.name}`, content: JSON.stringify(content) };
}

export function seedForArtifact(parts: Array<string | number>): number {
  return hashSeed(parts.join("|"));
}
