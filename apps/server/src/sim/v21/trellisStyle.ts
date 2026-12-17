import fs from "node:fs";
import path from "node:path";
import type { ItemCatalogEntry, TrellisItemBrief } from "@alders-hollow/shared";

/**
 * Single source of truth for the TRELLIS.2 item style (docs/trellis-style-guide.md).
 * The same JSON file is read by the Python item-forge worker, so server prompts
 * and worker pipelines always use the same palette, suffix, negative prompt and
 * seed approach as the 35-asset and interior batches.
 */

export const TRELLIS_STYLE_FILE = path.join("config", "trellis-style.json");

export interface TrellisStyleMaterialRule {
  match: string[];
  materials: string[];
}

export interface TrellisStyleConfig {
  version: number;
  style_id: string;
  palette: Record<string, string>;
  style_suffix: string;
  negative_prompt: string;
  prompt_template: string;
  targets: Record<
    "item" | "prop" | "building",
    { size_class: string; max_dim_m: number; triangle_budget: number; texture_size: number }
  >;
  seed: { strategy: "fixed" | "hash"; image: number; mesh: number };
  orientation: { up: string; front: string; origin: string; units: string };
  retry: { max_attempts: number };
  materials: { default: string[]; rules: TrellisStyleMaterialRule[] };
}

/** Fallback equal to apps/server/config/trellis-style.json when the file is absent (bundled build). */
export const FALLBACK_TRELLIS_STYLE: TrellisStyleConfig = {
  version: 1,
  style_id: "alders-hollow-handpainted-v1",
  palette: {
    night_sky: "#0E131F",
    dusk_black: "#0E0B08",
    lantern_glow: "#FFB84C",
    copper: "#C1762F",
    cool_cyan: "#38BDF8",
    violet: "#A78BFA",
    ground: "#1E242B",
    path: "#353B45",
    dusk_sky: "#2B2438",
  },
  style_suffix:
    "single isolated object, centered, full object in frame, plain light grey studio background, soft even studio lighting, low-poly stylized hand-painted 3d model prop, soft matte finish, muted dusk palette of dark teal, slate blue, warm brown and moss green with warm copper (FFB84C) accents, no text, no letters, no logo, no watermark, product photo",
  negative_prompt:
    "multiple objects, several objects, two objects, grid of objects, collection, set of objects, sprite sheet, asset sheet, character sheet, pattern, repeating pattern, tile pattern, multiple views, arrangement, knolling, text, letters, watermark, logo, blurry, low quality, cropped, cut off, busy background, cluttered scene, people, photorealistic, glossy, neon colors, saturated rainbow colors",
  prompt_template:
    "Low-poly stylized hand-painted game prop of {name} ({category}): {description}. Made of {materials}. {size_class}. Palette: deep night blue #0E131F, warm dusk black #0E0B08, lantern copper #FFB84C and #C1762F, with small cool cyan #38BDF8 or violet #A78BFA highlights. Matte finish, clear readable silhouette, hand-painted look that matches a nocturnal village world, no text, no letters, no logo.",
  targets: {
    item: {
      size_class: "small hand-held item about 0.15 to 0.24 m tall",
      max_dim_m: 0.24,
      triangle_budget: 2200,
      texture_size: 512,
    },
    prop: {
      size_class: "small world prop about 0.3 to 1.2 m tall",
      max_dim_m: 1.2,
      triangle_budget: 3000,
      texture_size: 512,
    },
    building: {
      size_class: "large building or landmark up to 3 m tall",
      max_dim_m: 3.0,
      triangle_budget: 4000,
      texture_size: 512,
    },
  },
  seed: { strategy: "fixed", image: 12345, mesh: 12345 },
  orientation: { up: "y", front: "-z", origin: "ground-center", units: "meters" },
  retry: { max_attempts: 3 },
  materials: {
    default: ["dark wood", "aged brass", "matte glass"],
    rules: [],
  },
};

let cachedStyle: TrellisStyleConfig | null = null;

function styleFileCandidates(rootDir?: string): string[] {
  const out: string[] = [];
  if (process.env.TRELLIS_STYLE_FILE) out.push(process.env.TRELLIS_STYLE_FILE);
  if (rootDir) out.push(path.join(rootDir, TRELLIS_STYLE_FILE));
  out.push(path.resolve(process.cwd(), "config", "trellis-style.json"));
  out.push(path.resolve(process.cwd(), "apps", "server", "config", "trellis-style.json"));
  return out;
}

