"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ArtifactRecord, HelpActionRecord } from "@alders-hollow/shared";
import { Icon } from "@/components/Icon";
import { CONTAINER, cn } from "@/components/Ui";
import {
  RawBlock,
  countRawMatches,
  localTime,
  pretty,
  type RawResult,
} from "@/components/admin/AdminJson";
import styles from "./admin.module.css";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

const SOURCES = [
  { key: "now", label: "Now snapshot", path: "/api/v1/now" },
  { key: "help", label: "Visitor actions", path: "/api/v1/help/actions" },
  { key: "maker", label: "Maker requests (legacy file)", path: "/api/v1/maker/requests" },
  { key: "mind", label: "Brain", path: "/api/v1/mind" },
  { key: "memories", label: "Memories", path: "/api/v1/memories" },
  { key: "artifacts", label: "Drawings & creations", path: "/api/v1/artifacts?limit=100" },
  { key: "facts", label: "Facts", path: "/api/v1/facts" },
  { key: "who", label: "Character sheet", path: "/api/v1/who" },
  { key: "feed", label: "Feed", path: "/api/v1/feed?limit=50" },
  { key: "mri", label: "Brain MRI", path: "/api/v1/brain/mri" },
  { key: "inventory", label: "Inventory", path: "/api/v1/inventory" },
  { key: "wants", label: "Wants", path: "/api/v1/wants" },
  { key: "bounties", label: "Bounties", path: "/api/v1/bounties" },
  { key: "crafting", label: "Crafting", path: "/api/v1/crafting" },
  { key: "economy", label: "Economy", path: "/api/v1/economy" },
  { key: "layout", label: "World layout", path: "/api/v1/world/layout" },
  { key: "space", label: "World space", path: "/api/v1/world/space" },
] as const;

type SourceKey = (typeof SOURCES)[number]["key"];
type Results = Partial<Record<SourceKey, RawResult>>;

const SOURCE_BY_KEY = Object.fromEntries(SOURCES.map((source) => [source.key, source])) as Record<
  SourceKey,
  (typeof SOURCES)[number]
>;

const SECTIONS: Array<{ id: string; index: string; title: string; keys: SourceKey[] }> = [
  { id: "now", index: "01", title: "Now snapshot", keys: ["now"] },
  { id: "help", index: "02", title: "Visitor actions", keys: ["help"] },
  { id: "brain", index: "03", title: "Brain & character", keys: ["mind"] },
  { id: "memories", index: "04", title: "Memories", keys: ["memories"] },
  { id: "artifacts", index: "05", title: "Drawings & creations", keys: ["artifacts"] },
  { id: "facts", index: "06", title: "Facts & character sheet", keys: ["facts", "who"] },
  { id: "feed", index: "07", title: "Feed", keys: ["feed"] },
  { id: "maker", index: "08", title: "Maker requests", keys: ["maker"] },
  { id: "crafting", index: "09", title: "Crafting, economy & world", keys: ["crafting", "economy", "layout", "space"] },
  { id: "live", index: "10", title: "Live systems", keys: ["mri", "inventory", "wants", "bounties"] },
];

interface Summary {
  headline: string;
  facts: Array<{ label: string; value: string }>;
}

async function fetchRaw(path: string): Promise<RawResult> {
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      credentials: "omit",
      headers: { Accept: "application/json" },
    });
    const text = await res.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON: keep the raw text as the server sent it.
    }
    return { ok: res.ok, status: res.status, data, fetchedAt };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      data: { error: error instanceof Error ? error.message : "Network error" },
      fetchedAt,
    };
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function arrayLength(value: unknown): number | null {
  return Array.isArray(value) ? value.length : null;
}

function displayValue(value: unknown): string {
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "string") return value.length > 44 ? `${value.slice(0, 41)}…` : value;
  if (Array.isArray(value)) return `${value.length} items`;
  if (value && typeof value === "object") return `${Object.keys(value).length} fields`;
  return "—";
}

