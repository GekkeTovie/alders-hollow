"use client";

import { resolveWeatherVisual, type WeatherVisual, type WeatherWorldLike } from "../scene/weather/weatherVisual";

export const WEATHER_SOUND_STORAGE_KEY = "alders-hollow-weather-sound";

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

/**
 * Small procedural weather soundscape: filtered noise for rain, a low bed for
 * wind and a soft low rumble for thunderstorms. Off by default and opt-in via
 * the Panels menu; no audio files are loaded and the graph is built once.
 */
export class WeatherAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private thunderGain: GainNode | null = null;
  private enabled = false;
  private levels: WeatherSoundLevels = { rain: 0, wind: 0, thunder: false };
  private nextThunderAt = 0;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.ensure();
      this.resume();
    }
    this.apply();
  }

  resume(): void {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  update(world: WeatherWorldLike): void {
    this.levels = weatherSoundLevels(resolveWeatherVisual(world));
    this.apply();
  }

  dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.rainGain = null;
    this.windGain = null;
    this.thunderGain = null;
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
    if (!this.enabled) master.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
  }

  private apply(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const targetMaster = this.enabled ? 0.55 : 0;
    master.gain.setTargetAtTime(targetMaster, now, 0.18);
    if (!this.enabled) return;
    this.rainGain?.gain.setTargetAtTime(this.levels.rain * 0.5, now, 0.4);
    this.windGain?.gain.setTargetAtTime(0.04 + this.levels.wind * 0.24, now, 0.5);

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
