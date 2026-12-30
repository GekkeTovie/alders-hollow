"use client";

import { useCallback, useEffect, useState } from "react";
import type { NestGiftView, NestPotView, NestResponse, NestView, YardPotView } from "@alders-hollow/shared";
import {
  ApiError,
  approveNestGift,
  breakYardPot,
  cleanNestPot,
  fetchNest,
  fetchYardPots,
  inspectNestGift,
  pickNestGift,
  placeNestPot,
  tossNestGift,
} from "@/lib/api";
import { errorMessage } from "@/lib/format";
import type { ViewerState } from "@/lib/worldControls";
import { cn } from "./Ui";

interface NestPanelProps {
  visitorId: string;
  viewerState: ViewerState | null;
  worldPropsTick: number;
  variant?: "desktop" | "mobile";
  onClose?: () => void;
  className?: string;
}

function nestErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "UNKNOWN_NEST_GIFT":
        return "That gift is not on the nest whitelist.";
      case "UNKNOWN_NEST_POT":
        return "That pot is not on the nest whitelist.";
      case "GIFT_NOT_INSPECTED":
        return err.message || "Inspect the gift first.";
      case "GIFT_ALREADY_APPROVED":
        return err.message || "That gift already has a fixed place.";
      case "GIFT_NOT_APPROVED":
        return err.message || "That gift must be approved first.";
      case "GIFT_TOSSED":
        return err.message || "That gift was tossed out of the nest.";
      case "POT_NOT_INTACT":
        return err.message || "That pot is already broken.";
      case "POT_NOT_BROKEN":
        return err.message || "Place the pot to break it first.";
      case "POT_CLEANED":
        return err.message || "Those shards are already cleaned up.";
      case "POT_ALREADY_BROKEN":
        return err.message || "That pot is already broken; its shards are on the ground.";
      case "UNKNOWN_POT":
        return "That pot is not on the yard pot whitelist.";
      case "INVALID_PLACE":
        return "That spot is blocked, wet or outside the open zone.";
      case "ZONE_LOCKED":
        return "The Roost is still closed.";
      case "VALIDATION_ERROR":
        return "The nest action is not valid.";
      default:
        return err.message;
    }
  }
  return errorMessage(err);
}