function topLevelFacts(data: unknown, limit = 4): Array<{ label: string; value: string }> {
  const record = asRecord(data);
  if (!record) {
    const length = arrayLength(data);
    return length !== null ? [{ label: "items", value: String(length) }] : [];
  }
  const facts: Array<{ label: string; value: string }> = [];
  for (const [label, value] of Object.entries(record)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "object" && !Array.isArray(value)) continue;
    facts.push({ label: label.replace(/_/g, " "), value: displayValue(value) });
    if (facts.length >= limit) break;
  }
  return facts;
}

function summarize(key: SourceKey, result: RawResult | undefined): Summary {
  if (!result) return { headline: "Loading…", facts: [] };
  if (!result.ok) return { headline: `Request failed (${result.status || "network"})`, facts: [] };
  const data = result.data;
  const record = asRecord(data);
  const base = topLevelFacts(data);

  switch (key) {
    case "now": {
      const world = asRecord(record?.world);
      const doing = asRecord(record?.doing);
      const sleeping = world?.sleeping === true;
      const clock = typeof world?.clock === "string" ? world.clock : null;
      const day = world?.day ?? world?.world_day ?? null;
      const needs = arrayLength(record?.needs) ?? arrayLength(asRecord(record?.needs)?.needs);
      const facts: Summary["facts"] = [];
      if (day !== null && day !== undefined) facts.push({ label: "world day", value: String(day) });
      if (clock) facts.push({ label: "world clock", value: clock });
      facts.push({ label: "state", value: sleeping ? "asleep" : "awake" });
      if (typeof doing?.label === "string" && doing.label) facts.push({ label: "doing", value: displayValue(doing.label) });
      if (needs !== null) facts.push({ label: "needs", value: String(needs) });
      return {
        headline: `${clock ?? "clock —"} · ${sleeping ? "asleep" : "awake"}${typeof doing?.label === "string" && doing.label ? ` · ${doing.label}` : ""}`,
        facts: facts.length > 0 ? facts : base,
      };
    }
    case "help": {
      const queue = asRecord(record?.queue);
      const recent = arrayLength(record?.recent) ?? 0;
      const active = typeof queue?.active === "number" ? queue.active : 0;
      const queued = typeof queue?.queued === "number" ? queue.queued : 0;
      const limit = typeof queue?.limit === "number" ? queue.limit : null;
      return {
        headline: `${active} active · ${queued} queued${limit !== null ? ` (max ${limit})` : ""} · ${recent} recent`,
        facts: [
          { label: "active", value: String(active) },
          { label: "queued", value: String(queued) },
          { label: "recent", value: String(recent) },
          { label: "state", value: record?.sleeping === true ? "asleep" : "awake" },
        ],
      };
    }
    case "maker": {
      const count = arrayLength(record?.requests) ?? arrayLength(record?.items) ?? arrayLength(data) ?? 0;
      return {
        headline: `${count} ${count === 1 ? "request" : "requests"}`,
        facts: [{ label: "requests", value: String(count) }, ...base.slice(0, 3)],
      };
    }
    case "memories": {
      const active = arrayLength(record?.long) ?? arrayLength(record?.memories) ?? arrayLength(record?.items);
      const archived = typeof record?.archived_count === "number" ? record.archived_count : null;
      const parts: Summary["facts"] = [];
      if (active !== null) parts.push({ label: "active", value: String(active) });
      if (archived !== null) parts.push({ label: "archived", value: String(archived) });
      return {
        headline: `${active ?? "?"} active · ${archived ?? "?"} archived`,
        facts: parts.length > 0 ? [...parts, ...base.filter((fact) => fact.label !== "archived count").slice(0, 2)] : base,
      };
    }
    case "artifacts": {
      const count = arrayLength(record?.items) ?? arrayLength(data) ?? 0;
      const facts: Summary["facts"] = [{ label: "creations", value: String(count) }];
      if (typeof record?.count === "number") facts.push({ label: "count", value: String(record.count) });
      return { headline: `${count} ${count === 1 ? "creation" : "creations"}`, facts };
    }
    case "feed": {
      const count = arrayLength(record?.items) ?? arrayLength(record?.events) ?? arrayLength(data) ?? 0;
      return {
        headline: `${count} feed ${count === 1 ? "entry" : "entries"}`,
        facts: [{ label: "entries", value: String(count) }, ...base.slice(0, 3)],
      };
    }
    case "mri": {
      const stage = record?.ring_stage;
      const nodes = arrayLength(record?.active_nodes);
      const partitions = arrayLength(record?.memory_partitions);
      const facts: Summary["facts"] = [];
      if (stage !== undefined) facts.push({ label: "ring stage", value: String(stage) });
      if (nodes !== null) facts.push({ label: "active nodes", value: String(nodes) });
      if (partitions !== null) facts.push({ label: "partitions", value: String(partitions) });
      facts.push(...base.slice(0, Math.max(0, 4 - facts.length)));
      return {
        headline: `ring stage ${stage ?? "—"}${nodes !== null ? ` · ${nodes} active nodes` : ""}`,
        facts,
      };
    }
    case "mind":
    case "who":
    case "inventory":
    case "wants":
    case "bounties":
    case "crafting":
    case "economy":
    case "layout":
    case "space": {
      const items = arrayLength(record?.items);
      const keys = record ? Object.keys(record).length : arrayLength(data) ?? 0;
      const headline =
        items !== null ? `${items} ${items === 1 ? "item" : "items"}` : `${keys} top-level ${keys === 1 ? "field" : "fields"}`;
      const facts: Summary["facts"] = [];
      if (items !== null) facts.push({ label: "items", value: String(items) });
      for (const fact of base) {
        if (!facts.some((existing) => existing.label === fact.label)) facts.push(fact);
        if (facts.length >= 4) break;
      }
      return { headline, facts: facts.length > 0 ? facts : base };
    }
    default: {
      const keys = record ? Object.keys(record).length : arrayLength(data) ?? 0;
      return { headline: `${keys} fields`, facts: base };
    }
  }
}

