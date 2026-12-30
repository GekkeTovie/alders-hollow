"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import type {
  CraftingResponse,
  EconomyResponse,
  FactsResponse,
  FeedItem,
  MemoriesResponse,
  MindResponse,
  NowResponse,
  WhoResponse,
} from "@alders-hollow/shared";
import { fetchCrafting, fetchEconomy, fetchFacts, fetchMemories, fetchMind, fetchWho } from "@/lib/api";
import { actionLabel, character, locationName } from "@/lib/config";
import {
  QUALITY_LABELS,
  QUALITY_OPTIONS,
  type QualityLevel,
  type QualityPreference,
} from "@/lib/quality";
import {
  INTEREST_STAGE_LABELS,
  INTEREST_STAGE_TONES,
  MEMORY_KIND_LABELS,
  MEMORY_KIND_TONES,
  SHEET_SECTION_LABELS,
  energyWord,
  errorMessage,
  formatDateTime,
  formatDuration,
  formatNumber,
  moodWord,
  parseJsonSafe,
  sourceMeta,
  truncate,
} from "@/lib/format";
import { buildHudNeeds, helpStatusLabel, missingSummary } from "@/lib/hud";
import { energyPercent, formatPercent, moodPercent, progressPercent, toPercent } from "@/lib/percent";
import type { LiveSpeech } from "@/lib/useWorldSocket";
import { ArtifactGallery } from "./ArtifactGallery";
import { Badge, EmptyBlock, Meter, cn } from "./Ui";
import { VoiceLog } from "./VoiceLog";
import { PANEL_ITEMS, PANEL_TITLES, type PanelId, type PanelView } from "./WorldContextMenu";

const HELP_KIND_LABELS: Record<string, string> = {
  food: "Food",
  gift: "Gift",
  message: "Message",
  task: "Task",
  company: "Company",
  project: "Project",
};

function usePanelData<T>(active: boolean, loader: () => Promise<T>, intervalMs = 15000) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const loaderRef = useRef(loader);

  useEffect(() => {
    loaderRef.current = loader;
  }, [loader]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const result = await loaderRef.current();
        if (cancelled) return;
        setData(result);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void run();
    }, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, intervalMs, tick]);

  const refresh = useCallback(() => setTick((value) => value + 1), []);
  return { data, loading, error, refresh };
}

function DataState({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry?: () => void }) {
  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-rose-300/20 bg-rose-300/[0.05] px-3 py-2.5 text-xs leading-relaxed text-rose-100/85">
        {error}{" "}
        {onRetry ? (
          <button type="button" onClick={onRetry} className="underline underline-offset-2 hover:text-white">
            Retry
          </button>
        ) : null}
      </div>
    );
  }
  if (loading) {
    return (
      <div className="space-y-2" aria-label="Loading">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-14 animate-pulse rounded-xl border border-white/10 bg-white/[0.025]" />
        ))}
      </div>
    );
  }
  return null;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <p className="mb-2 font-mono text-[9px] uppercase tracking-[0.16em] text-white/35">{children}</p>;
}

