"use client";

import { useCallback, useEffect, useState } from "react";
import type { HandName, HandsResponse, WorldPropRecord } from "@alders-hollow/shared";
import {
  ApiError,
  fetchHands,
  hatHandAction,
  pickupHandProp,
  placeHandProp,
} from "@/lib/api";
import { errorMessage } from "@/lib/format";
import type { ViewerState } from "@/lib/worldControls";
import { cn } from "./Ui";

interface HandsPanelProps {
  visitorId: string;
  viewerState: ViewerState | null;
  worldPropsTick: number;
  variant?: "desktop" | "mobile";
  onClose?: () => void;
  className?: string;
}

interface MovableState {
  x: number;
  z: number;
  heldBy: string | null;
  hand: HandName | null;
  wornBy: string | null;
}

function movableState(prop: WorldPropRecord): MovableState {
  const state = prop.state ?? {};
  const heldBy = typeof state.held_by === "string" && state.held_by.trim() ? state.held_by.trim() : null;
  const hand = state.hand === "left" || state.hand === "right" ? state.hand : null;
  const wornBy = state.worn_by === "alder" ? "alder" : null;
  const x = Number(state.x);
  const z = Number(state.z);
  return { x: Number.isFinite(x) ? x : 0, z: Number.isFinite(z) ? z : 0, heldBy, hand, wornBy };
}

function handsErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "INVALID_PLACE":
        return "That spot is blocked, wet or outside the open zone.";
      case "ZONE_LOCKED":
        return "That place is still closed.";
      case "HANDS_FULL":
        return "Both hands are already full.";
      case "HAND_FULL":
        return "That hand is already full.";
      case "ALREADY_HELD":
        return "Another visitor is already carrying that.";
      case "PROP_WORN":
        return "That hat is resting on Alder.";
      case "NOT_HELD":
        return "Pick up a hat first.";
      case "ALREADY_WORN":
        return "Alder is already wearing a hat.";
      case "NOT_WEARING":
        return "Alder is not wearing a hat.";
      case "TOO_FAR":
        return "Alder is too far away. Move him closer first.";
      default:
        return err.message;
    }
  }
  return errorMessage(err);
}

