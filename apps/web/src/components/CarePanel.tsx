"use client";

import { useCallback, useEffect, useState } from "react";
import type { CareActionResponse, CareView } from "@alders-hollow/shared";
import { ApiError, drinkCare, eatCare, emptyTroughCare, fetchCare, fillTroughCare } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { careMeterPercent, careStatusText, careWarningText } from "@/lib/care";
import { cn } from "./Ui";

interface CarePanelProps {
  visitorId: string;
  worldPropsTick: number;
  variant?: "desktop" | "mobile";
  onClose?: () => void;
  className?: string;
}

function careErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "WATER_EMPTY":
        return err.message || "That water source is empty.";
      case "TROUGH_EMPTY":
        return err.message || "The feed trough is empty.";
      case "TROUGH_FULL":
        return "The feed trough is already full.";
      case "TROUGH_ALREADY_EMPTY":
        return "The feed trough is already empty.";
      case "POCKET_EMPTY":
        return "Alder's pocket has no feed left.";
      case "ZONE_LOCKED":
        return "That place is still closed.";
      case "VALIDATION_ERROR":
        return "The care action is not valid.";
      case "UNAVAILABLE":
        return "The care state is temporarily unavailable.";
      default:
        return err.message;
    }
  }
  return errorMessage(err);
}

