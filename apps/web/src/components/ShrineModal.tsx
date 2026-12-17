"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { OfferingInputSchema, type OfferingRecord } from "@alders-hollow/shared";
import { ApiError, fetchOfferings, postOffering } from "@/lib/api";
import {
  errorMessage,
  formatDateTime,
  OFFERING_STATUS_LABELS,
  OFFERING_STATUS_TONES,
} from "@/lib/format";
import { MakerRequestsList } from "./MakerRequestsList";
import { Modal } from "./Modal";
import { Badge } from "./Ui";

interface ShrineModalProps {
  open: boolean;
  onClose: () => void;
  onOffered?: () => void;
}

type FieldErrors = Partial<Record<"visitor_name" | "message" | "attachment_url", string>>;

function friendlyFieldError(field: string, message: string): string {
  if (field === "visitor_name") return "Vul een naam in van maximaal 40 tekens (letters, cijfers en eenvoudige leestekens).";
  if (field === "message") return "Schrijf een briefje van 2 tot 500 tekens.";
  if (field === "attachment_url") return message.includes("http") ? "Gebruik een volledige link die begint met http:// of https://." : "Die link lijkt niet geldig.";
  return message;
}

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : null;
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
        `Je briefje ligt op het altaar, ${response.offering.visitor_name}. Alder leest het zodra hij wakker is of zijn handen vrij heeft.`,
      );
      setMessage("");
      setAttachmentUrl("");
      await loadOfferings();
      onOffered?.();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const wait = err.retryAfterSeconds ? ` Probeer het over ${err.retryAfterSeconds} seconden opnieuw.` : " Wacht even voor je het opnieuw probeert.";
          setSubmitError(`${err.message}${wait}`);
        } else if (err.status === 400 && Array.isArray(err.issues)) {
          const nextErrors: FieldErrors = {};
          for (const rawIssue of err.issues) {
            const issue = rawIssue as { path?: unknown[]; message?: string };
            const field = String(issue.path?.[0] ?? "");
            if (field === "visitor_name" || field === "message" || field === "attachment_url") {
              nextErrors[field] = friendlyFieldError(field, issue.message ?? "Ongeldige waarde.");
            }
          }
          setFieldErrors(nextErrors);
          setSubmitError(!Object.keys(nextErrors).length ? err.message : "Controleer de gemarkeerde velden.");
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
    <Modal open={open} onClose={onClose} title="Een briefje voor Alder" eyebrow="Het Offer-Altaar · Shrine" maxWidth="max-w-5xl">
      <div className="grid gap-7 lg:grid-cols-[1.05fr_0.95fr] lg:gap-9">
        <div className="min-w-0">
          <p className="text-sm leading-relaxed text-white/60">
            Laat een gedachte, vraag of verzoek achter bij het stenen altaar. Alder is een nachtuil: slaapt hij, dan leest hij je briefje zodra de schemering valt.
          </p>

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div>
              <label htmlFor="offering-name" className="field-label">Je naam</label>
              <input
                id="offering-name"
                name="visitor_name"
                type="text"
                autoComplete="name"
                maxLength={40}
                value={visitorName}
                onChange={(event) => setVisitorName(event.target.value)}
                placeholder="Bijv. Merlijn"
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
                <label htmlFor="offering-message" className="field-label">Je briefje</label>
                <span className="font-mono text-[10px] text-white/30">{message.length}/500</span>
              </div>
              <textarea
                id="offering-message"
                name="message"
                rows={5}
                maxLength={500}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Bijv. Kun je een tekening maken van de maan boven de vijver?"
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
              <label htmlFor="offering-url" className="field-label">Link (optioneel)</label>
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
              <p id="offering-url-hint" className="mt-1.5 text-[11px] text-white/35">Een verwijzing naar iets buiten de Hollow. Alleen http(s)-links.</p>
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
                {submitting ? "Briefje wordt gelegd…" : "Leg briefje op het altaar"}
              </button>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">max. 5 per minuut</span>
            </div>
          </form>
        </div>

        <div className="min-w-0 border-t border-white/10 pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <div className="mb-6 border-b border-white/10 pb-6">
            <MakerRequestsList />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Op het altaar</p>
              <h3 className="mt-1 font-display text-2xl text-hollow-parchment">Wat mensen achterlieten</h3>
            </div>
            <button
              type="button"
              onClick={() => void loadOfferings()}
              disabled={listLoading}
              className="btn-ghost !px-3 !py-1.5 !text-xs"
            >
              {listLoading ? "Laden…" : "Ververs"}
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {listError ? (
              <p className="rounded-xl border border-rose-300/20 bg-rose-300/[0.05] px-3.5 py-2.5 text-xs leading-relaxed text-rose-100/80">
                De briefjes konden niet worden opgehaald. {listError}
              </p>
            ) : null}
            {listLoading && offerings.length === 0 ? (
              <div className="space-y-3" aria-label="Briefjes worden geladen">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="h-24 animate-pulse rounded-xl border border-white/10 bg-white/[0.025]" />
                ))}
              </div>
            ) : null}
            {!listLoading && !listError && offerings.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm leading-relaxed text-white/45">
                Het altaar is nog leeg. Het eerste briefje mag van jou zijn.
              </p>
            ) : null}
            {offerings.map((offering) => {
              const link = safeHttpUrl(offering.attachment_url);
              return (
                <article key={offering.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-medium text-hollow-parchment">{offering.visitor_name}</p>
                    <Badge tone={OFFERING_STATUS_TONES[offering.status]}>{OFFERING_STATUS_LABELS[offering.status]}</Badge>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-white/65">{offering.message}</p>
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="mt-2 block truncate font-mono text-[11px] text-teal-200/75 underline decoration-teal-200/25 underline-offset-2 hover:text-teal-100"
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
                  <p className="mt-2.5 font-mono text-[10px] text-white/30">{formatDateTime(offering.created_at)}</p>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
