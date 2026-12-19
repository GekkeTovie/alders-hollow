"use client";

import { Icon } from "@/components/Icon";
import { MemoriesGarden } from "@/components/MemoriesGarden";
import { ErrorBlock, LoadingBlock, CONTAINER, cn } from "@/components/Ui";
import { useBrainMri } from "@/lib/useBrainMri";

const STEPS = [
  {
    index: "01",
    title: "Consolidate",
    icon: "moon",
    body: "After sleep, the day's episodes are scored and filed into one of five beds.",
  },
  {
    index: "02",
    title: "Recall",
    icon: "refresh",
    body: "Each recall makes a memory stronger and leaves a mark on its 30-day strip.",
  },
  {
    index: "03",
    title: "Forget",
    icon: "drop",
    body: "When a bed is full, the weakest memory is pruned and written to the eviction log.",
  },
];

export default function MemoriesPage() {
  const { data, error, refresh, lastUpdated } = useBrainMri();

  return (
    <div className="pb-24">
      <div className={cn(CONTAINER, "max-w-6xl pt-8 sm:pt-10")}>
        <header className="min-w-0 border-b border-[rgba(232,217,184,0.14)] pb-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display text-4xl leading-none tracking-tight text-hollow-parchment sm:text-5xl">
                Alder&apos;s memory garden
              </h1>
              <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-[rgba(232,217,184,0.76)]">
                What Alder keeps after each sleep cycle, sorted into five beds. Each memory carries a 30-day recall
                strip: taller bars mean more recalls.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lastUpdated ? (
                <span className="font-mono text-[11px] text-[rgba(232,217,184,0.56)]">
                  Updated {new Date(lastUpdated).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                </span>
              ) : null}
              <button
                type="button"
                onClick={refresh}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[rgba(232,217,184,0.22)] bg-[rgba(232,217,184,0.04)] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
              >
                <Icon name="refresh" className="h-4 w-4" />
                Refresh
              </button>
            </div>
          </div>
        </header>

        <div className="space-y-7 pt-6">
          {error && data ? (
            <p role="alert" className="rounded-lg border border-[#E0895B]/45 bg-[#E0895B]/10 px-3 py-2 text-[12px] text-[#F6D3BE]">
              Live signal interrupted: {error}. Showing the last reading.
            </p>
          ) : null}

          {!data ? (
            error ? (
              <ErrorBlock message={`Memories could not be read. ${error}`} onRetry={refresh} />
            ) : (
              <LoadingBlock label="Reading Alder's memories…" />
            )
          ) : (
            <>
              <MemoriesGarden data={data} />

              <section aria-label="How memory works" className="min-w-0">
                <h2 className="font-display text-2xl text-hollow-parchment">How Alder remembers</h2>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  {STEPS.map((step) => (
                    <div key={step.index} className="panel min-w-0 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] text-hollow-lantern">{step.index}</span>
                        <Icon name={step.icon} className="h-4 w-4 text-[rgba(232,217,184,0.56)]" />
                      </div>
                      <h3 className="mt-2 font-display text-xl text-hollow-parchment">{step.title}</h3>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-[rgba(232,217,184,0.7)]">{step.body}</p>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
