"use client";

import { useState } from "react";
import type { OfferingRecord } from "@alders-hollow/shared";
import { postOfferingLike } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { UiEncoding } from "@/lib/v21Ui";
import { EncodedBadge } from "./V21Bits";
import { Icon } from "./Icon";
import { cn } from "./Ui";

export type OfferingCardRecord = OfferingRecord & {
  sorter_status?: string | null;
  like_count?: number | null;
};

function offeringEncoding(offering: OfferingCardRecord): UiEncoding {
  if (offering.status === "kept") {
    return { label: "He kept it", color: "#38BDF8", symbol: "check", pattern: "solid" };
  }
  if (offering.status === "rejected") {
    return { label: "Declined", color: "#A78BFA", symbol: "stop", pattern: "dashed" };
  }
  const filtered = Boolean(offering.sorter_status && offering.sorter_status !== "passed" && offering.sorter_status !== "pending");
  if (filtered) {
    return { label: "Filtered", color: "#7C8FA6", symbol: "ring", pattern: "dashed" };
  }
  return { label: "On the altar", color: "#FFB84C", symbol: "moon", pattern: "double" };
}

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : null;
}

/** Interactive offering card: status badge, Alder's reply, share link and heart/like. */
export function OfferingCard({
  offering,
  className,
}: {
  offering: OfferingCardRecord;
  className?: string;
}) {
  const encoding = offeringEncoding(offering);
  const link = safeHttpUrl(offering.attachment_url);
  const [likes, setLikes] = useState<number>(Math.max(0, offering.like_count ?? 0));
  const [liked, setLiked] = useState(false);
  const [likePending, setLikePending] = useState(false);
  const [likeError, setLikeError] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  const handleLike = async () => {
    if (likePending || liked) return;
    setLikePending(true);
    setLikeError(null);
    try {
      const response = await postOfferingLike(offering.id);
      setLikes(Math.max(0, response.like_count));
      setLiked(true);
    } catch {
      setLikeError("The heart could not be sent. Try again in a moment.");
    } finally {
      setLikePending(false);
    }
  };

  const handleShare = async () => {
    setShareNote(null);
    const url = `${window.location.origin}/#offering-${offering.id}`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: `A note for Alder from ${offering.visitor_name}`, text: offering.message, url });
        setShareNote("Shared");
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setShareNote("Link copied");
        window.setTimeout(() => setShareNote(null), 2200);
        return;
      }
      setShareNote("Copy this page link to share.");
    } catch {
      setShareNote("Sharing was cancelled.");
    }
  };

  return (
    <article
      id={`offering-${offering.id}`}
      data-testid={`offering-card-${offering.id}`}
      className={cn("rounded-xl border border-white/10 bg-white/[0.025] p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium text-hollow-parchment">{offering.visitor_name}</p>
        <EncodedBadge encoding={encoding} />
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-white/65">{offering.message}</p>
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="mt-2 block truncate font-mono text-[11px] text-cyan-200/75 underline decoration-cyan-200/25 underline-offset-2 hover:text-cyan-100"
        >
          {link}
        </a>
      ) : null}
      {offering.agent_reply ? (
        <blockquote className="mt-3 border-l-2 border-hollow-lantern/60 pl-3">
          <p className="font-display text-sm italic leading-relaxed text-hollow-parchment/85">“{offering.agent_reply}”</p>
          <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-hollow-lantern/55">Alder</p>
        </blockquote>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
        <p className="font-mono text-[10px] text-white/30">{formatDateTime(offering.created_at)}</p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`offering-like-${offering.id}`}
            onClick={() => void handleLike()}
            disabled={liked || likePending}
            aria-pressed={liked}
            aria-label={liked ? `Liked (${likes})` : `Leave a heart (${likes})`}
            title={liked ? "You left a heart" : "Leave a heart"}
            className={cn(
              "inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-2.5 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50 disabled:cursor-default",
              liked
                ? "border-cyan-300/50 bg-cyan-300/10 text-cyan-100"
                : "border-white/10 bg-white/[0.03] text-white/60 hover:border-cyan-300/40 hover:text-cyan-100",
            )}
          >
            <Icon name="heart" className="h-3.5 w-3.5" />
            <span className="font-mono tabular-nums">{likes}</span>
          </button>
          <button
            type="button"
            data-testid={`offering-share-${offering.id}`}
            onClick={() => void handleShare()}
            aria-label="Share this note"
            title="Share this note"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 text-[11px] text-white/60 transition hover:border-hollow-lantern/40 hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            <Icon name="share" className="h-3.5 w-3.5" />
            Share
          </button>
        </div>
      </div>
      {likeError ? <p role="alert" className="mt-1.5 text-[10px] text-violet-200/85">{likeError}</p> : null}
      {shareNote ? (
        <p role="status" className="mt-1.5 text-[10px] text-white/45">
          {shareNote}
        </p>
      ) : null}
    </article>
  );
}
