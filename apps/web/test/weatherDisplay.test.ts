import { describe, expect, it } from "vitest";
import { resolveWeatherVisual } from "../src/scene/weather/weatherVisual";
import { WEATHER_HUD_LABELS, formatTemperature, weatherHudLabel, weatherHudText } from "../src/lib/weatherDisplay";
import { readWeatherSoundPreference, weatherSoundLevels, writeWeatherSoundPreference } from "../src/lib/weatherAudio";

describe("HUD weather display", () => {
  it("gives every weather kind a readable label", () => {
    expect(weatherHudLabel("clear")).toBe("Clear");
    expect(weatherHudLabel("partly_cloudy")).toBe("Partly cloudy");
    expect(weatherHudLabel("overcast")).toBe("Overcast");
    expect(weatherHudLabel("mist")).toBe("Mist");
    expect(weatherHudLabel("drizzle")).toBe("Drizzle");
    expect(weatherHudLabel("rain")).toBe("Rain");
    expect(weatherHudLabel("thunderstorm")).toBe("Thunderstorm");
    expect(Object.keys(WEATHER_HUD_LABELS)).toHaveLength(7);
  });

  it("handles labels, unknown types and missing weather", () => {
    expect(weatherHudLabel("Regen")).toBe("Rain");
    expect(weatherHudLabel("snow_squall")).toBe("Snow squall");
    expect(weatherHudLabel("")).toBe("");
    expect(weatherHudLabel(null)).toBe("");
    expect(weatherHudText({})).toBe("Weather unavailable");
  });

  it("shows the weather type and rounded temperature", () => {
    expect(formatTemperature(6)).toBe("6°C");
    expect(formatTemperature(5.6)).toBe("6°C");
    expect(formatTemperature(-1.4)).toBe("-1°C");
    expect(formatTemperature(Number.NaN)).toBe("");
    expect(formatTemperature(undefined)).toBe("");
    expect(weatherHudText({ weather: "rain", weather_kind: "rain", temperature_c: 6 })).toBe("Rain · 6°C");
    expect(weatherHudText({ weather: "mist", temperature_c: 7.4 })).toBe("Mist · 7°C");
    expect(weatherHudText({ weather: "clear" })).toBe("Clear");
  });
});

describe("weather sound helpers", () => {
  it("derives rain, wind and thunder from the blended weather", () => {
    const storm = resolveWeatherVisual({ weather_kind: "thunderstorm", weather_blend: 1 });
    const clear = resolveWeatherVisual({ weather_kind: "clear", weather_blend: 1 });
    expect(weatherSoundLevels(storm).rain).toBeGreaterThan(0.8);
    expect(weatherSoundLevels(storm).thunder).toBe(true);
    expect(weatherSoundLevels(clear).rain).toBe(0);
    expect(weatherSoundLevels(clear).thunder).toBe(false);
    expect(weatherSoundLevels(null)).toEqual({ rain: 0, wind: 0, thunder: false });
  });

  it("is off by default and stores the opt-in choice", () => {
    const store = new Map<string, string>();
    const original = globalThis.window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    };
    try {
      expect(readWeatherSoundPreference()).toBe(false);
      writeWeatherSoundPreference(true);
      expect(readWeatherSoundPreference()).toBe(true);
      writeWeatherSoundPreference(false);
      expect(readWeatherSoundPreference()).toBe(false);
    } finally {
      (globalThis as { window?: unknown }).window = original;
    }
  });
});
