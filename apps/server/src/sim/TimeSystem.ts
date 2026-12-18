import type { CharacterCore } from "@alders-hollow/shared";
import { WeatherSystem, type WeatherConfig, type WeatherState } from "./WeatherSystem";

export type { WeatherConfig, WeatherState } from "./WeatherSystem";

export interface ClockState {
  day: number;
  minute: number;
}

export interface RhythmActivityPoint {
  /** Minuten na het begin van het actieve venster (0 = active_start_hour). */
  offset_min: number;
  /** Activiteitsniveau 0..1. */
  activity: number;
  /** Korte machinefase, bijvoorbeeld "schemering" of "nacht". */
  phase: string;
  /** Nederlandse weergavenaam voor de prompt. */
  label_nl: string;
}

type RhythmWithCurve = CharacterCore["rhythm"] & {
  activity_curve?: RhythmActivityPoint[];
};

export interface RhythmState {
  sleeping: boolean;
  phase: string;
  label: string;
  /** Activiteitsniveau 0..1; 0 tijdens slaap. */
  activity: number;
  /** Actief venster als leesbare klok, bijvoorbeeld "wakker 15:00–08:00". */
  window: string;
  /** Korte Nederlandse instructie voor de prompt. */
  guidance: string;
}

/** Standaardcurve: wakker rond 15:00, actiever in schemering en nacht, aflopend naar 08:00. */
export const DEFAULT_ACTIVITY_CURVE: readonly RhythmActivityPoint[] = [
  { offset_min: 0, activity: 0.35, phase: "ontwaken", label_nl: "Ontwaken" },
  { offset_min: 30, activity: 0.4, phase: "laatste_daglicht", label_nl: "Laatste daglicht" },
  { offset_min: 150, activity: 0.62, phase: "schemering", label_nl: "Schemering" },
  { offset_min: 270, activity: 0.82, phase: "schemering", label_nl: "Schemering" },
  { offset_min: 360, activity: 0.95, phase: "nacht", label_nl: "Nacht" },
  { offset_min: 540, activity: 1.0, phase: "diepe_nacht", label_nl: "Diepe nacht" },
  { offset_min: 720, activity: 0.95, phase: "late_nacht", label_nl: "Late nacht" },
  { offset_min: 900, activity: 0.68, phase: "late_nacht", label_nl: "Late nacht" },
  { offset_min: 990, activity: 0.45, phase: "dageraad", label_nl: "Dageraad" },
  { offset_min: 1020, activity: 0.35, phase: "dageraad", label_nl: "Dageraad" },
];

function validCurve(rhythm: CharacterCore["rhythm"]): RhythmActivityPoint[] {
  const raw = (rhythm as RhythmWithCurve).activity_curve;
  if (!Array.isArray(raw)) return [...DEFAULT_ACTIVITY_CURVE];
  const points = raw
    .filter(
      (point) =>
        point &&
        Number.isFinite(point.offset_min) &&
        Number.isFinite(point.activity) &&
        typeof point.phase === "string" &&
        typeof point.label_nl === "string",
    )
    .map((point) => ({
      offset_min: Math.max(0, point.offset_min),
      activity: Math.min(1, Math.max(0, point.activity)),
      phase: point.phase,
      label_nl: point.label_nl,
    }))
    .sort((a, b) => a.offset_min - b.offset_min);
  return points.length >= 2 ? points : [...DEFAULT_ACTIVITY_CURVE];
}

function activeWindow(rhythm: CharacterCore["rhythm"]): { start: number; end: number } {
  return {
    start: normalizeMinute(rhythm.active_start_hour * 60),
    end: normalizeMinute(rhythm.active_end_hour * 60),
  };
}

function clockHours(minute: number): string {
  return formatClock(minute);
}

/** Minuten sinds het begin van het actieve venster, of null tijdens slaap. */
export function activeOffsetMinutes(rhythm: CharacterCore["rhythm"], minute: number): number | null {
  const m = normalizeMinute(minute);
  const { start, end } = activeWindow(rhythm);
  if (start === end) return m;
  const isActive = start < end ? m >= start && m < end : m >= start || m < end;
  if (!isActive) return null;
  return m >= start ? m - start : 1440 - start + m;
}

/**
 * Activiteitsniveau (0..1) op een klokminuut. Tijdens slaap is het 0; overdag
 * bouwt het op vanaf het ontwaken en in de nacht blijft het hoog.
 */
