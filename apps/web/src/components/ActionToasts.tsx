"use client";

import { useMemo } from "react";
import type { ToastEntry } from "@/lib/useWorldSocket";
import { useNowMs } from "@/lib/hooks";
import { Icon } from "./Icon";
import { cn } from "./Ui";

const KIND_STYLE: Record<ToastEntry["kind"], { color: string; label: string }> = {
  action: { color: "#FFB84C", label: "Action" },
  gift: { color: "#38BDF8", label: "Gift" },
  jam: { color: "#A78BFA", label: "Vending" },
};

/** Maximum lifetime for an on-screen toast before it fades out on the client. */
const TOAST_MAX_AGE_MS = 90000;

/** Stacked action toasts, bottom-right: icon + label + in-world time. */
export function ActionToasts({
  toasts,
  onDismiss,
  className,
}: {
  toasts: ToastEntry[];
  onDismiss: (id: string) => void;
  className?: string;
}) {
  const nowMs = useNowMs(toasts.length > 0, 1000);
  const visible = useMemo(
    () => toasts.filter((toast) => nowMs - toast.receivedAt < TOAST_MAX_AGE_MS).slice(-4),
    [toasts, nowMs],
  );

  if (visible.length === 0) return null;

  return (
    <div
      data-testid="action-toasts"
      aria-live="polite"
      aria-label="Live action toasts"
      className={cn(
        "pointer-events-none absolute bottom-[19rem] left-2 z-[58] flex w-[min(240px,calc(100vw-1rem))] flex-col gap-1.5 lg:bottom-4 lg:left-auto lg:right-[412px] lg:w-[248px]",
        className,
      )}
    >
      {visible.map((toast) => {
        const style = KIND_STYLE[toast.kind];
        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex min-w-0 items-start gap-2 rounded-full border bg-[#080d16]/92 py-1.5 pl-2.5 pr-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.4)] backdrop-blur-md"
            style={{ borderColor: `${style.color}55` }}
          >
            <span
              className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border"
              style={{ borderColor: `${style.color}66`, backgroundColor: `${style.color}1a`, color: style.color }}
              title={style.label}
            >
              <Icon name={toast.kind === "gift" ? "heart" : toast.kind === "jam" ? "vending" : toast.icon} className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-[11px] font-medium leading-snug text-hollow-parchment/90">{toast.label}</span>
              <span className="mt-0.5 block font-mono text-[9px] uppercase tracking-[0.1em] text-white/40">
                {style.label} · {toast.worldTime}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={`Dismiss toast: ${toast.label}`}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
            >
              <Icon name="close" className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
