import { describe, expect, it } from "vitest";
import {
  SMITH_QUALITY_MULTIPLIERS,
  durabilityFor,
  enchantSlotsFor,
  qualityScaledStats,
  repairDurability,
  resolveSmithAttempt,
  smithHash,
  smithSuccessChance,
  smithXpForQuality,
} from "../src/crafting/smithingRules";

const base = { recipeSlug: "iron_dagger", level: 1, heat: 2, seed: 42, day: 1, baseMaxDurability: 70 };

describe("smithingRules (pure, deterministic)", () => {
  it("hashes stably and computes the success chance formula with clamps", () => {
    expect(smithHash("smith")).toBe(smithHash("smith"));
    expect(smithHash("smith")).not.toBe(smithHash("smith2"));
    expect(smithSuccessChance({ level: 1, heat: 1 })).toBeCloseTo(0.61, 10);
    expect(smithSuccessChance({ level: 1, heat: 3 })).toBeCloseTo(0.71, 10);
    expect(smithSuccessChance({ level: 1, heat: 1, missingSteps: 1 })).toBeCloseTo(0.46, 10);
    expect(smithSuccessChance({ level: 5, heat: 3, bonuses: { successChance: 0.5 } })).toBe(0.95);
    expect(smithSuccessChance({ level: 1, heat: 1, missingSteps: 9 })).toBe(0.15);
  });

  it("is deterministic and returns the same outcome for the same input", () => {
    const a = resolveSmithAttempt(base);
    const b = resolveSmithAttempt(base);
    expect(b).toEqual(a);
    expect(a.max_durability).toBeGreaterThanOrEqual(0);
    expect(a.durability).toBeLessThanOrEqual(a.max_durability);
  });

  it("guarantees material recipes at common quality", () => {
    const out = resolveSmithAttempt({ ...base, recipeSlug: "charcoal", guaranteed: true });
    expect(out.success).toBe(true);
    expect(out.item_exists).toBe(true);
    expect(out.quality).toBe("common");
    expect(out.failure_kind).toBeNull();
    expect(out.output_kind).toBe("item");
    expect(out.success_chance).toBe(1);
  });

  it("rolls successes, quality drops, bent_scrap and lost_materials over seeds", () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 400; seed += 1) {
      const out = resolveSmithAttempt({ ...base, seed, level: 1, heat: 1, baseMaxDurability: 70 });
      if (out.success && !out.downgraded) {
        expect(out.item_exists).toBe(true);
        expect(out.output_kind).toBe("item");
        expect(["poor", "common", "fine", "masterwork"]).toContain(out.quality);
        kinds.add("success");
      } else if (out.failure_kind === "quality_drop") {
        expect(out.downgraded).toBe(true);
        expect(out.item_exists).toBe(true);
        expect(out.output_kind).toBe("item");
        expect(["poor", "common", "fine"]).toContain(out.quality);
        kinds.add("quality_drop");
      } else if (out.failure_kind === "bent_scrap") {
        expect(out.success).toBe(false);
        expect(out.item_exists).toBe(false);
        expect(out.byproduct_slug).toBe("bent_scrap");
        expect(out.output_slug).toBe("bent_scrap");
        expect(out.output_kind).toBe("byproduct");
        kinds.add("bent_scrap");
      } else {
        expect(out.failure_kind).toBe("lost_materials");
        expect(out.success).toBe(false);
        expect(out.item_exists).toBe(false);
        expect(out.byproduct_slug).toBe("slag");
        expect(out.output_slug).toBe("slag");
        kinds.add("lost_materials");
      }
    }
    expect(kinds).toEqual(new Set(["success", "quality_drop", "bent_scrap", "lost_materials"]));
  });

  it("raises the chance with level and heat and with a bonus", () => {
    expect(smithSuccessChance({ level: 5, heat: 3 })).toBeGreaterThan(smithSuccessChance({ level: 1, heat: 1 }));
    expect(smithSuccessChance({ level: 1, heat: 1, bonuses: { successChance: 0.1 } })).toBeGreaterThan(
      smithSuccessChance({ level: 1, heat: 1 }),
    );
  });

  it("scales durability, stats, enchant slots, repair and xp by quality", () => {
    expect(durabilityFor({ baseMax: 40, quality: "common" })).toEqual({ durability: 40, max_durability: 40 });
    expect(durabilityFor({ baseMax: 40, quality: "masterwork" }).max_durability).toBe(72);
    expect(SMITH_QUALITY_MULTIPLIERS.poor).toBe(0.6);
    expect(qualityScaledStats({ damage: 8, weight: 5 }, "fine")).toEqual({ damage: 8.8, weight: 5.5 });
    expect(qualityScaledStats({ damage: 8 }, "masterwork")).toEqual({ damage: 10 });
    expect(enchantSlotsFor({ kind: "weapon", quality: "common" })).toBe(1);
    expect(enchantSlotsFor({ kind: "weapon", quality: "masterwork" })).toBe(2);
    expect(enchantSlotsFor({ kind: "armor", quality: "fine" })).toBe(1);
    expect(enchantSlotsFor({ kind: "tool", quality: "common" })).toBe(1);
    expect(enchantSlotsFor({ kind: "material", quality: "common" })).toBe(0);
    expect(repairDurability(10, 40)).toBe(30);
    expect(repairDurability(35, 40)).toBe(40);
    expect(smithXpForQuality("common")).toBe(10);
    expect(smithXpForQuality("fine")).toBe(12);
    expect(smithXpForQuality("masterwork")).toBe(14);
  });
});
