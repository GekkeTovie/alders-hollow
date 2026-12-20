import type { MemoryKind, MemoryRecord } from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { DecisionContext, KnowledgeHit, KnowledgeKind, V21Store, WorldStore } from "../contracts";

export interface RetrievedMemorySummary {
  ref: string;
  kind: MemoryKind;
  summary: string;
  strength: number;
}

export interface RetrievedFactSummary {
  ref: string;
  kind: KnowledgeKind;
  summary: string;
}

export interface RetrievedContext {
  memories: RetrievedMemorySummary[];
  facts: RetrievedFactSummary[];
}

export interface RetrievedDetail {
  ref: string;
  kind: string;
  detail: string;
}

const REF_KINDS: Record<string, KnowledgeKind> = {
  m: "memory",
  s: "sheet",
  b: "belief",
  c: "causal",
  i: "interest",
};

const KIND_PREFIX: Record<KnowledgeKind, string> = {
  memory: "m",
  sheet: "s",
  belief: "b",
  causal: "c",
  interest: "i",
};

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "onto", "over", "under", "about", "after", "before",
  "are", "was", "were", "been", "being", "have", "has", "had", "will", "would", "could", "should", "can", "may",
  "not", "but", "his", "her", "its", "their", "they", "them", "she", "him", "our", "you", "your", "who", "what",
  "when", "where", "why", "how", "which", "there", "here", "then", "than", "too", "very", "just", "some", "any",
  "all", "each", "more", "most", "other", "such", "only", "own", "same", "still", "near", "around", "upon",
]);

