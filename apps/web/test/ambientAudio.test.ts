import { describe, expect, it } from "vitest";
import {
  AMBIENT_VOLUME_STORAGE_KEY,
  DEFAULT_AMBIENT_VOLUME,
  ambientSoundLevels,
  ambientTimeLevels,
  clampAmbientVolume,
  readAmbientVolume,
  writeAmbientVolume,
} from "../src/lib/weatherAudio";

describe("ambience volume", () => {
  it("starts soft at 25% and clamps out-of-range values", () => {
    expect(DEFAULT_AMBIENT_VOLUME).toBe(0.25);
    expect(clampAmbientVolume(-1)).toBe(0);
    expect(clampAmbientVolume(2)).toBe(1);
    expect(clampAmbientVolume(0.334)).toBe(0.33);
    expect(clampAmbientVolume(Number.NaN)).toBe(DEFAULT_AMBIENT_VOLUME);
  });

  it("reads the soft default and stores a chosen volume", () => {
    const store = new Map<string, string>();
    const original = globalThis.window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    };
    try {
      expect(readAmbientVolume()).toBe(0.25);
      writeAmbientVolume(0.6);
      expect(store.get(AMBIENT_VOLUME_STORAGE_KEY)).toBe("0.6");
      expect(readAmbientVolume()).toBe(0.6);
      writeAmbientVolume(5);
      expect(readAmbientVolume()).toBe(1);
      store.set(AMBIENT_VOLUME_STORAGE_KEY, "not-a-number");
      expect(readAmbientVolume()).toBe(0.25);
    } finally {
      (globalThis as { window?: unknown }).window = original;
    }
  });
});

describe("ambience follows time and weather", () => {
  it("puts night crickets at 23:00 and day birds at noon", () => {
    const night = ambientTimeLevels(23 * 60);
    expect(night.night).toBeGreaterThan(0.9);
    expect(night.day).toBeLessThan(0.1);
    const noon = ambientTimeLevels(12 * 60);
    expect(noon.day).toBeGreaterThan(0.9);
    expect(noon.night).toBeLessThan(0.1);
    const dusk = ambientTimeLevels(18 * 60);
    expect(dusk.day).toBeGreaterThan(0.1);
    expect(dusk.day).toBeLessThan(0.5);
    expect(dusk.night).toBeGreaterThan(0.5);
  });

  it("mixes weather levels with the time-of-day wildlife and lets rain damp it", () => {
    const clearNoon = ambientSoundLevels({ weather_kind: "clear", weather_blend: 1, minute: 720 });
    expect(clearNoon.rain).toBe(0);
    expect(clearNoon.day).toBeGreaterThan(0.9);
    expect(clearNoon.night).toBe(0);

    const clearNight = ambientSoundLevels({ weather_kind: "clear", weather_blend: 1, minute: 1380 });
    expect(clearNight.night).toBeGreaterThan(0.9);
    expect(clearNight.day).toBe(0);

    const stormNight = ambientSoundLevels({ weather_kind: "thunderstorm", weather_blend: 1, minute: 1380 });
    expect(stormNight.rain).toBeGreaterThan(0.8);
    expect(stormNight.thunder).toBe(true);
    expect(stormNight.night).toBeLessThan(clearNight.night);
    expect(stormNight.night).toBeGreaterThan(0);

    const rainNoon = ambientSoundLevels({ weather_kind: "rain", weather_blend: 1, minute: 720 });
    expect(rainNoon.day).toBeLessThan(clearNoon.day);
    expect(rainNoon.rain).toBeGreaterThan(0.5);
  });
});
