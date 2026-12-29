"use client";

import { useCallback, useEffect, useState } from "react";
import type { WorkbenchPartId, WorkbenchResponse, WorkbenchView } from "@alders-hollow/shared";
import { ApiError, combineWorkbench, fetchWorkbench } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { cn } from "./Ui";

interface WorkbenchPanelProps {
  visitorId: string;
  worldPropsTick: number;
  variant?: "desktop" | "mobile";
  onClose?: () => void;
  className?: string;
}

function workbenchErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "UNKNOWN_WORKBENCH_PART":
        return "That part is not on the workbench whitelist.";
      case "WORKBENCH_PART_UNAVAILABLE":
        return err.message || "A chosen part is not free in the world right now.";
      case "ZONE_LOCKED":
        return "The workbench is still closed.";
      case "VALIDATION_ERROR":
        return "Choose two or three different whitelisted parts.";
      default:
        return err.message;
    }
  }
  return errorMessage(err);
}

/** Roost workbench HUD: fixed part whitelist, recipes and kept prototype evidence. */
export function WorkbenchPanel({
  visitorId,
  worldPropsTick,
  variant = "desktop",
  onClose,
  className,
}: WorkbenchPanelProps) {
  const [view, setView] = useState<WorkbenchView | null>(null);
  const [selected, setSelected] = useState<WorkbenchPartId[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prefix = variant === "mobile" ? "mobile-workbench" : "workbench";

  useEffect(() => {
    if (!visitorId) return;
    let cancelled = false;
    void fetchWorkbench()
      .then((next: WorkbenchResponse) => {
        if (cancelled) return;
        setView(next.workbench);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(workbenchErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [visitorId, worldPropsTick]);

  const togglePart = useCallback(
    (partId: WorkbenchPartId) => {
      setNote(null);
      setError(null);
      setSelected((current) => {
        if (current.includes(partId)) return current.filter((id) => id !== partId);
        if (current.length >= 3) return [...current.slice(1), partId];
        return [...current, partId];
      });
    },
    [],
  );

  const combine = useCallback(async () => {
    if (busy) return;
    const parts = view?.parts ?? [];
    if (selected.length < 2 || selected.length > 3) {
      setNote(null);
      setError("Choose two or three different parts first.");
      return;
    }
    const unavailable = parts.find((part) => selected.includes(part.id) && !part.available);
    if (unavailable) {
      setNote(null);
      setError(`${unavailable.label} is not free in the world right now.`);
      return;
    }
    setBusy(true);
    setNote(null);
    setError(null);
    try {
      const next = await combineWorkbench(visitorId, selected);
      setView(next.workbench);
      setSelected([]);
      if (next.accepted) {
        setNote(next.prototype.message);
      } else {
        setError(`${next.prototype.message} Error code: ${next.code}.`);
      }
    } catch (err) {
      setError(workbenchErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [busy, selected, view, visitorId]);

  const parts = view?.parts ?? [];
  const recipes = view?.recipes ?? [];
  const prototypes = view?.prototypes ?? [];
  const partLabels = new Map(parts.map((part) => [part.id, part.label]));

  return (
    <section
      data-testid={`${prefix}-panel`}
      aria-label="Workbench"
      className={cn("world-card pointer-events-auto rounded-[18px] p-3 text-hollow-parchment", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">Workbench</p>
          <p className="text-[11px] text-white/55">
            {view ? `${view.label} · ${view.x.toFixed(1)}, ${view.z.toFixed(1)}` : "Loading the workbench…"}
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
        Pick two or three parts from the world. Failed attempts stay as prototypes.
      </p>

      <div className="mt-2 grid grid-cols-1 gap-1" data-testid={`${prefix}-parts`}>
        {parts.map((part) => {
          const active = selected.includes(part.id);
          const stateText =
            part.state === "free"
              ? "free in the world"
              : part.state === "held"
                ? "carried"
                : part.state === "worn"
                  ? "worn by Alder"
                  : "missing";
          return (
            <button
              key={part.id}
              type="button"
              data-testid={`${prefix}-part-${part.id}`}
              aria-pressed={active}
              disabled={busy || !part.available}
              onClick={() => togglePart(part.id)}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-left text-[11px] transition disabled:opacity-45",
                active
                  ? "border-hollow-lantern/60 bg-hollow-lantern/15 text-hollow-lantern"
                  : "border-white/10 bg-black/20 text-hollow-parchment hover:border-white/25",
              )}
            >
              <span className="truncate">{part.label}</span>
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.08em] text-white/45">{stateText}</span>
            </button>
          );
        })}
        {!view ? (
          <p className="rounded-lg border border-dashed border-white/15 px-2 py-1.5 text-center text-[10px] text-white/45">
            Loading parts…
          </p>
        ) : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
        <span data-testid={`${prefix}-selected`} className="text-[10px] text-white/50">
          Selected: {selected.length > 0 ? selected.map((id) => partLabels.get(id) ?? id).join(" + ") : "none"}
        </span>
        <button
          type="button"
          data-testid={`${prefix}-combine`}
          disabled={busy}
          onClick={() => void combine()}
          className="rounded-full border border-hollow-lantern/50 bg-hollow-lantern/15 px-2.5 py-1 text-[10px] font-semibold text-hollow-lantern disabled:opacity-40"
        >
          {busy ? "Combining…" : "Combine"}
        </button>
      </div>

      <div className="mt-2 rounded-lg border border-white/8 bg-black/15 px-2 py-1.5">
        <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Recipes</p>
        <ul className="mt-1 space-y-0.5 text-[10px] text-white/70" data-testid={`${prefix}-recipes`}>
          {recipes.map((recipe) => (
            <li key={recipe.id}>
              {recipe.parts.map((id) => partLabels.get(id) ?? id).join(" + ")} → {recipe.output_label}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-2">
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Prototypes</p>
          <p data-testid={`${prefix}-counts`} className="text-[9px] text-white/45">
            made {view?.success_count ?? 0} · failed {view?.failed_count ?? 0}
          </p>
        </div>
        <ul
          className="mt-1 max-h-[78px] space-y-1 overflow-y-auto pr-0.5 text-[10px]"
          data-testid={`${prefix}-prototypes`}
        >
          {prototypes
            .slice(-5)
            .reverse()
            .map((prototype) => (
              <li
                key={prototype.id}
                data-testid={`${prefix}-prototype`}
                data-outcome={prototype.outcome}
                data-code={prototype.code}
                className="rounded-lg border border-white/8 bg-black/15 px-2 py-1"
              >
                <p className="flex items-center justify-between gap-2">
                  <span className={prototype.outcome === "success" ? "text-emerald-100/90" : "text-rose-100/90"}>
                    {prototype.outcome === "success" ? prototype.output_label : "Failed prototype"}
                  </span>
                  <span className="font-mono text-[8px] uppercase tracking-[0.08em] text-white/40">
                    {prototype.outcome} · {prototype.code}
                  </span>
                </p>
                <p className="text-[9px] text-white/45">
                  Parts: {prototype.parts.map((part) => part.label).join(" + ")} · {prototype.created_by}
                </p>
              </li>
            ))}
          {view && prototypes.length === 0 ? (
            <li className="rounded-lg border border-dashed border-white/15 px-2 py-1.5 text-center text-[10px] text-white/45">
              No prototypes yet.
            </li>
          ) : null}
        </ul>
      </div>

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