function PanelBlock({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-xl border border-white/10 bg-white/[0.025] p-3", className)}>{children}</div>;
}

/* -------------------------------- Behavior -------------------------------- */

function BehaviorPanel({ now }: { now: NowResponse | null }) {
  if (!now) return <DataState loading={false} error="No world state yet." />;
  const progress =
    now.doing.progress_percent !== null && now.doing.progress_percent !== undefined
      ? Math.max(0, Math.min(100, now.doing.progress_percent))
      : progressPercent(now.doing.progress);
  const doingLabel =
    now.doing.label || (now.doing.action ? actionLabel(now.doing.action) : now.world.sleeping ? "Alder is asleep" : "Alder is thinking");
  const activeHelp = now.help_actions ?? [];
  return (
    <div className="space-y-4">
      <PanelBlock>
        <div className="min-w-0">
          <SectionTitle>{now.world.sleeping ? "Alder is resting" : "Doing now"}</SectionTitle>
          <p className="break-words font-display text-lg leading-snug text-hollow-parchment">{doingLabel}</p>
          <p className="mt-1 text-[11px] text-white/45">{locationName(now.position.location)}</p>
        </div>
        {progress !== null ? (
          <div className="mt-3">
            <Meter value={progress / 100} tone={now.world.sleeping ? "parchment" : "amber"} />
            <p className="mt-1 text-right font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">{progress}% complete</p>
          </div>
        ) : null}
      </PanelBlock>

      {activeHelp.length > 0 ? (
        <PanelBlock>
          <SectionTitle>Favours on the way</SectionTitle>
          <ul className="space-y-1.5">
            {activeHelp.map((action) => (
              <li key={action.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/70">
                <span className="min-w-0 break-words">
                  {HELP_KIND_LABELS[action.kind] ?? action.kind}
                  {action.result_text ? ` — “${truncate(action.result_text, 90)}”` : ""}
                </span>
                <Badge tone={action.status === "active" ? "amber" : "sky"}>{helpStatusLabel(action.status)}</Badge>
              </li>
            ))}
          </ul>
        </PanelBlock>
      ) : null}
    </div>
  );
}

/* ----------------------------------- Log ---------------------------------- */

function LogPanel({
  now,
  feed,
  liveSpeech,
  nowMs,
}: {
  now: NowResponse | null;
  feed: FeedItem[];
  liveSpeech: LiveSpeech | null;
  nowMs: number;
}) {
  return <VoiceLog now={now} feed={feed} liveSpeech={liveSpeech} nowMs={nowMs} showCurrent hideHeader />;
}

/* ---------------------------------- Stats --------------------------------- */

function StatsPanel({ now }: { now: NowResponse | null }) {
  if (!now) return <DataState loading={false} error="No world state yet." />;
  const needs = buildHudNeeds(now.needs, now.need_meta);
  return (
    <div className="space-y-4">
      <PanelBlock>
        <SectionTitle>Feeling</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-[11px] text-white/50">Mood</p>
            <p className="font-display text-2xl text-hollow-parchment">{moodPercent(now.feeling.mood)}%</p>
            <p className="text-[10px] text-white/40">{moodWord(now.feeling.mood)}</p>
          </div>
          <div>
            <p className="text-[11px] text-white/50">Energy</p>
            <p className="font-display text-2xl text-hollow-parchment">{energyPercent(now.feeling.energy)}%</p>
            <p className="text-[10px] text-white/40">{energyWord(now.feeling.energy)}</p>
          </div>
        </div>
        {now.feeling.words ? (
          <p className="mt-2 font-display text-sm italic text-hollow-parchment/70">“{now.feeling.words}”</p>
        ) : null}
      </PanelBlock>

      <PanelBlock>
        <div className="flex items-center justify-between gap-2">
          <SectionTitle>7 needs</SectionTitle>
          <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/30">0% = urgent · 100% = fulfilled</span>
        </div>
        <ul className="mt-1 space-y-2.5">
          {needs.map((need) => {
            const tone = need.missing ? "rose" : need.percent < 60 ? "amber" : "teal";
            return (
              <li key={need.key}>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="text-xs text-white/70">{need.label}</span>
                  <span className="font-mono text-[11px] text-white/50">
                    {need.percent}% <span className="text-white/25">· threshold {toPercent(need.threshold)}%</span>
                  </span>
                </div>
                <Meter value={need.percent / 100} tone={tone} />
              </li>
            );
          })}
        </ul>
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.025] p-2.5">
          <SectionTitle>What Alder is missing</SectionTitle>
          <p className="text-[11px] leading-relaxed text-white/50">{missingSummary(now.missing ?? [])}</p>
        </div>
      </PanelBlock>
    </div>
  );
}

/* -------------------------------- Interests ------------------------------- */

function InterestsPanel({ active }: { active: boolean }) {
  const { data, loading, error, refresh } = usePanelData<MindResponse>(active, () => fetchMind());
  if (!data) return <DataState loading={loading} error={error} onRetry={refresh} />;
  if (data.interests.length === 0) {
    return (
      <EmptyBlock title="No interests yet">
        Once Alder spends time on something more often, an interest grows here.
      </EmptyBlock>
    );
  }
  return (
    <div className="space-y-2">
      {data.interests.map((interest) => (
        <PanelBlock key={interest.id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-words font-display text-base text-hollow-parchment">{interest.topic}</p>
            <Badge tone={INTEREST_STAGE_TONES[interest.stage]}>{INTEREST_STAGE_LABELS[interest.stage]}</Badge>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Meter value={interest.momentum} tone="amber" className="flex-1" />
            <span className="font-mono text-[10px] text-white/45">{formatPercent(interest.momentum)}</span>
          </div>
          <p className="mt-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-white/30">
            last touched on day {interest.last_touched_day}
          </p>
        </PanelBlock>
      ))}
    </div>
  );
}

/* -------------------------------- Creations ------------------------------- */

function CreationsPanel({ eventTick }: { eventTick: number }) {
  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-white/45">
        Drawings, code experiments, sound patches, diary and compass from the atelier. Select a piece to view it.
      </p>
      <ArtifactGallery inline reloadKey={eventTick} limit={18} gridClassName="grid gap-3 sm:grid-cols-2" />
    </div>
  );
}

/* -------------------------------- Memories -------------------------------- */

function MemoriesPanel({ active }: { active: boolean }) {
  const { data, loading, error, refresh } = usePanelData<MemoriesResponse>(active, () => fetchMemories());
  if (!data) return <DataState loading={loading} error={error} onRetry={refresh} />;
  return (
    <div className="space-y-3">
      <p className="text-[11px] text-white/45">
        {data.long.length} lasting memor{data.long.length === 1 ? "y" : "ies"}
        {data.archived_count > 0 ? ` · ${data.archived_count} archived` : ""}
      </p>
      {data.long.length === 0 ? (
        <EmptyBlock title="No lasting memories yet">Alder keeps what moves him during his sleep.</EmptyBlock>
      ) : (
        <ul className="space-y-2">
          {data.long.map((memory) => {
            const meta = parseJsonSafe<{ type?: string; actor?: string; kind?: string }>(memory.meta_json);
            const isHelp = meta?.type === "help_completed";
            return (
              <li key={memory.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={MEMORY_KIND_TONES[memory.kind]}>{MEMORY_KIND_LABELS[memory.kind]}</Badge>
                  {isHelp ? <Badge tone="teal">favour{meta?.actor ? ` · ${meta.actor}` : ""}</Badge> : null}
                  <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.1em] text-white/30">day {memory.created_day}</span>
                </div>
                <p className="mt-1.5 break-words text-xs leading-relaxed text-white/75">{memory.text}</p>
                <p className="mt-1.5 font-mono text-[9px] text-white/25">
                  strength {formatPercent(Math.max(0, Math.min(1, memory.strength)))} · {formatDateTime(memory.created_at)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* --------------------------------- Beliefs -------------------------------- */

function BeliefsPanel({ active }: { active: boolean }) {
  const { data, loading, error, refresh } = usePanelData<MindResponse>(active, () => fetchMind());
  if (!data) return <DataState loading={loading} error={error} onRetry={refresh} />;
  return (
    <div className="space-y-4">
      <div>
        <SectionTitle>Beliefs</SectionTitle>
        {data.beliefs.length === 0 ? (
          <p className="text-xs text-white/45">No beliefs formed yet.</p>
        ) : (
          <ul className="space-y-2">
            {data.beliefs.map((belief) => (
              <li key={belief.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
                <p className="break-words text-xs leading-relaxed text-white/80">{belief.text}</p>
                <div className="mt-2 flex items-center gap-2">
                  <Meter value={belief.confidence} tone="amber" className="flex-1" />
                  <span className="font-mono text-[10px] text-white/45">{formatPercent(belief.confidence)}</span>
                </div>
                <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.1em] text-white/30">
                  evidence {belief.evidence} · updated {formatDateTime(belief.updated_at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
      {data.self_added.length > 0 ? (
        <div>
          <SectionTitle>Self-added</SectionTitle>
          <ul className="space-y-1.5">
            {data.self_added.map((line) => (
              <li key={line.id} className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-white/70">
                {line.text}
                <span className="ml-1 font-mono text-[9px] text-white/30">· {line.evidence_nights} nights</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.compass ? (
        <PanelBlock>
          <SectionTitle>Compass · day {data.compass.day}</SectionTitle>
          <p className="whitespace-pre-wrap break-words font-display text-sm italic leading-relaxed text-hollow-parchment/80">
            {data.compass.text}
          </p>
        </PanelBlock>
      ) : null}
    </div>
  );
}

/* ------------------------------ Character sheet ---------------------------- */

function SheetPanel({ active }: { active: boolean }) {
  const { data, loading, error, refresh } = usePanelData<WhoResponse>(active, () => fetchWho());
  if (!data) return <DataState loading={loading} error={error} onRetry={refresh} />;
  const grouped = new Map<string, { id: number; text: string }[]>();
  for (const line of data.sheet_locked) {
    const list = grouped.get(line.section) ?? [];
    list.push({ id: line.id, text: line.text });
    grouped.set(line.section, list);
  }
  return (
    <div className="space-y-4">
      <PanelBlock>
        <SectionTitle>Who</SectionTitle>
        <p className="font-display text-lg text-hollow-parchment">{data.name}</p>
        <p className="text-xs text-white/50">{data.species}</p>
        {data.core.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {data.core.map((line, index) => (
              <li key={index} className="text-xs leading-relaxed text-white/70">
                · {line}
              </li>
            ))}
          </ul>
        ) : null}
      </PanelBlock>
      {[...grouped.entries()].map(([section, lines]) => (
        <div key={section}>
          <SectionTitle>{SHEET_SECTION_LABELS[section] ?? section}</SectionTitle>
          <ul className="space-y-1.5">
            {lines.map((line) => (
              <li key={line.id} className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-xs leading-relaxed text-white/75">
                {line.text}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {data.sheet_self_added.length > 0 ? (
        <div>
          <SectionTitle>Self-added</SectionTitle>
          <ul className="space-y-1.5">
            {data.sheet_self_added.map((line) => (
              <li key={line.id} className="rounded-xl border border-teal-300/20 bg-teal-300/[0.04] px-3 py-2 text-xs leading-relaxed text-white/75">
                {line.text}
                <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.1em] text-white/30">
                  {line.evidence_nights} nights of evidence
                  {line.last_confirmed_day ? ` · day ${line.last_confirmed_day}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------- Facts --------------------------------- */

function FactsPanel({ active }: { active: boolean }) {
  const { data, loading, error, refresh } = usePanelData<FactsResponse>(active, () => fetchFacts());
  if (!data) return <DataState loading={loading} error={error} onRetry={refresh} />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <PanelBlock>
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Days lived</p>
          <p className="mt-1 font-display text-2xl text-hollow-parchment">{data.lived_days}</p>
        </PanelBlock>
        <PanelBlock>
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Actions today</p>
          <p className="mt-1 font-display text-2xl text-hollow-parchment">{data.actions_today}</p>
        </PanelBlock>
        <PanelBlock>
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Without LLM (24 h)</p>
          <p className="mt-1 font-display text-2xl text-hollow-parchment">{toPercent(data.zero_llm_share_24h)}%</p>
        </PanelBlock>
        <PanelBlock>
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Model calls today</p>
          <p className="mt-1 font-display text-2xl text-hollow-parchment">{formatNumber(data.model_calls_today)}</p>
        </PanelBlock>
      </div>
      <PanelBlock>
        <SectionTitle>
          {character.name} · {character.species}
        </SectionTitle>
        <p className="text-xs leading-relaxed text-white/60">
          {character.world_name} runs deterministically every second; the brain only chooses steps when something changes.
          The world clock runs at 3× pace: 8 real hours per world day. Alder wakes at 16:00 and sleeps in The Roost from 09:00 to 16:00 world time.
        </p>
      </PanelBlock>
      <PanelBlock>
        <SectionTitle>World</SectionTitle>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-white/60">
          <span>Memories: {data.world.memories_active}</span>
          <span>Creations: {data.world.artifacts_total}</span>
          <span>Notes: {data.world.offerings_total}</span>
        </div>
      </PanelBlock>
      <details data-testid="facts-technical" className="group rounded-2xl border border-white/10 bg-white/[0.02] px-3.5 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/45 transition hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50">
          Technical
          <span aria-hidden="true" className="text-white/35 transition group-open:rotate-180">▾</span>
        </summary>
        <div className="mt-3 space-y-4">
          <div>
            <SectionTitle>Tokens today</SectionTitle>
            <p className="text-xs text-white/65">
              {formatNumber(data.tokens_today.prompt)} prompt · {formatNumber(data.tokens_today.completion)} response ·{" "}
              <span className="text-hollow-parchment/85">{formatNumber(data.tokens_today.total)} total</span>
            </p>
          </div>
          <div>
            <SectionTitle>Decision sources (24 h)</SectionTitle>
            {data.decision_sources_24h.length === 0 ? (
              <p className="text-xs text-white/45">No decisions recorded yet.</p>
            ) : (
              <ul className="space-y-1">
                {data.decision_sources_24h.map((row) => (
                  <li key={row.source} className="flex items-center justify-between gap-2 text-xs text-white/65">
                    <span>{sourceMeta(row.source).label}</span>
                    <span className="font-mono text-white/45">{row.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <SectionTitle>Brain</SectionTitle>
            <div className="grid gap-1 text-xs text-white/60">
              <span>
                LLM: {data.llm.enabled ? "on" : "off"} {data.llm.circuit_open ? "· circuit open" : ""}
              </span>
              <span>
                Small model: <span className="font-mono text-[11px] text-hollow-parchment/80">{data.llm.small_model}</span>
              </span>
              <span>
                Big model: <span className="font-mono text-[11px] text-hollow-parchment/80">{data.llm.big_model}</span>
              </span>
              <span>
                Endpoint: {data.llm.endpoint_host} · timeout {data.llm.timeout_ms} ms
              </span>
              <span>
                Last latency: {data.llm.last_latency_ms !== null ? `${data.llm.last_latency_ms} ms` : "—"} · fallbacks today:{" "}
                {data.llm.fallbacks_today}
              </span>
              <span>Last success: {formatDateTime(data.llm.last_success_at)}</span>
            </div>
          </div>
          <div>
            <SectionTitle>World</SectionTitle>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-white/60">
              <span>Ticks: {formatNumber(data.world.ticks)}</span>
              <span>Uptime: {formatDuration(data.world.uptime_seconds)}</span>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}

/* ---------------------------------- Main ---------------------------------- */

/* ----------------------------- Crafting & Trade --------------------------- */

type CraftingTab = "alchemy" | "smithing" | "runecrafting" | "trade";

const CRAFTING_TABS: { id: CraftingTab; label: string }[] = [
  { id: "alchemy", label: "Alchemy" },
  { id: "smithing", label: "Smithing" },
  { id: "runecrafting", label: "Runecrafting" },
  { id: "trade", label: "Trade" },
];

const LEDGER_LABELS: Record<string, string> = {
  sale: "Sale",
  purchase: "Purchase",
  fee: "Stand fee",
  repair: "Repair",
  blueprint: "Blueprint",
  adjust: "Adjustment",
};

function CraftingPanel({ active }: { active: boolean }) {
  const economy = usePanelData<EconomyResponse>(active, () => fetchEconomy());
  const crafting = usePanelData<CraftingResponse>(active, () => fetchCrafting());
  const [tab, setTab] = useState<CraftingTab>("alchemy");
  if (!economy.data && !crafting.data) {
    return (
      <DataState
        loading={economy.loading || crafting.loading}
        error={economy.error ?? crafting.error}
        onRetry={() => {
          economy.refresh();
          crafting.refresh();
        }}
      />
    );
  }
  const eco = economy.data;
  const craft = crafting.data;
  const recipes = tab === "trade" || !craft ? [] : craft.recipes[tab];
  return (
    <div className="space-y-4" data-testid="crafting-panel">
      <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Crafting and trade tabs">
        {CRAFTING_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            data-testid={`crafting-tab-${item.id}`}
            onClick={() => setTab(item.id)}
            className={cn(
              "min-h-[44px] rounded-xl border px-2 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
              tab === item.id
                ? "border-hollow-lantern/60 bg-hollow-lantern/20 text-hollow-lantern"
                : "border-white/10 bg-white/[0.025] text-white/65 hover:border-hollow-lantern/40 hover:text-hollow-parchment",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab !== "trade" ? (
        recipes.length === 0 ? (
          <p className="text-xs text-white/45">No recipes known for this craft yet.</p>
        ) : (
          <div className="space-y-2">
            {recipes.map((recipe) => (
              <PanelBlock key={recipe.slug}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-hollow-parchment">{recipe.name}</p>
                    <p className="mt-0.5 text-[10px] uppercase tracking-[0.12em] text-white/40">
                      {recipe.output_item_kind} · {recipe.duration_sec}s
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-white/45">
                    {recipe.profession === "runecrafting" ? "Runes" : recipe.profession}
                  </span>
                </div>
                <p className="mt-2 text-xs text-white/60">
                  {recipe.inputs.map((input) => `${input.quantity}× ${input.name}`).join(" · ")}
                </p>
                {recipe.description ? <p className="mt-1 text-[11px] text-white/45">{recipe.description}</p> : null}
              </PanelBlock>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <PanelBlock>
              <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Ember balance</p>
              <p className="mt-1 font-display text-2xl text-hollow-parchment" data-testid="economy-balance">
                {formatNumber(eco?.balance ?? 0)} <span className="text-sm text-white/50">Embers</span>
              </p>
            </PanelBlock>
            <PanelBlock>
              <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Echo today</p>
              <p className="mt-1 text-xs leading-relaxed text-white/70">
                {eco ? `${eco.echo.remaining_sales} of ${eco.echo.max_sales_today} sales left` : "—"}
                <br />
                {eco ? `${eco.echo.remaining_budget} / ${eco.echo.daily_budget} Embers in the purse` : ""}
              </p>
            </PanelBlock>
          </div>

          <PanelBlock>
            <SectionTitle>Professions</SectionTitle>
            <ul className="space-y-2">
              {(craft?.professions ?? []).map((prof) => {
                const pct = prof.xp_for_next && prof.xp_for_next > 0 ? Math.min(100, Math.round((prof.xp_into_level / prof.xp_for_next) * 100)) : 100;
                return (
                  <li key={prof.profession} data-testid={`profession-${prof.profession}`}>
                    <div className="flex items-center justify-between gap-2 text-xs text-white/70">
                      <span>{prof.label}</span>
                      <span className="font-mono text-[10px] text-white/45">
                        Lv {prof.level} · {prof.max_level ? "MAX" : `${prof.xp_into_level}/${prof.xp_for_next} xp`}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-hollow-lantern/70" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </PanelBlock>

          <PanelBlock>
            <SectionTitle>Ledger</SectionTitle>
            {!eco || eco.ledger.length === 0 ? (
              <p className="text-xs text-white/45">No Ember trades yet. Echo buys crafted goods at the night market.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {eco.ledger.slice(0, 12).map((entry) => (
                  <li key={entry.id} className="flex items-start justify-between gap-2 py-1.5 text-xs">
                    <div className="min-w-0">
                      <p className="text-white/70">{entry.note ?? LEDGER_LABELS[entry.kind] ?? entry.kind}</p>
                      <p className="text-[10px] text-white/35">
                        Day {entry.day} · {LEDGER_LABELS[entry.kind] ?? entry.kind}
                      </p>
                    </div>
                    <span className={cn("shrink-0 font-mono text-[11px]", entry.amount >= 0 ? "text-emerald-300/85" : "text-rose-300/85")}>
                      {entry.amount >= 0 ? "+" : ""}
                      {entry.amount} Embers
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </PanelBlock>
        </>
      )}
    </div>
  );
}

export function WorldPanels({
  view,
  onSelect,
  onClose,
  onOpenShrine,
  now,
  feed,
  liveSpeech = null,
  eventTick = 0,
  nowMs = Date.now(),
  qualityPreference = "auto",
  quality,
  onQualityChange,
  weatherSound = false,
  onWeatherSoundChange,
  ambientVolume = 0.25,
  onAmbientVolumeChange,
}: {
  view: PanelView | null;
  onSelect: (view: PanelView) => void;
  onClose: () => void;
  onOpenShrine?: () => void;
  now: NowResponse | null;
  feed: FeedItem[];
  liveSpeech?: LiveSpeech | null;
  eventTick?: number;
  nowMs?: number;
  qualityPreference?: QualityPreference;
  quality?: QualityLevel;
  onQualityChange?: (preference: QualityPreference) => void;
  weatherSound?: boolean;
  onWeatherSoundChange?: (enabled: boolean) => void;
  ambientVolume?: number;
  onAmbientVolumeChange?: (volume: number) => void;
}) {
  if (!view) return null;
  const isMenu = view === "menu";
  const title = PANEL_TITLES[view];
  return (
    <section
      data-testid="world-panels"
      data-panel={view}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="pointer-events-auto absolute inset-x-2 bottom-2 top-16 z-[70] flex flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0b111c]/95 shadow-[0_26px_70px_rgba(0,0,0,0.6)] backdrop-blur-md sm:inset-x-auto sm:bottom-4 sm:right-4 sm:top-20 sm:w-[min(560px,calc(100vw-32px))]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          {!isMenu ? (
            <button
              type="button"
              onClick={() => onSelect("menu")}
              aria-label="Back to panels"
              className="inline-flex h-11 w-11 shrink-0 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d="M9.5 3.5L5 8l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : null}
          <div className="min-w-0">
            <p className="eyebrow">Alder&apos;s Hollow</p>
            <h2 className="truncate font-display text-lg leading-tight text-hollow-parchment">{title}</h2>
          </div>
        </div>
        <button
          type="button"
          data-testid="world-panels-close"
          onClick={onClose}
          aria-label="Close panel"
          className="inline-flex h-11 w-11 shrink-0 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">
        {isMenu ? (
          <>
          <div className="grid grid-cols-2 gap-2">
            {PANEL_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`panel-launch-${item.id}`}
                onClick={() => onSelect(item.id)}
                className="min-h-[72px] rounded-xl border border-white/10 bg-white/[0.025] p-3 text-left transition hover:border-hollow-lantern/40 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
              >
                <span className="block text-xs font-semibold text-hollow-parchment">{item.label}</span>
                <span className="mt-1 block text-[10px] leading-relaxed text-white/45">{item.hint}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 border-t border-white/10 pt-3">
            <p className="eyebrow">More pages</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {onOpenShrine ? (
                <button
                  type="button"
                  data-testid="panel-more-altar"
                  onClick={() => {
                    onClose();
                    onOpenShrine();
                  }}
                  className="flex min-h-[44px] items-center rounded-xl border border-white/10 bg-white/[0.025] px-3 text-left text-xs text-hollow-lantern/90 transition hover:border-hollow-lantern/40 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
                >
                  Offering altar
                </button>
              ) : null}
              {[
                { href: "/wants", label: "Wants" },
                { href: "/brain", label: "Brain MRI" },
                { href: "/memories", label: "Memories" },
                { href: "/bounties", label: "Bounties" },
                { href: "/admin", label: "Admin" },
                { href: "/developers", label: "Developers" },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex min-h-[44px] items-center rounded-xl border border-white/10 bg-white/[0.025] px-3 text-xs text-white/70 transition hover:border-hollow-lantern/40 hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
          {onQualityChange ? (
            <div className="mt-4 border-t border-white/10 pt-3" data-testid="quality-control">
              <p className="eyebrow">Graphics quality</p>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {QUALITY_OPTIONS.map((option) => {
                  const active = qualityPreference === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      data-testid={`quality-option-${option}`}
                      aria-pressed={active}
                      onClick={() => onQualityChange(option)}
                      className={cn(
                        "min-h-[44px] rounded-xl border px-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                        active
                          ? "border-hollow-lantern/60 bg-hollow-lantern/20 text-hollow-lantern"
                          : "border-white/10 bg-white/[0.025] text-white/65 hover:border-hollow-lantern/40 hover:text-hollow-parchment",
                      )}
                    >
                      {QUALITY_LABELS[option]}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-white/45">
                Active: {quality ?? "auto"}. Shadows, bloom, reflections and particles scale with this.
              </p>
            </div>
          ) : null}
          {onWeatherSoundChange ? (
            <div className="mt-4 border-t border-white/10 pt-3" data-testid="weather-sound-control">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">Ambient sound</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-white/45">
                    Rain, wind, soft thunder, night crickets and quiet day birds follow the weather and time. Off by default; starts soft.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="weather-sound-toggle"
                  aria-pressed={weatherSound}
                  onClick={() => onWeatherSoundChange(!weatherSound)}
                  className={cn(
                    "min-h-[44px] shrink-0 rounded-xl border px-4 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    weatherSound
                      ? "border-hollow-lantern/60 bg-hollow-lantern/20 text-hollow-lantern"
                      : "border-white/10 bg-white/[0.025] text-white/65 hover:border-hollow-lantern/40 hover:text-hollow-parchment",
                  )}
                >
                  {weatherSound ? "On" : "Off"}
                </button>
              </div>
              <div className="mt-3 flex items-center gap-3" data-testid="ambient-volume-control">
                <label htmlFor="ambient-volume" className="eyebrow shrink-0 text-white/60">
                  Volume
                </label>
                <input
                  id="ambient-volume"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((Number.isFinite(ambientVolume) ? ambientVolume : 0.25) * 100)}
                  data-testid="ambient-volume"
                  aria-label="Ambient sound volume"
                  aria-valuetext={`${Math.round((Number.isFinite(ambientVolume) ? ambientVolume : 0.25) * 100)} percent`}
                  onChange={(event) => onAmbientVolumeChange?.(Number(event.target.value) / 100)}
                  className="h-2 min-w-0 flex-1 cursor-pointer accent-hollow-lantern"
                />
                <span data-testid="ambient-volume-value" className="w-10 shrink-0 text-right text-[11px] tabular-nums text-white/65">
                  {Math.round((Number.isFinite(ambientVolume) ? ambientVolume : 0.25) * 100)}%
                </span>
              </div>
            </div>
          ) : null}
          </>
        ) : view === "behavior" ? (
          <BehaviorPanel now={now} />
        ) : view === "log" ? (
          <LogPanel now={now} feed={feed} liveSpeech={liveSpeech} nowMs={nowMs} />
        ) : view === "stats" ? (
          <StatsPanel now={now} />
        ) : view === "interests" ? (
          <InterestsPanel active />
        ) : view === "creations" ? (
          <CreationsPanel eventTick={eventTick} />
        ) : view === "memories" ? (
          <MemoriesPanel active />
        ) : view === "beliefs" ? (
          <BeliefsPanel active />
        ) : view === "sheet" ? (
          <SheetPanel active />
        ) : view === "crafting" ? (
          <CraftingPanel active />
        ) : (
          <FactsPanel active />
        )}
      </div>
    </section>
  );
}

export type { PanelId, PanelView };
