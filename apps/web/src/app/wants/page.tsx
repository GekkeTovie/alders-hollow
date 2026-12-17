"use client";

import { useState } from "react";
import {
  AdminWantUpdateInputSchema,
  type WantChannel,
  type WantRecord,
  type WantRequestType,
  type WantStatus,
} from "@alders-hollow/shared";
import { ApiError, fetchWants, updateWant } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Icon } from "@/components/Icon";
import { CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, Panel, cn } from "@/components/Ui";

const STATUS_META: Record<WantStatus, { label: string; color: string; icon: string }> = {
  pending: { label: "Pending maker", color: "#FFB84C", icon: "ring" },
  granted: { label: "Granted", color: "#38BDF8", icon: "check" },
  declined: { label: "Declined", color: "#A78BFA", icon: "stop" },
};

const TYPE_LABELS: Record<WantRequestType, string> = {
  tool: "Tool",
  building: "Building",
  api_ingredient: "API ingredient",
  trellis_prop: "Trellis prop",
};

const CHANNEL_LABELS: Record<WantChannel, string> = {
  offering_altar: "Offering altar",
  phone_booth: "Phone booth",
};

function WantStatusBadge({ status }: { status: WantStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]"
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
    <Panel as="article" className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">
            Request #{request.id} · {TYPE_LABELS[request.request_type]} · via {CHANNEL_LABELS[request.channel] ?? request.channel}
          </p>
          <h2 className="mt-1 break-words font-display text-xl leading-snug text-hollow-parchment">{request.title}</h2>
        </div>
        <WantStatusBadge status={request.status} />
      </div>

      <dl className="mt-3 grid gap-2.5 sm:grid-cols-3">
        {(
          [
            ["Why (boredom)", request.reason_boredom],
            ["First experiment", request.first_experiment],
            ["Fit in the town", request.world_fit],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
            <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">{label}</dt>
            <dd className="mt-1 break-words text-[12px] leading-relaxed text-white/65">{value || "—"}</dd>
          </div>
        ))}
      </dl>

      {request.maker_note ? (
        <blockquote className="mt-3 border-l-2 border-hollow-lantern/60 pl-3">
          <p className="break-words font-display text-sm italic leading-relaxed text-hollow-parchment/85">“{request.maker_note}”</p>
          <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-hollow-lantern/55">The Maker</p>
        </blockquote>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[9px] uppercase tracking-[0.1em] text-white/35">
        <span>Day {request.created_day}</span>
        <span aria-hidden="true">·</span>
        <span>Escalation level {request.escalation_level}</span>
        <span aria-hidden="true">·</span>
        <span>{formatDateTime(request.created_at)}</span>
        {request.resolved_at ? (
          <>
            <span aria-hidden="true">·</span>
            <span>Resolved {formatDateTime(request.resolved_at)}</span>
          </>
        ) : null}
      </div>

      {request.status === "pending" ? (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-hollow-lantern/70">Maker decision</p>
          <label htmlFor={`want-note-${request.id}`} className="field-label mt-2">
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
            <span>Letters, digits and simple punctuation</span>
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
      <PageHeader
        eyebrow="Wants · Maker protocol"
        title="What Alder wants built"
        lead="When Alder is bored he can ask the Maker for a tool, a building, an API ingredient or a Trellis prop. The Maker grants or declines each request with a note."
        meta="LIVE · REFRESHES EVERY 15 S"
      />
      <div className={cn(CONTAINER, "max-w-6xl space-y-5 pt-8")}>
        {data ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3 font-mono text-[10px] uppercase tracking-[0.1em] text-white/45">
            <span>
              <span className="text-hollow-parchment">{data.pending_count}</span> pending
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="check" className="h-3.5 w-3.5 text-cyan-300/80" />
              {data.open_slots} open slot{data.open_slots === 1 ? "" : "s"}
            </span>
            <span aria-hidden="true">·</span>
            <span>Cooldown {data.meta.cooldown_cycles} cycles</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name={data.can_submit ? "spark" : "lock"} className="h-3.5 w-3.5 text-hollow-lantern/80" />
              {data.can_submit ? "Alder may submit a new want" : "Alder cannot submit right now"}
            </span>
            <button type="button" onClick={refresh} className="ml-auto inline-flex items-center gap-1.5 text-white/60 transition hover:text-hollow-lantern">
              <Icon name="refresh" className="h-3.5 w-3.5" />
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
