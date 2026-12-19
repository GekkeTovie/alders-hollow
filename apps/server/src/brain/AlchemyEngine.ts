import fs from "node:fs";
import path from "node:path";
import {
  EffectModifiersSchema,
  ItemSlugSchema,
  VISUAL_FX_KNOWN,
  resolveCharacterVoice,
  type ActiveEffect,
  type AlchemyRecipe,
  type CharacterVoiceConfig,
  type CraftingStation,
  type EffectModifiers,
  type InventoryItem,
  type ItemCatalogEntry,
  type ItemCategory,
} from "@alders-hollow/shared";
import { z } from "zod";
import type { AppConfig } from "../config";
import type { LlmClientPort, V21Store, WorldStore } from "../contracts";
import { callStructured } from "./validation";

export interface AlchemyItemSeed {
  slug: string;
  name: string;
  category: ItemCategory;
  description: string;
  alchemy_tags: string[];
  effects: EffectModifiers;
  is_custom_invented?: boolean;
  invented_by?: string | null;
  trellis_prompt?: string | null;
  asset_status?: ItemCatalogEntry["asset_status"];
}

export interface AlchemyRecipeSeed {
  ingredients: string[];
  station: CraftingStation;
  result_item_slug: string;
  discovery_note: string;
}

export interface AlchemyEffectProfile {
  effect_key: string;
  label: string;
  duration_minutes: number;
  visual_fx: string;
}

export interface AlchemyConfigData {
  version: number;
  stations: Record<CraftingStation, { name: string; focus: string }>;
  items: AlchemyItemSeed[];
  recipes: AlchemyRecipeSeed[];
  effect_profiles: Record<string, AlchemyEffectProfile>;
  emergent: {
    backfire_chance: number;
    default_duration_minutes: number;
    default_visual_fx: string;
    backfire_visual_fx: string[];
    name_prefixes: string[];
    name_suffixes: string[];
    name_adjectives: string[];
  };
}

export interface AlchemyOperationResult {
  ok: boolean;
  action?: string;
  error?: string;
  item?: InventoryItem | ItemCatalogEntry;
  inventory_item?: InventoryItem;
  recipe?: AlchemyRecipe;
  effect?: ActiveEffect;
  note?: string;
}

export interface BrewInput {
  ingredients: string[];
  station?: CraftingStation;
  day: number;
}

export interface CraftInput {
  station: CraftingStation;
  ingredients: string[];
  day: number;
}

export interface PlaceInput {
  item_slug: string;
  storage_slot: "roost_shelf" | "atelier_bench" | "world_placed";
  day: number;
  placed_pos?: { x: number; y: number; z: number } | null;
}

export interface GiveTikInput {
  item_slug: string;
  day: number;
}

const STATIONS: CraftingStation[] = ["atelier", "sound_corner", "terminal_cafe", "roost"];
const DISPLAY_SLOTS = ["roost_shelf", "atelier_bench", "world_placed"] as const;

const DEFAULT_CONFIG: AlchemyConfigData = {
  version: 1,
  stations: {
    atelier: { name: "Alchemy Atelier", focus: "Brew potions, distill reagents, grind herbs, and mix custom pigments." },
    sound_corner: { name: "Sound Corner", focus: "Combine metal, glass, and wire into acoustic resonators and calming chimes." },
    terminal_cafe: { name: "The Old Terminal", focus: "Burn scripts, art, and data onto physical floppy disks for Spark." },
    roost: { name: "The Roost", focus: "Steep calming tea, catalog finds, and shelve favorite potions or Tik's trinkets." },
  },
  items: [],
  recipes: [],
  effect_profiles: {},
  emergent: {
    backfire_chance: 0.25,
    default_duration_minutes: 40,
    default_visual_fx: "warm_amber_motes",
    backfire_visual_fx: ["soot_cloud", "hiccup_mist"],
    name_prefixes: ["Moon", "Copper", "Moss", "Soot", "Pale", "Quiet", "Night", "Glass", "Tidal", "Hollow"],
    name_suffixes: ["Tonic", "Draught", "Elixir", "Mist", "Tincture", "Cordial", "Vapour", "Brew"],
    name_adjectives: ["Second", "Soft", "Crooked", "Bright", "Patient", "Bitter", "Wandering", "Orbital"],
  },
};

export function alchemyConfigPath(rootDir: string): string {
  return path.join(rootDir, "apps", "server", "config", "alchemy.json");
}

