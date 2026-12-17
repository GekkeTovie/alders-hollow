"use client";

import type { ReactNode } from "react";
import type { FactsResponse } from "@alders-hollow/shared";
import { fetchFacts } from "@/lib/api";
import {
  clamp,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  sourceMeta,
} from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Badge, cn, CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, Meter, PageHeader, Panel, SectionHeading, StatCard } from "@/components/Ui";

const SOURCE_BAR: Record<string, string> = {
  small_model: "bg-hollow-lantern",
  big_model: "bg-hollow-brass",
  queued: "bg-white/35",
  autopilot: "bg-sky-300/80",
  fallback: "bg-rose-300/75",
};

function LlmStateBadge({ facts }: { facts: FactsResponse }) {
  if (!facts.llm.enabled) return <Badge tone="muted">LLM uit</Badge>;
  if (facts.llm.circuit_open) return <Badge tone="rose">Circuit open · terugval</Badge>;
  return <Badge tone="teal">Brein beschikbaar</Badge>;
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-t border-white/10 py-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-hollow-parchment/80 sm:text-right">{children}</dd>
    </div>
  );
}

export default function FactsPage() {
  const { data: facts, loading, error, refresh, lastUpdated } = usePolled(fetchFacts, 10000);

  const sourceRows = facts ? [...facts.decision_sources_24h].sort((a, b) => b.count - a.count) : [];
  const sourceTotal = sourceRows.reduce((sum, row) => sum + row.count, 0);

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="Feiten · live telemetrie"
        title="De Hollow in cijfers"
        lead="Hoe vaak het brein echt werd geraadpleegd, hoeveel stappen de wereld zelf zette en of de Pi bereikbaar is. Zonder mooie woorden."
        meta="ARCHIEF 04 / 04"
      />
      <div className={cn(CONTAINER, "space-y-10 pt-8 sm:pt-10")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-white/30">
            <span className={cn("inline-block h-1.5 w-1.5 rounded-full", facts ? "bg-hollow-lantern" : "bg-white/25")} aria-hidden="true" />
            {lastUpdated ? `gemeten ${formatDateTime(new Date(lastUpdated).toISOString())} · elke 10 s` : "meting loopt…"}
          </p>
          <button type="button" onClick={refresh} className="btn-ghost !px-3 !py-1.5 !text-xs">Ververs</button>
        </div>

        {loading && !facts ? <LoadingBlock label="Telemetrie wordt gelezen…" /> : null}
        {error && !facts ? <ErrorBlock message={error} onRetry={refresh} /> : null}

        {facts ? (
          <>
            {error ? (
              <p role="alert" className="rounded-2xl border border-rose-300/20 bg-rose-300/[0.05] px-4 py-3 text-xs leading-relaxed text-rose-100/80">
                Laatste verversing mislukte: {error} De getoonde cijfers kunnen iets ouder zijn.
              </p>
            ) : null}

            <section className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6" aria-label="Kerncijfers">
              <StatCard
                label="Model-calls vandaag"
                value={formatNumber(facts.model_calls_today)}
                sub="LLM-aanroepen voor keuzes en slaap."
              />
              <StatCard
                label="Tokens vandaag"
                value={formatNumber(facts.tokens_today.total)}
                sub={`${formatNumber(facts.tokens_today.prompt)} prompt · ${formatNumber(facts.tokens_today.completion)} voltooid`}
              />
              <StatCard label="Geleefde dagen" value={formatNumber(facts.lived_days)} sub="In-world dagen sinds het begin." />
              <StatCard label="Acties vandaag" value={formatNumber(facts.actions_today)} sub="Afgeronde stappen in de kroniek." />
              <StatCard
                label="Zonder LLM (24u)"
                value={formatPercent(facts.zero_llm_share_24h)}
                sub={<Meter value={clamp(facts.zero_llm_share_24h)} tone="teal" className="mt-1.5" />}
                hint="Aandeel acties uit routine, autopilot of terugval ten opzichte van alle acties in 24 uur."
              />
              <StatCard
                label="Terugval vandaag"
                value={formatNumber(facts.llm.fallbacks_today)}
                sub="Keuzes die de automatische piloot overnam."
              />
            </section>

            <section className="grid gap-6 lg:grid-cols-12" aria-label="Beslissingsbronnen en brein">
              <div className="min-w-0 lg:col-span-7">
                <SectionHeading index="01" title="Waar keuzes vandaan kwamen" note="laatste 24 uur" />
                <Panel className="p-5 sm:p-6">
                  {sourceRows.length === 0 || sourceTotal === 0 ? (
                    <EmptyBlock title="Nog geen keuzes in 24 uur">
                      Zodra Alder beslissingen neemt, verdeelt deze balk ze naar bron: lokaal model, routine, autopilot of terugval.
                    </EmptyBlock>
                  ) : (
                    <div className="space-y-5">
                      {sourceRows.map((row) => {
                        const meta = sourceMeta(row.source);
                        const share = row.count / sourceTotal;
                        return (
                          <div key={row.source}>
                            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <Badge tone={meta.tone}>{meta.label}</Badge>
                                <span className="text-[11px] text-white/35">{meta.hint}</span>
                              </div>
                              <span className="shrink-0 font-mono text-[11px] text-white/50">
                                {formatNumber(row.count)} · {formatPercent(share)}
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label={`${meta.label}: ${formatPercent(share)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
                              <div className={cn("h-full rounded-full transition-[width] duration-700", SOURCE_BAR[row.source] ?? "bg-white/35")} style={{ width: `${clamp(share) * 100}%` }} />
                            </div>
                          </div>
                        );
                      })}
                      <p className="border-t border-white/10 pt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
                        {formatNumber(sourceTotal)} acties · {formatPercent(facts.zero_llm_share_24h)} zonder nieuwe LLM-call
                      </p>
                    </div>
                  )}
                </Panel>
              </div>

              <div className="min-w-0 lg:col-span-5">
                <SectionHeading index="02" title="Het brein" note="routering & gezondheid" />
                <Panel className="p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                    <div>
                      <p className="eyebrow">LLM-router</p>
                      <p className="mt-1 text-sm text-white/50">Alleen de server praat met de Pi.</p>
                    </div>
                    <LlmStateBadge facts={facts} />
                  </div>
                  <dl className="mt-4">
                    <DetailRow label="Endpoint">{facts.llm.endpoint_host}</DetailRow>
                    <DetailRow label="Klein model">{facts.llm.small_model}</DetailRow>
                    <DetailRow label="Groot model">{facts.llm.big_model}</DetailRow>
                    <DetailRow label="Time-out">{formatDuration(facts.llm.timeout_ms / 1000)}</DetailRow>
                    <DetailRow label="Laatste latency">
                      {facts.llm.last_latency_ms !== null ? `${formatNumber(facts.llm.last_latency_ms)} ms` : "—"}
                    </DetailRow>
                    <DetailRow label="Laatste succes">{formatDateTime(facts.llm.last_success_at)}</DetailRow>
                    <DetailRow label="Terugval vandaag">{formatNumber(facts.llm.fallbacks_today)}</DetailRow>
                  </dl>

                  <div
                    className={cn(
                      "mt-4 rounded-xl border px-4 py-3 text-xs leading-relaxed",
                      facts.llm.circuit_open || facts.llm.fallbacks_today > 0
                        ? "border-hollow-lantern/25 bg-hollow-lantern/[0.06] text-hollow-parchment/75"
                        : "border-teal-300/20 bg-teal-300/[0.04] text-teal-100/75",
                    )}
                  >
                    {!facts.llm.enabled
                      ? "Het LLM staat uit. Alder leeft volledig op zijn deterministische wereld en autopilot."
                      : facts.llm.circuit_open
                        ? "De Pi is nu niet bereikbaar. De router wacht even met nieuwe pogingen en Alder gebruikt zijn deterministische terugval. De simulatie loopt gewoon door."
                        : facts.llm.fallbacks_today > 0
                          ? "Een deel van de keuzes kwam vandaag uit de terugval. De wereld is daarop gebouwd: geen enkele LLM-storing stopt de simulatie."
                          : "De router is beschikbaar. Routinebeslissingen vragen hooguit één call tegelijk; Shrine-briefjes gaan voor."}
                  </div>
                </Panel>
              </div>
            </section>

            <section aria-label="Wereldstatus">
              <SectionHeading index="03" title="De motor" note="1 Hz · deterministisch" />
              <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
                <StatCard label="Ticks" value={formatNumber(facts.world.ticks)} sub="Sinds het begin van deze run." />
                <StatCard label="Uptime" value={formatDuration(facts.world.uptime_seconds)} sub="Sinds de laatste herstart." />
                <StatCard label="Herinneringen" value={formatNumber(facts.world.memories_active)} sub="Actief in het langetermijngeheugen." />
                <StatCard label="Voortbrengselen" value={formatNumber(facts.world.artifacts_total)} sub="Tekeningen, code, klank, dagboek, kompas." />
                <div className="col-span-2 md:col-span-1">
                  <StatCard label="Briefjes" value={formatNumber(facts.world.offerings_total)} sub="Totaal achtergelaten bij de Shrine." />
                </div>
              </div>
            </section>

            <section>
              <Panel className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                <div className="min-w-0">
                  <p className="eyebrow">Transparantie</p>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
                    Deze cijfers komen rechtstreeks uit de SQLite-telemetrie van de server. Geen schattingen, geen verborgen cloud-diensten. De volledige API staat beschreven voor ontwikkelaars.
                  </p>
                </div>
                <a href="/developers" className="btn-ghost shrink-0">Naar de API-docs</a>
              </Panel>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
