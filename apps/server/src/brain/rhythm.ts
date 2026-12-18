import { NOCTURNAL_SCHEDULE, type CharacterCore, type MissingNeed, type Needs } from "@alders-hollow/shared";

export interface RhythmState {
  phase: string;
  label: string;
  activity: number;
  window: "awake" | "sleep";
  guidance: string;
  sleeping: boolean;
  minutes_until_sleep: number;
}

type CurvePoint = { offset_min: number; activity: number; phase: string; label_nl?: string; label?: string };
type RhythmConfig = CharacterCore["rhythm"] & { activity_curve?: CurvePoint[] };

export function normalizeMinute(worldMinute: number): number {
  const total = Math.floor(Number.isFinite(worldMinute) ? worldMinute : 0) % 1440;
  return total < 0 ? total + 1440 : total;
}

export function sleepWindow(rhythm: CharacterCore["rhythm"]): { startMinute: number; endMinute: number } {
  return {
    startMinute: normalizeMinute(Math.round(rhythm.active_end_hour * 60)),
    endMinute: normalizeMinute(Math.round(rhythm.active_start_hour * 60)),
  };
}

export function isSleepMinute(worldMinute: number, rhythm: CharacterCore["rhythm"]): boolean {
  const minute = normalizeMinute(worldMinute);
  const { startMinute, endMinute } = sleepWindow(rhythm);
  if (startMinute === endMinute) return false;
  if (startMinute < endMinute) return minute >= startMinute && minute < endMinute;
  return minute >= startMinute || minute < endMinute;
}

/** Minutes until the next daytime sleep (09:00 by default); 0 while asleep. */
export function minutesUntilSleep(worldMinute: number, rhythm: CharacterCore["rhythm"]): number {
  if (isSleepMinute(worldMinute, rhythm)) return 0;
  const minute = normalizeMinute(worldMinute);
  const { startMinute } = sleepWindow(rhythm);
  const diff = (startMinute - minute + 1440) % 1440;
  return diff === 0 ? 1440 : diff;
}

export function isPreSleepMinute(worldMinute: number, rhythm: CharacterCore["rhythm"], marginMinutes = 5): boolean {
  if (isSleepMinute(worldMinute, rhythm)) return false;
  const until = minutesUntilSleep(worldMinute, rhythm);
  return until > 0 && until <= Math.max(0, marginMinutes);
}

export function rhythmStateForMinute(rhythm: CharacterCore["rhythm"], worldMinute: number): RhythmState {
  const minute = normalizeMinute(worldMinute);
  const sleeping = isSleepMinute(minute, rhythm);
  if (sleeping) {
    return {
      phase: "daytime_sleep",
      label: "Daytime sleep",
      activity: 0,
      window: "sleep",
      guidance: "Alder sleeps in The Roost from 09:00 to 16:00. No waking decisions happen now; consolidation runs once per sleep cycle.",
      sleeping: true,
      minutes_until_sleep: 0,
    };
  }
  const startMinute = normalizeMinute(Math.round(rhythm.active_start_hour * 60));
  const offset = (minute - startMinute + 1440) % 1440;
  const curve = ((rhythm as RhythmConfig).activity_curve ?? []).slice().sort((a, b) => a.offset_min - b.offset_min);
  let point: CurvePoint | undefined;
  for (const candidate of curve) {
    if (candidate.offset_min <= offset) point = candidate;
  }
  if (!point && curve.length > 0) point = curve[curve.length - 1];
  const phase = point?.phase ?? (offset < 120 ? "last_light" : offset < 420 ? "night" : "late_night");
  const label = point?.label ?? point?.label_nl ?? phase.replace(/_/g, " ");
  const activity = typeof point?.activity === "number" ? point.activity : 0.7;
  const until = minutesUntilSleep(minute, rhythm);
  const guidance =
    until <= 30
      ? "Dawn is close and the Roost calls. Wind down silently; do not start new work or planned speech before sleep."
      : activity >= 0.9
        ? "This is Alder's peak night window: curious, precise, and productive."
        : "Alder is awake from 16:00 to 09:00; his energy rises with twilight and settles toward dawn.";
  return {
    phase,
    label,
    activity,
    window: "awake",
    guidance,
    sleeping: false,
    minutes_until_sleep: until,
  };
}

