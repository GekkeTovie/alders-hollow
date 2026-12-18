import type { WeatherKind } from "@alders-hollow/shared";

export interface WeatherTypeConfig {
  kind: WeatherKind;
  label: string;
  mood_modifier: number;
  min_hours: number;
  max_hours: number;
  weight?: number;
  temperature_c: number;
}

export interface WeatherConfig {
  version: number;
  seed: number;
  transition_minutes: number;
  night_colder_c: number;
  night_start_minute: number;
  night_end_minute: number;
  types: WeatherTypeConfig[];
}

export interface WeatherSlot {
  kind: WeatherKind;
  label: string;
  startMinute: number;
  endMinute: number;
  durationMinutes: number;
  modifier: number;
  temperatureC: number;
}

export interface WeatherTimeline {
  day: number;
  slots: WeatherSlot[];
}

export interface WeatherState {
  kind: WeatherKind;
  label: string;
  modifier: number;
  prevKind: WeatherKind;
  prevLabel: string;
  prevModifier: number;
  /** 0 = fully previous type, 1 = fully current type. */
  blend: number;
  temperatureC: number;
}

const DEFAULT_TYPES: WeatherTypeConfig[] = [
  { kind: "clear", label: "clear", mood_modifier: 0.06, min_hours: 4, max_hours: 7, weight: 3, temperature_c: 12 },
  { kind: "partly_cloudy", label: "partly cloudy", mood_modifier: 0.04, min_hours: 4, max_hours: 6, weight: 3, temperature_c: 11 },
  { kind: "overcast", label: "overcast", mood_modifier: -0.02, min_hours: 4, max_hours: 7, weight: 2, temperature_c: 9 },
  { kind: "mist", label: "mist", mood_modifier: 0.0, min_hours: 3, max_hours: 5, weight: 2, temperature_c: 7 },
  { kind: "drizzle", label: "drizzle", mood_modifier: -0.045, min_hours: 3, max_hours: 5, weight: 2, temperature_c: 8 },
  { kind: "rain", label: "rain", mood_modifier: -0.08, min_hours: 3, max_hours: 6, weight: 2, temperature_c: 6 },
  { kind: "thunderstorm", label: "thunderstorm", mood_modifier: -0.13, min_hours: 2, max_hours: 4, weight: 1, temperature_c: 5 },
];

export const DEFAULT_WEATHER_CONFIG: WeatherConfig = {
  version: 1,
  seed: 20261218,
  transition_minutes: 35,
  night_colder_c: 4,
  night_start_minute: 1200,
  night_end_minute: 360,
  types: DEFAULT_TYPES,
};

const DAY_MINUTES = 1440;
const MODIFIER_LIMIT = 0.15;

function normalizeMinute(minute: number): number {
  if (!Number.isFinite(minute)) return 0;
  let m = minute % DAY_MINUTES;
  if (m < 0) m += DAY_MINUTES;
  return m;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function hash32(a: number, b: number, c: number, d: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b + 0x7f4a7c15 + (h << 6) + (h >>> 2)), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (c + 0xc2b2ae35 + (h << 6) + (h >>> 2)), 0x27d4eb2f) >>> 0;
  h = Math.imul(h ^ (d + 0x165667b1 + (h << 6) + (h >>> 2)), 0x9e3779b1) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

function random01(seed: number, day: number, slot: number, salt: number): number {
  return hash32(seed >>> 0, Math.floor(day), slot, salt) / 4294967296;
}

