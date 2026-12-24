"use client";

import { useMemo, useState } from "react";
import type { ArtifactKind, ArtifactRecord } from "@alders-hollow/shared";
import { formatDateTime } from "@/lib/format";
import { ArtifactGallery } from "./ArtifactGallery";
import { Icon } from "./Icon";
import { Badge, CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, Panel, SectionHeading, cn } from "./Ui";

export interface DagboekData {
  diary: ArtifactRecord[];
  compass: ArtifactRecord[];
}

export interface DagboekView {
  diary: ArtifactRecord[];
  compass: ArtifactRecord[];
  latestDiary: ArtifactRecord | null;
  diaryArchive: ArtifactRecord[];
}

/** Newest first: ISO timestamp, then id as a stable tie-breaker. */
export function sortArtifactsNewest(items: ArtifactRecord[]): ArtifactRecord[] {
  return items
    .slice()
    .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0) || b.id - a.id);
}

/** Diary and compass rows are usually plain text, but older rows may wrap it in JSON. */
export function artifactText(content: string): string {
  const raw = (content ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        if (typeof record.text === "string") return record.text.trim();
        if (typeof record.content === "string") return record.content.trim();
      }
    } catch {
      // Not JSON: show the raw text below.
    }
  }
  return raw;
}

export function buildDagboekView(data: DagboekData | null): DagboekView {
  const diary = sortArtifactsNewest(data?.diary ?? []);
  const compass = sortArtifactsNewest(data?.compass ?? []);
  return {
    diary,
    compass,
    latestDiary: diary[0] ?? null,
    diaryArchive: diary.slice(1),
  };
}

type GalleryTab = "all" | "drawing" | "music_patch" | "code";

const GALLERY_TABS: Array<{ id: GalleryTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "drawing", label: "Drawings" },
  { id: "music_patch", label: "Music" },
  { id: "code", label: "Code" },
];

// Stable arrays keep ArtifactGallery's effect from re-fetching on every render.
const GALLERY_KINDS: Record<GalleryTab, ArtifactKind[]> = {
  all: ["drawing", "music_patch", "code"],
  drawing: ["drawing"],
  music_patch: ["music_patch"],
  code: ["code"],
};

function RefreshButton({ onRefresh, label }: { onRefresh: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onRefresh}
      className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[rgba(232,217,184,0.22)] bg-[rgba(232,217,184,0.04)] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
    >
      <Icon name="refresh" className="h-4 w-4" />
      {label}
    </button>
  );
}

function TextPage({ artifact }: { artifact: ArtifactRecord }) {
  const text = artifactText(artifact.content);
  return (
    <div className="relative rounded-xl border border-white/10 bg-[#0a1019] px-5 py-6 sm:px-7 sm:py-8">
      <span
        className="absolute left-4 top-3 font-display text-4xl leading-none text-hollow-lantern/25"
        aria-hidden="true"
      >
        &ldquo;
      </span>
      <p className="whitespace-pre-wrap break-words font-display text-[17px] leading-relaxed text-hollow-parchment/90 sm:text-lg">
        {text || "This page is still blank."}
      </p>
    </div>
  );
}

function LatestDiary({ artifact }: { artifact: ArtifactRecord | null }) {
  if (!artifact) {
    return (
      <EmptyBlock title="No diary page yet">
        Alder writes his first page after a full sleep cycle. It will appear here as soon as he wakes.
      </EmptyBlock>
    );
  }
  return (
    <article data-testid="dagboek-latest" className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="amber">
          <Icon name="book" className="h-3 w-3" />
          Diary
        </Badge>
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.58)]">
          Day {artifact.world_day} · {formatDateTime(artifact.created_at)}
        </span>
      </div>
      <h3 className="mt-3 break-words font-display text-2xl leading-tight text-hollow-parchment sm:text-3xl">
        {artifact.title}
      </h3>
      <div className="mt-4">
        <TextPage artifact={artifact} />
      </div>
    </article>
  );
}

function LatestCompass({ artifact }: { artifact: ArtifactRecord | null }) {
  if (!artifact) {
    return (
      <EmptyBlock title="No compass question yet">
        After each sleep, Alder rewrites the open question he carries into the next night.
      </EmptyBlock>
    );
  }
  const question = artifactText(artifact.content);
  return (
    <article data-testid="dagboek-compass" className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="teal">
          <Icon name="star" className="h-3 w-3" />
          Compass
        </Badge>
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.58)]">
          Day {artifact.world_day}
        </span>
      </div>
      <p className="mt-4 whitespace-pre-wrap break-words font-display text-2xl leading-snug text-hollow-parchment sm:text-[1.7rem]">
        {question || "What will tomorrow ask?"}
      </p>
      <p className="mt-auto pt-5 text-[13px] leading-relaxed text-[rgba(232,217,184,0.68)]">
        One open question, kept in his own words. Alder turns it over while he sleeps and writes a new one when the
        night is done.
      </p>
      <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[rgba(232,217,184,0.4)]">
        Written {formatDateTime(artifact.created_at)}
      </p>
    </article>
  );
}

function DiaryArchive({ items }: { items: ArtifactRecord[] }) {
  if (items.length === 0) {
    return (
      <EmptyBlock title="Only one night on the shelf">
        Older diary pages collect here after the next sleep cycles.
      </EmptyBlock>
    );
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {items.map((artifact) => {
        const text = artifactText(artifact.content);
        return (
          <article key={artifact.id} className="panel min-w-0 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-lantern/80">
                <Icon name="book" className="h-3.5 w-3.5" />
                Day {artifact.world_day}
              </span>
              <span className="font-mono text-[10px] text-[rgba(232,217,184,0.46)]">
                {formatDateTime(artifact.created_at)}
              </span>
            </div>
            <h3 className="mt-2.5 break-words font-display text-xl leading-snug text-hollow-parchment">
              {artifact.title}
            </h3>
            <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[rgba(232,217,184,0.74)]">
              {text || "This page is still blank."}
            </p>
          </article>
        );
      })}
    </div>
  );
}