/**
 * The v2.1 prompt contract uses urgency: 0 = satisfied, 1 = urgent for the five
 * core needs. The current simulation stores fulfillment (0 = deficit, 1 = full),
 * so the prompt layer converts it here until Session 2 flips the engine scale.
 */
export function promptNeeds(needs: Needs): Record<"rest" | "curiosity" | "social" | "expression" | "quiet", number> {
  const invert = (value: number): number => Math.round(Math.max(0, Math.min(1, 1 - (Number.isFinite(value) ? value : 0))) * 100) / 100;
  return {
    rest: invert(needs.rest),
    curiosity: invert(needs.curiosity),
    social: invert(needs.social),
    expression: invert(needs.expression),
    quiet: invert(needs.quiet),
  };
}

export function urgentMissingNeeds(needs: Needs, config: { needs: Record<string, { label_nl: string; shortage_threshold: number; shortage_speech_nl: string }> }): MissingNeed[] {
  const result: MissingNeed[] = [];
  for (const key of ["rest", "curiosity", "social", "expression", "quiet"] as const) {
    const value = Math.max(0, Math.min(1, needs[key]));
    const rule = config.needs[key];
    if (value <= 0.5) {
      result.push({
        key,
        label: rule?.label_nl ?? key,
        value,
        percent: Math.round(value * 100),
        threshold: 0.5,
        shortage: Number((0.5 - value).toFixed(4)),
        speech: rule?.shortage_speech_nl ?? "",
      });
    }
  }
  return result.sort((a, b) => a.value - b.value);
}

const FEELING_MAP: Record<string, string> = {
  "Zwaar van vermoeidheid en stil ongenoegen": "Heavy with fatigue and quiet displeasure",
  "Moe, maar nog helder genoeg": "Tired, but still clear enough",
  "Onrustig en naar binnen gekeerd": "Restless and turned inward",
  "Kalm en helder": "Calm and clear",
  "Wakker en bedachtzaam": "Awake and thoughtful",
  "Stil en afwachtend": "Quiet and waiting",
  onbestemd: "unspecified",
  onbekend: "unknown",
};

export function englishFeeling(raw: string | null | undefined): string {
  const clean = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "quiet and watchful";
  if (FEELING_MAP[clean]) return FEELING_MAP[clean];
  if (/[à-ÿ]|\b(ik|het|een|niet|moe|rustig|onrustig|kalm|wakker|stil|zwaar)\b/i.test(clean)) {
    return "quiet and watchful";
  }
  return clean;
}

const WEATHER_MAP: Record<string, string> = {
  helder: "clear night",
  clear: "clear night",
  zonnig: "clear last light",
  bewolkt: "clouded sky",
  cloudy: "clouded sky",
  "partly cloudy": "thin clouds",
  partly_cloudy: "thin clouds",
  overcast: "grey overcast",
  regen: "soft rain",
  rain: "steady rain",
  drizzle: "fine drizzle",
  motregen: "fine drizzle",
  mist: "low mist",
  fog: "low mist",
  storm: "restless wind",
  wind: "restless wind",
  thunderstorm: "thunder and rain",
  onweer: "thunder and rain",
  sneeuw: "thin snow",
  snow: "thin snow",
};

export function englishWeather(raw: string | null | undefined): string {
  const clean = String(raw ?? "").trim();
  const key = clean.toLowerCase();
  return WEATHER_MAP[key] ?? (clean && !/[à-ÿ]/i.test(clean) ? clean : "still night air");
}

export { NOCTURNAL_SCHEDULE };
