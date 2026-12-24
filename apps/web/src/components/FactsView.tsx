"use client";

import Link from "next/link";
import type { FactsResponse, FeedItem, NowResponse, WhoResponse } from "@alders-hollow/shared";
import type { WinkelPurse } from "@/lib/winkel";
import {
  RAW_ENDPOINTS,
  compactNumber,
  feelingPercent,
  formatSigned,
  formatWorldMinute,
  modelStatus,
  ratioPercent,
  sleepLabel,
  sourceBreakdown,
  sourceLabel,
  sourceTone,
} from "@/lib/facts";
import { formatDateTime } from "@/lib/format";
import { Icon } from "./Icon";
import { Badge, CONTAINER, EmptyBlock, ErrorBlock, LoadingBlock, Meter, Panel, SectionHeading, StatCard, cn } from "./Ui";

export interface FactsData {
  now: NowResponse;
  facts: FactsResponse;
  who: WhoResponse;
  feed: FeedItem[];
  purse: WinkelPurse;
}

const STEPS = [
  {
    index: "01",
    title: "Something happens",
    icon: "spark",
    body: "A visitor leaves a note, a prop lands nearby, a move finishes, or a few quiet minutes go by.",
  },
  {
    index: "02",
    title: "His mind puts it together",
    icon: "brain",
    body: "What he can see, how he feels, what he is in the middle of, and what he can do right now.",
  },
  {
    index: "03",
    title: "A model chooses",
    icon: "mote",
    body: "It picks one to three moves from the ones on offer and says why, in Alder's own words.",
  },
  {
    index: "04",
    title: "The world does them",
    icon: "gear",
    body: "Or turns down the ones it cannot do. What happened comes back to him and to the log.",
  },
];

const MODEL_DOES = [
  "Which moves Alder makes, from the ones on offer.",
  "Why he makes them, in his own words.",
  "What he says out loud. There is no list of lines.",
];

const MODEL_DOES_NOT = [
  "His needs and feelings, worked out every second without a model.",
  "Which moves are on offer, and how things turn out.",
  "What happens without an answer: he carries on with queued moves, autopilot or fallback.",
];

function RefreshButton({ onRefresh, label }: { onRefresh: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onRefresh}
      className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[rgba(232,217,184,0.22)] bg-[rgba(232,217,184,0.04)] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
    >
      <Icon name="refresh" className="h-4 w-4" />
      {label}
    </button>
  );
}

function StepCard({ step }: { step: (typeof STEPS)[number] }) {
  return (
    <Panel className="min-w-0 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] tracking-[0.12em] text-hollow-lantern">{step.index}</span>
        <Icon name={step.icon} className="h-4 w-4 text-[rgba(232,217,184,0.56)]" />
      </div>
      <h3 className="mt-2 break-words font-display text-xl leading-snug text-hollow-parchment">{step.title}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">{step.body}</p>
    </Panel>
  );
}

function ModelPanel({ facts }: { facts: FactsResponse }) {
  const status = modelStatus(facts);
  const breakdown = sourceBreakdown(facts.decision_sources_24h);
  const llm = facts.llm;
  return (
    <Panel className="min-w-0 p-4 sm:p-5" as="section">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <Badge tone={status.offline ? "rose" : "teal"} className="shrink-0">
            <Icon name={status.offline ? "alert" : "spark"} className="h-3 w-3" />
            {status.label}
          </Badge>
          <h2 className="mt-2.5 break-words font-display text-2xl leading-tight text-hollow-parchment">
            What decides right now
          </h2>
          <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[rgba(232,217,184,0.78)]">{status.detail}</p>
        </div>
        <div className="min-w-0 shrink-0 text-left font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.52)] md:max-w-[260px] md:text-right">
          <p className="break-all">{llm.small_model || "local model"}</p>
          <p className="mt-1 break-all">{llm.endpoint_host}</p>
          <p className="mt-1">
            {llm.last_success_at
              ? `Last answer ${formatDateTime(llm.last_success_at)}${llm.last_latency_ms !== null ? ` · ${llm.last_latency_ms} ms` : ""}`
              : "No model answer since start"}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" aria-label="Decision sources in the last 24 hours">
        {breakdown.length === 0 ? (
          <span className="text-[12px] text-[rgba(232,217,184,0.62)]">No moves recorded in the last 24 hours yet.</span>
        ) : (
          breakdown.map((entry) => (
            <span
              key={entry.source}
              className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-[rgba(232,217,184,0.16)] bg-[rgba(232,217,184,0.03)] px-2.5 py-1.5 text-[12px] text-[rgba(232,217,184,0.78)]"
            >
              <span className="break-words font-medium text-hollow-parchment">{entry.label}</span>
              <span className="font-mono text-[11px] text-[rgba(232,217,184,0.56)]">
                {compactNumber(entry.count)} · {ratioPercent(entry.share)}
              </span>
            </span>
          ))
        )}
      </div>
    </Panel>
  );
}

