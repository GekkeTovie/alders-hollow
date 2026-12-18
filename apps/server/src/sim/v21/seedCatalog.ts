import type { EffectModifiers, ItemCategory } from "@alders-hollow/shared";

export interface SeedItemDef {
  slug: string;
  name: string;
  category: ItemCategory;
  description: string;
  alchemy_tags: string[];
  effects: EffectModifiers;
  trellis_prompt: string;
  /** Fase 2 additieve velden. */
  item_kind?: string;
  base_value?: number;
  rarity?: "common" | "uncommon" | "rare";
  enchant_slots?: number;
  stats?: Record<string, number>;
}

/** Default referentiewaarde in Embers per seed-item (Fase 2). */
export const SEED_BASE_VALUES: Record<string, number> = {
  night_dew: 3,
  glow_powder: 3,
  pond_water: 1,
  copper_wire: 2,
  glass_shard: 2,
  ink: 2,
  moss: 2,
  moon_cap_mushroom: 3,
  strange_stone: 5,
  dried_leaf: 1,
  herbal_leaf: 2,
  river_moss: 2,
  iron_ore: 3,
  copper_scrap: 2,
  wood: 1,
  leather_scrap: 2,
  charcoal: 2,
  soot: 1,
  sludge: 1,
  rune_dust: 4,
  soot_puff: 2,
  hiccup_mist: 2,
  herbal_tea: 4,
  sour_sweets: 3,
  honey_pastry: 4,
  moon_elixir: 5,
  parchment_paper: 3,
  brass_button: 2,
  stray_feather: 1,
  glass_bead: 2,
  old_ticket: 1,
};

export function seedItemKind(item: Pick<SeedItemDef, "item_kind" | "category">): string {
  if (item.item_kind) return item.item_kind;
  if (item.category === "ingredient" || item.category === "food_drink") return "material";
  if (item.category === "potion_concoction") return "potion";
  return "misc";
}

const style = (name: string, category: ItemCategory, description: string): string =>
  `Low-poly alchemy game prop of ${name} (${category}): ${description}`.slice(0, 900);

/**
 * Canonical English starter catalog. Items are seeded with INSERT OR IGNORE so
 * Session 1 or an older database can add more without losing custom brews.
 * A TRELLIS job is only queued when Alder actually acquires/creates an item.
 */
