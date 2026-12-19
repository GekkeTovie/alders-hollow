"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { BrainMriResponse, MriMemoryPartition } from "@alders-hollow/shared";
import { normalizeRecallStrip } from "@/lib/v21Ui";
import { Icon } from "./Icon";
import { cn } from "./Ui";

const BEDS: Record<string, { label: string; color: string; icon: string; empty: string }> = {
  episodic: {
    label: "Episodic",
    color: "#FFB84C",
    icon: "sun",
    empty: "Days, walks and small events are filed here after sleep.",
  },
  social: {
    label: "Social",
    color: "#38BDF8",
    icon: "heart",
    empty: "Visitors, promises and conversations are kept here.",
  },
  creation: {
    label: "Creation",
    color: "#A78BFA",
    icon: "spark",
    empty: "Drawings, songs and things Alder made are kept here.",
  },
  discovery: {
    label: "Discovery",
    color: "#C88A3B",
    icon: "star",
    empty: "Lessons about the Hollow and his own nature are kept here.",
  },
  maker_interaction: {
    label: "Maker",
    color: "#9AA8B8",
    icon: "gear",
    empty: "Requests to the Maker and his answers are kept here.",
  },
};

function bedMeta(partition: string) {
  return (
    BEDS[partition] ?? {
      label: partition.replace(/_/g, " "),
      color: "#FFB84C",
      icon: "ring",
      empty: "Memories of this kind are kept here after consolidation.",
    }
  );
}

function recallTotal(partitions: MriMemoryPartition[]): number {
  return partitions.reduce(
    (sum, partition) =>
      sum +
      partition.memories.reduce(
        (inner, memory) => inner + (memory.recall_strip ?? []).reduce((a, b) => a + b, 0),
        0,
      ),
    0,
  );
}

/** Garden plate: one stacked 30-day strip, drawn from real recall strips only. */
function RecallGardenPlate({ partitions, recalls }: { partitions: MriMemoryPartition[]; recalls: number }) {
  const days = useMemo(() => {
    return Array.from({ length: 30 }, (_, day) =>
      partitions.map((partition) => ({
        color: bedMeta(partition.partition).color,
        value: partition.memories.reduce((sum, memory) => sum + (memory.recall_strip?.[day] ?? 0), 0),
      })),
    );
  }, [partitions]);
  const dayTotals = days.map((stack) => stack.reduce((sum, item) => sum + item.value, 0));
  const max = Math.max(1, ...dayTotals);
  const activeDays = dayTotals.filter((value) => value > 0).length;
  const young = activeDays > 0 && activeDays <= 8;

  return (
    <div className="min-w-0">
      <div className="flex items-end gap-[3px] sm:gap-1" role="img" aria-label={`Thirty-day recall garden: ${recalls} recalls on ${activeDays} active days`}>
        {days.map((stack, dayIndex) => {
          const total = dayTotals[dayIndex] ?? 0;
          const height = total === 0 ? 5 : 14 + Math.sqrt(total / max) * 86;
          const label = dayIndex === 29 ? "today" : `${29 - dayIndex} days ago`;
          return (
            <span
              key={dayIndex}
              className="group relative flex h-24 min-w-0 flex-1 flex-col justify-end sm:h-32"
              title={`${label}: ${total} recall${total === 1 ? "" : "s"}`}
            >
              <span
                className={cn(
                  "flex w-full flex-col-reverse overflow-hidden rounded-t-[2px] transition-[height] duration-700",
                  total === 0 && "border border-dashed border-[rgba(232,217,184,0.22)] bg-transparent",
                )}
                style={{ height: `${height}%` }}
              >
                {total === 0 ? null : (
                  stack
                    .filter((item) => item.value > 0)
                    .map((item, stackIndex) => (
                      <span
                        key={stackIndex}
                        className="block w-full"
                        style={{ flexGrow: item.value, backgroundColor: item.color, minHeight: 2 }}
                      />
                    ))
                )}
              </span>
            </span>
          );
        })}
        <span className="sr-only">Oldest day on the left, today on the right.</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] text-[rgba(232,217,184,0.62)]">
        <span>30 days ago</span>
        <span>{recalls} recall{recalls === 1 ? "" : "s"}</span>
        <span>today</span>
      </div>
      {young ? (
        <p className="mt-2.5 text-[12px] leading-relaxed text-[rgba(232,217,184,0.68)]">
          Alder is still young: only the last {activeDays} day{activeDays === 1 ? "" : "s"} carry recall history. Flat
          dashed days are honest zeroes, not missing data.
        </p>
      ) : null}
    </div>
  );
}

