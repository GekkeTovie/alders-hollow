"use client";

import { useMemo } from "react";
import type { FeedItem, NowResponse } from "@alders-hollow/shared";
import { actionLabel, locationName } from "@/lib/config";
import { formatClock, sourceMeta, worldClockFromMinute } from "@/lib/format";
import { formatWorldClockLabel, logActionTitle, speechVisible } from "@/lib/hud";
import type { LiveSpeech } from "@/lib/useWorldSocket";
import { cn } from "./Ui";

type VoiceKind = "speech" | "thought" | "help" | "action";

interface VoiceEntry {
  key: string;
  day: number;
  clock: string;
  text: string;
  kind: VoiceKind;
  speech?: string | null;
  why?: string | null;
  source?: string | null;
  where?: string | null;
  limitHit?: string | null;
  limitMessage?: string | null;
}

const KIND_LABELS: Record<VoiceKind, string> = {
  speech: "Speech",
  thought: "Thought",
  help: "Favour",
  action: "Action",
};

const KIND_TONES: Record<VoiceKind, string> = {
  speech: "border-hollow-lantern/35 bg-hollow-lantern/10 text-hollow-lantern",
  thought: "border-white/10 bg-white/[0.04] text-white/55",
  help: "border-teal-300/25 bg-teal-300/10 text-teal-200",
  action: "border-sky-300/20 bg-sky-300/10 text-sky-100/80",
};

function feedKind(item: FeedItem): VoiceKind {
  if (item.action_type === "speak_aloud") return "speech";
  if (item.action_type.startsWith("help_")) return "help";
  return "action";
}

export function VoiceLog({
  now,
  feed,
  liveSpeech,
  nowMs,
  className,
  showCurrent = true,
  hideHeader = false,
}: {
  now: NowResponse | null;
  feed: FeedItem[];
  liveSpeech: LiveSpeech | null;
  nowMs?: number;
  className?: string;
  showCurrent?: boolean;
  hideHeader?: boolean;
}) {
  const stamp = nowMs ?? Date.now();
  const entries = useMemo<VoiceEntry[]>(() => {
    const list: VoiceEntry[] = [];
    const seen = new Set<string>();
    const push = (entry: VoiceEntry) => {
      const dedupe = `${entry.day}|${entry.clock}|${entry.text}|${entry.speech ?? ""}`;
      if (seen.has(dedupe)) return;
      seen.add(dedupe);
      list.push(entry);
    };

    if (liveSpeech && speechVisible(liveSpeech.text, liveSpeech.expiresAt, stamp)) {
      push({
        key: "live-speech",
        day: liveSpeech.worldDay,
        clock: worldClockFromMinute(liveSpeech.worldMinute),
        text: liveSpeech.text,
        kind: "speech",
      });
    } else if (showCurrent && now && speechVisible(now.speech, now.speech_expires_at, stamp)) {
      push({
        key: "now-speech",
        day: now.world.day,
        clock: formatClock(now.world.clock || worldClockFromMinute(now.world.minute)),
        text: now.speech ?? "",
        kind: "speech",
      });
    }

    if (showCurrent && now?.thought) {
      push({
        key: "now-thought",
        day: now.world.day,
        clock: formatClock(now.world.clock || worldClockFromMinute(now.world.minute)),
        text: now.thought,
        kind: "thought",
      });
    }

    for (const item of feed) {
      const kind = feedKind(item);
      const payload = item.payload ?? {};
      const interaction = typeof payload.interaction === "string" ? payload.interaction : null;
      const payloadLabel = item.action_type === "interact_with_prop" && interaction ? actionLabel(interaction) : actionLabel(item.action_type);
      const title = logActionTitle(item, payloadLabel);
      const limitHit = typeof payload.limit_hit === "string" ? payload.limit_hit : null;
      const limitMessage = typeof payload.limit_message === "string" ? payload.limit_message : null;
      const speech = item.speech && item.speech !== title && item.speech !== limitMessage ? item.speech : null;
      push({
        key: `feed-${item.id}`,
        day: item.world_day,
        clock: worldClockFromMinute(item.world_minute),
        text: limitHit ? `${title} · crafting limit reached` : title,
        kind,
        speech: limitHit ? limitMessage ?? speech : speech,
        why: item.why,
        source: item.source,
        where: item.target_location ? locationName(item.target_location) : null,
        limitHit,
        limitMessage,
      });
    }
    return list.slice(0, 28);
  }, [feed, liveSpeech, now, showCurrent, stamp]);

  return (
    <div className={cn("flex min-h-0 flex-col", className)} data-testid="voice-log">
      {!hideHeader ? (
        <div className="flex items-baseline justify-between gap-2 px-1 pb-2">
          <h2 className="font-display text-[17px] leading-none text-hollow-parchment">Log</h2>
          <span className="text-[11px] text-white/40">World time</span>
        </div>
      ) : null}
      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-xs leading-relaxed text-white/45">
          No speech or steps yet. As soon as Alder says or does something, it appears here with world time and day.
        </p>
      ) : (
        <ol className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
          {entries.map((entry) => {
            const source = entry.source ? sourceMeta(entry.source) : null;
            return (
              <li
                key={entry.key}
                className={cn(
                  "rounded-[13px] border px-2.5 py-2 text-xs leading-relaxed",
                  entry.kind === "speech"
                    ? "border-hollow-lantern/25 bg-hollow-lantern/[0.07]"
                    : "border-white/[0.07] bg-white/[0.02]",
                )}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] tabular-nums text-white/45">
                    {formatWorldClockLabel(entry.clock, entry.day)}
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-1.5 py-0.5 text-[9px] leading-none",
                      KIND_TONES[entry.kind],
                    )}
                  >
                    {KIND_LABELS[entry.kind]}
                  </span>
                  {entry.where ? <span className="truncate text-[10px] text-white/35">{entry.where}</span> : null}
                  {entry.limitHit ? (
                    <span
                      data-testid="voice-limit-badge"
                      className="rounded-full border border-amber-300/40 bg-amber-300/10 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em] text-amber-100"
                    >
                      Limit
                    </span>
                  ) : null}
                  {source ? (
                    <span className="ml-auto text-[9px] text-white/25">{source.label}</span>
                  ) : null}
                </div>
                <p className="mt-1 break-words text-white/80">
                  {entry.kind === "speech" ? `“${entry.text}”` : entry.text}
                </p>
                {entry.speech ? (
                  <p className="mt-1 break-words border-l-2 border-hollow-lantern/45 pl-2 font-display italic text-hollow-parchment/75">
                    “{entry.speech}”
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