export const SEED_ITEMS: SeedItemDef[] = [
  {
    slug: "night_dew",
    name: "Night Dew",
    category: "ingredient",
    description: "Cold dew gathered from a dark leaf before dawn.",
    alchemy_tags: ["dew", "water", "night", "calm"],
    effects: {},
    trellis_prompt: style("Night Dew", "ingredient", "a tiny stoppered vial of cold blue dew"),
  },
  {
    slug: "glow_powder",
    name: "Glow Powder",
    category: "ingredient",
    description: "Pale amber powder that keeps a faint glow in the dark.",
    alchemy_tags: ["glow", "amber", "light"],
    effects: {},
    trellis_prompt: style("Glow Powder", "ingredient", "a small clay dish of softly glowing amber powder"),
  },
  {
    slug: "pond_water",
    name: "Pond Water",
    category: "ingredient",
    description: "Still water from the Hollow pond, with a green mineral smell.",
    alchemy_tags: ["water", "pond", "calm"],
    effects: {},
    trellis_prompt: style("Pond Water", "ingredient", "a round corked bottle of green pond water"),
  },
  {
    slug: "copper_wire",
    name: "Copper Wire",
    category: "ingredient",
    description: "A thin coil of copper wire, twisted into a small loop.",
    alchemy_tags: ["copper", "metal", "clockwork"],
    effects: {},
    trellis_prompt: style("Copper Wire", "ingredient", "a neat coil of warm copper wire"),
  },
  {
    slug: "glass_shard",
    name: "Glass Shard",
    category: "ingredient",
    description: "A smooth piece of blue-green bottle glass, polished by sand.",
    alchemy_tags: ["glass", "sound", "sharp"],
    effects: {},
    trellis_prompt: style("Glass Shard", "ingredient", "a small curved shard of blue-green bottle glass"),
  },
  {
    slug: "ink",
    name: "Oak Gall Ink",
    category: "ingredient",
    description: "Dark iron-gall ink that dries slow and smells of old books.",
    alchemy_tags: ["ink", "writing", "dark"],
    effects: {},
    trellis_prompt: style("Oak Gall Ink", "ingredient", "a squat ink bottle with a black stopper"),
  },
  {
    slug: "moss",
    name: "Soft Moss",
    category: "ingredient",
    description: "A damp tuft of moss from the north side of an old wall.",
    alchemy_tags: ["moss", "green", "herbal", "calm"],
    effects: {},
    trellis_prompt: style("Soft Moss", "ingredient", "a small bundle of soft green moss tied with twine"),
  },
  {
    slug: "moon_cap_mushroom",
    name: "Moon-cap Mushroom",
    category: "ingredient",
    description: "A small pale mushroom with a crescent-shaped cap.",
    alchemy_tags: ["mushroom", "herbal", "night", "sleep"],
    effects: {},
    trellis_prompt: style("Moon-cap Mushroom", "ingredient", "a pale crescent-capped mushroom on a bed of moss"),
  },
  {
    slug: "strange_stone",
    name: "Strange Stone",
    category: "ingredient",
    description: "A heavy stone with one groove too straight to be natural.",
    alchemy_tags: ["stone", "mystery", "focus"],
    effects: {},
    trellis_prompt: style("Strange Stone", "ingredient", "a dark heavy stone with a single carved groove"),
  },
  {
    slug: "dried_leaf",
    name: "Dried Leaf",
    category: "ingredient",
    description: "A brittle amber leaf that still smells of late autumn.",
    alchemy_tags: ["herbal", "autumn", "quiet"],
    effects: {},
    trellis_prompt: style("Dried Leaf", "ingredient", "a curled amber autumn leaf, dry and fragile"),
  },
  {
    slug: "herbal_tea",
    name: "Herbal Tea",
    category: "food_drink",
    description: "Warm tea of mint and dried leaves in a chipped cup.",
    alchemy_tags: ["tea", "calm", "herbal", "warm"],
    effects: { need_deltas: { quiet: 0.16, rest: 0.12 }, mood_delta: 0.06 },
    trellis_prompt: style("Herbal Tea", "food_drink", "a chipped ceramic cup of steaming herbal tea"),
  },
  {
    slug: "sour_sweets",
    name: "Sour Sweets",
    category: "food_drink",
    description: "A paper bag of sharp citrus sweets that make the beak pucker.",
    alchemy_tags: ["sweets", "sour", "focus"],
    effects: { need_deltas: { curiosity: 0.12, stimulation: 0.1 }, mood_delta: 0.08 },
    trellis_prompt: style("Sour Sweets", "food_drink", "a small paper bag of bright sour candies"),
  },
  {
    slug: "honey_pastry",
    name: "Honey Pastry",
    category: "food_drink",
    description: "A flaky pastry glazed with dark honey, still faintly warm.",
    alchemy_tags: ["food", "honey", "warm"],
    effects: { need_deltas: { food: 0.3, quiet: 0.08 }, mood_delta: 0.05 },
    trellis_prompt: style("Honey Pastry", "food_drink", "a flaky golden pastry drizzled with honey"),
  },
  {
    slug: "moon_elixir",
    name: "Moon Elixir",
    category: "food_drink",
    description: "A small bottle of silvery elixir from the vending contraption.",
    alchemy_tags: ["elixir", "moon", "focus", "calm"],
    effects: { need_deltas: { quiet: 0.14, curiosity: 0.08 }, mood_delta: 0.09, focus_boost: 0.25 },
    trellis_prompt: style("Moon Elixir", "food_drink", "a slender silver bottle of glowing moon elixir"),
  },
  {
    slug: "parchment_paper",
    name: "Parchment Paper",
    category: "ingredient",
    description: "A pale sheet of parchment, sized for copying runes and glyphs.",
    alchemy_tags: ["parchment", "paper", "runes", "glyphs", "study"],
    effects: { need_deltas: { curiosity: 0.18, expression: 0.12 }, mood_delta: 0.05, focus_boost: 0.15 },
    trellis_prompt: style("Parchment Paper", "ingredient", "a pale sheet of parchment marked with faint runes and glyphs"),
  },
  {
    slug: "brass_button",
    name: "Brass Button",
    category: "trinket_gift",
    description: "A small brass button with a faint gear pattern.",
    alchemy_tags: ["brass", "clockwork", "trinket"],
    effects: {},
    trellis_prompt: style("Brass Button", "trinket_gift", "a tiny tarnished brass button with a gear pattern"),
  },
  {
    slug: "stray_feather",
    name: "Stray Feather",
    category: "trinket_gift",
    description: "A single grey-brown feather, soft at the tip.",
    alchemy_tags: ["feather", "air", "trinket"],
    effects: {},
    trellis_prompt: style("Stray Feather", "trinket_gift", "a single small grey-brown feather"),
  },
  {
    slug: "glass_bead",
    name: "Glass Bead",
    category: "trinket_gift",
    description: "A round glass bead with a swirl of cyan inside.",
    alchemy_tags: ["glass", "cyan", "trinket"],
    effects: {},
    trellis_prompt: style("Glass Bead", "trinket_gift", "a small round glass bead with a cyan swirl"),
  },
  {
    slug: "old_ticket",
    name: "Old Ticket",
    category: "trinket_gift",
    description: "A faded paper ticket to a train that no longer runs.",
    alchemy_tags: ["paper", "memory", "trinket"],
    effects: {},
    trellis_prompt: style("Old Ticket", "trinket_gift", "a small faded paper train ticket"),
  },
  {
    slug: "herbal_leaf",
    name: "Bitter Herb",
    category: "ingredient",
    description: "A serrated leaf from the herb garden with a sharp, medicinal smell.",
    alchemy_tags: ["plant", "bitter", "calming", "herbal"],
    effects: {},
    trellis_prompt: style("Bitter Herb", "ingredient", "a small bundle of serrated dark green herb leaves tied with twine"),
    base_value: 2,
  },
  {
    slug: "river_moss",
    name: "River Moss",
    category: "ingredient",
    description: "A damp clump of moss from the pond bank, soft as felt and smelling of cold water.",
    alchemy_tags: ["plant", "damp", "green", "herbal"],
    effects: {},
    trellis_prompt: style("River Moss", "ingredient", "a small clump of damp bright green river moss on a dark pebble"),
    base_value: 2,
  },
  {
    slug: "iron_ore",
    name: "Iron Ore",
    category: "ingredient",
    description: "A rust-brown lump of iron ore with dark veins from the grove roots.",
    alchemy_tags: ["ore", "metal", "iron", "stone"],
    effects: {},
    trellis_prompt: style("Iron Ore", "ingredient", "a rust-brown chunk of iron ore with dark metallic veins"),
    base_value: 3,
  },
  {
    slug: "copper_scrap",
    name: "Copper Scrap",
    category: "ingredient",
    description: "A bent strip of copper scrap, still bright where it was sheared.",
    alchemy_tags: ["metal", "copper", "scrap"],
    effects: {},
    trellis_prompt: style("Copper Scrap", "ingredient", "a small pile of bent copper scrap strips"),
    base_value: 2,
  },
  {
    slug: "wood",
    name: "Wood Bundle",
    category: "ingredient",
    description: "A tight bundle of dry fallen branches, good for a small fire.",
    alchemy_tags: ["wood", "fuel", "forest"],
    effects: {},
    trellis_prompt: style("Wood Bundle", "ingredient", "a tight bundle of dry fallen branches tied with twine"),
    base_value: 1,
  },
  {
    slug: "leather_scrap",
    name: "Leather Scrap",
    category: "ingredient",
    description: "An old belt and a strip of worn leather from the night market.",
    alchemy_tags: ["leather", "scrap", "worn"],
    effects: {},
    trellis_prompt: style("Leather Scrap", "ingredient", "a small bundle of worn brown leather belt scraps"),
    base_value: 2,
  },
  {
    slug: "charcoal",
    name: "Charcoal",
    category: "ingredient",
    description: "A handful of black charcoal chunks that burn slow and hot.",
    alchemy_tags: ["fuel", "charcoal", "fire"],
    effects: {},
    trellis_prompt: style("Charcoal", "ingredient", "a small handful of black charcoal chunks"),
    base_value: 2,
  },
  {
    slug: "soot",
    name: "Soot",
    category: "ingredient",
    description: "A little paper twist of fine black soot collected after a brew.",
    alchemy_tags: ["soot", "byproduct", "dark"],
    effects: {},
    trellis_prompt: style("Soot", "ingredient", "a tiny paper twist of black soot"),
    base_value: 1,
  },
  {
    slug: "sludge",
    name: "Sludge",
    category: "ingredient",
    description: "A murky jar of thick sludge; it smells like a lesson learned.",
    alchemy_tags: ["sludge", "byproduct", "murky"],
    effects: {},
    trellis_prompt: style("Sludge", "ingredient", "a squat jar of thick grey-green sludge"),
    base_value: 1,
  },
  {
    slug: "rune_dust",
    name: "Rune Dust",
    category: "ingredient",
    description: "Pale violet shavings left over from grinding strange stone or glass.",
    alchemy_tags: ["rune", "dust", "byproduct", "stone"],
    effects: {},
    trellis_prompt: style("Rune Dust", "ingredient", "a small corked vial of pale violet rune dust"),
    base_value: 4,
  },
  {
    slug: "soot_puff",
    name: "Soot Puff",
    category: "potion_concoction",
    description: "A squat bottle of dull black powder and ink; drinking it produces a brief, undignified cloud of soot.",
    alchemy_tags: ["backfire", "soot", "dust"],
    effects: { need_deltas: { quiet: -0.08 }, mood_delta: -0.1, energy_delta: -0.05 },
    trellis_prompt: style("Soot Puff", "potion_concoction", "a squat dark bottle leaking a small puff of black soot from its cork"),
    item_kind: "potion",
    base_value: 2,
  },
  {
    slug: "hiccup_mist",
    name: "Hiccup Mist",
    category: "potion_concoction",
    description: "A fizzy pale yellow brew that tastes of mushrooms and causes a short bout of glittering hiccups.",
    alchemy_tags: ["backfire", "hiccup", "fizzy"],
    effects: { need_deltas: { quiet: -0.05 }, mood_delta: 0.05, energy_delta: 0.04 },
    trellis_prompt: style("Hiccup Mist", "potion_concoction", "a small pale yellow fizzy potion bottle with a loose cork and tiny sparkles"),
    item_kind: "potion",
    base_value: 2,
  },
];

export const FOOD_DRINK_SLUGS = ["herbal_tea", "sour_sweets", "honey_pastry", "moon_elixir"] as const;
export const TRINKET_SLUGS = ["brass_button", "stray_feather", "glass_bead", "old_ticket"] as const;
export const SCAVENGE_SLUGS = [
  "night_dew",
  "glow_powder",
  "pond_water",
  "copper_wire",
  "glass_shard",
  "ink",
  "moss",
  "moon_cap_mushroom",
  "strange_stone",
  "dried_leaf",
] as const;
