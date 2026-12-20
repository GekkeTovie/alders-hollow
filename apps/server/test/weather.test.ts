import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { TimeSystem } from "../src/sim/TimeSystem";
import { WeatherSystem } from "../src/sim/WeatherSystem";
import { WorldEngine } from "../src/sim/WorldEngine";
import { makeStore } from "./helpers/brainTestUtils";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const ALL_KINDS = ["clear", "partly_cloudy", "overcast", "mist", "drizzle", "rain", "thunderstorm"] as const;
const ALL_LABELS = ["clear", "partly cloudy", "overcast", "mist", "drizzle", "rain", "thunderstorm"];

describe("WeatherSystem", () => {
  const weather = new WeatherSystem(config.weather);

  it("is deterministisch voor dezelfde dag en minuut", () => {
    const other = new WeatherSystem(config.weather);
    for (const day of [1, 2, 5, 12]) {
      for (const minute of [0, 35, 240, 719.5, 1080, 1439]) {
        expect(weather.weatherFor(day, minute)).toEqual(other.weatherFor(day, minute));
      }
    }
    expect(weather.weatherFor(3, 500)).toEqual(weather.weatherFor(3, 500));
  });

  it("laat alle zeven weertypes binnen zeven dagen voorbijkomen", () => {
    const seen = new Set<string>();
    for (let day = 1; day <= 7; day += 1) {
      for (let minute = 0; minute < 1440; minute += 5) {
        seen.add(weather.weatherFor(day, minute).kind);
      }
    }
    for (const kind of ALL_KINDS) expect(seen.has(kind)).toBe(true);
  });

  it("bouwt elke dag uit slots van minstens de ingestelde duur zonder gaten", () => {
    const mins = new Map(config.weather.types.map((type) => [type.kind, type.min_hours * 60]));
    for (let day = 1; day <= 14; day += 1) {
      const timeline = weather.timelineForDay(day);
      expect(timeline.slots.length).toBeGreaterThanOrEqual(4);
      expect(timeline.slots[0]!.startMinute).toBe(0);
      expect(timeline.slots[timeline.slots.length - 1]!.endMinute).toBe(1440);
      let total = 0;
      for (let i = 0; i < timeline.slots.length; i += 1) {
        const slot = timeline.slots[i]!;
        expect(slot.durationMinutes).toBeGreaterThanOrEqual(Math.round(mins.get(slot.kind) ?? 0));
        expect(slot.endMinute - slot.startMinute).toBe(slot.durationMinutes);
        expect(ALL_LABELS).toContain(slot.label);
        if (i > 0) {
          expect(slot.startMinute).toBe(timeline.slots[i - 1]!.endMinute);
          expect(slot.kind).not.toBe(timeline.slots[i - 1]!.kind);
        }
        total += slot.durationMinutes;
      }
      expect(total).toBe(1440);
    }
  });

  it("houdt overgangen vloeiend: kleine stappen en blend van 0 naar 1", () => {
    let sawTransition = false;
    for (let day = 1; day <= 4; day += 1) {
      let previous = weather.weatherFor(day, 0);
      for (let minute = 1; minute < 1440; minute += 1) {
        const current = weather.weatherFor(day, minute);
        expect(Math.abs(current.modifier - previous.modifier)).toBeLessThanOrEqual(0.02);
        expect(Math.abs(current.temperatureC - previous.temperatureC)).toBeLessThanOrEqual(0.6);
        expect(current.blend).toBeGreaterThanOrEqual(0);
        expect(current.blend).toBeLessThanOrEqual(1);
        expect(Math.abs(current.modifier)).toBeLessThanOrEqual(0.15);
        if (current.blend > 0 && current.blend < 1) sawTransition = true;
        previous = current;
      }
      const timeline = weather.timelineForDay(day);
      for (const slot of timeline.slots) {
        const atStart = weather.weatherFor(day, slot.startMinute);
        expect(atStart.blend).toBe(0);
        expect(atStart.kind).toBe(slot.kind);
        const after = slot.startMinute + config.weather.transition_minutes;
        if (after < slot.endMinute) {
          expect(weather.weatherFor(day, after).blend).toBe(1);
        }
      }
    }
    expect(sawTransition).toBe(true);
  });

  it("maakt het 's nachts kouder met een vloeiende ramp", () => {
    expect(weather.nightFactor(720)).toBe(0);
    expect(weather.nightFactor(1380)).toBe(1);
    expect(weather.nightFactor(config.weather.night_start_minute)).toBeCloseTo(0.5, 5);
    expect(weather.nightFactor(config.weather.night_end_minute)).toBeCloseTo(0.5, 5);
    expect(weather.nightFactor(0)).toBe(1);
  });

  it("delegeert via TimeSystem en levert Engels label + mood in bereik", () => {
    const time = new TimeSystem(config.character.rhythm, config.weather);
    const scaledWeather = new WeatherSystem(config.weather, time.timeScaleFor());
    for (let day = 1; day <= 7; day += 1) {
      for (let minute = 0; minute < 1440; minute += 37) {
        const state = time.weatherFor(day, minute);
        expect(state).toEqual(scaledWeather.weatherFor(day, minute));
        expect(ALL_LABELS).toContain(state.label);
        expect(state.modifier).toBeGreaterThanOrEqual(-0.15);
        expect(state.modifier).toBeLessThanOrEqual(0.15);
        expect(ALL_KINDS).toContain(state.prevKind);
      }
    }
  });

  it("houdt weersduur en overgangen in echte tijd bij een 3× snellere wereldklok", () => {
    const fast = new WeatherSystem(config.weather, 3);
    const byKind = new Map(config.weather.types.map((type) => [type.kind, type]));
    for (let day = 1; day <= 14; day += 1) {
      const timeline = fast.timelineForDay(day);
      for (let i = 0; i < timeline.slots.length; i += 1) {
        const slot = timeline.slots[i]!;
        const rule = byKind.get(slot.kind)!;
        const realMinutes = slot.durationMinutes / 3;
        if (i < timeline.slots.length - 1) {
          expect(realMinutes).toBeGreaterThanOrEqual(rule.min_hours * 60 - 0.5);
          expect(realMinutes).toBeLessThanOrEqual(rule.max_hours * 60 + 0.5);
        }
        const afterTransition = slot.startMinute + Math.round(config.weather.transition_minutes * 3);
        if (afterTransition < slot.endMinute) {
          expect(fast.weatherFor(day, afterTransition).blend).toBe(1);
        }
      }
    }
  });

  it("valt zonder config terug op de standaardcyclus", () => {
    const fallback = new WeatherSystem();
    expect(ALL_LABELS).toContain(fallback.weatherFor(1, 600).label);
    expect(fallback.timelineForDay(1).slots[fallback.timelineForDay(1).slots.length - 1]!.endMinute).toBe(1440);
  });
});

