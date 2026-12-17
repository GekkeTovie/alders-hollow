"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  VendingGiftInputSchema,
  type ItemCatalogEntry,
  type VendingGiftResponse,
} from "@alders-hollow/shared";
import { ApiError, fetchInventory, postVendingGift } from "@/lib/api";
import { categoryUi, sourceUi } from "@/lib/v21Ui";
import { errorMessage } from "@/lib/format";
import { Modal } from "./Modal";
import { Icon } from "./Icon";
import { ItemThumb } from "./V21Bits";
import { cn } from "./Ui";

type FieldErrors = Partial<Record<"visitor_name" | "item_slug" | "note", string>>;

function friendlyFieldError(field: string, message: string): string {
  if (field === "visitor_name") return "Add a name of up to 40 characters (letters, digits and simple punctuation).";
  if (field === "item_slug") return "Choose an item from the catalog.";
  if (field === "note") return "Keep the note under 160 characters.";
  return message;
}

/** Gift an item to Alder through the vending contraption: guaranteed drop, 100% of the time. */
export function VendingGiftModal({
  open,
  onClose,
  catalog: catalogProp,
  onGifted,
}: {
  open: boolean;
  onClose: () => void;
  catalog?: ItemCatalogEntry[];
  onGifted?: (response: VendingGiftResponse) => void;
}) {
  const [catalog, setCatalog] = useState<ItemCatalogEntry[]>(catalogProp ?? []);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [visitorName, setVisitorName] = useState("");
  const [itemSlug, setItemSlug] = useState("");
  const [note, setNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<VendingGiftResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setFieldErrors({});
    setResult(null);
    setNote("");
    if (catalogProp && catalogProp.length > 0) {
      setCatalog(catalogProp);
      setItemSlug((current) => current || catalogProp[0]?.slug || "");
      return;
    }
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError(null);
    fetchInventory()
      .then((response) => {
        if (cancelled) return;
        setCatalog(response.catalog);
        setItemSlug((current) => current || response.catalog[0]?.slug || "");
      })
      .catch((err) => {
        if (!cancelled) setCatalogError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, catalogProp]);

  const selectedItem = useMemo(() => catalog.find((item) => item.slug === itemSlug) ?? null, [catalog, itemSlug]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    const payload = {
      visitor_name: visitorName,
      item_slug: itemSlug,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const parsed = VendingGiftInputSchema.safeParse(payload);
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        if (field === "visitor_name" || field === "item_slug" || field === "note") {
          next[field] = friendlyFieldError(field, issue.message);
        }
      }
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const response = await postVendingGift(parsed.data);
      setResult(response);
      onGifted?.(response);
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
            if (field === "visitor_name" || field === "item_slug" || field === "note") {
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

  const giftedItem = result?.catalog_item ?? null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={result ? "Guaranteed drop!" : "Gift an item to Alder"}
      eyebrow="Vending contraption · 100% drop"
      maxWidth="max-w-xl"
    >
      {result && giftedItem ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl border border-hollow-lantern/30 bg-hollow-lantern/[0.06] p-3">
            <ItemThumb
              slug={giftedItem.slug}
              name={giftedItem.name}
              category={giftedItem.category}
              photoUrl={giftedItem.photo_url}
              ready={giftedItem.asset_status === "ready"}
              className="h-16 w-16"
            />
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold text-hollow-parchment">{giftedItem.name}</p>
              <p className="mt-0.5 text-[11px] text-white/55">
                {categoryUi(giftedItem.category).label} · {sourceUi("vending").label}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-hollow-parchment/70">
                Alder received your gift and it is already in his satchel.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setNote("");
              }}
              className="btn-ghost min-h-[40px] !px-3 !py-2 !text-xs"
            >
              Send another gift
            </button>
            <button type="button" onClick={onClose} className="btn-primary min-h-[40px] !px-3 !py-2 !text-xs">
              Close
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-white/60">
            The vending contraption never jams for visitors: every gift drops into Alder&apos;s satchel with a &quot;Visitor Gift&quot; badge.
            Choose something from the catalog, leave a note, and he will find it on his next step.
          </p>

          {catalogError ? (
            <p role="alert" className="rounded-xl border border-violet-300/25 bg-violet-300/[0.06] px-3 py-2 text-xs text-violet-100/90">
              The catalog could not be read. {catalogError}
            </p>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="gift-name" className="field-label">
                Your name
              </label>
              <input
                id="gift-name"
                name="visitor_name"
                type="text"
                autoComplete="name"
                maxLength={40}
                value={visitorName}
                onChange={(event) => setVisitorName(event.target.value)}
                placeholder="e.g. Merlijn"
                aria-invalid={Boolean(fieldErrors.visitor_name)}
                aria-describedby={fieldErrors.visitor_name ? "gift-name-error" : undefined}
                className="field"
                disabled={submitting}
              />
              {fieldErrors.visitor_name ? (
                <p id="gift-name-error" className="mt-1.5 text-xs text-violet-200/90">
                  {fieldErrors.visitor_name}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="gift-item" className="field-label">
                Item
              </label>
              <select
                id="gift-item"
                name="item_slug"
                value={itemSlug}
                onChange={(event) => setItemSlug(event.target.value)}
                aria-invalid={Boolean(fieldErrors.item_slug)}
                className="field"
                disabled={submitting || catalogLoading}
              >
                {catalog.length === 0 ? <option value="">{catalogLoading ? "Loading catalog…" : "No items yet"}</option> : null}
                {catalog.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.name} — {categoryUi(item.category).label}
                  </option>
                ))}
              </select>
              {fieldErrors.item_slug ? <p className="mt-1.5 text-xs text-violet-200/90">{fieldErrors.item_slug}</p> : null}
              {selectedItem ? (
                <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-2">
                  <ItemThumb
                    slug={selectedItem.slug}
                    name={selectedItem.name}
                    category={selectedItem.category}
                    photoUrl={selectedItem.photo_url}
                    ready={selectedItem.asset_status === "ready"}
                    className="h-10 w-10"
                  />
                  <p className="min-w-0 break-words text-[11px] leading-relaxed text-white/55">{selectedItem.description}</p>
                </div>
              ) : null}
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="gift-note" className="field-label">
                  Note (optional)
                </label>
                <span className="font-mono text-[10px] text-white/30">{note.length}/160</span>
              </div>
              <input
                id="gift-note"
                name="note"
                type="text"
                maxLength={160}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="e.g. For your next experiment!"
                aria-invalid={Boolean(fieldErrors.note)}
                className="field"
                disabled={submitting}
              />
              {fieldErrors.note ? <p className="mt-1.5 text-xs text-violet-200/90">{fieldErrors.note}</p> : null}
            </div>

            {submitError ? (
              <div role="alert" className="rounded-xl border border-violet-300/25 bg-violet-300/[0.07] px-4 py-3 text-sm leading-relaxed text-violet-100/90">
                {submitError}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button type="submit" className={cn("btn-primary min-h-[42px]")} disabled={submitting || !itemSlug}>
                <Icon name="gift" className="h-4 w-4" />
                {submitting ? "Dropping your gift…" : "Send gift"}
              </button>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/30">Always drops · 100%</span>
            </div>
          </form>
        </div>
      )}
    </Modal>
  );
}
