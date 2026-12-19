import {
  MEMORY_PARTITIONS,
  MEMORY_PARTITION_LIMITS,
  type MemoryKind,
  type MemoryPartition,
  type MemoryRecord,
} from "@alders-hollow/shared";
import type { MemoryInput, MemoryRecordV21, V21Store, WorldStore } from "../contracts";

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "were", "was", "are", "has", "have", "had", "but", "not",
  "you", "your", "his", "her", "its", "our", "their", "they", "them", "then", "than", "when", "where", "what", "which",
  "who", "how", "why", "all", "any", "can", "could", "would", "should", "will", "just", "about", "over", "under", "again",
  "been", "being", "did", "does", "doing", "more", "most", "other", "some", "such", "only", "own", "same", "still",
]);

export const LEGACY_KIND_BY_PARTITION: Record<MemoryPartition, MemoryKind> = {
  episodic: "episodic",
  social: "social",
  creation: "creation",
  discovery: "discovery",
  maker_interaction: "discovery",
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/gi, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function v21(store: WorldStore): Partial<V21Store> {
  return store as Partial<V21Store>;
}

function clampStrength(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

export interface MemoryManagerOptions {
  /** Unused in v2.1 retention but kept for backwards-compatible callers. */
  recencyDays?: number;
  nowMs?: () => number;
}

/**
 * v2.1 bounded competitive memory: 50 hard-partitioned slots with competitive
 * eviction and a 30-day recall ledger. Legacy `add` calls map their kind to a
 * partition automatically.
 */
export class MemoryManager {
  private readonly store: WorldStore;
  private readonly maxMemories: number;
  private readonly nowMs: () => number;

  constructor(store: WorldStore, maxMemories: number, options: MemoryManagerOptions = {}) {
    this.store = store;
    this.maxMemories = Math.max(1, maxMemories);
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }

  recencyDecay(memory: Pick<MemoryRecord, "created_day">, currentDay: number): number {
    const ageDays = Math.max(0, currentDay - memory.created_day);
    return Math.exp(-ageDays / 14);
  }

  partitionOf(memory: MemoryRecord): MemoryPartition {
    const explicit = (memory as MemoryRecordV21).partition;
    if (explicit && (MEMORY_PARTITIONS as readonly string[]).includes(explicit)) return explicit;
    if ((MEMORY_PARTITIONS as readonly string[]).includes(memory.kind)) return memory.kind as MemoryPartition;
    return "episodic";
  }

  private daysSinceLastRecall(memory: MemoryRecord, currentDay: number): number {
    const store = v21(this.store);
    const lastRecallDay = store.getLastMemoryRecallDay?.(memory.id) ?? null;
    if (lastRecallDay !== null) return Math.max(0, currentDay - lastRecallDay);
    if (memory.recalled > 0 && memory.last_recalled_at) {
      const recalledAt = Date.parse(memory.last_recalled_at);
      if (Number.isFinite(recalledAt)) {
        const elapsedDays = Math.max(0, (this.nowMs() - recalledAt) / 86_400_000);
        return elapsedDays;
      }
      return 0;
    }
    return Math.max(0, currentDay - memory.created_day);
  }

  /**
   * v2.1 competitive retention formula:
   * 0.45 * strength + 0.35 * ln(recalled + 1) + 0.20 * exp(-0.08 * days_since_last_recall)
   */
  retentionScore(memory: MemoryRecord, currentDay: number): number {
    const strength = clampStrength(memory.strength);
    const recalled = Math.max(0, memory.recalled);
    const days = this.daysSinceLastRecall(memory, currentDay);
    return 0.45 * strength + 0.35 * Math.log(recalled + 1) + 0.2 * Math.exp(-0.08 * days);
  }

  /** Backwards-compatible score alias. */
  score(memory: MemoryRecord, currentDay: number): number {
    return this.retentionScore(memory, currentDay);
  }

  activeMemories(): MemoryRecordV21[] {
    return this.store
      .getMemories()
      .filter((m) => !m.archived)
      .map((m) => ({ ...m, partition: this.partitionOf(m) }));
  }

  partitionCounts(): Record<MemoryPartition, number> {
    const counts = Object.fromEntries(MEMORY_PARTITIONS.map((p) => [p, 0])) as Record<MemoryPartition, number>;
    const store = v21(this.store);
    if (store.getMemoryPartitionCounts) {
      try {
        return store.getMemoryPartitionCounts();
      } catch {
        // fall back to local grouping
      }
    }
    for (const memory of this.activeMemories()) counts[memory.partition] += 1;
    return counts;
  }

  listPartition(partition: MemoryPartition): MemoryRecordV21[] {
    const store = v21(this.store);
    if (store.getMemoryPartition) {
      try {
        return store.getMemoryPartition(partition);
      } catch {
        // fall through
      }
    }
    return this.activeMemories().filter((m) => m.partition === partition);
  }

  private evict(memory: MemoryRecordV21, currentDay: number, replacedBy: number | null): void {
    const finalScore = this.retentionScore(memory, currentDay);
    const now = this.nowIso();
    this.store.updateMemory(memory.id, { archived: 1, archived_at: now });
    const store = v21(this.store);
    try {
      store.insertMemoryEviction?.({
        evicted_memory_id: memory.id,
        partition: memory.partition,
        evicted_text: memory.text,
        final_score: Number(finalScore.toFixed(6)),
        replaced_by_memory_id: replacedBy,
        world_day: currentDay,
        evicted_at: now,
      });
    } catch {
      // the archive flag is still authoritative when the eviction log is unavailable
    }
  }

  private lowestIn(memories: MemoryRecordV21[], currentDay: number): MemoryRecordV21 | undefined {
    return [...memories].sort((a, b) => {
      const diff = this.retentionScore(a, currentDay) - this.retentionScore(b, currentDay);
      if (Math.abs(diff) > 1e-9) return diff;
      if (a.created_day !== b.created_day) return a.created_day - b.created_day;
      return a.id - b.id;
    })[0];
  }

  /**
   * Enforce the v2.1 partition and global slot limits on all active rows.
   * Legacy rows or direct store writes can leave a partition above its cap;
   * this archives the weakest rows with an eviction log entry and keeps history.
   */
  reconcileLimits(currentDay?: number): number {
    const day =
      currentDay ??
      Math.max(1, ...this.activeMemories().map((memory) => Math.max(1, Math.trunc(memory.created_day))));
    let evicted = 0;
    for (const partition of MEMORY_PARTITIONS) {
      const limit = MEMORY_PARTITION_LIMITS[partition];
      let active = this.listPartition(partition);
      while (active.length > limit) {
        const lowest = this.lowestIn(active, day);
        if (!lowest) break;
        this.evict(lowest, day, null);
        evicted += 1;
        active = active.filter((memory) => memory.id !== lowest.id);
      }
    }
    let active = this.activeMemories();
    while (active.length > this.maxMemories) {
      const lowest = this.lowestIn(active, day);
      if (!lowest) break;
      this.evict(lowest, day, null);
      evicted += 1;
      active = active.filter((memory) => memory.id !== lowest.id);
    }
    return evicted;
  }

  add(input: MemoryInput): MemoryRecord {
    const text = input.text.replace(/\s+/g, " ").trim().slice(0, 240);
    if (!text) throw new Error("memory text must not be empty");
    const partition: MemoryPartition =
      input.partition && (MEMORY_PARTITIONS as readonly string[]).includes(input.partition)
        ? input.partition
        : this.partitionOf({ ...input, id: 0, recalled: 0, created_at: "", last_recalled_at: null, archived: 0, archived_at: null } as MemoryRecord);
    const kind: MemoryKind = input.kind ?? LEGACY_KIND_BY_PARTITION[partition];
    const createdDay = Math.max(1, Math.trunc(input.created_day));
    const strength = clampStrength(input.strength);
    const limit = MEMORY_PARTITION_LIMITS[partition];
    const store = v21(this.store);
    // Trim any legacy overflow first, even when the candidate later loses.
    this.reconcileLimits(createdDay);
    const existingPartition = this.listPartition(partition);
    let victim: MemoryRecordV21 | undefined;

    if (existingPartition.length >= limit) {
      const candidate: MemoryRecordV21 = {
        id: Number.MAX_SAFE_INTEGER,
        text,
        kind,
        partition,
        strength,
        recalled: 0,
        created_day: createdDay,
        created_at: input.created_at ?? this.nowIso(),
        last_recalled_at: null,
        archived: 0,
        archived_at: null,
        meta_json: input.meta_json ?? null,
      };
      victim = this.lowestIn(existingPartition, createdDay);
      const candidateScore = this.retentionScore(candidate, createdDay);
      const victimScore = victim ? this.retentionScore(victim, createdDay) : Number.POSITIVE_INFINITY;
      if (!victim || candidateScore <= victimScore + 1e-12) {
        // New memory does not beat the weakest resident: it never enters the 50-slot mind.
        return { ...candidate, id: 0, archived: 1, archived_at: this.nowIso() };
      }
    }

    const inserted = this.store.insertMemory({
      text,
      kind,
      strength,
      created_day: createdDay,
      created_at: input.created_at ?? this.nowIso(),
      meta_json: input.meta_json ?? null,
      partition,
    }) as MemoryRecordV21;
    const stored: MemoryRecordV21 = { ...inserted, partition: inserted.partition ?? partition };

    if (victim) {
      this.evict(victim, createdDay, stored.id > 0 ? stored.id : null);
    }

    // Trim any overfull partition (e.g. after legacy rows were inserted before v2.1 partitioning).
    for (const part of MEMORY_PARTITIONS) {
      const partLimit = MEMORY_PARTITION_LIMITS[part];
      let partitionActive = this.listPartition(part);
      while (partitionActive.length > partLimit) {
        const lowest = this.lowestIn(partitionActive, createdDay);
        if (!lowest) break;
        this.evict(lowest, createdDay, lowest.id === stored.id ? null : stored.id);
        if (lowest.id === stored.id) break;
        partitionActive = partitionActive.filter((m) => m.id !== lowest.id);
      }
    }

    // Optional global cap for legacy callers/tests that pass maxMemories < 50.
    let active = this.activeMemories();
    while (active.length > this.maxMemories) {
      const lowest = this.lowestIn(active, createdDay);
      if (!lowest) break;
      this.evict(lowest, createdDay, null);
      active = active.filter((m) => m.id !== lowest.id);
      if (lowest.id === stored.id) break;
    }
    return stored;
  }

  /** Increment recalled/last_recalled_at and the daily recall ledger when available. */
  recall(ids: number[], nowIso: string = this.nowIso(), worldDay?: number): void {
    const unique = [...new Set(ids)];
    const byId = new Map(this.activeMemories().map((m) => [m.id, m]));
    const store = v21(this.store);
    for (const id of unique) {
      const memory = byId.get(id);
      if (!memory) continue;
      this.store.updateMemory(id, {
        recalled: memory.recalled + 1,
        last_recalled_at: nowIso,
      });
      if (worldDay !== undefined && Number.isFinite(worldDay)) {
        try {
          store.recordMemoryRecall?.(id, worldDay, 1);
        } catch {
          // recall ledger is diagnostic; the recalled counter still moved
        }
      }
    }
  }

  /** Choose the most relevant active memories for a prompt and mark them recalled. */
  selectRelevant(query: string, currentDay: number, limit = 5, nowIso: string = this.nowIso()): MemoryRecord[] {
    const queryTokens = new Set(tokenize(query));
    const memories = this.activeMemories();
    const ranked = memories
      .map((memory) => {
        const memoryTokens = new Set(tokenize(memory.text));
        let overlap = 0;
        for (const token of queryTokens) if (memoryTokens.has(token)) overlap += 1;
        const recency = this.recencyDecay(memory, currentDay);
        const relevance =
          overlap * 1.5 +
          this.retentionScore(memory, currentDay) * 0.6 +
          recency * 0.4 +
          (memory.partition === "maker_interaction" ? 0.05 : 0);
        return { memory, relevance, overlap };
      })
      .sort((a, b) => {
        if (Math.abs(b.relevance - a.relevance) > 1e-9) return b.relevance - a.relevance;
        if (b.overlap !== a.overlap) return b.overlap - a.overlap;
        return b.memory.id - a.memory.id;
      });
    const chosen = ranked.slice(0, Math.max(0, limit)).map((r) => r.memory);
    this.recall(chosen.map((m) => m.id), nowIso, currentDay);
    return chosen.map((m) => ({ ...m, recalled: m.recalled + 1, last_recalled_at: nowIso }));
  }

  kindWeight(kind: MemoryKind | MemoryPartition): number {
    switch (kind) {
      case "maker_interaction":
        return 1.15;
      case "discovery":
        return 1.1;
      case "social":
        return 1.05;
      default:
        return 1.0;
    }
  }
}
