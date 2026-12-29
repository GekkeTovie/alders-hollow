import fs from "node:fs";
import path from "node:path";
import {
  ItemSlugSchema,
  type ActiveEffect,
  type AlchemyRecipe,
  type AlchemyQuality,
  resolveAlchemyBrew,
  resolveSmithAttempt,
  durabilityFor,
  repairDurability,
  qualityScaledStats,
  smithXpForQuality,
  equipSlotForKind,
  enchantSlotsFor,
  type SmithRecipeDef,
  type SmithQuality,
  type RuneRecipeDef,
  type RuneSlug,
  type EnchantmentSlot,
  type EnchantOutcome,
  type TransferOutcome,
  resolveEnchant,
  resolveDisenchant,
  resolveTransfer,
  parseEnchantments,
  activeRuneEffects,
  maxEnchantSlotsFor,
  runeCraftMinLevel,
  type CraftingStation,
  type EffectModifiers,
  type InventoryItem,
  type InventorySource,
  type ItemCatalogEntry,
  type ItemCategory,
  type StorageSlot,
  type TrellisAssetJob,
} from "@alders-hollow/shared";
import type { CraftingLimits, CraftingLimitsStatus, WorldStore } from "../../contracts";
import { stableHash } from "../NeedsSystem";
import {
  asRow,
  asRows,
  mapActiveEffectRow,
  mapCatalogRow,
  mapInventoryRow,
  mapRecipeRow,
  mapTrellisJobRow,
  num,
  parseJson,
  rawDb,
  str,
  type Row,
  type SqlDb,
} from "./db";
import { SEED_BASE_VALUES, SEED_ITEMS, seedItemKind } from "./seedCatalog";
import { buildTrellisItemBrief, trellisMaxAttempts } from "./trellisStyle";

export interface InventoryEngineOptions {
  publicWebDir?: string;
  now?: () => string;
  /** Daily and stock limits for items Alder creates (from character-core.json). */
  limits?: CraftingLimits;
  /** Fase 3 smithing recipes from apps/server/config/crafting.json. */
  recipes?: SmithRecipeDef[];
  /** Fase 4 rune recipes from apps/server/config/runes.json. */
  runes?: RuneRecipeDef[];
  /** Display-station capacities and world-ground expansion. */
  space?: import("./WorldSpaceManager").WorldSpaceManager;}

export type CraftingKind = "brew" | "craft";

const DEFAULT_CRAFTING_LIMITS: CraftingLimits = {
  max_new_items_per_day: 6,
  max_brewed_per_day: 3,
  max_crafted_per_day: 4,
  max_total_items: 24,
  messages: {
    daily_new: "I have made enough new things today; the rest can wait for tomorrow.",
    daily_brew: "I have brewed enough new potions today; the kettle can rest until tomorrow.",
    daily_craft: "I have crafted enough new things today; the workbench can rest until tomorrow.",
    stock_full: "My satchel and shelves are full; I will not make another thing for now.",
    stock_full_gather: "My satchel and shelves are full; I cannot carry another thing tonight.",
  },
};

export interface AddItemInput {
  slug: string;
  quantity?: number;
  storage_slot?: StorageSlot;
  source: InventorySource;
  source_note?: string | null;
  placed_pos?: { x: number; y: number; z: number } | null;
  day: number;
  nowIso?: string;
  enqueueAsset?: boolean;
  quality?: AlchemyQuality;
  durability?: number | null;
  enchantments?: Array<Record<string, unknown>>;
  equipped_slot?: "weapon" | "armor" | "tool" | null;
}

export interface BrewResult {
  recipe: AlchemyRecipe | null;
  catalog_item: ItemCatalogEntry | null;
  inventory_item: InventoryItem | null;
  newly_discovered: boolean;
  consumed: string[];
  name: string;
  success: boolean;
  quality: AlchemyQuality;
  miss_slug: string | null;
  byproduct_slug: string | null;
  output_kind: "potion" | "miss" | "byproduct";
  effect_key: string;
  duration_minutes: number;
}

export interface SmithResult {
  recipe: SmithRecipeDef;
  success: boolean;
  item_exists: boolean;
  downgraded: boolean;
  failure_kind: "bent_scrap" | "quality_drop" | "lost_materials" | null;
  output_slug: string | null;
  byproduct_slug: string | null;
  quality: SmithQuality;
  durability: number;
  max_durability: number;
  stats: Record<string, number>;
  enchant_slots: number;
  name: string;
  inventory_item: InventoryItem | null;
  byproduct_item: InventoryItem | null;
  consumed: string[];
  refunded: Array<{ slug: string; qty: number }>;
  xp: number;
}

export interface RepairResult {
  item_slug: string;
  name: string;
  material_slug: string;
  durability_before: number;
  durability_after: number;
  max_durability: number;
}

export interface InventorySnapshot {
  satchel: InventoryItem[];
  roost_shelf: InventoryItem[];
  atelier_bench: InventoryItem[];
  world_placed: InventoryItem[];
  active_effects: ActiveEffect[];
  recipes: AlchemyRecipe[];
  known_recipes_count: number;
  catalog: ItemCatalogEntry[];
}

const STATION_NAMES: Record<CraftingStation, string> = {
  atelier: "Alchemy Atelier",
  sound_corner: "Sound Corner",
  terminal_cafe: "The Old Terminal",
  roost: "The Roost",
};

const NEED_KEYS_V21 = ["rest", "curiosity", "social", "expression", "quiet"] as const;
const MAX_EFFECT_DEPTH = 1;

function clampNum(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function canonicalIngredients(ingredients: string[]): string[] {
  return [...ingredients].sort();
}

function parseJsonSafe(value: unknown): unknown {
  if (typeof value !== "string" || value.trim() === "") return [];
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return [];
  }
}

function repairMaterialFor(slug: string, kind: string): string | null {
  if (slug.startsWith("copper")) return "copper_ingot";
  if (slug.startsWith("iron")) return "iron_ingot";
  if (slug.startsWith("bronze")) return "bronze_ingot";
  if (slug.includes("leather") || kind === "armor") return "leather";
  if (kind === "tool" || kind === "weapon") return "wood";
  return null;
}

function ingredientKey(ingredients: string[]): string {
  return canonicalIngredients(ingredients).join("|");
}

function slugPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 18);
}

