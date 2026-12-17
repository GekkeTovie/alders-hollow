import type { CharacterCore } from "@alders-hollow/shared";

export interface ClockState {
  day: number;
  minute: number;
}

export interface WeatherState {
  label: string;
  modifier: number;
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

const WEATHER_TABLE: readonly WeatherState[] = [
  { label: "helder", modifier: 0.04 },
  { label: "mist", modifier: -0.015 },
  { label: "motregen", modifier: -0.035 },
  { label: "stil", modifier: 0.02 },
];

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

/** Deterministische wereldklok met nachtritme uit character-core.json. */
export class TimeSystem {
  readonly rhythm: CharacterCore["rhythm"];

  constructor(rhythm: CharacterCore["rhythm"]) {
    this.rhythm = rhythm;
  }

  get timeZone(): string {
    return this.rhythm.timezone || DEFAULT_TIMEZONE;
  }

  /** Actieve uren: standaard 18:00-08:00 (wrap-over-middernacht). */
  isActiveMinute(minute: number): boolean {
    const m = normalizeMinute(minute);
    const start = normalizeMinute(this.rhythm.active_start_hour * 60);
    const end = normalizeMinute(this.rhythm.active_end_hour * 60);
    if (start === end) return true;
    if (start < end) return m >= start && m < end;
    return m >= start || m < end;
  }

  isSleepMinute(minute: number): boolean {
    return !this.isActiveMinute(minute);
  }

  timeScaleFor(sleeping: boolean): number {
    return sleeping ? this.rhythm.sleep_time_scale : this.rhythm.active_time_scale;
  }

  /**
   * Schuift de klok vooruit met `tickMs` echte milliseconden.
   * Actief: 1 echte seconde = active_time_scale wereldseconden.
   * Slapen: 1 echte seconde = sleep_time_scale wereldseconden.
   * Met de standaardwaarden 1.0/1.0 duurt een volledige werelddag 24 echte uren
   * (1 wereldminuut = 1 echte minuut), met 14 uur nachtwake en 10 uur slaap.
   */
  advance(day: number, minute: number, tickMs: number, sleeping: boolean): ClockState {
    const scale = this.timeScaleFor(sleeping);
    const deltaMinutes = (scale * tickMs) / 60000;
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
    const block = Math.floor(normalizeMinute(minute) / 180);
    const raw = Math.sin((day * 131 + block * 17 + 7) * 12.9898) * 43758.5453;
    const fraction = raw - Math.floor(raw);
    const index = Math.min(WEATHER_TABLE.length - 1, Math.floor(fraction * WEATHER_TABLE.length));
    return WEATHER_TABLE[index] ?? WEATHER_TABLE[0]!;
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
