"use client";

import { useState, type CSSProperties } from "react";
import {
  AdminWantUpdateInputSchema,
  WANT_CHANNEL_LABELS,
  WANT_KIND_META,
  WANT_TYPE_LABELS,
  wantKindOf,
  type BountyBoardCard,
  type WantStatus,
} from "@alders-hollow/shared";
import { ApiError, updateWant } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import {
  WANT_STATUS_ORDER,
  WANT_STATUS_VIEW,
  type WantsView,
} from "@/lib/wantsView";
import { Icon } from "@/components/Icon";
import { cn } from "@/components/Ui";
import styles from "@/app/wants/wants.module.css";

const FORM_ACCENTS: Record<string, string> = {
  photo: "#D8C7A4",
  make: "#FFB84C",
  draw: "#C1762F",
  something_else: "#B7A27C",
};

function formLabel(request: BountyBoardCard): string {
  if (request.form_label) return request.form_label;
  const kind = request.kind ?? wantKindOf(request.request_type);
  return WANT_TYPE_LABELS[request.request_type] ?? WANT_KIND_META[kind].label;
}

export function StatusBadge({ status }: { status: WantStatus }) {
  const meta = WANT_STATUS_VIEW[status];
  return (
    <span
      data-testid={`want-status-${status}`}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]"
      style={{ borderColor: `${meta.color}66`, backgroundColor: `${meta.color}14`, color: meta.color }}
    >
      <Icon name={meta.icon} className="h-3.5 w-3.5 shrink-0" />
      {meta.label}
    </span>
  );
}

/** Static ring: open request slots out of the maximum. No looping animation. */
export function SlotRing({
  open,
  max,
  pending,
}: {
  open: number;
  max: number;
  pending: number;
}) {
  const safeMax = Math.max(1, max);
  const ratio = Math.max(0, Math.min(1, open / safeMax));
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const target = circumference * (1 - ratio);
  const ringStyle = {
    "--ring-circ": `${circumference}`,
    "--ring-target": `${target}`,
  } as CSSProperties;

  return (
    <div
      className={styles.ringWrap}
      data-testid="slots-ring"
      role="img"
      aria-label={`${open} of ${max} request slots open, ${pending} waiting for the Maker`}
    >
      <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0" aria-hidden="true">
        <circle cx="28" cy="28" r={radius} fill="none" stroke="rgba(232,217,184,0.16)" strokeWidth="5" />
        <circle
          className={styles.ringArc}
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke="#FFB84C"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={target}
          transform="rotate(-90 28 28)"
          style={ringStyle}
        />
      </svg>
      <div className="min-w-0">
        <p className="font-display text-xl leading-none text-hollow-parchment tabular-nums">
          {open}
          <span className="text-[13px] font-normal text-[rgba(232,217,184,0.62)]">/{safeMax}</span>
        </p>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.62)]">slots open</p>
        <p className="mt-0.5 text-[11px] text-[rgba(232,217,184,0.66)]">{pending} waiting</p>
      </div>
    </div>
  );
}

