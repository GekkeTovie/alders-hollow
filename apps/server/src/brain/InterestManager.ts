import type { InterestRecord, InterestStage } from "@alders-hollow/shared";
import type { WorldStore } from "../contracts";

interface HistoryEntry {
  day: number;
  momentum: number;
  stage: InterestStage;
  delta?: number;
}

export interface InterestManagerOptions {
  hobbyThreshold?: number;
  masteryThreshold?: number;
  fadeAfterDays?: number;
  momentumCap?: number;
}

/** Interesse-levenscyclus: interest -> hobby -> mastery -> faded. */
export class InterestManager {
  private readonly store: WorldStore;
  private readonly hobbyThreshold: number;
  private readonly masteryThreshold: number;
  private readonly fadeAfterDays: number;
  private readonly momentumCap: number;

  constructor(store: WorldStore, options: InterestManagerOptions = {}) {
    this.store = store;
    this.hobbyThreshold = options.hobbyThreshold ?? 3;
    this.masteryThreshold = options.masteryThreshold ?? 7;
    this.fadeAfterDays = options.fadeAfterDays ?? 7;
    this.momentumCap = options.momentumCap ?? 10;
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
      // kapotte historie negeren
    }
    return [];
  }

  touch(topic: string, day: number, amount = 1): InterestRecord {
    const clean = topic.trim().toLowerCase();
    const existing = this.store.getInterests().find((i) => i.topic === clean);
    const base = existing && existing.stage !== "faded" ? existing.momentum : 0;
    const momentum = Math.min(this.momentumCap, Math.round((base + Math.max(0.1, amount)) * 1000) / 1000);
    const stage = this.stageFor(momentum, day, day);
    const history = existing ? this.parseHistory(existing.history_json) : [];
    history.push({ day, momentum, stage, delta: amount });
    return this.store.upsertInterest({
      topic: clean,
      stage,
      momentum,
      last_touched_day: day,
      history_json: JSON.stringify(history.slice(-24)),
    });
  }

  /**
   * Verwerk de activiteiten van een dag: thema's die vandaag voorkwamen krijgen momentum,
   * andere interesses verliezen 0.5 momentum per nacht en faden na 7 dagen zonder aanraking.
   */
  consolidateDay(day: number, topicCounts: Record<string, number>): InterestRecord[] {
    const touchedToday = new Set<string>();
    for (const [topic, count] of Object.entries(topicCounts)) {
      if (count <= 0) continue;
      const clean = topic.trim().toLowerCase();
      if (!clean) continue;
      const existing = this.store.getInterests().find((i) => i.topic === clean);
      if (existing && existing.last_touched_day === day) {
        touchedToday.add(clean);
        continue;
      }
      const amount = Math.min(2, 0.5 + Math.log2(1 + count) * 0.5);
      this.touch(clean, day, amount);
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
      history.push({ day, momentum, stage, delta: -0.5 });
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
