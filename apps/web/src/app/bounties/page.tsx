"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  BountySubmissionInputSchema,
  type BountyStatus,
  type BountySubmission,
  type BountyWithSubmissions,
} from "@alders-hollow/shared";
import { ApiError, fetchBounties, submitBounty } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Icon } from "@/components/Icon";
import { BountyBoardVisual, ObservatoryHero } from "@/components/PageVisuals";
import { CONTAINER, ErrorBlock, LoadingBlock, Panel, SectionHeading, cn } from "@/components/Ui";

const BOUNTY_STATUS_META: Record<BountyStatus, { label: string; color: string; icon: string }> = {
  open: { label: "Open", color: "#FFB84C", icon: "ring" },
  fulfilled: { label: "Fulfilled", color: "#38BDF8", icon: "check" },
  closed: { label: "Closed", color: "#7C8FA6", icon: "stop" },
};

function BountyStatusBadge({ status }: { status: BountyStatus }) {
  const meta = BOUNTY_STATUS_META[status];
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

function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : null;
}

function SubmissionCard({ submission }: { submission: BountySubmission }) {
  const image = safeHttpUrl(submission.image_url);
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.025] transition hover:border-hollow-lantern/30">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt={submission.caption || `Bounty submission by ${submission.visitor_name}`}
          loading="lazy"
          className="h-48 w-full bg-[#0E0B08] object-cover"
        />
      ) : (
        <div className="flex h-48 w-full items-center justify-center bg-[#0E0B08] text-white/30">
          <Icon name="camera" className="h-8 w-8" />
        </div>
      )}
      <div className="p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 truncate text-xs font-semibold text-hollow-parchment">{submission.visitor_name}</p>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-cyan-300/40 bg-cyan-300/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-cyan-100">
            <Icon name="check" className="h-2.5 w-2.5" />
            Approved
          </span>
        </div>
        {submission.caption ? (
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-white/65">{submission.caption}</p>
        ) : null}
        {submission.alder_reaction ? (
          <blockquote className="mt-2.5 border-l-2 border-hollow-lantern/60 pl-2.5">
            <p className="break-words font-display text-[13px] italic leading-relaxed text-hollow-parchment/85">
              “{submission.alder_reaction}”
            </p>
            <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.16em] text-hollow-lantern/55">Alder</p>
          </blockquote>
        ) : null}
        <p className="mt-2 font-mono text-[9px] text-white/30">{formatDateTime(submission.created_at)}</p>
      </div>
    </div>
  );
}

type FieldErrors = Partial<Record<"visitor_name" | "image_url" | "caption", string>>;

function friendlyFieldError(field: string, message: string): string {
  if (field === "visitor_name") return "Add a name of up to 40 characters (letters, digits and simple punctuation).";
  if (field === "image_url") return message.toLowerCase().includes("http") ? "Use a full link that starts with http:// or https://." : "That image link does not look valid.";
  if (field === "caption") return "Keep the caption under 300 characters.";
  return message;
}

