import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { TimeSystem, formatClock, normalizeMinute } from "../src/sim/TimeSystem";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

describe("TimeSystem", () => {
  const time = new TimeSystem(config.character.rhythm, config.weather);

  it("gebruikt het v2.1 nachtritme 16:00-09:00 uit character-core.json", () => {
    expect(config.character.rhythm.active_start_hour).toBe(16);
    expect(config.character.rhythm.active_end_hour).toBe(9);
    expect(time.isActiveMinute(16 * 60)).toBe(true);
    expect(time.isActiveMinute(23 * 60 + 59)).toBe(true);
    expect(time.isActiveMinute(0)).toBe(true);
    expect(time.isActiveMinute(8 * 60 + 59)).toBe(true);
    expect(time.isSleepMinute(9 * 60)).toBe(true);
    expect(time.isSleepMinute(12 * 60)).toBe(true);
    expect(time.isSleepMinute(15 * 60 + 59.9)).toBe(true);
    expect(time.isActiveMinute(9 * 60)).toBe(false);
  });

  it("bouwt de activiteit op van ontwaken rond 16:00 tot hoog in de nacht en laat af naar 09:00", () => {
    expect(time.activityForMinute(12 * 60)).toBe(0);
    expect(time.activityForMinute(9 * 60)).toBe(0);
    expect(time.activityForMinute(16 * 60)).toBeCloseTo(0.35, 5);
    expect(time.activityForMinute(16 * 60 + 30)).toBeCloseTo(0.42, 5);
    expect(time.activityForMinute(18 * 60 + 30)).toBeCloseTo(0.62, 5);
    expect(time.activityForMinute(22 * 60)).toBeCloseTo(0.95, 5);
    expect(time.activityForMinute(1 * 60)).toBeCloseTo(1, 5);
    expect(time.activityForMinute(4 * 60)).toBeCloseTo(0.95, 5);
    expect(time.activityForMinute(8 * 60 + 30)).toBeCloseTo(0.45, 5);
    expect(time.activityForMinute(16 * 60)).toBeLessThan(time.activityForMinute(19 * 60));
    expect(time.activityForMinute(19 * 60)).toBeLessThan(time.activityForMinute(22 * 60));
    expect(time.activityForMinute(22 * 60)).toBeLessThanOrEqual(time.activityForMinute(1 * 60));

    const wake = time.rhythmStateForMinute(16 * 60 + 30);
    expect(wake).toMatchObject({
      sleeping: false,
      phase: "last_light",
      label: "Last light",
      window: "wakker 16:00–09:00",
    });
    expect(wake.activity).toBeCloseTo(0.42, 5);
    expect(wake.guidance).toContain("actiever");
    const night = time.rhythmStateForMinute(22 * 60);
    expect(night.phase).toBe("night");
    expect(night.activity).toBeGreaterThanOrEqual(0.94);
    const asleep = time.rhythmStateForMinute(12 * 60);
    expect(asleep).toMatchObject({ sleeping: true, phase: "slaap", activity: 0 });
  });

  it("loopt 3× op day_length_sec 28800: 20 echte seconden per wereldminuut en 8 uur per dag", () => {
    expect(time.timeScaleFor(false)).toBe(3);
    expect(time.timeScaleFor(true)).toBe(3);
    expect(time.secondsPerWorldMinute).toBe(20);
    expect(time.needDecayScaleFor(false)).toBe(4.7);
    expect(time.needDecayScaleFor(true)).toBe(30);

    const awake = time.advance(1, 960, 60_000, false);
    expect(awake.day).toBe(1);
    expect(awake.minute).toBeCloseTo(960 + 3, 8);

    const twentySeconds = time.advance(1, 960, 20_000, false);
    expect(twentySeconds.minute).toBeCloseTo(961, 8);

    const asleep = time.advance(2, 540, 20_000, true);
    expect(asleep.day).toBe(2);
    expect(asleep.minute).toBeCloseTo(541, 8);

    // 24 echte uren = 3 werelddagen = 3 × 1440 wereldminuten.
    const afterFullDay = time.advance(1, 960, 24 * 3600 * 1000, false);
    expect(afterFullDay.day).toBe(4);
    expect(afterFullDay.minute).toBeCloseTo(960, 8);
  });

  it("telt dagen over middernacht goed door", () => {
    const wrapped = time.advance(1, 1439.9, 60 * 1000, false);
    expect(wrapped.day).toBe(2);
    expect(wrapped.minute).toBeCloseTo(1439.9 + 3 - 1440, 8);
    const newDay = time.advance(2, 0, 20_000, true);
    expect(newDay.day).toBe(2);
    expect(newDay.minute).toBeCloseTo(1, 8);
  });

  it("formatteert klok en normaliseert minuten", () => {
    expect(formatClock(1080)).toBe("18:00");
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(485.9)).toBe("08:05");
    expect(formatClock(1439.99)).toBe("23:59");
    expect(normalizeMinute(1440)).toBe(0);
    expect(normalizeMinute(-1)).toBe(1439);
  });

  it("geeft deterministisch weer per dag en minuut", () => {
    const labels = ["clear", "partly cloudy", "overcast", "mist", "drizzle", "rain", "thunderstorm"];
    const a = time.weatherFor(1, 1080);
    const b = time.weatherFor(1, 1080);
    expect(a).toEqual(b);
    expect(labels).toContain(a.label);
    expect(Math.abs(a.modifier)).toBeLessThanOrEqual(0.15);
    expect(a.blend).toBeGreaterThanOrEqual(0);
    expect(a.blend).toBeLessThanOrEqual(1);
    expect(Number.isFinite(a.temperatureC)).toBe(true);
    const d = time.weatherFor(1, 1080 + 180);
    expect(labels).toContain(d.label);
  });
});
