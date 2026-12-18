import { describe, expect, it } from "vitest";
import {
  WEATHER_KINDS,
  WEATHER_VISUALS,
  daylightFromMinute,
  isWetOrCold,
  normalizeWeatherKind,
  resolveWeatherVisual,
  weatherWorldFromVisual,
} from "../src/scene/weather/weatherVisual";

describe("weather visuals", () => {
  it("has a visual profile for all seven weather kinds", () => {
    expect(WEATHER_KINDS).toHaveLength(7);
    for (const kind of WEATHER_KINDS) {
      const visual = WEATHER_VISUALS[kind];
      expect(visual.kind).toBe(kind);
      expect(visual.cloudCover).toBeGreaterThanOrEqual(0);
      expect(visual.cloudCover).toBeLessThanOrEqual(1);
      expect(visual.rain).toBeGreaterThanOrEqual(0);
      expect(visual.rain).toBeLessThanOrEqual(1);
      expect(visual.wind).toBeGreaterThanOrEqual(0);
      expect(visual.wind).toBeLessThanOrEqual(1);
      expect(visual.skyTint).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("resolves clear, overcast, rain and thunderstorm from kind or label", () => {
    expect(resolveWeatherVisual({ weather_kind: "clear" }).kind).toBe("clear");
    expect(resolveWeatherVisual({ weather: "overcast" }).kind).toBe("overcast");
    expect(resolveWeatherVisual({ weather: "regen" }).kind).toBe("rain");
    expect(resolveWeatherVisual({ weather: "onweer" }).kind).toBe("thunderstorm");
    expect(resolveWeatherVisual({ weather: "licht bewolkt" }).kind).toBe("partly_cloudy");
    expect(normalizeWeatherKind("mistig")).toBe("mist");
    expect(normalizeWeatherKind("soft rain")).toBe("rain");
    expect(normalizeWeatherKind("unknown")).toBeNull();
  });

  it("falls back to a calm sky when weather is missing", () => {
    const visual = resolveWeatherVisual({});
    expect(visual.kind).toBe("partly_cloudy");
    expect(visual.rain).toBe(0);
    expect(visual.cloudCover).toBeGreaterThan(0);
  });

  it("blends previous and current visuals during a transition", () => {
    const start = resolveWeatherVisual({
      weather_kind: "rain",
      weather_prev: "clear",
      weather_blend: 0,
      temperature_c: 8,
    });
    const mid = resolveWeatherVisual({
      weather_kind: "rain",
      weather_prev: "clear",
      weather_blend: 0.5,
      temperature_c: 8,
    });
    const end = resolveWeatherVisual({
      weather_kind: "rain",
      weather_prev: "clear",
      weather_blend: 1,
      temperature_c: 8,
    });
    expect(start.cloudCover).toBeCloseTo(WEATHER_VISUALS.clear.cloudCover, 5);
    expect(end.cloudCover).toBeCloseTo(WEATHER_VISUALS.rain.cloudCover, 5);
    expect(mid.rain).toBeGreaterThan(start.rain);
    expect(mid.rain).toBeLessThan(end.rain);
    expect(mid.cloudCover).toBeGreaterThan(start.cloudCover);
    expect(mid.cloudCover).toBeLessThan(end.cloudCover);
  });

  it("keeps every visual value inside its range", () => {
    const mid = resolveWeatherVisual({
      weather_kind: "thunderstorm",
      weather_prev: "mist",
      weather_blend: 0.37,
      temperature_c: 4,
    });
    expect(mid.rain).toBeGreaterThanOrEqual(0);
    expect(mid.rain).toBeLessThanOrEqual(1);
    expect(mid.fog).toBeGreaterThanOrEqual(0);
    expect(mid.fog).toBeLessThanOrEqual(1);
    expect(mid.starFactor).toBeGreaterThanOrEqual(0);
    expect(mid.starFactor).toBeLessThanOrEqual(1);
    expect(mid.lightning).toBeGreaterThanOrEqual(0);
    expect(mid.lightning).toBeLessThanOrEqual(1);
  });

  it("marks cold air and rain as wet or cold", () => {
    const cold = resolveWeatherVisual({ weather_kind: "rain", temperature_c: 2 });
    expect(cold.cold).toBeCloseTo(0.75, 5);
    expect(isWetOrCold(cold)).toBe(true);
    const warmClear = resolveWeatherVisual({ weather_kind: "clear", temperature_c: 20 });
    expect(warmClear.cold).toBe(0);
    expect(isWetOrCold(warmClear)).toBe(false);
  });

  it("derives a daylight factor from the world minute", () => {
    const noon = daylightFromMinute(720);
    expect(noon.dayFactor).toBeGreaterThan(0.95);
    expect(noon.nightFactor).toBeLessThan(0.05);
    const midnight = daylightFromMinute(0);
    expect(midnight.dayFactor).toBeLessThan(0.05);
    expect(midnight.nightFactor).toBeGreaterThan(0.95);
  });

  it("round-trips a resolved visual through the compact world shape", () => {
    const visual = resolveWeatherVisual({ weather_kind: "mist", temperature_c: 7 });
    const roundTrip = resolveWeatherVisual({ ...weatherWorldFromVisual(visual), minute: 720 });
    expect(roundTrip.kind).toBe("mist");
    expect(roundTrip.fog).toBeCloseTo(visual.fog, 5);
    expect(roundTrip.temperatureC).toBeCloseTo(visual.temperatureC, 5);
  });
});
