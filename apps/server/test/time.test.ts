import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config";
import { WorldEngine } from "../src/sim/WorldEngine";
import {
  TimeSystem,
  daysBetweenDateKeys,
  formatClock,
  localDateKey,
  localMinuteOfDay,
  normalizeMinute,
  zonedClock,
} from "../src/sim/TimeSystem";
import { FakeBrainStore } from "./helpers/brainFakeStore";
import { makeStore } from "./helpers/brainTestUtils";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const time = new TimeSystem(config.character.rhythm);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("wereldklok 3× versneld (1 werelddag = 8 echte uren, Europe/Amsterdam)", () => {
  it("gebruikt het v2.1 nachtritme 16:00-09:00 en day_length_sec 28800", () => {
    expect(config.character.rhythm.day_length_sec).toBe(28800);
    expect(config.character.rhythm.timezone).toBe("Europe/Amsterdam");
    expect(time.timeZone).toBe("Europe/Amsterdam");
    expect(time.timeScaleFor(false)).toBe(3);
    expect(time.timeScaleFor(true)).toBe(3);
    expect(time.secondsPerWorldMinute).toBe(20);
    // Real-time needs-schaal blijft ongewijzigd zodat de balans per echt uur gelijk blijft.
    expect(time.needDecayScaleFor(false)).toBe(4.7);
    expect(time.needDecayScaleFor(true)).toBe(30);
    expect(time.isActiveMinute(16 * 60)).toBe(true);
    expect(time.isActiveMinute(8 * 60 + 59)).toBe(true);
    expect(time.isSleepMinute(9 * 60)).toBe(true);
    expect(time.isSleepMinute(15 * 60 + 59)).toBe(true);
    expect(time.isActiveMinute(15 * 60 + 59)).toBe(false);

    const nextMinute = time.advance(1, 960, 60_000, false);
    expect(nextMinute.day).toBe(1);
    expect(nextMinute.minute).toBeCloseTo(960 + 3, 8);
    const fullDay = time.advance(1, 960, 24 * 3600 * 1000, false);
    expect(fullDay.day).toBe(4);
    expect(fullDay.minute).toBeCloseTo(960, 8);
    // Slaap 09:00–16:00 = 7 werelduren = 420 wereldminuten = 2 uur 20 min echt.
    const slept = time.advance(2, 9 * 60, 2 * 3600 * 1000 + 20 * 60 * 1000, true);
    expect(slept.day).toBe(2);
    expect(slept.minute).toBeCloseTo(16 * 60, 8);
    // Wakker 16:00–09:00 = 17 werelduren = 1020 wereldminuten = 5 uur 40 min echt.
    const awake = time.advance(2, 16 * 60, 5 * 3600 * 1000 + 40 * 60 * 1000, false);
    expect(awake.day).toBe(3);
    expect(awake.minute).toBeCloseTo(9 * 60, 8);
    expect(formatClock(715)).toBe("11:55");
    expect(normalizeMinute(1440)).toBe(0);
  });

  it("leest de Amsterdamse klok goed in wintertijd en zomertijd (Intl/DST)", () => {
    const winterMs = Date.UTC(2026, 11, 17, 10, 55, 0); // 11:55 CET
    const winter = zonedClock(winterMs);
    expect(winter).toMatchObject({ year: 2026, month: 12, day: 17, hour: 11, minute: 55, dateKey: "2026-12-17" });
    expect(winter.minuteOfDay).toBeCloseTo(715, 8);
    expect(localMinuteOfDay(winterMs)).toBeCloseTo(715, 8);
    expect(formatClock(localMinuteOfDay(winterMs))).toBe("11:55");
    expect(localDateKey(winterMs)).toBe("2026-12-17");
    const winterSync = time.syncToLocal(winterMs);
    expect(winterSync.minute).toBeCloseTo(715, 8);
    expect(winterSync.dateKey).toBe("2026-12-17");
    expect(winterSync.clock.hour).toBe(11);

    const summerMs = Date.UTC(2026, 6, 1, 10, 55, 0); // 12:55 CEST (UTC+2)
    const summer = zonedClock(summerMs);
    expect(summer).toMatchObject({ year: 2026, month: 7, day: 1, hour: 12, minute: 55, dateKey: "2026-07-01" });
    expect(localMinuteOfDay(summerMs)).toBeCloseTo(12 * 60 + 55, 8);
    expect(formatClock(localMinuteOfDay(summerMs))).toBe("12:55");
    expect(time.syncToLocal(summerMs).dateKey).toBe("2026-07-01");

    // 23:30 UTC is in Amsterdam al 00:30 de volgende dag.
    const aroundMidnight = Date.UTC(2026, 11, 16, 23, 30, 0);
    expect(localDateKey(aroundMidnight)).toBe("2026-12-17");
    expect(localMinuteOfDay(aroundMidnight)).toBeCloseTo(30, 8);

    expect(daysBetweenDateKeys("2026-12-16", "2026-12-17")).toBe(1);
    expect(daysBetweenDateKeys("2026-12-17", "2026-12-16")).toBe(-1);
    expect(daysBetweenDateKeys("2026-12-17", "2026-12-17")).toBe(0);
    expect(daysBetweenDateKeys("kapot", "2026-12-17")).toBe(0);
  });

  it("initialiseert een engine met vaste nowMs op de lokale Amsterdamse tijd", () => {
    // 11:45 UTC = 12:45 CET: Alder hoort dan te slapen.
    const daytimeStore = makeStore(config);
    const daytime = new WorldEngine(config, daytimeStore, {
      nowMs: Date.UTC(2026, 11, 17, 11, 45, 0),
      tickMs: 1000,
      seed: 1,
    });
    const dayNow = daytime.getNow();
    expect(dayNow.world.clock).toBe("12:45");
    expect(dayNow.world.sleeping).toBe(true);
    expect(dayNow.world.phase).toBe("sleep");
    expect(dayNow.doing.action).toBe("rest_at_roost");
    expect(dayNow.position.location).toBe("roost");
    expect(daytime.getAvailableActions()).toEqual([]);

    // 16:30 CET: Alder is wakker in de laatste lichturen.
    const afternoonStore = makeStore(config);
    const afternoon = new WorldEngine(config, afternoonStore, {
      nowMs: Date.UTC(2026, 11, 16, 15, 30, 0),
      tickMs: 1000,
      seed: 1,
    });
    const afternoonNow = afternoon.getNow();
    expect(afternoonNow.world.clock).toBe("16:30");
    expect(afternoonNow.world.sleeping).toBe(false);
    expect(afternoonNow.world.phase).toBe("active");
    expect(afternoonNow.world.day).toBe(1);
    expect(afternoonNow.doing.action).toBeNull();

    // 18:00 CET: Alder is wakker en actiever dan bij het ontwaken.
    const eveningStore = makeStore(config);
    const evening = new WorldEngine(config, eveningStore, { nowMs: Date.UTC(2026, 11, 16, 17, 0, 0), tickMs: 1000, seed: 1 });
    const eveningNow = evening.getNow();
    expect(eveningNow.world.clock).toBe("18:00");
    expect(eveningNow.world.sleeping).toBe(false);
    expect(eveningNow.world.day).toBe(1);
    expect(eveningNow.doing.action).toBeNull();
    expect(time.activityForMinute(18 * 60)).toBeGreaterThan(time.activityForMinute(16 * 60 + 30));
  });

  it("loopt in wall-clockmodus 3× sneller: 1 wereldminuut per 20 echte seconden, dagwissel om middernacht", () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 17, 11, 45, 0)); // 12:45 CET
    const store = makeStore(config);
    const engine = new WorldEngine(config, store, { tickMs: 1000, seed: 7 });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onSleepBegan: () => undefined });

    expect(engine.isSleeping()).toBe(true);
    expect(engine.getNow().world.day).toBe(1);
    expect(engine.getNow().world.clock).toBe("12:45");
    expect(engine.getNow().world.sleeping).toBe(true);
    expect(engine.getNow().world.time_scale).toBe(3);

    // 20 echte seconden later = exact 1 wereldminuut later.
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 17, 11, 45, 20));
    engine.tick();
    expect(engine.getNow().world.clock).toBe("12:46");
    expect(engine.getNow().world.minute).toBeCloseTo(766, 4);
    expect(engine.isSleeping()).toBe(true);

    // 10 echte minuten later = 30 wereldminuten later.
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 17, 11, 55, 20));
    engine.tick();
    expect(engine.getNow().world.clock).toBe("13:16");
    expect(engine.getNow().world.minute).toBeCloseTo(796, 4);
    expect(engine.isSleeping()).toBe(true);
    engine.stop();

    // Dagwissel om middernacht (wereldtijd): 5 echte minuten = 15 wereldminuten.
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 17, 22, 50, 0)); // 23:50 CET
    const rolloverStore = makeStore(config);
    const rollover = new WorldEngine(config, rolloverStore, { tickMs: 1000, seed: 8 });
    rollover.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    expect(rollover.getNow().world.clock).toBe("23:50");
    expect(rollover.getNow().world.day).toBe(1);
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 17, 22, 55, 0));
    rollover.tick();
    expect(rollover.getNow().world.day).toBe(2);
    expect(rollover.getNow().world.clock).toBe("00:05");
    expect(rollover.isSleeping()).toBe(false);
    rollover.stop();

    // Wakker om 16:00 na 5 echte minuten vanaf 15:45 (15 wereldminuten).
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 17, 14, 45, 0)); // 15:45 CET
    const wakeStore = makeStore(config);
    const wake = new WorldEngine(config, wakeStore, { tickMs: 1000, seed: 9 });
    wake.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
    expect(wake.isSleeping()).toBe(true);
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 17, 14, 50, 0));
    wake.tick();
    expect(wake.isSleeping()).toBe(false);
    expect(wake.getNow().world.clock).toBe("16:00");
    expect(wake.getNow().world.day).toBe(1);
    wake.stop();
  });

  it("hervat in wall-clockmodus de bewaarde wereldtijd zonder te springen (dag 5, 13:10) en loopt daarna 3× door", () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 17, 15, 0, 0)); // 16:00 CET
    const store = makeStore(config);
    const engine1 = new WorldEngine(config, store, { tickMs: 1000, seed: 3 });
    engine1.setCallbacks({ onDecisionNeeded: () => undefined });
    expect(engine1.isSleeping()).toBe(false);
    expect(engine1.getNow().world.clock).toBe("16:00");
    engine1.stop();

    // Simuleer de live opgeslagen stand vóór de omschakeling: dag 5 rond 13:10, slapend.
    const saved = store.getAgentState()!;
    store.saveAgentState({
      ...saved,
      world_day: 5,
      world_minute: 13 * 60 + 10,
      is_sleeping: 1,
      updated_at: new Date(Date.UTC(2026, 11, 17, 12, 0, 0)).toISOString(),
    });

    // Herstart de volgende kalenderdag om 12:45 CET: de wereldtijd mag niet naar de lokale klok springen.
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 18, 11, 45, 0));
    const engine2 = new WorldEngine(config, store, { tickMs: 1000, seed: 3 });
    engine2.setCallbacks({ onDecisionNeeded: () => undefined });
    const now = engine2.getNow();
    expect(now.world.day).toBe(5);
    expect(now.world.clock).toBe("13:10");
    expect(now.world.sleeping).toBe(true);
    expect(now.world.time_scale).toBe(3);
    expect(now.position.location).toBe("roost");
    expect(now.doing.action).toBe("rest_at_roost");

    // 60 echte seconden na herstart = 3 wereldminuten.
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 18, 11, 46, 0));
    engine2.tick();
    expect(engine2.getNow().world.clock).toBe("13:13");
    expect(engine2.getNow().world.day).toBe(5);
    engine2.stop();
  });

  it("regressie: om 12:52 Amsterdamse tijd staat de klok op 12:52 met slaapstand (niet 06:16 met sleeping false)", () => {
    // 11:52 UTC = 12:52 CET: Alder hoort te slapen in De Roost.
    const midday = new WorldEngine(config, makeStore(config), {
      nowMs: Date.UTC(2026, 11, 17, 11, 52, 0),
      tickMs: 1000,
      seed: 1,
    });
    const middayNow = midday.getNow();
    expect(middayNow.world.clock).toBe("12:52");
    expect(middayNow.world.minute).toBeCloseTo(12 * 60 + 52, 1);
    expect(middayNow.world.sleeping).toBe(true);
    expect(middayNow.world.phase).toBe("sleep");
    expect(middayNow.doing.action).toBe("rest_at_roost");
    expect(middayNow.position.location).toBe("roost");
    expect(midday.getAvailableActions()).toEqual([]);

    // Ook in wall-clockmodus (Date.now) precies dezelfde Amsterdamse tijd en slaapfase.
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 17, 11, 52, 0));
    const wallStore = new FakeBrainStore();
    wallStore.initLockedSheet(config.character.character_sheet_locked);
    const wall = new WorldEngine(config, wallStore, { tickMs: 1000, seed: 5 });
    expect(wall.getNow().world.clock).toBe("12:52");
    expect(wall.getNow().world.sleeping).toBe(true);
    expect(wall.isSleeping()).toBe(true);
    expect(wall.getNow().world.phase).toBe("sleep");
    wall.stop();

    // 05:16 UTC = 06:16 CET: binnen het ritme (16:00-09:00), dus wakker met klok 06:16.
    nowSpy.mockReturnValue(Date.UTC(2026, 11, 17, 5, 16, 0));
    const early = new WorldEngine(config, makeStore(config), { tickMs: 1000, seed: 6 });
    const earlyNow = early.getNow();
    expect(earlyNow.world.clock).toBe("06:16");
    expect(earlyNow.world.minute).toBeCloseTo(6 * 60 + 16, 1);
    expect(earlyNow.world.sleeping).toBe(false);
    expect(earlyNow.world.phase).toBe("active");
    expect(early.getAvailableActions().length).toBeGreaterThan(0);
    early.stop();

    // Zomertijd (CEST): 10:55 UTC = 12:55 in Amsterdam, nog steeds slaapstand overdag.
    const summer = new WorldEngine(config, makeStore(config), {
      nowMs: Date.UTC(2026, 6, 1, 10, 55, 0),
      tickMs: 1000,
      seed: 7,
    });
    const summerNow = summer.getNow();
    expect(summerNow.world.clock).toBe("12:55");
    expect(summerNow.world.minute).toBeCloseTo(12 * 60 + 55, 1);
    expect(summerNow.world.sleeping).toBe(true);
    expect(summerNow.world.phase).toBe("sleep");
  });
});
