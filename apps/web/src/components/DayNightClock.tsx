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

/** Compacte klok voor de mobiele wereld-overlay. */
export function DayNightClock({ now }: { now: NowResponse }) {
  const minute = now.world.minute;
  const phase = dayPhase(minute);
  const clock = formatClock(now.world.clock || worldClockFromMinute(minute));
  const phaseLabelText = now.world.sleeping ? "Slaap" : phase.label;
  return (
    <div
      data-testid="world-clock-mobile"
      className="panel pointer-events-none w-[116px] rounded-xl px-2.5 py-1.5"
      role="group"
      aria-label={`Wereldklok: dag ${now.world.day}, ${clock}, ${phaseLabelText}`}
    >
      <div className="flex items-baseline justify-between gap-1.5">
        <span className="font-display text-lg leading-none tracking-tight text-hollow-parchment">{clock}</span>
        <span className="font-mono text-[8px] uppercase tracking-[0.1em] text-white/45">dag {now.world.day}</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-1.5">
        <span className="truncate font-mono text-[8px] uppercase tracking-[0.12em] text-hollow-lantern/80">
          {phaseLabelText}
        </span>
        <span className="truncate text-[9px] text-white/40">{now.world.weather || "stil"}</span>
      </div>
      <DayNightBar minute={minute} className="mt-1.5 h-1.5" />
    </div>
  );
}
