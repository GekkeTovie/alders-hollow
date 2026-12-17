export interface AmbientSnapshot {
  weather: string;
  weather_code: number | null;
  temperature_c: number | null;
  cloud_cover: number | null;
  mood_modifier: number;
  fetched_at: string;
  source: "open_meteo" | "fallback";
}

export interface AmbientPulseOptions {
  url: string;
  intervalMs: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => string;
  onUpdate?: (snapshot: AmbientSnapshot) => void;
}

/** Engelse weerlabels voor WMO weather codes (Open-Meteo). */
export function weatherLabelForCode(code: number | null): string {
  if (code === null || !Number.isFinite(code)) return "still night";
  if (code === 0) return "clear sky";
  if (code === 1) return "mainly clear";
  if (code === 2) return "partly cloudy";
  if (code === 3) return "overcast";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 55) return "drizzle";
  if (code === 56 || code === 57) return "freezing drizzle";
  if (code >= 61 && code <= 65) return "rain";
  if (code === 66 || code === 67) return "freezing rain";
  if (code >= 71 && code <= 77) return "snow";
  if (code >= 80 && code <= 82) return "rain showers";
  if (code === 85 || code === 86) return "snow showers";
  if (code >= 95 && code <= 99) return "thunderstorm";
  return "changing weather";
}

/** Vertaalt een WMO-code naar weather_mood_modifier in [-0.15, +0.15]. */
export function moodModifierForCode(code: number | null, cloudCover?: number | null): number {
  let modifier = 0.02;
  if (code === null) modifier = 0.02;
  else if (code === 0) modifier = 0.06;
  else if (code === 1) modifier = 0.05;
  else if (code === 2) modifier = 0.03;
  else if (code === 3) modifier = -0.02;
  else if (code === 45 || code === 48) modifier = 0.02;
  else if (code >= 51 && code <= 57) modifier = -0.03;
  else if (code >= 61 && code <= 67) modifier = -0.08;
  else if (code >= 71 && code <= 77) modifier = 0.0;
  else if (code >= 80 && code <= 82) modifier = -0.1;
  else if (code === 85 || code === 86) modifier = -0.02;
  else if (code >= 95 && code <= 99) modifier = -0.13;
  if (typeof cloudCover === "number" && Number.isFinite(cloudCover) && code !== null && code < 45) {
    if (cloudCover > 80) modifier -= 0.02;
  }
  return Math.round(Math.min(0.15, Math.max(-0.15, modifier)) * 1000) / 1000;
}

/**
 * Onzichtbare externe ambient pulse: pollt Open-Meteo elke 15 minuten zonder
 * ooit de 1Hz-tick te blokkeren. Fouten vallen stil terug op de deterministische
 * lokale weerstaat.
 */
export class AmbientPulse {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inflight = false;
  private snapshot: AmbientSnapshot | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => string;

  constructor(private readonly options: AmbientPulseOptions) {
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.now = options.now ?? (() => new Date().toISOString());
  }

  getSnapshot(): AmbientSnapshot | null {
    return this.snapshot;
  }

  start(): void {
    if (this.timer) return;
    void this.poll();
    this.timer = setInterval(() => {
      void this.poll();
    }, Math.max(60_000, this.options.intervalMs));
    const handle = this.timer as unknown as { unref?: () => void };
    if (typeof handle.unref === "function") handle.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async poll(): Promise<AmbientSnapshot | null> {
    if (this.inflight) return null;
    this.inflight = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 5000);
    const timerHandle = timeout as unknown as { unref?: () => void };
    if (typeof timerHandle.unref === "function") timerHandle.unref();
    try {
      const response = await this.fetchImpl(this.options.url, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const body = (await response.json()) as {
        current?: { weather_code?: unknown; temperature_2m?: unknown; cloud_cover?: unknown };
        current_weather?: { weathercode?: unknown; temperature?: unknown };
      };
      const current = body.current ?? {};
      const legacy = body.current_weather ?? {};
      const codeRaw = current.weather_code ?? legacy.weathercode;
      const tempRaw = current.temperature_2m ?? legacy.temperature;
      const cloudRaw = current.cloud_cover;
      const code =
        codeRaw !== undefined && codeRaw !== null && Number.isFinite(Number(codeRaw)) ? Number(codeRaw) : null;
      const temp =
        tempRaw !== undefined && tempRaw !== null && Number.isFinite(Number(tempRaw)) ? Number(tempRaw) : null;
      const cloud =
        cloudRaw !== undefined && cloudRaw !== null && Number.isFinite(Number(cloudRaw)) ? Number(cloudRaw) : null;
      const snapshot: AmbientSnapshot = {
        weather: weatherLabelForCode(code),
        weather_code: code,
        temperature_c: temp,
        cloud_cover: cloud,
        mood_modifier: moodModifierForCode(code, cloud),
        fetched_at: this.now(),
        source: "open_meteo",
      };
      this.snapshot = snapshot;
      try {
        this.options.onUpdate?.(snapshot);
      } catch {
        // Een listener mag de pulse nooit breken.
      }
      return snapshot;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      this.inflight = false;
    }
  }
}