export default function AdminPage() {
  const [results, setResults] = useState<Results>({});
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const busyRef = useRef(false);
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = deferredQuery.trim().toLowerCase();

  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setLoading(true);
    try {
      const entries = await Promise.all(
        SOURCES.map(async (source) => [source.key, await fetchRaw(source.path)] as const),
      );
      const next: Results = {};
      for (const [key, value] of entries) next[key] = value;
      setResults(next);
      setLastUpdated(new Date().toISOString());
    } finally {
      busyRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const helpRaw = results.help?.data as
    | { recent?: HelpActionRecord[]; queue?: { active: number; queued: number; limit: number }; sleeping?: boolean }
    | undefined;
  const recentHelp = useMemo(() => (Array.isArray(helpRaw?.recent) ? helpRaw.recent : []), [helpRaw]);

  const artifactsRaw = results.artifacts?.data as { items?: ArtifactRecord[]; count?: number } | undefined;
  const artifacts = useMemo(() => (Array.isArray(artifactsRaw?.items) ? artifactsRaw.items : []), [artifactsRaw]);

  const summaries = useMemo(() => {
    const next = {} as Record<SourceKey, Summary>;
    for (const source of SOURCES) next[source.key] = summarize(source.key, results[source.key]);
    return next;
  }, [results]);

  // Lowercased raw text per source, built only when a fetch completes (not per keystroke).
  const lowerRaw = useMemo(() => {
    const next: Partial<Record<SourceKey, string>> = {};
    for (const source of SOURCES) {
      const result = results[source.key];
      if (result) next[source.key] = pretty(result.data).toLowerCase();
    }
    return next;
  }, [results]);

  const matchCounts = useMemo(() => {
    const next = {} as Record<SourceKey, number>;
    for (const source of SOURCES) {
      const text = lowerRaw[source.key];
      next[source.key] = normalizedQuery && text ? countRawMatches(text, normalizedQuery) : 0;
    }
    return next;
  }, [lowerRaw, normalizedQuery]);

  const sectionViews = useMemo(() => {
    return SECTIONS.map((section) => {
      const textMatch =
        !normalizedQuery ||
        section.title.toLowerCase().includes(normalizedQuery) ||
        section.keys.some((key) => {
          const source = SOURCE_BY_KEY[key];
          const summary = summaries[key];
          return (
            source.label.toLowerCase().includes(normalizedQuery) ||
            source.path.toLowerCase().includes(normalizedQuery) ||
            summary.headline.toLowerCase().includes(normalizedQuery) ||
            summary.facts.some(
              (fact) =>
                fact.label.toLowerCase().includes(normalizedQuery) || fact.value.toLowerCase().includes(normalizedQuery),
            )
          );
        });
      const rawMatches = section.keys.reduce((sum, key) => sum + (matchCounts[key] ?? 0), 0);
      return { section, visible: textMatch || rawMatches > 0, rawMatches };
    });
  }, [matchCounts, normalizedQuery, summaries]);

  const visibleSections = sectionViews.filter((view) => view.visible);
  const loaded = Object.keys(results).length > 0;
  const okCount = SOURCES.filter((source) => results[source.key]?.ok).length;
  const allFailed = loaded && SOURCES.every((source) => results[source.key] && !results[source.key]?.ok);
  const searching = normalizedQuery.length > 0;
  const noMatches = loaded && searching && visibleSections.length === 0;

  const toggleSection = (id: string) => {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openFromIndex = (id: string) => {
    setOpenIds((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });
  };

  const healthSummary = allFailed
    ? "No endpoint answered. Check that the server is running, then try again."
    : loading && !loaded
      ? "Reading the endpoints…"
      : `${okCount} of ${SOURCES.length} endpoints answering`;

  return (
    <div className="pb-24">
      <header className="relative overflow-hidden border-b border-[rgba(232,217,184,0.16)] pb-7 pt-8">
        <div className="pointer-events-none absolute inset-0 hollow-grid opacity-20" aria-hidden="true" />
        <div className={cn(CONTAINER, "relative max-w-6xl")}>
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-hollow-lantern">
                Admin · field instrument
              </p>
              <h1 className="mt-2 font-display text-3xl leading-tight text-hollow-parchment sm:text-[2.5rem]">
                The instrument panel
              </h1>
              <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-[rgba(232,217,184,0.72)] sm:text-[15px]">
                Live readings from the public API, with the raw JSON one click away. Nothing here is private: it is the
                same data the rest of the Hollow shows, read straight from the source.
              </p>
            </div>
            <div className="flex flex-col gap-3 md:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[rgba(232,217,184,0.2)] px-4 text-[13px] font-medium text-[rgba(232,217,184,0.82)] transition hover:border-hollow-lantern/50 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
                >
                  Back to the world
                </Link>
                <Link
                  href="/admin/learning"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-hollow-lantern/40 px-4 text-[13px] font-medium text-hollow-lantern transition hover:border-hollow-lantern/70"
                >
                  Browser learning
                </Link>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  disabled={loading}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-hollow-lantern/60 bg-hollow-lantern/15 px-4 text-[13px] font-medium text-hollow-lantern transition hover:bg-hollow-lantern/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60 disabled:opacity-60"
                >
                  <Icon name="refresh" className={cn("h-4 w-4", loading && "animate-spin")} />
                  {loading ? "Refreshing…" : "Refresh now"}
                </button>
              </div>
              <p className="text-[13px] leading-relaxed text-[rgba(232,217,184,0.68)] md:text-right">
                <span className={cn("font-medium", allFailed ? "text-[#F0A8B8]" : "text-hollow-parchment")}>
                  {loaded ? `${okCount} of ${SOURCES.length} answering` : "Connecting…"}
                </span>
                <span className="block text-[12px] text-[rgba(232,217,184,0.52)]">
                  {lastUpdated ? `Last fetched ${localTime(lastUpdated)}` : "First fetch in progress"} · auto-refresh every
                  15 s
                </span>
              </p>
            </div>
          </div>
        </div>
      </header>

      <div className={cn(CONTAINER, "max-w-6xl pt-6")}>
        <div className="grid gap-6 lg:grid-cols-[210px_minmax(0,1fr)] lg:items-start">
          <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
            <label htmlFor="admin-filter" className="block text-[12px] font-medium text-[rgba(232,217,184,0.72)]">
              Filter readings
            </label>
            <div className="relative mt-1.5">
              <input
                id="admin-filter"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="source, path or raw value…"
                className={cn(
                  styles.searchInput,
                  "min-h-[44px] w-full rounded-lg border border-[rgba(232,217,184,0.2)] bg-[rgba(8,11,17,0.72)] px-3 pr-9 text-[13px] text-hollow-parchment placeholder:text-[rgba(232,217,184,0.45)] focus:border-hollow-lantern/60 focus:outline-none focus:ring-2 focus:ring-hollow-lantern/30",
                )}
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear filter"
                  className="absolute inset-y-0 right-0 flex min-w-[44px] items-center justify-center text-[rgba(232,217,184,0.6)] transition hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
                >
                  <Icon name="close" className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            {searching ? (
              <p className="mt-2 text-[12px] leading-relaxed text-[rgba(232,217,184,0.6)]" aria-live="polite">
                {query !== deferredQuery
                  ? "Filtering…"
                  : `${visibleSections.length} of ${SECTIONS.length} sections match “${deferredQuery.trim()}”`}
              </p>
            ) : null}

            <nav aria-label="Sections" className="mt-4">
              <p className="mb-1.5 hidden text-[11px] font-medium uppercase tracking-[0.12em] text-[rgba(232,217,184,0.5)] lg:block">
                Sections
              </p>
              <div
                className={cn(
                  styles.noScrollbar,
                  "-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0",
                )}
              >
                {SECTIONS.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    onClick={() => openFromIndex(section.id)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-transparent px-3 text-[13px] text-[rgba(232,217,184,0.76)] transition hover:border-[rgba(232,217,184,0.18)] hover:bg-[rgba(232,217,184,0.04)] hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60 lg:border-[rgba(232,217,184,0.08)]"
                  >
                    <span className="font-mono text-[11px] text-hollow-lantern/80">{section.index}</span>
                    {section.title}
                  </a>
                ))}
              </div>
            </nav>
            <p className="mt-3 hidden text-[12px] leading-relaxed text-[rgba(232,217,184,0.5)] lg:block">
              Click a section to open its readings. Raw JSON stays folded until you ask for it.
            </p>
          </aside>

          <div className="min-w-0 space-y-5">
            {!loaded && loading ? (
              <div className="space-y-4" role="status" aria-live="polite" aria-busy="true">
                <div className="rounded-xl border border-[rgba(232,217,184,0.14)] bg-[rgba(8,11,17,0.6)] p-4">
                  <div className={cn(styles.skeleton, "h-4 w-40")} />
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, index) => (
                      <div key={index} className={cn(styles.skeleton, "h-16")} />
                    ))}
                  </div>
                </div>
                {Array.from({ length: 4 }).map((_, index) => (
                  <div
                    key={index}
                    className="rounded-xl border border-[rgba(232,217,184,0.14)] bg-[rgba(8,11,17,0.5)] p-4"
                  >
                    <div className={cn(styles.skeleton, "h-5 w-2/3 max-w-xs")} />
                    <div className={cn(styles.skeleton, "mt-2 h-3 w-1/2 max-w-[220px]")} />
                  </div>
                ))}
                <p className="text-center text-[12px] text-[rgba(232,217,184,0.55)]">Reading the dashboard…</p>
              </div>
            ) : (
              <>
                {allFailed ? (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(240,168,184,0.35)] bg-[rgba(240,168,184,0.06)] px-4 py-3.5 text-[13px] leading-relaxed text-[#F6C7D2]"
                  >
                    <span>No endpoint answered. Check that the server is running, then try again.</span>
                    <button
                      type="button"
                      onClick={() => void refresh()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[rgba(240,168,184,0.4)] px-4 text-[13px] font-medium text-[#F6C7D2] transition hover:bg-[rgba(240,168,184,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0A8B8]/60"
                    >
                      <Icon name="refresh" className="h-4 w-4" />
                      Try again
                    </button>
                  </div>
                ) : null}

                <section
                  id="health"
                  aria-label="Endpoint health"
                  className="scroll-mt-24 rounded-xl border border-[rgba(232,217,184,0.14)] bg-[rgba(8,11,17,0.55)] p-4"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-xl leading-tight text-hollow-parchment">Endpoint health</h2>
                    <p className="text-[12px] text-[rgba(232,217,184,0.62)]">{healthSummary}</p>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {SOURCES.map((source) => {
                      const result = results[source.key];
                      const ok = result?.ok;
                      return (
                        <div
                          key={source.key}
                          className="flex min-w-0 items-start justify-between gap-2 rounded-lg border border-[rgba(232,217,184,0.1)] bg-[rgba(232,217,184,0.02)] px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="break-words text-[13px] font-medium text-hollow-parchment/90">{source.label}</p>
                            <p className="mt-0.5 break-all font-mono text-[11px] text-[rgba(232,217,184,0.46)]">
                              {source.path}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 font-mono text-[11px]",
                              result
                                ? ok
                                  ? "border-[rgba(56,189,248,0.35)] bg-[rgba(56,189,248,0.08)] text-[#7DD3FC]"
                                  : "border-[rgba(240,168,184,0.35)] bg-[rgba(240,168,184,0.08)] text-[#F0A8B8]"
                                : "border-[rgba(232,217,184,0.16)] text-[rgba(232,217,184,0.55)]",
                            )}
                          >
                            <span
                              className={cn("h-1.5 w-1.5 rounded-full", !result && "hollow-blink")}
                              style={{ backgroundColor: result ? (ok ? "#38BDF8" : "#F0A8B8") : "#FFB84C" }}
                              aria-hidden="true"
                            />
                            {result ? result.status || "err" : "…"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {noMatches ? (
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[rgba(232,217,184,0.24)] bg-[rgba(232,217,184,0.02)] px-6 py-10 text-center">
                    <p className="font-display text-xl text-hollow-parchment/90">No matches for “{deferredQuery.trim()}”</p>
                    <p className="max-w-md text-[13px] leading-relaxed text-[rgba(232,217,184,0.65)]">
                      Try a source name, an endpoint path, or a value that appears in one of the JSON readings.
                    </p>
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-hollow-lantern/50 px-4 text-[13px] font-medium text-hollow-lantern transition hover:bg-hollow-lantern/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
                    >
                      Clear filter
                    </button>
                  </div>
                ) : null}

                <div className="space-y-3">
                  {visibleSections.map(({ section, rawMatches }) => {
                    const expanded = searching || openIds.has(section.id);
                    const helpQueue = section.id === "help" ? helpRaw?.queue : undefined;
                    return (
                      <section
                        key={section.id}
                        id={section.id}
                        aria-label={section.title}
                        className="scroll-mt-24 overflow-hidden rounded-xl border border-[rgba(232,217,184,0.14)] bg-[rgba(8,11,17,0.45)]"
                      >
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={`panel-${section.id}`}
                          onClick={() => toggleSection(section.id)}
                          className="flex min-h-[60px] w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-[rgba(232,217,184,0.03)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-hollow-lantern/60 sm:px-4"
                        >
                          <span className="shrink-0 font-mono text-[12px] text-hollow-lantern/80">{section.index}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-display text-xl leading-tight text-hollow-parchment">
                              {section.title}
                            </span>
                            <span className="mt-0.5 block truncate text-[12px] text-[rgba(232,217,184,0.6)]">
                              {section.keys
                                .map((key) => {
                                  const summary = summaries[key];
                                  return section.keys.length > 1
                                    ? `${SOURCE_BY_KEY[key].label}: ${summary.headline}`
                                    : summary.headline;
                                })
                                .join(" · ")}
                            </span>
                          </span>
                          {searching && rawMatches > 0 ? (
                            <span className="hidden shrink-0 rounded-full border border-hollow-lantern/40 bg-hollow-lantern/10 px-2 py-0.5 font-mono text-[11px] text-hollow-lantern sm:inline-flex">
                              {rawMatches} raw {rawMatches === 1 ? "match" : "matches"}
                            </span>
                          ) : null}
                          <Icon
                            name={expanded ? "collapse" : "expand"}
                            className="h-5 w-5 shrink-0 text-[rgba(232,217,184,0.6)]"
                          />
                        </button>

                        {expanded ? (
                          <div
                            id={`panel-${section.id}`}
                            className="space-y-3 border-t border-[rgba(232,217,184,0.1)] px-3 py-3.5 sm:px-4"
                          >
                            {section.keys.map((key) => {
                              const source = SOURCE_BY_KEY[key];
                              const summary = summaries[key];
                              const result = results[key];
                              return (
                                <div key={key} className="min-w-0 space-y-2.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {summary.facts.map((fact) => (
                                      <span
                                        key={`${key}-${fact.label}`}
                                        className="inline-flex min-w-0 items-baseline gap-1.5 rounded-lg border border-[rgba(232,217,184,0.12)] bg-[rgba(232,217,184,0.03)] px-2.5 py-1.5 text-[12px]"
                                      >
                                        <span className="text-[rgba(232,217,184,0.55)]">{fact.label}</span>
                                        <span className="break-words font-medium text-hollow-parchment">{fact.value}</span>
                                      </span>
                                    ))}
                                  </div>

                                  <RawBlock
                                    title={
                                      section.keys.length > 1
                                        ? `${source.label} — full response`
                                        : `${section.title} — full response`
                                    }
                                    endpoint={source.path}
                                    result={result}
                                    query={normalizedQuery}
                                  />

                                  {section.id === "help" ? (
                                    <div className="min-w-0 overflow-hidden rounded-xl border border-[rgba(232,217,184,0.12)]">
                                      <div className="border-b border-[rgba(232,217,184,0.1)] bg-[rgba(232,217,184,0.025)] px-3 py-2.5">
                                        <p className="text-[12px] font-medium text-[rgba(232,217,184,0.78)]">
                                          Recent visitor actions · {recentHelp.length}
                                          {helpQueue
                                            ? ` · ${helpQueue.active} active, ${helpQueue.queued} queued`
                                            : ""}
                                        </p>
                                      </div>
                                      {recentHelp.length === 0 ? (
                                        <p className="px-3 py-4 text-[13px] text-[rgba(232,217,184,0.55)]">
                                          No visitor actions yet. Notes left at the altar or places in the world will appear
                                          here after their next tick.
                                        </p>
                                      ) : (
                                        <div className={cn(styles.noScrollbar, "max-w-full overflow-x-auto")}>
                                          <table className="w-full min-w-[820px] border-collapse text-left text-[12px]">
                                            <thead>
                                              <tr className="border-b border-[rgba(232,217,184,0.1)] text-[11px] uppercase tracking-[0.08em] text-[rgba(232,217,184,0.52)]">
                                                <th className="px-3 py-2 font-medium">id</th>
                                                <th className="px-3 py-2 font-medium">kind</th>
                                                <th className="px-3 py-2 font-medium">status</th>
                                                <th className="px-3 py-2 font-medium">tick</th>
                                                <th className="px-3 py-2 font-medium">target</th>
                                                <th className="px-3 py-2 font-medium">result</th>
                                                <th className="px-3 py-2 font-medium">payload</th>
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {recentHelp.map((action) => (
                                                <tr
                                                  key={action.id}
                                                  className="border-b border-[rgba(232,217,184,0.06)] align-top last:border-b-0"
                                                >
                                                  <td className="max-w-[140px] break-all px-3 py-2 font-mono text-[rgba(232,217,184,0.62)]">
                                                    {action.id}
                                                  </td>
                                                  <td className="px-3 py-2 text-hollow-parchment/85">{action.kind}</td>
                                                  <td className="px-3 py-2 text-hollow-parchment/85">{action.status}</td>
                                                  <td className="px-3 py-2 font-mono text-[rgba(232,217,184,0.58)]">
                                                    {action.created_tick}
                                                  </td>
                                                  <td className="px-3 py-2 font-mono text-[rgba(232,217,184,0.62)]">
                                                    {action.target_location}
                                                  </td>
                                                  <td className="max-w-[220px] break-words px-3 py-2 text-[rgba(232,217,184,0.74)]">
                                                    {action.result_text ?? "—"}
                                                  </td>
                                                  <td className="max-w-[280px] break-all px-3 py-2 font-mono text-[rgba(232,217,184,0.58)]">
                                                    {JSON.stringify(action.payload)}
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}

                            {section.id === "artifacts" ? (
                              <div className="min-w-0 overflow-hidden rounded-xl border border-[rgba(232,217,184,0.12)]">
                                <div className="border-b border-[rgba(232,217,184,0.1)] bg-[rgba(232,217,184,0.025)] px-3 py-2.5">
                                  <p className="text-[12px] font-medium text-[rgba(232,217,184,0.78)]">
                                    Creations · {artifacts.length}
                                  </p>
                                </div>
                                {artifacts.length === 0 ? (
                                  <p className="px-3 py-4 text-[13px] text-[rgba(232,217,184,0.55)]">
                                    No drawings, songs or other creations yet. Alder&apos;s next finished piece will be
                                    listed here with its full record in the raw JSON above.
                                  </p>
                                ) : (
                                  <div className={cn(styles.noScrollbar, "max-w-full overflow-x-auto")}>
                                    <table className="w-full min-w-[560px] border-collapse text-left text-[12px]">
                                      <thead>
                                        <tr className="border-b border-[rgba(232,217,184,0.1)] text-[11px] uppercase tracking-[0.08em] text-[rgba(232,217,184,0.52)]">
                                          <th className="px-3 py-2 font-medium">#</th>
                                          <th className="px-3 py-2 font-medium">title</th>
                                          <th className="px-3 py-2 font-medium">kind</th>
                                          <th className="px-3 py-2 font-medium">world day</th>
                                          <th className="px-3 py-2 font-medium">created</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {artifacts.map((artifact) => (
                                          <tr
                                            key={artifact.id}
                                            className="border-b border-[rgba(232,217,184,0.06)] align-top last:border-b-0"
                                          >
                                            <td className="px-3 py-2 font-mono text-[rgba(232,217,184,0.58)]">
                                              #{artifact.id}
                                            </td>
                                            <td className="break-words px-3 py-2 font-medium text-hollow-parchment/90">
                                              {artifact.title}
                                            </td>
                                            <td className="px-3 py-2 text-[rgba(232,217,184,0.72)]">{artifact.kind}</td>
                                            <td className="px-3 py-2 font-mono text-[rgba(232,217,184,0.58)]">
                                              {artifact.world_day}
                                            </td>
                                            <td className="px-3 py-2 font-mono text-[rgba(232,217,184,0.58)]">
                                              {localTime(artifact.created_at)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
