/**
 * Client-side weather visuals for the Hollow.
 *
 * The server owns the deterministic weather cycle (type, duration, transitions,
 * mood modifier, temperature). This module maps the server's `world.weather*`
 * fields to render parameters and blends the previous and current type with the
 * server's transition progress, so the scene changes smoothly instead of
 * snapping at slot boundaries.
 */

export type WeatherKind =
  | "clear"
  | "partly_cloudy"
  | "overcast"
  | "mist"
  | "drizzle"
  | "rain"
  | "thunderstorm";

export type QualityLevel = "low" | "medium" | "high";

export interface WeatherVisual {
  kind: WeatherKind;
  label: string;
  /** 0..1: amount of cloud cover. */
  cloudCover: number;
  /** 0..1: extra fog density multiplier. */
  fog: number;
  /** 0..1: rain intensity. */
  rain: number;
  /** 0..1: wind strength. */
  wind: number;
  /** 0..1: lightning chance/intensity. */
  lightning: number;
  /** 0..1: how much sunlight is dimmed. */
  sunDim: number;
  /** Hex sky tint for overcast/rain/storm. */
  skyTint: string;
  /** 0..1: how strongly the sky tint replaces the palette gradient. */
  skyTintStrength: number;
  /** 0..1: wetness of paths, roofs and the pond. */
  wetness: number;
  /** Air temperature in degrees Celsius. */
  temperatureC: number;
  /** 0..1: how cold it feels (drives breath puffs and warmth-seeking). */
  cold: number;
  /** 0..1: fraction of stars visible (clear night = 1, storm = 0). */
  starFactor: number;
  /** 0..1: daylight factor derived from the world minute. */
  dayFactor: number;
  /** 0..1: night factor derived from the world minute. */
  nightFactor: number;
}

const CLEAR: WeatherVisual = {
  kind: "clear",
  label: "clear",
  cloudCover: 0.08,
  fog: 0.04,
  rain: 0,
  wind: 0.22,
  lightning: 0,
  sunDim: 0,
  skyTint: "#7C8FA6",
  skyTintStrength: 0,
  wetness: 0,
  temperatureC: 13,
  cold: 0,
  starFactor: 1,
  dayFactor: 1,
  nightFactor: 0,
};

const PARTLY_CLOUDY: WeatherVisual = {
  kind: "partly_cloudy",
  label: "partly cloudy",
  cloudCover: 0.42,
  fog: 0.1,
  rain: 0,
  wind: 0.3,
  lightning: 0,
  sunDim: 0.14,
  skyTint: "#8A97A6",
  skyTintStrength: 0.1,
  wetness: 0.05,
  temperatureC: 12,
  cold: 0,
  starFactor: 0.55,
  dayFactor: 1,
  nightFactor: 0,
};

const OVERCAST: WeatherVisual = {
  kind: "overcast",
  label: "overcast",
  cloudCover: 0.86,
  fog: 0.28,
  rain: 0,
  wind: 0.36,
  lightning: 0,
  sunDim: 0.5,
  skyTint: "#6C747E",
  skyTintStrength: 0.42,
  wetness: 0.18,
  temperatureC: 9,
  cold: 0,
  starFactor: 0.08,
  dayFactor: 1,
  nightFactor: 0,
};

const MIST: WeatherVisual = {
  kind: "mist",
  label: "mist",
  cloudCover: 0.48,
  fog: 0.95,
  rain: 0,
  wind: 0.08,
  lightning: 0,
  sunDim: 0.38,
  skyTint: "#8E979E",
  skyTintStrength: 0.34,
  wetness: 0.28,
  temperatureC: 7,
  cold: 0.15,
  starFactor: 0.12,
  dayFactor: 1,
  nightFactor: 0,
};

const DRIZZLE: WeatherVisual = {
  kind: "drizzle",
  label: "drizzle",
  cloudCover: 0.82,
  fog: 0.5,
  rain: 0.34,
  wind: 0.3,
  lightning: 0,
  sunDim: 0.52,
  skyTint: "#5F6A76",
  skyTintStrength: 0.46,
  wetness: 0.62,
  temperatureC: 8,
  cold: 0,
  starFactor: 0.06,
  dayFactor: 1,
  nightFactor: 0,
};

const RAIN: WeatherVisual = {
  kind: "rain",
  label: "rain",
  cloudCover: 0.95,
  fog: 0.56,
  rain: 0.8,
  wind: 0.5,
  lightning: 0,
  sunDim: 0.68,
  skyTint: "#4C5663",
  skyTintStrength: 0.58,
  wetness: 0.95,
  temperatureC: 6,
  cold: 0.28,
  starFactor: 0,
  dayFactor: 1,
  nightFactor: 0,
};

const THUNDERSTORM: WeatherVisual = {
  kind: "thunderstorm",
  label: "thunderstorm",
  cloudCover: 1,
  fog: 0.66,
  rain: 1,
  wind: 0.82,
  lightning: 1,
  sunDim: 0.85,
  skyTint: "#272C34",
  skyTintStrength: 0.72,
  wetness: 1,
  temperatureC: 5,
  cold: 0.4,
  starFactor: 0,
  dayFactor: 1,
  nightFactor: 0,
};

export const WEATHER_VISUALS: Record<WeatherKind, WeatherVisual> = {
  clear: CLEAR,
  partly_cloudy: PARTLY_CLOUDY,
  overcast: OVERCAST,
  mist: MIST,
  drizzle: DRIZZLE,
  rain: RAIN,
  thunderstorm: THUNDERSTORM,
};

