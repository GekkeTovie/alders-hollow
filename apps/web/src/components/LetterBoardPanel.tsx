"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { LetterBoardResponse, LetterBoardView } from "@alders-hollow/shared";
import { ApiError, fetchLetterBoard, postLetterBoardLetter } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { cn } from "./Ui";

interface LetterBoardPanelProps {
  visitorId: string;
  worldPropsTick: number;
  variant?: "desktop" | "mobile";
  onClose?: () => void;
  className?: string;
}

function boardErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "BOARD_FULL":
        return "The letter board is full. Wait until a letter is cleared.";
      case "RATE_LIMITED": {
        const wait = err.retryAfterSeconds ? ` Try again in ${err.retryAfterSeconds} s.` : "";
        return `You left enough letters for now.${wait}`;
      }
      case "ZONE_LOCKED":
        return "The letter board is still closed.";
      case "VALIDATION_ERROR":
        return "Keep the letter short and plain.";
      default:
        return err.message;
    }
  }
  return errorMessage(err);
}

/** Roost letter board: read the queue and leave one short letter. */
export function LetterBoardPanel({
  visitorId,
  worldPropsTick,
  variant = "desktop",
  onClose,
  className,
}: LetterBoardPanelProps) {
  const [view, setView] = useState<LetterBoardView | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prefix = variant === "mobile" ? "mobile-letter" : "letter";

  useEffect(() => {
    if (!visitorId) return;
    let cancelled = false;
    void fetchLetterBoard(visitorId)
      .then((next: LetterBoardResponse) => {
        if (cancelled) return;
        setView(next.board);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(boardErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [visitorId, worldPropsTick]);

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (busy) return;
      const letter = text.trim();
      if (!letter) {
        setNote(null);
        setError("Write a short letter first.");
        return;
      }
      if (view && view.remaining <= 0) {
        setNote(null);
        setError("The letter board is full. Wait until a letter is cleared.");
        return;
      }
      if (view?.visitor && view.visitor.remaining <= 0) {
        const wait = view.visitor.retry_after_sec > 0 ? ` Try again in ${view.visitor.retry_after_sec} s.` : "";
        setNote(null);
        setError(`You left enough letters for now.${wait}`);
        return;
      }
      setBusy(true);
      setNote(null);
      setError(null);
      try {
        const next = await postLetterBoardLetter(visitorId, letter);
        setView(next.board);
        setText("");
        setNote("Letter left on the board.");
      } catch (err) {
        setError(boardErrorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [busy, text, view, visitorId],
  );

  const maxLength = view?.max_length ?? 140;
  const letters = view?.letters ?? [];
  const readLetters = view?.read_letters ?? [];

  return (
    <section
      data-testid={`${prefix}-panel`}
      aria-label="Letter board"
      className={cn("world-card pointer-events-auto rounded-[18px] p-3 text-hollow-parchment", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">Letter board</p>
          <p className="text-[11px] text-white/55">
            {view ? `${view.count}/${view.capacity} letters · ${view.remaining} spots left` : "Loading the board…"}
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

      {view?.visitor ? (
        <p data-testid={`${prefix}-quota`} className="mt-1 text-[10px] text-white/45">
          You can leave {view.visitor.remaining} more of {view.rate_limit.max} per {Math.round(view.rate_limit.window_sec / 60)} min
        </p>
      ) : null}

      <ul className="mt-2 max-h-[96px] space-y-1 overflow-y-auto pr-0.5 text-[11px]" data-testid={`${prefix}-letters`}>
        {letters.slice(-4).map((letter) => (
          <li key={letter.id} className="rounded-lg border border-white/8 bg-black/20 px-2 py-1">
            <p className="text-hollow-parchment">{letter.text}</p>
            <p className="text-[9px] text-white/45">
              {letter.visitor_id}
              {letter.priority > 0 ? ` · priority ${letter.priority}` : ""}
            </p>
          </li>
        ))}
        {view && letters.length === 0 ? (
          <li className="rounded-lg border border-dashed border-white/15 px-2 py-1.5 text-center text-[10px] text-white/45">
            No letters yet. Leave the first one.
          </li>
        ) : null}
      </ul>

      <div className="mt-2">
        <p data-testid={`${prefix}-read-count`} className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">
          Read by Alder: {view?.read_count ?? 0}
        </p>
        <ul className="mt-1 max-h-[64px] space-y-1 overflow-y-auto pr-0.5 text-[10px]" data-testid={`${prefix}-read-letters`}>
          {readLetters.slice(-3).reverse().map((letter) => (
            <li key={letter.id} className="rounded-lg border border-white/8 bg-black/15 px-2 py-1">
              <p className="text-white/70">{letter.text}</p>
              <p className="text-[9px] text-white/40">
                {letter.visitor_id} · read by {letter.read_by}
              </p>
            </li>
          ))}
          {view && readLetters.length === 0 ? (
            <li className="text-white/35">No letters read yet.</li>
          ) : null}
        </ul>
      </div>

      <form className="mt-2 space-y-1.5" onSubmit={(event) => void submit(event)}>
        <textarea
          data-testid={`${prefix}-input`}
          aria-label="Your short letter"
          value={text}
          maxLength={maxLength}
          rows={2}
          onChange={(event) => setText(event.target.value)}
          placeholder="Leave a short letter for Alder…"
          className="w-full resize-none rounded-xl border border-white/10 bg-black/25 px-2 py-1.5 text-[11px] text-hollow-parchment placeholder:text-white/35 focus:border-hollow-lantern/50 focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] text-white/40">
            {text.trim().length}/{maxLength}
          </span>
          <button
            type="submit"
            data-testid={`${prefix}-submit`}
            disabled={busy || !text.trim()}
            className="rounded-full border border-hollow-lantern/50 bg-hollow-lantern/15 px-2.5 py-1 text-[10px] font-semibold text-hollow-lantern disabled:opacity-40"
          >
            {busy ? "Leaving…" : "Leave letter"}
          </button>
        </div>
      </form>

      {note ? (
        <p role="status" data-testid={`${prefix}-note`} className="mt-2 rounded-lg border border-emerald-300/25 bg-emerald-300/10 px-2 py-1 text-[11px] text-emerald-100/90">
          {note}
        </p>
      ) : null}
      {error ? (
        <p role="alert" data-testid={`${prefix}-error`} className="mt-2 rounded-lg border border-rose-300/25 bg-rose-300/10 px-2 py-1 text-[11px] text-rose-100/90">
          {error}
        </p>
      ) : null}
    </section>
  );
}