export function loadTrellisStyle(rootDir?: string): TrellisStyleConfig {
  if (cachedStyle) return cachedStyle;
  for (const candidate of styleFileCandidates(rootDir)) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = JSON.parse(fs.readFileSync(candidate, "utf8")) as Partial<TrellisStyleConfig>;
      if (!raw.prompt_template || !raw.style_suffix || !raw.negative_prompt || !raw.targets?.item) continue;
      cachedStyle = {
        ...FALLBACK_TRELLIS_STYLE,
        ...raw,
        palette: { ...FALLBACK_TRELLIS_STYLE.palette, ...(raw.palette ?? {}) },
        targets: { ...FALLBACK_TRELLIS_STYLE.targets, ...(raw.targets ?? {}) },
        seed: { ...FALLBACK_TRELLIS_STYLE.seed, ...(raw.seed ?? {}) },
        retry: { ...FALLBACK_TRELLIS_STYLE.retry, ...(raw.retry ?? {}) },
        materials: { ...FALLBACK_TRELLIS_STYLE.materials, ...(raw.materials ?? {}) },
      } as TrellisStyleConfig;
      return cachedStyle;
    } catch {
      // try the next candidate
    }
  }
  cachedStyle = FALLBACK_TRELLIS_STYLE;
  return cachedStyle;
}

export function resetTrellisStyleCache(): void {
  cachedStyle = null;
}

/** Pick 1-3 materials from the item text/tags using the style guide rules. */
export function materialsForItem(
  item: Pick<ItemCatalogEntry, "name" | "category" | "description" | "alchemy_tags" | "trellis_prompt">,
  style: TrellisStyleConfig = loadTrellisStyle(),
): string[] {
  const haystack = [item.name, item.category, item.description, item.trellis_prompt ?? "", ...item.alchemy_tags]
    .join(" ")
    .toLowerCase();
  const out: string[] = [];
  for (const rule of style.materials.rules) {
    if (!rule.match.some((word) => haystack.includes(word.toLowerCase()))) continue;
    for (const material of rule.materials) {
      if (!out.includes(material)) out.push(material);
    }
    if (out.length >= 3) break;
  }
  if (out.length === 0) out.push(...style.materials.default);
  return out.slice(0, 3);
}

/** Max attempts for a job; at least 1. */
export function trellisMaxAttempts(style: TrellisStyleConfig = loadTrellisStyle()): number {
  return Math.max(1, Math.min(10, Math.floor(style.retry?.max_attempts ?? 3)));
}

export function buildTrellisItemPrompt(
  item: Pick<ItemCatalogEntry, "slug" | "name" | "category" | "description" | "alchemy_tags" | "trellis_prompt">,
  style: TrellisStyleConfig = loadTrellisStyle(),
): string {
  const materials = materialsForItem(item, style);
  const template = style.prompt_template;
  const description = (item.description || item.name).replace(/\s+/g, " ").trim().slice(0, 320);
  const rendered = template
    .replace(/\{name\}/g, item.name.slice(0, 80))
    .replace(/\{slug\}/g, item.slug)
    .replace(/\{category\}/g, item.category)
    .replace(/\{description\}/g, description)
    .replace(/\{materials\}/g, materials.join(", "))
    .replace(/\{size_class\}/g, style.targets.item.size_class)
    .replace(/\{style_id\}/g, style.style_id);
  return rendered.replace(/\s+/g, " ").trim().slice(0, 1000);
}

/** Build the structured brief stored on the job and sent to the worker. */
export function buildTrellisItemBrief(
  item: Pick<ItemCatalogEntry, "slug" | "name" | "category" | "description" | "alchemy_tags" | "trellis_prompt">,
  style: TrellisStyleConfig = loadTrellisStyle(),
): TrellisItemBrief {
  const materials = materialsForItem(item, style);
  const prompt = buildTrellisItemPrompt(item, style);
  return {
    slug: item.slug,
    name: item.name.slice(0, 120),
    description: item.description.slice(0, 1000),
    category: item.category,
    materials,
    size: {
      size_class: style.targets.item.size_class,
      max_dim_m: style.targets.item.max_dim_m,
      triangle_budget: style.targets.item.triangle_budget,
      texture_size: style.targets.item.texture_size,
    },
    style: {
      style_id: style.style_id,
      style_version: style.version,
      palette: { ...style.palette },
    },
    prompt,
    negative_prompt: style.negative_prompt,
    seed: Math.max(1, Math.floor(style.seed.image)),
  };
}
