import { describe, expect, it } from "vitest";
import { energyPercent, formatPercent, moodPercent, progressPercent, toPercent } from "../src/lib/percent";

describe("percent-helpers", () => {
  it("toPercent rondt 0..1 af en begrenst buiten de grenzen", () => {
    expect(toPercent(0)).toBe(0);
    expect(toPercent(1)).toBe(100);
    expect(toPercent(0.855)).toBe(86);
    expect(toPercent(0.424)).toBe(42);
    expect(toPercent(-0.4)).toBe(0);
    expect(toPercent(1.7)).toBe(100);
    expect(toPercent(Number.NaN)).toBe(0);
  });

  it("formatPercent zet een percentage achter de waarde", () => {
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(0.5)).toBe("50%");
    expect(formatPercent(1)).toBe("100%");
    expect(formatPercent(4)).toBe("100%");
  });

  it("energyPercent en moodPercent mappen -1..1 naar 0..100", () => {
    expect(energyPercent(-1)).toBe(0);
    expect(energyPercent(0)).toBe(50);
    expect(energyPercent(1)).toBe(100);
    expect(energyPercent(-2)).toBe(0);
    expect(energyPercent(2)).toBe(100);
    expect(energyPercent(Number.NaN)).toBe(50);
    expect(moodPercent(-1)).toBe(0);
    expect(moodPercent(-0.2)).toBe(40);
    expect(moodPercent(0.3)).toBe(65);
    expect(moodPercent(1)).toBe(100);
    expect(moodPercent(Number.POSITIVE_INFINITY)).toBe(50);
  });

  it("progressPercent geeft null zonder voortgang en rondt anders af", () => {
    expect(progressPercent(null)).toBeNull();
    expect(progressPercent(undefined)).toBeNull();
    expect(progressPercent(Number.NaN)).toBeNull();
    expect(progressPercent(0)).toBe(0);
    expect(progressPercent(0.5)).toBe(50);
    expect(progressPercent(0.905)).toBe(91);
    expect(progressPercent(1.2)).toBe(100);
    expect(progressPercent(-0.2)).toBe(0);
  });
});
