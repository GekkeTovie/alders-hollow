import { describe, expect, it } from "vitest";
import {
  PROFESSION_MAX_LEVEL,
  professionBonusValue,
  professionLevelForXp,
  professionProgress,
} from "../src/crafting/professions";

describe("professions progression rules", () => {
  it("maps xp to 5 levels with thresholds 0/20/50/100/200", () => {
    expect(PROFESSION_MAX_LEVEL).toBe(5);
    expect(professionLevelForXp(-10)).toBe(1);
    expect(professionLevelForXp(0)).toBe(1);
    expect(professionLevelForXp(19)).toBe(1);
    expect(professionLevelForXp(20)).toBe(2);
    expect(professionLevelForXp(49)).toBe(2);
    expect(professionLevelForXp(50)).toBe(3);
    expect(professionLevelForXp(99)).toBe(3);
    expect(professionLevelForXp(100)).toBe(4);
    expect(professionLevelForXp(199)).toBe(4);
    expect(professionLevelForXp(200)).toBe(5);
    expect(professionLevelForXp(99999)).toBe(5);
  });

  it("reports progress inside the current level", () => {
    expect(professionProgress(0)).toMatchObject({
      level: 1,
      xp: 0,
      xp_into_level: 0,
      xp_for_next: 20,
      next_threshold: 20,
      max_level: false,
    });
    expect(professionProgress(65)).toMatchObject({
      level: 3,
      xp: 65,
      xp_into_level: 15,
      xp_for_next: 50,
      next_threshold: 100,
      max_level: false,
    });
    expect(professionProgress(250)).toMatchObject({
      level: 5,
      xp_into_level: 50,
      xp_for_next: null,
      next_threshold: null,
      max_level: true,
    });
  });

  it("scales bonuses per level from level 1 and clamps at max level", () => {
    const bonuses = {
      success_chance_per_level: 0.05,
      extra_yield_chance_per_level: 0.05,
      quality_shift_per_level: 0.02,
      byproduct_chance_per_level: 0.03,
      xp_multiplier_per_level: 0.05,
    };
    expect(professionBonusValue(bonuses, "success_chance_per_level", 1)).toBe(0);
    expect(professionBonusValue(bonuses, "success_chance_per_level", 3)).toBeCloseTo(0.1, 10);
    expect(professionBonusValue(bonuses, "success_chance_per_level", 99)).toBeCloseTo(0.2, 10);
    expect(professionBonusValue(bonuses, "extra_yield_chance_per_level", 2)).toBeCloseTo(0.05, 10);
    expect(professionBonusValue(undefined, "success_chance_per_level", 4)).toBe(0);
  });
});