function BountySubmitForm({ bountyId, onSubmitted }: { bountyId: number; onSubmitted: () => void }) {
  const [open, setOpen] = useState(false);
  const [visitorName, setVisitorName] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    setSuccess(null);
    const parsed = BountySubmissionInputSchema.safeParse({
      visitor_name: visitorName,
      image_url: imageUrl,
      caption: caption.trim() || undefined,
    });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        if (field === "visitor_name" || field === "image_url" || field === "caption") {
          next[field] = friendlyFieldError(field, issue.message);
        }
      }
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      await submitBounty(bountyId, parsed.data);
      setSuccess("Your submission is in. It appears once the Maker approves it.");
      setCaption("");
      onSubmitted();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const wait = err.retryAfterSeconds ? ` Try again in ${err.retryAfterSeconds} seconds.` : " Wait a moment and try again.";
          setSubmitError(`${err.message}${wait}`);
        } else if (err.status === 400 && Array.isArray(err.issues)) {
          const next: FieldErrors = {};
          for (const rawIssue of err.issues) {
            const issue = rawIssue as { path?: unknown[]; message?: string };
            const field = String(issue.path?.[0] ?? "");
            if (field === "visitor_name" || field === "image_url" || field === "caption") {
              next[field] = friendlyFieldError(field, issue.message ?? "Invalid value.");
            }
          }
          setFieldErrors(next);
          setSubmitError(Object.keys(next).length === 0 ? err.message : "Check the highlighted fields.");
        } else {
          setSubmitError(err.message);
        }
      } else {
        setSubmitError(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-primary mt-3 min-h-[40px] !px-3.5 !py-2 !text-xs"
      >
        <Icon name="plus" className="h-3.5 w-3.5" />
        Submit an entry
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3 rounded-xl border border-white/10 bg-white/[0.025] p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-hollow-lantern/70">Your submission</p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close submission form"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-white/55 transition hover:text-hollow-parchment"
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>
      <div>
        <label htmlFor={`bounty-name-${bountyId}`} className="field-label">
          Your name
        </label>
        <input
          id={`bounty-name-${bountyId}`}
          type="text"
          maxLength={40}
          value={visitorName}
          onChange={(event) => setVisitorName(event.target.value)}
          placeholder="e.g. Merlijn"
          aria-invalid={Boolean(fieldErrors.visitor_name)}
          className="field !py-2 !text-xs"
          disabled={submitting}
        />
        {fieldErrors.visitor_name ? <p className="mt-1 text-[11px] text-violet-200/90">{fieldErrors.visitor_name}</p> : null}
      </div>
      <div>
        <label htmlFor={`bounty-url-${bountyId}`} className="field-label">
          Image link
        </label>
        <input
          id={`bounty-url-${bountyId}`}
          type="url"
          inputMode="url"
          maxLength={500}
          value={imageUrl}
          onChange={(event) => setImageUrl(event.target.value)}
          placeholder="https://..."
          aria-invalid={Boolean(fieldErrors.image_url)}
          className="field !py-2 !text-xs"
          disabled={submitting}
        />
        {fieldErrors.image_url ? <p className="mt-1 text-[11px] text-violet-200/90">{fieldErrors.image_url}</p> : null}
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={`bounty-caption-${bountyId}`} className="field-label">
            Caption (optional)
          </label>
          <span className="font-mono text-[9px] text-white/30">{caption.length}/300</span>
        </div>
        <textarea
          id={`bounty-caption-${bountyId}`}
          rows={2}
          maxLength={300}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="Tell Alder what we are looking at."
          aria-invalid={Boolean(fieldErrors.caption)}
          className="field min-h-[64px] resize-y !py-2 !text-xs leading-relaxed"
          disabled={submitting}
        />
        {fieldErrors.caption ? <p className="mt-1 text-[11px] text-violet-200/90">{fieldErrors.caption}</p> : null}
      </div>
      {submitError ? (
        <p role="alert" className="rounded-xl border border-violet-300/25 bg-violet-300/[0.07] px-3 py-2 text-[11px] text-violet-100/90">
          {submitError}
        </p>
      ) : null}
      {success ? (
        <p role="status" className="rounded-xl border border-cyan-300/25 bg-cyan-300/[0.07] px-3 py-2 text-[11px] text-cyan-100/90">
          {success}
        </p>
      ) : null}
      <button type="submit" disabled={submitting} className="btn-primary min-h-[40px] !px-3.5 !py-2 !text-xs">
        {submitting ? "Sending…" : "Send submission"}
      </button>
    </form>
  );
}

