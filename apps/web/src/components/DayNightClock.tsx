"use client";

import type { NowResponse } from "@alders-hollow/shared";
import { cn } from "./Ui";
import { dayPhase, dayProgress, worldPaceLabel } from "@/lib/worldControls";
import { formatClock, worldClockFromMinute } from "@/lib/format";
import { weatherHudText } from "@/lib/weatherDisplay";

/** Horizontal 24-hour bar with night, dawn, day and dusk; the marker follows the world clock. */
export function DayNightBar({ minute, className }: { minute: number; className?: string }) {
  const progress = Math.max(0, Math.min(1, dayProgress(minute)));
  const phase = dayPhase(minute);
  return (
    <div
      data-testid="world-daynight-bar"
      className={cn("relative h-2 w-full overflow-visible rounded-full", className)}
      role="img"
      aria-label={`Day and night: ${phase.label}, ${formatClock(worldClockFromMinute(minute))}`}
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
 * World clock in the HUD. The world clock runs at the configured pace
 * (`world.time_scale`, currently 3× = 8 real hours per world day);
 * `now.world.clock` is leading and falls back to the minute number.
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
  const phaseText = now.world.sleeping ? "Asleep" : phase.label;
  const paceLabel = worldPaceLabel(now.world.time_scale);
  const weatherText = weatherHudText(now.world);
  return (
    <div
      data-testid="world-clock"
      className={cn("panel pointer-events-auto w-[156px] rounded-2xl px-3 py-2 lg:w-full lg:px-4 lg:py-3", className)}
      role="group"
      aria-label={`World clock: day ${now.world.day}, ${clock}, ${phaseText}, ${weatherText}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-display text-2xl leading-none tracking-tight text-hollow-parchment lg:text-4xl">{clock}</span>
        <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/45">Day {now.world.day}</span>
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
          {connected === undefined ? "" : connected ? (transport === "websocket" || transport === "sse" ? "live" : "poll") : "…"}
        </span>
      </div>
      <DayNightBar minute={minute} className="mt-1.5 h-1.5 lg:mt-2 lg:h-2" />
      <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.1em] text-hollow-parchment/75">
        <span data-testid="hud-weather" className="truncate" title={weatherText}>
          {weatherText}
        </span>
        <span className="hidden shrink-0 text-white/35 lg:inline">{paceLabel}</span>
      </div>
    </div>
  );
}