export function activityForMinute(rhythm: CharacterCore["rhythm"], minute: number): number {
  const offset = activeOffsetMinutes(rhythm, minute);
  if (offset === null) return 0;
  const curve = validCurve(rhythm);
  const first = curve[0]!;
  const last = curve[curve.length - 1]!;
  if (offset <= first.offset_min) return first.activity;
  if (offset >= last.offset_min) return last.activity;
  for (let i = 1; i < curve.length; i += 1) {
    const right = curve[i]!;
    const left = curve[i - 1]!;
    if (offset <= right.offset_min) {
      const span = Math.max(1, right.offset_min - left.offset_min);
      const t = (offset - left.offset_min) / span;
      return left.activity + (right.activity - left.activity) * t;
    }
  }
  return last.activity;
}

/** Fase, label, activiteit en venster van het ritme op een klokminuut. */
export function rhythmStateForMinute(rhythm: CharacterCore["rhythm"], minute: number): RhythmState {
  const { start, end } = activeWindow(rhythm);
  const window = `wakker ${clockHours(start)}–${clockHours(end)}`;
  const offset = activeOffsetMinutes(rhythm, minute);
  if (offset === null) {
    return {
      sleeping: true,
      phase: "slaap",
      label: "Slaap",
      activity: 0,
      window,
      guidance: `Je slaapt in De Roost tot ${clockHours(start)}.`,
    };
  }
  const curve = validCurve(rhythm);
  let point = curve[0]!;
  for (const candidate of curve) {
    if (candidate.offset_min <= offset) point = candidate;
    else break;
  }
  return {
    sleeping: false,
    phase: point.phase,
    label: point.label_nl,
    activity: activityForMinute(rhythm, minute),
    window,
    guidance: "Begin in de laatste lichturen te bewegen; in de schemering en nacht word je steeds actiever.",
  };
}

export interface ZonedClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** YYYY-MM-DD in de opgegeven tijdzone. */
  dateKey: string;
  /** Minuten sinds middernacht, inclusief seconden als fractie. */
  minuteOfDay: number;
}

export const DEFAULT_TIMEZONE = "Europe/Amsterdam";

function pad2(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, "0");
}

/**
 * Lees de lokale klok van een epoch-tijd in een IANA-tijdzone (standaard Europe/Amsterdam).
 * Gebruikt Intl.DateTimeFormat, dus zomertijd/wintertijd worden automatisch goed gerekend.
 */