function trimText(text: string, max: number): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function tokenize(text: string): string[] {
  return String(text ?? "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

function memoryRef(id: number | string): string {
  return `m:${id}`;
}

function kindForRef(ref: string): { kind: KnowledgeKind; refId: string } | null {
  const clean = ref.trim();
  const colon = clean.indexOf(":");
  if (colon <= 0) return null;
  const kind = REF_KINDS[clean.slice(0, colon)];
  const refId = clean.slice(colon + 1).trim();
  if (!kind || !refId) return null;
  return { kind, refId };
}

function refForHit(kind: KnowledgeKind, refId: string): string {
  return `${KIND_PREFIX[kind]}:${refId}`;
}

/**
 * Lichte retrieval-laag bovenop de SQLite-FTS5-index.
 * - retrieve(): top-N korte samenvattingen van relevante herinneringen en feiten.
 * - expand(): volledige details, maar alleen voor de refs die het brein expliciet opvraagt.
 * Werkt ook met teststores zonder FTS (terugval op eenvoudige score op bestaande rijen).
 */
export class ContextRetriever {
  private readonly config: AppConfig;
  private readonly store: WorldStore;

  constructor(config: AppConfig, store: WorldStore) {
    this.config = config;
    this.store = store;
  }

  private nodeName(id: string): string {
    const loc = this.config.town.locations.find((item) => item.id === id);
    if (loc) return `${loc.name_nl} ${loc.description_nl}`.slice(0, 140);
    const wp = this.config.town.waypoints.find((item) => item.id === id);
    if (wp) return wp.name_nl;
    return id;
  }

  /** Compact search query: location, neighborhood, shortages, interests, recent moves, requests, and feeling. */
  buildQuery(context: DecisionContext): string {
    const parts: string[] = [];
    parts.push(this.nodeName(context.location));
    for (const id of context.nearby.slice(0, 6)) {
      if (id === context.location) continue;
      const node = this.nodeName(id);
      if (node) parts.push(trimText(node, 60));
    }
    for (const need of context.missing_needs ?? []) {
      parts.push(`${need.label} ${need.speech}`);
    }
    try {
      const interests = this.store
        .getInterests()
        .filter((interest) => interest.stage !== "faded")
        .slice(0, 5)
        .map((interest) => interest.topic);
      parts.push(...interests);
    } catch {
      // optional
    }
    for (const move of context.recent_moves.slice(0, 4)) {
      parts.push(move.action_type);
      if (move.why) parts.push(trimText(move.why, 80));
    }
    for (const request of context.active_requests.slice(0, 3)) {
      parts.push(trimText(request.message, 120));
    }
    if (context.feeling_words) parts.push(trimText(context.feeling_words, 80));
    return trimText(parts.join(" "), 600);
  }

  private rankMemoryHits(hits: KnowledgeHit[], query: string, context: DecisionContext, limit: number): MemoryRecord[] {
    const active = this.store.getMemories({ limit: 250 });
    const byId = new Map(active.map((memory) => [String(memory.id), memory]));
    const scored: { memory: MemoryRecord; score: number }[] = [];

    if (hits.length > 0) {
      const seen = new Set<string>();
      for (const hit of hits) {
        if (seen.has(hit.ref_id)) continue;
        const memory = byId.get(String(hit.ref_id));
        if (!memory) continue;
        seen.add(hit.ref_id);
        const recency = Math.max(0, 0.3 - 0.02 * Math.max(0, context.world_day - memory.created_day));
        const kindBonus = memory.kind === "discovery" || memory.kind === "social" ? 0.08 : 0;
        scored.push({ memory, score: hit.score + memory.strength * 0.6 + recency + kindBonus });
      }
    }

    if (scored.length === 0) {
      // Fallback without FTS (or no hits): simple token overlap + strength + recency.
      const queryTokens = new Set(tokenize(query));
      for (const memory of active) {
        const tokens = new Set(tokenize(memory.text));
        let overlap = 0;
        for (const token of queryTokens) if (tokens.has(token)) overlap += 1;
        const recency = Math.max(0, 0.3 - 0.02 * Math.max(0, context.world_day - memory.created_day));
        scored.push({ memory, score: overlap * 1.5 + memory.strength + recency + Math.log1p(memory.recalled) * 0.05 });
      }
    }

    scored.sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
      return b.memory.id - a.memory.id;
    });
    return scored.slice(0, Math.max(0, limit)).map((item) => item.memory);
  }

  private rankFacts(query: string, limit: number): RetrievedFactSummary[] {
    const facts: RetrievedFactSummary[] = [];
    const seen = new Set<string>();
    let sheetById = new Map<string, { locked: number; active: number; section: string; text: string }>();
    try {
      sheetById = new Map(
        this.store.getSheetLines().map((line) => [
          String(line.id),
          { locked: line.locked, active: line.active, section: line.section, text: line.text },
        ]),
      );
    } catch {
      // optional
    }

    try {
      const hits = this.store.searchKnowledge?.(query, { kinds: ["sheet", "belief", "causal"], limit: 12 }) ?? [];
      for (const hit of hits) {
        if (facts.length >= limit) break;
        if (hit.kind === "sheet") {
          // Core rules already live in the character sheet system prompt; only fetch extra adaptive rules.
          const line = sheetById.get(String(hit.ref_id));
          if (line && line.locked === 1) continue;
        }
        const ref = refForHit(hit.kind, hit.ref_id);
        if (seen.has(ref)) continue;
        seen.add(ref);
        facts.push({ ref, kind: hit.kind, summary: trimText(hit.summary || hit.title, 140) });
      }
    } catch {
      // fall back to the ranking below
    }

    if (facts.length === 0) {
      try {
        for (const line of this.store.getSheetLines({ activeOnly: true })) {
          if (facts.length >= limit) break;
          if (line.section !== "self_added") continue;
          const ref = `s:${line.id}`;
          if (seen.has(ref)) continue;
          seen.add(ref);
          facts.push({ ref, kind: "sheet", summary: trimText(line.text, 140) });
        }
        for (const belief of [...this.store.getBeliefs()].sort((a, b) => b.confidence - a.confidence)) {
          if (facts.length >= limit) break;
          const ref = `b:${belief.id}`;
          if (seen.has(ref)) continue;
          seen.add(ref);
          facts.push({ ref, kind: "belief", summary: trimText(belief.text, 140) });
        }
        for (const causal of [...this.store.getCausalLearnings()].sort((a, b) => b.borne_out_count - a.borne_out_count)) {
          if (facts.length >= limit) break;
          const refId = `${causal.action_type}@${causal.location_id}`;
          const ref = `c:${refId}`;
          if (seen.has(ref)) continue;
          seen.add(ref);
          facts.push({ ref, kind: "causal", summary: trimText(causal.effect_summary, 140) });
        }
      } catch {
        // an empty fact list is acceptable
      }
    }
    return facts.slice(0, Math.max(0, limit));
  }

  /** Top-N summaries; marks chosen memories as recalled (best effort). */
  retrieve(context: DecisionContext, opts: { memoryLimit?: number; factLimit?: number } = {}): RetrievedContext {
    const memoryLimit = Math.max(0, Math.min(10, opts.memoryLimit ?? 4));
    const factLimit = Math.max(0, Math.min(10, opts.factLimit ?? 5));
    let query = "";
    try {
      query = this.buildQuery(context);
    } catch {
      query = context.location ?? "";
    }
    try {
      const hits =
        memoryLimit > 0 && query
          ? (this.store.searchKnowledge?.(query, { kinds: ["memory"], limit: Math.max(12, memoryLimit * 3) }) ?? [])
          : [];
      const memories = this.rankMemoryHits(hits, query, context, memoryLimit);
      const nowIso = new Date().toISOString();
      const recallStore = this.store as Partial<V21Store>;
      for (const memory of memories) {
        try {
          this.store.updateMemory(memory.id, { recalled: memory.recalled + 1, last_recalled_at: nowIso });
          recallStore.recordMemoryRecall?.(memory.id, context.world_day, 1);
        } catch {
          // recall count is not critical
        }
      }
      return {
        memories: memories.map((memory) => ({
          ref: memoryRef(memory.id),
          kind: memory.kind,
          summary: trimText(memory.text, 140),
          strength: memory.strength,
        })),
        facts: factLimit > 0 ? this.rankFacts(query, factLimit) : [],
      };
    } catch {
      return { memories: [], facts: [] };
    }
  }

  /** Full details for up to 3 requested refs; unknown refs are skipped silently. */
  expand(refs: string[]): RetrievedDetail[] {
    const results: RetrievedDetail[] = [];
    const seen = new Set<string>();
    for (const raw of refs ?? []) {
      if (results.length >= 3) break;
      if (typeof raw !== "string") continue;
      const parsed = kindForRef(raw);
      if (!parsed) continue;
      const ref = `${KIND_PREFIX[parsed.kind]}:${parsed.refId}`;
      if (seen.has(ref)) continue;
      seen.add(ref);
      let detail = "";
      try {
        const hit = this.store.getKnowledgeDetail?.(parsed.kind, parsed.refId) ?? null;
        if (hit && hit.detail) detail = hit.detail;
      } catch {
        // fall back to direct tables
      }
      if (!detail) detail = this.detailFallback(parsed.kind, parsed.refId);
      const clean = trimText(detail, parsed.kind === "interest" ? 1200 : 400);
      if (!clean) continue;
      if (parsed.kind === "interest") {
        try {
          this.store.noteInterestLibraryRead?.(parsed.refId);
        } catch {
          // usage counting is best effort
        }
      }
      results.push({ ref, kind: parsed.kind, detail: clean });
    }
    return results;
  }

  private detailFallback(kind: KnowledgeKind, refId: string): string {
    try {
      if (kind === "memory") {
        const memory = this.store.getMemories({ includeArchived: false, limit: 250 }).find((m) => String(m.id) === refId);
        return memory?.text ?? "";
      }
      if (kind === "sheet") {
        return this.store.getSheetLines().find((line) => String(line.id) === refId)?.text ?? "";
      }
      if (kind === "belief") {
        return this.store.getBeliefs().find((belief) => String(belief.id) === refId)?.text ?? "";
      }
      if (kind === "causal") {
        const causal = this.store
          .getCausalLearnings()
          .find((item) => `${item.action_type}@${item.location_id}` === refId);
        if (!causal) return "";
        return `effect: ${causal.effect_summary} | mood ${causal.avg_mood_delta} | energy ${causal.avg_energy_delta} | confirmed ${causal.borne_out_count}`;
      }
      if (kind === "interest") {
        const clean = String(refId ?? "").trim().toLowerCase();
        const entry =
          this.store.getInterestLibraryEntry?.(clean) ??
          this.config.interestLibrary.find((item) => item.id.toLowerCase() === clean || item.topic.toLowerCase() === clean) ??
          null;
        if (!entry) return "";
        const facts = (entry.facts ?? []).length > 0 ? ` Facts: ${(entry.facts ?? []).join(" ")}` : "";
        return `${entry.summary} ${entry.detail}${facts}${entry.spark ? ` Spark: ${entry.spark}` : ""}`;
      }
    } catch {
      // ignore
    }
    return "";
  }
}