/** Static blueprint plate: a plan of the Maker's desk with a pinned request slip. */
export function WorkbenchPlate({ view }: { view: WantsView }) {
  const { pending, granted, declined } = view.counts;
  const { meta, slots } = view;

  return (
    <div className={cn(styles.plate, "p-4 sm:p-5")}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[rgba(232,217,184,0.66)]">
          Workbench plan · Bounty Board
        </p>
        <span className="font-mono text-[11px] text-[rgba(232,217,184,0.5)]">Plate IV</span>
      </div>

      <svg
        viewBox="0 0 360 176"
        className="h-auto w-full"
        role="img"
        aria-label="Blueprint of the Maker's workbench: one request slip pinned above a bench with a hammer, a measuring rule and the open slot ledger."
      >
        <defs>
          <pattern id="want-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(232,217,184,0.22)" strokeWidth="1" />
          </pattern>
        </defs>

        <path d="M14 142 H 346" stroke="rgba(232,217,184,0.34)" strokeWidth="1.2" />
        <path d="M14 148 H 346" stroke="rgba(232,217,184,0.12)" strokeWidth="1" />
        {[20, 60, 100, 140, 180, 220, 260, 300, 340].map((x) => (
          <path key={x} d={`M${x} 142 V ${x % 40 === 20 ? 151 : 148}`} stroke="rgba(232,217,184,0.34)" strokeWidth="1" />
        ))}
        <text x="180" y="165" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fill="rgba(232,217,184,0.55)">
          bench 240 cm · tools rest here
        </text>

        <g transform="rotate(-2 128 68)">
          <rect x="48" y="28" width="160" height="92" rx="4" fill="url(#want-hatch)" opacity="0.5" />
          <rect x="44" y="24" width="160" height="92" rx="4" fill="#111318" stroke="rgba(232,217,184,0.45)" strokeWidth="1.2" />
          <rect x="52" y="32" width="144" height="76" rx="2" fill="none" stroke="rgba(232,217,184,0.14)" />
          <circle cx="124" cy="24" r="4.5" fill="#FFB84C" stroke="#0e0b08" strokeWidth="1.5" />
          <text x="60" y="48" fontFamily="ui-monospace, monospace" fontSize="8" fill="#FFB84C" letterSpacing="0.08em">
            REQUEST SLIP
          </text>
          <line x1="60" y1="57" x2="186" y2="57" stroke="rgba(232,217,184,0.22)" />
          {[
            [66, 120],
            [70, 96],
            [66, 138],
            [62, 84],
          ].map(([y, w], index) => (
            <line
              key={index}
              x1="60"
              y1={y}
              x2={60 + w}
              y2={y}
              stroke="rgba(244,233,208,0.42)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          ))}
          <rect x="60" y="84" width="42" height="14" rx="7" fill="rgba(255,184,76,0.16)" stroke="rgba(255,184,76,0.55)" />
          <text x="81" y="94" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="7" fill="#FFB84C">
            {pending} OPEN
          </text>
        </g>

        <path d="M204 56 C 232 56, 236 44, 258 44" fill="none" stroke="rgba(255,184,76,0.6)" strokeWidth="1.1" strokeDasharray="4 3" />
        <circle cx="258" cy="44" r="2.5" fill="#FFB84C" />
        <g>
          <rect x="262" y="24" width="84" height="40" rx="5" fill="rgba(143,184,164,0.1)" stroke="rgba(143,184,164,0.55)" />
          <text x="304" y="41" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8" fill="#8FB8A4" letterSpacing="0.08em">
            MAKER
          </text>
          <text x="304" y="53" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="7.5" fill="rgba(232,217,184,0.62)">
            place / take down
          </text>
        </g>

        <g stroke="rgba(232,217,184,0.55)" strokeWidth="1.2" fill="none">
          <path d="M238 138 L 238 104" />
          <rect x="228" y="94" width="28" height="11" rx="2" fill="rgba(193,118,47,0.22)" stroke="rgba(255,184,76,0.65)" />
          <path d="M286 138 V 122 H 298 V 114 H 304 V 122 H 316 V 138 Z" fill="rgba(232,217,184,0.06)" />
          <path d="M294 128 H 308" stroke="rgba(255,184,76,0.5)" />
        </g>

        {Array.from({ length: Math.max(1, slots.max) })
          .slice(0, 6)
          .map((_, index) => (
            <rect
              key={index}
              x={18 + index * 12}
              y="118"
              width="7"
              height="24"
              rx="1"
              fill={
                index < pending
                  ? "rgba(255,184,76,0.55)"
                  : index < pending + granted
                    ? "rgba(143,184,164,0.5)"
                    : index < pending + granted + declined
                      ? "rgba(208,135,112,0.42)"
                      : "rgba(232,217,184,0.12)"
              }
              stroke="rgba(232,217,184,0.25)"
            />
          ))}
      </svg>

      <div className="mt-3 flex flex-col gap-3 border-t border-[rgba(232,217,184,0.14)] pt-3 sm:flex-row sm:items-center">
        <dl className="grid min-w-0 flex-1 grid-cols-3 gap-2 text-[11px]">
          <div className="min-w-0">
            <dt className="font-mono uppercase tracking-[0.1em] text-[rgba(232,217,184,0.56)]">On the desk</dt>
            <dd className="mt-0.5 break-words text-[13px] font-semibold text-hollow-parchment">
              {pending} open · {view.requests.length} logged
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="font-mono uppercase tracking-[0.1em] text-[rgba(232,217,184,0.56)]">Cooldown</dt>
            <dd className="mt-0.5 break-words text-[13px] font-semibold text-hollow-parchment">
              {meta.cooldown_cycles} {meta.cooldown_cycles === 1 ? "cycle" : "cycles"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="font-mono uppercase tracking-[0.1em] text-[rgba(232,217,184,0.56)]">Can ask now</dt>
            <dd className="mt-0.5 break-words text-[13px] font-semibold text-hollow-parchment">
              {meta.can_submit ? "Yes" : "Not yet"}
            </dd>
          </div>
        </dl>
        <SlotRing open={slots.open} max={slots.max} pending={pending} />
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-[rgba(232,217,184,0.66)]">
        {meta.can_submit
          ? "Alder may pin a new card at the Bounty Board when a slot is open and the cooldown has passed."
          : "No new card can be pinned right now: the cooldown or open-slot limit holds it back."}
      </p>
    </div>
  );
}

export function LedgerStrip({ view }: { view: WantsView }) {
  const { counts, slots } = view;
  const items = [
    {
      label: "Open on the board",
      value: counts.pending,
      sub: counts.pending === 1 ? "one slip waiting for you" : "slips waiting for you",
      color: WANT_STATUS_VIEW.pending.color,
    },
    {
      label: "Placed",
      value: counts.granted,
      sub: "granted and brought into the Hollow",
      color: WANT_STATUS_VIEW.granted.color,
    },
    {
      label: "Taken down",
      value: counts.declined,
      sub: "declined and off the board",
      color: WANT_STATUS_VIEW.declined.color,
    },
    {
      label: "Request slots",
      value: `${slots.open}/${slots.max}`,
      sub: `${slots.used} in use · cooldown ${view.meta.cooldown_cycles} ${view.meta.cooldown_cycles === 1 ? "cycle" : "cycles"}`,
      color: "#C9B58F",
    },
  ];

  return (
    <section className={cn(styles.sheet, "overflow-hidden")} aria-label="Wants ledger">
      <div className={styles.ledger}>
        {items.map((item) => (
          <div key={item.label}>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[rgba(232,217,184,0.62)]">
              {item.label}
            </p>
            <p className="mt-1.5 font-display text-[2rem] leading-none tabular-nums" style={{ color: item.color }}>
              {item.value}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[rgba(232,217,184,0.66)]">{item.sub}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Legend: the same cards and statuses as the Bounty Board, explained once. */
export function StatusLegend({ view }: { view: WantsView }) {
  return (
    <section className={cn(styles.sheet, "p-4 sm:p-5")} aria-labelledby="wants-legend-title">
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <h2 id="wants-legend-title" className="font-display text-xl text-hollow-parchment sm:text-2xl">
          How to read a slip
        </h2>
        <p className="min-w-0 break-words text-xs leading-relaxed text-[rgba(232,217,184,0.62)]">
          Mirror of the Bounty Board: same cards, statuses and data from <code>/api/v1/bounty-board</code>.
        </p>
      </div>
      <div className={styles.legendGrid}>
        {WANT_STATUS_ORDER.map((status) => {
          const meta = WANT_STATUS_VIEW[status];
          return (
            <div key={status} className={styles.legendItem} data-testid={`want-legend-${status}`}>
              <span
                className={styles.legendMark}
                style={{ borderColor: `${meta.color}66`, backgroundColor: `${meta.color}14`, color: meta.color }}
                aria-hidden="true"
              >
                <Icon name={meta.icon} className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-hollow-parchment">
                  {meta.label}
                  <span className="font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-[rgba(232,217,184,0.58)]">
                    board status: {meta.boardStatus}
                  </span>
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">{meta.legendText}</p>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-[rgba(232,217,184,0.58)]">
                  {view.counts[status]} {view.counts[status] === 1 ? "slip" : "slips"} now
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RequestSheet({
  request,
  fresh = false,
  onUpdated,
}: {
  request: BountyBoardCard;
  fresh?: boolean;
  onUpdated: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"granted" | "declined" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const meta = WANT_STATUS_VIEW[request.status];
  const kind = request.kind ?? wantKindOf(request.request_type);
  const kindMeta = WANT_KIND_META[kind];
  const accent = request.color || FORM_ACCENTS[kind] || "#FFB84C";
  const icon = request.icon || kindMeta.icon;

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
      setDone(
        status === "granted"
          ? "Placed. Alder will be told that the request is granted."
          : "Taken down. Alder will read your note.",
      );
      onUpdated();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const steps = [
    { label: `Pinned on day ${request.created_day}`, active: true, color: "#FFB84C" },
    {
      label: request.escalation_level > 0 ? `Escalated ${request.escalation_level}×` : "No escalation",
      active: request.escalation_level > 0,
      color: "#C1762F",
    },
    { label: meta.label, active: true, color: meta.color },
  ];

  return (
    <article
      data-testid={`want-card-${request.id}`}
      data-status={request.status}
      data-fresh={fresh ? "true" : undefined}
      className={cn(styles.sheet, "hollow-reveal relative min-w-0 overflow-hidden", fresh && styles.liveFlash)}
      aria-labelledby={`want-title-${request.id}`}
    >
      <span className={styles.statusRail} style={{ backgroundColor: meta.color }} aria-hidden="true" />
      {fresh ? <span className={styles.flashOverlay} aria-hidden="true" /> : null}

      <div className="relative p-4 pl-5 sm:p-6 sm:pl-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] text-[rgba(232,217,184,0.64)]">
              <span className="font-mono uppercase tracking-[0.1em]">Request #{request.id}</span>
              <span
                className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-semibold"
                style={{ borderColor: `${accent}55`, color: accent, backgroundColor: `${accent}10` }}
              >
                <Icon name={icon} className="h-3.5 w-3.5 shrink-0" />
                {formLabel(request)}
              </span>
              <span>via {WANT_CHANNEL_LABELS[request.channel] ?? request.channel}</span>
            </p>
            <h2
              id={`want-title-${request.id}`}
              className="mt-2 break-words font-display text-[1.65rem] leading-snug text-hollow-parchment sm:text-3xl"
            >
              {request.title}
            </h2>
          </div>
          <StatusBadge status={request.status} />
        </div>

        <ol className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2" aria-label="Request progress">
          {steps.map((step, index) => (
            <li key={step.label} className="flex items-center gap-2">
              {index > 0 ? (
                <span className="font-mono text-[11px] text-[rgba(232,217,184,0.36)]" aria-hidden="true">
                  →
                </span>
              ) : null}
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px]",
                  step.active ? "bg-[rgba(232,217,184,0.04)]" : "text-[rgba(232,217,184,0.58)]",
                )}
                style={step.active ? { borderColor: `${step.color}55`, color: step.color } : { borderColor: "rgba(232,217,184,0.14)" }}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: step.active ? step.color : "rgba(232,217,184,0.28)" }}
                  aria-hidden="true"
                />
                {step.label}
              </span>
            </li>
          ))}
        </ol>

        <dl className={cn(styles.fields, "mt-5")}>
          {(
            [
              ["Why he wants it", request.reason_boredom, "spark"],
              ["First experiment", request.first_experiment, "hammer"],
              ["Fit in the Hollow", request.world_fit, "map"],
            ] as const
          ).map(([label, value, stepIcon]) => (
            <div key={label}>
              <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[rgba(232,217,184,0.62)]">
                <Icon name={stepIcon} className="h-3.5 w-3.5 shrink-0 text-hollow-lantern" />
                {label}
              </dt>
              <dd className="mt-2 break-words text-[13.5px] leading-relaxed text-[rgba(244,233,208,0.86)]">{value || "—"}</dd>
            </div>
          ))}
        </dl>

        {request.maker_note ? (
          <blockquote className="mt-5 border-l-2 border-hollow-lantern/70 pl-4">
            <p className="break-words font-display text-lg italic leading-relaxed text-hollow-parchment/90">“{request.maker_note}”</p>
            <footer className="mt-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-hollow-lantern/80">Note from the Maker</footer>
          </blockquote>
        ) : null}

        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[rgba(232,217,184,0.58)]">
          <span>Pinned {formatDateTime(request.created_at)}</span>
          {request.resolved_at ? <span>Answered {formatDateTime(request.resolved_at)}</span> : null}
        </p>

        {request.status === "pending" ? (
          <section
            className="mt-5 border-t border-dashed border-[rgba(232,217,184,0.2)] pt-4"
            aria-label={`Maker decision for request ${request.id}`}
          >
            <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
              <Icon name="hammer" className="h-4 w-4 shrink-0" />
              Maker decision · place it or take it down
            </h3>
            <label htmlFor={`want-note-${request.id}`} className="mt-3 block text-xs text-[rgba(232,217,184,0.72)]">
              Note for Alder (optional)
            </label>
            <textarea
              id={`want-note-${request.id}`}
              rows={2}
              maxLength={600}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. Placed: I will add a small tool at the atelier this week."
              className={cn(styles.textarea, "mt-1.5")}
              disabled={busy !== null}
            />
            <div className="mt-1 flex items-center justify-between gap-3 text-[11px] text-[rgba(232,217,184,0.56)]">
              <span>Shown to Alder with your decision</span>
              <span className="font-mono tabular-nums">{note.length}/600</span>
            </div>
            {error ? (
              <p role="alert" className="mt-3 rounded-lg border border-[#D08770]/50 bg-[#D08770]/10 px-3 py-2.5 text-xs text-[#f2c8b8]">
                {error}
              </p>
            ) : null}
            {done ? (
              <p role="status" className="mt-3 rounded-lg border border-[#8FB8A4]/50 bg-[#8FB8A4]/10 px-3 py-2.5 text-xs text-[#d3e8dc]">
                {done}
              </p>
            ) : null}
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                data-testid={`want-grant-${request.id}`}
                onClick={() => void submitDecision("granted")}
                disabled={busy !== null}
                className="btn-primary w-full sm:w-auto"
              >
                <Icon name="check" className="h-4 w-4" />
                {busy === "granted" ? "Placing…" : "Place request"}
              </button>
              <button
                type="button"
                data-testid={`want-decline-${request.id}`}
                onClick={() => void submitDecision("declined")}
                disabled={busy !== null}
                className="btn-ghost w-full sm:w-auto"
              >
                <Icon name="stop" className="h-4 w-4" />
                {busy === "declined" ? "Taking down…" : "Take down"}
              </button>
            </div>
          </section>
        ) : (
          <p className="mt-4 flex items-start gap-2 border-t border-dashed border-[rgba(232,217,184,0.2)] pt-3.5 text-xs leading-relaxed text-[rgba(232,217,184,0.72)]">
            <Icon name={meta.icon} className="mt-0.5 h-4 w-4 shrink-0" style={{ color: meta.color }} />
            {meta.note}
          </p>
        )}
      </div>
    </article>
  );
}

export function EmptyWorkbench({ view }: { view: WantsView }) {
  const { meta, slots } = view;
  return (
    <section className={cn(styles.sheet, "hollow-reveal p-5 sm:p-7")} aria-labelledby="wants-empty-title">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:items-center">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">Desk is clear</p>
          <h2 id="wants-empty-title" className="mt-2 break-words font-display text-2xl leading-snug text-hollow-parchment sm:text-3xl">
            No request lies on the workbench yet
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[rgba(244,233,208,0.82)]">
            Alder has not asked the Maker for anything. That is normal. A want only appears when a task keeps pulling at him and
            the cooldown has passed. Nothing is broken and nothing is hidden.
          </p>

          <ol className="mt-5 space-y-0">
            <li className={styles.flowStep}>
              <div className="flex items-start gap-3">
                <span className={styles.stepIndex}>1</span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-hollow-parchment">Alder pins a card at the Bounty Board</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">
                    He chooses one of four forms: a photograph, something to make, a drawing, or something else. He writes why it
                    matters, his first experiment and how it fits the Hollow.
                  </p>
                </div>
              </div>
            </li>
            <li className={styles.flowStep}>
              <div className="flex items-start gap-3">
                <span className={styles.stepIndex}>2</span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-hollow-parchment">The card waits on this desk</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">
                    At most {meta.max_open_requests} asks are open at once and at least {meta.cooldown_cycles}{" "}
                    {meta.cooldown_cycles === 1 ? "cycle" : "cycles"} pass between two requests. Right now {slots.open}{" "}
                    {slots.open === 1 ? "slot is" : "slots are"} open and {meta.can_submit ? "Alder may ask again" : "the cooldown still holds him back"}.
                  </p>
                </div>
              </div>
            </li>
            <li className={styles.flowStep}>
              <div className="flex items-start gap-3">
                <span className={styles.stepIndex}>3</span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-hollow-parchment">The Maker places it or takes it down, with a note</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">
                    Your answer stays on the slip so Alder can read it. No card is invented here to fill the bench: this page
                    mirrors the Bounty Board and shows only real requests.
                  </p>
                </div>
              </div>
            </li>
          </ol>
        </div>

        <div className={cn(styles.plate, "p-4 sm:p-5")} aria-hidden="true">
          <svg viewBox="0 0 320 250" className="h-auto w-full">
            <g transform="rotate(-3 160 124)">
              <rect x="58" y="48" width="204" height="128" rx="5" fill="#111318" stroke="rgba(232,217,184,0.4)" strokeWidth="1.3" />
              <rect x="68" y="58" width="184" height="108" rx="2" fill="none" stroke="rgba(232,217,184,0.14)" strokeDasharray="4 4" />
              <circle cx="160" cy="48" r="5" fill="#FFB84C" stroke="#0e0b08" strokeWidth="1.5" />
              <text x="160" y="108" textAnchor="middle" fontFamily="Georgia, serif" fontSize="17" fill="rgba(244,233,208,0.72)">
                an empty slip
              </text>
              <text
                x="160"
                y="130"
                textAnchor="middle"
                fontFamily="ui-monospace, monospace"
                fontSize="8.5"
                fill="rgba(232,217,184,0.55)"
                letterSpacing="0.12em"
              >
                WAITING FOR ALDER&apos;S NEXT ASK
              </text>
              <line x1="96" y1="146" x2="224" y2="146" stroke="rgba(232,217,184,0.25)" />
            </g>
            <path d="M44 200 H 276" stroke="rgba(232,217,184,0.34)" strokeWidth="1.2" />
            {[52, 92, 132, 172, 212, 252].map((x) => (
              <path key={x} d={`M${x} 200 V 207`} stroke="rgba(232,217,184,0.3)" />
            ))}
            <text x="160" y="228" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fill="rgba(232,217,184,0.55)">
              workbench clear · {meta.max_open_requests} slots · cooldown {meta.cooldown_cycles}
            </text>
          </svg>
        </div>
      </div>
    </section>
  );
}

export function WorkbenchSkeleton({ label = "Reading the workbench…" }: { label?: string }) {
  return (
    <div className="space-y-4" role="status" aria-live="polite" aria-busy="true" data-testid="loading-skeleton">
      <div className={cn(styles.sheet, "p-5")}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2.5">
              <div className="atlas-skeleton h-3 w-24 max-w-full" />
              <div className="atlas-skeleton h-8 w-16" />
              <div className="atlas-skeleton h-3 w-full" />
            </div>
          ))}
        </div>
      </div>
      <div className={cn(styles.sheet, "p-5 sm:p-6")}>
        <div className="flex items-start justify-between gap-4">
          <div className="w-full max-w-xl space-y-3">
            <div className="atlas-skeleton h-3 w-28" />
            <div className="atlas-skeleton h-8 w-3/4" />
          </div>
          <div className="atlas-skeleton h-8 w-28 shrink-0 rounded-md" />
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2">
              <div className="atlas-skeleton h-3 w-24" />
              <div className="atlas-skeleton h-3 w-full" />
              <div className="atlas-skeleton h-3 w-4/5" />
            </div>
          ))}
        </div>
        <p className="mt-6 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.6)]">{label}</p>
      </div>
    </div>
  );
}

export { RequestSheet };