export function zonedClock(epochMs: number, timeZone: string = DEFAULT_TIMEZONE): ZonedClock {
  const safeMs = Number.isFinite(epochMs) ? epochMs : 0;
  const date = new Date(safeMs);
  const tz = timeZone && timeZone.trim() ? timeZone.trim() : DEFAULT_TIMEZONE;
  let year: number;
  let month: number;
  let day: number;
  let hour: number;
  let minute: number;
  let second: number;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const read = (type: Intl.DateTimeFormatPartTypes): number => {
      const value = parts.find((part) => part.type === type)?.value;
      const parsed = value === undefined ? NaN : Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    year = read("year");
    month = read("month");
    day = read("day");
    hour = read("hour");
    minute = read("minute");
    second = read("second");
    if (hour === 24) hour = 0;
  } catch {
    // Ongeldige tijdzone: val terug op UTC.
    year = date.getUTCFullYear();
    month = date.getUTCMonth() + 1;
    day = date.getUTCDate();
    hour = date.getUTCHours();
    minute = date.getUTCMinutes();
    second = date.getUTCSeconds();
  }
  const millis = ((safeMs % 1000) + 1000) % 1000;
  const fractionalSecond = second + millis / 1000;
  const dateKey = `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateKey,
    minuteOfDay: hour * 60 + minute + fractionalSecond / 60,
  };
}

export function localMinuteOfDay(epochMs: number, timeZone: string = DEFAULT_TIMEZONE): number {
  return zonedClock(epochMs, timeZone).minuteOfDay;
}

export function localDateKey(epochMs: number, timeZone: string = DEFAULT_TIMEZONE): string {
  return zonedClock(epochMs, timeZone).dateKey;
}

/** Aantal hele kalenderdagen tussen twee YYYY-MM-DD-sleutels (b - a). */
export function daysBetweenDateKeys(a: string, b: string): number {
  const parse = (key: string): number | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key.trim());
    if (!match) return null;
    const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isFinite(ms) ? ms : null;
  };
  const pa = parse(a);
  const pb = parse(b);
  if (pa === null || pb === null) return 0;
  return Math.round((pb - pa) / 86_400_000);
}

/**
 * Wereldseconden per echte seconde: bij day_length_sec = 28800 loopt de klok 3×
 * (1 wereldminuut = 20 echte seconden, 1 werelddag = 8 echte uren).
 */
export function worldClockSpeed(dayLengthSec: number): number {
  const length = Number(dayLengthSec);
  return Number.isFinite(length) && length > 0 ? 86400 / length : 1;
}

/** Zet een cooldown in oude werelddag-cycli om naar hetzelfde aantal echte dagen. */
export function cooldownCyclesForRealTime(baseCycles: number, dayLengthSec: number): number {
  const base = Math.max(0, Math.floor(Number.isFinite(baseCycles) ? baseCycles : 0));
  if (base === 0) return 0;
  return Math.max(1, Math.round(base * worldClockSpeed(dayLengthSec)));
}

/** Deterministische wereldklok met nachtritme uit character-core.json. */
export class TimeSystem {
  readonly rhythm: CharacterCore["rhythm"];
  private readonly weather: WeatherSystem;

  constructor(rhythm: CharacterCore["rhythm"], weather?: WeatherConfig) {
    this.rhythm = rhythm;
    this.weather = new WeatherSystem(weather, worldClockSpeed(rhythm.day_length_sec));
  }

  /** Wereldseconde per echte seconde (3 bij day_length_sec = 28800). */
  get clockSpeed(): number {
    return worldClockSpeed(this.rhythm.day_length_sec);
  }

  /** Daglengte in echte seconden uit de config (standaard 8 uur). */
  get dayLengthSec(): number {
    const length = Number(this.rhythm.day_length_sec);
    return Number.isFinite(length) && length > 0 ? length : 86400;
  }

  /** Echte seconden per wereldminuut (20 bij day_length_sec = 28800). */
  get secondsPerWorldMinute(): number {
    return this.dayLengthSec / 1440;
  }

  get timeZone(): string {
    return this.rhythm.timezone || DEFAULT_TIMEZONE;
  }

  /** Actieve uren: standaard 15:00-08:00 (wrap-over-middernacht). */
  isActiveMinute(minute: number): boolean {
    const m = normalizeMinute(minute);
    const { start, end } = activeWindow(this.rhythm);
    if (start === end) return true;
    if (start < end) return m >= start && m < end;
    return m >= start || m < end;
  }

  isSleepMinute(minute: number): boolean {
    return !this.isActiveMinute(minute);
  }

  /** Activiteitsniveau (0..1) op een klokminuut; 0 tijdens slaap. */
  activityForMinute(minute: number): number {
    return activityForMinute(this.rhythm, minute);
  }

  /** Volledige ritmefase voor engine en prompt. */
  rhythmStateForMinute(minute: number): RhythmState {
    return rhythmStateForMinute(this.rhythm, minute);
  }

  /** Ware kloksnelheid voor de HUD en API (gelijk aan day_length_sec, wakker of slapend). */
  timeScaleFor(_sleeping = false): number {
    return this.clockSpeed;
  }

  /**
   * Bestaande v2.1-schaal voor behoeftedaling, effecten en Tik-giften per echte seconde.
   * Die blijft gelijk (4.7 wakker / 30 slapend), zodat de balans per echt uur niet verandert
   * terwijl de wereldklok 3× sneller loopt.
   */
  needDecayScaleFor(sleeping: boolean): number {
    const scale = sleeping ? this.rhythm.sleep_time_scale : this.rhythm.active_time_scale;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  /**
   * Schuift de klok vooruit met `tickMs` echte milliseconden, op het tempo uit
   * day_length_sec (gelijkmatig wakker en slapend; 28800 = 3× = 20 echte seconden
   * per wereldminuut en 8 echte uren per werelddag).
   */
  advance(day: number, minute: number, tickMs: number, _sleeping = false): ClockState {
    const deltaMinutes = (this.clockSpeed * tickMs) / 60000;
    const total = day * 1440 + normalizeMinute(minute) + deltaMinutes;
    const nextDay = Math.floor(total / 1440);
    const nextMinute = total - nextDay * 1440;
    return { day: Math.max(1, nextDay), minute: nextMinute };
  }

  /** Lokale klok (Europe/Amsterdam) voor een epoch-tijdstip: wereldklok loopt gelijk met Merlijns tijd. */
  syncToLocal(epochMs: number): { minute: number; dateKey: string; clock: ZonedClock } {
    const clock = zonedClock(epochMs, this.timeZone);
    return { minute: clock.minuteOfDay, dateKey: clock.dateKey, clock };
  }

  weatherFor(day: number, minute: number): WeatherState {
    return this.weather.weatherFor(day, minute);
  }

  clockLabel(minute: number): string {
    return formatClock(minute);
  }
}

export function normalizeMinute(minute: number): number {
  if (!Number.isFinite(minute)) return 0;
  let m = minute % 1440;
  if (m < 0) m += 1440;
  return m;
}

export function formatClock(minute: number): string {
  const m = normalizeMinute(minute);
  const totalMinutes = Math.floor(m);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function worldMinuteAbsolute(day: number, minute: number): number {
  return day * 1440 + normalizeMinute(minute);
}
