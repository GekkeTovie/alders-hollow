"use client";

import type { ReactNode } from "react";
import type {
  ArtifactRecord,
  BeliefRecord,
  CausalLearningRecord,
  InterestRecord,
  MindResponse,
  WhoResponse,
} from "@alders-hollow/shared";
import { actionLabel, locationName } from "@/lib/config";
import { fetchArtifacts, fetchMind, fetchWho } from "@/lib/api";
import {
  clamp,
  formatDateTime,
  formatSigned,
  INTEREST_STAGE_LABELS,
  INTEREST_STAGE_TONES,
  OFFERING_STATUS_LABELS,
  OFFERING_STATUS_TONES,
  SHEET_SECTION_LABELS,
  WAITING_STATUS_LABELS,
  WAITING_STATUS_TONES,
} from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Badge, cn, CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, Meter, PageHeader, Panel, SectionHeading } from "@/components/Ui";

interface BrainData {
  who: WhoResponse;
  mind: MindResponse;
  artifacts: ArtifactRecord[];
}

async function loadBrain(): Promise<BrainData> {
  const [who, mind, artifacts] = await Promise.all([fetchWho(), fetchMind(), fetchArtifacts({ limit: 40 })]);
  return { who, mind, artifacts: artifacts.items };
}

const LOCKED_SECTIONS = ["core", "drives", "quirks", "fears"] as const;

