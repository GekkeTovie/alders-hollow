"use client";

import type { NowResponse } from "@alders-hollow/shared";
import { cn } from "./Ui";
import { dayPhase, dayProgress } from "@/lib/worldControls";
import { formatClock, worldClockFromMinute } from "@/lib/format";

/** Horizontale 24-uursbalk met nacht, dageraad, dag en schemer; de stip volgt de wereldklok. */
export function DayNightBar({ minute, className }: { minute: number; className?: string }) {
  const progress = Math.max(0, Math.min(1, dayProgress(minute)));
  const phase = dayPhase(minute);
  return (
    <div
      data-testid="world-daynight-bar"
      className={cn("relative h-2 w-full overflow-visible rounded-full", className)}
      role="img"
      aria-label={`Dag en nacht: ${phase.label}, ${formatClock(worldClockFromMinute(minute))}`}
      style={{
        background:
          "linear-gradient(90deg, #0E131F 0%, #172038 17%, #6b5c8a 24%, #7C8FA6 40%, #7C8FA6 65%, #b07d5e 74%, #2B2438 84%, #0E131F 100%)",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.12)",
      }}
    >
      <span
        aria-hidden="true"
        className="absolute top-1/2 flex h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-hollow-ink/70 bg-hollow-lantern text-[8px] leading-none text-hollow-ink shadow-[0_0_10px_rgba(255,184,76,0.7)]"
        style={{ left: `${progress * 100}%` }}
      >
        {phase.icon === "sun" ? "☀" : phase.icon === "moon" ? "☾" : "◐"}
      </span>
    </div>
  );
}

/**
 * Wereldklok in de HUD. De wereldklok is de echte lokale tijd (Europe/Amsterdam, 1:1);
 * `now.world.clock` is leidend en valt terug op het minutennummer.
 */
export function DayNightClock({
  now,
  connected,
  transport,
  className,
}: {
  now: NowResponse;
  connected?: boolean;
  transport?: string;
  className?: string;
}) {
  const minute = now.world.minute;
  const phase = dayPhase(minute);
  const clock = formatClock(now.world.clock || worldClockFromMinute(minute));
  const phaseText = now.world.sleeping ? "Slaap" : phase.label;
  const pace = Math.abs(now.world.time_scale - 1) < 0.011 ? "1:1" : `×${String(now.world.time_scale).replace(".", ",")}`;
  return (
    <div
      data-testid="world-clock"
      className={cn("panel pointer-events-auto w-[156px] rounded-2xl px-3 py-2 lg:w-full lg:px-4 lg:py-3", className)}
      role="group"
      aria-label={`Wereldklok: dag ${now.world.day}, ${clock}, ${phaseText}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-display text-2xl leading-none tracking-tight text-hollow-parchment lg:text-4xl">{clock}</span>
        <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/45">Dag {now.world.day}</span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="truncate font-mono text-[8px] uppercase tracking-[0.12em] text-hollow-lantern/80 lg:text-[9px]">
          {phaseText}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[8px] uppercase tracking-[0.1em] text-white/40">
          {connected !== undefined ? (
            <span
              className={cn("inline-block h-1.5 w-1.5 rounded-full", connected ? "bg-hollow-lantern" : "bg-white/30")}
              aria-hidden="true"
            />
          ) : null}
          {connected === undefined ? "" : connected ? (transport === "websocket" ? "live" : transport === "sse" ? "live" : "poll") : "…"}
        </span>
      </div>
      <DayNightBar minute={minute} className="mt-1.5 h-1.5 lg:mt-2 lg:h-2" />
      <div className="mt-1.5 hidden flex-wrap gap-x-2 font-mono text-[9px] uppercase tracking-[0.1em] text-white/35 lg:flex">
        <span>Tempo {pace} · 24 u</span>
        <span aria-hidden="true">·</span>
        <span className="truncate">Weer: {now.world.weather || "stil"}</span>
      </div>
    </div>
  );
}
