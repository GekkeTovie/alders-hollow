import type { CharacterCore } from "@alders-hollow/shared";

export interface ClockState {
  day: number;
  minute: number;
}

export interface WeatherState {
  label: string;
  modifier: number;
}

const WEATHER_TABLE: readonly WeatherState[] = [
  { label: "helder", modifier: 0.04 },
  { label: "mist", modifier: -0.015 },
  { label: "motregen", modifier: -0.035 },
  { label: "stil", modifier: 0.02 },
];

/** Deterministische wereldklok met nachtritme uit character-core.json. */
export class TimeSystem {
  readonly rhythm: CharacterCore["rhythm"];

  constructor(rhythm: CharacterCore["rhythm"]) {
    this.rhythm = rhythm;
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