export const WEATHER_KINDS: readonly WeatherKind[] = [
  "clear",
  "partly_cloudy",
  "overcast",
  "mist",
  "drizzle",
  "rain",
  "thunderstorm",
];

const LABEL_TO_KIND: Record<string, WeatherKind> = {
  clear: "clear",
  helder: "clear",
  zonnig: "clear",
  sunny: "clear",
  "clear night": "clear",
  "clear sky": "clear",
  partly_cloudy: "partly_cloudy",
  "partly cloudy": "partly_cloudy",
  "licht bewolkt": "partly_cloudy",
  "mainly clear": "partly_cloudy",
  "mostly clear": "partly_cloudy",
  overcast: "overcast",
  overtrokken: "overcast",
  bewolkt: "overcast",
  cloudy: "overcast",
  mist: "mist",
  mistig: "mist",
  fog: "mist",
  drizzle: "drizzle",
  motregen: "drizzle",
  "light rain": "drizzle",
  rain: "rain",
  regen: "rain",
  "soft rain": "rain",
  "rain showers": "rain",
  thunderstorm: "thunderstorm",
  onweer: "thunderstorm",
  storm: "thunderstorm",
};

/** Normalise a server kind or display label to a known weather kind. */
export function normalizeWeatherKind(value: string | null | undefined): WeatherKind | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, " ");
  if (!key) return null;
  const direct = key.replace(/ /g, "_");
  if (direct in WEATHER_VISUALS) return direct as WeatherKind;
  return LABEL_TO_KIND[key] ?? null;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function smoothstep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function luminance(hex: string): [number, number, number] {
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "7c8fa6";
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number): string =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function mixHex(a: string, b: string, t: number): string {
  const ca = luminance(a);
  const cb = luminance(b);
  return toHex(lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), lerp(ca[2], cb[2], t));
}

/** Solar elevation factor from a world minute (rise ~06:00, set ~18:00). */
export function daylightFromMinute(minute: number | null | undefined): { dayFactor: number; nightFactor: number } {
  const m = ((Number.isFinite(minute) ? (minute as number) : 720) % 1440 + 1440) % 1440;
  const angle = ((m - 360) / 720) * Math.PI;
  const elevation = Math.sin(angle);
  const dayFactor = smoothstep((elevation + 0.08) / 0.3);
  return { dayFactor, nightFactor: 1 - dayFactor };
}

export interface WeatherWorldLike {
  weather?: string | null;
  weather_kind?: string | null;
  weather_prev?: string | null;
  weather_blend?: number | null;
  minute?: number | null;
  temperature_c?: number | null;
}

/**
 * Resolve the render parameters for the current world state. Unknown or missing
 * weather fields fall back to the label, then to a calm partly cloudy sky.
 */
export function resolveWeatherVisual(world: WeatherWorldLike): WeatherVisual {
  const currentKind =
    normalizeWeatherKind(world.weather_kind) ??
    normalizeWeatherKind(world.weather) ??
    "partly_cloudy";
  const previousKind = normalizeWeatherKind(world.weather_prev) ?? currentKind;
  const blend = smoothstep(world.weather_blend ?? 1);
  const current = WEATHER_VISUALS[currentKind];
  const previous = WEATHER_VISUALS[previousKind];
  const daylight = daylightFromMinute(world.minute);
  const apiTemp =
    typeof world.temperature_c === "number" && Number.isFinite(world.temperature_c)
      ? world.temperature_c
      : null;
  const baseTemp = lerp(previous.temperatureC, current.temperatureC, blend);
  // Without an API temperature, make clear nights a little colder than days.
  const fallbackTemp = baseTemp - (1 - daylight.dayFactor) * 4;
  const temperatureC = apiTemp !== null ? apiTemp : fallbackTemp;
  const cold = clamp01((8 - temperatureC) / 8);

  return {
    kind: currentKind,
    label: current.label,
    cloudCover: lerp(previous.cloudCover, current.cloudCover, blend),
    fog: lerp(previous.fog, current.fog, blend),
    rain: lerp(previous.rain, current.rain, blend),
    wind: lerp(previous.wind, current.wind, blend),
    lightning: lerp(previous.lightning, current.lightning, blend),
    sunDim: lerp(previous.sunDim, current.sunDim, blend),
    skyTint: mixHex(previous.skyTint, current.skyTint, blend),
    skyTintStrength: lerp(previous.skyTintStrength, current.skyTintStrength, blend),
    wetness: lerp(previous.wetness, current.wetness, blend),
    temperatureC,
    cold,
    starFactor: lerp(previous.starFactor, current.starFactor, blend),
    dayFactor: daylight.dayFactor,
    nightFactor: daylight.nightFactor,
  };
}

/** True when the weather feels wet or cold enough to seek shelter. */
export function isWetOrCold(visual: WeatherVisual): boolean {
  return visual.rain > 0.15 || visual.cold > 0.4;
}

/** Convert the visual back to the compact world-like shape used by resolveWeatherVisual. */
export function weatherWorldFromVisual(visual: WeatherVisual): WeatherWorldLike {
  return {
    weather_kind: visual.kind,
    weather: visual.label,
    weather_prev: visual.kind,
    weather_blend: 1,
    temperature_c: visual.temperatureC,
  };
}
