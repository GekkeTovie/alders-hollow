import {
  CANONICAL_LOCATION_IDS,
  CANONICAL_ROOM_IDS,
  EffectModifiersSchema,
  type ActiveEffect,
  type AlchemyRecipe,
  type CanonicalRoomId,
  type EffectModifiers,
  type InventoryItem,
  type ItemAssetStatus,
  type ItemCatalogEntry,
  type ItemCategory,
  type StorageSlot,
  type TrellisAssetJob,
  type TrellisJobStatus,
  type TrellisTargetType,
} from "@alders-hollow/shared";
import type { WorldStore } from "../../contracts";

/** Minimale better-sqlite3-achtige vorm; AppDatabase levert `raw`. */
export interface SqlStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): { changes: number; lastInsertRowid?: number | bigint };
}

export interface SqlDb {
  prepare(sql: string): SqlStatement;
  exec(sql: string): unknown;
}

export type Row = Record<string, unknown>;

/** Geeft de onderliggende SQLite-handle als de store die heeft (AppDatabase); anders null. */
export function rawDb(store: WorldStore): SqlDb | null {
  const raw = (store as unknown as { raw?: unknown }).raw;
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<SqlDb>;
  if (typeof candidate.prepare !== "function" || typeof candidate.exec !== "function") return null;
  return candidate as SqlDb;
}

export function asRow(value: unknown): Row | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Row;
}

export function asRows(values: unknown[]): Row[] {
  const out: Row[] = [];
  for (const value of values) {
    const row = asRow(value);
    if (row) out.push(row);
  }
  return out;
}

export function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : value === null || value === undefined ? fallback : String(value);
}

export function nullableStr(value: unknown): string | null {
  return typeof value === "string" ? value : value === null || value === undefined ? null : String(value);
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || value.trim() === "") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

const LOCATION_ALIASES: Record<string, string> = {
  shrine: "offering_altar",
  payphone: "phone_booth",
  terminal: "terminal_cafe",
  archive: "ruins_archive",
  lookout: "the_edge",
  night_market: "vending_contraption",
  kitchen_garden: "scrap_yard",
  watchtower: "pendulum_chamber",
  dark_grove: "pendulum_chamber",
};

/**
 * Zet een oude of nieuwe locatie-id om naar de canonieke v2.1 Engelse id.
 * Onbekende extra waypoints/locaties blijven hun eigen id houden.
 */
export function canonicalLocationId(id: string): string {
  if ((CANONICAL_LOCATION_IDS as readonly string[]).includes(id)) return id;
  return LOCATION_ALIASES[id] ?? id;
}

const ROOM_ALIASES: Record<string, CanonicalRoomId> = {
  roost: "roost",
  atelier: "atelier",
  terminal: "terminal_cafe",
  terminal_cafe: "terminal_cafe",
  sound_corner: "sound_corner",
  pendulum_chamber: "pendulum_chamber",
  dark_grove: "pendulum_chamber",
  museum_newsstand: "museum_newsstand",
  watchtower: "pendulum_chamber",
  ruins_archive: "ruins_archive",
  archive: "ruins_archive",
};

/** Zet een gebouw-/kamer-id om naar de canonieke kamer-id, of null als die niet bestaat. */
export function canonicalRoomId(id: string | null | undefined): CanonicalRoomId | null {
  if (!id) return null;
  if ((CANONICAL_ROOM_IDS as readonly string[]).includes(id)) return id as CanonicalRoomId;
  return ROOM_ALIASES[id] ?? null;
}

export function isCanonicalLocationId(id: string): boolean {
  return (CANONICAL_LOCATION_IDS as readonly string[]).includes(id);
}

/* --------------------------------- Mappers -------------------------------- */

export function parseEffectModifiers(value: unknown): EffectModifiers {
  const parsed = EffectModifiersSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

export function mapCatalogRow(row: Row): ItemCatalogEntry {
  const tagsRaw = parseJson<unknown>(row.alchemy_tags_json, []);
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.filter((tag): tag is string => typeof tag === "string" && tag.length > 0).slice(0, 12)
    : [];
  const effectsRaw = parseJson<unknown>(row.effects_json, {});
  const effects = parseEffectModifiers(effectsRaw);
  const slug = str(row.slug);
  const createdAt = str(row.created_at) || new Date(0).toISOString();
  return {
    slug,
    name: str(row.name) || slug,
    category: (str(row.category, "ingredient") as ItemCategory) || "ingredient",
    description: str(row.description),
    alchemy_tags: tags,
    effects,
    is_custom_invented: num(row.is_custom_invented) === 1,
    invented_by: nullableStr(row.invented_by),
    trellis_prompt: nullableStr(row.trellis_prompt),
    model_glb_url: nullableStr(row.model_glb_url),
    photo_url: nullableStr(row.photo_url),
    asset_status: (str(row.asset_status, "placeholder") as ItemAssetStatus) || "placeholder",
    created_day: Math.max(1, Math.floor(num(row.created_day, 1))),
    created_at: createdAt,
    item_kind: str(row.item_kind, "misc") || "misc",
    stats: parseJson<Record<string, number>>(row.stats_json, {}),
    enchant_slots: Math.max(0, Math.floor(num(row.enchant_slots, 0))),
    base_value: Math.max(0, Math.floor(num(row.base_value, 1))),
    rarity: (["common", "uncommon", "rare"].includes(str(row.rarity)) ? str(row.rarity) : "common") as
      | "common"
      | "uncommon"
      | "rare",
  };
}

export function mapActiveEffectRow(row: Row): ActiveEffect {
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    effect_key: str(row.effect_key, "effect"),
    source_item_slug: nullableStr(row.source_item_slug),
    label: str(row.label, "Active effect"),
    modifiers: parseEffectModifiers(parseJson<unknown>(row.modifiers_json, {})),
    visual_fx: nullableStr(row.visual_fx),
    started_at: str(row.started_at) || new Date(0).toISOString(),
    expires_at: str(row.expires_at) || new Date(0).toISOString(),
  };
}

