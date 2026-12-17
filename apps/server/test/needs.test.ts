import { describe, expect, it } from "vitest";
import {
  NEED_KEYS,
  buildNeedMeta as buildNeedMetaShared,
  findActionDef,
  needPercent,
  shortageNeedKeys,
  sortedMissingNeeds,
  type Needs,
} from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import {
  actionRelief,
  applyActionNeedDeltas,
  applyNeedDecay,
  applyNeedDeltas,
  bonusForRelief,
  buildNeedMeta,
  clamp,
  clamp01,
  cloneNeeds,
  computeEnergy,
  computeMood,
  describeFeeling,
  initialNeeds,
  missingNeeds,
  pickReaction,
  stableHash,
  topNeed,
  weightedNeedAverage,
} from "../src/sim/NeedsSystem";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const rules = config.needs;

function zero(): Needs {
  return { rest: 0, curiosity: 0, social: 0, expression: 0, quiet: 0, food: 0, stimulation: 0 };
}

function full(): Needs {
  return { rest: 1, curiosity: 1, social: 1, expression: 1, quiet: 1, food: 1, stimulation: 1 };
}

describe("NeedsSystem (7 behoeftes, vervulling 0..1)", () => {
  it("start met de initial-waarden uit needs.json en heeft zeven behoeftes", () => {
    expect(NEED_KEYS).toEqual(["rest", "curiosity", "social", "expression", "quiet", "food", "stimulation"]);
    expect(initialNeeds(rules)).toEqual({
      rest: 0.85,
      curiosity: 0.55,
      social: 0.7,
      expression: 0.65,
      quiet: 0.8,
      food: 0.7,
      stimulation: 0.55,
    });
    expect(Object.keys(initialNeeds(rules)).sort()).toEqual([...NEED_KEYS].sort());
  });

  it("laat vervulling dalen per seconde en herstelt rust tijdens slaap", () => {
    const start = initialNeeds(rules);
    const awake = applyNeedDecay(start, 1000, false, rules);
    expect(awake.rest).toBeCloseTo(0.85 - 0.00002 * 1000, 8);
    expect(awake.curiosity).toBeCloseTo(0.55 - 0.0000183333 * 1000, 8);
    expect(awake.social).toBeCloseTo(0.7 - 0.0000133333 * 1000, 8);
    expect(awake.expression).toBeCloseTo(0.65 - 0.000015 * 1000, 8);
    expect(awake.quiet).toBeCloseTo(0.8 - 0.00001 * 1000, 8);
    expect(awake.food).toBeCloseTo(0.7 - 0.0000116667 * 1000, 8);
    expect(awake.stimulation).toBeCloseTo(0.55 - 0.0000133333 * 1000, 8);
    for (const key of NEED_KEYS) expect(awake[key]).toBeLessThan(start[key]);

    const tired: Needs = { rest: 0.2, curiosity: 0.5, social: 0.5, expression: 0.5, quiet: 0.5, food: 0.5, stimulation: 0.5 };
    const slept = applyNeedDecay(tired, 1000, true, rules);
    // Rust herstelt tijdens slaap; de andere behoeftes dalen met sleep_decay_factor.
    expect(slept.rest).toBeCloseTo(0.2 + 0.0001416667 * 1000, 6);
    expect(slept.rest).toBeGreaterThan(tired.rest);
    expect(slept.curiosity).toBeCloseTo(0.5 - 0.0000183333 * 0.35 * 1000, 6);
    expect(slept.curiosity).toBeLessThan(tired.curiosity);
    expect(slept.quiet).toBeCloseTo(0.5 - 0.00001 * 0.35 * 1000, 6);

    const capped = applyNeedDecay(full(), 100_000, true, rules);
    expect(capped.rest).toBeLessThanOrEqual(1);
    expect(capped.rest).toBeCloseTo(1, 8);
  });

  it("clamped vervulling altijd tussen 0 en 1", () => {
    const high = applyNeedDecay(full(), 1000, false, rules);
    expect(Object.values(high).every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(high.food).toBeLessThan(1);
    const low = applyNeedDeltas(zero(), { rest: 1, curiosity: 1, social: 1, expression: 1, quiet: 1, food: 1, stimulation: 1 });
    expect(low).toEqual(full());
    const clampedLow = applyNeedDeltas({ ...zero(), food: 0.1 }, { food: -1 });
    expect(clampedLow.food).toBe(0);
    expect(clamp01(-5)).toBe(0);
    expect(clamp01(5)).toBe(1);
    expect(clamp(9, -1, 1)).toBe(1);
  });

  it("past positieve need_deltas van een actie toe op voltooiing", () => {
    const draw = findActionDef(config.town, "draw_in_atelier")!;
    const start = initialNeeds(rules);
    const after = applyActionNeedDeltas(start, draw);
    // expressie +0.45 (geclamped op 1), nieuwsgierigheid +0.1, rust -0.08.
    expect(after.expression).toBeCloseTo(1, 8);
    expect(after.curiosity).toBeCloseTo(0.65, 8);
    expect(after.rest).toBeCloseTo(0.77, 8);
    expect(after.social).toBe(start.social);
    expect(actionRelief(start, after)).toBeGreaterThan(0);
    expect(bonusForRelief(actionRelief(start, after))).toBeGreaterThan(0);
    expect(bonusForRelief(1)).toBe(0.2);

    // Een negatieve delta verlaagt de vervulling en levert geen positieve relief op.
    const snack = findActionDef(config.town, "eat_snack")!;
    const hungry: Needs = { ...start, food: 0.2 };
    const fed = applyActionNeedDeltas(hungry, snack);
    expect(fed.food).toBeCloseTo(0.65, 8);
    expect(actionRelief(hungry, fed)).toBeGreaterThan(0);
  });

  it("berekent energy = clamp(2 * rest - 1, -1, 1)", () => {
    expect(computeEnergy({ ...zero(), rest: 0 })).toBe(-1);
    expect(computeEnergy({ ...zero(), rest: 0.25 })).toBeCloseTo(-0.5, 8);
    expect(computeEnergy({ ...zero(), rest: 0.5 })).toBe(0);
    expect(computeEnergy({ ...zero(), rest: 1 })).toBe(1);
    expect(computeEnergy({ ...zero(), rest: 0.85 })).toBeCloseTo(0.7, 8);
  });

  it("berekent mood met gewogen gemiddelde, bonus en weer", () => {
    const totalWeight = NEED_KEYS.reduce((sum, key) => sum + rules.needs[key].weight, 0);
    expect(totalWeight).toBeCloseTo(1, 8);
    expect(computeMood(zero(), 0, 0, rules)).toBeCloseTo(-1, 8);
    expect(computeMood(full(), 0, 0, rules)).toBeCloseTo(1, 8);
    expect(computeMood(full(), 0.2, 0.05, rules)).toBe(1);
    const half: Needs = { rest: 0.5, curiosity: 0.5, social: 0.5, expression: 0.5, quiet: 0.5, food: 0.5, stimulation: 0.5 };
    expect(weightedNeedAverage(half, rules)).toBeCloseTo(0.5, 8);
    expect(computeMood(half, 0, 0, rules)).toBeCloseTo(0, 8);
    expect(computeMood(zero(), 0.2, 0.05, rules)).toBeCloseTo(-0.75, 8);
    expect(computeMood(full(), 10, 10, rules)).toBe(1);
    expect(computeMood(zero(), -10, -10, rules)).toBe(-1);
    expect(cloneNeeds(half)).toEqual(half);
    expect(cloneNeeds(half)).not.toBe(half);
  });

  it("geeft korte Nederlandse gevoelswoorden en de laagste behoefte (grootste tekort)", () => {
    for (const [mood, energy] of [[-0.8, -0.8], [-0.4, 0.2], [0, 0.5], [0.6, 0.7], [0.2, -0.5]] as const) {
      const text = describeFeeling(mood, energy);
      expect(text.length).toBeGreaterThan(3);
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(12);
    }
    const needs: Needs = { rest: 0.5, curiosity: 0.1, social: 0.2, expression: 0.3, quiet: 0.4, food: 0.6, stimulation: 0.65 };
    expect(topNeed(needs, rules)).toEqual({ key: "curiosity", value: 0.1 });
    const tied: Needs = { ...needs, rest: 0.1, curiosity: 0.1 };
    // Bij gelijke vervulling wint de behoefte met de laagste priority (rust=0).
    expect(topNeed(tied, rules).key).toBe("rest");
  });

  it("bouwt need_meta met percentages en wijst alleen echte tekorten aan", () => {
    const needs: Needs = { rest: 0.25, curiosity: 0.5, social: 0.1, expression: 0.65, quiet: 0.3, food: 0.2, stimulation: 0.55 };
    const meta = buildNeedMeta(needs, rules);
    expect(meta).toHaveLength(7);
    expect(meta.map((m) => m.key)).toEqual(NEED_KEYS);
    expect(meta.find((m) => m.key === "rest")).toMatchObject({ label: "Rust", short: "rust", percent: 25, threshold: 0.3, missing: true });
    expect(meta.find((m) => m.key === "food")).toMatchObject({ label: "Voeding", short: "voeding", percent: 20, threshold: 0.35, missing: true });
    expect(meta.find((m) => m.key === "quiet")).toMatchObject({ percent: 30, threshold: 0.25, missing: false });
    expect(meta.find((m) => m.key === "curiosity")).toMatchObject({ missing: false });
    expect(buildNeedMeta(needs, rules)).toEqual(buildNeedMetaShared(needs, rules));
    expect(needPercent(0.126)).toBe(13);
    expect(needPercent(4)).toBe(100);
    expect(needPercent(-1)).toBe(0);
  });

  it("sorteert tekorten op laagste vervulling en geeft de juiste tekortzin", () => {
    const needs: Needs = { rest: 0.25, curiosity: 0.5, social: 0.1, expression: 0.65, quiet: 0.3, food: 0.2, stimulation: 0.34 };
    const missing = missingNeeds(needs, rules);
    expect(missing.map((m) => m.key)).toEqual(["social", "food", "rest", "stimulation"]);
    expect(missing[0]).toMatchObject({ label: "Sociaal", value: 0.1, percent: 10, threshold: 0.3, speech: "Ik mis bezoek." });
    expect(missing.find((m) => m.key === "food")?.speech).toBe("Ik heb honger.");
    expect(missing.find((m) => m.key === "stimulation")?.speech).toBe("Ik verveel me.");
    expect(missing.find((m) => m.key === "rest")?.shortage).toBeCloseTo(0.05, 8);
    expect(missingNeeds(full(), rules)).toEqual([]);
    expect(sortedMissingNeeds(needs, rules)).toEqual(missing);
    expect(shortageNeedKeys(needs, rules)).toEqual(["social", "food", "rest", "stimulation"]);
  });

  it("kiest deterministisch een korte reactie uit een reactiebank", () => {
    const lines = ["Een.", "Twee.", "Drie."];
    const a = pickReaction(lines, [1, "draw_in_atelier", 5]);
    const b = pickReaction(lines, [1, "draw_in_atelier", 5]);
    expect(a).toBe(b);
    expect(lines).toContain(a);
    expect(pickReaction([], [1])).toBe("");
    expect(pickReaction(undefined, [1])).toBe("");
    expect(stableHash(["a", "b"])).toBe(stableHash(["a", "b"]));
    expect(stableHash(["a", "b"])).not.toBe(stableHash(["b", "a"]));
  });
});