function CompassHistory({ items }: { items: ArtifactRecord[] }) {
  if (items.length === 0) {
    return (
      <EmptyBlock title="No questions on the way yet">
        Alder&apos;s compass starts after his first sleep consolidation.
      </EmptyBlock>
    );
  }
  return (
    <Panel className="min-w-0 overflow-hidden p-0">
      <ol className="divide-y divide-[rgba(232,217,184,0.11)]">
        {items.map((artifact, index) => (
          <li key={artifact.id} className="flex min-w-0 items-start gap-4 px-4 py-4 sm:px-5">
            <span
              className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hollow-lantern/25 bg-hollow-lantern/5 font-mono text-[11px] text-hollow-lantern"
              aria-hidden="true"
            >
              {String(index + 1).padStart(2, "0")}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.5)]">
                <span>Day {artifact.world_day}</span>
                <span>{formatDateTime(artifact.created_at)}</span>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap break-words font-display text-lg leading-snug text-hollow-parchment/90">
                {artifactText(artifact.content) || "An open question."}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function DagboekView({
  data,
  loading,
  error,
  refresh,
  lastUpdated,
}: {
  data: DagboekData | null;
  loading?: boolean;
  error: string | null;
  refresh: () => void;
  lastUpdated: number | null;
}) {
  const view = useMemo(() => buildDagboekView(data), [data]);
  const [tab, setTab] = useState<GalleryTab>("all");

  return (
    <div className="pb-24">
      <header className="relative overflow-hidden border-b border-[rgba(232,217,184,0.18)]">
        <div className="pointer-events-none absolute inset-0 hollow-grid opacity-25" aria-hidden="true" />
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(255,184,76,0.55)] to-transparent"
          aria-hidden="true"
        />
        <div className={cn(CONTAINER, "relative pb-8 pt-8 sm:pb-10 sm:pt-11")}>
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0 max-w-3xl">
              <p className="flex items-center gap-3 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-hollow-lantern">
                <span className="inline-block h-px w-6 bg-hollow-lantern/70" aria-hidden="true" />
                Dagboek · The quiet shelf of The Roost
              </p>
              <h1 className="mt-3 text-balance font-display text-4xl leading-[1.05] tracking-[-0.015em] text-hollow-parchment sm:text-5xl lg:text-[3.25rem]">
                Alder&apos;s diary &amp; compass
              </h1>
              <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[rgba(232,217,184,0.76)] sm:text-base">
                Every sleep cycle Alder writes a page of his diary and turns his compass to one open question. These
                are those pages, the questions he carries, and the drawings, sound patches and small programs he makes
                between them.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lastUpdated ? (
                <span className="font-mono text-[11px] text-[rgba(232,217,184,0.56)]">
                  Updated {new Date(lastUpdated).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                </span>
              ) : null}
              <RefreshButton onRefresh={refresh} label="Refresh" />
            </div>
          </div>
        </div>
      </header>

      <div className={cn(CONTAINER, "max-w-6xl space-y-10 pt-7 sm:pt-9")}>
        {error && data ? (
          <p role="alert" className="rounded-lg border border-[#E0895B]/45 bg-[#E0895B]/10 px-3 py-2 text-[12px] text-[#F6D3BE]">
            Live signal interrupted: {error}. Showing the last reading.
          </p>
        ) : null}

        {!data ? (
          error ? (
            <ErrorBlock message={`The diary and compass could not be read. ${error}`} onRetry={refresh} />
          ) : (
            <LoadingBlock label="Reading Alder's diary and compass…" />
          )
        ) : (
          <>
            <section aria-label="Latest night" className="min-w-0">
              <SectionHeading index="01" title="The latest night" note="diary & compass" />
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)]">
                <Panel className="min-w-0 p-5 sm:p-6">
                  <LatestDiary artifact={view.latestDiary} />
                </Panel>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <LatestCompass artifact={view.compass[0] ?? null} />
                </Panel>
              </div>
            </section>

            <section aria-label="Diary pages" className="min-w-0">
              <SectionHeading
                index="02"
                title="Diary pages"
                note={`${view.diary.length} ${view.diary.length === 1 ? "page" : "pages"}`}
              />
              <DiaryArchive items={view.diaryArchive} />
            </section>

            <section aria-label="Compass questions" className="min-w-0">
              <SectionHeading
                index="03"
                title="Questions on the way"
                note={`${view.compass.length} ${view.compass.length === 1 ? "question" : "questions"}`}
              />
              <CompassHistory items={view.compass} />
            </section>

            <section aria-label="Creations" className="min-w-0">
              <SectionHeading index="04" title="Made in the Hollow" note="drawings, music & code" />
              <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter creations">
                {GALLERY_TABS.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(item.id)}
                      className={cn(
                        "inline-flex min-h-[44px] items-center rounded-full border px-4 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60",
                        active
                          ? "border-hollow-lantern/55 bg-[rgba(255,184,76,0.12)] text-hollow-lantern"
                          : "border-[rgba(232,217,184,0.18)] text-[rgba(232,217,184,0.72)] hover:border-[rgba(232,217,184,0.38)] hover:text-hollow-parchment",
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <ArtifactGallery
                kinds={GALLERY_KINDS[tab]}
                limit={24}
                gridClassName="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
