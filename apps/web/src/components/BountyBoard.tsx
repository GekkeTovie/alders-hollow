"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import {
  BountySubmissionInputSchema,
  type BountiesResponse,
  type BountyStatus,
  type BountySubmission,
  type BountyWithSubmissions,
} from "@alders-hollow/shared";
import styles from "@/app/bounties/bounties.module.css";
import { ApiError, submitBounty } from "@/lib/api";
import {
  BOUNTY_MARK_LEGEND,
  BOUNTY_STATUS_LEGEND,
  BOUNTY_STATUS_META,
  RING_CIRCUMFERENCE,
  RING_RADIUS,
  boardSignature,
  countLabel,
  deriveBoardView,
  formatBountyReward,
  isExampleBounty,
  ringProgress,
  safeHttpUrl,
} from "@/lib/bountyBoard";
import { errorMessage, formatDateTime } from "@/lib/format";
import { Icon } from "./Icon";
import { ErrorBlock, cn } from "./Ui";

const STEPS = [
  {
    index: "01",
    icon: "spark",
    title: "Alder pins a bounty",
    body: "A small creative prompt from the Hollow: draw, build, photograph or write something for him.",
  },
  {
    index: "02",
    icon: "mail",
    title: "A visitor sends an entry",
    body: "Share an image link and an optional caption. One short form, no account needed.",
  },
  {
    index: "03",
    icon: "heart",
    title: "The Maker approves, Alder reacts",
    body: "Approved entries are pinned to the board and Alder can write a reply beside them.",
  },
] as const;

function StatusStamp({ status, compact = false }: { status: BountyStatus; compact?: boolean }) {
  const meta = BOUNTY_STATUS_META[status];
  return (
    <span className={cn(styles.stamp, compact ? styles.legendStamp : styles[meta.stampKey])}>
      <Icon name={meta.icon} className="h-3 w-3" />
      {meta.label}
    </span>
  );
}

function BoardLegend() {
  return (
    <div className={styles.legend} data-testid="bounty-legend" aria-label="Board legend">
      <span className={styles.legendTitle}>Legend</span>
      <span className={styles.legendItem}>
        <span className={styles.legendDot + " " + styles.legendDotOpen} aria-hidden="true" />
        {BOUNTY_STATUS_LEGEND.find((entry) => entry.status === "open")?.meaning}
      </span>
      <span className={styles.legendItem}>
        <span className={styles.legendDot + " " + styles.legendDotFulfilled} aria-hidden="true" />
        {BOUNTY_STATUS_LEGEND.find((entry) => entry.status === "fulfilled")?.meaning}
      </span>
      <span className={styles.legendItem}>
        <span className={styles.legendDot + " " + styles.legendDotClosed} aria-hidden="true" />
        {BOUNTY_STATUS_LEGEND.find((entry) => entry.status === "closed")?.meaning}
      </span>
      <span className={styles.legendItem}>
        <span className={styles.sampleTag}>
          <Icon name="feather" className="h-3 w-3" />
          Sample prompt
        </span>
        {BOUNTY_MARK_LEGEND.example}
      </span>
      <span className={styles.legendItem}>
        <span className={styles.legendPinned}>
          <Icon name="check" className="h-3 w-3" />
          Pinned entry
        </span>
        {BOUNTY_MARK_LEGEND.pinned}
      </span>
      <span className={styles.legendItem + " " + styles.legendNote}>{BOUNTY_MARK_LEGEND.review}</span>
    </div>
  );
}

