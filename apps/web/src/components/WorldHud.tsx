"use client";

import type { NowResponse } from "@alders-hollow/shared";
import type { LiveSpeech } from "@/lib/useWorldSocket";
import { locationShortName } from "@/lib/config";
import { clamp, formatClock, worldClockFromMinute } from "@/lib/format";
import { buildHudNeeds, speechVisible } from "@/lib/hud";
import { cameraModeLabel, type CameraMode } from "@/lib/worldControls";
import { Icon } from "./Icon";
import { cn } from "./Ui";

export function doingText(now: NowResponse): string {
  if (!now.doing.action) return now.world.sleeping ? "Asleep in The Roost" : "Thinking quietly";
  return now.doing.label || "Busy";
}

export function doingProgress(now: NowResponse, nowMs: number): number | null {
  if (typeof now.doing.progress_percent === "number" && Number.isFinite(now.doing.progress_percent)) {
    return clamp(now.doing.progress_percent / 100);
  }
  if (typeof now.doing.progress === "number" && Number.isFinite(now.doing.progress)) {
    return clamp(now.doing.progress);
  }
  if (!now.doing.started_at || !now.doing.ends_at) return null;
  const start = Date.parse(now.doing.started_at);
  const end = Date.parse(now.doing.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return clamp((nowMs - start) / (end - start));
}

export function worldClockText(now: NowResponse): string {
  return `Day ${now.world.day} · ${formatClock(now.world.clock || worldClockFromMinute(now.world.minute))}`;
}

const SHORT_NEED_LABELS: Record<string, string> = {
  rest: "Rest",
  curiosity: "Curious",
  social: "Social",
  expression: "Express",
  quiet: "Quiet",
  food: "Food",
  stimulation: "Stim",
};

function NeedBar({ percent, missing }: { percent: number; missing: boolean }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
      <div
        className={cn("h-full rounded-full transition-[width] duration-700 ease-out", missing ? "bg-rose-300" : "bg-hollow-lantern")}
        style={{ width: `${clamp(percent / 100) * 100}%` }}
      />
    </div>
  );
}

