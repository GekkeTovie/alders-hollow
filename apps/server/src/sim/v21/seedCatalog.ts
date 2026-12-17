import type { EffectModifiers, ItemCategory } from "@alders-hollow/shared";

export interface SeedItemDef {
  slug: string;
  name: string;
  category: ItemCategory;
  description: string;
  alchemy_tags: string[];
  effects: EffectModifiers;
  trellis_prompt: string;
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
