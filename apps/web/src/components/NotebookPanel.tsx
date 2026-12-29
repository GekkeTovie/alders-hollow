"use client";

import { useCallback, useEffect, useState } from "react";
import type { MovedNote, NotebookView } from "@alders-hollow/shared";
import { ApiError, observeNotebook } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { notebookPlaceStatusText, notebookTone } from "@/lib/notebook";
import { cn } from "./Ui";

interface NotebookPanelProps {
  visitorId: string;
  worldPropsTick: number;
  variant?: "desktop" | "mobile";
  onClose?: () => void;
  className?: string;
}

function notebookErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "VALIDATION_ERROR":
        return "The notebook check is not valid.";
      case "ZONE_LOCKED":
        return "The Roost is still closed.";
      case "NOT_FOUND":
        return "Alder's notebook is not available.";
      default:
        return err.message;
    }
  }
  return errorMessage(err);
}

/** Alder's notebook HUD: reactions when a fixed prop is moved away or returned. */
export function NotebookPanel({
  visitorId,
  worldPropsTick,
  variant = "desktop",
  onClose,
  className,
}: NotebookPanelProps) {
  const [view, setView] = useState<NotebookView | null>(null);
  const [latest, setLatest] = useState<MovedNote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prefix = variant === "mobile" ? "mobile-notebook" : "notebook";

  const observe = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await observeNotebook(visitorId);
      setView(next.notebook);
      if (next.note) setLatest(next.note);
      else setLatest((current) => current ?? next.notebook.notes[0] ?? null);
    } catch (err) {
      setError(notebookErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [visitorId]);

  useEffect(() => {
    if (!visitorId) return;
    let cancelled = false;
    void observeNotebook(visitorId)
      .then((next) => {
        if (cancelled) return;
        setView(next.notebook);
        if (next.note) setLatest(next.note);
        else setLatest((current) => current ?? next.notebook.notes[0] ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(notebookErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [visitorId, worldPropsTick]);

  const notes = view?.notes ?? [];
  const places = view?.places ?? [];
  const shown = latest ?? notes[0] ?? null;

  return (
    <section
      data-testid={`${prefix}-panel`}
      aria-label="Alder's notebook"
      className={cn("world-card pointer-events-auto rounded-[18px] p-3 text-hollow-parchment", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">Notebook</p>
          <p className="text-[11px] text-white/55">
            {view ? `${view.label} · checks every ${Math.round(view.cooldown_ms / 1000)}s per item` : "Loading Alder's notebook…"}
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            data-testid={`${prefix}-close`}
            onClick={onClose}
            className="rounded-full border border-white/15 px-2 py-1 text-[10px] text-white/70"
          >
            Close
          </button>
        ) : null}
      </div>

      <p className="mt-1 text-[10px] text-white/45">
        Alder notes when something leaves its fixed place or comes back. One note per move, with a short rest.
      </p>

      {shown ? (
        <div
          data-testid={`${prefix}-latest`}
          data-kind={shown.kind}
          data-prop-id={shown.prop_id}
          className={cn("mt-2 rounded-lg border px-2 py-1.5", notebookTone(shown.kind))}
        >
          <p className="font-mono text-[9px] uppercase tracking-[0.1em] opacity-80">
            {shown.kind === "moved" ? "Alder noticed a moved item" : "Alder noticed it is back"}
          </p>
          <p data-testid={`${prefix}-latest-text`} className="text-[11px] leading-snug">
            {shown.text}
          </p>
        </div>
      ) : (
        <p
          data-testid={`${prefix}-empty`}
          className="mt-2 rounded-lg border border-dashed border-white/15 px-2 py-1.5 text-[10px] text-white/45"
        >
          No notes yet. Move an item away from its fixed place and Alder will note it.
        </p>
      )}

      <div className="mt-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Fixed places</p>
        <ul className="mt-1 space-y-1" data-testid={`${prefix}-places`}>
          {places.map((place) => (
            <li
              key={place.prop_id}
              data-testid={`${prefix}-place-${place.slug}`}
              data-status={place.status}
              data-x={place.x}
              data-z={place.z}
              data-home-x={place.home_x}
              data-home-z={place.home_z}
              data-note-count={place.note_count}
              className="rounded-lg border border-white/8 bg-black/15 px-2 py-1.5 text-[10px]"
            >
              <p className="flex items-center justify-between gap-2">
                <span className="font-medium text-white/85">{place.label}</span>
                <span className="font-mono text-[8px] uppercase tracking-[0.08em] text-white/45">{place.status}</span>
              </p>
              <p className="mt-0.5 text-white/50">
                Now ({place.x}, {place.z}) · fixed ({place.home_x}, {place.home_z}) · {notebookPlaceStatusText(place)}
              </p>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-2">
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Notes</p>
          <button
            type="button"
            data-testid={`${prefix}-check`}
            disabled={busy}
            onClick={() => void observe()}
            className="rounded-md border border-white/15 px-1.5 py-0.5 text-[9px] text-white/75 disabled:opacity-40"
          >
            {busy ? "Checking…" : "Check again"}
          </button>
        </div>
        <ul
          className="mt-1 max-h-[120px] space-y-1 overflow-y-auto pr-0.5 text-[10px]"
          data-testid={`${prefix}-notes`}
        >
          {notes.map((note) => (
            <li
              key={note.id}
              data-testid={`${prefix}-note`}
              data-kind={note.kind}
              data-prop-id={note.prop_id}
              className="rounded-lg border border-white/8 bg-black/15 px-2 py-1"
            >
              <p className="text-white/75">{note.text}</p>
              <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-white/35">
                {note.created_by} · {note.created_at.slice(11, 19)} UTC
              </p>
            </li>
          ))}
          {view && notes.length === 0 ? (
            <li className="rounded-lg border border-dashed border-white/15 px-2 py-1.5 text-center text-white/45">
              No notes yet.
            </li>
          ) : null}
        </ul>
      </div>

      {error ? (
        <p
          role="alert"
          data-testid={`${prefix}-error`}
          className="mt-2 rounded-lg border border-rose-300/25 bg-rose-300/10 px-2 py-1 text-[11px] text-rose-100/90"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}
