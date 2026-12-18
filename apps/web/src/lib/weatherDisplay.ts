import { normalizeWeatherKind, type WeatherKind } from "../scene/weather/weatherVisual";

/** Display labels for the HUD; the world state keeps the short English ids. */
export const WEATHER_HUD_LABELS: Record<WeatherKind, string> = {
  clear: "Clear",
  partly_cloudy: "Partly cloudy",
  overcast: "Overcast",
  mist: "Mist",
  drizzle: "Drizzle",
  rain: "Rain",
  thunderstorm: "Thunderstorm",
};

export interface WeatherHudWorld {
  weather?: string | null;
  weather_kind?: string | null;
  temperature_c?: number | null;
}

export function weatherHudLabel(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const kind = normalizeWeatherKind(trimmed);
  if (kind) return WEATHER_HUD_LABELS[kind];
  const words = trimmed.replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function formatTemperature(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return `${Math.round(value)}°C`;
}

/** Single HUD string with the weather type and air temperature, e.g. "Rain · 6°C". */
export function weatherHudText(world: WeatherHudWorld): string {
  const label = weatherHudLabel(world.weather_kind ?? world.weather);
  const temperature = formatTemperature(world.temperature_c);
  return [label, temperature].filter(Boolean).join(" · ") || "Weather unavailable";
}
