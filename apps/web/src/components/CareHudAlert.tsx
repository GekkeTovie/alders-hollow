"use client";

import { useEffect, useState } from "react";
import type { CareView } from "@alders-hollow/shared";
import { fetchCare } from "@/lib/api";
import { careWarningText } from "@/lib/care";
import { Icon } from "./Icon";

/** Short HUD notice when Alder's thirst or hunger runs high; stays out of the way otherwise. */
export function CareHudAlert({ worldPropsTick }: { worldPropsTick: number }) {
  const [care, setCare] = useState<CareView | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void fetchCare()
        .then((next) => {
          if (!cancelled) setCare(next.care);
        })
        .catch(() => {
          // The panel shows errors; the short alert stays silent on a failed background refresh.
        });
    };
    load();
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [worldPropsTick]);

  const message = care ? careWarningText(care.warning) : null;
  if (!message) return null;

  return (
    <div
      role="status"
      data-testid="care-hud-alert"
      data-kind={care?.warning.kind ?? ""}
      className="pointer-events-none absolute bottom-[5.2rem] left-3 right-16 z-40 flex items-start gap-1.5 rounded-2xl border border-amber-300/40 bg-[#080d16]/92 px-3 py-1.5 text-[11px] leading-snug text-amber-100 shadow-[0_8px_30px_rgba(0,0,0,0.4)] backdrop-blur-md lg:bottom-auto lg:left-1/2 lg:right-auto lg:top-4 lg:max-w-[calc(100vw-1.5rem)] lg:-translate-x-1/2 lg:items-center lg:rounded-full"
    >
      <Icon name="alert" className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0">{message}</span>
    </div>
  );
}
