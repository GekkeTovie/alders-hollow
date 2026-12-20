import type { InterestRecord, InterestStage } from "@alders-hollow/shared";
import type { InterestLibraryEntry, WorldStore } from "../contracts";

interface HistoryEntry {
  day: number;
  momentum: number;
  stage: InterestStage;
  delta?: number;
  source?: "library" | "chosen" | "custom" | "action";
}

export interface InterestCandidate {
  id: string;
  topic: string;
  summary: string;
}

export interface InterestChoiceInput {
  id?: string | null;
  topic?: string | null;
}

export interface InterestChoice {
  topic: string;
  source: "library" | "custom";
  entry: InterestLibraryEntry | null;
}

export interface InterestManagerOptions {
  hobbyThreshold?: number;
  masteryThreshold?: number;
  fadeAfterDays?: number;
  momentumCap?: number;
  /** Optional compact interest library from config (summaries only; details stay on lookup). */
  library?: InterestLibraryEntry[];
}

function cleanTopic(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Small deterministic hash used to vary candidate order per day without randomness. */
function stableHash(parts: Array<string | number>): number {
  let hash = 2166136261;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  }
  return hash >>> 0;
}

/** Interest lifecycle: interest -> hobby -> mastery -> faded, plus library discovery. */
export class InterestManager {
  private readonly store: WorldStore;
  private readonly hobbyThreshold: number;
  private readonly masteryThreshold: number;
  private readonly fadeAfterDays: number;
  private readonly momentumCap: number;
  private library: InterestLibraryEntry[];

  constructor(store: WorldStore, options: InterestManagerOptions = {}) {
    this.store = store;
    this.hobbyThreshold = options.hobbyThreshold ?? 3;
    this.masteryThreshold = options.masteryThreshold ?? 7;
    this.fadeAfterDays = options.fadeAfterDays ?? 7;
    this.momentumCap = options.momentumCap ?? 10;
    this.library = Array.isArray(options.library) ? options.library : [];
  }

  setLibrary(library: InterestLibraryEntry[]): void {
    this.library = Array.isArray(library) ? library : [];
  }

  getLibrary(): InterestLibraryEntry[] {
    return this.library;
  }

  /** Find a library entry by id or topic (case-insensitive). */
  libraryEntry(idOrTopic: string | null | undefined): InterestLibraryEntry | null {
    const clean = cleanTopic(String(idOrTopic ?? ""));
    if (!clean) return null;
    return (
      this.library.find((entry) => entry.id.toLowerCase() === clean || cleanTopic(entry.topic) === clean) ?? null
    );
  }

  /** Resolve a model choice (library id, library topic, or a free-form new interest label). */
  resolveChoice(input: InterestChoiceInput | string): InterestChoice | null {
    const raw = typeof input === "string" ? { topic: input } : input;
    const id = typeof raw.id === "string" ? cleanTopic(raw.id) : "";
    const topic = typeof raw.topic === "string" ? cleanTopic(raw.topic) : "";
    const entry = (id ? this.libraryEntry(id) : null) ?? (topic ? this.libraryEntry(topic) : null) ?? null;
    if (entry) return { topic: cleanTopic(entry.topic), source: "library", entry };
    const custom = (topic || id).trim();
    if (!custom) return null;
    return { topic: cleanTopic(custom).slice(0, 80), source: "custom", entry: null };
  }

  /**
   * Compact prompt-cheap candidates: short summaries only, least-touched first.
   * Order rotates deterministically with the world day so the same few never dominate.
   */
  suggest(limit = 6, day = 1, touchedTopics: string[] = []): InterestCandidate[] {
    if (this.library.length === 0 || limit <= 0) return [];
    const touched = new Set(touchedTopics.map((topic) => cleanTopic(topic)));
    const active = new Map<string, InterestRecord>();
    try {
      for (const interest of this.store.getInterests()) active.set(cleanTopic(interest.topic), interest);
    } catch {
      // optional
    }
    const offset = stableHash(["suggest", day, this.library.length]) % this.library.length;
    const rotated = [...this.library.slice(offset), ...this.library.slice(0, offset)];
    const fresh: InterestLibraryEntry[] = [];
    const known: InterestLibraryEntry[] = [];
    for (const entry of rotated) {
      const topic = cleanTopic(entry.topic);
      const existing = active.get(topic) ?? active.get(entry.id.toLowerCase());
      if (!existing && !touched.has(topic) && !touched.has(entry.id.toLowerCase())) fresh.push(entry);
      else if (existing && existing.stage === "interest" && existing.momentum < this.hobbyThreshold) known.push(entry);
    }
    const knownOffset = known.length > 0 ? stableHash(["known", day]) % known.length : 0;
    const orderedKnown = [...known.slice(knownOffset), ...known.slice(0, knownOffset)];
    // New real-world base-library topics (with facts) surface before plain Hollow interests.
    const freshWithFacts = fresh.filter((entry) => (entry.facts?.length ?? 0) > 0);
    const freshPlain = fresh.filter((entry) => (entry.facts?.length ?? 0) === 0);
    return [...freshWithFacts, ...freshPlain, ...orderedKnown].slice(0, limit).map((entry) => ({
      id: entry.id,
      topic: entry.topic,
      summary: entry.summary,
    }));
  }