export function loadAlchemyConfig(rootDir: string): AlchemyConfigData {
  try {
    const filePath = alchemyConfigPath(rootDir);
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<AlchemyConfigData>;
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        stations: { ...DEFAULT_CONFIG.stations, ...(parsed.stations ?? {}) },
        items: parsed.items ?? [],
        recipes: parsed.recipes ?? [],
        effect_profiles: parsed.effect_profiles ?? {},
        emergent: { ...DEFAULT_CONFIG.emergent, ...(parsed.emergent ?? {}) },
      };
    }
  } catch {
    // fall back to the minimal built-in table
  }
  return DEFAULT_CONFIG;
}

export function slugifyAlchemyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);
  const candidate = base.length >= 2 ? base : "alchemy-item";
  return ItemSlugSchema.safeParse(candidate).success ? candidate : `item-${Math.abs(hashString(name)) % 100000}`;
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Deduplicate, trim and sort ingredient slugs into a canonical recipe order. */
export function canonicalIngredients(ingredients: string[]): string[] {
  return [...new Set(ingredients.map((slug) => slug.trim().toLowerCase()).filter(Boolean))].sort();
}

function v21(store: WorldStore): Partial<V21Store> {
  return store as Partial<V21Store>;
}

const EmergentPotionSchema = z
  .object({
    name: z.string().trim().min(3).max(80),
    description: z.string().trim().min(10).max(400),
    lore_note: z.string().trim().max(300).optional().default(""),
    alchemy_tags: z.array(z.string().trim().min(1).max(40)).max(8),
    effect_key: z.string().trim().regex(/^[a-z0-9_]{2,40}$/),
    effect_label: z.string().trim().min(2).max(80),
    visual_fx: z.enum(VISUAL_FX_KNOWN),
    modifiers: EffectModifiersSchema,
    duration_minutes: z.number().int().min(5).max(180),
    backfire: z.boolean(),
  })
  .strict();

type EmergentPotion = z.output<typeof EmergentPotionSchema>;

export interface AlchemyEngineOptions {
  config: Pick<AppConfig, "rootDir"> | { rootDir: string };
  store: WorldStore;
  llm?: LlmClientPort;
  nowMs?: () => number;
  /** Inject a test catalog instead of reading apps/server/config/alchemy.json. */
  alchemyConfig?: AlchemyConfigData;
  /** Optional voice override; otherwise read from config.character.character_voice. */
  voice?: CharacterVoiceConfig;
}

export class AlchemyEngine {
  private readonly config: AlchemyConfigData;
  private readonly store: WorldStore;
  private readonly llm?: LlmClientPort;
  private readonly nowMs: () => number;
  private readonly voiceConfig?: CharacterVoiceConfig;
  private seeded = false;

  constructor(options: AlchemyEngineOptions) {
    this.config = options.alchemyConfig ?? loadAlchemyConfig(options.config.rootDir);
    this.store = options.store;
    this.llm = options.llm;
    this.nowMs = options.nowMs ?? (() => Date.now());
    const maybeCharacter = (options.config as { character?: { character_voice?: CharacterVoiceConfig } }).character;
    this.voiceConfig = options.voice ?? maybeCharacter?.character_voice;
  }

