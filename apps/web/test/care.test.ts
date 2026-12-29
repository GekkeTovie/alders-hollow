import { describe, expect, it } from "vitest";
import { careEffects, careWarning } from "@alders-hollow/shared";
import { careMeterPercent, careStatusText, careWarningText } from "../src/lib/care";

describe("Golf 8 — care HUD helpers", () => {
  it("formats steady and slowed effects", () => {
    expect(careStatusText(careEffects(0.1, 0.2))).toBe("Steady · no slowdown");
    const slowed = careEffects(0.9, 0.2);
    expect(careStatusText(slowed)).toContain("Quiet and slowed");
    expect(careStatusText(slowed)).toContain("0.64");
  });

  it("shows a short warning only above the threshold", () => {
    expect(careWarningText(careWarning(0.1, 0.2))).toBeNull();
    expect(careWarningText(careWarning(0.8, 0.2))).toContain("thirsty");
    expect(careWarningText(careWarning(0.2, 0.8))).toContain("hungry");
    expect(careWarningText(careWarning(0.8, 0.8))).toContain("thirsty and hungry");
  });

  it("clamps meter percentages to 0..100", () => {
    expect(careMeterPercent(0)).toBe(0);
    expect(careMeterPercent(0.126)).toBe(13);
    expect(careMeterPercent(1)).toBe(100);
    expect(careMeterPercent(Number.NaN)).toBe(0);
    expect(careMeterPercent(2)).toBe(100);
    expect(careMeterPercent(-1)).toBe(0);
  });
});