function normaliseConfig(raw: WeatherConfig | null | undefined): WeatherConfig {
  const source = raw && Array.isArray(raw.types) && raw.types.length > 0 ? raw : DEFAULT_WEATHER_CONFIG;
  const types = source.types
    .filter(
      (item) =>
        item &&
        typeof item.kind === "string" &&
        typeof item.label === "string" &&
        Number.isFinite(item.min_hours) &&
        Number.isFinite(item.max_hours) &&
        Number.isFinite(item.temperature_c),
    )
    .map((item) => ({
      kind: item.kind,
      label: item.label,
      mood_modifier: clamp(Number.isFinite(item.mood_modifier) ? item.mood_modifier : 0, -MODIFIER_LIMIT, MODIFIER_LIMIT),
      min_hours: Math.max(0.25, Math.min(item.min_hours, item.max_hours)),
      max_hours: Math.max(0.25, Math.max(item.min_hours, item.max_hours)),
      weight: Number.isFinite(item.weight) ? item.weight : 1,
      temperature_c: item.temperature_c,
    }));
  const fallback = types.length > 0 ? types : DEFAULT_TYPES;
  return {
    version: Number.isFinite(source.version) ? source.version : 1,
    seed: Number.isFinite(source.seed) ? Math.floor(source.seed) : DEFAULT_WEATHER_CONFIG.seed,
    transition_minutes: Math.max(0, Number.isFinite(source.transition_minutes) ? source.transition_minutes : 35),
    night_colder_c: Math.max(0, Number.isFinite(source.night_colder_c) ? source.night_colder_c : 4),
    night_start_minute: normalizeMinute(source.night_start_minute ?? 1200),
    night_end_minute: normalizeMinute(source.night_end_minute ?? 360),
    types: fallback,
  };
}

/**
 * Deterministic weather cycle for the 1 Hz world simulation.
 *
 * Each world day is built from a seeded, rotating order of the configured
 * weather types. Slots last several in-world hours and blend into the next
 * type over `transition_minutes`. The same day and minute always produce the
 * same weather; no external weather service is involved.
 */
export class WeatherSystem {
  readonly config: WeatherConfig;
  private readonly baseOrder: WeatherTypeConfig[];
  private readonly timelineCache = new Map<number, WeatherTimeline>();
  /** Wereldminuten per echte minuut; 3 bij een 8-urige werelddag. */
  private readonly minuteScale: number;

  constructor(config?: WeatherConfig | null, minuteScale = 1) {
    this.config = normaliseConfig(config);
    this.minuteScale = Number.isFinite(minuteScale) && minuteScale > 0 ? minuteScale : 1;
    this.baseOrder = this.shuffleTypes(this.config.types, this.config.seed);
  }

  /** Full day schedule (24 in-world hours) with deterministic slot durations. */
  timelineForDay(day: number): WeatherTimeline {
    const safeDay = Math.max(1, Math.floor(Number.isFinite(day) ? day : 1));
    const cached = this.timelineCache.get(safeDay);
    if (cached) return cached;
    const timeline = this.buildTimeline(safeDay);
    if (this.timelineCache.size >= 64) {
      const oldest = this.timelineCache.keys().next().value;
      if (oldest !== undefined) this.timelineCache.delete(oldest);
    }
    this.timelineCache.set(safeDay, timeline);
    return timeline;
  }

  /** Weather at a world day and minute, including a smooth transition blend. */
  weatherFor(day: number, minute: number): WeatherState {
    const safeDay = Math.max(1, Math.floor(Number.isFinite(day) ? day : 1));
    const m = normalizeMinute(minute);
    const timeline = this.timelineForDay(safeDay);
    const slotIndex = this.slotIndexAt(timeline, m);
    const slot = timeline.slots[slotIndex] ?? timeline.slots[timeline.slots.length - 1]!;
    const previous = slotIndex > 0 ? timeline.slots[slotIndex - 1]! : this.lastSlotOfDay(safeDay - 1);
    const transition = Math.max(0, this.config.transition_minutes * this.minuteScale);
    const elapsed = m - slot.startMinute;
    let blend = 1;
    if (transition > 0 && elapsed < transition) {
      blend = smoothstep(elapsed / transition);
    }
    const modifier = round(
      clamp(previous.modifier + (slot.modifier - previous.modifier) * blend, -MODIFIER_LIMIT, MODIFIER_LIMIT),
      4,
    );
    const baseTemperature = previous.temperatureC + (slot.temperatureC - previous.temperatureC) * blend;
    const temperatureC = round(baseTemperature - this.config.night_colder_c * this.nightFactor(m), 1);
    return {
      kind: slot.kind,
      label: slot.label,
      modifier,
      prevKind: previous.kind,
      prevLabel: previous.label,
      prevModifier: previous.modifier,
      blend: round(blend, 4),
      temperatureC,
    };
  }

