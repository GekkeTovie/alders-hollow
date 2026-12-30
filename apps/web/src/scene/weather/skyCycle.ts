/**
 * Smooth day-night sky cycle for the dome shader: zenith and horizon colours,
 * warm twilight band, star visibility and slow star rotation, plus a moon
 * illumination cycle per world day. Pure math, no Three.js, so it is easy to test.
 */

export interface SkyCyclePalette {
  night_sky: string;
  dusk_sky: string;
  day_sky: string;
}

export const DEFAULT_SKY_PALETTE: SkyCyclePalette = {
  night_sky: "#0B1226",
  dusk_sky: "#3C2E4E",
  day_sky: "#7C9CC4",
};

export interface SkyCycleState {
  minute: number;
  day: number;
  /** Sun elevation from -1 (deep night) to 1 (high noon). */
  sunElevation: number;
  moonElevation: number;
  dayFactor: number;
  nightFactor: number;
  /** 1 at sunrise and sunset, 0 at noon and deep night. */
  twilight: number;
  /** 0..1: how clearly the stars show through the night sky. */
  starVisibility: number;
  /** Star rotation around the sky axis in radians: a full turn per world day. */
  starRotation: number;
  /** 0 (new moon) .. 1 (full moon). */
  moonIllumination: number;
  moonPhase: number;
  zenithColor: string;
  horizonColor: string;
  twilightColor: string;
}

const MOON_CYCLE_DAYS = 29.530588853;
const TWILIGHT_COLOR = "#FF9C60";
const DAWN_TINT = "#F2A27A";

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function parseHex(hex: string): [number, number, number] {
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "7c9cc4";
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const part = (v: number): string =>
    Math.round(clamp01(v / 255) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  const k = clamp01(t);
  return toHex(ar + (br - ar) * k, ag + (bg - ag) * k, ab + (bb - ab) * k);
}

/** Moon phase for a world day: 0 = new moon, 0.5 = full moon, 1 = new moon again. */
export function moonPhaseForDay(day: number): { phase: number; illumination: number; waxing: boolean } {
  const d = Number.isFinite(day) ? day : 1;
  const days = (((d - 1) % MOON_CYCLE_DAYS) + MOON_CYCLE_DAYS) % MOON_CYCLE_DAYS;
  const phase = days / MOON_CYCLE_DAYS;
  const illumination = Math.round(((1 - Math.cos(phase * Math.PI * 2)) / 2) * 100) / 100;
  return { phase: Math.round(phase * 1000) / 1000, illumination, waxing: phase < 0.5 };
}

/** Sky colours and star loop at a world minute (0..1440) and world day. */
export function skyCycleAt(
  minute: number | null | undefined,
  day = 1,
  palette: SkyCyclePalette = DEFAULT_SKY_PALETTE,
): SkyCycleState {
  const m = ((Number.isFinite(minute) ? (minute as number) : 720) % 1440 + 1440) % 1440;
  const wholeDay = Number.isFinite(day) ? Math.max(1, Math.floor(day)) : 1;
  const angle = ((m - 360) / 720) * Math.PI;
  const sunElevation = Math.sin(angle);
  const moonAngle = angle + Math.PI;
  const moonElevation = Math.sin(moonAngle);

  // Same sun curve as the scene lights and weather visuals.
  const dayFactor = smoothstep(-0.07, 0.2, sunElevation);
  const nightFactor = 1 - dayFactor;

  // Warm band near the horizon at sunrise and sunset, wider than the daylight switch.
  const twilight = clamp01(1 - Math.abs(sunElevation) / 0.34);

  const zenithColor = mixHex(palette.night_sky, palette.day_sky, smoothstep(0.15, 0.85, dayFactor));
  const lowHorizon = mixHex(palette.night_sky, palette.dusk_sky, smoothstep(0.02, 0.55, dayFactor));
  const horizonColor = mixHex(lowHorizon, palette.day_sky, smoothstep(0.55, 1, dayFactor) * 0.62);
  const twilightColor = mixHex(TWILIGHT_COLOR, DAWN_TINT, smoothstep(0.5, 1, dayFactor) * 0.35);

  const starVisibility = Math.round(smoothstep(0.32, 0.92, nightFactor) * (1 - twilight * 0.5) * 100) / 100;
  const starRotation = (m / 1440) * Math.PI * 2;
  const moon = moonPhaseForDay(wholeDay);

  return {
    minute: m,
    day: wholeDay,
    sunElevation: Math.round(sunElevation * 1000) / 1000,
    moonElevation: Math.round(moonElevation * 1000) / 1000,
    dayFactor: Math.round(dayFactor * 1000) / 1000,
    nightFactor: Math.round(nightFactor * 1000) / 1000,
    twilight: Math.round(twilight * 1000) / 1000,
    starVisibility,
    starRotation,
    moonIllumination: moon.illumination,
    moonPhase: moon.phase,
    zenithColor,
    horizonColor,
    twilightColor,
  };
}

/** Smooth star turn speed in radians per world minute (full turn per day). */
export function starRotationStep(): number {
  return (Math.PI * 2) / 1440;
}