/** Desktop needs board: all seven needs with explicit percentages. */
export function NeedsBoard({ now }: { now: NowResponse }) {
  const needs = buildHudNeeds(now.needs, now.need_meta);
  const missing = needs.filter((need) => need.missing);
  return (
    <section data-testid="world-needs-board" aria-label="Alder's needs" className="world-card rounded-[20px] px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-[17px] leading-none text-hollow-parchment">Needs</h2>
        <span className="text-[11px] text-white/45">
          {missing.length === 0 ? "All steady" : `Low: ${missing.map((need) => SHORT_NEED_LABELS[need.key] ?? need.label).join(", ")}`}
        </span>
      </div>
      <ul className="mt-2.5 space-y-2">
        {needs.map((need) => (
          <li key={need.key} className="grid grid-cols-[62px_minmax(0,1fr)_38px] items-center gap-2.5">
            <span className={cn("text-[12px] leading-none", need.missing ? "text-rose-200" : "text-hollow-parchment/75")}>
              {need.label}
            </span>
            <NeedBar percent={need.percent} missing={need.missing} />
            <span
              className={cn(
                "text-right font-mono text-[11px] leading-none tabular-nums",
                need.missing ? "text-rose-200" : "text-hollow-parchment/80",
              )}
            >
              {need.percent}%
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Alder now: location, action, explicit progress percentage and tempo. */
export function AlderNowCard({
  now,
  nowMs,
  cameraMode,
  onCycleCamera,
  onOpenShrine,
  className,
}: {
  now: NowResponse;
  nowMs: number;
  cameraMode: CameraMode;
  onCycleCamera: () => void;
  onOpenShrine: () => void;
  className?: string;
}) {
  const progress = doingProgress(now, nowMs);
  const percent = progress === null ? null : Math.round(progress * 100);
  return (
    <section data-testid="action-card" className={cn("world-card pointer-events-auto rounded-[20px] px-4 py-3.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 text-[12px] text-hollow-lantern">
          <span className={cn("h-1.5 w-1.5 rounded-full", now.world.sleeping ? "bg-hollow-parchment/60" : "bg-hollow-lantern hollow-blink")} aria-hidden="true" />
          {now.world.sleeping ? "Resting" : "Alder is doing"}
        </p>
        <p className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-white/50">
          <Icon name="map" className="h-3.5 w-3.5 shrink-0 opacity-70" />
          <span className="truncate">{locationShortName(now.position.location)}</span>
        </p>
      </div>
      <h2 className="mt-1.5 break-words font-display text-[21px] leading-[1.15] text-hollow-parchment">{doingText(now)}</h2>
      {progress !== null ? (
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-white/45">{now.world.sleeping ? "Resting" : "Progress"}</span>
            <span data-testid="action-percent" className="font-mono text-[12px] tabular-nums text-hollow-parchment/85">
              {percent}%
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div
              className={cn("h-full rounded-full transition-[width] duration-700 ease-out", now.world.sleeping ? "bg-hollow-parchment" : "bg-hollow-lantern")}
              style={{ width: `${(progress ?? 0) * 100}%` }}
            />
          </div>
        </div>
      ) : null}
      {now.tempo ? (
        <p className="mt-2.5 text-[11px] leading-snug text-white/45">
          {now.doing.mode === "pause" ? (now.doing.micro?.rest ? "Rest pause" : "Pause") : "Tempo"}: {now.tempo.label} ·{" "}
          {now.tempo.actions_last_hour}/{now.tempo.hourly_action_budget} actions this hour
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="world-camera-cycle"
          onClick={onCycleCamera}
          aria-label={`Switch camera (now ${cameraModeLabel(cameraMode)})`}
          title={`Switch camera (now ${cameraModeLabel(cameraMode)})`}
          className="world-btn"
        >
          <Icon name="camera" className="h-3.5 w-3.5" />
          {cameraModeLabel(cameraMode)}
        </button>
        <button type="button" data-testid="world-open-shrine" onClick={onOpenShrine} className="world-btn world-btn-accent">
          Leave a note at the altar
          {now.active_offering_count > 0 ? ` (${now.active_offering_count})` : ""}
        </button>
      </div>
    </section>
  );
}

/** Current thought and speech, foregrounded in the HUD. */
export function CurrentVoice({
  now,
  liveSpeech,
  nowMs,
  className,
}: {
  now: NowResponse;
  liveSpeech: LiveSpeech | null;
  nowMs: number;
  className?: string;
}) {
  const live = liveSpeech && speechVisible(liveSpeech.text, liveSpeech.expiresAt, nowMs) ? liveSpeech : null;
  const speech = live?.text ?? (speechVisible(now.speech, now.speech_expires_at, nowMs) ? (now.speech as string) : null);
  const thought = now.thought?.trim() ? now.thought.trim() : null;
  if (!speech && !thought) return null;
  return (
    <section data-testid="world-current-voice" aria-label="Alder's thoughts and speech" className={cn("world-card rounded-[20px] px-4 py-3.5", className)}>
      <p className="text-[11px] text-white/45">{worldClockText(now)}</p>
      {speech ? (
        <div className="mt-2">
          <p className="text-[11px] text-hollow-lantern">Says out loud</p>
          <p className="mt-0.5 break-words font-display text-[17px] italic leading-snug text-hollow-parchment">“{speech}”</p>
        </div>
      ) : null}
      {thought ? (
        <div className={speech ? "mt-2.5 border-t border-white/10 pt-2.5" : "mt-2"}>
          <p className="text-[11px] text-white/45">Thinks</p>
          <p className="mt-0.5 break-words text-[13px] leading-relaxed text-hollow-parchment/85">{thought}</p>
        </div>
      ) : null}
    </section>
  );
}

/** Compact Alder card for 390 px screens: action, percentage, needs strip and current line. */
export function MobileNowCard({
  now,
  nowMs,
  liveSpeech,
  onOpenBehavior,
  onOpenLog,
  className,
}: {
  now: NowResponse;
  nowMs: number;
  liveSpeech: LiveSpeech | null;
  onOpenBehavior: () => void;
  onOpenLog: () => void;
  className?: string;
}) {
  const progress = doingProgress(now, nowMs);
  const percent = progress === null ? null : Math.round(progress * 100);
  const needs = buildHudNeeds(now.needs, now.need_meta);
  const live = liveSpeech && speechVisible(liveSpeech.text, liveSpeech.expiresAt, nowMs) ? liveSpeech : null;
  const speech = live?.text ?? (speechVisible(now.speech, now.speech_expires_at, nowMs) ? (now.speech as string) : null);
  const thought = now.thought?.trim() || null;
  const voice = speech ? { label: "Says", text: speech } : thought ? { label: "Thinks", text: thought } : null;
  return (
    <section className={cn("world-card overflow-hidden rounded-[18px]", className)} aria-label="Alder now">
      <button
        type="button"
        onClick={onOpenBehavior}
        className="block w-full px-3.5 pb-2.5 pt-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-hollow-lantern/55"
        aria-label={`What Alder is doing: ${doingText(now)}. Open details.`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-hollow-lantern">
            <span className={cn("h-1.5 w-1.5 rounded-full", now.world.sleeping ? "bg-hollow-parchment/60" : "bg-hollow-lantern")} aria-hidden="true" />
            {locationShortName(now.position.location)}
          </span>
          {percent !== null ? (
            <span data-testid="action-percent-mobile" className="font-mono text-[12px] tabular-nums text-hollow-parchment/85">
              {percent}%
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 truncate font-display text-[19px] leading-tight text-hollow-parchment">{doingText(now)}</p>
        {progress !== null ? (
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div
              className={cn("h-full rounded-full transition-[width] duration-700 ease-out", now.world.sleeping ? "bg-hollow-parchment" : "bg-hollow-lantern")}
              style={{ width: `${progress * 100}%` }}
            />
          </div>
        ) : null}
        <div className="mt-2.5 grid grid-cols-4 gap-x-2 gap-y-2" data-testid="world-needs-mobile">
          {needs.map((need) => (
            <div key={need.key} className="min-w-0">
              <p className="whitespace-nowrap text-[10px] leading-none text-white/50">{need.label}</p>
              <div className="mt-1">
                <NeedBar percent={need.percent} missing={need.missing} />
              </div>
              <p className={cn("mt-1 font-mono text-[9px] leading-none tabular-nums", need.missing ? "text-rose-200" : "text-hollow-parchment/70")}>
                {need.percent}%
              </p>
            </div>
          ))}
        </div>
      </button>
      {voice ? (
        <button
          type="button"
          onClick={onOpenLog}
          className="flex min-h-[44px] w-full items-center border-t border-white/10 px-3.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-hollow-lantern/55"
          aria-label={`Open log. ${voice.label}: ${voice.text}`}
        >
          <p className="line-clamp-2 break-words text-[12px] leading-snug text-hollow-parchment/80">
            <span className="text-hollow-lantern/85">{voice.label}: </span>
            {voice.label === "Says" ? `“${voice.text}”` : voice.text}
          </p>
        </button>
      ) : null}
    </section>
  );
}

/** Round tool icon button used in the top-right toolbars. */
export function HudToolButton({
  testId,
  label,
  onClick,
  pressed,
  disabled,
  children,
}: {
  testId: string;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "world-tool pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-40",
        pressed && "border-hollow-lantern/60 bg-hollow-lantern/20 text-hollow-lantern",
      )}
    >
      {children}
    </button>
  );
}