describe("WorldEngine weather state", () => {
  it("zet de nieuwe weervelden in /now en in de besliscontext", () => {
    const engine = new WorldEngine(config, makeStore(config), {
      nowMs: Date.UTC(2026, 11, 16, 17, 0, 0),
      tickMs: 1000,
      seed: 1,
    });
    const world = engine.getNow().world;
    expect(ALL_LABELS).toContain(world.weather);
    expect(ALL_KINDS).toContain(world.weather_kind);
    expect(world.weather_prev === null || ALL_KINDS.includes(world.weather_prev!)).toBe(true);
    expect(world.weather_blend).toBeGreaterThanOrEqual(0);
    expect(world.weather_blend).toBeLessThanOrEqual(1);
    expect(typeof world.temperature_c).toBe("number");

    const context = engine.getDecisionContext("idle");
    expect(context.weather).toBe(world.weather);
    expect(context.weather_kind).toBe(world.weather_kind);
    expect(context.weather_blend).toBe(world.weather_blend);
    expect(context.temperature_c).toBe(world.temperature_c);
  });
});

describe("geen externe ambient pulse", () => {
  it("houdt de config vrij van AmbientPulse/Open-Meteo, ook met oude env-vlag", () => {
    expect(config).not.toHaveProperty("ambientPulse");
    const legacy = loadConfig({
      env: { LLM_ENABLED: "false", AMBIENT_PULSE_ENABLED: "true", AMBIENT_PULSE_URL: "https://example.invalid/weather" },
      doNotLoadEnvFile: true,
    });
    expect(legacy).not.toHaveProperty("ambientPulse");
    expect(JSON.stringify(legacy)).not.toContain("open-meteo");
  });

  it("start de engine zonder externe puls en houdt de stemming op de lokale weercyclus", () => {
    const engine = new WorldEngine(config, makeStore(config), {
      nowMs: Date.UTC(2026, 11, 16, 17, 0, 0),
      tickMs: 1000,
      seed: 1,
    });
    expect("ambientPulse" in engine).toBe(false);
    expect("ambientSnapshot" in engine).toBe(false);
    expect(typeof (engine as unknown as Record<string, unknown>).setAmbientSnapshot).toBe("undefined");
    expect(typeof (engine as unknown as Record<string, unknown>).getAmbientSnapshot).toBe("undefined");
    engine.start();
    engine.stop();
    engine.advance(1);
    const now = engine.getNow();
    // TimeSystem schaalt de weerduur mee met de wereldklok (3x).
    const expected = new WeatherSystem(config.weather, 3).weatherFor(now.world.day, now.world.minute);
    expect(now.world.weather).toBe(expected.label);
    expect(now.world.weather_kind).toBe(expected.kind);
    expect(now.world.weather_prev).toBe(expected.prevKind);
    expect(now.world.temperature_c).toBe(expected.temperatureC);
  });
});
