import { describe, expect, it } from "vitest";
import { moonPhaseForDay, skyCycleAt, starRotationStep } from "../src/scene/weather/skyCycle";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.slice(1);
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

describe("day-night sky cycle", () => {
  it("goes from night through twilight to day and back without sudden jumps", () => {
    const midnight = skyCycleAt(0, 1);
    const noon = skyCycleAt(720, 1);
    const sunrise = skyCycleAt(360, 1);
    const sunset = skyCycleAt(1080, 1);
    const evening = skyCycleAt(1240, 1);

    expect(midnight.dayFactor).toBe(0);
    expect(midnight.nightFactor).toBe(1);
    expect(noon.dayFactor).toBe(1);
    expect(noon.nightFactor).toBe(0);
    expect(midnight.starVisibility).toBeGreaterThan(0.8);
    expect(noon.starVisibility).toBe(0);
    expect(sunrise.twilight).toBeGreaterThan(0.8);
    expect(sunset.twilight).toBeGreaterThan(0.8);
    expect(noon.twilight).toBe(0);
    expect(evening.nightFactor).toBeGreaterThan(0.5);

    // The zenith goes from dark night blue to bright day blue; the horizon keeps a dusk tone at twilight.
    const nightRgb = hexToRgb(midnight.zenithColor);
    const dayRgb = hexToRgb(noon.zenithColor);
    expect(dayRgb[2]).toBeGreaterThan(nightRgb[2] + 40);
    expect(midnight.horizonColor).toBe(midnight.zenithColor);
    expect(noon.horizonColor).not.toBe(noon.zenithColor);
    expect(sunrise.horizonColor).not.toBe(sunrise.zenithColor);
    expect(skyCycleAt(420, 1).horizonColor).not.toBe(midnight.zenithColor);

    // No abrupt step in colour or star visibility between neighbouring minutes across a whole day.
    let previous = skyCycleAt(0, 1);
    for (let minute = 1; minute <= 1440; minute += 1) {
      const next = skyCycleAt(minute, 1);
      expect(Math.abs(next.starVisibility - previous.starVisibility)).toBeLessThanOrEqual(0.06);
      const prevZenith = hexToRgb(previous.zenithColor);
      const nextZenith = hexToRgb(next.zenithColor);
      for (let channel = 0; channel < 3; channel += 1) {
        expect(Math.abs(nextZenith[channel]! - prevZenith[channel]!)).toBeLessThanOrEqual(10);
      }
      const prevHorizon = hexToRgb(previous.horizonColor);
      const nextHorizon = hexToRgb(next.horizonColor);
      for (let channel = 0; channel < 3; channel += 1) {
        expect(Math.abs(nextHorizon[channel]! - prevHorizon[channel]!)).toBeLessThanOrEqual(14);
      }
      previous = next;
    }
  });

  it("rotates the star field slowly across the day", () => {
    expect(starRotationStep()).toBeCloseTo((Math.PI * 2) / 1440, 8);
    const start = skyCycleAt(0, 1);
    const quarter = skyCycleAt(360, 1);
    const half = skyCycleAt(720, 1);
    expect(quarter.starRotation).toBeGreaterThan(start.starRotation);
    expect(half.starRotation).toBeGreaterThan(quarter.starRotation);
    expect(skyCycleAt(1439, 1).starRotation).toBeGreaterThan(half.starRotation);
    expect(skyCycleAt(1439, 1).starRotation).toBeCloseTo(Math.PI * 2 - starRotationStep(), 6);
    expect(skyCycleAt(1440, 1).starRotation).toBeCloseTo(0, 6);
  });

  it("runs the moon illumination through new, full and new again", () => {
    const newMoon = moonPhaseForDay(1);
    const fullMoon = moonPhaseForDay(1 + 29.530588853 / 2);
    const late = moonPhaseForDay(1 + 29.530588853);
    expect(newMoon.illumination).toBeLessThan(0.05);
    expect(fullMoon.illumination).toBeGreaterThan(0.95);
    expect(late.illumination).toBeLessThan(0.05);
    expect(newMoon.waxing).toBe(true);
    expect(fullMoon.waxing).toBe(false);
    expect(skyCycleAt(720, 3).moonIllumination).toBeGreaterThan(0);
    expect(skyCycleAt(720, 1).moonIllumination).toBeLessThan(0.05);
  });
});