function uniqueStrings(values: string[], max = 12): string[] {
  const out: string[] = [];
  for (const value of values) {
    const clean = value.trim().slice(0, 40);
    if (!clean || out.includes(clean)) continue;
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/** Kiest een passende 3D aura/particle-key voor een item of effect. */
export function visualFxForItem(item: ItemCatalogEntry): string {
  const tags = new Set(item.alchemy_tags.map((tag) => tag.toLowerCase()));
  const name = item.name.toLowerCase();
  if (tags.has("soot_puff") || tags.has("backfire") || tags.has("soot")) return "soot_cloud";
  if (tags.has("hiccup") || tags.has("fizz")) return "hiccup_mist";
  if (tags.has("sleep") || tags.has("sleepy") || name.includes("sleep") || name.includes("dream")) return "sleepy_steam";
  if (item.category === "potion_concoction" || item.category === "food_drink") {
    return tags.has("warm") || tags.has("tea") || tags.has("calm") ? "warm_amber_motes" : "sparkle";
  }
  if (item.effects.mood_delta || item.effects.need_deltas) return "warm_amber_motes";
  return "none";
}

/**
 * SQLite-backed v2.1 inventory, emergent alchemy, active effects and TRELLIS job
 * queue. Uses the additive Phase 0 tables through AppDatabase.raw; on a store
 * without raw SQL (some unit-test doubles) it degrades to a no-op.
 */
export class InventoryEngine {
  private readonly db: SqlDb | null;
  private readonly store: WorldStore;
  private readonly options: InventoryEngineOptions;
  private seeded = false;

  constructor(store: WorldStore, options: InventoryEngineOptions = {}) {
    this.store = store;
    this.db = rawDb(store);
    this.options = options;
  }

  get available(): boolean {
    return this.db !== null;
  }

  private nowIso(explicit?: string): string {
    if (explicit && explicit.trim()) return explicit;
    if (this.options.now) return this.options.now();
    return new Date().toISOString();
  }

  /* --------------------------- crafting limits ----------------------------- */

  private limits(): CraftingLimits {
    const raw = this.options.limits;
    if (!raw) return DEFAULT_CRAFTING_LIMITS;
    return {
      max_new_items_per_day: Math.max(1, Math.floor(raw.max_new_items_per_day)),
      max_brewed_per_day: Math.max(1, Math.floor(raw.max_brewed_per_day)),
      max_crafted_per_day: Math.max(1, Math.floor(raw.max_crafted_per_day)),
      max_total_items: Math.max(1, Math.floor(raw.max_total_items)),
      messages: { ...DEFAULT_CRAFTING_LIMITS.messages, ...(raw.messages ?? {}) },
    };
  }

  private limitMessage(key: string): string {
    return this.limits().messages[key] ?? DEFAULT_CRAFTING_LIMITS.messages[key] ?? "That is enough for today.";
  }

  private counterKey(day: number): string {
    return `craft_limits:${Math.max(1, Math.floor(Number.isFinite(day) ? day : 1))}`;
  }

  private readCounters(day: number): { brewed: number; crafted: number } {
    try {
      const raw = this.store.getKv(this.counterKey(day));
      if (!raw) return { brewed: 0, crafted: 0 };
      const parsed = JSON.parse(raw) as { brewed?: unknown; crafted?: unknown };
      const brewed = Number(parsed.brewed);
      const crafted = Number(parsed.crafted);
      return {
        brewed: Number.isFinite(brewed) && brewed > 0 ? Math.floor(brewed) : 0,
        crafted: Number.isFinite(crafted) && crafted > 0 ? Math.floor(crafted) : 0,
      };
    } catch {
      return { brewed: 0, crafted: 0 };
    }
  }

  private incrementCounter(day: number, kind: CraftingKind): void {
    const counters = this.readCounters(day);
    if (kind === "brew") counters.brewed += 1;
    else counters.crafted += 1;
    try {
      this.store.setKv(this.counterKey(day), JSON.stringify(counters));
    } catch {
      // A missing kv store must never lose a crafted item.
    }
  }

  /** Total quantity currently held across satchel, shelves, bench and world. */
  getTotalItemCount(): number {
    if (!this.db) return 0;
    const row = asRow(this.db.prepare("SELECT COALESCE(SUM(quantity), 0) AS total FROM inventory_items WHERE quantity > 0").get());
    return Math.max(0, Math.floor(num(row?.total, 0)));
  }

  private evaluateLimits(day: number, kind: CraftingKind | null): CraftingLimitsStatus {
    const limits = this.limits();
    const counters = this.readCounters(day);
    const newToday = counters.brewed + counters.crafted;
    const totalItems = this.getTotalItemCount();
    let code: CraftingLimitsStatus["limit_code"] = null;
    let message: string | null = null;
    if (totalItems >= limits.max_total_items) {
      code = "stock_full";
      message = this.limitMessage("stock_full");
    } else if (kind === "brew" && counters.brewed >= limits.max_brewed_per_day) {
      code = "daily_brew";
      message = this.limitMessage("daily_brew");
    } else if (kind === "craft" && counters.crafted >= limits.max_crafted_per_day) {
      code = "daily_craft";
      message = this.limitMessage("daily_craft");
    } else if (newToday >= limits.max_new_items_per_day) {
      code = "daily_new";
      message = this.limitMessage("daily_new");
    }
    const brewBlocked = code !== null && (code !== "daily_craft" || kind === null);
    const craftBlocked = code !== null && (code !== "daily_brew" || kind === null);
    return {
      brewed_today: counters.brewed,
      crafted_today: counters.crafted,
      new_items_today: newToday,
      total_items: totalItems,
      max_new_items_per_day: limits.max_new_items_per_day,
      max_brewed_per_day: limits.max_brewed_per_day,
      max_crafted_per_day: limits.max_crafted_per_day,
      max_total_items: limits.max_total_items,
      room_new_today: Math.max(0, limits.max_new_items_per_day - newToday),
      room_stock: Math.max(0, limits.max_total_items - totalItems),
      can_brew: kind === "brew" ? code === null : !brewBlocked,
      can_craft: kind === "craft" ? code === null : !craftBlocked,
      limit_code: code,
      message,
    };
  }

  /** Current daily/stock room for Alder's creations (persisted across restarts in kv). */
  getCraftingLimits(day: number): CraftingLimitsStatus {
    const brew = this.evaluateLimits(day, "brew");
    const craft = this.evaluateLimits(day, "craft");
    return {
      ...brew,
      can_brew: brew.limit_code === null,
      can_craft: craft.limit_code === null,
      limit_code: brew.limit_code ?? craft.limit_code,
      message: brew.message ?? craft.message,
    };
  }

  /** Check whether one more item of this kind may be created on this world day. */
  checkCraftLimit(kind: CraftingKind, day: number): CraftingLimitsStatus {
    return this.evaluateLimits(day, kind);
  }

  /* ------------------------------ catalog ---------------------------------- */

  ensureSeedCatalog(day = 1, nowIso?: string): void {
    if (!this.db) return;
    this.ensureCraftRecipesTable();
    if (this.seeded) return;
    const now = this.nowIso(nowIso);
    const createdAt = now;
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO item_catalog
        (slug, name, category, description, alchemy_tags_json, effects_json,
         is_custom_invented, invented_by, trellis_prompt, model_glb_url, photo_url,
         asset_status, created_day, created_at,
         item_kind, stats_json, enchant_slots, base_value, rarity)
       VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, NULL, NULL, 'placeholder', ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const item of SEED_ITEMS) {
      insert.run(
        item.slug,
        item.name,
        item.category,
        item.description,
        JSON.stringify(item.alchemy_tags),
        JSON.stringify(item.effects),
        item.trellis_prompt,
        Math.max(1, Math.floor(day)),
        createdAt,
        seedItemKind(item),
        JSON.stringify(item.stats ?? {}),
        Math.max(0, Math.floor(item.enchant_slots ?? 0)),
        Math.max(0, Math.floor(item.base_value ?? SEED_BASE_VALUES[item.slug] ?? 1)),
        item.rarity ?? "common",
      );
    }
    this.syncPrebuiltItemAssets();
    this.seeded = true;
  }

  /**
   * Items with an existing item-forge GLB + preview under public/ are real assets,
   * not placeholders. Mark them ready so a visitor gift (e.g. parchment_paper)
   * works immediately as a forged catalog item without queueing a duplicate job.
   */
  private syncPrebuiltItemAssets(): void {
    if (!this.db) return;
    const publicDir = this.options.publicWebDir;
    if (!publicDir) return;
    const update = this.db.prepare(
      "UPDATE item_catalog SET asset_status = 'ready', model_glb_url = ?, photo_url = ? WHERE slug = ? AND asset_status != 'ready'",
    );
    for (const item of SEED_ITEMS) {
      const slug = item.slug.replace(/[^a-z0-9_-]/gi, "_");
      const glbPath = path.join(publicDir, "models", "items", `${slug}.glb`);
      if (!fs.existsSync(glbPath)) continue;
      const webp = path.join(publicDir, "images", "items", `${slug}.webp`);
      const png = path.join(publicDir, "images", "items", `${slug}.png`);
      const photoPath = fs.existsSync(webp) ? webp : fs.existsSync(png) ? png : null;
      if (!photoPath) continue;
      update.run(`/models/items/${slug}.glb`, `/images/items/${path.basename(photoPath)}`, item.slug);
      this.db
        .prepare(
          "UPDATE trellis_asset_jobs SET status = 'completed', claimed_by = COALESCE(claimed_by, 'prebuilt'), glb_path = ?, photo_path = ?, error_msg = NULL, completed_at = COALESCE(completed_at, ?) WHERE target_type = 'item' AND target_slug = ? AND status NOT IN ('completed')",
        )
        .run(`/models/items/${slug}.glb`, `/images/items/${path.basename(photoPath)}`, this.nowIso(), item.slug);
    }
  }

  /** Only advertise asset files that really exist under the public web dir. */
  private withExistingAssets(item: ItemCatalogEntry): ItemCatalogEntry {
    const publicDir = this.options.publicWebDir;
    if (!publicDir) return item;
    const root = path.resolve(publicDir);
    const exists = (url: string | null): boolean => {
      if (!url) return false;
      const abs = path.resolve(root, url.replace(/^\/+/, ""));
      return abs.startsWith(root + path.sep) && fs.existsSync(abs);
    };
    const modelOk = exists(item.model_glb_url);
    const photoOk = exists(item.photo_url);
    return {
      ...item,
      model_glb_url: modelOk ? item.model_glb_url : null,
      photo_url: photoOk ? item.photo_url : null,
      asset_status: modelOk ? item.asset_status : item.asset_status === "ready" ? "placeholder" : item.asset_status,
    };
  }

  private rowToCatalog(row: Row | null): ItemCatalogEntry | null {
    if (!row) return null;
    return this.withExistingAssets(mapCatalogRow(row));
  }

  getCatalogItem(slug: string): ItemCatalogEntry | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM item_catalog WHERE slug = ?").get(slug));
    return this.rowToCatalog(row);
  }

  listCatalog(): ItemCatalogEntry[] {
    if (!this.db) return [];
    this.ensureSeedCatalog();
    const rows = asRows(this.db.prepare("SELECT * FROM item_catalog ORDER BY category, name COLLATE NOCASE").all());
    return rows.map((row) => this.rowToCatalog(row)).filter((item): item is ItemCatalogEntry => item !== null);
  }

  private insertCatalogItem(input: {
    slug: string;
    name: string;
    category: ItemCategory;
    description: string;
    alchemy_tags: string[];
    effects: EffectModifiers;
    is_custom_invented: boolean;
    invented_by: string | null;
    trellis_prompt: string;
    day: number;
    nowIso: string;
    item_kind?: string;
    base_value?: number;
    rarity?: "common" | "uncommon" | "rare";
    enchant_slots?: number;
    stats?: Record<string, number>;
  }): ItemCatalogEntry | null {
    if (!this.db) return null;
    this.db
      .prepare(
        `INSERT OR IGNORE INTO item_catalog
          (slug, name, category, description, alchemy_tags_json, effects_json,
           is_custom_invented, invented_by, trellis_prompt, model_glb_url, photo_url,
           asset_status, created_day, created_at,
           item_kind, stats_json, enchant_slots, base_value, rarity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'placeholder', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.slug,
        input.name.slice(0, 120),
        input.category,
        input.description.slice(0, 1000),
        JSON.stringify(uniqueStrings(input.alchemy_tags)),
        JSON.stringify(input.effects),
        input.is_custom_invented ? 1 : 0,
        input.invented_by,
        input.trellis_prompt.slice(0, 1000),
        Math.max(1, Math.floor(input.day)),
        input.nowIso,
        input.item_kind ?? (input.category === "ingredient" || input.category === "food_drink" ? "material" : input.category === "potion_concoction" ? "potion" : "misc"),
        JSON.stringify(input.stats ?? {}),
        Math.max(0, Math.floor(input.enchant_slots ?? 0)),
        Math.max(0, Math.floor(input.base_value ?? 1)),
        input.rarity ?? "common",
      );
    const inserted = this.getCatalogItem(input.slug);
    // Every new catalog item (emergent brew/craft/maker item) queues its TRELLIS asset job directly.
    if (inserted) this.ensureTrellisJob(input.slug, input.day, input.nowIso);
    return inserted;
  }

  /* ----------------------------- inventory --------------------------------- */

  private inventoryRowById(id: number): InventoryItem | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM inventory_items WHERE id = ?").get(id));
    if (!row) return null;
    const item = this.getCatalogItem(str(row.item_slug));
    if (!item) return null;
    return mapInventoryRow(row, item);
  }

  private inventoryRowsFor(slug: string, slot: StorageSlot): Row[] {
    if (!this.db) return [];
    return asRows(
      this.db
        .prepare("SELECT * FROM inventory_items WHERE item_slug = ? AND storage_slot = ? ORDER BY id ASC")
        .all(slug, slot),
    );
  }

  getQuantity(slug: string, slot: StorageSlot = "satchel"): number {
    if (!this.db) return 0;
    const rows = this.inventoryRowsFor(slug, slot);
    return rows.reduce((sum, row) => sum + num(row.quantity), 0);
  }

  addItem(input: AddItemInput): InventoryItem | null {
    if (!this.db) return null;
    const parsedSlug = ItemSlugSchema.safeParse(input.slug);
    if (!parsedSlug.success) return null;
    const slug = parsedSlug.data;
    const now = this.nowIso(input.nowIso);
    this.ensureSeedCatalog(input.day, now);
    const catalog = this.getCatalogItem(slug);
    if (!catalog) return null;
    const qty = Math.max(1, Math.floor(input.quantity ?? 1));
    const slot: StorageSlot = input.storage_slot ?? "satchel";
    const placedJson =
      slot === "world_placed" && input.placed_pos
        ? JSON.stringify(input.placed_pos)
        : slot === "world_placed"
          ? JSON.stringify({ x: 0, y: 0, z: 0 })
          : null;

    const existingRows = this.inventoryRowsFor(slug, slot);
    let target: Row | undefined;
    if (slot === "world_placed") {
      target = existingRows.find((row) => str(row.placed_pos_json) === placedJson);
    } else {
      target = existingRows[0];
    }

    let rowId: number;
    if (target) {
      rowId = Math.floor(num(target.id));
      this.db
        .prepare(
          "UPDATE inventory_items SET quantity = quantity + ?, updated_at = ?, quality = CASE WHEN ? != 'common' THEN ? ELSE quality END WHERE id = ?",
        )
        .run(qty, now, input.quality ?? "common", input.quality ?? "common", rowId);
      if (input.source_note) {
        this.db
          .prepare(
            "UPDATE inventory_items SET source_note = ? WHERE id = ? AND (source_note IS NULL OR source_note = '')",
          )
          .run(input.source_note.slice(0, 240), rowId);
      }
    } else {
      const result = this.db
        .prepare(
          `INSERT INTO inventory_items
            (item_slug, quantity, storage_slot, placed_pos_json, source, source_note, acquired_day, updated_at,
             quality, durability, enchantments_json, equipped_slot)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          slug,
          qty,
          slot,
          placedJson,
          input.source,
          input.source_note ? input.source_note.slice(0, 240) : null,
          Math.max(1, Math.floor(input.day)),
          now,
          input.quality ?? "common",
          input.durability ?? null,
          JSON.stringify(input.enchantments ?? []),
          input.equipped_slot ?? null,
        );
      rowId = Number(result.lastInsertRowid ?? 0);
    }

    if (input.enqueueAsset !== false) this.ensureTrellisJob(slug, input.day, now);
    return this.inventoryRowById(rowId);
  }

  removeQuantity(slug: string, quantity = 1, slot: StorageSlot = "satchel"): boolean {
    if (!this.db) return false;
    const wanted = Math.max(1, Math.floor(quantity));
    const rows = this.inventoryRowsFor(slug, slot);
    const total = rows.reduce((sum, row) => sum + num(row.quantity), 0);
    if (total < wanted) return false;
    let remaining = wanted;
    const now = this.nowIso();
    for (const row of rows) {
      if (remaining <= 0) break;
      const id = Math.floor(num(row.id));
      const have = num(row.quantity);
      const take = Math.min(have, remaining);
      const left = have - take;
      if (left <= 0) {
        this.db.prepare("DELETE FROM inventory_items WHERE id = ?").run(id);
      } else {
        this.db.prepare("UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE id = ?").run(left, now, id);
      }
      remaining -= take;
    }
    return true;
  }

  hasIngredients(ingredients: string[]): boolean {
    if (!this.db) return false;
    const needed = new Map<string, number>();
    for (const slug of ingredients) needed.set(slug, (needed.get(slug) ?? 0) + 1);
    for (const [slug, count] of needed) {
      if (this.getQuantity(slug, "satchel") < count) return false;
    }
    return true;
  }

  placeItem(
    slug: string,
    targetSlot: StoreSlotDisplay,
    day: number,
    nowIso: string,
    placedPos?: { x: number; y: number; z: number } | null,
  ): InventoryItem | null {
    if (!this.db) return null;
    const rows = this.inventoryRowsFor(slug, "satchel");
    const sourceRow = rows.find((row) => num(row.quantity) > 0);
    if (!sourceRow) return null;
    let pos = placedPos ?? null;
    if (this.options.space) {
      const allocation = this.options.space.allocatePlacement(targetSlot);
      if (!allocation.ok) return null;
      if (allocation.position) pos = allocation.position;
    }
    const source = str(sourceRow.source, "scavenged") as InventorySource;
    const note = typeof sourceRow.source_note === "string" ? sourceRow.source_note : null;
    if (!this.removeQuantity(slug, 1, "satchel")) return null;
    return this.addItem({
      slug,
      quantity: 1,
      storage_slot: targetSlot,
      source,
      source_note: note,
      placed_pos: targetSlot === "world_placed" ? (pos ?? { x: 0, y: 0, z: 0 }) : null,
      day,
      nowIso,
      enqueueAsset: false,
    });
  }

  listInventory(nowIso?: string): InventorySnapshot {
    this.ensureSeedCatalog();
    const groups: Record<StorageSlot, InventoryItem[]> = {
      satchel: [],
      roost_shelf: [],
      atelier_bench: [],
      world_placed: [],
    };
    if (this.db) {
      const rows = asRows(
        this.db.prepare("SELECT * FROM inventory_items WHERE quantity > 0 ORDER BY storage_slot, id").all(),
      );
      for (const row of rows) {
        const item = this.getCatalogItem(str(row.item_slug));
        if (!item) continue;
        const mapped = mapInventoryRow(row, item);
        if (!groups[mapped.storage_slot]) continue;
        groups[mapped.storage_slot].push(mapped);
      }
    }
    const recipes = this.listRecipes();
    return {
      satchel: groups.satchel,
      roost_shelf: groups.roost_shelf,
      atelier_bench: groups.atelier_bench,
      world_placed: groups.world_placed,
      active_effects: this.listActiveEffects(nowIso),
      recipes,
      known_recipes_count: recipes.length,
      catalog: this.listCatalog(),
    };
  }

  /* ---------------------------- active effects ------------------------------ */

  listActiveEffects(nowIso?: string): ActiveEffect[] {
    if (!this.db) return [];
    const now = this.nowIso(nowIso);
    const rows = asRows(this.db.prepare("SELECT * FROM active_effects WHERE expires_at > ? ORDER BY id ASC").all(now));
    return rows.map((row) => mapActiveEffectRow(row));
  }

  pruneExpiredEffects(nowIso?: string): number {
    if (!this.db) return 0;
    const now = this.nowIso(nowIso);
    const result = this.db.prepare("DELETE FROM active_effects WHERE expires_at <= ?").run(now);
    return result.changes;
  }

  startEffect(input: {
    effect_key: string;
    source_item_slug: string | null;
    label: string;
    modifiers: EffectModifiers;
    visual_fx: string | null;
    started_at: string;
    expires_at: string;
  }): ActiveEffect | null {
    if (!this.db) return null;
    const result = this.db
      .prepare(
        `INSERT INTO active_effects
          (effect_key, source_item_slug, label, modifiers_json, visual_fx, started_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.effect_key.slice(0, 80),
        input.source_item_slug,
        input.label.slice(0, 120),
        JSON.stringify(input.modifiers),
        input.visual_fx ? input.visual_fx.slice(0, 60) : null,
        input.started_at,
        input.expires_at,
      );
    const row = asRow(
      this.db.prepare("SELECT * FROM active_effects WHERE id = ?").get(Number(result.lastInsertRowid ?? 0)),
    );
    return row ? mapActiveEffectRow(row) : null;
  }

  /* ----------------------------- alchemy ------------------------------------ */

  private recipeRowToRecipe(row: Row): AlchemyRecipe | null {
    const item = this.getCatalogItem(str(row.result_item_slug));
    if (!item) return null;
    return mapRecipeRow(row, item);
  }

  listRecipes(): AlchemyRecipe[] {
    if (!this.db) return [];
    const rows = asRows(this.db.prepare("SELECT * FROM alchemy_recipes ORDER BY discovered_day DESC, id DESC").all());
    const out: AlchemyRecipe[] = [];
    for (const row of rows) {
      const recipe = this.recipeRowToRecipe(row);
      if (recipe) out.push(recipe);
    }
    return out;
  }

  listRecipesCount(): number {
    if (!this.db) return 0;
    const row = asRow(this.db.prepare("SELECT COUNT(*) AS c FROM alchemy_recipes").get());
    return row ? num(row.c) : 0;
  }

  private findRecipe(ingredients: string[], station: CraftingStation): { row: Row; recipe: AlchemyRecipe } | null {
    if (!this.db) return null;
    const key = ingredientKey(ingredients);
    const rows = asRows(this.db.prepare("SELECT * FROM alchemy_recipes ORDER BY id ASC").all());
    for (const row of rows) {
      if (str(row.station) !== station) continue;
      const raw = parseJson<unknown>(row.ingredients_json, []);
      const list = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
      if (ingredientKey(list) !== key) continue;
      const recipe = this.recipeRowToRecipe(row);
      if (recipe) return { row, recipe };
    }
    return null;
  }

  private consumedSlugs(ingredients: string[]): void {
    const counts = new Map<string, number>();
    for (const slug of ingredients) counts.set(slug, (counts.get(slug) ?? 0) + 1);
    for (const [slug, count] of counts) this.removeQuantity(slug, count, "satchel");
  }

  private combinedEffects(ingredientItems: ItemCatalogEntry[]): EffectModifiers {
    const needDeltas: Record<string, number> = {};
    let mood = 0;
    let energy = 0;
    let creativity = 0;
    let focus = 0;
    for (const item of ingredientItems) {
      const fx = item.effects;
      if (fx.need_deltas) {
        for (const [key, value] of Object.entries(fx.need_deltas)) {
          if (typeof value === "number" && Number.isFinite(value)) {
            needDeltas[key] = round2((needDeltas[key] ?? 0) + value);
          }
        }
      }
      mood += fx.mood_delta ?? 0;
      energy += fx.energy_delta ?? 0;
      creativity += fx.creativity_boost ?? 0;
      focus += fx.focus_boost ?? 0;
    }
    if (Object.keys(needDeltas).length === 0) {
      needDeltas.quiet = 0.1;
      needDeltas.curiosity = 0.08;
    }
    const out: EffectModifiers = { need_deltas: needDeltas };
    if (mood !== 0) out.mood_delta = round2(clampNum(mood, -1, 1));
    if (energy !== 0) out.energy_delta = round2(clampNum(energy, -1, 1));
    if (creativity !== 0) out.creativity_boost = round2(clampNum(creativity, -1, 1));
    if (focus !== 0) out.focus_boost = round2(clampNum(focus, -1, 1));
    return out;
  }

  private inventBrewCatalog(input: {
    slug: string;
    ingredients: string[];
    station: CraftingStation;
    ingredientItems: ItemCatalogEntry[];
    outcome: ReturnType<typeof resolveAlchemyBrew>;
    day: number;
    nowIso: string;
  }): { catalog: ItemCatalogEntry | null; description: string; name: string } {
    const { outcome, ingredientItems, station } = input;
    const hash = stableHash([...canonicalIngredients(input.ingredients), station, input.slug]);
    const adjectives = ["Moonlit", "Copper", "Luminous", "Quiet", "Frosted", "Amber", "Velvet", "Twilight", "Bitter", "Sparking"];
    const nouns = ["Tonic", "Draught", "Elixir", "Infusion", "Tincture", "Cordial", "Decoction", "Philtre"];
    const qualityWord: Record<string, string> = { poor: "Thin", common: "", fine: "Fine", masterwork: "Master" };
    const lead = ingredientItems[0]?.name.split(/\s+/)[0] ?? "Hollow";
    const adj = adjectives[hash % adjectives.length]!;
    const noun = nouns[Math.floor(hash / 7) % nouns.length]!;
    const prefix = qualityWord[outcome.quality] ?? "";
    const name = `${prefix ? `${prefix} ` : ""}${adj} ${lead} ${noun}`.slice(0, 100);
    const description = `A ${outcome.quality} ${outcome.effect_profile.label.toLowerCase()} brewed by Alder at the ${STATION_NAMES[station]} from ${ingredientItems
      .map((i) => i.name)
      .join(" and ")}. Strength ${outcome.strength}, stability ${outcome.stability.toFixed(2)}.`;
    const tags = uniqueStrings([
      ...ingredientItems.flatMap((item) => item.alchemy_tags),
      outcome.effect_profile.effect_key,
      "custom_brew",
      outcome.quality,
    ]);
    const effects: EffectModifiers = this.combinedEffects(ingredientItems);
    const materialValue = ingredientItems.reduce((sum, item) => sum + (item.base_value ?? SEED_BASE_VALUES[item.slug] ?? 1), 0);
    const baseValue = Math.max(1, Math.ceil(materialValue * 1.6 + outcome.duration_minutes / 2));
    const catalog = this.insertCatalogItem({
      slug: input.slug,
      name,
      category: "potion_concoction",
      description,
      alchemy_tags: tags,
      effects,
      is_custom_invented: true,
      invented_by: "alder",
      trellis_prompt: `Low-poly alchemy potion bottle "${name}": ${description}`.slice(0, 1000),
      day: input.day,
      nowIso: input.nowIso,
      item_kind: "potion",
      base_value: baseValue,
      rarity: "common",
    });
    return { catalog, description, name };
  }

  brewPotion(input: {
    ingredients: string[];
    station?: CraftingStation;
    day: number;
    nowIso?: string;
    seed?: number;
    alchemyLevel?: number;
    bonuses?: { successChance?: number; qualityShift?: number; byproductChance?: number };
  }): BrewResult | null {
    if (!this.db) return null;
    const station: CraftingStation = input.station ?? "atelier";
    const ingredients = input.ingredients.map((slug) => slug.trim());
    if (ingredients.length < 2 || ingredients.length > 3) return null;
    if (!ingredients.every((slug) => ItemSlugSchema.safeParse(slug).success)) return null;
    const now = this.nowIso(input.nowIso);
    this.ensureSeedCatalog(input.day, now);
    const items: ItemCatalogEntry[] = [];
    for (const slug of ingredients) {
      const item = this.getCatalogItem(slug);
      if (!item) return null;
      items.push(item);
    }
    if (!this.hasIngredients(ingredients)) return null;
    if (this.checkCraftLimit("brew", input.day).limit_code !== null) return null;

    const outcome = resolveAlchemyBrew({
      ingredients: items.map((item) => ({
        slug: item.slug,
        category: item.category,
        tags: item.alchemy_tags,
      })),
      seed: input.seed ?? 1,
      day: input.day,
      station,
      level: input.alchemyLevel ?? 1,
      bonuses: input.bonuses,
    });
    this.consumedSlugs(ingredients);

    if (!outcome.success) {
      const added = this.addItem({
        slug: outcome.slug,
        quantity: 1,
        storage_slot: "satchel",
        source: "brewed",
        source_note: outcome.output_kind === "miss" ? "A failed brew" : "Byproduct of a failed brew",
        day: input.day,
        nowIso: now,
      });
      this.incrementCounter(input.day, "brew");
      const catalogItem = added?.item ?? this.getCatalogItem(outcome.slug);
      return {
        recipe: null,
        catalog_item: catalogItem,
        inventory_item: added,
        newly_discovered: false,
        consumed: ingredients,
        name: catalogItem?.name ?? outcome.slug,
        success: false,
        quality: "poor",
        miss_slug: outcome.miss_slug,
        byproduct_slug: outcome.byproduct_slug,
        output_kind: outcome.output_kind,
        effect_key: outcome.effect_profile.effect_key,
        duration_minutes: outcome.duration_minutes,
      };
    }

    const existing = this.findRecipe(ingredients, station);
    let recipeRow: Row | undefined;
    let name: string;
    let newly = false;
    if (existing) {
      this.db
        .prepare("UPDATE alchemy_recipes SET times_crafted = times_crafted + 1, last_crafted_day = ? WHERE id = ?")
        .run(Math.max(1, Math.floor(input.day)), existing.recipe.id);
      recipeRow =
        asRow(this.db.prepare("SELECT * FROM alchemy_recipes WHERE id = ?").get(existing.recipe.id)) ?? undefined;
      name = existing.recipe.result_item.name;
    } else {
      const invented = this.inventBrewCatalog({
        slug: outcome.slug,
        ingredients,
        station,
        ingredientItems: items,
        outcome,
        day: input.day,
        nowIso: now,
      });
      if (!invented.catalog) return null;
      name = invented.name;
      const insert = this.db
        .prepare(
          `INSERT INTO alchemy_recipes
            (ingredients_json, station, result_item_slug, discovery_note, times_crafted, discovered_day, last_crafted_day, recipe_kind)
           VALUES (?, ?, ?, ?, 1, ?, ?, 'brew')`,
        )
        .run(
          JSON.stringify(canonicalIngredients(ingredients)),
          station,
          invented.catalog.slug,
          `First brewed at the ${STATION_NAMES[station]} on day ${Math.max(1, Math.floor(input.day))}.`,
          Math.max(1, Math.floor(input.day)),
          Math.max(1, Math.floor(input.day)),
        );
      recipeRow =
        asRow(this.db.prepare("SELECT * FROM alchemy_recipes WHERE id = ?").get(Number(insert.lastInsertRowid ?? 0))) ??
        undefined;
      newly = true;
    }
    if (!recipeRow) return null;
    const recipe = this.recipeRowToRecipe(recipeRow);
    if (!recipe) return null;
    const inventoryItem = this.addItem({
      slug: recipe.result_item_slug,
      quantity: 1,
      storage_slot: "satchel",
      source: "brewed",
      source_note: `Brewed at the ${STATION_NAMES[station]}`,
      day: input.day,
      nowIso: now,
      quality: outcome.quality,
    });
    if (!inventoryItem) return null;
    this.incrementCounter(input.day, "brew");
    if (outcome.byproduct_slug) {
      this.addItem({
        slug: outcome.byproduct_slug,
        quantity: 1,
        storage_slot: "satchel",
        source: "brewed",
        source_note: "Byproduct of brewing",
        day: input.day,
        nowIso: now,
      });
    }
    return {
      recipe,
      catalog_item: recipe.result_item,
      inventory_item: inventoryItem,
      newly_discovered: newly,
      consumed: ingredients,
      name,
      success: true,
      quality: outcome.quality,
      miss_slug: null,
      byproduct_slug: outcome.byproduct_slug,
      output_kind: "potion",
      effect_key: outcome.effect_profile.effect_key,
      duration_minutes: outcome.duration_minutes,
    };
  }

  craftAtStation(input: {
    station: CraftingStation;
    ingredients: string[];
    day: number;
    nowIso?: string;
  }): BrewResult | null {
    if (!this.db) return null;
    const ingredients = input.ingredients.map((slug) => slug.trim());
    if (ingredients.length < 1 || ingredients.length > 3) return null;
    if (!ingredients.every((slug) => ItemSlugSchema.safeParse(slug).success)) return null;
    const now = this.nowIso(input.nowIso);
    this.ensureSeedCatalog(input.day, now);
    const items: ItemCatalogEntry[] = [];
    for (const slug of ingredients) {
      const item = this.getCatalogItem(slug);
      if (!item) return null;
      items.push(item);
    }
    if (!this.hasIngredients(ingredients)) return null;
    if (this.checkCraftLimit("craft", input.day).limit_code !== null) return null;

    const existingRecipe = ingredients.length >= 2 ? this.findRecipe(ingredients, input.station) : null;
    this.consumedSlugs(ingredients);

    const hash = stableHash([...canonicalIngredients(ingredients), input.station, "craft"]);
    const stationNouns: Record<CraftingStation, string[]> = {
      atelier: ["Pigment Ink", "Chalk Token", "Rune Tile"],
      sound_corner: ["Resonant Chime", "Tuned Wire", "Brass Metronome"],
      terminal_cafe: ["Floppy Script", "Data Chip", "Punch Card"],
      roost: ["Shelf Charm", "Nest Token", "Quiet Bell"],
    };
    const adjectives = ["Copper", "Amber", "Quiet", "Clockwork", "Moonlit", "Twilight"];
    const noun = stationNouns[input.station][hash % stationNouns[input.station].length]!;
    const name = `${adjectives[hash % adjectives.length]} ${noun}`;
    const description = `A crafted ${input.station.replace("_", " ")} artifact made by Alder from ${items.map((i) => i.name).join(" and ")}.`;
    const tags = uniqueStrings([...items.flatMap((i) => i.alchemy_tags), input.station, "crafted"]);
    const effects: EffectModifiers = {
      mood_delta: 0.05,
      creativity_boost: round2(0.15 + (hash % 5) / 20),
      focus_boost: round2(0.1 + (hash % 4) / 20),
    };

    let resultSlug: string;
    let recipe: AlchemyRecipe | null = null;
    let newly = false;
    if (existingRecipe) {
      resultSlug = existingRecipe.recipe.result_item_slug;
      this.db
        .prepare("UPDATE alchemy_recipes SET times_crafted = times_crafted + 1, last_crafted_day = ? WHERE id = ?")
        .run(Math.max(1, Math.floor(input.day)), existingRecipe.recipe.id);
      const row = asRow(this.db.prepare("SELECT * FROM alchemy_recipes WHERE id = ?").get(existingRecipe.recipe.id));
      recipe = row ? this.recipeRowToRecipe(row) : existingRecipe.recipe;
    } else {
      resultSlug = `craft_${slugPart(input.station)}_${(hash % 100000).toString(36)}`.slice(0, 64);
      const catalog = this.insertCatalogItem({
        slug: resultSlug,
        name,
        category: "crafted_item",
        description,
        alchemy_tags: tags,
        effects,
        is_custom_invented: true,
        invented_by: "alder",
        trellis_prompt: `Low-poly crafted alchemy artifact "${name}": ${description}`.slice(0, 1000),
        day: input.day,
        nowIso: now,
      });
      if (!catalog) return null;
      newly = true;
      if (ingredients.length >= 2) {
        const insert = this.db
          .prepare(
            `INSERT INTO alchemy_recipes
              (ingredients_json, station, result_item_slug, discovery_note, times_crafted, discovered_day, last_crafted_day, recipe_kind)
             VALUES (?, ?, ?, ?, 1, ?, ?, 'brew')`,
          )
          .run(
            JSON.stringify(canonicalIngredients(ingredients)),
            input.station,
            resultSlug,
            `First crafted at the ${STATION_NAMES[input.station]} on day ${Math.max(1, Math.floor(input.day))}.`,
            Math.max(1, Math.floor(input.day)),
            Math.max(1, Math.floor(input.day)),
          );
        const row = asRow(
          this.db.prepare("SELECT * FROM alchemy_recipes WHERE id = ?").get(Number(insert.lastInsertRowid ?? 0)),
        );
        recipe = row ? this.recipeRowToRecipe(row) : null;
      }
    }
    const catalogItem = this.getCatalogItem(resultSlug);
    if (!catalogItem) return null;
    const inventoryItem = this.addItem({
      slug: resultSlug,
      quantity: 1,
      storage_slot: "satchel",
      source: "crafted",
      source_note: `Crafted at the ${STATION_NAMES[input.station]}`,
      day: input.day,
      nowIso: now,
    });
    if (inventoryItem) this.incrementCounter(input.day, "craft");
    if (!recipe) {
      recipe = {
        id: 0,
        ingredients: ingredients.length >= 2 ? canonicalIngredients(ingredients) : [resultSlug, resultSlug],
        station: input.station,
        result_item_slug: resultSlug,
        discovery_note: `Crafted at the ${STATION_NAMES[input.station]} on day ${Math.max(1, Math.floor(input.day))}.`,
        times_crafted: 1,
        discovered_day: Math.max(1, Math.floor(input.day)),
        last_crafted_day: Math.max(1, Math.floor(input.day)),
        is_favorite: false,
        recipe_kind: "brew",
        result_item: catalogItem,
      };
    }
    return {
      recipe,
      catalog_item: catalogItem,
      inventory_item: inventoryItem,
      newly_discovered: newly,
      consumed: ingredients,
      name: catalogItem.name,
      success: true,
      quality: "common",
      miss_slug: null,
      byproduct_slug: null,
      output_kind: "potion",
      effect_key: "craft",
      duration_minutes: 0,
    };
  }

  /* ---------------------------- daily yields --------------------------------- */

  /** Hoevaak een oogstbron vandaag al gebruikt is (som over items). */
  dailyYieldUsed(day: number, source: string): number {
    if (!this.db) return 0;
    const row = asRow(
      this.db.prepare("SELECT COALESCE(SUM(used), 0) AS total FROM daily_yields WHERE day = ? AND source = ?").get(
        Math.max(1, Math.floor(day)),
        source,
      ),
    );
    return Math.max(0, Math.floor(num(row?.total, 0)));
  }

  /** Registreer een oogstopbrengst voor de daglimiet van een bron. */
  recordDailyYield(day: number, source: string, slug: string, qty = 1): void {
    if (!this.db) return;
    this.db
      .prepare(
        `INSERT INTO daily_yields (day, source, item_slug, used) VALUES (?, ?, ?, ?)
         ON CONFLICT(day, source, item_slug) DO UPDATE SET used = used + excluded.used`,
      )
      .run(Math.max(1, Math.floor(day)), source, slug, Math.max(1, Math.floor(qty)));
  }

  /* ------------------------------- Fase 3: smithing ------------------------------- */

  private smithRecipes(): SmithRecipeDef[] {
    return (this.options.recipes ?? []).filter((r) => r.enabled !== false);
  }

  getSmithRecipes(): SmithRecipeDef[] {
    return this.smithRecipes();
  }

  getSmithRecipe(slug: string): SmithRecipeDef | null {
    return this.smithRecipes().find((r) => r.slug === slug) ?? null;
  }

  smithDuration(slug: string): number | null {
    const recipe = this.getSmithRecipe(slug);
    return recipe ? recipe.duration_sec : null;
  }

  private ensureCraftRecipesTable(): void {
    if (!this.db) return;
    const insert = this.db.prepare(
      `INSERT INTO craft_recipes (slug, kind, output_slug, inputs_json, station, min_level, duration_sec, fuel_slug, blueprint_cost, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET kind = excluded.kind, output_slug = excluded.output_slug, inputs_json = excluded.inputs_json,
         station = excluded.station, min_level = excluded.min_level, duration_sec = excluded.duration_sec,
         fuel_slug = excluded.fuel_slug, blueprint_cost = excluded.blueprint_cost, enabled = excluded.enabled`,
    );
    for (const recipe of this.smithRecipes()) {
      insert.run(
        recipe.slug,
        recipe.kind,
        recipe.output_slug,
        JSON.stringify(recipe.inputs ?? []),
        recipe.station,
        Math.max(1, Math.floor(recipe.min_level)),
        Math.max(1, Math.floor(recipe.duration_sec)),
        recipe.fuel_slug ?? null,
        recipe.blueprint_cost ?? null,
        recipe.enabled === false ? 0 : 1,
      );
    }
    for (const recipe of this.runeRecipes()) {
      insert.run(
        recipe.slug,
        "rune",
        recipe.output_slug,
        JSON.stringify(recipe.inputs ?? []),
        recipe.station,
        runeCraftMinLevel(recipe.tier),
        Math.max(1, Math.floor(recipe.duration_sec)),
        null,
        null,
        recipe.enabled === false ? 0 : 1,
      );
    }
  }

  private addCraftedUnit(input: {
    slug: string;
    quality: SmithQuality;
    durability: number | null;
    day: number;
    nowIso: string;
    sourceNote: string;
  }): InventoryItem | null {
    if (!this.db) return null;
    const now = input.nowIso;
    const result = this.db
      .prepare(
        `INSERT INTO inventory_items
          (item_slug, quantity, storage_slot, placed_pos_json, source, source_note, acquired_day, updated_at,
           quality, durability, enchantments_json, equipped_slot)
         VALUES (?, 1, 'satchel', NULL, 'crafted', ?, ?, ?, ?, ?, '[]', NULL)`,
      )
      .run(
        input.slug,
        input.sourceNote.slice(0, 240),
        Math.max(1, Math.floor(input.day)),
        now,
        input.quality ?? "common",
        input.durability ?? null,
      );
    this.ensureTrellisJob(input.slug, input.day, now);
    return this.inventoryRowById(Number(result.lastInsertRowid ?? 0));
  }

  private maxDurabilityFor(slug: string, quality: SmithQuality): number {
    const recipe = this.smithRecipes().find((r) => r.output_slug === slug || r.slug === slug);
    const base = recipe?.max_durability ?? 40;
    return durabilityFor({ baseMax: base, quality }).max_durability;
  }

  smithAtForge(input: {
    recipe_slug: string;
    day: number;
    nowIso?: string;
    seed?: number;
    level?: number;
    bonuses?: { successChance?: number; qualityShift?: number };
  }): SmithResult | null {
    if (!this.db) return null;
    const recipe = this.getSmithRecipe(input.recipe_slug);
    if (!recipe) return null;
    const level = Math.max(1, Math.min(5, Math.floor(input.level ?? 1)));
    const now = this.nowIso(input.nowIso);
    this.ensureSeedCatalog(input.day, now);
    this.ensureCraftRecipesTable();
    const inputs = recipe.inputs ?? [];
    const flattened: string[] = [];
    for (const entry of inputs) {
      for (let i = 0; i < Math.max(1, Math.floor(entry.qty)); i += 1) flattened.push(entry.slug);
    }
    if (!this.hasIngredients(flattened)) return null;
    if (this.checkCraftLimit("craft", input.day).limit_code !== null) return null;
    const catalog = this.getCatalogItem(recipe.output_slug);
    if (!catalog) return null;

    const outcome = resolveSmithAttempt({
      recipeSlug: recipe.slug,
      level,
      heat: recipe.heat ?? 2,
      missingSteps: 0,
      seed: input.seed ?? 1,
      day: input.day,
      bonuses: input.bonuses,
      guaranteed: recipe.guaranteed === true || recipe.kind === "material",
      baseMaxDurability: recipe.max_durability ?? 40,
    });

    for (const entry of inputs) {
      this.removeQuantity(entry.slug, Math.max(1, Math.floor(entry.qty)), "satchel");
    }
    const refunded: Array<{ slug: string; qty: number }> = [];
    if (outcome.failure_kind === "lost_materials") {
      for (const entry of inputs) {
        const refund = Math.floor(Math.max(1, Math.floor(entry.qty)) / 2);
        if (refund <= 0) continue;
        this.addItem({
          slug: entry.slug,
          quantity: refund,
          storage_slot: "satchel",
          source: "crafted",
          source_note: `Recovered from a failed ${recipe.slug}`,
          day: input.day,
          nowIso: now,
          enqueueAsset: false,
        });
        refunded.push({ slug: entry.slug, qty: refund });
      }
    }

    let item: InventoryItem | null = null;
    let byproduct: InventoryItem | null = null;
    if (outcome.item_exists) {
      item = this.addCraftedUnit({
        slug: recipe.output_slug,
        quality: outcome.quality,
        durability: outcome.durability,
        day: input.day,
        nowIso: now,
        sourceNote: `Forged at the Smithy: ${recipe.slug}`,
      });
      if (item) this.incrementCounter(input.day, "craft");
    } else if (outcome.byproduct_slug) {
      byproduct = this.addItem({
        slug: outcome.byproduct_slug,
        quantity: 1,
        storage_slot: "satchel",
        source: "crafted",
        source_note: outcome.failure_kind === "bent_scrap" ? "A bent piece from the anvil" : "Slag from a failed forge",
        day: input.day,
        nowIso: now,
      });
      if (byproduct) this.incrementCounter(input.day, "craft");
    }
    const stats = qualityScaledStats(catalog.stats ?? {}, outcome.quality);
    const enchantSlots = enchantSlotsFor({ kind: recipe.kind, quality: outcome.quality });
    return {
      recipe,
      success: outcome.success,
      item_exists: outcome.item_exists,
      downgraded: outcome.downgraded,
      failure_kind: outcome.failure_kind,
      output_slug: outcome.output_slug ?? (outcome.item_exists ? recipe.output_slug : null),
      byproduct_slug: outcome.byproduct_slug,
      quality: outcome.quality,
      durability: outcome.durability,
      max_durability: outcome.max_durability,
      stats,
      enchant_slots: enchantSlots,
      name: catalog.name,
      inventory_item: item,
      byproduct_item: byproduct,
      consumed: flattened,
      refunded,
      xp: outcome.item_exists ? smithXpForQuality(outcome.quality) : 1,
    };
  }

  repairItem(input: { item_slug: string; day: number; nowIso?: string }): RepairResult | null {
    if (!this.db) return null;
    const slug = input.item_slug;
    const recipe = this.smithRecipes().find((r) => r.output_slug === slug || r.slug === slug);
    if (!recipe) return null;
    const material = repairMaterialFor(slug, recipe.kind);
    if (!material) return null;
    const rows = this.inventoryRowsFor(slug, "satchel");
    const row = rows.find((r) => r.durability !== null && r.durability !== undefined && num(r.durability) >= 0);
    if (!row) return null;
    const quality = (str(row.quality, "common") as SmithQuality) || "common";
    const max = this.maxDurabilityFor(slug, quality);
    const current = Math.max(0, Math.floor(num(row.durability, 0)));
    if (current >= max) return null;
    if (this.getQuantity(material, "satchel") < 1) return null;
    const now = this.nowIso(input.nowIso);
    this.removeQuantity(material, 1, "satchel");
    const restored = repairDurability(current, max);
    this.db.prepare("UPDATE inventory_items SET durability = ?, updated_at = ? WHERE id = ?").run(restored, now, Math.floor(num(row.id)));
    const item = this.getCatalogItem(slug);
    return {
      item_slug: slug,
      name: item?.name ?? slug,
      material_slug: material,
      durability_before: current,
      durability_after: restored,
      max_durability: max,
    };
  }

  private allSatchelRows(): Row[] {
    if (!this.db) return [];
    return asRows(this.db.prepare("SELECT * FROM inventory_items WHERE storage_slot = 'satchel' AND quantity > 0 ORDER BY id ASC").all());
  }

  private rowToInventory(row: Row): InventoryItem | null {
    const item = this.getCatalogItem(str(row.item_slug));
    if (!item) return null;
    return mapInventoryRow(row, item);
  }

  equipItem(input: { item_slug: string; day: number; nowIso?: string }): InventoryItem | null {
    if (!this.db) return null;
    const catalog = this.getCatalogItem(input.item_slug);
    if (!catalog) return null;
    const slot = equipSlotForKind(catalog.item_kind);
    if (!slot) return null;
    const row = this.allSatchelRows().find(
      (r) => str(r.item_slug) === input.item_slug && (r.durability === null || r.durability === undefined || num(r.durability) > 0),
    );
    if (!row) return null;
    const now = this.nowIso(input.nowIso);
    const rowId = Math.floor(num(row.id));
    this.db.prepare("UPDATE inventory_items SET equipped_slot = NULL, updated_at = ? WHERE storage_slot = 'satchel' AND equipped_slot = ? AND id != ?").run(now, slot, rowId);
    this.db.prepare("UPDATE inventory_items SET equipped_slot = ?, updated_at = ? WHERE id = ?").run(slot, now, rowId);
    return this.inventoryRowById(rowId);
  }

  unequipItem(input: { item_slug?: string; slot?: string; nowIso?: string }): InventoryItem | null {
    if (!this.db) return null;
    const now = this.nowIso(input.nowIso);
    const rows = this.allSatchelRows().filter((r) => typeof r.equipped_slot === "string" && r.equipped_slot);
    let row = rows.find((r) => (input.item_slug ? str(r.item_slug) === input.item_slug : false));
    if (!row && input.slot) row = rows.find((r) => str(r.equipped_slot) === input.slot);
    if (!row) return null;
    const rowId = Math.floor(num(row.id));
    this.db.prepare("UPDATE inventory_items SET equipped_slot = NULL, updated_at = ? WHERE id = ?").run(now, rowId);
    return this.inventoryRowById(rowId);
  }

  equippedItems(): InventoryItem[] {
    const out: InventoryItem[] = [];
    for (const row of this.allSatchelRows()) {
      if (typeof row.equipped_slot !== "string" || !row.equipped_slot) continue;
      const item = this.rowToInventory(row);
      if (item) out.push(item);
    }
    return out;
  }

  equippedStats(): Record<string, number> {
    const totals: Record<string, number> = {};
    for (const entry of this.equippedItems()) {
      if (typeof entry.durability === "number" && entry.durability <= 0) continue;
      const scaled = qualityScaledStats(entry.item.stats ?? {}, entry.quality ?? "common");
      for (const [key, value] of Object.entries(scaled)) {
        if (!Number.isFinite(value)) continue;
        totals[key] = (totals[key] ?? 0) + value;
      }
    }
    return totals;
  }

  /** Elke 10 voltooide acties slijt elk uitgerust item 1 duurzaamheidspunt. */
  wearEquipped(step = 1): InventoryItem[] {
    if (!this.db) return [];
    const key = "equip_wear_counter";
    let counter = 0;
    try {
      counter = Math.max(0, Math.floor(Number(this.store.getKv(key) ?? 0)) || 0);
    } catch {
      counter = 0;
    }
    counter += Math.max(1, Math.floor(step));
    if (counter < 10) {
      try {
        this.store.setKv(key, String(counter));
      } catch {
        // unit-test stores zonder kv mogen niet stukgaan
      }
      return [];
    }
    const wear = Math.floor(counter / 10);
    try {
      this.store.setKv(key, String(counter % 10));
    } catch {
      // ignore
    }
    const changed: InventoryItem[] = [];
    const now = this.nowIso();
    for (const row of this.allSatchelRows()) {
      if (typeof row.equipped_slot !== "string" || !row.equipped_slot) continue;
      if (row.durability === null || row.durability === undefined) continue;
      const before = Math.max(0, Math.floor(num(row.durability, 0)));
      const after = Math.max(0, before - wear);
      if (after === before) continue;
      this.db.prepare("UPDATE inventory_items SET durability = ?, updated_at = ? WHERE id = ?").run(after, now, Math.floor(num(row.id)));
      const item = this.inventoryRowById(Math.floor(num(row.id)));
      if (item) changed.push(item);
    }
    return changed;
  }

  /* ------------------------------- Fase 4: runecrafting ------------------------------- */

  private runeRecipes(): RuneRecipeDef[] {
    return (this.options.runes ?? []).filter((r) => r.enabled !== false);
  }

  getRuneRecipes(): RuneRecipeDef[] {
    return this.runeRecipes();
  }

  getRuneRecipe(slug: string): RuneRecipeDef | null {
    return this.runeRecipes().find((r) => r.slug === slug) ?? null;
  }

  runeDuration(slug: string): number | null {
    const recipe = this.getRuneRecipe(slug);
    return recipe ? recipe.duration_sec : null;
  }

  craftRune(input: {
    recipe_slug: string;
    day: number;
    nowIso?: string;
    level?: number;
  }): { recipe: RuneRecipeDef; output_slug: RuneSlug; name: string; consumed: string[]; inventory_item: InventoryItem | null } | null {
    if (!this.db) return null;
    const recipe = this.getRuneRecipe(input.recipe_slug);
    if (!recipe) return null;
    const level = Math.max(1, Math.min(5, Math.floor(input.level ?? 1)));
    if (level < runeCraftMinLevel(recipe.tier)) return null;
    const flattened: string[] = [];
    for (const entry of recipe.inputs ?? []) {
      for (let i = 0; i < Math.max(1, Math.floor(entry.qty)); i += 1) flattened.push(entry.slug);
    }
    if (!this.hasIngredients(flattened)) return null;
    if (this.checkCraftLimit("craft", input.day).limit_code !== null) return null;
    const catalog = this.getCatalogItem(recipe.output_slug);
    if (!catalog) return null;
    const now = this.nowIso(input.nowIso);
    this.ensureSeedCatalog(input.day, now);
    this.ensureCraftRecipesTable();
    for (const slug of flattened) this.removeQuantity(slug, 1, "satchel");
    const item = this.addItem({
      slug: recipe.output_slug,
      quantity: 1,
      storage_slot: "satchel",
      source: "crafted",
      source_note: `Carved at the rune table: ${recipe.slug}`,
      day: input.day,
      nowIso: now,
    });
    if (!item) return null;
    this.incrementCounter(input.day, "craft");
    return { recipe, output_slug: recipe.output_slug, name: catalog.name, consumed: flattened, inventory_item: item };
  }

  private satchelRowFor(slug: string): Row | null {
    return this.allSatchelRows().find((r) => str(r.item_slug) === slug) ?? null;
  }

  private writeEnchantments(rowId: number, enchantments: EnchantmentSlot[], durability: number | null, now: string): void {
    if (!this.db) return;
    if (durability === null) {
      this.db
        .prepare("UPDATE inventory_items SET enchantments_json = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(enchantments), now, rowId);
    } else {
      this.db
        .prepare("UPDATE inventory_items SET enchantments_json = ?, durability = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(enchantments), Math.max(0, Math.floor(durability)), now, rowId);
    }
  }

  enchantItem(input: {
    item_slug: string;
    rune_slug: RuneSlug;
    slot?: number;
    day: number;
    nowIso?: string;
    seed: number;
    level?: number;
    bonuses?: { stability?: number };
  }): {
    outcome: EnchantOutcome;
    item_slug: string;
    slot: number;
    enchantments: EnchantmentSlot[];
    name: string;
  } | null {
    if (!this.db) return null;
    const catalog = this.getCatalogItem(input.item_slug);
    if (!catalog) return null;
    const row = this.satchelRowFor(input.item_slug);
    if (!row) return null;
    const quality = str(row.quality, "common");
    const maxSlots = maxEnchantSlotsFor({ item_kind: catalog.item_kind, enchant_slots: catalog.enchant_slots, quality });
    if (maxSlots <= 0) return null;
    const existing = parseEnchantments(parseJsonSafe(row.enchantments_json));
    if (existing.some((e) => e.rune_slug === input.rune_slug)) return null;
    const used = new Set(existing.map((e) => e.slot));
    let slot = input.slot;
    if (slot === undefined) {
      for (let i = 0; i < maxSlots; i += 1) {
        if (!used.has(i)) {
          slot = i;
          break;
        }
      }
    }
    if (slot === undefined || slot < 0 || slot >= maxSlots || used.has(slot)) return null;
    if (this.getQuantity(input.rune_slug, "satchel") < 1) return null;
    const now = this.nowIso(input.nowIso);
    this.removeQuantity(input.rune_slug, 1, "satchel");
    const outcome = resolveEnchant({
      itemSlug: input.item_slug,
      runeSlug: input.rune_slug,
      level: input.level ?? 1,
      filledSlots: existing.length,
      slot,
      seed: input.seed,
      day: input.day,
      bonuses: input.bonuses,
    });
    const next = [...existing];
    let durability = row.durability === null || row.durability === undefined ? null : Math.max(0, Math.floor(num(row.durability, 0)));
    if (outcome.kind === "stable" || outcome.kind === "weak") {
      next.push({ slot, rune_slug: outcome.rune_slug, tier: outcome.tier, stable: outcome.stable });
      if (outcome.kind === "weak" && durability !== null) durability = Math.max(0, durability - outcome.durability_loss);
    }
    this.writeEnchantments(Math.floor(num(row.id)), next, durability, now);
    return { outcome, item_slug: input.item_slug, slot, enchantments: next, name: catalog.name };
  }

  disenchantItem(input: {
    item_slug: string;
    slot: number;
    day: number;
    nowIso?: string;
    seed: number;
  }): {
    outcome: "rune_returned" | "rune_dust";
    rune_slug: RuneSlug;
    returned_slug: string;
    item_slug: string;
    enchantments: EnchantmentSlot[];
  } | null {
    if (!this.db) return null;
    const row = this.satchelRowFor(input.item_slug);
    if (!row) return null;
    const existing = parseEnchantments(parseJsonSafe(row.enchantments_json));
    const found = existing.find((e) => e.slot === input.slot);
    if (!found) return null;
    const now = this.nowIso(input.nowIso);
    const next = existing.filter((e) => e.slot !== input.slot);
    const outcome = resolveDisenchant({ itemSlug: input.item_slug, slot: input.slot, seed: input.seed, day: input.day });
    const returned = outcome === "rune_returned" ? found.rune_slug : "rune_dust";
    const durability = row.durability === null || row.durability === undefined ? null : Math.max(0, Math.floor(num(row.durability, 0)));
    this.writeEnchantments(Math.floor(num(row.id)), next, durability, now);
    this.addItem({
      slug: returned,
      quantity: 1,
      storage_slot: "satchel",
      source: "crafted",
      source_note: outcome === "rune_returned" ? "Rune removed intact" : "Rune crumbled to dust",
      day: input.day,
      nowIso: now,
    });
    return { outcome, rune_slug: found.rune_slug, returned_slug: returned, item_slug: input.item_slug, enchantments: next };
  }

  transferRune(input: {
    from_slug: string;
    to_slug: string;
    slot: number;
    day: number;
    nowIso?: string;
    seed: number;
    level?: number;
    bonuses?: { stability?: number };
  }): {
    result: TransferOutcome;
    from_slug: string;
    to_slug: string;
    rune_slug: RuneSlug;
    source_enchantments: EnchantmentSlot[];
    target_enchantments: EnchantmentSlot[];
  } | null {
    if (!this.db) return null;
    if (input.from_slug === input.to_slug) return null;
    const sourceRow = this.satchelRowFor(input.from_slug);
    const targetRow = this.satchelRowFor(input.to_slug);
    const targetCatalog = this.getCatalogItem(input.to_slug);
    if (!sourceRow || !targetRow || !targetCatalog) return null;
    const source = parseEnchantments(parseJsonSafe(sourceRow.enchantments_json));
    const found = source.find((e) => e.slot === input.slot);
    if (!found) return null;
    const target = parseEnchantments(parseJsonSafe(targetRow.enchantments_json));
    if (target.some((e) => e.rune_slug === found.rune_slug)) return null;
    const maxSlots = maxEnchantSlotsFor({
      item_kind: targetCatalog.item_kind,
      enchant_slots: targetCatalog.enchant_slots,
      quality: str(targetRow.quality, "common"),
    });
    const used = new Set(target.map((e) => e.slot));
    let targetSlot: number | undefined;
    for (let i = 0; i < maxSlots; i += 1) {
      if (!used.has(i)) {
        targetSlot = i;
        break;
      }
    }
    if (targetSlot === undefined) return null;
    const now = this.nowIso(input.nowIso);
    const nextSource = source.filter((e) => e.slot !== input.slot);
    const sourceDurability = sourceRow.durability === null || sourceRow.durability === undefined ? null : Math.max(0, Math.floor(num(sourceRow.durability, 0)));
    this.writeEnchantments(Math.floor(num(sourceRow.id)), nextSource, sourceDurability, now);
    const result = resolveTransfer({
      fromSlug: input.from_slug,
      toSlug: input.to_slug,
      runeSlug: found.rune_slug,
      level: input.level ?? 1,
      targetFilledSlots: target.length,
      targetSlot,
      seed: input.seed,
      day: input.day,
      bonuses: input.bonuses,
    });
    const nextTarget = [...target];
    let targetDurability = targetRow.durability === null || targetRow.durability === undefined ? null : Math.max(0, Math.floor(num(targetRow.durability, 0)));
    if (result.kind === "transferred") {
      const ench = result.enchant;
      nextTarget.push({ slot: targetSlot, rune_slug: ench.rune_slug, tier: ench.tier, stable: ench.stable });
      if (ench.kind === "weak" && targetDurability !== null) targetDurability = Math.max(0, targetDurability - ench.durability_loss);
    }
    this.writeEnchantments(Math.floor(num(targetRow.id)), nextTarget, targetDurability, now);
    return {
      result,
      from_slug: input.from_slug,
      to_slug: input.to_slug,
      rune_slug: found.rune_slug,
      source_enchantments: nextSource,
      target_enchantments: nextTarget,
    };
  }

  activeRuneEffects(): ReturnType<typeof activeRuneEffects> {
    return activeRuneEffects(this.equippedItems());
  }

  /** Effect scale (1 stable, 0.5 weak, 0 none) for an active rune effect key. */
  runeEffectScale(effectKey: string): number {
    let best = 0;
    for (const effect of this.activeRuneEffects()) {
      if (effect.effect_key === effectKey) best = Math.max(best, effect.effect_scale);
    }
    return best;
  }

  /* ------------------------------- TRELLIS ---------------------------------- */

  ensureTrellisJob(slug: string, day?: number, nowIso?: string): TrellisAssetJob | null {
    if (!this.db) return null;
    const item = this.getCatalogItem(slug);
    if (!item) return null;
    const now = this.nowIso(nowIso);
    const existing = asRow(
      this.db.prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?").get(slug),
    );
    // Dedupe: a ready model (or completed job) is never generated again.
    if (item.asset_status === "ready" || (existing && str(existing.status) === "completed")) {
      return existing ? mapTrellisJobRow(existing) : null;
    }
    if (existing) {
      if (str(existing.status) === "failed") {
        this.db
          .prepare(
            "UPDATE trellis_asset_jobs SET status = 'queued', attempts = 0, error_msg = NULL, claimed_by = NULL, completed_at = NULL WHERE id = ?",
          )
          .run(num(existing.id));
        this.db
          .prepare(
            "UPDATE item_catalog SET asset_status = 'queued' WHERE slug = ? AND asset_status IN ('placeholder','failed')",
          )
          .run(slug);
        const refreshed = asRow(this.db.prepare("SELECT * FROM trellis_asset_jobs WHERE id = ?").get(num(existing.id)));
        return refreshed ? mapTrellisJobRow(refreshed) : null;
      }
      if (item.asset_status === "placeholder" && ["queued", "claimed", "processing"].includes(str(existing.status))) {
        this.db.prepare("UPDATE item_catalog SET asset_status = 'queued' WHERE slug = ?").run(slug);
      }
      return mapTrellisJobRow(existing);
    }
    const brief = buildTrellisItemBrief(item);
    const insert = this.db
      .prepare(
        `INSERT OR IGNORE INTO trellis_asset_jobs
          (target_type, target_slug, prompt, brief_json, status, attempts, max_attempts, created_at)
         VALUES ('item', ?, ?, ?, 'queued', 0, ?, ?)`,
      )
      .run(slug, brief.prompt, JSON.stringify(brief), trellisMaxAttempts(), now);
    if (insert.changes > 0) {
      this.db
        .prepare(
          "UPDATE item_catalog SET asset_status = 'queued' WHERE slug = ? AND asset_status IN ('placeholder','failed')",
        )
        .run(slug);
    }
    const row = asRow(
      this.db.prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?").get(slug),
    );
    return row ? mapTrellisJobRow(row) : null;
  }

  listJobs(opts: { status?: string; limit?: number } = {}): TrellisAssetJob[] {
    if (!this.db) return [];
    const limit = Math.max(1, Math.min(200, Math.floor(opts.limit ?? 50)));
    const rows = opts.status
      ? asRows(
          this.db
            .prepare("SELECT * FROM trellis_asset_jobs WHERE status = ? ORDER BY id DESC LIMIT ?")
            .all(opts.status, limit),
        )
      : asRows(this.db.prepare("SELECT * FROM trellis_asset_jobs ORDER BY id DESC LIMIT ?").all(limit));
    return rows.map((row) => mapTrellisJobRow(row));
  }

  jobCounts(): Record<string, number> {
    const counts: Record<string, number> = { queued: 0, claimed: 0, processing: 0, completed: 0, failed: 0 };
    if (!this.db) return counts;
    const rows = asRows(this.db.prepare("SELECT status, COUNT(*) AS c FROM trellis_asset_jobs GROUP BY status").all());
    for (const row of rows) counts[str(row.status)] = num(row.c);
    return counts;
  }

  getJobById(id: number): TrellisAssetJob | null {
    if (!this.db) return null;
    const row = asRow(this.db.prepare("SELECT * FROM trellis_asset_jobs WHERE id = ?").get(id));
    return row ? mapTrellisJobRow(row) : null;
  }

  claimNextJob(workerId: string): TrellisAssetJob | null {
    if (!this.db) return null;
    const worker = workerId.trim().slice(0, 80) || "worker";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const row = asRow(
        this.db.prepare("SELECT * FROM trellis_asset_jobs WHERE status = 'queued' ORDER BY id ASC LIMIT 1").get(),
      );
      if (!row) return null;
      const id = num(row.id);
      const result = this.db
        .prepare(
          "UPDATE trellis_asset_jobs SET status = 'claimed', claimed_by = ?, error_msg = NULL, attempts = attempts + 1 WHERE id = ? AND status = 'queued'",
        )
        .run(worker, id);
      if (result.changes === 0) continue;
      this.db
        .prepare("UPDATE item_catalog SET asset_status = 'processing' WHERE slug = ? AND asset_status != 'ready'")
        .run(str(row.target_slug));
      const claimed = asRow(this.db.prepare("SELECT * FROM trellis_asset_jobs WHERE id = ?").get(id));
      return claimed ? mapTrellisJobRow(claimed) : null;
    }
    return null;
  }

  private decodeBase64(value: string): Buffer | null {
    const trimmed = value.trim();
    const withoutPrefix = trimmed.includes(",") ? trimmed.slice(trimmed.indexOf(",") + 1) : trimmed;
    const clean = withoutPrefix.replace(/\s+/g, "");
    if (clean.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null;
    const buffer = Buffer.from(clean, "base64");
    return buffer.length > 0 ? buffer : null;
  }

  completeJobWithFiles(
    job: TrellisAssetJob,
    input: {
      glb_base64: string;
      photo_base64: string;
      photo_mime?: "image/webp" | "image/png";
      nowIso?: string;
      worker_id: string;
    },
  ): { job: TrellisAssetJob; catalog_item: ItemCatalogEntry | null } | { error: string } {
    if (!this.db) return { error: "UNAVAILABLE" };
    const glb = this.decodeBase64(input.glb_base64);
    const photo = this.decodeBase64(input.photo_base64);
    if (!glb) return { error: "INVALID_GLB" };
    if (!photo) return { error: "INVALID_PHOTO" };
    const mime = input.photo_mime ?? "image/webp";
    const ext = mime === "image/png" ? "png" : "webp";
    const slug = job.target_slug.replace(/[^a-z0-9_-]/gi, "_");
    const isItem = job.target_type === "item";
    const modelRel = isItem ? `/models/items/${slug}.glb` : `/models/trellis/${slug}.glb`;
    const photoRel = isItem ? `/images/items/${slug}.${ext}` : `/images/trellis/${slug}.${ext}`;
    const publicDir = this.options.publicWebDir ?? path.join(process.cwd(), "apps", "web", "public");
    const modelPath = path.join(publicDir, "models", isItem ? "items" : "trellis", `${slug}.glb`);
    const photoPath = path.join(publicDir, "images", isItem ? "items" : "trellis", `${slug}.${ext}`);
    try {
      fs.mkdirSync(path.dirname(modelPath), { recursive: true });
      fs.mkdirSync(path.dirname(photoPath), { recursive: true });
      fs.writeFileSync(modelPath, glb);
      fs.writeFileSync(photoPath, photo);
    } catch {
      return { error: "WRITE_FAILED" };
    }
    const now = this.nowIso(input.nowIso);
    this.db
      .prepare(
        `UPDATE trellis_asset_jobs
         SET status = 'completed', claimed_by = COALESCE(claimed_by, ?), glb_path = ?, photo_path = ?, error_msg = NULL, completed_at = ?
         WHERE id = ?`,
      )
      .run(input.worker_id, modelRel, photoRel, now, job.id);
    let catalogItem: ItemCatalogEntry | null = null;
    if (isItem) {
      this.db
        .prepare(
          `UPDATE item_catalog
           SET asset_status = 'ready', model_glb_url = ?, photo_url = ?
           WHERE slug = ?`,
        )
        .run(modelRel, photoRel, job.target_slug);
      catalogItem = this.getCatalogItem(job.target_slug);
    }
    const updated = this.getJobById(job.id);
    if (!updated) return { error: "NOT_FOUND" };
    return { job: updated, catalog_item: catalogItem };
  }

  failJob(
    job: TrellisAssetJob,
    input: { error_msg: string; worker_id: string; nowIso?: string },
  ): { job: TrellisAssetJob; catalog_item: ItemCatalogEntry | null } | null {
    if (!this.db) return null;
    const now = this.nowIso(input.nowIso);
    const current = asRow(this.db.prepare("SELECT * FROM trellis_asset_jobs WHERE id = ?").get(job.id));
    const attempts = Math.max(1, Math.floor(num(current?.attempts, job.attempts || 1)));
    const maxAttempts = Math.max(1, Math.floor(num(current?.max_attempts, job.max_attempts || 3)));
    const errorMsg = input.error_msg.slice(0, 500);
    // Automatic retry while attempts remain; the error stays visible on the job and catalog.
    if (attempts < maxAttempts) {
      this.db
        .prepare(
          `UPDATE trellis_asset_jobs
           SET status = 'queued', claimed_by = NULL, error_msg = ?, completed_at = NULL
           WHERE id = ?`,
        )
        .run(errorMsg, job.id);
      if (job.target_type === "item") {
        this.db
          .prepare("UPDATE item_catalog SET asset_status = 'queued' WHERE slug = ? AND asset_status != 'ready'")
          .run(job.target_slug);
      }
    } else {
      this.db
        .prepare(
          `UPDATE trellis_asset_jobs
           SET status = 'failed', claimed_by = COALESCE(claimed_by, ?), error_msg = ?, completed_at = ?
           WHERE id = ?`,
        )
        .run(input.worker_id, errorMsg, now, job.id);
      if (job.target_type === "item") {
        this.db.prepare("UPDATE item_catalog SET asset_status = 'failed' WHERE slug = ?").run(job.target_slug);
      }
    }
    let catalogItem: ItemCatalogEntry | null = null;
    if (job.target_type === "item") catalogItem = this.getCatalogItem(job.target_slug);
    const updated = this.getJobById(job.id);
    return updated ? { job: updated, catalog_item: catalogItem } : null;
  }

  snapshot(): Record<string, unknown> {
    return {
      available: this.available,
      catalog: this.listCatalog().length,
      recipes: this.listRecipesCount(),
    };
  }
}

/** De drie display-slots die Alder met place_item_display mag gebruiken. */
export type StoreSlotDisplay = Extract<StorageSlot, "roost_shelf" | "atelier_bench" | "world_placed">;

export { MAX_EFFECT_DEPTH, NEED_KEYS_V21 };
