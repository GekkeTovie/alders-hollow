"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { OfferingInputSchema, type OfferingRecord } from "@alders-hollow/shared";
import { ApiError, fetchOfferings, postOffering } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { MakerRequestsList } from "./MakerRequestsList";
import { Modal } from "./Modal";
import { OfferingCard, type OfferingCardRecord } from "./OfferingCard";

interface ShrineModalProps {
  open: boolean;
  onClose: () => void;
  onOffered?: () => void;
}

type FieldErrors = Partial<Record<"visitor_name" | "message" | "attachment_url", string>>;

function friendlyFieldError(field: string, message: string): string {
  if (field === "visitor_name") return "Add a name of up to 40 characters (letters, digits and simple punctuation).";
  if (field === "message") return "Write a note of 2 to 500 characters.";
  if (field === "attachment_url") return message.includes("http") ? "Use a full link that starts with http:// or https://." : "That link does not look valid.";
  return message;
}

export function ShrineModal({ open, onClose, onOffered }: ShrineModalProps) {
  const [visitorName, setVisitorName] = useState("");
  const [message, setMessage] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [offerings, setOfferings] = useState<OfferingRecord[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const loadOfferings = useCallback(async () => {
    setListLoading(true);
    try {
      const response = await fetchOfferings(15);
      setOfferings(response.items);
      setListError(null);
    } catch (err) {
      setListError(errorMessage(err));
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSubmitError(null);
    setSuccess(null);
    setFieldErrors({});
    setListLoading(true);
    fetchOfferings(15)
      .then((response) => {
        if (cancelled) return;
        setOfferings(response.items);
        setListError(null);
        const match = /^#offering-(\d+)$/.exec(window.location.hash);
        if (match) {
          window.setTimeout(() => {
            document.getElementById(`offering-${match[1]}`)?.scrollIntoView({ block: "center" });
          }, 120);
        }
      })
      .catch((err) => {
        if (!cancelled) setListError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    setSuccess(null);

    const parsed = OfferingInputSchema.safeParse({
      visitor_name: visitorName,
      message,
      attachment_url: attachmentUrl.trim() ? attachmentUrl.trim() : undefined,
    });

    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        if (field === "visitor_name" || field === "message" || field === "attachment_url") {
          nextErrors[field] = friendlyFieldError(field, issue.message);
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const response = await postOffering(parsed.data);
      setSuccess(
        `Your note is on the altar, ${response.offering.visitor_name}. Alder reads it as soon as he wakes up or has his hands free.`,
      );
      setMessage("");
      setAttachmentUrl("");
      await loadOfferings();
      onOffered?.();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const wait = err.retryAfterSeconds ? ` Try again in ${err.retryAfterSeconds} seconds.` : " Wait a moment before you try again.";
          setSubmitError(`${err.message}${wait}`);
        } else if (err.status === 400 && Array.isArray(err.issues)) {
          const nextErrors: FieldErrors = {};
          for (const rawIssue of err.issues) {
            const issue = rawIssue as { path?: unknown[]; message?: string };
            const field = String(issue.path?.[0] ?? "");
            if (field === "visitor_name" || field === "message" || field === "attachment_url") {
              nextErrors[field] = friendlyFieldError(field, issue.message ?? "Invalid value.");
            }
          }
          setFieldErrors(nextErrors);
          setSubmitError(!Object.keys(nextErrors).length ? err.message : "Check the highlighted fields.");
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

  return (
    <Modal open={open} onClose={onClose} title="A note for Alder" eyebrow="The Offering Altar" maxWidth="max-w-5xl">
      <div className="grid gap-7 lg:grid-cols-[1.05fr_0.95fr] lg:gap-9">
        <div className="min-w-0">
          <p className="text-sm leading-relaxed text-white/60">
            Leave a thought, question or request at the stone altar. Alder is a night owl: if he sleeps, he reads your note as soon as dusk falls.
          </p>

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div>
              <label htmlFor="offering-name" className="field-label">Your name</label>
              <input
                id="offering-name"
                name="visitor_name"
                type="text"
                autoComplete="name"
                maxLength={40}
                value={visitorName}
                onChange={(event) => setVisitorName(event.target.value)}
                placeholder="E.g. Merlijn"
                aria-invalid={Boolean(fieldErrors.visitor_name)}
                aria-describedby={fieldErrors.visitor_name ? "offering-name-error" : undefined}
                className="field"
                disabled={submitting}
              />
              {fieldErrors.visitor_name ? (
                <p id="offering-name-error" className="mt-1.5 text-xs text-rose-200/90">{fieldErrors.visitor_name}</p>
              ) : null}
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="offering-message" className="field-label">Your note</label>
                <span className="font-mono text-[10px] text-white/30">{message.length}/500</span>
              </div>
              <textarea
                id="offering-message"
                name="message"
                rows={5}
                maxLength={500}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="E.g. Can you make a drawing of the moon above the pond?"
                aria-invalid={Boolean(fieldErrors.message)}
                aria-describedby={fieldErrors.message ? "offering-message-error" : undefined}
                className="field min-h-[132px] resize-y leading-relaxed"
                disabled={submitting}
              />
              {fieldErrors.message ? (
                <p id="offering-message-error" className="mt-1.5 text-xs text-rose-200/90">{fieldErrors.message}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="offering-url" className="field-label">Link (optional)</label>
              <input
                id="offering-url"
                name="attachment_url"
                type="url"
                inputMode="url"
                maxLength={500}
                value={attachmentUrl}
                onChange={(event) => setAttachmentUrl(event.target.value)}
                placeholder="https://..."
                aria-invalid={Boolean(fieldErrors.attachment_url)}
                aria-describedby={fieldErrors.attachment_url ? "offering-url-error" : "offering-url-hint"}
                className="field"
                disabled={submitting}
              />
              <p id="offering-url-hint" className="mt-1.5 text-[11px] text-white/35">A reference to something outside the Hollow. Only http(s) links.</p>
              {fieldErrors.attachment_url ? (
                <p id="offering-url-error" className="mt-1.5 text-xs text-rose-200/90">{fieldErrors.attachment_url}</p>
              ) : null}
            </div>

            {submitError ? (
              <div role="alert" className="rounded-xl border border-rose-300/25 bg-rose-300/[0.07] px-4 py-3 text-sm leading-relaxed text-rose-100/90">
                {submitError}
              </div>
            ) : null}
            {success ? (
              <div role="status" className="rounded-xl border border-teal-300/25 bg-teal-300/[0.07] px-4 py-3 text-sm leading-relaxed text-teal-100/90">
                {success}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting ? "Placing note…" : "Place note on the altar"}
              </button>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">Up to 5 notes per minute</span>
            </div>
          </form>
        </div>

        <div className="min-w-0 border-t border-white/10 pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <div className="mb-6 border-b border-white/10 pb-6">
            <MakerRequestsList />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="eyebrow">On the altar</p>
              <h3 className="mt-1 font-display text-2xl text-hollow-parchment">What people left behind</h3>
            </div>
            <button
              type="button"
              onClick={() => void loadOfferings()}
              disabled={listLoading}
              className="btn-ghost !px-3 !py-1.5 !text-xs"
            >
              {listLoading ? "Loading…" : "Refresh"}
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {listError ? (
              <p className="rounded-xl border border-rose-300/20 bg-rose-300/[0.05] px-3.5 py-2.5 text-xs leading-relaxed text-rose-100/80">
                The notes could not be fetched. {listError}
              </p>
            ) : null}
            {listLoading && offerings.length === 0 ? (
              <div className="space-y-3" aria-label="Loading notes">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="h-24 animate-pulse rounded-xl border border-white/10 bg-white/[0.025]" />
                ))}
              </div>
            ) : null}
            {!listLoading && !listError && offerings.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm leading-relaxed text-white/45">
                The altar is empty for now. The first note can be yours.
              </p>
            ) : null}
            {offerings.map((offering) => (
              <OfferingCard key={offering.id} offering={offering as OfferingCardRecord} />
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