export function mapInventoryRow(row: Row, item: ItemCatalogEntry): InventoryItem {
  const posRaw = parseJson<unknown>(row.placed_pos_json, null);
  let placedPos: { x: number; y: number; z: number } | null = null;
  if (posRaw && typeof posRaw === "object" && !Array.isArray(posRaw)) {
    const p = posRaw as { x?: unknown; y?: unknown; z?: unknown };
    if (Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)) && Number.isFinite(Number(p.z))) {
      placedPos = { x: Number(p.x), y: Number(p.y), z: Number(p.z) };
    }
  }
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    item_slug: item.slug,
    quantity: Math.max(0, Math.floor(num(row.quantity, 0))),
    storage_slot: (str(row.storage_slot, "satchel") as StorageSlot) || "satchel",
    placed_pos: placedPos,
    source: str(row.source, "scavenged") as InventoryItem["source"],
    source_note: nullableStr(row.source_note),
    acquired_day: Math.max(1, Math.floor(num(row.acquired_day, 1))),
    updated_at: str(row.updated_at) || item.created_at,
    item,
    quality: (["poor", "common", "fine", "masterwork"].includes(str(row.quality, "common"))
      ? str(row.quality, "common")
      : "common") as "poor" | "common" | "fine" | "masterwork",
    durability: row.durability === null || row.durability === undefined ? null : Math.max(0, Math.floor(num(row.durability, 0))),
    enchantments: parseJson<Array<Record<string, unknown>>>(row.enchantments_json, []),
    equipped_slot: nullableStr(row.equipped_slot) as InventoryItem["equipped_slot"],
  };
}

export function mapRecipeRow(row: Row, item: ItemCatalogEntry): AlchemyRecipe {
  const ingRaw = parseJson<unknown>(row.ingredients_json, []);
  const ingredients = Array.isArray(ingRaw)
    ? ingRaw.filter((v): v is string => typeof v === "string")
    : [];
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    ingredients: ingredients.length >= 2 ? ingredients.slice(0, 3) : [item.slug, item.slug],
    station: (str(row.station, "atelier") as AlchemyRecipe["station"]) || "atelier",
    result_item_slug: item.slug,
    discovery_note: str(row.discovery_note),
    times_crafted: Math.max(0, Math.floor(num(row.times_crafted, 0))),
    discovered_day: Math.max(1, Math.floor(num(row.discovered_day, 1))),
    result_item: item,
    last_crafted_day: row.last_crafted_day === null || row.last_crafted_day === undefined ? null : Math.max(1, Math.floor(num(row.last_crafted_day, 1))),
    is_favorite: num(row.is_favorite, 0) === 1,
    recipe_kind: (str(row.recipe_kind, "brew") as "brew" | "smith" | "rune") || "brew",
  };
}

export function mapTrellisJobRow(row: Row): TrellisAssetJob {
  const briefRaw = parseJson<unknown>(row.brief_json, null);
  const brief =
    briefRaw && typeof briefRaw === "object" && !Array.isArray(briefRaw) && typeof (briefRaw as { slug?: unknown }).slug === "string"
      ? (briefRaw as TrellisAssetJob["brief"])
      : null;
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    target_type: (str(row.target_type, "item") as TrellisTargetType) || "item",
    target_slug: str(row.target_slug),
    prompt: str(row.prompt),
    brief,
    status: (str(row.status, "queued") as TrellisJobStatus) || "queued",
    attempts: Math.max(0, Math.floor(num(row.attempts, 0))),
    max_attempts: Math.max(1, Math.floor(num(row.max_attempts, 3))),
    claimed_by: nullableStr(row.claimed_by),
    glb_path: nullableStr(row.glb_path),
    photo_path: nullableStr(row.photo_path),
    error_msg: nullableStr(row.error_msg),
    created_at: str(row.created_at) || new Date(0).toISOString(),
    completed_at: nullableStr(row.completed_at),
  };
}
