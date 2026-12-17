"use client";

import { useCallback, useEffect, useState } from "react";
import type { ArtifactKind, ArtifactRecord, DrawingContent, MusicPatchContent } from "@alders-hollow/shared";
import { fetchArtifacts } from "@/lib/api";
import {
  ARTIFACT_KIND_LABELS,
  ARTIFACT_KIND_TONES,
  errorMessage,
  formatDateTime,
  parseJsonSafe,
  truncate,
} from "@/lib/format";
import { ArtifactViewer, DrawingSvg } from "./ArtifactViewer";
import { Modal } from "./Modal";
import { Badge, EmptyBlock } from "./Ui";

interface ArtifactGalleryProps {
  reloadKey?: number;
  limit?: number;
  kinds?: ArtifactKind[];
  gridClassName?: string;
  showEmpty?: boolean;
  /** Toon het gekozen werk inline in het paneel in plaats van in een body-portal modal (voor fullscreen). */
  inline?: boolean;
}

function DrawingPreview({ artifact }: { artifact: ArtifactRecord }) {
  const parsed = parseJsonSafe<DrawingContent>(artifact.content);
  if (parsed && parsed.type === "drawing" && Array.isArray(parsed.shapes) && parsed.shapes.length > 0) {
    return <DrawingSvg data={parsed} className="h-full w-full object-cover" />;
  }
  return <PreviewGlyph label="schets" />;
}

function CodePreview({ artifact }: { artifact: ArtifactRecord }) {
  const parsed = parseJsonSafe<{ html?: string; title?: string }>(artifact.content);
  const text = truncate((parsed?.html ?? artifact.content).replace(/<[^>]+>/g, " "), 110);
  return (
    <div className="flex h-full w-full flex-col justify-center gap-1.5 rounded-lg bg-[#060a10] p-4 font-mono text-[10px] leading-relaxed text-teal-200/70">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-300/60" />
        <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern/60" />
        <span className="h-1.5 w-1.5 rounded-full bg-teal-300/60" />
        <span className="ml-1 text-[9px] uppercase tracking-[0.16em] text-white/30">terminal</span>
      </div>
      <p className="text-hollow-lantern/80">&gt; floppy.run()</p>
      <p className="break-words text-teal-100/60">{text || "geen uitvoer"}</p>
      <p className="text-white/25">_</p>
    </div>
  );
}

function MusicPreview({ artifact }: { artifact: ArtifactRecord }) {
  const parsed = parseJsonSafe<MusicPatchContent>(artifact.content);
  const notes = Array.isArray(parsed?.notes) ? parsed.notes.slice(0, 40) : [];
  return (
    <div className="flex h-full w-full flex-col justify-center gap-3 rounded-lg bg-[#0a0c18] p-4">
      <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.16em] text-violet-200/55">
        <span>{parsed?.wave ?? "sine"}</span>
        <span>{parsed?.bpm ?? "—"} bpm</span>
      </div>
      <svg viewBox="0 0 200 54" className="h-auto w-full" aria-hidden="true">
        {notes.length === 0
          ? Array.from({ length: 16 }, (_, i) => (
              <rect key={i} x={i * 12 + 2} y={22 + (i % 4) * 4} width="8" height="4" rx="2" fill="#c4b5fd" opacity="0.35" />
            ))
          : notes.map((note, index) => {
              const step = Math.max(0, Math.min(31, Math.floor(Number(note.step) || 0)));
              const y = 6 + ((Number(note.freq) || 220) % 260) / 8;
              return (
                <rect
                  key={index}
                  x={step * 6 + 1}
                  y={Math.max(3, Math.min(46, y))}
                  width={Math.max(4, Math.min(18, (Number(note.duration) || 1) * 5))}
                  height="4"
                  rx="2"
                  fill="#FFB84C"
                  opacity={0.45 + 0.5 * Math.min(1, Number(note.velocity) || 0.6)}
                />
              );
            })}
      </svg>
    </div>
  );
}