/** Two-hand HUD panel: pick up, carry in left/right hand, place, and move the hat to/from Alder. */
export function HandsPanel({
  visitorId,
  viewerState,
  worldPropsTick,
  variant = "desktop",
  onClose,
  className,
}: HandsPanelProps) {
  const [view, setView] = useState<HandsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prefix = variant === "mobile" ? "mobile-hands" : "hands";

  useEffect(() => {
    if (!visitorId) return;
    let cancelled = false;
    void fetchHands(visitorId)
      .then((next) => {
        if (cancelled) return;
        setView(next);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(handsErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [visitorId, worldPropsTick]);

  const run = useCallback(
    async (action: () => Promise<HandsResponse>, successNote: string) => {
      if (busy) return;
      setBusy(true);
      setNote(null);
      setError(null);
      try {
        const next = await action();
        setView(next);
        setNote(successNote);
      } catch (err) {
        setError(handsErrorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  const hands = view?.hands ?? { left: null, right: null };
  const movable = view?.movable_props ?? [];
  const bothFull = Boolean(hands.left && hands.right);
  const tooFarFromAlder = useCallback(
    (x: number, z: number): boolean => {
      if (!view?.alder || !(view.reach > 0)) return false;
      return Math.hypot(view.alder.x - x, view.alder.z - z) > view.reach;
    },
    [view],
  );

  return (
    <section
      data-testid={`${prefix}-panel`}
      aria-label="Two hands"
      className={cn("world-card pointer-events-auto rounded-[18px] p-3 text-hollow-parchment", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">Two hands</p>
          <p className="text-[11px] text-white/55">No inventory · one prop per hand</p>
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

      <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
        {(["left", "right"] as const).map((hand) => {
          const prop = hands[hand];
          return (
            <div
              key={hand}
              data-testid={`${prefix}-slot-${hand}`}
              data-prop-id={prop?.id ?? ""}
              className="min-w-0 rounded-xl border border-white/10 bg-black/25 px-2 py-1.5"
            >
              <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">{hand} hand</p>
              <p className="truncate text-hollow-parchment">{prop ? prop.label : "Empty"}</p>
              {prop ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <button
                    type="button"
                    data-testid={`${prefix}-place-${hand}`}
                    disabled={busy || !viewerState}
                    onClick={() => {
                      if (!viewerState) return;
                      const x = Math.round(viewerState.viewerX * 10) / 10;
                      const z = Math.round(viewerState.viewerZ * 10) / 10;
                      if (tooFarFromAlder(x, z)) {
                        setNote(null);
                        setError("Alder is too far away. Move him closer to that spot first.");
                        return;
                      }
                      void run(() => placeHandProp(visitorId, { hand, x, z }), `Placed ${prop.label} at ${x}, ${z}.`);
                    }}
                    className="rounded-full border border-hollow-lantern/50 bg-hollow-lantern/15 px-2 py-1 text-[10px] font-semibold text-hollow-lantern disabled:opacity-40"
                  >
                    Place here
                  </button>
                  {prop.kind === "hat" ? (
                    <button
                      type="button"
                      data-testid={`${prefix}-put-hat`}
                      disabled={busy}
                      onClick={() => void run(() => hatHandAction(visitorId, { action: "put_on", hand }), "Put the hat on Alder.")}
                      className="rounded-full border border-white/20 bg-white/5 px-2 py-1 text-[10px] font-semibold text-hollow-parchment disabled:opacity-40"
                    >
                      Put on Alder
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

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

      <ul className="mt-2 max-h-[190px] space-y-1 overflow-y-auto pr-0.5 text-[11px]" data-testid={`${prefix}-props`}>
        {movable.map((prop) => {
          const state = movableState(prop);
          const mine = state.heldBy === visitorId;
          const details =
            mine && state.hand
              ? `In ${state.hand} hand`
              : state.heldBy
                ? `Carried by ${state.heldBy}`
                : state.wornBy === "alder"
                  ? "On Alder"
                  : `At ${state.x.toFixed(1)}, ${state.z.toFixed(1)}`;
          return (
            <li
              key={prop.id}
              data-testid={`${prefix}-prop-${prop.id}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-black/20 px-2 py-1.5"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-hollow-parchment">{prop.label}</p>
                <p className="truncate text-[10px] text-white/50">{details}</p>
              </div>
              {state.wornBy === "alder" && prop.kind === "hat" ? (
                <button
                  type="button"
                  data-testid={`${prefix}-take-hat`}
                  disabled={busy || bothFull}
                  onClick={() => void run(() => hatHandAction(visitorId, { action: "take_off" }), "Took the hat off Alder.")}
                  className="shrink-0 rounded-full border border-white/20 bg-white/5 px-2 py-1 text-[10px] font-semibold text-hollow-parchment disabled:opacity-40"
                >
                  Take hat off
                </button>
              ) : !state.heldBy && !state.wornBy ? (
                <button
                  type="button"
                  data-testid={`${prefix}-pickup-${prop.id}`}
                  disabled={busy || bothFull}
                  onClick={() => {
                    if (tooFarFromAlder(state.x, state.z)) {
                      setNote(null);
                      setError("Alder is too far away. Move him closer to the prop first.");
                      return;
                    }
                    void run(
                      () => pickupHandProp(visitorId, { prop_id: prop.id }),
                      `Picked up ${prop.label}.`,
                    );
                  }}
                  className="shrink-0 rounded-full border border-hollow-lantern/50 bg-hollow-lantern/15 px-2 py-1 text-[10px] font-semibold text-hollow-lantern disabled:opacity-40"
                >
                  Pick up
                </button>
              ) : null}
            </li>
          );
        })}
        {movable.length === 0 ? (
          <li className="rounded-lg border border-dashed border-white/15 px-2 py-2 text-center text-white/50">
            {view ? "No movable props seeded." : "Loading hands…"}
          </li>
        ) : null}
      </ul>

      {view && bothFull ? <p className="mt-1 text-[10px] text-white/45">Both hands full: place something first.</p> : null}
      {view?.alder ? (
        <p data-testid={`${prefix}-reach`} className="mt-1 text-[10px] text-white/45">
          Alder at {view.alder.x.toFixed(1)}, {view.alder.z.toFixed(1)} · reach {view.reach} m
        </p>
      ) : null}
    </section>
  );
}
