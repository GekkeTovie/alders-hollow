import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { TimeSystem, formatClock, normalizeMinute } from "../src/sim/TimeSystem";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

describe("TimeSystem", () => {
  const time = new TimeSystem(config.character.rhythm);

  it("gebruikt het nachtritme 15:00-08:00 uit character-core.json", () => {
    expect(config.character.rhythm.active_start_hour).toBe(15);
    expect(config.character.rhythm.active_end_hour).toBe(8);
    expect(time.isActiveMinute(15 * 60)).toBe(true);
    expect(time.isActiveMinute(23 * 60 + 59)).toBe(true);
    expect(time.isActiveMinute(0)).toBe(true);
    expect(time.isActiveMinute(7 * 60 + 59)).toBe(true);
    expect(time.isSleepMinute(8 * 60)).toBe(true);
    expect(time.isSleepMinute(12 * 60)).toBe(true);
    expect(time.isSleepMinute(14 * 60 + 59.9)).toBe(true);
    expect(time.isActiveMinute(8 * 60)).toBe(false);
  });

  it("bouwt de activiteit op van ontwaken rond 15:00 tot hoog in de nacht en laat af naar 08:00", () => {
    expect(time.activityForMinute(12 * 60)).toBe(0);
    expect(time.activityForMinute(8 * 60)).toBe(0);
    expect(time.activityForMinute(15 * 60)).toBeCloseTo(0.35, 5);
    expect(time.activityForMinute(15 * 60 + 30)).toBeCloseTo(0.4, 5);
    expect(time.activityForMinute(17 * 60 + 30)).toBeCloseTo(0.62, 5);
    expect(time.activityForMinute(21 * 60)).toBeCloseTo(0.95, 5);
    expect(time.activityForMinute(0)).toBeCloseTo(1, 5);
    expect(time.activityForMinute(3 * 60)).toBeCloseTo(0.95, 5);
    expect(time.activityForMinute(7 * 60 + 30)).toBeCloseTo(0.45, 5);
    expect(time.activityForMinute(15 * 60)).toBeLessThan(time.activityForMinute(18 * 60));
    expect(time.activityForMinute(18 * 60)).toBeLessThan(time.activityForMinute(21 * 60));
    expect(time.activityForMinute(21 * 60)).toBeLessThanOrEqual(time.activityForMinute(0));

    const wake = time.rhythmStateForMinute(15 * 60 + 30);
    expect(wake).toMatchObject({
      sleeping: false,
      phase: "laatste_daglicht",
      label: "Laatste daglicht",
      window: "wakker 15:00–08:00",
    });
    expect(wake.activity).toBeCloseTo(0.4, 5);
    expect(wake.guidance).toContain("actiever");
    const night = time.rhythmStateForMinute(22 * 60);
    expect(night.phase).toBe("nacht");
    expect(night.activity).toBeGreaterThan(0.9);
    const asleep = time.rhythmStateForMinute(12 * 60);
    expect(asleep).toMatchObject({ sleeping: true, phase: "slaap", activity: 0 });
  });

  it("loopt 1:1 met de echte tijd: 24 uur per werelddag, ook tijdens slaap", () => {
    expect(time.timeScaleFor(false)).toBe(1);
    expect(time.timeScaleFor(true)).toBe(1);

    const awake = time.advance(1, 1080, 1000, false);
    expect(awake.day).toBe(1);
    expect(awake.minute).toBeCloseTo(1080 + 1 / 60, 8);

    const asleep = time.advance(2, 480, 1000, true);
    expect(asleep.day).toBe(2);
    expect(asleep.minute).toBeCloseTo(480 + 1 / 60, 8);

    const oneMinuteLater = time.advance(1, 1080, 60000, false);
    expect(oneMinuteLater.minute).toBeCloseTo(1081, 8);

    // Een volledige dag: 17 uur wake (15:00-08:00) + 7 uur slaap (08:00-15:00) = 24 echte uren.
    const afterFullDay = time.advance(1, 1080, 24 * 3600 * 1000, false);
    expect(afterFullDay.day).toBe(2);
    expect(afterFullDay.minute).toBeCloseTo(1080, 8);
  });

  it("telt dagen over middernacht goed door", () => {
    const wrapped = time.advance(1, 1439.9, 60 * 1000, false);
    expect(wrapped.day).toBe(2);
    expect(wrapped.minute).toBeCloseTo(0.9, 8);
    const newDay = time.advance(2, 0, 1000, true);
    expect(newDay.day).toBe(2);
    expect(newDay.minute).toBeCloseTo(1 / 60, 8);
  });

  it("formatteert klok en normaliseert minuten", () => {
    expect(formatClock(1080)).toBe("18:00");
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(485.9)).toBe("08:05");
    expect(formatClock(1439.99)).toBe("23:59");
    expect(normalizeMinute(1440)).toBe(0);
    expect(normalizeMinute(-1)).toBe(1439);
  });

  it("geeft deterministisch weer per dag en tijdsblok", () => {
    const a = time.weatherFor(1, 1080);
    const b = time.weatherFor(1, 1080);
    expect(a).toEqual(b);
    expect(["helder", "mist", "motregen", "stil"]).toContain(a.label);
    expect(Math.abs(a.modifier)).toBeLessThanOrEqual(0.06);
    const d = time.weatherFor(1, 1080 + 180);
    expect(["helder", "mist", "motregen", "stil"]).toContain(d.label);
  });
});