function BountyCard({ bounty, onSubmitted }: { bounty: BountyWithSubmissions; onSubmitted: () => void }) {
  return (
    <div data-testid={`bounty-card-${bounty.id}`} className="min-w-0">
      <Panel as="article" className="hollow-reveal relative min-w-0 overflow-hidden p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
              Bounty #{bounty.id} · day {bounty.created_day} · {bounty.submission_count} submission{bounty.submission_count === 1 ? "" : "s"}
            </p>
            <h2 className="mt-1.5 break-words font-display text-2xl leading-snug text-hollow-parchment">{bounty.title}</h2>
          </div>
          <BountyStatusBadge status={bounty.status} />
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-white/65">{bounty.prompt_text}</p>

        {bounty.approved_submissions.length > 0 ? (
          <div className="mt-5">
            <p className="mb-2.5 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
              <Icon name="camera" className="h-3.5 w-3.5 text-hollow-lantern/70" />
              Approved entries · {bounty.approved_submissions.length}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {bounty.approved_submissions.map((submission) => (
                <SubmissionCard key={submission.id} submission={submission} />
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-3 py-4 text-[11px] text-white/40">
            No approved entries yet. Be the first to submit!
          </p>
        )}

        {bounty.status === "open" ? <BountySubmitForm bountyId={bounty.id} onSubmitted={onSubmitted} /> : null}
      </Panel>
    </div>
  );
}

function EmptyBoard() {
  return (
    <Panel className="hollow-reveal relative min-w-0 overflow-hidden p-5 sm:p-8">
      <div className="pointer-events-none absolute inset-0 hollow-grid opacity-20" aria-hidden="true" />
      <div className="relative grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
        <div className="flex min-w-0 flex-col items-center text-center">
          <svg viewBox="0 0 260 180" className="h-auto w-full max-w-[260px]" role="img" aria-label="Empty visitor noticeboard">
            <rect x="12" y="18" width="236" height="144" rx="16" fill="#0B1019" stroke="rgba(232,217,184,0.2)" strokeWidth="1.4" />
            {[0, 1, 2].map((frame) => (
              <g key={frame} transform={`translate(${34 + frame * 68} ${46 + (frame % 2) * 10}) rotate(${(frame - 1) * 3})`}>
                <rect width="56" height="72" rx="7" fill="rgba(255,255,255,0.025)" stroke="rgba(232,217,184,0.22)" strokeDasharray="4 4" />
                <circle cx="28" cy="8" r="3" fill="#FFB84C" className="hollow-float" style={{ animationDelay: `${frame * 0.6}s` }} />
                <path d="M12 54 L 24 38 L 34 48 L 44 30 L 52 54 Z" fill="none" stroke="rgba(232,217,184,0.22)" strokeWidth="1.2" />
              </g>
            ))}
            <path d="M30 138 H 230" stroke="rgba(232,217,184,0.12)" strokeDasharray="3 5" />
          </svg>
          <p className="mt-4 font-mono text-[9px] uppercase tracking-[0.18em] text-hollow-lantern/70">The board is quiet</p>
          <h2 className="mt-1.5 font-display text-3xl text-hollow-parchment">No bounties yet</h2>
          <p className="mt-2 max-w-sm text-[12px] leading-relaxed text-white/45">
            When Alder posts a bounty, it appears here with an entry form for visitors.
          </p>
        </div>
        <ol className="min-w-0 space-y-2.5">
          {[
            ["01", "Alder posts a bounty", "A small creative prompt from the Hollow: draw, build or photograph something for him.", "spark"],
            ["02", "A visitor sends an entry", "Share an image link and a caption. One form, no account needed.", "camera"],
            ["03", "The Maker approves, Alder reacts", "Approved entries hang on the board and Alder writes a reply beside them.", "heart"],
          ].map(([index, title, body, icon]) => (
            <li key={index} className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-hollow-lantern/30 bg-hollow-lantern/10 text-hollow-lantern">
                <Icon name={icon} className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">{index}</p>
                <p className="mt-0.5 font-display text-lg leading-snug text-hollow-parchment">{title}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-white/50">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}

export default function BountiesPage() {
  const { data, loading, error, refresh } = usePolled(fetchBounties, 15000);

  const stats = useMemo(() => {
    const items = data?.items ?? [];
    const open = items.filter((item) => item.status === "open").length;
    const fulfilled = items.filter((item) => item.status === "fulfilled").length;
    const submissions = items.reduce((sum, item) => sum + item.submission_count, 0);
    const approved = items.reduce((sum, item) => sum + item.approved_submissions.length, 0);
    return { open, fulfilled, submissions, approved };
  }, [data]);

  return (
    <div className="pb-24">
      <ObservatoryHero
        eyebrow="Bounties · visitor art"
        title="Bounties for Alder"
        lead="Alder posts small creative bounties for visitors. Send an image link and a caption; once the Maker approves it, your entry appears here and Alder can react to it."
        visual={<BountyBoardVisual open={stats.open} entries={stats.approved} />}
        meta={
          <>
            <span>Live · refreshes every 15 s</span>
            <span aria-hidden="true">·</span>
            <span>Visitor gallery</span>
          </>
        }
      />

      <div className={cn(CONTAINER, "max-w-6xl space-y-6 pt-8")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Open bounties", value: stats.open, color: "#FFB84C" },
              { label: "Fulfilled", value: stats.fulfilled, color: "#38BDF8" },
              { label: "Submissions", value: stats.submissions, color: "#F4E9D0" },
              { label: "Approved entries", value: stats.approved, color: "#A78BFA" },
            ].map((stat) => (
              <Panel key={stat.label} className="min-w-0 p-3.5">
                <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">{stat.label}</p>
                <p className="mt-1 font-display text-3xl leading-none tabular-nums" style={{ color: stat.color }}>
                  {stat.value}
                </p>
              </Panel>
            ))}
          </div>
          <button
            type="button"
            data-testid="bounties-refresh"
            onClick={refresh}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3.5 text-[11px] text-white/60 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            <Icon name="refresh" className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        {error && !data ? <ErrorBlock message={`Bounties could not be read. ${error}`} onRetry={refresh} /> : null}
        {loading && !data ? <LoadingBlock label="Reading bounties…" /> : null}
        {data && data.items.length === 0 ? <EmptyBoard /> : null}
        {data && data.items.length > 0 ? (
          <section aria-label="Open bounties" className="space-y-4">
            <SectionHeading title="The board" note={`${data.items.length} bount${data.items.length === 1 ? "y" : "ies"}`} />
            {data.items.map((bounty) => (
              <BountyCard key={bounty.id} bounty={bounty} onSubmitted={refresh} />
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}
