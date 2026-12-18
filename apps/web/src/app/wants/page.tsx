"use client";

import { useState } from "react";
import {
  AdminWantUpdateInputSchema,
  WANT_CHANNEL_LABELS,
  WANT_KIND_META,
  WANT_TYPE_LABELS,
  wantKindOf,
  type WantRecord,
  type WantStatus,
} from "@alders-hollow/shared";
import { ApiError, fetchWants, updateWant } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Icon } from "@/components/Icon";
import { ObservatoryHero, WantsBlueprintVisual } from "@/components/PageVisuals";
import { CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, Panel, cn } from "@/components/Ui";

const STATUS_META: Record<WantStatus, { label: string; color: string; icon: string }> = {
  pending: { label: "Waiting for Maker", color: "#FFB84C", icon: "ring" },
  granted: { label: "Granted", color: "#38BDF8", icon: "check" },
  declined: { label: "Declined", color: "#A78BFA", icon: "stop" },
};

function WantStatusBadge({ status }: { status: WantStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.08em]"
      style={{ borderColor: `${meta.color}55`, backgroundColor: `${meta.color}14`, color: meta.color }}
    >
      <Icon name={meta.icon} className="h-3 w-3" />
      {meta.label}
    </span>
  );
}

function WantCard({
  request,
  onUpdated,
}: {
  request: WantRecord;
  onUpdated: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"granted" | "declined" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const meta = STATUS_META[request.status];
  const kindMeta = WANT_KIND_META[wantKindOf(request.request_type)];

  const submitDecision = async (status: "granted" | "declined") => {
    setError(null);
    setDone(null);
    const parsed = AdminWantUpdateInputSchema.safeParse({ status, maker_note: note.trim() });
    if (!parsed.success) {
      setError("Keep the Maker note under 600 characters.");
      return;
    }
    setBusy(status);
    try {
      await updateWant(request.id, parsed.data);
      setDone(status === "granted" ? "Request granted. Alder will be told." : "Request declined with your note.");
      onUpdated();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel as="article" className="hollow-reveal relative min-w-0 overflow-hidden p-4 sm:p-5">
      <span
        className="absolute inset-y-0 left-0 w-1"
        style={{ backgroundColor: meta.color, opacity: 0.7 }}
        aria-hidden="true"
      />
      <div className="flex flex-wrap items-start justify-between gap-3 pl-1.5">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
            <span>
              Request #{request.id} · {WANT_TYPE_LABELS[request.request_type] ?? request.request_type} · via{" "}
              {WANT_CHANNEL_LABELS[request.channel] ?? request.channel}
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5"
              style={{ borderColor: `${kindMeta.color}55`, color: kindMeta.color, backgroundColor: `${kindMeta.color}12` }}
            >
              <Icon name={kindMeta.icon} className="h-3 w-3" />
              {kindMeta.form_label}
            </span>
          </p>
          <h2 className="mt-1.5 break-words font-display text-2xl leading-snug text-hollow-parchment">{request.title}</h2>
        </div>
        <WantStatusBadge status={request.status} />
      </div>

      <ol className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 pl-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-white/40">
        <li className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5">
          <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" />
          Submitted day {request.created_day}
        </li>
        <li aria-hidden="true" className="text-white/20">→</li>
        <li className={cn("rounded-full border px-2 py-0.5", request.escalation_level > 0 ? "border-hollow-lantern/35 text-hollow-lantern" : "border-white/10")}>
          Escalation {request.escalation_level}
        </li>
        <li aria-hidden="true" className="text-white/20">→</li>
        <li className="rounded-full border px-2 py-0.5" style={{ borderColor: `${meta.color}44`, color: meta.color }}>
          {request.status === "pending" ? "Awaiting decision" : meta.label}
        </li>
      </ol>

      <dl className="mt-4 grid gap-2.5 pl-1.5 sm:grid-cols-3">
        {(
          [
            ["Why he wants it", request.reason_boredom, "spark"],
            ["First experiment", request.first_experiment, "hammer"],
            ["Fit in the Hollow", request.world_fit, "map"],
          ] as const
        ).map(([label, value, icon]) => (
          <div key={label} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <dt className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">
              <Icon name={icon} className="h-3 w-3 text-hollow-lantern/70" />
              {label}
            </dt>
            <dd className="mt-1.5 break-words text-[12px] leading-relaxed text-white/65">{value || "—"}</dd>
          </div>
        ))}
      </dl>

      {request.maker_note ? (
        <blockquote className="mt-4 ml-1.5 border-l-2 border-hollow-lantern/60 pl-3">
          <p className="break-words font-display text-base italic leading-relaxed text-hollow-parchment/85">“{request.maker_note}”</p>
          <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-hollow-lantern/55">The Maker</p>
        </blockquote>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 pl-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-white/35">
        <span>{formatDateTime(request.created_at)}</span>
        {request.resolved_at ? (
          <>
            <span aria-hidden="true">·</span>
            <span>Resolved {formatDateTime(request.resolved_at)}</span>
          </>
        ) : null}
      </div>

      {request.status === "pending" ? (
        <div className="mt-4 ml-1.5 rounded-xl border border-hollow-lantern/20 bg-hollow-lantern/[0.035] p-3 sm:p-4">
          <p className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em] text-hollow-lantern/80">
            <Icon name="hammer" className="h-3.5 w-3.5" />
            Maker decision
          </p>
          <label htmlFor={`want-note-${request.id}`} className="field-label mt-2.5">
            Note for Alder (optional)
          </label>
          <textarea
            id={`want-note-${request.id}`}
            rows={2}
            maxLength={600}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="e.g. Granted: I will add a small tool at the atelier this week."
            className="field min-h-[64px] resize-y !py-2 !text-xs leading-relaxed"
            disabled={busy !== null}
          />
          <div className="mt-1 flex items-center justify-between font-mono text-[9px] text-white/30">
            <span>Optional note shown to Alder</span>
            <span>{note.length}/600</span>
          </div>
          {error ? (
            <p role="alert" className="mt-2 rounded-xl border border-violet-300/25 bg-violet-300/[0.06] px-3 py-2 text-[11px] text-violet-100/90">
              {error}
            </p>
          ) : null}
          {done ? (
            <p role="status" className="mt-2 rounded-xl border border-cyan-300/25 bg-cyan-300/[0.06] px-3 py-2 text-[11px] text-cyan-100/90">
              {done}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid={`want-grant-${request.id}`}
              onClick={() => void submitDecision("granted")}
              disabled={busy !== null}
              className="btn-primary min-h-[40px] !px-3.5 !py-2 !text-xs"
            >
              <Icon name="check" className="h-3.5 w-3.5" />
              {busy === "granted" ? "Granting…" : "Grant request"}
            </button>
            <button
              type="button"
              data-testid={`want-decline-${request.id}`}
              onClick={() => void submitDecision("declined")}
              disabled={busy !== null}
              className="btn-ghost min-h-[40px] !px-3.5 !py-2 !text-xs"
            >
              <Icon name="stop" className="h-3.5 w-3.5" />
              {busy === "declined" ? "Declining…" : "Decline"}
            </button>
          </div>
        </div>
      ) : null}
    </Panel>
  );
}

export default function WantsPage() {
  const { data, loading, error, refresh } = usePolled(fetchWants, 15000);

  return (
    <div className="pb-24">
      <ObservatoryHero
        eyebrow="Wants · Maker protocol"
        title="What Alder wants built"
        lead="When Alder has a wish he walks to the Bounty Board and pins a card: a photograph, something to make, a drawing, or something else. The Maker grants or declines each request with a note."
        visual={<WantsBlueprintVisual pending={data?.pending_count ?? 0} slots={data?.open_slots ?? 0} />}
        meta={
          <>
            <span>Live · refreshes every 15 s</span>
            <span aria-hidden="true">·</span>
            <span>Maker decides</span>
          </>
        }
      />

      <div className={cn(CONTAINER, "max-w-5xl space-y-6 pt-8")}>
        {data ? (
          <div className="hollow-reveal hollow-reveal-delay-1 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Pending", value: data.pending_count, sub: "waiting for the Maker", icon: "ring", color: "#FFB84C" },
              { label: "Open slots", value: data.open_slots, sub: "room for new wants", icon: "check", color: "#38BDF8" },
              { label: "Cooldown", value: `${data.meta.cooldown_cycles}`, sub: "cycles between asks", icon: "refresh", color: "#A78BFA" },
              {
                label: "Can ask now",
                value: data.can_submit ? "Yes" : "No",
                sub: data.can_submit ? "Alder may submit a want" : "Alder cannot submit right now",
                icon: data.can_submit ? "spark" : "lock",
                color: data.can_submit ? "#38BDF8" : "#7C8FA6",
              },
            ].map((stat) => (
              <Panel key={stat.label} className="min-w-0 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">{stat.label}</p>
                  <Icon name={stat.icon} className="h-3.5 w-3.5" style={{ color: stat.color }} />
                </div>
                <p className="mt-1.5 font-display text-3xl leading-none tabular-nums" style={{ color: stat.color }}>
                  {stat.value}
                </p>
                <p className="mt-2 text-[10px] leading-relaxed text-white/40">{stat.sub}</p>
              </Panel>
            ))}
          </div>
        ) : null}

        <Panel className="hollow-reveal hollow-reveal-delay-2 p-4">
          <p className="eyebrow">Bounty Board forms</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-4">
            {Object.values(WANT_KIND_META).map((kind) => (
              <div
                key={kind.label}
                className="rounded-xl border border-white/10 bg-white/[0.02] p-3"
                style={{ borderColor: `${kind.color}33` }}
              >
                <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em]" style={{ color: kind.color }}>
                  <Icon name={kind.icon} className="h-3.5 w-3.5" />
                  {kind.label}
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-white/55">{kind.hint}</p>
              </div>
            ))}
          </div>
        </Panel>

        {data ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-white/40">
              <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern hollow-blink" aria-hidden="true" />
              Maker desk · {data.requests.length} request{data.requests.length === 1 ? "" : "s"}
            </p>
            <button
              type="button"
              onClick={refresh}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] px-3.5 font-mono text-[10px] uppercase tracking-[0.1em] text-white/60 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern"
            >
              <Icon name="refresh" className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              Refresh
            </button>
          </div>
        ) : null}

        {error && !data ? <ErrorBlock message={`Wants could not be read. ${error}`} onRetry={refresh} /> : null}
        {loading && !data ? <LoadingBlock label="Reading Alder's wants…" /> : null}
        {data && data.requests.length === 0 ? (
          <EmptyBlock title="No wants yet">
            When Alder gets bored enough, his next Maker request appears here for approval.
          </EmptyBlock>
        ) : null}
        {data && data.requests.length > 0 ? (
          <div className="space-y-4">
            {data.requests.map((request) => (
              <WantCard key={request.id} request={request} onUpdated={refresh} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
