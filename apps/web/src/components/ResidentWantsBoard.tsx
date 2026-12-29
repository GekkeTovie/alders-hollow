"use client";

import { useMemo } from "react";
import type { ResidentWantRecord, ResidentWantStatus, ResidentWantsResponse } from "@alders-hollow/shared";
import {
  buildResidentWantsView,
  needPercent,
  wantNeedLabel,
  wantStatusLabel,
} from "@/lib/residentWantsView";
import { Icon } from "./Icon";
import { cn } from "./Ui";

const STATUS_STYLES: Record<ResidentWantStatus, string> = {
  planned: "border-sky-300/35 bg-sky-300/10 text-sky-100",
  active: "border-hollow-lantern/45 bg-hollow-lantern/10 text-hollow-lantern",
  fulfilled: "border-emerald-300/35 bg-emerald-300/10 text-emerald-100",
  blocked: "border-[#D08770]/45 bg-[#D08770]/10 text-[#f2c8b8]",
  expired: "border-white/15 bg-white/[0.04] text-white/60",
};

function WantRow({ want }: { want: ResidentWantRecord }) {
  const steps = Array.isArray(want.plan) ? want.plan : [];
  return (
    <li
      data-testid={`resident-want-${want.id}`}
      className="rounded-lg border border-[rgba(232,217,184,0.14)] bg-[#0f1116] p-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[rgba(232,217,184,0.58)]">
            {want.resident_name} · {wantNeedLabel(want.need_key)}
          </p>
          <h3 className="mt-1 break-words text-sm font-semibold leading-snug text-hollow-parchment">{want.title}</h3>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em]",
            STATUS_STYLES[want.status],
          )}
        >
          {wantStatusLabel(want.status)}
        </span>
      </div>
      {steps.length > 0 ? (
        <ol className="mt-2 space-y-1 border-l border-[rgba(255,184,76,0.35)] pl-2.5 text-[12px] leading-relaxed text-[rgba(232,217,184,0.78)]">
          {steps.map((step) => (
            <li key={step.index} className={step.index < want.current_step ? "text-emerald-100/80" : ""}>
              <span className="font-mono text-[10px] text-[rgba(232,217,184,0.5)]">
                {step.index + 1}. {step.action_id}
              </span>{" "}
              at {step.location_id}
            </li>
          ))}
        </ol>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[rgba(232,217,184,0.62)]">
        <span>Zone: {want.zone_id ?? "open ground"}</span>
        <span>Day {want.created_day}</span>
        {want.status === "blocked" && want.reason ? <span>Reason: {want.reason}</span> : null}
        {want.status === "active" && want.plan[want.current_step] ? (
          <span>
            Step {Math.min(want.current_step + 1, want.plan.length)}/{want.plan.length} ·{" "}
            {Math.min(100, Math.round((want.progress_sec / Math.max(1, want.plan[want.current_step]!.duration_sec)) * 100))}%
          </span>
        ) : null}
      </div>
      {want.reaction ? (
        <p className="mt-2 border-t border-[rgba(232,217,184,0.1)] pt-2 text-[12px] italic leading-relaxed text-[rgba(232,217,184,0.8)]">
          “{want.reaction}”
        </p>
      ) : null}
    </li>
  );
}