/** Roost nest HUD: gifts, pots with shards, and Alder's favorite item and obsession. */
export function NestPanel({
  visitorId,
  viewerState,
  worldPropsTick,
  variant = "desktop",
  onClose,
  className,
}: NestPanelProps) {
  const [view, setView] = useState<NestView | null>(null);
  const [yardPots, setYardPots] = useState<YardPotView[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prefix = variant === "mobile" ? "mobile-nest" : "nest";

  useEffect(() => {
    if (!visitorId) return;
    let cancelled = false;
    void fetchNest()
      .then((next: NestResponse) => {
        if (cancelled) return;
        setView(next.nest);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(nestErrorMessage(err));
      });
    void fetchYardPots()
      .then((next) => {
        if (cancelled) return;
        setYardPots(next.pots);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [visitorId, worldPropsTick]);

  const runGiftAction = useCallback(
    async (gift: NestGiftView, action: "inspect" | "approve" | "toss" | "pick") => {
      if (busy) return;
      setBusy(true);
      setNote(null);
      setError(null);
      try {
        const next =
          action === "inspect"
            ? await inspectNestGift(visitorId, gift.id)
            : action === "approve"
              ? await approveNestGift(visitorId, gift.id)
              : action === "toss"
                ? await tossNestGift(visitorId, gift.id)
                : await pickNestGift(visitorId, gift.id);
        setView(next.nest);
        if (next.gift.message) setNote(next.gift.message);
      } catch (err) {
        setError(nestErrorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [busy, visitorId],
  );

  const runPotAction = useCallback(
    async (pot: NestPotView, action: "place" | "clean") => {
      if (busy) return;
      if (action === "place" && !viewerState) {
        setNote(null);
        setError("Move into the world first so Alder has a place to set the pot.");
        return;
      }
      setBusy(true);
      setNote(null);
      setError(null);
      try {
        const next =
          action === "place"
            ? await placeNestPot(visitorId, pot.id, viewerState!.viewerX, viewerState!.viewerZ)
            : await cleanNestPot(visitorId, pot.id);
        setView(next.nest);
        if (next.pot.message) setNote(next.pot.message);
      } catch (err) {
        setError(nestErrorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [busy, visitorId, viewerState],
  );

  const runYardPotAction = useCallback(
    async (pot: YardPotView, action: "push" | "throw") => {
      if (busy) return;
      if (action === "throw" && !viewerState) {
        setNote(null);
        setError("Move into the world first so there is a spot to throw the pot at.");
        return;
      }
      setBusy(true);
      setNote(null);
      setError(null);
      try {
        const target =
          action === "throw" && viewerState
            ? { x: Math.round(viewerState.viewerX * 10) / 10, z: Math.round(viewerState.viewerZ * 10) / 10 }
            : undefined;
        const next = await breakYardPot(visitorId, pot.id, action, target);
        setYardPots(next.pots);
        if (next.pot.message) setNote(next.pot.message);
      } catch (err) {
        setError(nestErrorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [busy, visitorId, viewerState],
  );

  const gifts = view?.gifts ?? [];
  const pots = view?.pots ?? [];

  return (
    <section
      data-testid={`${prefix}-panel`}
      aria-label="Roost nest"
      className={cn("world-card pointer-events-auto rounded-[18px] p-3 text-hollow-parchment", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">Nest</p>
          <p className="text-[11px] text-white/55">
            {view ? `${view.label} · ${view.x.toFixed(1)}, ${view.z.toFixed(1)}` : "Loading the nest…"}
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
        Inspect a gift, then approve it for a fixed place or toss it out. Tossed gifts are gone for good.
      </p>

      <div className="mt-2 rounded-lg border border-hollow-lantern/25 bg-hollow-lantern/10 px-2 py-1.5" data-testid={`${prefix}-favorite`}>
        <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-hollow-lantern/85">Alder&apos;s favorite</p>
        {view?.favorite ? (
          <>
            <p data-testid={`${prefix}-favorite-label`} className="text-[11px] font-medium text-hollow-parchment">
              {view.favorite.label} · picked {view.favorite.pick_count}×
            </p>
            <p data-testid={`${prefix}-favorite-line`} className="text-[10px] text-white/70">
              {view.favorite.line}
            </p>
            <p data-testid={`${prefix}-obsession`} className="text-[10px] text-white/55">
              {view.favorite.obsession}
            </p>
          </>
        ) : (
          <p data-testid={`${prefix}-favorite-empty`} className="text-[10px] text-white/50">
            No favorite yet. Approve a gift to give Alder something to obsess over.
          </p>
        )}
      </div>

      <div className="mt-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Gifts</p>
        <ul className="mt-1 space-y-1" data-testid={`${prefix}-gifts`}>
          {gifts.map((gift) => (
            <li
              key={gift.id}
              data-testid={`${prefix}-gift-${gift.slug}`}
              data-status={gift.status}
              data-visible={gift.visible ? "true" : "false"}
              data-pick-count={gift.pick_count}
              className={cn(
                "rounded-lg border border-white/8 bg-black/15 px-2 py-1.5",
                gift.status === "tossed" && "opacity-60",
              )}
            >
              <p className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-white/85">{gift.label}</span>
                <span className="font-mono text-[8px] uppercase tracking-[0.08em] text-white/45">
                  {gift.status}
                  {gift.status === "approved" ? ` · ${gift.x.toFixed(1)}, ${gift.z.toFixed(1)}` : ""}
                </span>
              </p>
              {gift.status === "waiting" ? <p className="text-[9px] text-white/45">{gift.blurb}</p> : null}
              {gift.status === "tossed" ? (
                <p className="text-[9px] text-white/45">Gone from the nest and no longer pickable.</p>
              ) : (
                <div className="mt-1 flex flex-wrap gap-1">
                  {gift.status === "waiting" ? (
                    <>
                      <button
                        type="button"
                        data-testid={`${prefix}-gift-inspect-${gift.slug}`}
                        disabled={busy || gift.inspected}
                        onClick={() => void runGiftAction(gift, "inspect")}
                        className="rounded-md border border-white/15 px-1.5 py-0.5 text-[9px] text-white/75 disabled:opacity-40"
                      >
                        {gift.inspected ? "Inspected" : "Inspect"}
                      </button>
                      <button
                        type="button"
                        data-testid={`${prefix}-gift-approve-${gift.slug}`}
                        disabled={busy || !gift.inspected}
                        onClick={() => void runGiftAction(gift, "approve")}
                        className="rounded-md border border-emerald-300/25 bg-emerald-300/10 px-1.5 py-0.5 text-[9px] text-emerald-100/90 disabled:opacity-40"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        data-testid={`${prefix}-gift-toss-${gift.slug}`}
                        disabled={busy || !gift.inspected}
                        onClick={() => void runGiftAction(gift, "toss")}
                        className="rounded-md border border-rose-300/25 bg-rose-300/10 px-1.5 py-0.5 text-[9px] text-rose-100/90 disabled:opacity-40"
                      >
                        Toss out
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      data-testid={`${prefix}-gift-pick-${gift.slug}`}
                      disabled={busy}
                      onClick={() => void runGiftAction(gift, "pick")}
                      className="rounded-md border border-hollow-lantern/30 bg-hollow-lantern/10 px-1.5 py-0.5 text-[9px] text-hollow-lantern disabled:opacity-40"
                    >
                      Pick up
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Pots</p>
        <ul className="mt-1 space-y-1" data-testid={`${prefix}-pots`}>
          {pots.map((pot) => (
            <li
              key={pot.id}
              data-testid={`${prefix}-pot-${pot.slug}`}
              data-status={pot.status}
              data-shards={pot.shard_count}
              className={cn(
                "rounded-lg border border-white/8 bg-black/15 px-2 py-1.5",
                pot.status === "cleaned" && "opacity-60",
              )}
            >
              <p className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-white/85">{pot.label}</span>
                <span className="font-mono text-[8px] uppercase tracking-[0.08em] text-white/45">
                  {pot.status}
                  {pot.status === "broken" ? ` · ${pot.shard_count} shards` : ""}
                </span>
              </p>
              {pot.status === "intact" ? (
                <button
                  type="button"
                  data-testid={`${prefix}-pot-place-${pot.slug}`}
                  disabled={busy}
                  onClick={() => void runPotAction(pot, "place")}
                  className="mt-1 rounded-md border border-white/15 px-1.5 py-0.5 text-[9px] text-white/75 disabled:opacity-40"
                >
                  Place here
                </button>
              ) : null}
              {pot.status === "broken" ? (
                <>
                  <p className="text-[9px] text-white/45">
                    Broken at {pot.x.toFixed(1)}, {pot.z.toFixed(1)}. Shards stay until swept up.
                  </p>
                  <button
                    type="button"
                    data-testid={`${prefix}-pot-clean-${pot.slug}`}
                    disabled={busy}
                    onClick={() => void runPotAction(pot, "clean")}
                    className="mt-1 rounded-md border border-emerald-300/25 bg-emerald-300/10 px-1.5 py-0.5 text-[9px] text-emerald-100/90 disabled:opacity-40"
                  >
                    Clean up
                  </button>
                </>
              ) : null}
              {pot.status === "cleaned" ? <p className="text-[9px] text-white/45">Shards swept away.</p> : null}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/45">Pots around the Hollow</p>
        <p className="text-[9px] text-white/40">
          Push or throw a pot on the altar plaza or by the garden. Its shards stay until Alder sweeps them up.
        </p>
        <ul className="mt-1 space-y-1" data-testid={`${prefix}-yard-pots`}>
          {yardPots.map((pot) => (
            <li
              key={pot.id}
              data-testid={`${prefix}-yard-pot-${pot.slug}`}
              data-status={pot.status}
              data-shards={pot.shard_count}
              className={cn(
                "rounded-lg border border-white/8 bg-black/15 px-2 py-1.5",
                pot.status === "cleaned" && "opacity-60",
              )}
            >
              <p className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-white/85">{pot.label}</span>
                <span className="font-mono text-[8px] uppercase tracking-[0.08em] text-white/45">
                  {pot.status}
                  {pot.status === "broken" ? ` · ${pot.shard_count} shards` : ""}
                </span>
              </p>
              {pot.status === "intact" ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  <button
                    type="button"
                    data-testid={`${prefix}-yard-pot-push-${pot.slug}`}
                    disabled={busy}
                    onClick={() => void runYardPotAction(pot, "push")}
                    className="rounded-md border border-white/15 px-1.5 py-0.5 text-[9px] text-white/75 disabled:opacity-40"
                  >
                    Push over
                  </button>
                  <button
                    type="button"
                    data-testid={`${prefix}-yard-pot-throw-${pot.slug}`}
                    disabled={busy || !viewerState}
                    onClick={() => void runYardPotAction(pot, "throw")}
                    className="rounded-md border border-hollow-lantern/40 bg-hollow-lantern/10 px-1.5 py-0.5 text-[9px] text-hollow-lantern disabled:opacity-40"
                  >
                    Throw at my spot
                  </button>
                </div>
              ) : null}
              {pot.status === "broken" ? (
                <p className="text-[9px] text-white/45">
                  Broken at {pot.x.toFixed(1)}, {pot.z.toFixed(1)}. Shards stay until Alder passes by.
                </p>
              ) : null}
              {pot.status === "cleaned" ? <p className="text-[9px] text-white/45">Shards swept away.</p> : null}
            </li>
          ))}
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
