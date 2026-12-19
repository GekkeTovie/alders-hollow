import { describe, expect, it } from "vitest";
import { ALCHEMY_QUALITIES, alchemyHash, resolveAlchemyBrew, type AlchemyBrewInput } from "../src/crafting/alchemyRules";

const baseInput = (overrides: Partial<AlchemyBrewInput> = {}): AlchemyBrewInput => ({
  ingredients: [
    { slug: "night_dew", category: "ingredient", tags: ["night", "dew"] },
    { slug: "glow_powder", category: "ingredient", tags: ["glow", "amber"] },
  ],
  seed: 42,
  day: 1,
  station: "atelier",
  level: 1,
  ...overrides,
});

describe("alchemyRules (pure, deterministic)", () => {
  it("stands alone without a database and hashes stably (FNV-1a)", () => {
    expect(alchemyHash("alchemy")).toBe(alchemyHash("alchemy"));
    expect(alchemyHash("alchemy")).not.toBe(alchemyHash("alchemy2"));
    expect(Number.isInteger(alchemyHash(""))).toBe(true);
  });

  it("gives the same outcome and slug for the same input, independent of ingredient order", () => {
    const a = resolveAlchemyBrew(baseInput());
    const b = resolveAlchemyBrew(baseInput());
    expect(b).toEqual(a);
    const reversed = resolveAlchemyBrew(
      baseInput({ ingredients: [...baseInput().ingredients].reverse() }),
    );
    expect(reversed.slug).toBe(a.slug);
    expect(reversed.success).toBe(a.success);
    expect(reversed.quality).toBe(a.quality);
  });

  it("returns a brew_ slug with 8 hex characters on success and a stable effect profile", () => {
    let found = false;
    for (let seed = 1; seed <= 60 && !found; seed += 1) {
      const outcome = resolveAlchemyBrew(baseInput({ seed }));
      if (!outcome.success) continue;
      found = true;
      expect(outcome.slug).toMatch(/^brew_[0-9a-f]{8}$/);
      expect(outcome.output_kind).toBe("potion");
      expect(outcome.miss_slug).toBeNull();
      expect(outcome.quality).toSatisfy((q: string) => ALCHEMY_QUALITIES.includes(q as never));
      expect(outcome.duration_minutes).toBeGreaterThanOrEqual(6);
      expect(outcome.effect_profile.effect_key).toBe("night_vision");
      expect(outcome.effect_profile.visual_fx.length).toBeGreaterThan(0);
    }
    expect(found).toBe(true);
  });

  it("spreads rolls over successes, misses and byproduct-only failures deterministically", () => {
    const kinds = new Set<string>();
    const misses = new Set<string>();
    const failByproducts = new Set<string>();
    const byproducts = new Set<string>();
    for (let seed = 1; seed <= 500; seed += 1) {
      const outcome = resolveAlchemyBrew(
        baseInput({
          seed,
          level: 1,
          ingredients: [
            { slug: "river_moss", category: "ingredient", tags: ["herbal"], volatile: true },
            { slug: "copper_scrap", category: "ingredient", tags: ["metal"], volatile: true },
            { slug: "strange_stone", category: "ingredient", tags: ["stone"], volatile: true },
          ],
        }),
      );
      kinds.add(outcome.output_kind);
      if (outcome.success) {
        expect(outcome.quality).toSatisfy((q: string) => ALCHEMY_QUALITIES.includes(q as never));
        if (outcome.byproduct_slug) byproducts.add(outcome.byproduct_slug);
      } else {
        expect(outcome.quality).toBe("poor");
        expect(outcome.slug).toBe(outcome.miss_slug ?? outcome.byproduct_slug);
        if (outcome.output_kind === "miss") {
          expect(outcome.byproduct_slug).toBeNull();
          if (outcome.miss_slug) misses.add(outcome.miss_slug);
          else throw new Error("miss without miss_slug");
        } else {
          expect(outcome.miss_slug).toBeNull();
          if (outcome.byproduct_slug) failByproducts.add(outcome.byproduct_slug);
          else throw new Error("byproduct failure without byproduct_slug");
        }
      }
    }
    expect([...kinds].sort()).toEqual(["byproduct", "miss", "potion"]);
    expect([...misses].sort()).toEqual(["hiccup_mist", "soot_puff"]);
    expect([...failByproducts].sort()).toEqual(["sludge", "soot"]);
    expect(byproducts.has("rune_dust")).toBe(true);
  });

  it("raises success chance with level and bonuses and lowers stability with volatile stock", () => {
    const low = resolveAlchemyBrew(baseInput({ seed: 7, level: 1 }));
    const high = resolveAlchemyBrew(baseInput({ seed: 7, level: 5 }));
    expect(high.success_chance).toBeGreaterThan(low.success_chance);
    expect(high.success_chance).toBeLessThanOrEqual(0.95);
    const boosted = resolveAlchemyBrew(baseInput({ seed: 7, level: 1, bonuses: { successChance: 0.2 } }));
    expect(boosted.success_chance).toBeGreaterThan(low.success_chance);

    const stable = resolveAlchemyBrew(baseInput({ seed: 7 }));
    const volatile = resolveAlchemyBrew(
      baseInput({
        seed: 7,
        ingredients: [
          { slug: "river_moss", category: "ingredient", tags: ["herbal"], volatile: true },
          { slug: "copper_scrap", category: "ingredient", tags: ["metal"], volatile: true },
        ],
      }),
    );
    expect(volatile.stability).toBeLessThan(stable.stability);
    expect(volatile.stability).toBeGreaterThanOrEqual(0.25);
  });

  it("uses a byproduct bonus without changing the stored potency bounds", () => {
    const outcome = resolveAlchemyBrew(baseInput({ seed: 42, bonuses: { byproductChance: 1 } }));
    expect(outcome.strength).toBeGreaterThanOrEqual(0);
    expect(outcome.strength).toBeLessThanOrEqual(3);
  });
});
