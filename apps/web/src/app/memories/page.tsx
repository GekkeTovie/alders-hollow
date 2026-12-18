"use client";

import Link from "next/link";
import { useMemo } from "react";
import { MemoryPartitionsPanel } from "@/components/BrainMriView";
import { Icon } from "@/components/Icon";
import { MemoryGardenVisual, ObservatoryHero } from "@/components/PageVisuals";
import { ErrorBlock, LoadingBlock, Panel, SectionHeading, cn, CONTAINER } from "@/components/Ui";
import { useBrainMri } from "@/lib/useBrainMri";

const STEPS = [
  {
    index: "01",
    title: "Consolidate",
    icon: "moon",
    body: "After sleep, the day's episodes are scored and filed into one of five partitions.",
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
    body: "When a partition is full, the weakest memory is pruned and logged in the eviction log.",
  },
];

export default function MemoriesPage() {
  const { data, error, refresh } = useBrainMri();

  const summary = useMemo(() => {
    const partitions = data?.memory_partitions ?? [];
    const shown = partitions.reduce((sum, partition) => sum + partition.memories.length, 0);
    const used = partitions.reduce((sum, partition) => sum + partition.used, 0);
    const limit = partitions.reduce((sum, partition) => sum + partition.limit, 0);
    const recalls = partitions.reduce(
      (sum, partition) =>
        sum +
        partition.memories.reduce(
          (inner, memory) => inner + (memory.recall_strip ?? []).reduce((a, b) => a + b, 0),
          0,
        ),
      0,
    );
    const strongest = partitions
      .flatMap((partition) => partition.memories)
      .reduce((best, memory) => Math.max(best, Math.round(memory.strength <= 1 ? memory.strength * 100 : memory.strength)), 0);
    const bars = Array.from({ length: 30 }, (_, day) =>
      partitions.reduce(
        (sum, partition) =>
          sum + partition.memories.reduce((inner, memory) => inner + (memory.recall_strip?.[day] ?? 0), 0),
        0,
      ),
    );
    const colors = partitions.map((partition) => {
      const map: Record<string, string> = {
        episodic: "#FFB84C",
        social: "#38BDF8",
        creation: "#A78BFA",
        discovery: "#C88A3B",
        maker_interaction: "#7C8FA6",
      };
      return map[partition.partition] ?? "#FFB84C";
    });
    return { shown, used, limit, recalls, strongest, bars, colors, count: partitions.length };
  }, [data]);

  return (
    <div className="pb-24">
      <ObservatoryHero
        eyebrow="Memory · five partitions"
        title="Alder's memories"
        lead="What Alder keeps after each sleep cycle. Every memory carries a 30-day recall strip: taller bars mean more recalls, and a dot marks two or more recalls on that day."
        visual={<MemoryGardenVisual bars={summary.bars} colors={summary.colors} />}
        meta={
          <>
            <span>Live from the mind stream</span>
            <span aria-hidden="true">·</span>
            <span>30-day recall strips</span>
          </>
        }
      />

      <div className={cn(CONTAINER, "max-w-6xl space-y-8 pt-8")}>
        {error ? (
          <ErrorBlock message={`Memories could not be read. ${error}`} onRetry={refresh} />
        ) : null}

        {!data ? (
          error ? null : <LoadingBlock label="Reading Alder's memories…" />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: "Partitions", value: summary.count, sub: "episodic · social · creation · discovery · maker" },
                { label: "Slots used", value: `${summary.used}/${summary.limit}`, sub: `${summary.shown} memories in the current window` },
                { label: "Recalls · 30 days", value: summary.recalls, sub: "every bar on the strips adds up" },
                { label: "Strongest memory", value: `${summary.strongest}%`, sub: "recall strength" },
              ].map((stat, index) => (
                <Panel key={stat.label} className={cn("hollow-reveal min-w-0 p-4", index === 0 && "hollow-reveal-delay-1")}>
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/35">{stat.label}</p>
                  <p className="mt-1.5 font-display text-3xl leading-none tabular-nums text-hollow-parchment">{stat.value}</p>
                  <p className="mt-2 text-[10px] leading-relaxed text-white/40">{stat.sub}</p>
                </Panel>
              ))}
            </div>

            <section aria-label="Memory partitions" className="min-w-0 space-y-3">
              <SectionHeading
                title="Partitions"
                note="30-day recall strips · oldest → today"
                action={
                  <Link
                    href="/brain"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] px-3.5 text-xs text-hollow-parchment/85 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern"
                  >
                    <Icon name="brain" className="h-3.5 w-3.5" />
                    Open live MRI
                  </Link>
                }
              />
              <p className="max-w-3xl text-[12px] leading-relaxed text-white/45">
                Each bar is one day. A ring shows how full the partition is; memories that are recalled more often grow stronger and last longer.
              </p>
              <MemoryPartitionsPanel partitions={data.memory_partitions} />
            </section>

            <section aria-label="How memory works" className="min-w-0 space-y-3">
              <SectionHeading title="How Alder remembers" note="sleep → recall → forgetting" />
              <div className="grid gap-3 md:grid-cols-3">
                {STEPS.map((step, index) => (
                  <Panel key={step.index} className={cn("hollow-reveal min-w-0 p-4 sm:p-5", index === 1 && "hollow-reveal-delay-1", index === 2 && "hollow-reveal-delay-2")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-hollow-lantern">{step.index}</span>
                      <Icon name={step.icon} className="h-4 w-4 text-white/35" />
                    </div>
                    <h3 className="mt-2 font-display text-xl text-hollow-parchment">{step.title}</h3>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-white/50">{step.body}</p>
                  </Panel>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
