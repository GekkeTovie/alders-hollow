"use client";

import { useMemo, useState } from "react";
import type { MemoryKind, MemoryRecord } from "@alders-hollow/shared";
import { fetchMemories } from "@/lib/api";
import {
  clamp,
  formatDateTime,
  MEMORY_KIND_LABELS,
  MEMORY_KIND_TONES as KIND_TONES,
} from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Badge, cn, CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, Meter, PageHeader, Panel, SectionHeading, StatCard } from "@/components/Ui";

const FILTERS: Array<{ id: "all" | MemoryKind; label: string }> = [
  { id: "all", label: "Alles" },
  { id: "episodic", label: "Gebeurtenissen" },
  { id: "social", label: "Bezoek" },
  { id: "creation", label: "Maaksels" },
  { id: "discovery", label: "Ontdekkingen" },
];

function MemoryRow({ memory }: { memory: MemoryRecord }) {
  return (
    <article className="rounded-2xl border border-white/10 bg-[#0c131f]/70 p-4 transition hover:border-white/20 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={KIND_TONES[memory.kind] ?? "muted"}>{MEMORY_KIND_LABELS[memory.kind] ?? memory.kind}</Badge>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">dag {memory.created_day}</span>
      </div>
      <p className="mt-3 break-words font-display text-lg leading-relaxed text-hollow-parchment/90">{memory.text}</p>
      <div className="mt-4 flex items-center gap-3">
        <Meter value={clamp(memory.strength)} tone={memory.strength > 0.65 ? "amber" : "teal"} className="flex-1" />
        <span className="w-10 shrink-0 text-right font-mono text-[10px] text-white/40">{Math.round(clamp(memory.strength) * 100)}%</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-white/35">
        <span>{memory.recalled}× opgehaald</span>
        <span>{memory.last_recalled_at ? `laatst geraadpleegd ${formatDateTime(memory.last_recalled_at)}` : `vastgelegd ${formatDateTime(memory.created_at)}`}</span>
      </div>
    </article>
  );
}