  /** Discover or choose an interest: resolves to canonical topic and touches the interests table. */
  discover(
    input: string | InterestChoiceInput,
    day: number,
    amount = 0.6,
    source?: "library" | "chosen" | "custom",
  ): InterestRecord | null {
    const choice = this.resolveChoice(input);
    if (!choice) return null;
    const resolvedSource = source ?? (choice.source === "library" ? "library" : "custom");
    return this.touch(choice.topic, day, amount, resolvedSource);
  }

  stageFor(momentum: number, lastTouchedDay: number, currentDay: number): InterestStage {
    const idleDays = Math.max(0, currentDay - lastTouchedDay);
    if (idleDays >= this.fadeAfterDays || momentum <= 0.25) return "faded";
    if (momentum >= this.masteryThreshold) return "mastery";
    if (momentum >= this.hobbyThreshold) return "hobby";
    return "interest";
  }

  private parseHistory(json: string): HistoryEntry[] {
    try {
      const parsed = JSON.parse(json) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is HistoryEntry => !!x && typeof x === "object" && typeof (x as HistoryEntry).day === "number");
      }
    } catch {
      // ignore broken history
    }
    return [];
  }

  touch(
    topic: string,
    day: number,
    amount = 1,
    source: HistoryEntry["source"] = "action",
  ): InterestRecord {
    const clean = cleanTopic(topic);
    const existing = this.store.getInterests().find((i) => i.topic === clean);
    const base = existing && existing.stage !== "faded" ? existing.momentum : 0;
    const momentum = Math.min(this.momentumCap, Math.round((base + Math.max(0.1, amount)) * 1000) / 1000);
    const stage = this.stageFor(momentum, day, day);
    const history = existing ? this.parseHistory(existing.history_json) : [];
    history.push({ day, momentum, stage, delta: amount, source });
    return this.store.upsertInterest({
      topic: clean,
      stage,
      momentum,
      last_touched_day: day,
      history_json: JSON.stringify(history.slice(-24)),
    });
  }

  /**
   * Observing an object, book, prop or visitor note nudges matching library topics
   * forward (at most two topics per observation, once per topic per day).
   */
  observe(text: string, day: number, amount = 0.35): string[] {
    const words = new Set(
      cleanTopic(String(text ?? ""))
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 4),
    );
    if (words.size === 0 || this.library.length === 0) return [];
    let active: InterestRecord[] = [];
    try {
      active = this.store.getInterests();
    } catch {
      active = [];
    }
    const touched: string[] = [];
    for (const entry of this.library) {
      if (touched.length >= 2) break;
      const keys = [entry.id, entry.topic, ...(entry.tags ?? [])]
        .flatMap((value) => cleanTopic(value).split(/[^a-z0-9]+/))
        .filter((word) => word.length >= 4);
      if (!keys.some((key) => words.has(key))) continue;
      const topic = cleanTopic(entry.topic);
      const existing = active.find((item) => item.topic === topic);
      if (existing && existing.last_touched_day === day) continue;
      this.touch(topic, day, amount, "action");
      touched.push(topic);
    }
    return touched;
  }

  /**
   * Process a day's activities: topics touched today gain momentum, while
   * other interests lose 0.5 momentum per night and fade after 7 untouched days.
   */
  consolidateDay(day: number, topicCounts: Record<string, number>): InterestRecord[] {
    const touchedToday = new Set<string>();
    for (const [topic, count] of Object.entries(topicCounts)) {
      if (count <= 0) continue;
      const clean = cleanTopic(topic);
      if (!clean) continue;
      const existing = this.store.getInterests().find((i) => i.topic === clean);
      if (existing && existing.last_touched_day === day) {
        touchedToday.add(clean);
        continue;
      }
      const amount = Math.min(2, 0.5 + Math.log2(1 + count) * 0.5);
      this.touch(clean, day, amount, "action");
      touchedToday.add(clean);
    }

    const updated: InterestRecord[] = [];
    for (const interest of this.store.getInterests()) {
      if (touchedToday.has(interest.topic) || interest.last_touched_day === day) {
        updated.push(interest);
        continue;
      }
      const momentum = Math.max(0, Math.round((interest.momentum - 0.5) * 1000) / 1000);
      const stage = this.stageFor(momentum, interest.last_touched_day, day);
      if (momentum === interest.momentum && stage === interest.stage) {
        updated.push(interest);
        continue;
      }
      const history = this.parseHistory(interest.history_json);
      history.push({ day, momentum, stage, delta: -0.5, source: "action" });
      const row = this.store.upsertInterest({
        topic: interest.topic,
        stage,
        momentum,
        last_touched_day: interest.last_touched_day,
        history_json: JSON.stringify(history.slice(-24)),
      });
      updated.push(row);
    }
    return updated;
  }
}