  private nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }

  private requireStore(): V21Store {
    const store = v21(this.store);
    if (
      !store.getItemCatalogEntry ||
      !store.upsertItemCatalog ||
      !store.listInventory ||
      !store.addInventoryItem ||
      !store.consumeInventoryItem
    ) {
      throw new Error("v2.1 inventory store methods are unavailable");
    }
    return store as V21Store;
  }

  getConfig(): AlchemyConfigData {
    return this.config;
  }

  /** Insert seed catalog items and known recipes idempotently. */
  ensureSeeded(day = 1): void {
    if (this.seeded) return;
    const store = this.requireStore();
    for (const seed of this.config.items) {
      if (!store.getItemCatalogEntry(seed.slug)) {
        store.upsertItemCatalog({
          slug: seed.slug,
          name: seed.name,
          category: seed.category,
          description: seed.description,
          alchemy_tags: seed.alchemy_tags,
          effects: seed.effects,
          is_custom_invented: seed.is_custom_invented ?? false,
          invented_by: seed.invented_by ?? null,
          trellis_prompt: seed.trellis_prompt ?? null,
          asset_status: seed.asset_status ?? "placeholder",
          created_day: day,
          created_at: this.nowIso(),
        });
      }
    }
    for (const recipe of this.config.recipes) {
      const ingredients = canonicalIngredients(recipe.ingredients);
      if (!store.findAlchemyRecipe(ingredients, recipe.station)) {
        if (!store.getItemCatalogEntry(recipe.result_item_slug)) continue;
        if (ingredients.some((slug) => !store.getItemCatalogEntry(slug))) continue;
        store.upsertAlchemyRecipe({
          ingredients,
          station: recipe.station,
          result_item_slug: recipe.result_item_slug,
          discovery_note: recipe.discovery_note,
          discovered_day: day,
          increment: false,
        });
      }
    }
    this.seeded = true;
  }

  /** Register a new catalog item or update a known one. */
  registerItem(entry: Omit<AlchemyItemSeed, "slug"> & { slug?: string }, day: number): ItemCatalogEntry {
    const store = this.requireStore();
    const slug = entry.slug ?? slugifyAlchemyName(entry.name);
    return store.upsertItemCatalog({
      slug,
      name: entry.name,
      category: entry.category,
      description: entry.description,
      alchemy_tags: entry.alchemy_tags,
      effects: entry.effects,
      is_custom_invented: entry.is_custom_invented ?? false,
      invented_by: entry.invented_by ?? null,
      trellis_prompt: entry.trellis_prompt ?? null,
      asset_status: entry.asset_status ?? "placeholder",
      created_day: day,
      created_at: this.nowIso(),
    });
  }

  /** Add any catalog item to inventory, queuing its TRELLIS asset job on first acquisition. */
  acquire(input: {
    item_slug: string;
    quantity?: number;
    source: InventoryItem["source"];
    source_note?: string | null;
    day: number;
    storage_slot?: InventoryItem["storage_slot"];
    placed_pos?: { x: number; y: number; z: number } | null;
    item?: Omit<AlchemyItemSeed, "slug"> & { slug?: string };
  }): InventoryItem {
    this.ensureSeeded(input.day);
    const store = this.requireStore();
    if (!store.getItemCatalogEntry(input.item_slug)) {
      if (input.item) this.registerItem({ ...input.item, slug: input.item_slug }, input.day);
      else throw new Error(`Unknown item: ${input.item_slug}`);
    }
    return store.addInventoryItem({
      item_slug: input.item_slug,
      quantity: input.quantity ?? 1,
      storage_slot: input.storage_slot ?? "satchel",
      placed_pos: input.placed_pos ?? null,
      source: input.source,
      source_note: input.source_note ?? null,
      acquired_day: input.day,
    });
  }

  satchelCounts(): Record<string, number> {
    const store = v21(this.store);
    const counts: Record<string, number> = {};
    for (const item of store.listInventory?.({ slot: "satchel" }) ?? []) {
      counts[item.item_slug] = (counts[item.item_slug] ?? 0) + item.quantity;
    }
    return counts;
  }

  private hasIngredients(ingredients: string[]): { ok: true } | { ok: false; missing: string[] } {
    const counts = this.satchelCounts();
    const needed: Record<string, number> = {};
    for (const slug of ingredients) needed[slug] = (needed[slug] ?? 0) + 1;
    const missing = Object.entries(needed)
      .filter(([slug, qty]) => (counts[slug] ?? 0) < qty)
      .map(([slug]) => slug);
    return missing.length === 0 ? { ok: true } : { ok: false, missing };
  }

  private consumeIngredients(ingredients: string[]): boolean {
    const store = this.requireStore();
    const canonical = canonicalIngredients(ingredients);
    if (!this.hasIngredients(canonical).ok) return false;
    for (const slug of canonical) {
      if (!store.consumeInventoryItem(slug, 1, "satchel")) return false;
    }
    return true;
  }

  private recipeFromConfig(ingredients: string[], station: CraftingStation): AlchemyRecipeSeed | null {
    const wanted = canonicalIngredients(ingredients).join("|");
    for (const recipe of this.config.recipes) {
      if (recipe.station !== station) continue;
      if (canonicalIngredients(recipe.ingredients).join("|") === wanted) return recipe;
    }
    return null;
  }

  inventorySummary(limit = 6): string[] {
    const store = v21(this.store);
    const rows = store.listInventory?.({ slot: "satchel" }) ?? [];
    return rows
      .slice(0, Math.max(0, limit))
      .map((row) => `${row.item.name} x${row.quantity}`);
  }

  inventoryItems(): InventoryItem[] {
    return v21(this.store).listInventory?.() ?? [];
  }

  activeEffects(nowIso?: string): ActiveEffect[] {
    return v21(this.store).listActiveEffects?.(nowIso ?? this.nowIso()) ?? [];
  }

  knownRecipesCount(): number {
    try {
      const store = v21(this.store);
      const dbCount = store.listAlchemyRecipes?.().length ?? 0;
      return Math.max(dbCount, this.config.recipes.length);
    } catch {
      return 0;
    }
  }

  effectProfileFor(item: Pick<ItemCatalogEntry, "slug" | "name" | "category">): AlchemyEffectProfile {
    const configured = this.config.effect_profiles[item.slug];
    if (configured) return configured;
    const visual = item.category === "potion_concoction" ? this.config.emergent.default_visual_fx : "none";
    return {
      effect_key: `${slugifyAlchemyName(item.name).replace(/-/g, "_").slice(0, 40)}_effect`,
      label: item.name,
      duration_minutes: this.config.emergent.default_duration_minutes,
      visual_fx: visual,
    };
  }

  private startEffect(item: ItemCatalogEntry, profile: AlchemyEffectProfile): ActiveEffect | null {
    const store = this.requireStore();
    const modifiers = item.effects ?? {};
    const hasModifiers =
      Object.keys(modifiers).length > 0 ||
      profile.visual_fx !== "none" ||
      item.category === "potion_concoction" ||
      item.category === "food_drink";
    if (!hasModifiers) return null;
    const startedAt = new Date(this.nowMs());
    const expiresAt = new Date(startedAt.getTime() + Math.max(1, profile.duration_minutes) * 60_000);
    return store.insertActiveEffect({
      effect_key: profile.effect_key,
      source_item_slug: item.slug,
      label: profile.label,
      modifiers,
      visual_fx: profile.visual_fx === "none" ? null : profile.visual_fx,
      started_at: startedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
    });
  }

  /** Consume one food/drink/potion from the satchel and start its timed effect. */
  consume(itemSlug: string, _day?: number): AlchemyOperationResult {
    const store = this.requireStore();
    const item = store.getItemCatalogEntry(itemSlug);
    if (!item) return { ok: false, action: "eat_drink_item", error: `Unknown item: ${itemSlug}` };
    if (item.category !== "food_drink" && item.category !== "potion_concoction") {
      return { ok: false, action: "eat_drink_item", error: `${item.name} is not consumable` };
    }
    const consumed = store.consumeInventoryItem(itemSlug, 1, "satchel");
    if (!consumed) return { ok: false, action: "eat_drink_item", error: `Alder does not carry ${item.name}` };
    const effect = this.startEffect(item, this.effectProfileFor(item)) ?? undefined;
    return {
      ok: true,
      action: "eat_drink_item",
      item,
      effect,
      note: `${item.name} consumed${effect ? `; ${effect.label} is active` : ""}.`,
    };
  }

  /** Use an item: consumables are consumed, crafted items grant an effect without being used up. */
  useItem(itemSlug: string, day?: number): AlchemyOperationResult {
    const store = this.requireStore();
    const item = store.getItemCatalogEntry(itemSlug);
    if (!item) return { ok: false, action: "use_item", error: `Unknown item: ${itemSlug}` };
    if (item.category === "food_drink" || item.category === "potion_concoction") {
      return { ...this.consume(itemSlug, day), action: "use_item" };
    }
    const owned = this.satchelCounts()[itemSlug] ?? 0;
    if (owned <= 0) return { ok: false, action: "use_item", error: `Alder does not carry ${item.name}` };
    if (item.category === "crafted_item") {
      const effect = this.startEffect(item, this.effectProfileFor(item)) ?? undefined;
      return {
        ok: true,
        action: "use_item",
        item,
        effect,
        note: `${item.name} is active${effect ? `: ${effect.label}` : ""}.`,
      };
    }
    if (item.category === "ingredient") {
      return { ok: false, action: "use_item", error: `${item.name} is an ingredient; brew or craft with it instead` };
    }
    return { ok: true, action: "use_item", item, note: `${item.name}: Alder turns it over and studies the details.` };
  }

  private deterministicPotion(ingredients: string[], items: ItemCatalogEntry[], hash: number): EmergentPotion {
    const em = this.config.emergent;
    const prefix = em.name_prefixes[hash % em.name_prefixes.length] ?? "Hollow";
    const adjective = em.name_adjectives[(hash >>> 5) % em.name_adjectives.length] ?? "Quiet";
    const suffix = em.name_suffixes[(hash >>> 11) % em.name_suffixes.length] ?? "Tonic";
    const backfire = (hash % 1000) / 1000 < em.backfire_chance;
    const name = `${prefix} ${adjective} ${suffix}`;
    const visualPool = backfire && em.backfire_visual_fx.length > 0 ? em.backfire_visual_fx : [em.default_visual_fx];
    const visual = visualPool[(hash >>> 17) % visualPool.length] ?? "none";
    const tags = [...new Set(items.flatMap((item) => item.alchemy_tags).slice(0, 6))];
    if (backfire) tags.push("backfire");
    const description = backfire
      ? `A ${visual.replace(/_/g, " ")} brew made from ${items.map((i) => i.name.toLowerCase()).join(", ")}; it goes down badly in a minor, memorable way.`
      : `A clear ${visual.replace(/_/g, " ") || "alchemical"} potion made from ${items.map((i) => i.name.toLowerCase()).join(", ")}; it settles the mind with a faint mineral aftertaste.`;
    const modifiers: EffectModifiers = backfire
      ? { need_deltas: { quiet: -0.05 }, mood_delta: -0.08, energy_delta: -0.04 }
      : {
          need_deltas: { quiet: 0.12, rest: 0.06 },
          mood_delta: 0.1,
          energy_delta: 0.05,
          creativity_boost: 0.08,
        };
    return {
      name,
      description,
      lore_note: `Alder first mixed ${items.map((i) => i.name).join(" + ")} in the Alchemy Atelier.`,
      alchemy_tags: tags.slice(0, 8),
      effect_key: `emergent_${slugifyAlchemyName(name).replace(/-/g, "_").slice(0, 32)}`,
      effect_label: name,
      visual_fx: (VISUAL_FX_KNOWN as readonly string[]).includes(visual) ? (visual as EmergentPotion["visual_fx"]) : "sparkle",
      modifiers,
      duration_minutes: em.default_duration_minutes,
      backfire,
    };
  }

  private async resolveEmergent(
    ingredients: string[],
    station: CraftingStation,
    items: ItemCatalogEntry[],
    hash: number,
  ): Promise<EmergentPotion> {
    const deterministic = this.deterministicPotion(ingredients, items, hash);
    if (!this.llm || !this.llm.getStatus().enabled) return deterministic;
    const voice = resolveCharacterVoice(this.voiceConfig);
    const system = [
      "You are the naming voice for Alder's Hollow. Give one new emergent potion a name, description and lore from the listed ingredients and the engine outcome.",
      `Voice stance (${voice.label}): ${voice.guidance}`,
      "Let the voice color only the name, description and lore_note. Never change the effect, backfire, duration, visual_fx or stats: copy the engine outcome values exactly into the effect fields.",
      "Answer only with valid JSON matching this exact schema:",
      '{"name":string(3-80),"description":string(10-400),"lore_note":string(0-300),"alchemy_tags":string[] max 8,"effect_key":string(2-40),"effect_label":string(2-80),"visual_fx":"warm_amber_motes"|"sleepy_steam"|"soot_cloud"|"hiccup_mist"|"sparkle"|"none","modifiers":{},"duration_minutes":integer(5-180),"backfire":boolean}',
      "Never use Dutch. Never mention AI. Own the potion like a midnight alchemist with a reputation to keep.",
    ].join("\n");
    try {
      const result = await callStructured(this.llm, {
        tier: "small",
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: JSON.stringify({
              station,
              ingredients: items.map((item) => ({
                slug: item.slug,
                name: item.name,
                category: item.category,
                tags: item.alchemy_tags,
                description: item.description.slice(0, 120),
              })),
              engine_outcome: {
                backfire: deterministic.backfire,
                visual_fx: deterministic.visual_fx,
                duration_minutes: deterministic.duration_minutes,
                effect_key: deterministic.effect_key,
                modifiers: deterministic.modifiers,
                suggested_effect_label: deterministic.effect_label,
              },
            }),
          },
        ],
        schema: EmergentPotionSchema,
        maxTokens: 300,
        temperature: 0.8,
        label: "emergent_alchemy",
      });
      // The LLM supplies name, description, lore and tags only; every outcome
      // (effect key, modifiers, visual_fx, duration, backfire) stays deterministic.
      return {
        ...deterministic,
        name: result.value.name,
        description: result.value.description,
        lore_note: result.value.lore_note || deterministic.lore_note,
        alchemy_tags: result.value.alchemy_tags.length > 0 ? result.value.alchemy_tags : deterministic.alchemy_tags,
        effect_label: result.value.name,
      };
    } catch {
      return deterministic;
    }
  }

  async brew(input: BrewInput): Promise<AlchemyOperationResult> {
    this.ensureSeeded(input.day);
    const store = this.requireStore();
    const station = input.station ?? "atelier";
    if (station !== "atelier") {
      return { ok: false, action: "brew_potion", error: "Potions can only be brewed at the Alchemy Atelier" };
    }
    const ingredients = canonicalIngredients(input.ingredients ?? []);
    if (ingredients.length < 2 || ingredients.length > 3) {
      return { ok: false, action: "brew_potion", error: "Brewing needs 2-3 distinct ingredients" };
    }
    const items: ItemCatalogEntry[] = [];
    for (const slug of ingredients) {
      const item = store.getItemCatalogEntry(slug);
      if (!item) return { ok: false, action: "brew_potion", error: `Unknown ingredient: ${slug}` };
      items.push(item);
    }
    const owned = this.hasIngredients(ingredients);
    if (!owned.ok) return { ok: false, action: "brew_potion", error: `Missing ingredients: ${owned.missing.join(", ")}` };

    const known = this.recipeFromConfig(ingredients, station) ?? store.findAlchemyRecipe(ingredients, station);
    if (known) {
      if (!this.consumeIngredients(ingredients)) {
        return { ok: false, action: "brew_potion", error: "Could not consume the ingredients" };
      }
      const inventoryItem = this.acquire({
        item_slug: known.result_item_slug,
        quantity: 1,
        source: "brewed",
        source_note: `Brewed at the Alchemy Atelier from ${ingredients.join(", ")}`,
        day: input.day,
      });
      const recipe = store.upsertAlchemyRecipe({
        ingredients,
        station,
        result_item_slug: known.result_item_slug,
        discovery_note: known.discovery_note,
        discovered_day: input.day,
        increment: true,
      });
      return {
        ok: true,
        action: "brew_potion",
        inventory_item: inventoryItem,
        item: inventoryItem.item,
        recipe,
        note: `Brewed ${inventoryItem.item.name}.`,
      };
    }

    const hash = hashString(`${station}|${ingredients.join("|")}`);
    const potion = await this.resolveEmergent(ingredients, station, items, hash);
    if (!this.consumeIngredients(ingredients)) {
      return { ok: false, action: "brew_potion", error: "Could not consume the ingredients" };
    }
    let slug = slugifyAlchemyName(potion.name);
    if (store.getItemCatalogEntry(slug)) slug = `${slug.slice(0, 49)}-${hash % 1000}`;
    const trellisPrompt = `A low-poly handheld alchemy potion bottle for "${potion.name}": ${potion.description}`.slice(0, 1000);
    const catalog = this.registerItem(
      {
        slug,
        name: potion.name,
        category: "potion_concoction",
        description: potion.description,
        alchemy_tags: potion.alchemy_tags,
        effects: potion.modifiers,
        is_custom_invented: true,
        invented_by: "Alder",
        trellis_prompt: trellisPrompt,
        asset_status: "placeholder",
      },
      input.day,
    );
    const inventoryItem = this.acquire({
      item_slug: catalog.slug,
      quantity: 1,
      source: "brewed",
      source_note: potion.lore_note || `Invented at the Alchemy Atelier from ${items.map((i) => i.name).join(", ")}`,
      day: input.day,
    });
    const recipe = store.upsertAlchemyRecipe({
      ingredients,
      station,
      result_item_slug: catalog.slug,
      discovery_note: potion.lore_note || `${potion.name}: ${potion.description}`.slice(0, 300),
      discovered_day: input.day,
      increment: false,
    });
    return {
      ok: true,
      action: "brew_potion",
      inventory_item: inventoryItem,
      item: catalog,
      recipe,
      note: `Invented ${catalog.name}${potion.backfire ? " (a mild backfire)" : ""}.`,
    };
  }

  private deterministicCrafted(station: CraftingStation, items: ItemCatalogEntry[], hash: number): {
    name: string;
    description: string;
    effects: EffectModifiers;
    tags: string[];
  } {
    const first = items[0];
    const ingredientNames = items.map((i) => i.name).join(" + ");
    switch (station) {
      case "sound_corner":
        return {
          name: `${first?.name ?? "Glass"} Resonator`,
          description: `A small acoustic piece built from ${ingredientNames}; it catches quiet sounds and holds them steady.`,
          effects: { creativity_boost: 0.12, focus_boost: 0.1 },
          tags: ["acoustic", "sound", "crafted"],
        };
      case "terminal_cafe":
        return {
          name: `${first?.name ?? "Copper"} Data Disk`,
          description: `A physical disk carrying a tiny script distilled from ${ingredientNames}, ready for Spark.`,
          effects: { focus_boost: 0.1, creativity_boost: 0.06 },
          tags: ["terminal", "floppy", "script"],
        };
      case "roost":
        return {
          name: `${first?.name ?? "Herb"} Sachet`,
          description: `A dry sachet steeped from ${ingredientNames}; it makes the Roost feel a little softer.`,
          effects: { need_deltas: { quiet: 0.1 }, mood_delta: 0.05 },
          tags: ["roost", "calm", "sachet"],
        };
      case "atelier":
      default:
        return {
          name: `${first?.name ?? "Night"} ${hash % 2 === 0 ? "Pigment" : "Compound"}`,
          description: `A thick pigment ground from ${ingredientNames}; it dries with a faint alchemical gleam.`,
          effects: { creativity_boost: 0.12 },
          tags: ["pigment", "atelier", "crafted"],
        };
    }
  }

  async craft(input: CraftInput): Promise<AlchemyOperationResult> {
    this.ensureSeeded(input.day);
    const store = this.requireStore();
    if (!STATIONS.includes(input.station)) {
      return { ok: false, action: "craft_at_station", error: "Unknown crafting station" };
    }
    const ingredients = canonicalIngredients(input.ingredients ?? []);
    if (ingredients.length < 1 || ingredients.length > 3) {
      return { ok: false, action: "craft_at_station", error: "Crafting needs 1-3 distinct ingredients" };
    }
    const items: ItemCatalogEntry[] = [];
    for (const slug of ingredients) {
      const item = store.getItemCatalogEntry(slug);
      if (!item) return { ok: false, action: "craft_at_station", error: `Unknown ingredient: ${slug}` };
      items.push(item);
    }
    const owned = this.hasIngredients(ingredients);
    if (!owned.ok) return { ok: false, action: "craft_at_station", error: `Missing ingredients: ${owned.missing.join(", ")}` };

    const known = this.recipeFromConfig(ingredients, input.station) ?? store.findAlchemyRecipe(ingredients, input.station);
    if (known) {
      if (!this.consumeIngredients(ingredients)) {
        return { ok: false, action: "craft_at_station", error: "Could not consume the ingredients" };
      }
      const inventoryItem = this.acquire({
        item_slug: known.result_item_slug,
        quantity: 1,
        source: "crafted",
        source_note: `Crafted at ${input.station} from ${ingredients.join(", ")}`,
        day: input.day,
      });
      const recipe = store.upsertAlchemyRecipe({
        ingredients,
        station: input.station,
        result_item_slug: known.result_item_slug,
        discovery_note: known.discovery_note,
        discovered_day: input.day,
        increment: true,
      });
      return { ok: true, action: "craft_at_station", inventory_item: inventoryItem, item: inventoryItem.item, recipe };
    }

    const hash = hashString(`${input.station}|${ingredients.join("|")}`);
    const crafted = this.deterministicCrafted(input.station, items, hash);
    if (!this.consumeIngredients(ingredients)) {
      return { ok: false, action: "craft_at_station", error: "Could not consume the ingredients" };
    }
    let slug = slugifyAlchemyName(crafted.name);
    if (store.getItemCatalogEntry(slug)) slug = `${slug.slice(0, 49)}-${hash % 1000}`;
    const catalog = this.registerItem(
      {
        slug,
        name: crafted.name,
        category: "crafted_item",
        description: crafted.description,
        alchemy_tags: crafted.tags,
        effects: crafted.effects,
        is_custom_invented: true,
        invented_by: "Alder",
        trellis_prompt: `A low-poly handmade crafted item for "${crafted.name}": ${crafted.description}`.slice(0, 1000),
        asset_status: "placeholder",
      },
      input.day,
    );
    const inventoryItem = this.acquire({
      item_slug: catalog.slug,
      quantity: 1,
      source: "crafted",
      source_note: `Crafted at ${input.station} from ${items.map((i) => i.name).join(", ")}`,
      day: input.day,
    });
    let recipe: AlchemyRecipe | undefined;
    if (ingredients.length >= 2) {
      recipe = store.upsertAlchemyRecipe({
        ingredients,
        station: input.station,
        result_item_slug: catalog.slug,
        discovery_note: crafted.description.slice(0, 300),
        discovered_day: input.day,
        increment: false,
      });
    }
    return { ok: true, action: "craft_at_station", inventory_item: inventoryItem, item: catalog, recipe };
  }

  place(input: PlaceInput): AlchemyOperationResult {
    this.ensureSeeded(input.day);
    const store = this.requireStore();
    if (!(DISPLAY_SLOTS as readonly string[]).includes(input.storage_slot)) {
      return { ok: false, action: "place_item_display", error: "Choose roost_shelf, atelier_bench, or world_placed" };
    }
    const item = store.getItemCatalogEntry(input.item_slug);
    if (!item) return { ok: false, action: "place_item_display", error: `Unknown item: ${input.item_slug}` };
    const placed =
      input.storage_slot === "world_placed" && input.placed_pos
        ? input.placed_pos
        : input.storage_slot === "roost_shelf"
          ? { x: 0, y: 1.1, z: 0 }
          : input.storage_slot === "atelier_bench"
            ? { x: 0, y: 0.9, z: 0 }
            : { x: 0, y: 0, z: 0 };
    const moved = store.moveInventoryItem(input.item_slug, input.storage_slot, placed, 1);
    if (!moved) return { ok: false, action: "place_item_display", error: `Alder does not carry ${item.name}` };
    return { ok: true, action: "place_item_display", inventory_item: moved, item: moved.item, note: `Placed ${item.name} at ${input.storage_slot}.` };
  }

  giveToTik(input: GiveTikInput): AlchemyOperationResult {
    this.ensureSeeded(input.day);
    const store = this.requireStore();
    const item = store.getItemCatalogEntry(input.item_slug);
    if (!item) return { ok: false, action: "give_item_tik", error: `Unknown item: ${input.item_slug}` };
    if (!store.consumeInventoryItem(input.item_slug, 1, "satchel")) {
      return { ok: false, action: "give_item_tik", error: `Alder does not carry ${item.name}` };
    }
    return { ok: true, action: "give_item_tik", item, note: `Alder gives ${item.name} to Tik.` };
  }

  /** Dispatch a v2.1 inventory/alchemy action with strict parameter checks. */
  async applyAction(action: string, params: Record<string, unknown>, day: number): Promise<AlchemyOperationResult> {
    switch (action) {
      case "inspect_inventory": {
        const summary = this.inventorySummary(8);
        return { ok: true, action, note: summary.length > 0 ? summary.join(", ") : "Alder's satchel is empty." };
      }
      case "use_item":
        return this.useItem(String(params.item_slug ?? ""), day);
      case "eat_drink_item":
        return this.consume(String(params.item_slug ?? ""), day);
      case "brew_potion":
        return this.brew({
          ingredients: Array.isArray(params.ingredients) ? (params.ingredients as string[]) : [],
          station: typeof params.station === "string" ? (params.station as CraftingStation) : "atelier",
          day,
        });
      case "craft_at_station":
        return this.craft({
          station: String(params.station ?? "") as CraftingStation,
          ingredients: Array.isArray(params.ingredients) ? (params.ingredients as string[]) : [],
          day,
        });
      case "place_item_display":
        return this.place({
          item_slug: String(params.item_slug ?? ""),
          storage_slot: String(params.storage_slot ?? "") as PlaceInput["storage_slot"],
          day,
          placed_pos:
            params.placed_pos && typeof params.placed_pos === "object"
              ? (params.placed_pos as { x: number; y: number; z: number })
              : null,
        });
      case "give_item_tik":
        return this.giveToTik({ item_slug: String(params.item_slug ?? ""), day });
      default:
        return { ok: false, action, error: `Not an inventory/alchemy action: ${action}` };
    }
  }
}
