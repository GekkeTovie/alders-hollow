import { describe, expect, it } from "vitest";
import {
  RUNE_DEFS,
  activeRuneEffects,
  isRuneSlug,
  maxEnchantSlotsFor,
  parseEnchantments,
  resolveDisenchant,
  resolveEnchant,
  resolveTransfer,
  runeCraftMinLevel,
  runeStabilityChance,
  runeTier,
} from "../src/index.js";

describe("Fase 4: rune rules", () => {
  it("defines six runes in three tiers and gates tiers at level 1/2/4", () => {
    expect(RUNE_DEFS).toHaveLength(6);
    expect(RUNE_DEFS.map((r) => r.slug)).toEqual([
      "rune_ember",
      "rune_quill",
      "rune_pebble",
      "rune_spark",
      "rune_ward",
      "rune_tide",
    ]);
    expect(isRuneSlug("rune_tide")).toBe(true);
    expect(isRuneSlug("iron_ingot")).toBe(false);
    expect(runeTier("rune_ember")).toBe(1);
    expect(runeTier("rune_spark")).toBe(2);
    expect(runeTier("rune_tide")).toBe(3);
    expect(runeCraftMinLevel(1)).toBe(1);
    expect(runeCraftMinLevel(2)).toBe(2);
    expect(runeCraftMinLevel(3)).toBe(4);
  });

  it("computes stability with the plan formula and clamps 0.25..0.95", () => {
    expect(runeStabilityChance({ level: 1, tier: 1, filledSlots: 0 })).toBeCloseTo(0.75, 6);
    expect(runeStabilityChance({ level: 5, tier: 3, filledSlots: 1 })).toBeCloseTo(0.65, 6);
    expect(runeStabilityChance({ level: 1, tier: 3, filledSlots: 3 })).toBeCloseTo(0.25, 6);
    expect(runeStabilityChance({ level: 5, tier: 1, filledSlots: 0, bonuses: { stability: 0.5 } })).toBeCloseTo(0.95, 6);
  });

  it("is deterministic for equal inputs and can end stable, weak, discharged or broken", () => {
    const a = resolveEnchant({ itemSlug: "copper_sickle", runeSlug: "rune_ember", level: 1, filledSlots: 0, slot: 0, seed: 77, day: 1 });
    const b = resolveEnchant({ itemSlug: "copper_sickle", runeSlug: "rune_ember", level: 1, filledSlots: 0, slot: 0, seed: 77, day: 1 });
    expect(a).toEqual(b);
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 600; seed += 1) {
      const outcome = resolveEnchant({ itemSlug: "copper_sickle", runeSlug: "rune_ember", level: 1, filledSlots: 0, slot: 0, seed, day: 1 });
      kinds.add(outcome.kind);
      if (outcome.kind === "weak") {
        expect(outcome.stable).toBe(false);
        expect(outcome.effect_scale).toBe(0.5);
        expect(outcome.durability_loss).toBe(10);
      } else if (outcome.kind === "stable") {
        expect(outcome.stable).toBe(true);
        expect(outcome.effect_scale).toBe(1);
      } else {
        expect(outcome.stable).toBe(false);
        expect(outcome.effect_scale).toBe(0);
        expect(outcome.durability_loss).toBe(0);
      }
    }
    expect(kinds).toEqual(new Set(["stable", "weak", "discharge", "break"]));
  });

  it("splits failure outcomes 50/30/20 across discharge/break/weak", () => {
    let discharge = 0;
    let broken = 0;
    let weak = 0;
    for (let seed = 1; seed <= 4000; seed += 1) {
      const outcome = resolveEnchant({ itemSlug: "copper_sickle", runeSlug: "rune_tide", level: 1, filledSlots: 1, slot: 0, seed, day: 1 });
      if (outcome.kind === "discharge") discharge += 1;
      else if (outcome.kind === "break") broken += 1;
      else if (outcome.kind === "weak") weak += 1;
    }
    const failed = discharge + broken + weak;
    expect(failed).toBeGreaterThan(2000);
    expect(discharge / failed).toBeGreaterThan(0.44);
    expect(discharge / failed).toBeLessThan(0.56);
    expect(broken / failed).toBeGreaterThan(0.24);
    expect(broken / failed).toBeLessThan(0.36);
    expect(weak / failed).toBeGreaterThan(0.14);
    expect(weak / failed).toBeLessThan(0.26);
  });

  it("disenchants 50/50 into the rune or rune dust", () => {
    let returned = 0;
    for (let seed = 1; seed <= 1000; seed += 1) {
      if (resolveDisenchant({ itemSlug: "copper_sickle", slot: 0, seed, day: 1 }) === "rune_returned") returned += 1;
    }
    expect(returned).toBeGreaterThan(440);
    expect(returned).toBeLessThan(560);
  });

  it("transfers with the same stability rules and loses the rune on discharge or break", () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 600; seed += 1) {
      const result = resolveTransfer({
        fromSlug: "copper_sickle",
        toSlug: "iron_dagger",
        runeSlug: "rune_ember",
        level: 1,
        targetFilledSlots: 0,
        targetSlot: 0,
        seed,
        day: 1,
      });
      kinds.add(result.kind === "transferred" ? "transferred" : "lost");
    }
    expect(kinds.has("transferred")).toBe(true);
    expect(kinds.has("lost")).toBe(true);
  });

  it("collects active effects only from equipped gear with durability and halves weak runes", () => {
    const effects = activeRuneEffects([
      {
        durability: 30,
        enchantments: [
          { slot: 0, rune_slug: "rune_ember", stable: true },
          { slot: 1, rune_slug: "rune_ward", stable: false },
        ],
      },
      { durability: 0, enchantments: [{ slot: 0, rune_slug: "rune_quill", stable: true }] },
      { durability: null, enchantments: "{broken json" },
    ]);
    expect(effects).toEqual([
      { rune_slug: "rune_ember", effect_key: "harvest_extra", effect_scale: 1 },
      { rune_slug: "rune_ward", effect_key: "armor_protection", effect_scale: 0.5 },
    ]);
    expect(parseEnchantments([{ rune_slug: "rune_tide", slot: 0 }])).toEqual([
      { slot: 0, rune_slug: "rune_tide", tier: 3, stable: true },
    ]);
  });

  it("allows one slot per gear type and two on a masterwork weapon only", () => {
    expect(maxEnchantSlotsFor({ item_kind: "weapon", enchant_slots: 1 })).toBe(1);
    expect(maxEnchantSlotsFor({ item_kind: "weapon", enchant_slots: 1, quality: "masterwork" })).toBe(2);
    expect(maxEnchantSlotsFor({ item_kind: "armor", enchant_slots: 1, quality: "masterwork" })).toBe(1);
    expect(maxEnchantSlotsFor({ item_kind: "tool", enchant_slots: 1 })).toBe(1);
    expect(maxEnchantSlotsFor({ item_kind: "rune", enchant_slots: 0 })).toBe(0);
  });
});
