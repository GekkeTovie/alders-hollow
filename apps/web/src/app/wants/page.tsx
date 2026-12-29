"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WANT_KIND_META, type BountyBoardCard } from "@alders-hollow/shared";
import { fetchBountyBoard, fetchResidentWants } from "@/lib/api";
import { usePolled } from "@/lib/hooks";
import { buildWantsView, changedWantIds } from "@/lib/wantsView";
import { Icon } from "@/components/Icon";
import { ResidentWantsBoard } from "@/components/ResidentWantsBoard";
import { CONTAINER, ErrorBlock, cn } from "@/components/Ui";
import {
  EmptyWorkbench,
  LedgerStrip,
  RequestSheet,
  StatusLegend,
  WorkbenchPlate,
  WorkbenchSkeleton,
} from "@/components/WantsWorkbench";
import styles from "./wants.module.css";

const FORM_ACCENTS: Record<keyof typeof WANT_KIND_META, string> = {
  photo: "#D8C7A4",
  make: "#FFB84C",
  draw: "#C1762F",
  something_else: "#B7A27C",
};

export default function WantsPage() {
  // Same endpoint as the Bounty Board: one source, no second truth for requests.
  const { data, loading, error, refresh } = usePolled(fetchBountyBoard, 15000);
  const residentWants = usePolled(fetchResidentWants, 15000);
  const view = useMemo(() => (data ? buildWantsView(data) : null), [data]);

  const previousRef = useRef<BountyBoardCard[] | null>(null);
  const [freshIds, setFreshIds] = useState<number[]>([]);

  useEffect(() => {
    if (!view) return;
    const previous = previousRef.current;
    previousRef.current = view.requests;
    if (previous === null) return;
    const changed = changedWantIds(previous, view.requests);
    if (changed.length === 0) return;
    setFreshIds(changed);
    const timer = window.setTimeout(() => setFreshIds([]), 1400);
    return () => window.clearTimeout(timer);
  }, [view]);

  return (
    <div className="pb-24">
      <header className="relative overflow-hidden border-b border-[rgba(232,217,184,0.18)]">
        <div className="pointer-events-none absolute inset-0 hollow-grid opacity-25" aria-hidden="true" />
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(255,184,76,0.55)] to-transparent"
          aria-hidden="true"
        />
        <div className="relative mx-auto grid w-full max-w-7xl min-w-0 gap-7 px-4 pb-8 pt-7 sm:px-6 sm:pb-10 sm:pt-10 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:items-center lg:gap-12 lg:px-8">
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-hollow-lantern">
              Wants · The Maker&apos;s workbench
            </p>
            <h1 className="mt-3 text-balance font-display text-4xl leading-[1.05] tracking-[-0.015em] text-hollow-parchment sm:text-5xl lg:text-[3.35rem]">
              What Alder wants built
            </h1>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[rgba(232,217,184,0.78)] sm:text-base">
              When a wish keeps pulling at Alder, he walks to the Bounty Board and pins a request slip: a photograph,
              something to make, a drawing, or something else. Every slip is the same card you see on the board. Here
              on the workbench you answer it with a place or a take-down and a short note for him.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-[rgba(232,217,184,0.64)]">
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" />
                Live · refreshes every 15 s
              </span>
              <span>Same data as the Bounty Board</span>
              <span>Maker decides</span>
            </div>
          </div>
          <div className="min-w-0">
            {view ? (
              <WorkbenchPlate view={view} />
            ) : (
              <div className={cn(styles.plate, "p-5")} aria-hidden="true">
                <div className="space-y-3">
                  <div className="atlas-skeleton h-3 w-40 max-w-full" />
                  <div className="atlas-skeleton h-36 w-full" />
                  <div className="atlas-skeleton h-3 w-2/3" />
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className={cn(CONTAINER, "max-w-5xl space-y-6 pt-8")}>
        {error && view ? (
          <p role="alert" className="rounded-lg border border-[#D08770]/45 bg-[#D08770]/10 px-4 py-3 text-sm text-[#f2c8b8]">
            The latest refresh failed: {error}. Showing the last answer from the server.
          </p>
        ) : null}

        {!view && loading ? <WorkbenchSkeleton label="Reading Alder's wants…" /> : null}
        {!view && error && !loading ? <ErrorBlock message={`Wants could not be read. ${error}`} onRetry={refresh} /> : null}

        {view ? (
          <>
            <LedgerStrip view={view} />
            <StatusLegend view={view} />
            <ResidentWantsBoard
              data={residentWants.data}
              loading={residentWants.loading}
              error={residentWants.error}
              refresh={residentWants.refresh}
            />

            {view.isEmpty ? <EmptyWorkbench view={view} /> : null}

            <section className={cn(styles.sheet, "p-4 sm:p-5")} aria-labelledby="want-forms-title">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="want-forms-title" className="font-display text-xl text-hollow-parchment sm:text-2xl">
                  Four forms on the Bounty Board
                </h2>
                <p className="text-xs text-[rgba(232,217,184,0.62)]">The form Alder picks shapes the slip.</p>
              </div>
              <div className="mt-3 grid gap-px overflow-hidden rounded-lg border border-[rgba(232,217,184,0.14)] bg-[rgba(232,217,184,0.12)] sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(WANT_KIND_META).map(([key, kind]) => {
                  const accent = FORM_ACCENTS[key as keyof typeof WANT_KIND_META] ?? "#FFB84C";
                  return (
                    <div key={kind.label} className="min-w-0 bg-[#0f1116] p-3.5">
                      <p
                        className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em]"
                        style={{ color: accent }}
                      >
                        <Icon name={kind.icon} className="h-4 w-4 shrink-0" />
                        {kind.label}
                      </p>
                      <p className="mt-2 text-[13px] leading-relaxed text-[rgba(232,217,184,0.76)]">{kind.hint}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(232,217,184,0.16)] pb-3">
              <h2 className="font-display text-2xl text-hollow-parchment sm:text-[1.65rem]">
                Maker desk{" "}
                <span className="ml-1 align-middle font-mono text-[11px] font-normal uppercase tracking-[0.1em] text-[rgba(232,217,184,0.6)]">
                  {view.requests.length} request{view.requests.length === 1 ? "" : "s"}
                </span>
              </h2>
              <button type="button" onClick={refresh} className="btn-ghost w-full sm:w-auto">
                <Icon name="refresh" className={cn("h-4 w-4", loading && "animate-spin")} />
                {loading ? "Refreshing…" : "Refresh"}
              </button>
            </div>

            {view.requests.length > 0 ? (
              <div className="space-y-4">
                {view.requests.map((request) => (
                  <RequestSheet
                    key={request.id}
                    request={request}
                    fresh={freshIds.includes(request.id)}
                    onUpdated={refresh}
                  />
                ))}
              </div>
            ) : (
              <p className="text-sm leading-relaxed text-[rgba(232,217,184,0.68)]">
                When Alder pins his next card, the request sheet appears here with a place and take-down control.
              </p>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
