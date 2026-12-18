"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ArtifactRecord, HelpActionRecord } from "@alders-hollow/shared";
import { AdminScopeVisual, LivePill, ObservatoryHero } from "@/components/PageVisuals";
import { Icon } from "@/components/Icon";
import { CONTAINER, SectionHeading as UiSectionHeading, cn } from "@/components/Ui";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

const SOURCES = [
  { key: "now", label: "Now snapshot", path: "/api/v1/now" },
  { key: "help", label: "Visitor actions", path: "/api/v1/help/actions" },
  { key: "maker", label: "Maker requests", path: "/api/v1/maker/requests" },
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
] as const;

type SourceKey = (typeof SOURCES)[number]["key"];

interface RawResult {
  ok: boolean;
  status: number;
  data: unknown;
  fetchedAt: string;
}

type Results = Partial<Record<SourceKey, RawResult>>;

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
      // Not JSON: show the raw text as the server sent it.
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

function pretty(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function localTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", { hour12: false });
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-white/50 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern"
    >
      <Icon name={copied ? "check" : "log"} className="h-3 w-3" />
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function RawBlock({ title, endpoint, result }: { title: string; endpoint: string; result: RawResult | undefined }) {
  const text = result ? pretty(result.data) : "Loading…";
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-[#060a11]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5 sm:px-4">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">{title}</p>
          <p className="break-all font-mono text-[10px] text-white/25">{endpoint}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {result ? (
            <span
              className={
                result.ok
                  ? "shrink-0 rounded-full border border-teal-300/25 bg-teal-300/10 px-2 py-0.5 font-mono text-[10px] text-teal-200"
                  : "shrink-0 rounded-full border border-rose-300/25 bg-rose-300/10 px-2 py-0.5 font-mono text-[10px] text-rose-200"
              }
            >
              {result.status || "error"} · {localTime(result.fetchedAt)}
            </span>
          ) : (
            <span className="shrink-0 font-mono text-[10px] text-white/30">loading…</span>
          )}
          {result ? <CopyButton text={text} /> : null}
        </div>
      </div>
      <pre className="max-h-[480px] max-w-full overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[11px] leading-relaxed text-teal-100/75 sm:p-4">
        <code>{text}</code>
      </pre>
    </div>
  );
}

function SectionHeading({ index, title, note }: { index: string; title: string; note: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-white/10 pb-2">
      <h2 className="flex items-baseline gap-2.5 font-display text-2xl leading-tight text-hollow-parchment">
        <span className="font-mono text-[11px] tracking-widest text-hollow-lantern/70">{index}</span>
        {title}
      </h2>
      <span className="break-all font-mono text-[10px] uppercase tracking-[0.16em] text-white/30">{note}</span>
    </div>
  );
}

const SECTION_LINKS = [
  { href: "#now", label: "Now" },
  { href: "#help", label: "Visitor actions" },
  { href: "#brain", label: "Brain" },
  { href: "#memories", label: "Memories" },
  { href: "#artifacts", label: "Creations" },
  { href: "#facts", label: "Facts" },
  { href: "#feed", label: "Feed" },
  { href: "#maker", label: "Maker" },
  { href: "#live", label: "Live systems" },
];

export default function AdminPage() {
  const [results, setResults] = useState<Results>({});
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const busyRef = useRef(false);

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

  const memoriesRaw = results.memories?.data as { long?: unknown[]; archived_count?: number } | undefined;
  const memoriesCount = Array.isArray(memoriesRaw?.long) ? memoriesRaw.long.length : null;

  const loaded = Object.keys(results).length > 0;
  const allFailed = loaded && SOURCES.every((source) => results[source.key] && !results[source.key]?.ok);
  const okCount = SOURCES.filter((source) => results[source.key]?.ok).length;

  return (
    <div className="pb-24">
      <ObservatoryHero
        eyebrow="Admin · backend view"
        title="Raw data"
        lead="Full, unedited responses from the public API: now snapshot, visitor actions, brain, memories, creations, facts, feed, brain MRI, inventory, wants and bounties. No separate login — this is the same public data, just without the game UI around it."
        visual={<AdminScopeVisual okCount={okCount} total={SOURCES.length} />}
        accent="#38BDF8"
        meta={
          <>
            <LivePill
              label={loading ? "fetching…" : lastUpdated ? `last fetched ${localTime(lastUpdated)}` : "first fetch…"}
              color={allFailed ? "#F0A8B8" : loading ? "#FFB84C" : "#38BDF8"}
            />
            <span>Refreshes every 15 s</span>
            <Link href="/" className="btn-ghost !px-3 !py-1.5 !text-xs">
              Back to the world
            </Link>
            <button type="button" onClick={() => void refresh()} disabled={loading} className="btn-primary !px-3 !py-1.5 !text-xs">
              <Icon name="refresh" className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              {loading ? "Refreshing…" : "Refresh now"}
            </button>
          </>
        }
      />

      <div className={cn(CONTAINER, "max-w-6xl space-y-8 pt-8")}>
        <section aria-label="Endpoint health" className="hollow-reveal space-y-3">
          <UiSectionHeading
            index="00"
            title="Endpoint health"
            note={`${okCount}/${SOURCES.length} answering`}
            action={allFailed ? <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-rose-200">no endpoint answered</span> : undefined}
          />
          {allFailed ? (
            <p role="alert" className="rounded-2xl border border-rose-300/25 bg-rose-300/[0.06] px-4 py-3 text-xs leading-relaxed text-rose-100/85">
              No endpoint answered. Check that the server is running and try again.
            </p>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SOURCES.map((source) => {
              const result = results[source.key];
              const ok = result?.ok;
              return (
                <div
                  key={source.key}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium text-hollow-parchment/85">{source.label}</p>
                    <p className="truncate font-mono text-[9px] text-white/30">{source.path}</p>
                  </div>
                  <span
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[9px]"
                    style={
                      result
                        ? ok
                          ? { borderColor: "rgba(56,189,248,0.35)", color: "#7DD3FC", backgroundColor: "rgba(56,189,248,0.08)" }
                          : { borderColor: "rgba(240,168,184,0.35)", color: "#F0A8B8", backgroundColor: "rgba(240,168,184,0.08)" }
                        : { borderColor: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.4)" }
                    }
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

        <nav aria-label="Sections" className="flex flex-wrap gap-1.5">
          {SECTION_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-full border border-white/10 bg-white/[0.025] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-white/50 transition hover:border-hollow-lantern/40 hover:text-hollow-lantern"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="space-y-10">
          <section id="now" aria-label="Now snapshot" className="scroll-mt-24 space-y-3">
            <SectionHeading index="01" title="Now snapshot" note="/api/v1/now" />
            <RawBlock title="NowResponse — full" endpoint="/api/v1/now" result={results.now} />
          </section>

          <section id="help" aria-label="Visitor actions" className="scroll-mt-24 space-y-3">
            <SectionHeading
              index="02"
              title="Visitor actions"
              note={
                helpRaw?.queue
                  ? `${helpRaw.queue.active} active · ${helpRaw.queue.queued} queued (max ${helpRaw.queue.limit})${helpRaw.sleeping ? " · Alder is asleep" : ""}`
                  : "/api/v1/help/actions"
              }
            />
            <RawBlock title="HelpActionsResponse — full" endpoint="/api/v1/help/actions" result={results.help} />
            <div className="min-w-0 overflow-hidden rounded-xl border border-white/10">
              <div className="border-b border-white/10 bg-white/[0.025] px-3 py-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/40">
                  Recent visitor actions · {recentHelp.length}
                </p>
              </div>
              {recentHelp.length === 0 ? (
                <p className="px-3 py-4 text-xs text-white/40">No visitor actions yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-white/10 font-mono text-[10px] uppercase tracking-[0.1em] text-white/35">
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
                        <tr key={action.id} className="border-b border-white/5 align-top last:border-b-0">
                          <td className="max-w-[140px] break-all px-3 py-2 font-mono text-white/55">{action.id}</td>
                          <td className="px-3 py-2 text-hollow-parchment/80">{action.kind}</td>
                          <td className="px-3 py-2 text-hollow-parchment/80">{action.status}</td>
                          <td className="px-3 py-2 font-mono text-white/45">{action.created_tick}</td>
                          <td className="px-3 py-2 font-mono text-white/55">{action.target_location}</td>
                          <td className="max-w-[220px] break-words px-3 py-2 text-white/60">{action.result_text ?? "—"}</td>
                          <td className="max-w-[280px] break-all px-3 py-2 font-mono text-white/45">{JSON.stringify(action.payload)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section id="brain" aria-label="Brain and character" className="scroll-mt-24 space-y-3">
            <SectionHeading index="03" title="Brain & character" note="/api/v1/mind" />
            <RawBlock title="MindResponse — full" endpoint="/api/v1/mind" result={results.mind} />
          </section>

          <section id="memories" aria-label="Memories" className="scroll-mt-24 space-y-3">
            <SectionHeading
              index="04"
              title="Memories"
              note={
                memoriesCount !== null
                  ? `${memoriesCount} active · ${memoriesRaw?.archived_count ?? "?"} archived`
                  : "/api/v1/memories"
              }
            />
            <RawBlock title="MemoriesResponse — full" endpoint="/api/v1/memories" result={results.memories} />
          </section>

          <section id="artifacts" aria-label="Drawings and creations" className="scroll-mt-24 space-y-3">
            <SectionHeading
              index="05"
              title="Drawings & creations"
              note={artifacts.length > 0 ? `${artifacts.length} items` : "/api/v1/artifacts"}
            />
            <RawBlock title="ArtifactsResponse — full" endpoint="/api/v1/artifacts?limit=100" result={results.artifacts} />
            {artifacts.length > 0 ? (
              <div className="space-y-2">
                {artifacts.map((artifact) => (
                  <details key={artifact.id} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.02]">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-xs text-hollow-parchment/80 marker:text-hollow-lantern/70">
                      <span className="font-mono text-[10px] text-white/35">#{artifact.id}</span>
                      <span className="min-w-0 break-words font-medium">{artifact.title}</span>
                      <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-white/35">
                        {artifact.kind} · day {artifact.world_day} · {localTime(artifact.created_at)}
                      </span>
                    </summary>
                    <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words border-t border-white/10 p-3 font-mono text-[11px] leading-relaxed text-teal-100/70">
                      <code>{JSON.stringify(artifact, null, 2)}</code>
                    </pre>
                  </details>
                ))}
              </div>
            ) : null}
          </section>

          <section id="facts" aria-label="Facts and character" className="scroll-mt-24 space-y-3">
            <SectionHeading index="06" title="Facts & character" note="/api/v1/facts · /api/v1/who" />
            <RawBlock title="FactsResponse — full" endpoint="/api/v1/facts" result={results.facts} />
            <RawBlock title="WhoResponse — full" endpoint="/api/v1/who" result={results.who} />
          </section>

          <section id="feed" aria-label="Feed" className="scroll-mt-24 space-y-3">
            <SectionHeading index="07" title="Feed" note="/api/v1/feed?limit=50" />
            <RawBlock title="FeedResponse — full" endpoint="/api/v1/feed?limit=50" result={results.feed} />
          </section>

          <section id="maker" aria-label="Maker requests" className="scroll-mt-24 space-y-3">
            <SectionHeading index="08" title="Maker requests" note="/api/v1/maker/requests" />
            <RawBlock title="MakerRequestsResponse — full" endpoint="/api/v1/maker/requests" result={results.maker} />
          </section>

          <section id="live" aria-label="Live systems" className="scroll-mt-24 space-y-3">
            <SectionHeading index="09" title="Live systems" note="/api/v1/brain/mri · /inventory · /wants · /bounties" />
            <RawBlock title="BrainMriResponse — full" endpoint="/api/v1/brain/mri" result={results.mri} />
            <RawBlock title="InventoryResponse — full" endpoint="/api/v1/inventory" result={results.inventory} />
            <RawBlock title="WantsResponse — full" endpoint="/api/v1/wants" result={results.wants} />
            <RawBlock title="BountiesResponse — full" endpoint="/api/v1/bounties" result={results.bounties} />
          </section>
        </div>
      </div>
    </div>
  );
}
