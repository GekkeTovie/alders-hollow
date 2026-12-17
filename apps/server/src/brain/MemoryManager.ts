import type { MemoryKind, MemoryRecord } from "@alders-hollow/shared";
import type { MemoryInput, WorldStore } from "../contracts";

const STOPWORDS = new Set([
  "de", "het", "een", "en", "van", "in", "op", "te", "is", "dat", "die", "ik", "je", "hij", "zij", "wij", "met",
  "voor", "niet", "aan", "er", "om", "als", "maar", "of", "ook", "dan", "nog", "wel", "geen", "naar", "uit", "bij",
  "door", "over", "tot", "zo", "kan", "kon", "moet", "mag", "wil", "word", "wordt", "zijn", "heeft", "hebben", "had",
  "was", "waren", "ben", "bent", "dit", "deze", "wat", "wie", "hoe", "waar", "waarom", "wanneer", "weer",
  "mij", "mijn", "jou", "jouw", "zich", "hem", "haar", "ons", "onze", "jullie", "hun", "al", "na",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-zà-ÿ0-9\s-]/gi, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export interface MemoryManagerOptions {
  /** Halveringstijd in dagen voor de recency-factor in de evictiescore. */
  recencyDays?: number;
  nowMs?: () => number;
}

/**
 * Begrensd competitief langetermijngeheugen.
 * Bij overloop wordt de zwakste actieve herinnering gearchiveerd:
 * score = strength * recency_decay + ln(recalled + 1).
 */
export class MemoryManager {
  private readonly store: WorldStore;
  private readonly maxMemories: number;
  private readonly recencyDays: number;
  private readonly nowMs: () => number;

  constructor(store: WorldStore, maxMemories: number, options: MemoryManagerOptions = {}) {
    this.store = store;
    this.maxMemories = Math.max(1, maxMemories);
    this.recencyDays = options.recencyDays ?? 14;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }

  recencyDecay(memory: Pick<MemoryRecord, "created_day">, currentDay: number): number {
    const ageDays = Math.max(0, currentDay - memory.created_day);
    return Math.exp(-ageDays / Math.max(1, this.recencyDays));
  }

  score(memory: MemoryRecord, currentDay: number): number {
    const strength = Math.max(0, Math.min(1, memory.strength));
    return strength * this.recencyDecay(memory, currentDay) + Math.log(Math.max(0, memory.recalled) + 1);
  }

  activeMemories(): MemoryRecord[] {
    return this.store.getMemories().filter((m) => !m.archived);
  }

  add(input: MemoryInput): MemoryRecord {
    const text = input.text.replace(/\s+/g, " ").trim().slice(0, 240);
    if (!text) throw new Error("herinnering mag niet leeg zijn");
    const memory = this.store.insertMemory({
      text,
      kind: input.kind,
      strength: Math.max(0, Math.min(1, input.strength)),
      created_day: input.created_day,
      created_at: input.created_at ?? this.nowIso(),
    });
    this.enforceLimit(input.created_day, memory);
    return memory;
  }

  private enforceLimit(currentDay: number, newest?: MemoryRecord): void {
    let active = this.activeMemories();
    while (active.length > this.maxMemories) {
      const sorted = [...active].sort((a, b) => {
        const diff = this.score(a, currentDay) - this.score(b, currentDay);
        if (Math.abs(diff) > 1e-9) return diff;
        if (a.created_day !== b.created_day) return a.created_day - b.created_day;
        return a.id - b.id;
      });
      const victim = sorted[0];
      if (!victim) break;
      this.store.updateMemory(victim.id, { archived: 1, archived_at: this.nowIso() });
      active = active.filter((m) => m.id !== victim.id);
      if (newest && victim.id === newest.id) break;
    }
  }

  /** Verhoog recalled-teller en last_recalled_at voor gebruikte herinneringen. */
  recall(ids: number[], nowIso: string = this.nowIso()): void {
    const unique = [...new Set(ids)];
    const byId = new Map(this.activeMemories().map((m) => [m.id, m]));
    for (const id of unique) {
      const memory = byId.get(id);
      if (!memory) continue;
      this.store.updateMemory(id, {
        recalled: memory.recalled + 1,
        last_recalled_at: nowIso,
      });
    }
  }

  /** Kies de meest relevante actieve herinneringen voor een prompt en markeer ze als recalled. */
  selectRelevant(query: string, currentDay: number, limit = 5, nowIso: string = this.nowIso()): MemoryRecord[] {
    const queryTokens = new Set(tokenize(query));
    const memories = this.activeMemories();
    const ranked = memories
      .map((memory) => {
        const memoryTokens = new Set(tokenize(memory.text));
        let overlap = 0;
        for (const token of queryTokens) if (memoryTokens.has(token)) overlap += 1;
        const recency = this.recencyDecay(memory, currentDay);
        const relevance = overlap * 1.5 + Math.max(0, Math.min(1, memory.strength)) + recency * 0.8 + Math.log(memory.recalled + 1) * 0.15;
        return { memory, relevance, overlap };
      })
      .sort((a, b) => {
        if (Math.abs(b.relevance - a.relevance) > 1e-9) return b.relevance - a.relevance;
        if (b.overlap !== a.overlap) return b.overlap - a.overlap;
        return b.memory.id - a.memory.id;
      });
    const chosen = ranked.slice(0, Math.max(0, limit)).map((r) => r.memory);
    this.recall(chosen.map((m) => m.id), nowIso);
    return chosen.map((m) => ({ ...m, recalled: m.recalled + 1, last_recalled_at: nowIso }));
  }

  kindWeight(kind: MemoryKind): number {
    switch (kind) {
      case "discovery":
        return 1.1;
      case "social":
        return 1.05;
      case "creation":
        return 1.0;
      case "episodic":
      default:
        return 0.95;
    }
  }
}