/** Care HUD: slow thirst and hunger, drinking from the water butt or ditch, and the feed trough. */
export function CarePanel({
  visitorId,
  worldPropsTick,
  variant = "desktop",
  onClose,
  className,
}: CarePanelProps) {
  const [view, setView] = useState<CareView | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prefix = variant === "mobile" ? "mobile-care" : "care";

  useEffect(() => {
    if (!visitorId) return;
    let cancelled = false;
    void fetchCare()
      .then((next) => {
        if (cancelled) return;
        setView(next.care);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(careErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [visitorId, worldPropsTick]);

  const runAction = useCallback(
    async (action: "butt" | "ditch" | "eat" | "empty" | "fill") => {
      if (busy) return;
      setBusy(true);
      setNote(null);
      setError(null);
      try {
        const next: CareActionResponse =
          action === "butt" || action === "ditch"
            ? await drinkCare(visitorId, action)
            : action === "eat"
              ? await eatCare(visitorId)
              : action === "empty"
                ? await emptyTroughCare(visitorId)
                : await fillTroughCare(visitorId);
        setView(next.care);
        setNote(next.note);
      } catch (err) {
        setError(careErrorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [busy, visitorId],
  );

  const warningText = view ? careWarningText(view.warning) : null;
  const waters = view?.waters ?? [];
  const trough = view?.trough ?? null;

  return (
    <section
      data-testid={`${prefix}-panel`}
      aria-label="Alder's care"
      className={cn("world-card pointer-events-auto rounded-[18px] p-3 text-hollow-parchment", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">Care</p>
          <p className="text-[11px] text-white/55">
            {view ? `${view.label} · rises slowly, never harm` : "Loading Alder's care…"}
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

      {warningText ? (
        <p
          role="status"
          data-testid={`${prefix}-warning`}
          data-kind={view?.warning.kind ?? ""}
          className="mt-2 rounded-lg border border-amber-300/30 bg-amber-300/10 px-2 py-1.5 text-[11px] leading-snug text-amber-100/95"
        >
          {warningText}
        </p>
      ) : null}

      <div className="mt-2 grid grid-cols-2 gap-2">
        <div
          data-testid={`${prefix}-thirst`}
          data-value={view?.thirst ?? ""}
          className="rounded-lg border border-white/8 bg-black/15 px-2 py-1.5"
        >
          <p className="flex items-baseline justify-between gap-2 text-[10px]">
            <span className="font-medium text-white/80">Thirst</span>
            <span className="font-mono text-[10px] tabular-nums text-white/60">
              {view ? `${careMeterPercent(view.thirst)}%` : "—"}
            </span>
          </p>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div
              className={cn("h-full rounded-full", view && view.thirst >= view.thresholds.warn ? "bg-amber-300" : "bg-sky-300")}
              style={{ width: `${view ? careMeterPercent(view.thirst) : 0}%` }}
            />
          </div>
        </div>
        <div
          data-testid={`${prefix}-hunger`}
          data-value={view?.hunger ?? ""}
          className="rounded-lg border border-white/8 bg-black/15 px-2 py-1.5"
        >
          <p className="flex items-baseline justify-between gap-2 text-[10px]">
            <span className="font-medium text-white/80">Hunger</span>
            <span className="font-mono text-[10px] tabular-nums text-white/60">
              {view ? `${careMeterPercent(view.hunger)}%` : "—"}
            </span>
          </p>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div
              className={cn("h-full rounded-full", view && view.hunger >= view.thresholds.warn ? "bg-amber-300" : "bg-emerald-300")}
              style={{ width: `${view ? careMeterPercent(view.hunger) : 0}%` }}
            />
          </div>
        </div>
      </div>

      <p
        data-testid={`${prefix}-effects`}
        data-quiet={view?.effects.quiet ? "true" : "false"}
        data-movement-scale={view?.effects.movement_scale ?? ""}
        className="mt-1.5 text-[10px] text-white/50"
      >
        {view ? careStatusText(view.effects) : "No illness or death: only quiet and slower when needs run high."}
      </p>

      <div className="mt-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Water</p>
        <ul className="mt-1 space-y-1" data-testid={`${prefix}-waters`}>
          {waters.map((water) => (
            <li
              key={water.prop_id}
              data-testid={`${prefix}-water-${water.source}`}
              data-level={water.level}
              className="rounded-lg border border-white/8 bg-black/15 px-2 py-1.5 text-[10px]"
            >
              <p className="flex items-center justify-between gap-2">
                <span className="font-medium text-white/85">{water.label}</span>
                <span className="font-mono text-[9px] tabular-nums text-white/50">{Math.round(water.level * 100)}%</span>
              </p>
              <button
                type="button"
                data-testid={`${prefix}-drink-${water.source}`}
                disabled={busy || !water.can_drink}
                onClick={() => void runAction(water.source)}
                className="mt-1 rounded-md border border-sky-300/25 bg-sky-300/10 px-1.5 py-0.5 text-[9px] text-sky-100/90 disabled:opacity-40"
              >
                {water.source === "butt" ? "Drink from butt" : "Drink from ditch"}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {trough ? (
        <div className="mt-2">
          <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Feed trough</p>
          <div
            data-testid={`${prefix}-trough`}
            data-feed={trough.feed}
            data-capacity={trough.capacity}
            data-pocket={trough.pocket_feed}
            className="mt-1 rounded-lg border border-white/8 bg-black/15 px-2 py-1.5 text-[10px]"
          >
            <p className="flex items-center justify-between gap-2">
              <span className="font-medium text-white/85">{trough.label}</span>
              <span className="font-mono text-[9px] tabular-nums text-white/50">
                {trough.feed}/{trough.capacity} feed · pocket {trough.pocket_feed}
              </span>
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              <button
                type="button"
                data-testid={`${prefix}-eat`}
                disabled={busy || !trough.can_eat}
                onClick={() => void runAction("eat")}
                className="rounded-md border border-emerald-300/25 bg-emerald-300/10 px-1.5 py-0.5 text-[9px] text-emerald-100/90 disabled:opacity-40"
              >
                Eat
              </button>
              <button
                type="button"
                data-testid={`${prefix}-trough-fill`}
                disabled={busy || !trough.can_fill}
                onClick={() => void runAction("fill")}
                className="rounded-md border border-white/15 px-1.5 py-0.5 text-[9px] text-white/75 disabled:opacity-40"
              >
                Fill from pocket
              </button>
              <button
                type="button"
                data-testid={`${prefix}-trough-empty`}
                disabled={busy || !trough.can_empty}
                onClick={() => void runAction("empty")}
                className="rounded-md border border-rose-300/25 bg-rose-300/10 px-1.5 py-0.5 text-[9px] text-rose-100/90 disabled:opacity-40"
              >
                Empty
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {note ? (
        <p
          role="status"
          data-testid={`${prefix}-note`}
          className="mt-2 rounded-lg border border-emerald-300/25 bg-emerald-300/10 px-2 py-1 text-[11px] text-emerald-100/90"
        >
          {note}
        </p>
      ) : null}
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