function TextPreview({ artifact }: { artifact: ArtifactRecord }) {
  const isDiary = artifact.kind === "diary";
  return (
    <div className="flex h-full w-full flex-col justify-center gap-2 rounded-lg border border-white/10 bg-[#efe4cc]/[0.06] p-4">
      <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-hollow-lantern/65">{isDiary ? "dagboek" : "kompas"}</span>
      <p className="line-clamp-4 whitespace-pre-wrap break-words font-display text-[12px] italic leading-relaxed text-hollow-parchment/75">
        {truncate(artifact.content.replace(/[{}"]/g, " "), 150) || "Nog geen woorden."}
      </p>
    </div>
  );
}

function PreviewGlyph({ label }: { label: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center rounded-lg border border-dashed border-white/10 bg-white/[0.02]">
      <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-white/35">{label}</span>
    </div>
  );
}

function ArtifactPreview({ artifact }: { artifact: ArtifactRecord }) {
  switch (artifact.kind) {
    case "drawing":
      return <DrawingPreview artifact={artifact} />;
    case "code":
      return <CodePreview artifact={artifact} />;
    case "music_patch":
      return <MusicPreview artifact={artifact} />;
    default:
      return <TextPreview artifact={artifact} />;
  }
}

export function ArtifactGallery({
  reloadKey = 0,
  limit = 8,
  kinds,
  gridClassName = "grid gap-4 sm:grid-cols-2",
  showEmpty = true,
  inline = false,
}: ArtifactGalleryProps) {
  const [items, setItems] = useState<ArtifactRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ArtifactRecord | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const wanted = kinds && kinds.length > 0 ? kinds : null;
        const responses = await Promise.all(
          wanted
            ? wanted.map((kind) => fetchArtifacts({ kind, limit: Math.max(limit, 24) }))
            : [fetchArtifacts({ limit: Math.max(limit, 24) })],
        );
        if (cancelled) return;
        const merged = responses
          .flatMap((response) => response.items)
          .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
        setItems(merged.slice(0, limit));
        setError(null);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void run();
    }, 25000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [reloadKey, kinds, limit]);

  const closeModal = useCallback(() => setSelected(null), []);

  if (loading && items.length === 0) {
    return (
      <div className={gridClassName} aria-label="Voortbrengselen worden geladen">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-56 animate-pulse rounded-2xl border border-white/10 bg-white/[0.025]" />
        ))}
      </div>
    );
  }

  if (error && items.length === 0) {
    return (
      <EmptyBlock title="Het atelier is even stil">
        De voortbrengselen konden niet worden opgehaald. {error}
      </EmptyBlock>
    );
  }

  if (items.length === 0) {
    if (!showEmpty) return null;
    return (
      <EmptyBlock title={kinds && kinds.length > 0 ? "Nog niets in deze selectie" : "Nog niets gemaakt"}>
        {kinds && kinds.length > 0
          ? "Alder heeft hier nog geen werk voor gemaakt. Kies \"Toon alles\" om alle voortbrengselen te zien."
          : "Tekeningen, code-brouwsels en klankpatches verschijnen hier zodra Alder iets heeft afgerond."}
      </EmptyBlock>
    );
  }

  const inlineViewer =
    inline && selected ? (
      <div className="mb-4 rounded-2xl border border-hollow-lantern/25 bg-[#0a1019]/90 p-3 sm:p-4" data-testid="artifact-inline-viewer">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">{ARTIFACT_KIND_LABELS[selected.kind]} · dag {selected.world_day}</p>
            <p className="mt-1 break-words font-display text-lg leading-snug text-hollow-parchment">{selected.title}</p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Sluit werk"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <ArtifactViewer artifact={selected} />
        <p className="mt-3 border-t border-white/10 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
          Gemaakt op {formatDateTime(selected.created_at)}
        </p>
      </div>
    ) : null;

  return (
    <>
      {inlineViewer}
      <div className={gridClassName}>
        {items.map((artifact) => (
          <button
            key={artifact.id}
            type="button"
            onClick={() => setSelected(artifact)}
            className="group flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0c131f]/80 text-left transition hover:-translate-y-0.5 hover:border-hollow-lantern/35 hover:shadow-[0_18px_45px_rgba(0,0,0,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/55 motion-reduce:hover:translate-y-0"
            aria-label={`Bekijk ${ARTIFACT_KIND_LABELS[artifact.kind]}: ${artifact.title}`}
          >
            <div className="relative h-36 w-full overflow-hidden border-b border-white/10 bg-[#080d15] p-2.5">
              <ArtifactPreview artifact={artifact} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone={ARTIFACT_KIND_TONES[artifact.kind]}>{ARTIFACT_KIND_LABELS[artifact.kind]}</Badge>
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/30">dag {artifact.world_day}</span>
              </div>
              <p className="mt-0.5 line-clamp-2 break-words font-display text-lg leading-snug text-hollow-parchment transition group-hover:text-hollow-lantern">
                {artifact.title}
              </p>
              <p className="font-mono text-[10px] text-white/30">{formatDateTime(artifact.created_at)}</p>
            </div>
          </button>
        ))}
      </div>

      {inline ? null : (
        <Modal
          open={selected !== null}
          onClose={closeModal}
          title={selected?.title ?? "Voortbrengsel"}
          eyebrow={selected ? `${ARTIFACT_KIND_LABELS[selected.kind]} · dag ${selected.world_day}` : undefined}
          maxWidth="max-w-3xl"
        >
          {selected ? (
            <div className="space-y-4">
              <ArtifactViewer artifact={selected} />
              <p className="border-t border-white/10 pt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
                Gemaakt op {formatDateTime(selected.created_at)} · {ARTIFACT_KIND_LABELS[selected.kind]}
              </p>
            </div>
          ) : null}
        </Modal>
      )}
    </>
  );
}
