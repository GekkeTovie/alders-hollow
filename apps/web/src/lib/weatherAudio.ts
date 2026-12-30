"use client";

import { daylightFromMinute, resolveWeatherVisual, type WeatherVisual, type WeatherWorldLike } from "../scene/weather/weatherVisual";

export const WEATHER_SOUND_STORAGE_KEY = "alders-hollow-weather-sound";
export const AMBIENT_VOLUME_STORAGE_KEY = "alders-hollow-ambient-volume";
/** Soft default: the ambience starts at a quarter of the full level. */
export const DEFAULT_AMBIENT_VOLUME = 0.25;

export function readWeatherSoundPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(WEATHER_SOUND_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

export function writeWeatherSoundPreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WEATHER_SOUND_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // localStorage kan ontbreken in privatemodus; de keuze geldt dan alleen deze sessie.
  }
}

export function clampAmbientVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AMBIENT_VOLUME;
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

/** Stored ambience volume (0..1); defaults to the soft level when nothing is stored. */
export function readAmbientVolume(): number {
  if (typeof window === "undefined") return DEFAULT_AMBIENT_VOLUME;
  try {
    const raw = window.localStorage.getItem(AMBIENT_VOLUME_STORAGE_KEY);
    if (raw === null) return DEFAULT_AMBIENT_VOLUME;
    const parsed = Number(raw);
    return raw.trim() === "" || !Number.isFinite(parsed) ? DEFAULT_AMBIENT_VOLUME : clampAmbientVolume(parsed);
  } catch {
    return DEFAULT_AMBIENT_VOLUME;
  }
}

export function writeAmbientVolume(volume: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AMBIENT_VOLUME_STORAGE_KEY, String(clampAmbientVolume(volume)));
  } catch {
    // Zelfde als hierboven: zonder opslag geldt de keuze voor deze sessie.
  }
}

export interface WeatherSoundLevels {
  rain: number;
  wind: number;
  thunder: boolean;
}

/** Derive sound gain targets from the same blended weather that the scene draws. */
export function weatherSoundLevels(weather: WeatherVisual | null | undefined): WeatherSoundLevels {
  if (!weather) return { rain: 0, wind: 0, thunder: false };
  const clamp = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);
  return {
    rain: Math.round(clamp(weather.rain) * 100) / 100,
    wind: Math.round(clamp(weather.wind) * 100) / 100,
    thunder: weather.lightning >= 0.5 && weather.rain >= 0.6,
  };
}

export interface AmbientTimeLevels {
  night: number;
  day: number;
}

/** Night crickets and day birds follow the same sun curve as the sky. */
export function ambientTimeLevels(minute: number | null | undefined): AmbientTimeLevels {
  const { dayFactor, nightFactor } = daylightFromMinute(minute);
  return {
    night: Math.round(nightFactor * 100) / 100,
    day: Math.round(dayFactor * 100) / 100,
  };
}

export interface AmbientSoundLevels extends WeatherSoundLevels, AmbientTimeLevels {}

/**
 * Full ambience targets: rain, wind and thunder from the blended weather, plus
 * night crickets and day birds from the world clock. Rain damps the wildlife.
 */
export function ambientSoundLevels(world: WeatherWorldLike | null | undefined): AmbientSoundLevels {
  const visual = resolveWeatherVisual(world ?? {});
  const weather = weatherSoundLevels(world ? visual : null);
  const time = ambientTimeLevels(world?.minute ?? null);
  const night = Math.round(time.night * (1 - weather.rain * 0.7) * 100) / 100;
  const day = Math.round(time.day * (1 - weather.rain * 0.85) * 100) / 100;
  return { ...weather, night, day };
}

/**
 * Small procedural ambient soundscape (no audio files, no external services):
 * filtered noise for rain, a low bed for wind, a soft rumble for thunder,
 * night crickets and quiet day birds, all following weather and world time.
 * Off by default and opt-in via the Panels menu; the volume knob starts soft.
 */
