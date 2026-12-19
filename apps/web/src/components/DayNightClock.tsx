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
      className={cn("relative h-1.5 w-full overflow-visible rounded-full", className)}
      role="img"
      aria-label={`Day and night: ${phase.label}, ${formatClock(worldClockFromMinute(minute))}`}
      style={{
        background:
          "linear-gradient(90deg, #0E131F 0%, #172038 17%, #6b5c8a 24%, #7C8FA6 40%, #7C8FA6 65%, #b07d5e 74%, #2B2438 84%, #0E131F 100%)",
        boxShadow: "inset 0 0 0 1px rgba(232,217,184,0.14)",
      }}
    >
      <span
        aria-hidden="true"
        className="absolute top-1/2 flex h-3 w-3 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-hollow-ink/70 bg-hollow-lantern text-[7px] leading-none text-hollow-ink shadow-[0_0_10px_rgba(255,184,76,0.7)]"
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
  const liveLabel =
    connected === undefined ? null : connected ? (transport === "websocket" || transport === "sse" ? "Live" : "Polling") : "Connecting";
  return (
    <div
      data-testid="world-clock"
      className={cn("world-card pointer-events-auto w-[190px] rounded-[20px] px-3.5 py-3 sm:w-[210px] lg:w-full lg:px-4 lg:py-3.5", className)}
      role="group"
      aria-label={`World clock: day ${now.world.day}, ${clock}, ${phaseText}, ${weatherText}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] leading-none text-hollow-parchment/55">Day {now.world.day}</p>
          <p className="mt-1 font-display text-[30px] leading-none tracking-tight text-hollow-parchment tabular-nums lg:text-[38px]">
            {clock}
          </p>
        </div>
        <div className="min-w-0 pt-0.5 text-right">
          <p className="text-[12px] leading-tight text-hollow-lantern lg:text-[13px]">{phaseText}</p>
          <p data-testid="hud-weather" className="mt-0.5 truncate text-[11px] leading-tight text-white/50" title={weatherText}>
            {weatherText}
          </p>
        </div>
      </div>
      <DayNightBar minute={minute} className="mt-2.5 lg:mt-3" />
      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] leading-none text-hollow-parchment/50 lg:text-[11px]">
        <span>{paceLabel}</span>
        {liveLabel ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className={cn("inline-block h-1.5 w-1.5 rounded-full", connected ? "bg-hollow-lantern" : "bg-white/30")}
              aria-hidden="true"
            />
            {liveLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}
