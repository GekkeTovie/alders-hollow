"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { HelpActionsResponse } from "@alders-hollow/shared";
import { ApiError, createHelpAction, fetchHelpActions } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import {
  VISITOR_PLACES,
  buildVisitorHelpRequest,
  visitorHelpErrorText,
  type VisitorChoice,
} from "@/lib/visitorPlaces";
import { cn } from "./Ui";

function makeKey(placeId: string): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `place-${placeId}-${random}`.replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 96);
}

/**
 * One consistent visitor interaction pattern for every place.
 * Pick a small favour, send it to Alder's help queue, and see what it does for him.
 */
export function VisitorPlaceAction({
  placeId,
  onSubmitted,
  className,
}: {
  placeId: string;
  onSubmitted?: () => void;
  className?: string;
}) {
  const def = VISITOR_PLACES[placeId];
  const radioName = useId();
  const noteId = useId();
  const [choiceId, setChoiceId] = useState(def?.choices[0]?.id ?? "");
  const [extraNote, setExtraNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<VisitorChoice | null>(null);
  const [help, setHelp] = useState<HelpActionsResponse | null>(null);
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const [clock, setClock] = useState(() => Date.now());
  const keyRef = useRef(makeKey(placeId));
  const mountedRef = useRef(true);
  const doneRef = useRef<HTMLDivElement | null>(null);

  const loadHelp = useCallback(async () => {
    try {
      const response = await fetchHelpActions();
      if (!mountedRef.current) return;
      setHelp(response);
      setFetchedAt(Date.now());
    } catch {
      // The favour still submits; only the effect preview and cooldown stay hidden.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadHelp();
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    const helpTimer = window.setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) void loadHelp();
    }, 20000);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      window.clearInterval(helpTimer);
    };
  }, [loadHelp]);

  // Reset when the panel switches to another place.
  useEffect(() => {
    setChoiceId(def?.choices[0]?.id ?? "");
    setExtraNote("");
    setError(null);
    setDone(null);
    keyRef.current = makeKey(placeId);
  }, [placeId, def]);

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  if (!def) return null;

  const choice = def.choices.find((entry) => entry.id === choiceId) ?? def.choices[0];
  const option = help?.actions.find((entry) => entry.kind === def.kind) ?? null;
  const elapsedSec = Math.max(0, Math.floor((clock - fetchedAt) / 1000));
  const remaining = option ? Math.max(0, option.cooldown_remaining_sec - elapsedSec) : 0;
  const queueFull = help ? help.queue.active + help.queue.queued >= help.queue.limit : false;
  const blocked = remaining > 0 || queueFull;
  const canSubmit = Boolean(choice) && !submitting && !blocked;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || !choice) return;
    setError(null);
    const request = buildVisitorHelpRequest(placeId, choice.id, extraNote);
    if (!request.ok) {
      setError(request.error);
      return;
    }
    setSubmitting(true);
    try {
      await createHelpAction({
        kind: request.kind,
        payload: request.payload,
        idempotency_key: keyRef.current,
        visitor_id: "visitor",
      });
      keyRef.current = makeKey(placeId);
      setDone(choice);
      setExtraNote("");
      await loadHelp();
      onSubmitted?.();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(visitorHelpErrorText(err.code, err.retryAfterSeconds, err.message));
        if (err.status === 409 || err.status === 400) void loadHelp();
      } else {
        setError(errorMessage(err));
      }
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  if (done) {
    const statusLine = help?.sleeping
      ? "Alder is asleep now. He picks this up when dusk falls."
      : "Queued for Alder. He picks this up on his next free moment.";
    return (
      <div
        ref={doneRef}
        tabIndex={-1}
        role="status"
        data-testid={`visitor-done-${placeId}`}
        className={cn(
          "rounded-xl border border-hollow-lantern/35 bg-hollow-lantern/[0.07] p-3 outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60",
          className,
        )}
      >
        <p className="flex items-center gap-2 font-display text-[15px] leading-snug text-hollow-parchment">
          <span aria-hidden="true" className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-hollow-lantern" />
          {def.doneTitle}
        </p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-white/70">{def.doneBody(done)}</p>
        {option ? (
          <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-full border border-teal-300/25 bg-teal-300/[0.06] px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-teal-100/85">
            For Alder: {option.effect_summary}
          </p>
        ) : null}
        <p className="mt-2 text-[11px] leading-relaxed text-cyan-100/70">{statusLine}</p>
        <button
          type="button"
          data-testid={`visitor-again-${placeId}`}
          onClick={() => {
            setDone(null);
            setError(null);
          }}
          className="btn-ghost mt-3 min-h-[44px] !px-3 !py-1.5 !text-[11px] sm:min-h-[36px]"
        >
          Do something else here
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid={`visitor-place-${placeId}`}
      className={cn("rounded-xl border border-white/10 bg-white/[0.025] p-3", className)}
    >
      <p className="eyebrow text-hollow-copper">Do something for Alder</p>
      <p className="mt-1 font-display text-[15px] leading-snug text-hollow-parchment">{def.verb}</p>
      <p className="mt-1 text-[12px] leading-relaxed text-white/55">{def.prompt}</p>

      <fieldset className="mt-3" disabled={submitting}>
        <legend className="mb-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">{def.choicesLabel}</legend>
        <div className="space-y-1.5">
          {def.choices.map((entry) => {
            const active = entry.id === choice?.id;
            return (
              <label
                key={entry.id}
                data-testid={`visitor-choice-${placeId}-${entry.id}`}
                className={cn(
                  "flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-xl border px-2.5 py-2 transition focus-within:ring-2 focus-within:ring-hollow-lantern/55",
                  active
                    ? "border-hollow-lantern/60 bg-hollow-lantern/[0.09]"
                    : "border-white/10 bg-white/[0.02] hover:border-hollow-lantern/35",
                  submitting && "cursor-not-allowed opacity-60",
                )}
              >
                <input
                  type="radio"
                  name={radioName}
                  value={entry.id}
                  checked={active}
                  onChange={() => {
                    setChoiceId(entry.id);
                    setError(null);
                  }}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                    active ? "border-hollow-lantern" : "border-white/25",
                  )}
                >
                  {active ? <span className="h-2 w-2 rounded-full bg-hollow-lantern" /> : null}
                </span>
                <span className="min-w-0">
                  <span className="block break-words text-[12px] font-medium leading-snug text-hollow-parchment/90">{entry.label}</span>
                  <span className="mt-0.5 block break-words text-[11px] leading-snug text-white/45">{entry.blurb}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {def.note ? (
        <div className="mt-2.5">
          <label htmlFor={noteId} className="field-label !mb-1 !text-[9px]">
            {def.note.label}
          </label>
          <input
            id={noteId}
            data-testid={`visitor-note-${placeId}`}
            type="text"
            maxLength={def.note.maxLength}
            value={extraNote}
            onChange={(event) => setExtraNote(event.target.value)}
            placeholder={def.note.placeholder}
            className="field !py-2 !text-xs"
            disabled={submitting}
          />
        </div>
      ) : null}

      {option ? (
        <p className="mt-2.5 text-[10px] leading-relaxed text-teal-100/70">
          For Alder: {option.effect_summary}
        </p>
      ) : null}

      {blocked ? (
        <p className="mt-2 rounded-lg border border-cyan-300/20 bg-cyan-300/[0.05] px-2.5 py-2 text-[11px] leading-relaxed text-cyan-100/80">
          {remaining > 0
            ? `Alder is still enjoying the last favour here. Ready in ${remaining} s.`
            : "Alder's favour queue is full. Wait until he finishes one."}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 rounded-lg border border-rose-300/25 bg-rose-300/[0.07] px-2.5 py-2 text-[11px] leading-relaxed text-rose-100/90">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        data-testid={`visitor-submit-${placeId}`}
        disabled={!canSubmit}
        className="btn-primary mt-3 min-h-[44px] w-full !px-3 !py-2 !text-xs"
      >
        {submitting ? "Sending to Alder…" : def.submitLabel}
      </button>
    </form>
  );
}