function NowPanel({ now, facts }: { now: NowResponse; facts: FactsResponse }) {
  const balanceEmber = now.economy?.balance ?? facts.economy?.balance ?? null;
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
      <Panel className="min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">Right now</p>
          <Badge tone={now.world.sleeping ? "violet" : "teal"}>{sleepLabel(now.world.sleeping)}</Badge>
        </div>
        <p className="mt-2 break-words font-display text-2xl leading-snug text-hollow-parchment">{now.doing.label}</p>
        <p className="mt-1 break-words font-mono text-[11px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.56)]">
          {now.doing.location}
          {now.position?.location && now.position.location !== now.doing.location ? ` · ${now.position.location}` : ""}
        </p>
        <blockquote className="mt-3 border-l-2 border-hollow-lantern/50 pl-3 text-[14px] leading-relaxed text-[rgba(244,233,208,0.86)]">
          &ldquo;{now.thought}&rdquo;
        </blockquote>
        <div className="mt-4 grid gap-3 text-[13px] sm:grid-cols-2">
          <div className="min-w-0 rounded-lg border border-[rgba(232,217,184,0.12)] bg-[rgba(232,217,184,0.02)] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.52)]">Feeling</p>
            <p className="mt-1.5 break-words text-hollow-parchment">{now.feeling.words || "Quiet"}</p>
            <p className="mt-2 font-mono text-[11px] text-[rgba(232,217,184,0.62)]">
              Mood {feelingPercent(now.feeling.mood)} · Energy {feelingPercent(now.feeling.energy)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-[rgba(232,217,184,0.12)] bg-[rgba(232,217,184,0.02)] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.52)]">What he carries</p>
            <p className="mt-1.5 font-display text-xl text-hollow-lantern">
              {balanceEmber !== null ? `${compactNumber(balanceEmber)} Ember` : "No purse reading"}
            </p>
            <p className="mt-1 text-[12px] text-[rgba(232,217,184,0.62)]">
              {balanceEmber !== null ? "What he made and sold goes into his purse." : "The ledger has not answered yet."}
            </p>
          </div>
        </div>
      </Panel>

      <Panel className="min-w-0 p-4 sm:p-5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">In the Hollow</p>
        <p className="mt-2 font-display text-3xl leading-none text-hollow-parchment">
          Day {now.world.day} <span className="text-hollow-lantern">{now.world.clock}</span>
        </p>
        <dl className="mt-4 space-y-2.5 text-[13px]">
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <dt className="text-[rgba(232,217,184,0.58)]">Weather</dt>
            <dd className="min-w-0 break-words text-right text-hollow-parchment">
              {now.world.weather}
              {typeof now.world.temperature_c === "number" ? ` · ${Math.round(now.world.temperature_c)}°C` : ""}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <dt className="text-[rgba(232,217,184,0.58)]">Mood from weather</dt>
            <dd className="font-mono text-right text-hollow-parchment">{formatSigned(now.world.mood_modifier)}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <dt className="text-[rgba(232,217,184,0.58)]">Where he is</dt>
            <dd className="min-w-0 break-words text-right text-hollow-parchment">{now.doing.location}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <dt className="text-[rgba(232,217,184,0.58)]">On the altar</dt>
            <dd className="text-right text-hollow-parchment">{now.active_offering_count} notes</dd>
          </div>
        </dl>
      </Panel>
    </div>
  );
}