function Bullet({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5 text-sm leading-relaxed text-white/70">
      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-hollow-lantern/75" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

function CharacterSheet({ who }: { who: WhoResponse }) {
  const locked = who.sheet_locked ?? [];
  const fallbackCore = locked.length === 0 ? (who.core ?? []).map((text, index) => ({ id: index, section: "core", text })) : [];
  const allLocked = locked.length > 0 ? locked : fallbackCore;
  const groups = LOCKED_SECTIONS.map((section) => ({
    section,
    label: SHEET_SECTION_LABELS[section] ?? section,
    lines: allLocked.filter((line) => line.section === section),
  })).filter((group) => group.lines.length > 0);
  const selfAdded = who.sheet_self_added ?? [];

  return (
    <Panel className="p-5 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-5">
        <div>
          <p className="eyebrow">Karakterblad · gelockt</p>
          <h2 className="mt-2 font-display text-3xl leading-tight text-hollow-parchment">{who.name}</h2>
          <p className="mt-1 text-sm text-white/45">{who.species}</p>
        </div>
        <span className="rounded-full border border-white/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-white/35">
          {groups.reduce((sum, group) => sum + group.lines.length, 0)} vaste regels
        </span>
      </div>

      <div className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {groups.map((group) => (
          <div key={group.section} className={group.section === "core" ? "sm:col-span-2" : undefined}>
            <h3 className="mb-2.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-hollow-lantern/80">
              <span className="inline-block h-px w-4 bg-hollow-lantern/50" aria-hidden="true" />
              {group.label}
            </h3>
            <ul className="space-y-2.5">
              {group.lines.map((line) => (
                <Bullet key={`${group.section}-${line.id}-${line.text.slice(0, 12)}`}>{line.text}</Bullet>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-7 rounded-2xl border border-hollow-lantern/20 bg-hollow-lantern/[0.045] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.2em] text-hollow-lantern">Zelf toegevoegd</h3>
          <span className="font-mono text-[10px] text-white/35">max. 15 · 6 nachten bewijs · 30 nachten trouw</span>
        </div>
        {selfAdded.length === 0 ? (
          <p className="mt-3 text-sm leading-relaxed text-white/50">
            Nog geen eigen regels. Een nieuwe overtuiging over zichzelf krijgt pas vaste vorm na zes nachten hard bewijs.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {selfAdded.map((line) => (
              <li key={line.id} className="flex flex-col gap-1 border-t border-white/10 pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <span className="min-w-0 break-words text-sm leading-relaxed text-hollow-parchment/85">{line.text}</span>
                <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.1em] text-white/35">
                  {line.evidence_nights}× bevestigd{line.last_confirmed_day ? ` · dag ${line.last_confirmed_day}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function BeliefList({ beliefs }: { beliefs: BeliefRecord[] }) {
  return (
    <Panel className="p-5 sm:p-6">
      <p className="eyebrow">Overtuigingen</p>
      <h2 className="mt-2 font-display text-2xl text-hollow-parchment">Wat hij denkt te weten</h2>
      {beliefs.length === 0 ? (
        <p className="mt-4 text-sm leading-relaxed text-white/50">
          Nog geen overtuigingen vastgelegd. Tijdens zijn slaap weegt Alder bewijs en past hij ze aan.
        </p>
      ) : (
        <ul className="mt-5 space-y-4">
          {beliefs.map((belief) => (
            <li key={belief.id} className="border-t border-white/10 pt-4 first:border-t-0 first:pt-0">
              <p className="break-words font-display text-[15px] leading-relaxed text-hollow-parchment/85">{belief.text}</p>
              <div className="mt-2.5 flex items-center gap-3">
                <Meter value={clamp(belief.confidence)} tone="amber" className="flex-1" />
                <span className="w-10 shrink-0 text-right font-mono text-[10px] text-white/45">{Math.round(clamp(belief.confidence) * 100)}%</span>
              </div>
              <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-white/30">{belief.evidence}× bewijs · bijgewerkt {formatDateTime(belief.updated_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function CompassPanel({ mind, artifacts }: { mind: MindResponse; artifacts: ArtifactRecord[] }) {
  const compassArtifacts = artifacts.filter((artifact) => artifact.kind === "compass");
  const compass =
    mind.compass ??
    (compassArtifacts[0]
      ? { day: compassArtifacts[0].world_day, text: compassArtifacts[0].content, updated_at: compassArtifacts[0].created_at }
      : null);
  const diaries = artifacts.filter((artifact) => artifact.kind === "diary");
  const latestDiary = diaries[0];

  return (
    <div className="space-y-5">
      <Panel className="relative overflow-hidden border-hollow-lantern/25 p-5 sm:p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,184,76,0.12),transparent_58%)]" aria-hidden="true" />
        <div className="relative">
          <div className="flex items-center justify-between gap-3">
            <p className="eyebrow">Kompas</p>
            {compass ? <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/35">dag {compass.day}</span> : null}
          </div>
          {compass ? (
            <p className="mt-3 whitespace-pre-wrap break-words font-display text-xl italic leading-relaxed text-hollow-parchment/90 sm:text-[1.35rem]">
              “{compass.text}”
            </p>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-white/50">
              Alder heeft zijn kompas nog niet herschreven. Na zijn eerste slaapcyclus verschijnt hier zijn richting.
            </p>
          )}
          {compass ? (
            <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.12em] text-white/30">bijgewerkt {formatDateTime(compass.updated_at)}</p>
          ) : null}
        </div>
      </Panel>

      <Panel className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="eyebrow">Dagboek</p>
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/30">{diaries.length} {diaries.length === 1 ? "nacht" : "nachten"}</span>
        </div>
        {latestDiary ? (
          <>
            <p className="mt-3 line-clamp-4 whitespace-pre-wrap break-words font-display text-base italic leading-relaxed text-hollow-parchment/75">
              {latestDiary.content}
            </p>
            <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.12em] text-white/30">
              {latestDiary.title} · {formatDateTime(latestDiary.created_at)}
            </p>
            {diaries.length > 1 ? (
              <ul className="mt-4 space-y-1.5 border-t border-white/10 pt-3 text-xs text-white/45">
                {diaries.slice(1, 4).map((diary) => (
                  <li key={diary.id} className="flex items-center justify-between gap-3">
                    <span className="truncate">{diary.title}</span>
                    <span className="shrink-0 font-mono text-[10px] text-white/30">dag {diary.world_day}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-white/50">
            Het dagboek is nog leeg. Elke slaapcyclus schrijft Alder één regel over wat de nacht hem bracht.
          </p>
        )}
      </Panel>
    </div>
  );
}

function CausalCard({ learning }: { learning: CausalLearningRecord }) {
  const moodPositive = learning.avg_mood_delta >= 0;
  const energyPositive = learning.avg_energy_delta >= 0;
  return (
    <Panel className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-display text-lg leading-snug text-hollow-parchment">{actionLabel(learning.action_type)}</p>
          <p className="mt-0.5 text-xs text-white/40">{locationName(learning.location_id)}</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 font-mono text-[10px] text-white/45">{learning.borne_out_count}× bevestigd</span>
      </div>
      <p className="mt-3 break-words text-sm leading-relaxed text-white/60">{learning.effect_summary}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <span className={cn("rounded-full border px-2.5 py-1 font-mono text-[10px]", moodPositive ? "border-teal-300/25 bg-teal-300/10 text-teal-200" : "border-rose-300/25 bg-rose-300/10 text-rose-200")}>
          stemming {formatSigned(learning.avg_mood_delta)}
        </span>
        <span className={cn("rounded-full border px-2.5 py-1 font-mono text-[10px]", energyPositive ? "border-teal-300/25 bg-teal-300/10 text-teal-200" : "border-rose-300/25 bg-rose-300/10 text-rose-200")}>
          energie {formatSigned(learning.avg_energy_delta)}
        </span>
      </div>
    </Panel>
  );
}

function InterestRow({ interest }: { interest: InterestRecord }) {
  const momentumValue = interest.momentum > 1 ? interest.momentum / 10 : interest.momentum;
  return (
    <li className="flex flex-col gap-2 border-t border-white/10 py-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words font-display text-lg capitalize text-hollow-parchment/90">{interest.topic}</span>
        <Badge tone={INTEREST_STAGE_TONES[interest.stage] ?? "muted"}>{INTEREST_STAGE_LABELS[interest.stage] ?? interest.stage}</Badge>
      </div>
      <div className="flex items-center gap-3">
        <Meter value={clamp(momentumValue)} tone={interest.stage === "mastery" ? "amber" : "teal"} className="flex-1" />
        <span className="w-20 shrink-0 text-right font-mono text-[10px] text-white/35">
          {interest.momentum.toFixed(1).replace(".", ",")} momentum
        </span>
      </div>
      <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-white/30">laatst aangeraakt op dag {interest.last_touched_day}</p>
    </li>
  );
}

export default function BrainPage() {
  const { data, loading, error, refresh, lastUpdated } = usePolled<BrainData>(loadBrain, 15000);

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="Het brein · karakter & overtuigingen"
        title="De binnenkant van Alder"
        lead="Een kleine alchemie-uil met vaste regels, een langzaam verschuivend kompas en een kaart van wat hij uit ervaring leerde."
        meta="ARCHIEF 02 / 04"
      />
      <div className={cn(CONTAINER, "space-y-12 pt-8 sm:pt-10")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/30">
            {lastUpdated ? `bijgewerkt ${formatDateTime(new Date(lastUpdated).toISOString())} · ververst elke 15 s` : "live overzicht"}
          </p>
          <button type="button" onClick={refresh} className="btn-ghost !px-3 !py-1.5 !text-xs">Ververs</button>
        </div>

        {loading && !data ? <LoadingBlock label="Het brein wordt gelezen…" /> : null}
        {error && !data ? <ErrorBlock message={error} onRetry={refresh} /> : null}

        {data ? (
          <>
            <section className="grid gap-6 lg:grid-cols-12" aria-label="Karakter en overtuigingen">
              <div className="min-w-0 lg:col-span-7">
                <CharacterSheet who={data.who} />
              </div>
              <div className="min-w-0 space-y-6 lg:col-span-5">
                <CompassPanel mind={data.mind} artifacts={data.artifacts} />
                <BeliefList beliefs={data.mind.beliefs ?? []} />
              </div>
            </section>

            <section aria-label="Causaal wereldmodel">
              <SectionHeading index="01" title="Causaal wereldmodel" note="wat hij uit ervaring leerde" />
              {data.mind.causal_learnings.length === 0 ? (
                <EmptyBlock title="Nog geen oorzaken vastgelegd">
                  Na een paar nachten vergelijkt Alder wat een activiteit met zijn stemming en energie deed. Patronen die blijven kloppen, komen hier te staan.
                </EmptyBlock>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {data.mind.causal_learnings.map((learning) => (
                    <CausalCard key={learning.id} learning={learning} />
                  ))}
                </div>
              )}
            </section>

            <section className="grid gap-6 lg:grid-cols-12" aria-label="Interesses en wachtkamer">
              <div className="min-w-0 lg:col-span-7">
                <SectionHeading index="02" title="Interesses" note="interesse → hobby → meesterschap → vervaagd" />
                <Panel className="p-5 sm:p-6">
                  {data.mind.interests.length === 0 ? (
                    <EmptyBlock title="Nog geen sporen van nieuwsgierigheid">
                      Zodra Alder vaker dezelfde hoek opzoekt, groeit hier een interesse.
                    </EmptyBlock>
                  ) : (
                    <ul>
                      {data.mind.interests.map((interest) => (
                        <InterestRow key={interest.id} interest={interest} />
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>

              <div className="min-w-0 lg:col-span-5">
                <SectionHeading index="03" title="Waiting Room" note="wat mensen van hem vroegen" />
                <Panel className="p-5 sm:p-6">
                  {data.mind.waiting_room.length === 0 ? (
                    <p className="text-sm leading-relaxed text-white/50">
                      Niemand heeft nog iets concreets gevraagd. Een verzoek bij het Offer-Altaar komt hier binnen als taak.
                    </p>
                  ) : (
                    <ul className="space-y-4">
                      {data.mind.waiting_room.map((task) => (
                        <li key={task.id} className="border-t border-white/10 pt-4 first:border-t-0 first:pt-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-hollow-parchment/80">{task.requester_name}</span>
                            <Badge tone={WAITING_STATUS_TONES[task.status] ?? "muted"}>{WAITING_STATUS_LABELS[task.status] ?? task.status}</Badge>
                          </div>
                          <p className="mt-1.5 break-words text-sm leading-relaxed text-white/60">{task.task_summary}</p>
                          <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-white/30">{formatDateTime(task.created_at)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>
            </section>

            <section aria-label="Recente bezoekersbriefjes">
              <SectionHeading index="04" title="Laatste briefjes" note="van het Offer-Altaar" />
              <Panel className="p-5 sm:p-6">
                {data.mind.recent_offerings.length === 0 ? (
                  <p className="text-sm leading-relaxed text-white/50">
                    Het altaar is nog stil. Het eerste briefje verschijnt hier zodra een bezoeker het achterlaat.
                  </p>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {data.mind.recent_offerings.slice(0, 4).map((offering) => (
                      <article key={offering.id} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="truncate text-sm text-hollow-parchment/85">{offering.visitor_name}</span>
                          <Badge tone={OFFERING_STATUS_TONES[offering.status]}>{OFFERING_STATUS_LABELS[offering.status]}</Badge>
                        </div>
                        <p className="mt-2 break-words text-sm leading-relaxed text-white/60">{offering.message}</p>
                        {offering.agent_reply ? (
                          <p className="mt-3 break-words border-l-2 border-hollow-lantern/55 pl-3 font-display text-sm italic leading-relaxed text-hollow-parchment/80">
                            “{offering.agent_reply}”
                          </p>
                        ) : null}
                        <p className="mt-2.5 font-mono text-[10px] uppercase tracking-[0.1em] text-white/30">
                          {formatDateTime(offering.created_at)}
                          {offering.reviewed_at ? ` · beantwoord ${formatDateTime(offering.reviewed_at)}` : ""}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </Panel>
            </section>

            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] uppercase tracking-[0.14em] text-white/25">
              <span>Nu:</span>
              <span className="text-hollow-parchment/50">
                {data.mind.thought ? `“${data.mind.thought}”` : "Alder denkt stil"}
              </span>
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}
