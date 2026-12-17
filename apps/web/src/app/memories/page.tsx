"use client";

import Link from "next/link";
import { MemoryPartitionsPanel } from "@/components/BrainMriView";
import { ErrorBlock, LoadingBlock, SectionHeading } from "@/components/Ui";
import { useBrainMri } from "@/lib/useBrainMri";

export default function MemoriesPage() {
  const { data, error, refresh } = useBrainMri();
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Memory · five partitions</p>
          <h1 className="mt-1 font-display text-3xl leading-tight text-hollow-parchment sm:text-4xl">Alder&apos;s memories</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
            What Alder keeps after each sleep cycle. Every memory carries a 30-day recall strip: taller bars mean more recalls,
            and a dot marks two or more recalls on that day.
          </p>
        </div>
        <Link
          href="/brain"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] px-3.5 text-xs text-hollow-parchment/85 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern"
        >
          Open live MRI
        </Link>
      </div>

      {error ? (
        <div className="mb-4">
          <ErrorBlock message={`Memories could not be read. ${error}`} onRetry={refresh} />
        </div>
      ) : null}

      {!data ? (
        error ? null : <LoadingBlock label="Reading Alder's memories…" />
      ) : (
        <section aria-label="Memory partitions" className="min-w-0 space-y-3">
          <SectionHeading title="Partitions" note="30-day recall strips · oldest → today" />
          <MemoryPartitionsPanel partitions={data.memory_partitions} />
        </section>
      )}
    </div>
  );
}