function FeedList({ items }: { items: FeedItem[] }) {
  if (items.length === 0) {
    return <EmptyBlock title="Nothing in the log yet">Alder&apos;s next move will appear here with its reason.</EmptyBlock>;
  }
  return (
    <Panel className="min-w-0 overflow-hidden p-0">
      <ol className="divide-y divide-[rgba(232,217,184,0.11)]">
        {items.map((item) => (
          <li key={item.id} className="min-w-0 px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.52)]">
                Day {item.world_day} · {formatWorldMinute(item.world_minute)}
              </span>
              <Badge tone={sourceTone(item.source)}>{sourceLabel(item.source)}</Badge>
            </div>
            <p className="mt-1.5 break-words text-[14px] leading-snug text-hollow-parchment">{item.text}</p>
            {item.why ? (
              <p className="mt-1.5 break-words text-[13px] leading-relaxed text-[rgba(232,217,184,0.7)]">
                <span className="text-[rgba(232,217,184,0.48)]">because </span>&ldquo;{item.why}&rdquo;
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function SheetPanel({ who }: { who: WhoResponse }) {
  const locked = who.sheet_locked ?? [];
  const added = who.sheet_self_added ?? [];
  const professions = who.professions ?? [];
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <Panel className="min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">Written for him</p>
          <Badge tone="muted">{locked.length} lines</Badge>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">
          His core sheet: who he is, not what to do. It has no lines to say and no plans to follow.
        </p>
        <ul className="mt-3 space-y-2">
          {locked.slice(0, 6).map((line) => (
            <li key={line.id} className="flex min-w-0 gap-2 text-[13px] leading-relaxed text-[rgba(244,233,208,0.84)]">
              <span className="mt-0.5 shrink-0 font-mono text-[10px] uppercase text-[rgba(232,217,184,0.42)]">{line.section}</span>
              <span className="min-w-0 break-words">{line.text}</span>
            </li>
          ))}
          {locked.length === 0 ? <li className="text-[13px] text-[rgba(232,217,184,0.6)]">No locked lines found.</li> : null}
        </ul>
        {locked.length > 6 ? (
          <p className="mt-2 text-[12px] text-[rgba(232,217,184,0.56)]">+ {locked.length - 6} more on his sheet</p>
        ) : null}
      </Panel>

      <Panel className="min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">Added by him</p>
          <Badge tone="amber">{added.length} lines</Badge>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">
          While he sleeps, his brain can add a line of his own, one step at a time, when a pattern has held for long
          enough. A line lets go again when nothing confirms it.
        </p>
        <ul className="mt-3 space-y-2">
          {added.slice(0, 6).map((line) => (
            <li key={line.id} className="min-w-0 break-words text-[13px] leading-relaxed text-[rgba(244,233,208,0.86)]">
              <span className="text-hollow-lantern">+ </span>
              {line.text}
              <span className="ml-1 font-mono text-[10px] text-[rgba(232,217,184,0.46)]">
                ({line.evidence_nights} nights)
              </span>
            </li>
          ))}
          {added.length === 0 ? (
            <li className="text-[13px] text-[rgba(232,217,184,0.6)]">Nothing added yet. This part of him has held.</li>
          ) : null}
        </ul>
        {professions.length > 0 ? (
          <p className="mt-3 break-words text-[12px] leading-relaxed text-[rgba(232,217,184,0.62)]">
            What he practises:{" "}
            {professions
              .slice(0, 3)
              .map((p) => `${p.label} level ${p.level}`)
              .join(" · ")}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href="/brain"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[rgba(232,217,184,0.22)] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
          >
            His brain on /brain
          </Link>
          <Link
            href="/memories"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[rgba(232,217,184,0.22)] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
          >
            What he remembers
          </Link>
        </div>
      </Panel>
    </div>
  );
}

function ShopPanel({ purse }: { purse: WinkelPurse }) {
  const goal = purse.goal;
  const progress = Math.max(0, Math.min(1, goal.progress));
  return (
    <Panel className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">
            His shop and his purse
          </p>
          <h3 className="mt-1 break-words font-display text-2xl leading-tight text-hollow-parchment">{goal.title}</h3>
          <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[rgba(232,217,184,0.74)]">{goal.why}</p>
        </div>
        <Badge tone={goal.reached ? "teal" : "amber"} className="shrink-0">
          {goal.reached ? "Put by" : `${Math.round(progress * 100)}% saved`}
        </Badge>
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
        <p className="font-display text-2xl text-hollow-lantern">
          {compactNumber(goal.balance)}
          <span className="ml-2 font-sans text-[12px] text-[rgba(232,217,184,0.58)]">
            of {compactNumber(goal.target_embers)} Ember
          </span>
        </p>
        <p className="text-[12px] text-[rgba(232,217,184,0.72)]">
          {goal.reached ? "The spyglass is put by." : `${compactNumber(goal.remaining)} Ember to go.`}
        </p>
      </div>
      <Meter value={progress} tone={goal.reached ? "teal" : "amber"} className="mt-2" />
      <p className="mt-3 text-[13px] leading-relaxed text-[rgba(232,217,184,0.72)]">
        Every drawing is printed once. Whoever takes a print leaves its price in Ember in Alder&apos;s purse; what he
        earns goes toward what he is saving for.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          href="/winkel"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-hollow-lantern/55 bg-[rgba(255,184,76,0.1)] px-4 text-[13px] font-medium text-hollow-lantern transition hover:bg-[rgba(255,184,76,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
        >
          <Icon name="shelf" className="h-4 w-4" />
          Visit Alder&apos;s Winkel
        </Link>
        <Link
          href="/dagboek"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[rgba(232,217,184,0.22)] px-4 text-[13px] text-hollow-parchment transition hover:border-hollow-lantern/60 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
        >
          <Icon name="book" className="h-4 w-4" />
          Read his diary
        </Link>
      </div>
    </Panel>
  );
}

function WeatheredPanel({ now }: { now: NowResponse }) {
  const weather = now.world.weather;
  const temp = typeof now.world.temperature_c === "number" ? `${Math.round(now.world.temperature_c)}°C` : null;
  const modifier = now.world.mood_modifier;
  return (
    <Panel className="min-w-0 p-4 sm:p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">What touches his mood</p>
      <h3 className="mt-1 break-words font-display text-2xl leading-tight text-hollow-parchment">
        No coin. Only weather and what happens.
      </h3>
      <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-[rgba(232,217,184,0.74)]">
        Alder has no token and no holders. Nothing outside the Hollow votes on what he does or tells him what to do. His
        mood moves with the weather in his own world and with what happens to him; his needs and feelings are worked out
        every second without a model.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-lg border border-[rgba(232,217,184,0.12)] bg-[rgba(232,217,184,0.02)] p-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.52)]">Weather</p>
          <p className="mt-1.5 break-words text-[14px] text-hollow-parchment">
            {weather}
            {temp ? ` · ${temp}` : ""}
          </p>
        </div>
        <div className="min-w-0 rounded-lg border border-[rgba(232,217,184,0.12)] bg-[rgba(232,217,184,0.02)] p-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.52)]">
            Mood from weather
          </p>
          <p className="mt-1.5 font-mono text-[14px] text-hollow-parchment">{formatSigned(modifier)}</p>
        </div>
        <div className="min-w-0 rounded-lg border border-[rgba(232,217,184,0.12)] bg-[rgba(232,217,184,0.02)] p-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.52)]">Clock</p>
          <p className="mt-1.5 text-[14px] text-hollow-parchment">×{now.world.time_scale} · 8 real hours per day</p>
        </div>
      </div>
    </Panel>
  );
}

function RawDataPanel() {
  return (
    <div className="min-w-0">
      <ul className="grid list-none gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {RAW_ENDPOINTS.map((endpoint) => (
          <li key={endpoint.path} className="min-w-0">
            <a
              href={endpoint.path}
              target="_blank"
              rel="noreferrer"
              className="panel flex min-h-[44px] min-w-0 flex-col gap-1.5 p-3.5 transition hover:border-hollow-lantern/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-teal-300/30 bg-teal-300/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-teal-100">
                  GET
                </span>
                <code className="min-w-0 break-all font-mono text-[12px] text-hollow-parchment">{endpoint.path}</code>
              </span>
              <span className="break-words text-[12px] leading-relaxed text-[rgba(232,217,184,0.68)]">
                {endpoint.detail}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] text-[rgba(232,217,184,0.66)]">
        Every endpoint is open, read-only and needs no key. Field lists and examples are on the{" "}
        <Link
          href="/developers"
          className="inline-flex min-h-[44px] items-center px-1 text-hollow-lantern underline decoration-hollow-lantern/40 underline-offset-4 hover:decoration-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
        >
          Developers page
        </Link>
        .
      </p>
    </div>
  );
}

export function FactsView({
  data,
  loading,
  error,
  refresh,
  lastUpdated,
}: {
  data: FactsData | null;
  loading?: boolean;
  error: string | null;
  refresh: () => void;
  lastUpdated: number | null;
}) {
  return (
    <div className="pb-24">
      <header className="relative overflow-hidden border-b border-[rgba(232,217,184,0.18)]">
        <div className="pointer-events-none absolute inset-0 hollow-grid opacity-25" aria-hidden="true" />
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(255,184,76,0.55)] to-transparent"
          aria-hidden="true"
        />
        <div className={cn(CONTAINER, "relative pb-8 pt-8 sm:pb-10 sm:pt-11")}>
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0 max-w-3xl">
              <p className="flex items-center gap-3 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-hollow-lantern">
                <span className="inline-block h-px w-6 bg-hollow-lantern/70" aria-hidden="true" />
                Read live, every part checkable
              </p>
              <h1 className="mt-3 text-balance font-display text-4xl leading-[1.05] tracking-[-0.015em] text-hollow-parchment sm:text-5xl lg:text-[3.25rem]">
                How Alder works
              </h1>
              <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[rgba(232,217,184,0.76)] sm:text-base">
                A language model decides what he does. Not a script, and not a person. Everything on this page is read
                live from his world and his mind, and the raw data is at the bottom so you can check it yourself.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lastUpdated ? (
                <span className="font-mono text-[11px] text-[rgba(232,217,184,0.56)]">
                  Updated {new Date(lastUpdated).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                </span>
              ) : null}
              <RefreshButton onRefresh={refresh} label="Refresh" />
            </div>
          </div>
        </div>
      </header>

      <div className={cn(CONTAINER, "max-w-6xl space-y-10 pt-7 sm:pt-9")}>
        {error && data ? (
          <p role="alert" className="rounded-lg border border-[#E0895B]/45 bg-[#E0895B]/10 px-3 py-2 text-[12px] text-[#F6D3BE]">
            Live signal interrupted: {error}. Showing the last reading.
          </p>
        ) : null}

        {!data ? (
          error ? (
            <ErrorBlock message={`The facts could not be read. ${error}`} onRetry={refresh} />
          ) : (
            <LoadingBlock label={loading ? "Reading Alder's world and mind…" : "Opening the facts…"} />
          )
        ) : (
          <>
            <section aria-label="Live snapshot" className="min-w-0 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <StatCard
                  label="Model calls today"
                  value={compactNumber(data.facts.model_calls_today)}
                  sub="Times his mind asked a model (UTC day)."
                />
                <StatCard
                  label="Tokens today"
                  value={compactNumber(data.facts.tokens_today?.total ?? 0)}
                  sub={`${compactNumber(data.facts.tokens_today?.prompt ?? 0)} in · ${compactNumber(
                    data.facts.tokens_today?.completion ?? 0,
                  )} out`}
                />
                <StatCard
                  label="Moves without a model · 24h"
                  value={ratioPercent(data.facts.zero_llm_share_24h)}
                  sub="Queued moves, autopilot and fallback together."
                />
                <StatCard
                  label="Days he has lived"
                  value={compactNumber(data.facts.lived_days)}
                  sub={`Day ${data.now.world.day} in the Hollow right now.`}
                />
                <StatCard
                  label="Moves today"
                  value={compactNumber(data.facts.actions_today)}
                  sub="Every action in his log for this world day."
                />
                <StatCard
                  label="In his purse"
                  value={`${compactNumber(data.purse.balance)} Ember`}
                  sub={data.purse.goal.reached ? "The spyglass is put by." : `Saving for: ${data.purse.goal.title}.`}
                />
              </div>
              <ModelPanel facts={data.facts} />
              <NowPanel now={data.now} facts={data.facts} />
            </section>

            <section aria-label="What decides what he does" className="min-w-0">
              <SectionHeading index="01" title="What decides what he does" note="the loop" />
              <p className="mb-4 max-w-3xl text-[14px] leading-relaxed text-[rgba(232,217,184,0.76)]">
                His mind runs on its own server. Every so often it asks a local language model what to do next, but only
                when something has changed or a move has finished. Most moves need no model at all.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {STEPS.map((step) => (
                  <StepCard key={step.index} step={step} />
                ))}
              </div>
              <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-2">
                <Panel className="min-w-0 p-4 sm:p-5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-teal-200/80">The model decides</p>
                  <ul className="mt-3 space-y-2">
                    {MODEL_DOES.map((line) => (
                      <li key={line} className="flex min-w-0 gap-2 text-[13px] leading-relaxed text-[rgba(244,233,208,0.86)]">
                        <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-teal-200/80" />
                        <span className="min-w-0 break-words">{line}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
                <Panel className="min-w-0 p-4 sm:p-5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[rgba(232,217,184,0.58)]">
                    Worked out without a model
                  </p>
                  <ul className="mt-3 space-y-2">
                    {MODEL_DOES_NOT.map((line) => (
                      <li key={line} className="flex min-w-0 gap-2 text-[13px] leading-relaxed text-[rgba(232,217,184,0.8)]">
                        <Icon name="gear" className="mt-0.5 h-4 w-4 shrink-0 text-[rgba(232,217,184,0.5)]" />
                        <span className="min-w-0 break-words">{line}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            </section>

            <section aria-label="What he did last" className="min-w-0">
              <SectionHeading
                index="02"
                title="What he did last"
                note={`${data.feed.length} recent ${data.feed.length === 1 ? "move" : "moves"}`}
              />
              <p className="mb-3 max-w-3xl text-[14px] leading-relaxed text-[rgba(232,217,184,0.76)]">
                The newest moves from his log, with the reason he gave and the source that chose them. A move marked
                fallback or autopilot did not ask the model.
              </p>
              <FeedList items={data.feed} />
            </section>

            <section aria-label="Who he is" className="min-w-0">
              <SectionHeading index="03" title="Who he is" note="character sheet" />
              <p className="mb-3 max-w-3xl text-[14px] leading-relaxed text-[rgba(232,217,184,0.76)]">
                He started with a written character sheet: who he is, not what to do. While he sleeps he can add a line
                of his own, one step at a time, and some lines are locked so he stays himself.
              </p>
              <SheetPanel who={data.who} />
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <Panel className="min-w-0 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[rgba(232,217,184,0.52)]">
                    Lived days
                  </p>
                  <p className="mt-1.5 font-display text-2xl text-hollow-parchment">{compactNumber(data.facts.lived_days)}</p>
                </Panel>
                <Panel className="min-w-0 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[rgba(232,217,184,0.52)]">
                    Right now
                  </p>
                  <p className="mt-1.5 break-words font-display text-xl text-hollow-parchment">
                    Day {data.now.world.day} · {data.now.world.clock}
                  </p>
                  <p className="mt-1 text-[12px] text-[rgba(232,217,184,0.62)]">{sleepLabel(data.now.world.sleeping)}</p>
                </Panel>
                <Panel className="min-w-0 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[rgba(232,217,184,0.52)]">
                    Day and night
                  </p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[rgba(232,217,184,0.76)]">
                    One world day takes 8 real hours; the clock runs ×{data.now.world.time_scale}. He wakes around 16:00
                    and sleeps from 09:00 to 16:00 world time.
                  </p>
                </Panel>
              </div>
            </section>

            <section aria-label="His shop and his purse" className="min-w-0">
              <SectionHeading index="04" title="His shop and his purse" note="prints for Ember" />
              <ShopPanel purse={data.purse} />
            </section>

            <section aria-label="What touches his mood" className="min-w-0">
              <SectionHeading index="05" title="What touches his mood" note="weather, not a coin" />
              <WeatheredPanel now={data.now} />
            </section>

            <section aria-label="Who runs him" className="min-w-0">
              <SectionHeading index="06" title="Who runs him" note="builder and visitors" />
              <Panel className="min-w-0 p-4 sm:p-5">
                <p className="max-w-3xl text-[14px] leading-relaxed text-[rgba(232,217,184,0.8)]">
                  Alder is built and looked after by Merlijn (GekkeTovie), who does not choose what he does day to day.
                  Visitors can leave notes at the Offering Altar and send help actions in the world. The Hollow runs
                  24/7 on a small server; the language model runs on a desktop GPU and reaches the server through a
                  private tunnel, so if the desktop is busy or asleep the model is offline and Alder keeps going on
                  his own.
                </p>
              </Panel>
            </section>

            <section aria-label="The raw data" className="min-w-0">
              <SectionHeading index="07" title="The raw data" note="open endpoints" />
              <RawDataPanel />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