function EntryPolaroid({ submission }: { submission: BountySubmission }) {
  const image = safeHttpUrl(submission.image_url);
  return (
    <figure className={styles.polaroid} data-testid={`bounty-submission-${submission.id}`}>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt={submission.caption || `Bounty entry by ${submission.visitor_name}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          className={styles.entryImage}
        />
      ) : (
        <div className={styles.entryImageFallback} role="img" aria-label="Entry image unavailable">
          <Icon name="camera" className="h-7 w-7" />
        </div>
      )}
      <figcaption className={styles.entryBody}>
        <div className={styles.byline}>
          <span className={styles.byName}>{submission.visitor_name}</span>
          <span className={styles.approvedTag}>
            <Icon name="check" className="h-3 w-3" />
            Approved
          </span>
        </div>
        {submission.caption ? <p className={styles.caption}>{submission.caption}</p> : null}
        {submission.alder_reaction ? (
          <blockquote className={styles.reaction}>
            <p>“{submission.alder_reaction}”</p>
            <span className={styles.reactionBy}>Alder replied</span>
          </blockquote>
        ) : null}
        <p className={styles.entryDate}>{formatDateTime(submission.created_at)}</p>
      </figcaption>
    </figure>
  );
}

type FieldErrors = Partial<Record<"visitor_name" | "image_url" | "caption", string>>;

function friendlyFieldError(field: string, message: string): string {
  if (field === "visitor_name") return "Add a name of up to 40 characters (letters, digits and simple punctuation).";
  if (field === "image_url") {
    return message.toLowerCase().includes("http")
      ? "Use a full link that starts with http:// or https://."
      : "That image link does not look valid.";
  }
  if (field === "caption") return "Keep the caption under 300 characters.";
  return message;
}

function EntrySlipForm({ bountyId, onSubmitted }: { bountyId: number; onSubmitted: () => void }) {
  const [open, setOpen] = useState(false);
  const [visitorName, setVisitorName] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const startAnother = () => {
    setSubmitted(false);
    setOpen(true);
    setSubmitError(null);
    setFieldErrors({});
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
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
      setSubmitted(true);
      setOpen(false);
      setImageUrl("");
      setCaption("");
      onSubmitted();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const wait = err.retryAfterSeconds
            ? ` Try again in ${err.retryAfterSeconds} seconds.`
            : " Wait a moment and try again.";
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

  if (submitted) {
    return (
      <div>
        <div className={styles.pendingSlip} role="status" aria-live="polite">
          <Icon name="mail" className="h-4 w-4" />
          <span>
            <span className={styles.pendingTitle}>Your entry is on its way to the Maker.</span>
            <span className={styles.pendingText}>
              It will be pinned to this note once it is approved. Entries waiting for review are not shown on the
              board.
            </span>
          </span>
        </div>
        <button type="button" onClick={startAnother} className={styles.entryButton}>
          <Icon name="plus" className="h-4 w-4" />
          Send another entry
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={styles.entryButton}>
        <Icon name="plus" className="h-4 w-4" />
        Submit an entry
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className={styles.form} data-testid={`bounty-submit-form-${bountyId}`}>
      <div className={styles.formHead}>
        <p className={styles.formTitle}>
          <Icon name="feather" className="h-4 w-4" />
          Your entry slip
        </p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close submission form"
          className={styles.slipClose}
        >
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>

      <div className={styles.fieldGroup}>
        <label htmlFor={`bounty-name-${bountyId}`} className={styles.paperLabel}>
          Your name
        </label>
        <input
          id={`bounty-name-${bountyId}`}
          type="text"
          maxLength={40}
          autoComplete="nickname"
          value={visitorName}
          onChange={(event) => setVisitorName(event.target.value)}
          placeholder="e.g. Merlijn"
          aria-invalid={Boolean(fieldErrors.visitor_name)}
          aria-describedby={fieldErrors.visitor_name ? `bounty-name-${bountyId}-error` : undefined}
          className={styles.paperField}
          disabled={submitting}
        />
        {fieldErrors.visitor_name ? (
          <p id={`bounty-name-${bountyId}-error`} className={styles.paperError}>
            {fieldErrors.visitor_name}
          </p>
        ) : null}
      </div>

      <div className={styles.fieldGroup}>
        <label htmlFor={`bounty-url-${bountyId}`} className={styles.paperLabel}>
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
          aria-describedby={fieldErrors.image_url ? `bounty-url-${bountyId}-error` : undefined}
          className={styles.paperField}
          disabled={submitting}
        />
        {fieldErrors.image_url ? (
          <p id={`bounty-url-${bountyId}-error`} className={styles.paperError}>
            {fieldErrors.image_url}
          </p>
        ) : null}
      </div>

      <div className={styles.fieldGroup}>
        <div className={styles.paperLabelRow}>
          <label htmlFor={`bounty-caption-${bountyId}`} className={styles.paperLabel}>
            Caption (optional)
          </label>
          <span className={styles.charCount}>{caption.length}/300</span>
        </div>
        <textarea
          id={`bounty-caption-${bountyId}`}
          rows={2}
          maxLength={300}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="Tell Alder what we are looking at."
          aria-invalid={Boolean(fieldErrors.caption)}
          aria-describedby={fieldErrors.caption ? `bounty-caption-${bountyId}-error` : undefined}
          className={cn(styles.paperField, styles.paperTextarea)}
          disabled={submitting}
        />
        {fieldErrors.caption ? (
          <p id={`bounty-caption-${bountyId}-error`} className={styles.paperError}>
            {fieldErrors.caption}
          </p>
        ) : null}
      </div>

      {submitError ? (
        <p role="alert" className={styles.formError}>
          <Icon name="alert" className="h-4 w-4" />
          <span>{submitError}</span>
        </p>
      ) : null}

      <div className={styles.formActions}>
        <button type="submit" disabled={submitting} className={styles.inkButton}>
          <Icon name={submitting ? "refresh" : "mail"} className="h-4 w-4" />
          {submitting ? "Sending…" : "Send submission"}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={submitting} className={styles.ghostButton}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function EmptyEntriesNotice({ bounty }: { bounty: BountyWithSubmissions }) {
  const text =
    bounty.status === "open"
      ? "Nothing is pinned here yet. The first entry could be yours — open the entry slip below."
      : bounty.status === "fulfilled"
        ? "No approved entries were pinned for this bounty."
        : "This bounty closed without pinned entries.";
  return <p className={styles.entriesEmpty}>{text}</p>;
}

function BountyNote({ bounty, onSubmitted }: { bounty: BountyWithSubmissions; onSubmitted: () => void }) {
  const approved = bounty.approved_submissions;
  const unpinned = Math.max(0, bounty.submission_count - approved.length);
  const statusMeta = BOUNTY_STATUS_META[bounty.status];

  return (
    <article
      data-testid={`bounty-card-${bounty.id}`}
      className={styles.note}
      aria-labelledby={`bounty-title-${bounty.id}`}
    >
      <span className={styles.pin} aria-hidden="true" />
      <div className={styles.noteHead}>
        <div className={styles.noteIdBlock}>
          <span className={styles.noteId}>Bounty #{bounty.id}</span>
          <span className={styles.postedDay}>Posted on day {bounty.created_day}</span>
          {isExampleBounty(bounty) ? (
            <span className={styles.sampleTag} data-testid={`bounty-sample-${bounty.id}`}>
              <Icon name="feather" className="h-3 w-3" />
              Sample prompt
            </span>
          ) : null}
        </div>
        <StatusStamp status={bounty.status} />
      </div>

      <h3 id={`bounty-title-${bounty.id}`} className={styles.noteTitle}>
        {bounty.title}
      </h3>
      <p className={styles.prompt}>{bounty.prompt_text}</p>

      <div className={styles.noteMetaRow}>
        <span className={styles.counter} data-testid={`bounty-reward-${bounty.id}`}>
          <Icon name="spark" className="h-3 w-3" />
          {formatBountyReward(bounty)}
        </span>
        <span className={styles.counter}>
          <Icon name="mail" className="h-3 w-3" />
          {countLabel(bounty.submission_count, "entry", "entries")} received
        </span>
        <span className={styles.counter}>
          <Icon name="heart" className="h-3 w-3" />
          {countLabel(approved.length, "entry", "entries")} pinned
        </span>
        {unpinned > 0 ? (
          <p className={styles.pendingHint}>
            The Maker reviews entries before they are pinned; a rejected entry pays nothing and the reward is paid once on
            the first approval.
          </p>
        ) : null}
      </div>

      <section className={styles.entries} aria-label={`Pinned entries for ${bounty.title}`}>
        <div className={styles.entriesHead}>
          <h4 className={styles.entriesTitle}>
            <Icon name="camera" className="h-4 w-4" />
            Pinned entries
          </h4>
          {approved.length > 0 ? <span className={styles.entriesCount}>{approved.length} on the board</span> : null}
        </div>
        {approved.length > 0 ? (
          <div className={styles.entryGrid}>
            {approved.map((submission) => (
              <EntryPolaroid key={submission.id} submission={submission} />
            ))}
          </div>
        ) : (
          <EmptyEntriesNotice bounty={bounty} />
        )}
      </section>

      {bounty.status === "open" ? (
        <EntrySlipForm bountyId={bounty.id} onSubmitted={onSubmitted} />
      ) : (
        <p className={cn(styles.statusNote, bounty.status === "fulfilled" && styles.statusNoteFulfilled)}>
          <Icon name={statusMeta.icon} className="h-4 w-4" />
          <span>
            {bounty.status === "fulfilled"
              ? "Fulfilled. The Maker has closed this bounty; the pinned entries stay on the board."
              : "Closed. This bounty no longer takes new entries."}
          </span>
        </p>
      )}
    </article>
  );
}

function EmptyBoard() {
  return (
    <div className={styles.emptyGrid}>
      <div className={cn(styles.ghost, styles.ghostLeft)} aria-hidden="true">
        <span className={cn(styles.ghostLine, styles.ghostLineShort)} />
        <span className={cn(styles.ghostLine, styles.ghostLineMedium)} />
        <span className={styles.ghostLineTall} />
        <span className={cn(styles.ghostLine, styles.ghostLineWide)} />
        <span className={cn(styles.ghostLine, styles.ghostLineMedium)} />
      </div>

      <article className={cn(styles.note, styles.emptyNote)}>
        <span className={styles.pin} aria-hidden="true" />
        <p className={styles.emptyKicker}>The board is quiet</p>
        <h3 className={styles.emptyTitle}>No bounties yet</h3>
        <p className={styles.emptyText}>
          Alder has not pinned a creative prompt yet. When he does, it hangs here on the board, with an entry slip
          for any visitor who wants to answer it.
        </p>
        <p className={styles.emptySub}>
          Nothing is missing or hidden: the board is empty because no bounty has been posted so far. Check back
          later, or look for a pinned note in the Hollow.
        </p>
      </article>

      <div className={cn(styles.ghost, styles.ghostRight)} aria-hidden="true">
        <span className={cn(styles.ghostLine, styles.ghostLineMedium)} />
        <span className={cn(styles.ghostLine, styles.ghostLineWide)} />
        <span className={styles.ghostLineTall} />
        <span className={cn(styles.ghostLine, styles.ghostLineShort)} />
        <span className={cn(styles.ghostLine, styles.ghostLineMedium)} />
      </div>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" data-testid="loading-skeleton">
      <div className={styles.skeletonTop}>
        <span className={cn(styles.skelBar, styles.skelTitle)} />
        <span className={cn(styles.skelBar, styles.skelChip)} />
      </div>
      <div className={styles.skeletonNotes}>
        {[0, 1].map((index) => (
          <div key={index} className={styles.skeletonNote} aria-hidden="true">
            <span className={cn(styles.skelLine, styles.skelLineShort)} />
            <span className={cn(styles.skelLine, styles.skelLineMedium)} />
            <span className={styles.skelBlock} />
            <span className={cn(styles.skelLine, styles.skelLineWide)} />
            <span className={cn(styles.skelLine, styles.skelLineWide)} />
            <span className={cn(styles.skelLine, styles.skelLineMedium)} />
          </div>
        ))}
      </div>
      <p className={styles.skeletonLabel}>Reading the bounty board…</p>
    </div>
  );
}

function HowTheBoardWorks() {
  return (
    <section className={styles.how} aria-labelledby="how-the-board-works">
      <div className={styles.howCard}>
        <h2 id="how-the-board-works" className={styles.howTitle}>
          How the board works
        </h2>
        <ol className={styles.steps}>
          {STEPS.map((step) => (
            <li key={step.index} className={styles.step}>
              <span className={styles.stepIndex} aria-hidden="true">
                {step.index}
              </span>
              <span className={styles.stepIcon} aria-hidden="true">
                <Icon name={step.icon} className="h-4 w-4" />
              </span>
              <div className={styles.stepBody}>
                <h3 className={styles.stepTitle}>{step.title}</h3>
                <p className={styles.stepText}>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function BountyBoard({
  data,
  loading,
  error,
  refresh,
}: {
  data: BountiesResponse | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}) {
  const view = useMemo(() => deriveBoardView(data, loading, error), [data, loading, error]);
  const ordered = view.ordered;
  const stats = view.stats;
  const ring = ringProgress(stats.openShare);
  const ringStyle = {
    "--ring-circ": RING_CIRCUMFERENCE,
    "--ring-offset": ring.dashOffset,
  } as CSSProperties;

  // Animate only when a live refresh actually changes what hangs on the board.
  const signature = useMemo(() => (data ? boardSignature(data.items) : ""), [data]);
  const previousSignature = useRef<string | null>(null);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (previousSignature.current === null) {
      previousSignature.current = signature;
      return;
    }
    if (previousSignature.current === signature) return;
    previousSignature.current = signature;
    setFresh(true);
    const timer = window.setTimeout(() => setFresh(false), 750);
    return () => window.clearTimeout(timer);
  }, [signature]);

  const statCells: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: "Open bounties", value: data ? String(stats.open) : "—", accent: true },
    { label: "Fulfilled", value: data ? String(stats.fulfilled) : "—" },
    { label: "Entries received", value: data ? String(stats.received) : "—" },
    { label: "Pinned on the board", value: data ? String(stats.pinned) : "—" },
  ];

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <p className={styles.kicker}>
            <span className={styles.kickerRule} aria-hidden="true" />
            Visitor noticeboard
          </p>
          <h1 className={styles.title}>Bounties for Alder</h1>
          <p className={styles.lead}>
            Alder pins small creative prompts to this board. Send an image link and a caption; once the Maker
            approves your entry, it is pinned here and Alder can write a reply beside it.
          </p>
        </div>

        <aside className={styles.plaque} aria-label="Board summary">
          <div className={styles.plaqueGrid}>
            {statCells.map((cell) => (
              <div key={cell.label} className={styles.plaqueCell}>
                <p className={styles.plaqueLabel}>{cell.label}</p>
                <p className={cn(styles.plaqueValue, cell.accent && styles.plaqueValueAccent)}>{cell.value}</p>
              </div>
            ))}
          </div>
          <div className={styles.ringRow} data-testid="bounty-ring">
            <svg
              className={styles.ringSvg}
              viewBox="0 0 56 56"
              role="img"
              aria-label={`${Math.round(stats.openShare * 100)}% of prompts are still open for entries`}
            >
              <circle className={styles.ringTrack} cx="28" cy="28" r={RING_RADIUS} />
              <circle
                className={styles.ringValue}
                cx="28"
                cy="28"
                r={RING_RADIUS}
                style={ringStyle}
              />
              <text x="28" y="32" textAnchor="middle" className={styles.ringText}>
                {data ? `${Math.round(stats.openShare * 100)}%` : "—"}
              </text>
            </svg>
            <div className={styles.ringCopy}>
              <p className={styles.ringTitle}>Open share</p>
              <p className={styles.ringSub}>
                {data
                  ? stats.total === 0
                    ? "No prompts on the board yet"
                    : `${stats.open} of ${countLabel(stats.total, "prompt", "prompts")} still take entries`
                  : "Waiting for the board"}
              </p>
            </div>
          </div>
          <div className={styles.plaqueFoot}>
            <p className={styles.liveNote}>
              <span className={styles.brassDot} aria-hidden="true" />
              Live from the Hollow. Refreshes every 15 seconds.
            </p>
            <button
              type="button"
              data-testid="bounties-refresh"
              onClick={refresh}
              disabled={loading}
              className={styles.refreshBtn}
            >
              <Icon name="refresh" className={cn(styles.refreshIcon, loading && styles.spin)} />
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </aside>
      </header>

      <div className={styles.body}>
        {error && data ? (
          <div className={styles.staleBanner} role="status">
            <span>Live refresh failed. Showing the last board snapshot. {error}</span>
            <button type="button" onClick={refresh} disabled={loading} className={styles.refreshBtn}>
              <Icon name="refresh" className={cn(styles.refreshIcon, loading && styles.spin)} />
              Try again
            </button>
          </div>
        ) : null}

        <section className={styles.boardSection} aria-label="Bounty board">
          <div className={styles.boardFrame}>
            <div className={cn(styles.boardInner, fresh && styles.boardFresh)}>
              <div className={styles.boardTop}>
                <div className={styles.boardHeading}>
                  <h2 className={styles.boardTitle}>The visitor board</h2>
                  <p className={styles.boardHint}>
                    Open prompts are pinned at the top. Approved entries hang below their prompt like small prints.
                  </p>
                </div>
                <span className={styles.boardCount}>
                  {data
                    ? countLabel(data.items.length, "bounty", "bounties")
                    : loading
                      ? "Reading…"
                      : "Unavailable"}
                </span>
              </div>

              <BoardLegend />

              {view.state === "loading" ? <BoardSkeleton /> : null}

              {view.state === "error" ? (
                <div className={styles.emptyWrap}>
                  <ErrorBlock message={`The bounty board could not be read. ${error ?? "Unknown error"}`} onRetry={refresh} />
                </div>
              ) : null}

              {view.state === "empty" ? <EmptyBoard /> : null}

              {view.state === "filled" ? (
                <div className={styles.notes}>
                  {ordered.map((bounty) => (
                    <BountyNote key={bounty.id} bounty={bounty} onSubmitted={refresh} />
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <HowTheBoardWorks />
      </div>
    </div>
  );
}