function PartitionBed({ partition }: { partition: MriMemoryPartition }) {
  const meta = bedMeta(partition.partition);
  const percent = partition.limit > 0 ? Math.round((partition.used / partition.limit) * 100) : 0;
  const overfull = partition.used > partition.limit;
  const full = partition.used === partition.limit && partition.limit > 0;
  const radius = 16;
  const circumference = 2 * Math.PI * radius;

  return (
    <article
      id={`bed-${partition.partition}`}
      className={cn(
        "min-w-0 rounded-xl border bg-[rgba(14,11,8,0.35)] p-3.5 sm:p-4",
        overfull ? "border-[#E0895B]/70" : full ? "border-hollow-lantern/45" : "border-[rgba(232,217,184,0.14)]",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
            style={{ borderColor: `${meta.color}55`, backgroundColor: `${meta.color}14` }}
          >
            <Icon name={meta.icon} className="h-4 w-4" style={{ color: meta.color }} />
          </span>
          <div className="min-w-0">
            <h3 className="font-display text-lg leading-tight text-hollow-parchment">{meta.label}</h3>
            <p className="mt-0.5 text-[12px] text-[rgba(232,217,184,0.66)]">
              {partition.used} of {partition.limit} slots used · {partition.memories.length} shown
            </p>
          </div>
        </div>
        <div className="relative h-11 w-11 shrink-0" title={`${percent}% full`}>
          <svg viewBox="0 0 40 40" className="h-11 w-11 -rotate-90" aria-hidden="true">
            <circle cx="20" cy="20" r={radius} fill="none" stroke="rgba(232,217,184,0.12)" strokeWidth="3.2" />
            <circle
              cx="20"
              cy="20"
              r={radius}
              fill="none"
              stroke={overfull ? "#E0895B" : meta.color}
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - Math.min(1, percent / 100))}
              className="transition-[stroke-dashoffset] duration-700"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] tabular-nums text-hollow-parchment">
            {percent}%
          </span>
        </div>
      </div>

      {overfull ? (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-[#E0895B]/50 bg-[#E0895B]/10 px-3 py-2 text-[12px] leading-relaxed text-[#F6D3BE]">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-[#E0895B]" />
          <span>
            Overfull: {partition.used}/{partition.limit} slots ({percent}%). The bar is capped at 100%; the weakest
            memory is pruned on the next consolidation and written to the eviction log.
          </span>
        </p>
      ) : full ? (
        <p className="mt-3 flex items-start gap-2 rounded-lg border border-hollow-lantern/35 bg-hollow-lantern/[0.07] px-3 py-2 text-[12px] leading-relaxed text-[rgba(244,233,208,0.86)]">
          <Icon name="ring" className="mt-0.5 h-4 w-4 shrink-0 text-hollow-lantern" />
          <span>Full: the next memory filed here replaces the weakest one. Every eviction is logged below.</span>
        </p>
      ) : null}

      {partition.memories.length === 0 ? (
        <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-dashed border-[rgba(232,217,184,0.2)] px-3 py-3.5">
          <Icon name={meta.icon} className="mt-0.5 h-4 w-4 shrink-0" style={{ color: meta.color }} />
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-hollow-parchment/90">Bare bed · nothing planted yet</p>
            <p className="mt-1 text-[12px] leading-relaxed text-[rgba(232,217,184,0.66)]">{meta.empty}</p>
          </div>
        </div>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {partition.memories.map((memory) => {
            const strip = normalizeRecallStrip(memory.recall_strip);
            const stripTotal = strip.reduce((sum, value) => sum + value, 0);
            const strength = Math.round(memory.strength <= 1 ? memory.strength * 100 : memory.strength);
            return (
              <li key={memory.id} className="min-w-0 border-t border-[rgba(232,217,184,0.1)] pt-2.5 first:border-t-0 first:pt-0">
                <p className="break-words text-[13px] leading-relaxed text-[rgba(244,233,208,0.9)]">{memory.text}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[rgba(232,217,184,0.62)]">
                  <span className="inline-flex items-center gap-1">
                    <Icon name="star" className="h-3 w-3 text-hollow-lantern" />
                    Strength {strength}% · recalled {memory.recalled}× · day {memory.created_day}
                  </span>
                </div>
                <div className="mt-1.5 flex h-3 items-end gap-[2px]" aria-label={`${stripTotal} recalls in 30 days`}>
                  {strip.map((value, index) => (
                    <span
                      key={index}
                      className="block min-w-0 flex-1 rounded-[1px]"
                      style={{
                        height: `${value === 0 ? 20 : Math.min(100, 35 + Math.sqrt(value) * 30)}%`,
                        backgroundColor: value === 0 ? "rgba(232,217,184,0.16)" : meta.color,
                        opacity: value === 0 ? 1 : 0.8,
                      }}
                    />
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}

export function MemoriesGarden({ data }: { data: BrainMriResponse }) {
  const partitions = data.memory_partitions ?? [];
  const used = partitions.reduce((sum, p) => sum + p.used, 0);
  const limit = partitions.reduce((sum, p) => sum + p.limit, 0);
  const recalls = recallTotal(partitions);
  const strongest = partitions
    .flatMap((p) => p.memories)
    .reduce((best, m) => Math.max(best, Math.round(m.strength <= 1 ? m.strength * 100 : m.strength)), 0);
  const emptyBeds = partitions.filter((p) => p.memories.length === 0).length;

  if (partitions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[rgba(232,217,184,0.22)] px-4 py-8 text-center">
        <Icon name="moon" className="mx-auto h-6 w-6 text-hollow-lantern" />
        <p className="mt-2 font-display text-xl text-hollow-parchment">The garden is still bare</p>
        <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-[rgba(232,217,184,0.68)]">
          Alder has not filed any memories yet. After his next sleep cycle, the first beds appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6">
      <section aria-label="Recall garden" className="panel min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-2xl text-hollow-parchment">Recall garden</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[rgba(232,217,184,0.7)]">
              One bar per day, stacked by memory bed. Taller means more recalls.
            </p>
          </div>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-[rgba(232,217,184,0.72)]">
            <div>
              <dt className="inline">Slots </dt>
              <dd className="inline font-semibold tabular-nums text-hollow-parchment">{used}/{limit}</dd>
            </div>
            <div>
              <dt className="inline">Strongest </dt>
              <dd className="inline font-semibold tabular-nums text-hollow-parchment">{strongest}%</dd>
            </div>
            <div>
              <dt className="inline">Empty beds </dt>
              <dd className="inline font-semibold tabular-nums text-hollow-parchment">{emptyBeds}</dd>
            </div>
          </dl>
        </div>
        <div className="mt-4">
          <RecallGardenPlate partitions={partitions} recalls={recalls} />
        </div>
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
          {partitions.map((partition) => {
            const meta = bedMeta(partition.partition);
            return (
              <a
                key={partition.partition}
                href={`#bed-${partition.partition}`}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-[12px] text-[rgba(232,217,184,0.78)] hover:text-hollow-parchment"
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} aria-hidden="true" />
                {meta.label}
              </a>
            );
          })}
        </div>
      </section>

      <section aria-label="Memory partitions" className="min-w-0">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl text-hollow-parchment">The five beds</h2>
            <p className="mt-1 text-[13px] text-[rgba(232,217,184,0.66)]">
              Each bed holds one kind of memory. A full bed prunes its weakest memory.
            </p>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {partitions.map((partition) => (
            <PartitionBed key={partition.partition} partition={partition} />
          ))}
        </div>
      </section>

      {data.evictions.length > 0 ? (
        <section aria-label="Eviction log" className="panel min-w-0 p-4 sm:p-5">
          <h2 className="font-display text-2xl text-hollow-parchment">Pruned from the garden</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-[rgba(232,217,184,0.66)]">
            When a bed was full, the lowest-scoring memory was removed. Every eviction is kept here.
          </p>
          <ul className="mt-3 space-y-2.5">
            {data.evictions.slice(0, 12).map((eviction) => {
              const meta = bedMeta(eviction.partition);
              return (
                <li key={eviction.id} className="border-t border-[rgba(232,217,184,0.1)] pt-2.5 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: meta.color }}>
                      <Icon name={meta.icon} className="h-3.5 w-3.5" />
                      {meta.label}
                    </span>
                    <span className="font-mono text-[11px] text-[rgba(232,217,184,0.56)]">
                      Day {eviction.world_day} · score {eviction.final_score.toFixed(2)}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-[13px] leading-relaxed text-[rgba(244,233,208,0.8)]">“{eviction.evicted_text}”</p>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/brain"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-hollow-lantern/45 bg-hollow-lantern/[0.06] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
        >
          <Icon name="brain" className="h-4 w-4" />
          Open live MRI
        </Link>
        <Link href="/" className="inline-flex min-h-[44px] items-center px-2 text-[13px] text-[rgba(232,217,184,0.72)] underline decoration-[rgba(232,217,184,0.3)] underline-offset-4 hover:text-hollow-lantern">
          Back to the world
        </Link>
      </div>
    </div>
  );
}