export default function MemoriesPage() {
  const { data, loading, error, refresh, lastUpdated } = usePolled(fetchMemories, 20000);
  const [filter, setFilter] = useState<"all" | MemoryKind>("all");

  const memories = data?.long ?? [];
  const beliefs = data?.beliefs ?? [];

  const counts = useMemo(() => {
    const base: Record<"all" | MemoryKind, number> = {
      all: memories.length,
      episodic: 0,
      social: 0,
      creation: 0,
      discovery: 0,
    };
    for (const memory of memories) base[memory.kind] += 1;
    return base;
  }, [memories]);

  const filtered = useMemo(
    () => (filter === "all" ? memories : memories.filter((memory) => memory.kind === filter)),
    [filter, memories],
  );

  const averageStrength = useMemo(() => {
    if (memories.length === 0) return 0;
    return memories.reduce((sum, memory) => sum + clamp(memory.strength), 0) / memories.length;
  }, [memories]);

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="Herinneringen · langetermijngeheugen"
        title="Wat blijft er hangen"
        lead="Alder onthoudt niet alles. Er zijn maar vijftig plaatsen: wat vaag wordt of nooit terugkomt, verdwijnt naar het archief."
        meta="ARCHIEF 03 / 04"
      />
      <div className={cn(CONTAINER, "space-y-10 pt-8 sm:pt-10")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/30">
            {lastUpdated ? `bijgewerkt ${formatDateTime(new Date(lastUpdated).toISOString())} · ververst elke 20 s` : "live overzicht"}
          </p>
          <button type="button" onClick={refresh} className="btn-ghost !px-3 !py-1.5 !text-xs">Ververs</button>
        </div>

        {loading && !data ? <LoadingBlock label="Herinneringen worden opgehaald…" /> : null}
        {error && !data ? <ErrorBlock message={error} onRetry={refresh} /> : null}

        {data ? (
          <>
            <section className="grid grid-cols-2 gap-4 lg:grid-cols-3" aria-label="Geheugenstatistieken">
              <StatCard
                label="Actieve herinneringen"
                value={`${memories.length} / 50`}
                sub={memories.length >= 50 ? "Het geheugen zit vol; de zwakste herinnering wordt voortaan verdrongen." : `Nog ${50 - memories.length} plaatsen vrij.`}
              />
              <StatCard
                label="Gearchiveerd"
                value={data.archived_count}
                sub="Verdrongen door sterkere, recentere of vaker opgehaalde herinneringen."
              />
              <div className="col-span-2 lg:col-span-1">
                <StatCard
                  label="Gemiddelde sterkte"
                  value={`${Math.round(averageStrength * 100)}%`}
                  sub={<Meter value={averageStrength} tone="amber" className="mt-1" />}
                />
              </div>
            </section>

            <section className="grid gap-8 lg:grid-cols-12" aria-label="Herinneringen en overtuigingen">
              <div className="min-w-0 lg:col-span-8">
                <SectionHeading
                  index="01"
                  title="Langetermijngeheugen"
                  note={`${filtered.length} ${filtered.length === 1 ? "herinnering" : "herinneringen"}`}
                />
                <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter herinneringen op soort">
                  {FILTERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={filter === item.id}
                      onClick={() => setFilter(item.id)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                        filter === item.id
                          ? "border-hollow-lantern/50 bg-hollow-lantern/10 text-hollow-lantern"
                          : "border-white/10 bg-white/[0.02] text-white/50 hover:border-white/25 hover:text-hollow-parchment",
                      )}
                    >
                      {item.label} <span className="ml-1 font-mono text-[10px] opacity-60">{counts[item.id]}</span>
                    </button>
                  ))}
                </div>

                {filtered.length === 0 ? (
                  <EmptyBlock title={memories.length === 0 ? "Het geheugen is nog leeg" : "Geen herinneringen van deze soort"}>
                    {memories.length === 0
                      ? "Tijdens zijn slaap bewaart Alder wat de nacht waard was. De eerste herinneringen verschijnen na de eerste consolidatie."
                      : "Kies een ander filter om zijn andere herinneringen te zien."}
                  </EmptyBlock>
                ) : (
                  <div className="space-y-4">
                    {filtered.map((memory) => (
                      <MemoryRow key={memory.id} memory={memory} />
                    ))}
                  </div>
                )}
              </div>

              <aside className="min-w-0 space-y-6 lg:col-span-4">
                <div>
                  <SectionHeading index="02" title="Overtuigingen" note="met bewijskracht" />
                  <Panel className="p-5 sm:p-6">
                    {beliefs.length === 0 ? (
                      <p className="text-sm leading-relaxed text-white/50">
                        Nog geen overtuigingen. Die ontstaan pas als meerdere nachten hetzelfde patroon laten zien.
                      </p>
                    ) : (
                      <ul className="space-y-4">
                        {beliefs.map((belief) => (
                          <li key={belief.id} className="border-t border-white/10 pt-4 first:border-t-0 first:pt-0">
                            <p className="break-words font-display text-[15px] leading-relaxed text-hollow-parchment/85">{belief.text}</p>
                            <div className="mt-2.5 flex items-center gap-3">
                              <Meter value={clamp(belief.confidence)} tone="amber" className="flex-1" />
                              <span className="shrink-0 font-mono text-[10px] text-white/45">{Math.round(clamp(belief.confidence) * 100)}%</span>
                            </div>
                            <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-white/30">{belief.evidence}× bewijs</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                </div>

                <Panel className="border-white/10 bg-white/[0.02] p-5">
                  <p className="eyebrow">Hoe het verdringen werkt</p>
                  <p className="mt-2.5 text-sm leading-relaxed text-white/55">
                    Bij meer dan vijftig herinneringen verdwijnt de zwakste. De score weegt sterkte, hoe recent iets is en hoe vaak het werd opgehaald.
                  </p>
                  <p className="mt-3 font-mono text-[10px] uppercase leading-relaxed tracking-[0.1em] text-white/30">
                    sterkte × verval + log(opgehaald + 1)
                  </p>
                </Panel>
              </aside>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