export function ResidentWantsBoard({
  data,
  loading,
  error,
  refresh,
}: {
  data: ResidentWantsResponse | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}) {
  const view = useMemo(() => buildResidentWantsView(data), [data]);

  return (
    <section
      className="rounded-xl border border-[rgba(232,217,184,0.16)] bg-[#111318] p-4 sm:p-5"
      aria-labelledby="resident-wants-title"
      data-testid="resident-wants-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
            Residents · plan &amp; act
          </p>
          <h2 id="resident-wants-title" className="mt-1.5 font-display text-2xl text-hollow-parchment">
            Their own wants, from real needs and actions
          </h2>
          <p className="mt-1.5 max-w-3xl text-[12px] leading-relaxed text-[rgba(232,217,184,0.66)]">
            Alder, Tik and Echo pick a low need, choose a real town action in an unlocked zone, and follow their plan.
            Alder&apos;s steps run on the action queue with source <code className="font-mono">want_plan</code>; no LLM
            call is spent per step. Blocked zones and failed starts are recorded with a reason and a reaction.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {view ? (
            <span className="rounded-full border border-[rgba(232,217,184,0.2)] px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[rgba(232,217,184,0.72)]">
              {view.activeCount} active · {view.fulfilledCount} fulfilled
            </span>
          ) : null}
          <button type="button" onClick={refresh} className="btn-ghost !min-h-[40px]">
            <Icon name="refresh" className={cn("h-4 w-4", loading && "animate-spin")} />
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {error && view ? (
        <p role="alert" className="mt-3 rounded-lg border border-[#D08770]/45 bg-[#D08770]/10 px-3 py-2 text-sm text-[#f2c8b8]">
          Could not refresh resident wants: {error}
        </p>
      ) : null}
      {error && !view ? (
        <p role="alert" className="mt-3 rounded-lg border border-[#D08770]/45 bg-[#D08770]/10 px-3 py-2 text-sm text-[#f2c8b8]">
          Resident wants unavailable: {error}
        </p>
      ) : null}
      {!view && loading ? (
        <p className="mt-4 text-sm text-[rgba(232,217,184,0.65)]">Reading residents&apos; plans…</p>
      ) : null}

      {view ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3" data-testid="resident-cards">
            {view.cards.map(({ resident, activeWant, recent }) => (
              <article
                key={resident.id}
                data-testid={`resident-card-${resident.id}`}
                className="flex min-w-0 flex-col rounded-lg border border-[rgba(232,217,184,0.14)] bg-[#0f1116] p-3.5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg text-hollow-parchment">{resident.name}</h3>
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.55)]">
                    {resident.kind}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[rgba(232,217,184,0.6)]">{resident.role}</p>
                <p className="mt-2 text-[12px] leading-snug text-[rgba(232,217,184,0.82)]">
                  {activeWant ? (
                    <>
                      <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-hollow-lantern">
                        {wantStatusLabel(activeWant.status)} ·{" "}
                      </span>
                      {activeWant.title}
                    </>
                  ) : (
                    <span className="text-[rgba(232,217,184,0.55)]">No active want; waiting for a need to pull.</span>
                  )}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Object.entries(resident.needs).map(([key, value]) => {
                    const percent = needPercent(value);
                    if (percent === null) return null;
                    return (
                      <span
                        key={key}
                        className="rounded-full border border-[rgba(232,217,184,0.14)] px-2 py-0.5 text-[10px] text-[rgba(232,217,184,0.7)]"
                      >
                        {needNeed(key)} {percent}%
                      </span>
                    );
                  })}
                </div>
                {resident.last_reaction ? (
                  <p className="mt-2 text-[11px] italic leading-relaxed text-[rgba(232,217,184,0.65)]">
                    “{resident.last_reaction}”
                  </p>
                ) : null}
                {recent.length > 0 ? (
                  <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.08em] text-[rgba(232,217,184,0.45)]">
                    {recent.length} recent plan{recent.length === 1 ? "" : "s"}
                  </p>
                ) : null}
              </article>
            ))}
          </div>

          {view.recent.length > 0 ? (
            <ul className="mt-4 space-y-2" data-testid="resident-wants-list">
              {view.recent.map((want) => (
                <WantRow key={want.id} want={want} />
              ))}
            </ul>
          ) : (
            <p className="mt-4 rounded-lg border border-dashed border-[rgba(232,217,184,0.2)] px-4 py-5 text-center text-sm text-[rgba(232,217,184,0.65)]">
              No resident plans recorded yet. When a need drops, Alder, Tik or Echo writes a want here.
            </p>
          )}
        </>
      ) : null}
    </section>
  );
}

function needNeed(key: string): string {
  return wantNeedLabel(key);
}
