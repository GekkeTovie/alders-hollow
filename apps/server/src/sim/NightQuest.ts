/**
 * Rare nightly side quest: one quiet errand on every twelfth world day (days 5, 17, 29, 41, ...).
 * The rule depends only on the world day number, so it is deterministic and easy to test.
 * All texts are neutral English and stay inside Alder's own Hollow (no Scout or Klein Mauritius names).
 */

export const NIGHT_QUEST_INTERVAL_DAYS = 12;
export const NIGHT_QUEST_PHASE_DAY = 5;
/** World minute when the quest starts during the active night window (22:00 local). */
export const NIGHT_QUEST_MINUTE = 22 * 60;
/** Persisted world day for which the quest already fired (survives a restart). */
export const NIGHT_QUEST_DONE_KV = "night_side_quest_done_day";

export type NightQuestId = "watch_stars" | "check_archive";

export interface NightQuestDef {
  id: NightQuestId;
  day: number;
  minute: number;
  location_id: string;
  label: string;
  thought: string;
  memory: string;
  event_text: string;
}

const NIGHT_QUESTS: Record<NightQuestId, Omit<NightQuestDef, "day">> = {
  watch_stars: {
    id: "watch_stars",
    minute: NIGHT_QUEST_MINUTE,
    location_id: "lookout",
    label: "Watch the stars from The Edge",
    thought: "The night is quiet. I slip out to The Edge to watch the stars for a while.",
    memory: "On a quiet night I slipped out to The Edge and watched the stars for a while.",
    event_text: "Quiet night quest: I watched the stars from The Edge.",
  },
  check_archive: {
    id: "check_archive",
    minute: NIGHT_QUEST_MINUTE,
    location_id: "archive",
    label: "Check the old archive by lantern light",
    thought: "Something pulls me to The Ruins tonight. I will check the old archive by lantern light.",
    memory: "On a quiet night I checked the old archive by lantern light and walked the shelves.",
    event_text: "Quiet night quest: I checked the old archive by lantern light.",
  },
};

export function isNightQuestDay(day: number): boolean {
  if (!Number.isFinite(day) || day < 1) return false;
  return Math.trunc(day) % NIGHT_QUEST_INTERVAL_DAYS === NIGHT_QUEST_PHASE_DAY;
}

/** Returns the night quest for this world day, or null on the many nights without one. */
export function nightQuestForDay(day: number): NightQuestDef | null {
  if (!isNightQuestDay(day)) return null;
  const whole = Math.trunc(day);
  const index = (whole - NIGHT_QUEST_PHASE_DAY) / NIGHT_QUEST_INTERVAL_DAYS;
  const id: NightQuestId = index % 2 === 0 ? "watch_stars" : "check_archive";
  return { ...NIGHT_QUESTS[id], day: whole };
}