export class WeatherAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private thunderGain: GainNode | null = null;
  private nightGain: GainNode | null = null;
  private dayGain: GainNode | null = null;
  private enabled = false;
  private volume = DEFAULT_AMBIENT_VOLUME;
  private levels: AmbientSoundLevels = { rain: 0, wind: 0, thunder: false, night: 0, day: 0 };
  private nextThunderAt = 0;
  private nextChirpAt = 0;

  constructor(volume: number = DEFAULT_AMBIENT_VOLUME) {
    this.volume = clampAmbientVolume(volume);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.ensure();
      this.resume();
    }
    this.apply();
  }

  setVolume(volume: number): void {
    this.volume = clampAmbientVolume(volume);
    if (this.enabled) this.ensure();
    this.apply();
  }

  getVolume(): number {
    return this.volume;
  }

  resume(): void {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  update(world: WeatherWorldLike): void {
    this.levels = ambientSoundLevels(world);
    this.apply();
  }

  dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.rainGain = null;
    this.windGain = null;
    this.thunderGain = null;
    this.nightGain = null;
    this.dayGain = null;
    this.enabled = false;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  private ensure(): void {
    if (this.ctx || typeof window === "undefined") return;
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.master = master;

    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.floor(sampleRate * 2), sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      // Light brown tint avoids a harsh hiss on rain and wind.
      last = (last + 0.02 * white) / 1.02;
      data[i] = white * 0.65 + last * 3.5;
    }

    const makeLoop = (filterType: BiquadFilterType, frequency: number, q: number): GainNode => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      source.start();
      return gain;
    };

    this.rainGain = makeLoop("bandpass", 1900, 0.55);
    this.windGain = makeLoop("lowpass", 380, 0.4);
    this.thunderGain = makeLoop("lowpass", 75, 0.8);
    this.nightGain = makeLoop("bandpass", 4300, 7);
    this.dayGain = makeLoop("bandpass", 2400, 1.6);
    if (!this.enabled) master.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
  }

  /** Two or three short sine blips as a quiet daytime bird. */
  private chirp(level: number): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const blips = 2 + Math.floor(Math.random() * 2);
    const base = 2500 + Math.random() * 900;
    for (let i = 0; i < blips; i += 1) {
      const at = ctx.currentTime + 0.04 + i * 0.11;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(base * (0.94 + Math.random() * 0.14), at);
      osc.frequency.exponentialRampToValueAtTime(base * 1.16, at + 0.07);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.05 * level), at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
      osc.connect(gain);
      gain.connect(master);
      osc.start(at);
      osc.stop(at + 0.12);
    }
  }

  private apply(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const targetMaster = this.enabled ? 0.55 * this.volume : 0;
    master.gain.setTargetAtTime(targetMaster, now, 0.18);
    if (!this.enabled) return;
    this.rainGain?.gain.setTargetAtTime(this.levels.rain * 0.5, now, 0.4);
    this.windGain?.gain.setTargetAtTime(0.04 + this.levels.wind * 0.24, now, 0.5);
    this.nightGain?.gain.setTargetAtTime(this.levels.night * 0.05, now, 0.6);
    this.dayGain?.gain.setTargetAtTime(0.01 + this.levels.day * 0.03, now, 0.6);

    if (this.levels.day > 0.25 && this.levels.rain < 0.5) {
      if (this.nextChirpAt === 0) {
        this.nextChirpAt = Date.now() + 1500 + Math.random() * 2500;
      } else if (Date.now() >= this.nextChirpAt) {
        this.chirp(this.levels.day);
        this.nextChirpAt = Date.now() + 5000 + Math.random() * 9000;
      }
    } else {
      this.nextChirpAt = 0;
    }

    if (!this.levels.thunder) {
      this.nextThunderAt = 0;
      return;
    }
    if (this.nextThunderAt === 0) {
      this.nextThunderAt = Date.now() + 1200 + Math.random() * 2500;
      return;
    }
    if (Date.now() < this.nextThunderAt || !this.thunderGain) return;
    const gain = this.thunderGain.gain;
    const start = now + 0.05;
    const length = 2.8 + Math.random() * 1.8;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(0.0001, now);
    gain.exponentialRampToValueAtTime(0.55 + Math.random() * 0.25, start + 0.09);
    gain.exponentialRampToValueAtTime(0.0001, start + length);
    this.nextThunderAt = Date.now() + 7000 + Math.random() * 12000;
  }
}
