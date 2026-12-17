import { describe, expect, it } from "vitest";
import { findActionDef } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import {
  NEED_WEIGHTS,
  actionRelief,
  applyActionNeedDeltas,
  applyNeedDecay,
  applyNeedDeltas,
  bonusForRelief,
  clamp,
  computeEnergy,
  computeMood,
  describeFeeling,
  initialNeeds,
  topNeed,
  weightedNeedAverage,
} from "../src/sim/NeedsSystem";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

describe("NeedsSystem", () => {
  it("start met de initial_needs uit character-core.json", () => {
    expect(initialNeeds(config.character)).toEqual({
      rest: 0.15,
      curiosity: 0.45,
      social: 0.3,
      expression: 0.35,
      quiet: 0.2,
    });
  });

  it("laat behoeftes oplopen per wereldminuut en laat rust dalen tijdens slaap", () => {
    const start = initialNeeds(config.character);
    const awake = applyNeedDecay(start, 10, false, config.character);
    expect(awake.rest).toBeCloseTo(0.15 + 0.0012 * 10, 8);
    expect(awake.curiosity).toBeCloseTo(0.45 + 0.0011 * 10, 8);
    expect(awake.social).toBeCloseTo(0.3 + 0.0008 * 10, 8);
    expect(awake.expression).toBeCloseTo(0.35 + 0.0009 * 10, 8);
    expect(awake.quiet).toBeCloseTo(0.2 + 0.0006 * 10, 8);

    const tired = { rest: 0.9, curiosity: 0.9, social: 0.9, expression: 0.9, quiet: 0.9 };
    const slept = applyNeedDecay(tired, 10, true, config.character);
    expect(slept.rest).toBeCloseTo(0.9 - 0.085, 8);
    expect(slept.curiosity).toBeCloseTo(0.9 + 0.011, 8);
    expect(slept.rest).toBeLessThan(tired.rest);
  });

  it("clamped behoeftes altijd tussen 0 en 1", () => {
    const high = applyNeedDecay({ rest: 0.99, curiosity: 0.99, social: 0.99, expression: 0.99, quiet: 0.99 }, 1000, false, config.character);
    expect(Object.values(high).every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(high.curiosity).toBe(1);
    const low = applyNeedDeltas({ rest: 0.02, curiosity: 0.02, social: 0.02, expression: 0.02, quiet: 0.02 }, { rest: -1, curiosity: -1, social: -1, expression: -1, quiet: -1 });
    expect(low).toEqual({ rest: 0, curiosity: 0, social: 0, expression: 0, quiet: 0 });
  });

  it("past need_deltas van een actie toe op voltooiing", () => {
    const draw = findActionDef(config.town, "draw_in_atelier")!;
    const start = initialNeeds(config.character);
    const after = applyActionNeedDeltas(start, draw);
    expect(after.expression).toBeCloseTo(0, 8);
    expect(after.curiosity).toBeCloseTo(0.35, 8);
    expect(after.rest).toBeCloseTo(0.23, 8);
    expect(after.social).toBe(start.social);
    expect(actionRelief(start, after)).toBeGreaterThan(0);
    expect(bonusForRelief(actionRelief(start, after))).toBeGreaterThan(0);
    expect(bonusForRelief(1)).toBe(0.2);
  });

  it("berekent energy = clamp(1 - 2 * rest, -1, 1)", () => {
    expect(computeEnergy({ rest: 0, curiosity: 0, social: 0, expression: 0, quiet: 0 })).toBe(1);
    expect(computeEnergy({ rest: 0.25, curiosity: 0, social: 0, expression: 0, quiet: 0 })).toBeCloseTo(0.5, 8);
    expect(computeEnergy({ rest: 1, curiosity: 0, social: 0, expression: 0, quiet: 0 })).toBe(-1);
    expect(computeEnergy({ rest: 0.15, curiosity: 0, social: 0, expression: 0, quiet: 0 })).toBeCloseTo(0.7, 8);
  });

  it("berekent mood met gewogen gemiddelde, bonus en weer", () => {
    expect(Object.values(NEED_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 8);
    const zero = { rest: 0, curiosity: 0, social: 0, expression: 0, quiet: 0 };
    const full = { rest: 1, curiosity: 1, social: 1, expression: 1, quiet: 1 };
    expect(computeMood(zero, 0, 0)).toBeCloseTo(1, 8);
    expect(computeMood(full, 0, 0)).toBeCloseTo(-1, 8);
    expect(computeMood(full, 0.2, 0.05)).toBeCloseTo(-0.75, 8);
    expect(weightedNeedAverage({ rest: 0.5, curiosity: 0.5, social: 0.5, expression: 0.5, quiet: 0.5 })).toBeCloseTo(0.5, 8);
    expect(computeMood(full, 10, 10)).toBe(1);
    expect(computeMood(zero, -10, -10)).toBe(-1);
    expect(clamp(9, -1, 1)).toBe(1);
  });

  it("geeft korte Nederlandse gevoelswoorden en hoogste behoefte", () => {
    for (const [mood, energy] of [[-0.8, -0.8], [-0.4, 0.2], [0, 0.5], [0.6, 0.7], [0.2, -0.5]] as const) {
      const text = describeFeeling(mood, energy);
      expect(text.length).toBeGreaterThan(3);
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(12);
    }
    expect(topNeed({ rest: 0.2, curiosity: 0.8, social: 0.1, expression: 0.3, quiet: 0.1 }).key).toBe("curiosity");
  });
});