  /** 0 by day, 1 at night, with smooth ramps around dusk and dawn. */
  nightFactor(minute: number): number {
    const m = normalizeMinute(minute);
    const start = this.config.night_start_minute;
    const end = this.config.night_end_minute;
    const ramp = 60;
    const evening = this.rampWindow(m, start, ramp);
    if (evening !== null) return evening;
    const morning = this.rampWindow(m, end, ramp);
    if (morning !== null) return 1 - morning;
    return m >= start + ramp || m <= end - ramp ? 1 : 0;
  }

  private rampWindow(minute: number, center: number, ramp: number): number | null {
    const from = center - ramp;
    const to = center + ramp;
    if (minute < from || minute > to) return null;
    return smoothstep((minute - from) / (2 * ramp));
  }

  private slotIndexAt(timeline: WeatherTimeline, minute: number): number {
    const slots = timeline.slots;
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i]!;
      if (minute >= slot.startMinute && minute < slot.endMinute) return i;
    }
    return slots.length - 1;
  }

  private lastSlotOfDay(day: number): WeatherSlot {
    const timeline = this.timelineForDay(day);
    return timeline.slots[timeline.slots.length - 1]!;
  }

  private buildTimeline(day: number): WeatherTimeline {
    const types = this.baseOrder;
    const count = types.length;
    const rotation = (((day - 1) % count) + count) % count;
    const slots: WeatherSlot[] = [];
    let cursor = 0;
    let typeIndex = 0;

    while (cursor < DAY_MINUTES) {
      let type = types[(rotation + typeIndex) % count]!;
      typeIndex += 1;
      if (slots.length > 0 && type.kind === slots[slots.length - 1]!.kind) {
        type = types[(rotation + typeIndex) % count]!;
        typeIndex += 1;
      }
      const remaining = DAY_MINUTES - cursor;
      // Weersduur staat in echte uren en wordt omgerekend naar wereldminuten,
      // zodat een onweer bij een snellere wereldklok even lang blijft duren.
      const minMinutes = Math.max(15, Math.round(type.min_hours * 60 * this.minuteScale));
      const maxMinutes = Math.max(minMinutes, Math.round(type.max_hours * 60 * this.minuteScale));

      if (remaining < minMinutes) {
        const last = slots[slots.length - 1];
        if (last) {
          last.endMinute = DAY_MINUTES;
          last.durationMinutes = last.endMinute - last.startMinute;
        } else {
          // Extreem snelle (test)klok: één weertype kan niet binnen één werelddag passen.
          // Vul de hele dag met dit type zodat de tijdlijn altijd minimaal één slot heeft.
          slots.push({
            kind: type.kind,
            label: type.label,
            startMinute: 0,
            endMinute: DAY_MINUTES,
            durationMinutes: DAY_MINUTES,
            modifier: clamp(type.mood_modifier, -MODIFIER_LIMIT, MODIFIER_LIMIT),
            temperatureC: type.temperature_c,
          });
        }
        break;
      }

      const raw = random01(this.config.seed, day, slots.length, 0x51a7);
      const weight = clamp((type.weight ?? 1) / 3, 0, 1);
      const biased = Math.pow(raw, 1 / (0.5 + weight));
      let duration = Math.round(minMinutes + biased * (maxMinutes - minMinutes));
      duration = clamp(duration, minMinutes, maxMinutes);
      if (duration >= remaining) {
        duration = remaining;
      } else if (remaining - duration < minMinutes) {
        duration = remaining;
      }

      slots.push({
        kind: type.kind,
        label: type.label,
        startMinute: cursor,
        endMinute: cursor + duration,
        durationMinutes: duration,
        modifier: clamp(type.mood_modifier, -MODIFIER_LIMIT, MODIFIER_LIMIT),
        temperatureC: type.temperature_c,
      });
      cursor += duration;
    }

    return { day, slots };
  }

  private shuffleTypes(types: WeatherTypeConfig[], seed: number): WeatherTypeConfig[] {
    const list = [...types];
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random01(seed, 0, i, 0x7a11) * (i + 1));
      const swap = list[i]!;
      list[i] = list[j]!;
      list[j] = swap;
    }
    return list;
  }
}
