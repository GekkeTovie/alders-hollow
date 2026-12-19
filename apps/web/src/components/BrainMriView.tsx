"use client";

import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import {
  MRI_RING_STAGES,
  type BrainMriResponse,
  type MriEdge,
  type MriMemoryCard,
  type MriMemoryPartition,
  type MriNodeId,
  type SynapseMode,
} from "@alders-hollow/shared";
import {
  MRI_CENTER,
  MRI_NODE_ENCODING,
  MRI_NODE_LABELS,
  MRI_NODE_POSITIONS,
  MRI_ORDERED_NODES,
  MRI_RING_RADIUS,
  MRI_SLICE,
  SYNAPSE_UI,
  doubleSynapsePaths,
  edgeEncoding,
  nodeEncoding,
  normalizeRecallStrip,
  partitionUi,
  recallBlockHeight,
  recallBlockLevel,
  recallMarked,
  ringStageAngle,
  ringStageLabel,
  ringStagePoint,
  synapseCurve,
  synapseUi,
} from "@/lib/v21Ui";
import { formatClockTime, formatPercent } from "@/lib/format";
import { energyPercent, moodPercent, toPercent } from "@/lib/percent";
import type { BrainMriState } from "@/lib/useBrainMri";
import { Icon } from "./Icon";
import { PatternLine } from "./V21Bits";
import { BrainAtlas } from "./BrainAtlas";
import { EmptyBlock, Meter, Panel, SectionHeading, cn } from "./Ui";

const TRANSPORT_META: Record<BrainMriState["transport"], { label: string; color: string; icon: string }> = {
  websocket: { label: "Live WebSocket", color: "#38BDF8", icon: "spark" },
  poll: { label: "Polling every 8 s", color: "#FFB84C", icon: "refresh" },
  connecting: { label: "Connecting…", color: "#7C8FA6", icon: "ring" },
  offline: { label: "Offline · retrying", color: "#A78BFA", icon: "stop" },
};

function clampStage(stage: number): number {
  return Math.max(1, Math.min(10, Math.round(stage)));
}

function polar(radius: number, angle: number) {
  return {
    x: MRI_CENTER.x + Math.cos(angle) * radius,
    y: MRI_CENTER.y + Math.sin(angle) * radius,
  };
}

function arcPath(radius: number, a1: number, a2: number): string {
  const p1 = polar(radius, a1);
  const p2 = polar(radius, a2);
  const large = a2 - a1 > Math.PI ? 1 : 0;
  return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${radius} ${radius} 0 ${large} 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
}

/** Small SVG glyph centered on the origin; shape mirrors the UI icon. */
function NodeGlyph({ symbol, color }: { symbol: string; color: string }) {
  const common = {
    fill: "none",
    stroke: color,
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (symbol) {
    case "gear":
      return (
        <g {...common}>
          <circle r="2.3" />
          <path d="M0 -4.4V-3M0 3V4.4M-4.4 0H-3M3 0H4.4M-3.1 -3.1L-2.1 -2.1M2.1 2.1L3.1 3.1M3.1 -3.1L2.1 -2.1M-2.1 2.1L-3.1 3.1" />
        </g>
      );
    case "spark":
      return (
        <g {...common}>
          <path d="M0 -4.6L1.2 -1.2L4.6 0L1.2 1.2L0 4.6L-1.2 1.2L-4.6 0L-1.2 -1.2Z" />
        </g>
      );
    case "heart":
      return (
        <g {...common}>
          <path d="M0 3.8C0 3.8 -4.2 1.2 -4.2 -1.4A2.1 2.1 0 010 -2.4A2.1 2.1 0 014.2 -1.4C4.2 1.2 0 3.8 0 3.8Z" />
        </g>
      );
    case "ring":
      return (
        <g {...common}>
          <circle r="3.4" />
          <circle r="1" />
        </g>
      );
    case "stop":
      return (
        <g {...common}>
          <path d="M-2 -4h4l2 2v4l-2 2h-4l-2-2v-4l2-2z" />
          <rect x="-1.6" y="-1.6" width="3.2" height="3.2" rx="0.4" />
        </g>
      );
    case "mote":
      return (
        <g {...common}>
          <path d="M0 -4.4L2 -0.6L0 4.4L-2 -0.6Z" />
        </g>
      );
    case "star":
      return (
        <g {...common}>
          <path d="M0 -4.4L1.1 -1.1L4.4 0L1.1 1.1L0 4.4L-1.1 1.1L-4.4 0L-1.1 -1.1Z" />
        </g>
      );
    default:
      return (
        <g {...common}>
          <circle r="2.2" />
        </g>
      );
  }
}

function MriRing({ data }: { data: BrainMriResponse }) {
  const activeStage = clampStage(data.ring_stage);
  const activeNodes = useMemo(() => new Set<MriNodeId>(data.active_nodes), [data.active_nodes]);
  const edges: MriEdge[] = data.edges ?? [];
  const callout = data.callout;
  const calloutUi = synapseUi(callout.source);
  const station = ringStagePoint(activeStage);
  const calloutTarget = { x: MRI_CENTER.x, y: 462 };
  const calloutColor = /^#[0-9A-Fa-f]{6}$/.test(calloutUi.color) ? calloutUi.color : "#FFB84C";

  return (
    <div className="relative mx-auto w-full max-w-[520px]">
      <svg
        viewBox="0 0 480 480"
        className="h-auto w-full select-none overflow-visible"
        role="img"
        aria-label={`Live MRI ring: stage ${activeStage} of 10, ${ringStageLabel(activeStage)}. Active nodes: ${data.active_nodes.join(", ") || "none"}.`}
      >
        <defs>
          <radialGradient id="mri-slice-grad" cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="#FFB84C" stopOpacity="0.10" />
            <stop offset="55%" stopColor="#C1762F" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0E0B08" stopOpacity="0.1" />
          </radialGradient>
        </defs>

        <circle cx={MRI_CENTER.x} cy={MRI_CENTER.y} r={MRI_RING_RADIUS} fill="none" stroke="rgba(232,217,184,0.08)" strokeWidth="1" />

        {MRI_RING_STAGES.map((label, index) => {
          const stage = index + 1;
          const angle = ringStageAngle(stage);
          const half = Math.PI / 10 - 0.07;
          const active = stage === activeStage;
          const pt = ringStagePoint(stage);
          return (
            <g key={label}>
              <path
                d={arcPath(MRI_RING_RADIUS, angle - half, angle + half)}
                fill="none"
                stroke={active ? calloutColor : "rgba(232,217,184,0.16)"}
                strokeWidth={active ? 6 : 2.2}
                strokeLinecap="round"
              />
              {active ? (
                <circle cx={pt.x} cy={pt.y} r="20" fill="none" stroke={calloutColor} strokeWidth="1" opacity="0.45" className="animate-pulse" />
              ) : null}
              <circle
                cx={pt.x}
                cy={pt.y}
                r="13"
                fill={active ? calloutColor : "#0E131F"}
                stroke={active ? "#0E0B08" : "rgba(232,217,184,0.3)"}
                strokeWidth="1.4"
              />
              <text
                x={pt.x}
                y={pt.y + 3.4}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill={active ? "#0E0B08" : "rgba(232,217,184,0.75)"}
                style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace" }}
              >
                {stage}
              </text>
            </g>
          );
        })}

        <ellipse
          cx={MRI_CENTER.x}
          cy={MRI_CENTER.y}
          rx={MRI_SLICE.rx}
          ry={MRI_SLICE.ry}
          fill="url(#mri-slice-grad)"
          stroke="rgba(255,184,76,0.25)"
          strokeWidth="1.2"
        />
        <path d="M 136 238 C 184 206, 296 206, 344 238" fill="none" stroke="rgba(255,184,76,0.12)" strokeWidth="1" />
        <path d="M 154 272 C 200 296, 280 296, 326 272" fill="none" stroke="rgba(255,184,76,0.10)" strokeWidth="1" />
        <line
          x1={MRI_CENTER.x}
          y1={MRI_CENTER.y - MRI_SLICE.ry}
          x2={MRI_CENTER.x}
          y2={MRI_CENTER.y + MRI_SLICE.ry}
          stroke="rgba(255,184,76,0.08)"
          strokeDasharray="4 6"
        />

        {/* Leader line from the active outer-ring station to the terminal readout below. */}
        <g pointerEvents="none" aria-hidden="true">
          <line
            x1={station.x}
            y1={station.y}
            x2={calloutTarget.x}
            y2={calloutTarget.y}
            stroke={calloutColor}
            strokeWidth="1.2"
            strokeDasharray="5 4"
            opacity="0.7"
          />
          <circle cx={calloutTarget.x} cy={calloutTarget.y} r="3" fill={calloutColor} />
        </g>

        {edges.map((edge, index) => {
          const from = MRI_NODE_POSITIONS[edge.from];
          const to = MRI_NODE_POSITIONS[edge.to];
          if (!from || !to) return null;
          const enc = edgeEncoding(edge);
          const paths = enc.pattern === "double" ? doubleSynapsePaths(from, to, 3) : [synapseCurve(from, to)];
          const mid = paths[0]?.mid;
          const marker = Boolean(mid) && (edge.active || edge.mode === "stopped");
          return (
            <g key={`${edge.from}-${edge.to}-${index}`} opacity={edge.active ? 0.95 : 0.28}>
              {paths.map((curve, curveIndex) => (
                <path
                  key={curveIndex}
                  d={curve.d}
                  fill="none"
                  stroke={enc.color}
                  strokeWidth={edge.active ? 2.6 : 1.4}
                  strokeDasharray={enc.pattern === "dashed" ? "6 5" : undefined}
                  strokeLinecap="round"
                />
              ))}
              {marker && mid ? (
                <g transform={`translate(${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`}>
                  <circle r="10" fill="#0E131F" stroke={enc.color} strokeWidth="1.3" />
                  <NodeGlyph symbol={enc.icon} color={enc.color} />
                </g>
              ) : null}
            </g>
          );
        })}

        {MRI_ORDERED_NODES.map((id) => {
          const pos = MRI_NODE_POSITIONS[id];
          if (!pos) return null;
          const enc = nodeEncoding(id);
          const active = activeNodes.has(id);
          const isFeelings = id === "feelings";
          const radius = isFeelings ? 27 : active ? 15 : 12;
          const labelY = pos.y + radius + (isFeelings ? 18 : 13);
          return (
            <g key={id}>
              {active ? (
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={radius + (isFeelings ? 7 : 5)}
                  fill="none"
                  stroke={enc.color}
                  strokeWidth="1"
                  opacity="0.35"
                  className={isFeelings ? "animate-pulse" : undefined}
                />
              ) : null}
              <circle
                cx={pos.x}
                cy={pos.y}
                r={radius}
                fill="#0E131F"
                stroke={enc.color}
                strokeWidth={active ? 2.2 : 1.3}
                opacity={active ? 1 : 0.55}
              />
              <g transform={`translate(${pos.x} ${pos.y}) scale(${isFeelings ? 1.5 : 1})`} opacity={active ? 1 : 0.5}>
                <NodeGlyph symbol={enc.symbol} color={enc.color} />
              </g>
              <text
                x={pos.x}
                y={labelY}
                textAnchor="middle"
                fontSize={isFeelings ? 10.5 : 9.2}
                fontWeight="700"
                letterSpacing="0.06em"
                fill={active ? "#F4E9D0" : "rgba(232,217,184,0.5)"}
                style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
              >
                {MRI_NODE_LABELS[id]}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        data-testid="mri-callout"
        aria-live="polite"
        className="relative z-10 mx-auto -mt-5 w-[min(360px,96%)] rounded-xl border bg-[#0E0B08]/95 px-3 py-2.5 shadow-[0_14px_36px_rgba(0,0,0,0.45)]"
        style={{ borderColor: `${calloutColor}66` }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em]"
            style={{ color: calloutColor }}
          >
            <Icon name={calloutUi.icon} className="h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{callout.badge}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-white/60">
            <PatternLine pattern={calloutUi.lineStyle} color={calloutColor} width={18} />
            {callout.station ? callout.station : ringStageLabel(activeStage)}
          </span>
        </div>
        <p className="mt-1.5 break-words text-[12px] leading-relaxed text-hollow-parchment/90">{callout.text}</p>
      </div>
    </div>
  );
}

function VitalRow({
  icon,
  label,
  percent,
  tone,
  hint,
}: {
  icon: string;
  label: string;
  percent: number;
  tone: "amber" | "teal" | "rose" | "parchment";
  hint?: string;
}) {
  return (
    <div className="min-w-0" title={hint ?? label}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-white/65">
          <Icon name={icon} className="h-3.5 w-3.5 shrink-0 text-hollow-lantern/80" />
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-hollow-parchment">{percent}%</span>
      </div>
      <Meter value={percent / 100} tone={tone} />
    </div>
  );
}

function VitalMeters({ data }: { data: BrainMriResponse }) {
  const energy = energyPercent(data.vitals.energy);
  const mood = moodPercent(data.vitals.mood);
  const occupancy = toPercent(data.mind_fullness.occupancy);
  const pressure = toPercent(data.mind_fullness.working_context_pressure);
  return (
    <Panel className="p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment/60">Vital signs</p>
      <div className="mt-2.5 space-y-3">
        <VitalRow icon="sun" label="Energy" percent={energy} tone="amber" hint="0% drained · 50% neutral · 100% wide awake" />
        <VitalRow icon="heart" label="Mood" percent={mood} tone="teal" hint="0% heavy · 50% neutral · 100% cheerful" />
      </div>

      <div className="mt-4 border-t border-white/10 pt-3">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-hollow-parchment">
            <Icon name="brain" className="h-3.5 w-3.5 text-hollow-lantern" />
            How full his mind is
          </span>
          <span className="font-mono text-[10px] text-white/60">
            {data.mind_fullness.slots_used}/{data.mind_fullness.slots_total} slots
          </span>
        </div>
        <p className="mb-1.5 font-mono text-[10px] text-hollow-parchment/80">{formatPercent(data.mind_fullness.occupancy, 0)} occupied</p>
        <Meter value={occupancy / 100} tone={occupancy >= 90 ? "rose" : occupancy >= 70 ? "amber" : "teal"} />
        <div className="mt-2.5">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] text-white/55">
              <Icon name="alert" className="h-3 w-3 text-hollow-lantern/70" />
              Working context pressure
            </span>
            <span className="font-mono text-[10px] text-white/60">{pressure}%</span>
          </div>
          <Meter value={pressure / 100} tone="parchment" />
        </div>
      </div>
    </Panel>
  );
}

function MriLegend() {
  const modes: SynapseMode[] = ["engine", "ai", "stopped"];
  const nodeKinds: Array<keyof typeof MRI_NODE_ENCODING> = ["ai", "engine", "core", "town"];
  return (
    <Panel className="p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment/60">Legend · synapses</p>
      <ul className="mt-2.5 space-y-2.5">
        {modes.map((mode) => {
          const item = SYNAPSE_UI[mode];
          return (
            <li key={mode} className="flex items-start gap-2.5">
              <span
                className="mt-0.5 flex h-7 w-9 shrink-0 items-center justify-center rounded-md border"
                style={{ borderColor: `${item.color}55`, backgroundColor: `${item.color}12`, color: item.color }}
              >
                <Icon name={item.icon} className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-[0.08em]"
                  style={{ color: item.color }}
                >
                  {item.label}
                  <PatternLine pattern={item.lineStyle} color={item.color} width={34} />
                </span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-white/60">
                  {mode === "engine"
                    ? "Deterministic code, no LLM call. Solid amber line + gear."
                    : mode === "ai"
                      ? "A local LLM call. Double cyan line + spark."
                      : "Stopped or blocked. Dashed violet line + stop sign."}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 border-t border-white/10 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">Node shapes</p>
      <ul className="mt-2 grid grid-cols-2 gap-1.5">
        {nodeKinds.map((kind) => {
          const enc = MRI_NODE_ENCODING[kind];
          return (
            <li key={kind} className="flex items-center gap-1.5 text-[10px] text-white/60">
              <Icon name={enc.symbol} className="h-3.5 w-3.5 shrink-0" style={{ color: enc.color }} />
              {enc.label}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function StageList({ active, source }: { active: number; source: SynapseMode }) {
  const ui = synapseUi(source);
  return (
    <Panel className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment/60">Execution ring</p>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/55">Step {active} / 10</span>
      </div>
      <ol className="mt-2 grid gap-1 sm:grid-cols-2">
        {MRI_RING_STAGES.map((label, index) => {
          const stage = index + 1;
          const isActive = stage === active;
          return (
            <li
              key={label}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[10px] leading-snug",
                isActive ? "bg-white/[0.05] text-hollow-parchment" : "border-transparent text-white/60",
              )}
              style={isActive ? { borderColor: `${ui.color}66` } : undefined}
            >
              <span
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[10px]"
                style={
                  isActive
                    ? { borderColor: ui.color, backgroundColor: ui.color, color: "#0E0B08" }
                    : { borderColor: "rgba(255,255,255,0.15)" }
                }
              >
                {stage}
              </span>
              <span className="min-w-0 break-words">{label}</span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

const SECTION_TITLES: Record<string, string> = {
  core: "Core",
  drives: "Drives",
  quirks: "Quirks",
  fears: "Fears",
};

function CharacterSheetPanels({ data }: { data: BrainMriResponse }) {
  const sheet = data.character_sheet;
  const lockedGroups = useMemo(() => {
    const groups = new Map<string, Array<{ id: number; section: string; text: string }>>();
    for (const trait of sheet.locked) {
      const list = groups.get(trait.section) ?? [];
      list.push(trait);
      groups.set(trait.section, list);
    }
    return groups;
  }, [sheet.locked]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel className="min-w-0 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment/60">Character sheet · locked</p>
            <h3 className="mt-1 font-display text-xl text-hollow-parchment">Who he is</h3>
          </div>
          <Icon name="lock" className="h-5 w-5 shrink-0 text-white/55" title="Locked seed traits" />
        </div>
        {sheet.locked.length === 0 ? (
          <p className="mt-3 text-xs text-white/60">No locked traits published yet.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {[...lockedGroups.entries()].map(([section, traits]) => (
              <div key={section}>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-lantern/70">
                  {SECTION_TITLES[section] ?? section}
                </p>
                <ul className="mt-1 space-y-1">
                  {traits.map((trait) => (
                    <li key={trait.id} className="flex items-start gap-2 text-[12px] leading-relaxed text-hollow-parchment/80">
                      <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-hollow-lantern/70" />
                      <span className="min-w-0 break-words">{trait.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel className="min-w-0 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment/60">Character sheet · adaptive</p>
            <h3 className="mt-1 font-display text-xl text-hollow-parchment">What he learned about himself</h3>
          </div>
          <Icon name="spark" className="h-5 w-5 shrink-0 text-cyan-300/70" title="Self-added traits" />
        </div>
        {sheet.adaptive.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-white/10 px-3 py-4 text-xs leading-relaxed text-white/60">
            No self-added traits yet. Alder can propose one after enough sleep cycles.
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {sheet.adaptive.map((trait) => {
              const decayPercent = toPercent(trait.pruning_decay);
              return (
                <li
                  key={trait.id}
                  className={cn("rounded-xl border border-white/10 bg-white/[0.025] p-3", !trait.active && "opacity-55")}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 break-words text-[12px] leading-relaxed text-hollow-parchment/85">{trait.text}</p>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]",
                        trait.active
                          ? "border-cyan-300/40 bg-cyan-300/10 text-cyan-100"
                          : "border-white/15 bg-white/[0.04] text-white/50",
                      )}
                    >
                      <Icon name={trait.active ? "check" : "close"} className="h-2.5 w-2.5" />
                      {trait.active ? "Active" : "Archived"}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-white/55">
                    Origin day {trait.origin_day ?? "—"} · evidence {trait.evidence_cycles} cycles · last confirmed day{" "}
                    {trait.last_confirmed_day ?? "—"}
                  </p>
                  <div className="mt-2">
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] text-white/50">
                        <Icon name="alert" className="h-3 w-3 text-violet-300/80" />
                        Pruning decay ({trait.cycles_unconfirmed} unconfirmed cycles)
                      </span>
                      <span className="font-mono text-[10px] text-white/60">{decayPercent}%</span>
                    </div>
                    <Meter value={trait.pruning_decay} tone={decayPercent >= 80 ? "rose" : "amber"} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function RecallStrip({ memory, color }: { memory: MriMemoryCard; color: string }) {
  const strip = normalizeRecallStrip(memory.recall_strip);
  const total = strip.reduce((sum, value) => sum + value, 0);
  return (
    <div className="mt-2">
      <div
        className="flex h-5 items-end gap-[2px]"
        role="img"
        aria-label={`30-day recall strip: ${total} recall${total === 1 ? "" : "s"} in the last 30 days`}
      >
        {strip.map((count, index) => {
          const level = recallBlockLevel(count);
          const height = recallBlockHeight(level);
          const dayLabel = index === 29 ? "today" : `${29 - index} days ago`;
          return (
            <span key={index} className="relative flex h-full flex-1 items-end" title={`${dayLabel}: ${count} recall${count === 1 ? "" : "s"}`}>
              <span
                className="hollow-bar relative block w-full rounded-[2px]"
                style={{
                  height: `${height}%`,
                  backgroundColor: level === 0 ? "rgba(124,143,166,0.2)" : color,
                  opacity: level === 0 ? 1 : Math.min(1, 0.45 + level * 0.13),
                  animationDelay: `${index * 16}ms`,
                }}
              >
                {recallMarked(level) ? (
                  <span className="absolute left-1/2 top-[1px] h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#0E0B08]" />
                ) : null}
              </span>
            </span>
          );
        })}
      </div>
      <div className="mt-0.5 flex justify-between font-mono text-[8px] uppercase tracking-[0.08em] text-white/25">
        <span>30 days ago</span>
        <span>{total} recall{total === 1 ? "" : "s"}</span>
        <span>today</span>
      </div>
    </div>
  );
}

/** Five memory partitions with 30-day recall strips; reused on /memories. */
export function MemoryPartitionsPanel({
  partitions,
  className,
}: {
  partitions: MriMemoryPartition[];
  className?: string;
}) {
  if (!partitions || partitions.length === 0) {
    return (
      <EmptyBlock title="No memory partitions yet">
        Alder&apos;s memories appear here after his next sleep consolidation.
      </EmptyBlock>
    );
  }
  return (
    <div className={cn("grid gap-3 md:grid-cols-2", className)}>
      {partitions.map((partition, partitionIndex) => {
        const ui = partitionUi(partition.partition);
        const percent = partition.limit > 0 ? Math.round((partition.used / partition.limit) * 100) : 0;
        const ringRadius = 15;
        const ringCircumference = 2 * Math.PI * ringRadius;
        return (
          <div key={partition.partition} className="hollow-reveal min-w-0" style={{ animationDelay: `${partitionIndex * 70}ms` }}>
          <Panel className="min-w-0 overflow-hidden p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
                  style={{ borderColor: `${ui.color}44`, backgroundColor: `${ui.color}12` }}
                >
                  <Icon name={ui.symbol} className="h-4 w-4" style={{ color: ui.color }} />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-hollow-parchment">{ui.label}</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-white/55">
                    {partition.used}/{partition.limit} slots · {partition.memories.length} shown
                  </p>
                </div>
              </div>
              <div className="relative h-10 w-10 shrink-0" title={`${percent}% full`}>
                <svg viewBox="0 0 40 40" className="h-10 w-10 -rotate-90" aria-hidden="true">
                  <circle cx="20" cy="20" r={ringRadius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3.5" />
                  <circle
                    cx="20"
                    cy="20"
                    r={ringRadius}
                    fill="none"
                    stroke={ui.color}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringCircumference * (1 - Math.min(1, percent / 100))}
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center font-mono text-[8px] tabular-nums text-hollow-parchment">
                  {percent}%
                </span>
              </div>
            </div>
            <Meter
              value={partition.limit > 0 ? partition.used / partition.limit : 0}
              tone={percent >= 90 ? "rose" : percent >= 70 ? "amber" : "teal"}
              className="mt-3"
            />

            {partition.memories.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-white/60">
                This partition is empty.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {partition.memories.map((memory) => (
                  <li key={memory.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
                    <p className="break-words text-[12px] leading-relaxed text-hollow-parchment/85">{memory.text}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.06em] text-white/55">
                      <span className="inline-flex items-center gap-1">
                        <Icon name="star" className="h-3 w-3 text-hollow-lantern/70" />
                        Strength {formatPercent(memory.strength, 0)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Icon name="refresh" className="h-3 w-3 text-cyan-300/70" />
                        Recalled {memory.recalled}×
                      </span>
                      <span>Day {memory.created_day}</span>
                      {memory.last_recalled_at ? <span>Last {formatClockTime(memory.last_recalled_at)}</span> : null}
                    </div>
                    <RecallStrip memory={memory} color={ui.color} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          </div>
        );
      })}
    </div>
  );
}

function EvictionsPanel({ data }: { data: BrainMriResponse }) {
  return (
    <Panel className="min-w-0 p-4 sm:p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment/60">Forgetting</p>
      <h3 className="mt-1 font-display text-xl text-hollow-parchment">Eviction log</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-white/60">
        When a partition is full, the lowest-scoring memory is pruned. Every eviction is logged here.
      </p>
      {data.evictions.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-white/60">
          No memories have been evicted yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {data.evictions.map((eviction) => {
            const ui = partitionUi(eviction.partition);
            return (
              <li key={eviction.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: ui.color }}>
                    <Icon name={ui.symbol} className="h-3.5 w-3.5" />
                    {ui.label}
                  </span>
                  <span className="font-mono text-[10px] text-white/55">
                    Day {eviction.world_day} · score {eviction.final_score.toFixed(2)}
                  </span>
                </div>
                <p className="mt-1.5 break-words text-[12px] leading-relaxed text-hollow-parchment/75">“{eviction.evicted_text}”</p>
                <p className="mt-1 font-mono text-[10px] text-white/50">
                  {eviction.replaced_by_memory_id ? `Replaced by memory #${eviction.replaced_by_memory_id} · ` : ""}
                  {formatClockTime(eviction.evicted_at)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

const STATUS_COLORS: Record<string, string> = {
  open: "#FFB84C",
  active: "#38BDF8",
  completed: "#38BDF8",
  rejected: "#A78BFA",
  faded: "#7C8FA6",
  fulfilled: "#38BDF8",
};

function ThreadsPanel({ data }: { data: BrainMriResponse }) {
  return (
    <Panel className="min-w-0 p-4 sm:p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-hollow-parchment/60">Still on his mind</p>
      <h3 className="mt-1 font-display text-xl text-hollow-parchment">Open threads &amp; promises</h3>

      <div className="mt-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">Threads · {data.open_threads.length}</p>
        {data.open_threads.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-white/60">No open threads. Alder is not stuck on anything right now.</p>
        ) : (
          <ul className="mt-1.5 space-y-2">
            {data.open_threads.map((thread) => {
              const color = STATUS_COLORS[thread.status] ?? "#7C8FA6";
              return (
                <li key={thread.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-[12px] font-medium text-hollow-parchment/90">{thread.title}</p>
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]"
                      style={{ borderColor: `${color}55`, color }}
                    >
                      <Icon name="ring" className="h-2.5 w-2.5" />
                      {thread.status}
                    </span>
                  </div>
                  {thread.summary ? (
                    <p className="mt-1 break-words text-[11px] leading-relaxed text-white/55">{thread.summary}</p>
                  ) : null}
                  <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.08em] text-white/50">
                    {thread.kind.replace(/_/g, " ")} · priority {thread.priority} · day {thread.created_day}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-4 border-t border-white/10 pt-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">Promises to visitors · {data.promises.length}</p>
        {data.promises.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-white/60">No promises made. When Alder promises a visitor something, it is kept here.</p>
        ) : (
          <ul className="mt-1.5 space-y-2">
            {data.promises.map((promise) => {
              const color = STATUS_COLORS[promise.status] ?? "#7C8FA6";
              return (
                <li key={promise.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-[12px] text-hollow-parchment/85">
                      <span className="font-medium text-cyan-100/85">{promise.visitor_name}</span> — {promise.promise_text}
                    </p>
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]"
                      style={{ borderColor: `${color}55`, color }}
                    >
                      <Icon name="heart" className="h-2.5 w-2.5" />
                      {promise.status}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.08em] text-white/50">
                    Recalled {promise.recalled_count}× · {formatClockTime(promise.created_at)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/55">{children}</span>;
}

function BrainSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]" aria-busy="true" aria-label="Reading Alder's mind">
      <Panel className="min-w-0 p-4">
        <div className="mx-auto max-w-[620px] animate-pulse motion-reduce:animate-none">
          <svg viewBox="0 0 760 680" className="h-auto w-full" aria-hidden="true">
            <circle cx="380" cy="320" r="282" fill="none" stroke="rgba(232,217,184,0.12)" strokeWidth="2" strokeDasharray="6 8" />
            <path
              d="M 380 70 C 344 64 300 72 264 92 C 222 114 186 154 174 204 C 162 252 170 306 190 348 C 210 390 248 420 298 438 C 326 448 354 452 380 452 C 406 452 434 448 462 438 C 512 420 550 390 570 348 C 590 306 598 252 586 204 C 574 154 538 114 496 92 C 460 72 416 64 380 70 Z"
              fill="rgba(232,217,184,0.05)"
              stroke="rgba(232,217,184,0.22)"
              strokeWidth="1.5"
              strokeDasharray="7 6"
            />
            <circle cx="380" cy="296" r="44" fill="none" stroke="rgba(255,184,76,0.25)" strokeWidth="1.2" />
            <path d="M 380 460 C 380 490 380 512 380 530" stroke="rgba(232,217,184,0.2)" strokeWidth="10" strokeLinecap="round" />
          </svg>
          <p className="mt-2 text-center text-[12px] text-white/60">Inking the anatomical plate…</p>
        </div>
      </Panel>
      <div className="space-y-4">
        {[0, 1, 2].map((i) => (
          <Panel key={i} className="p-4">
            <div className="animate-pulse motion-reduce:animate-none space-y-2.5">
              <div className="h-3 w-1/3 rounded-full bg-white/10" />
              <div className="h-2 w-full rounded-full bg-white/10" />
              <div className="h-2 w-4/5 rounded-full bg-white/10" />
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

/** Full live brain MRI board: atlas plate, ring, callout, vitals, character sheet, memory and logs. */
export function BrainMriBoard({ state }: { state: BrainMriState }) {
  const { data, liveMode, transport, error, lastUpdated, refresh } = state;
  const transportMeta = TRANSPORT_META[transport];

  return (
    <div className="min-w-0 space-y-4" data-testid="brain-mri-board">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-3xl leading-tight text-hollow-parchment sm:text-4xl">Inside Alder&apos;s mind</h1>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-white/65">
            An anatomical plate of his owl brain: the ten-stage execution ring around it, every node projected on the slice, and the
            synapses between his own engine (amber, no AI) and his local LLM calls (cyan). Every signal carries color, shape and line
            pattern.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border bg-white/[0.03] px-3 text-[11px] font-semibold uppercase tracking-[0.08em]"
            style={{ borderColor: `${transportMeta.color}55`, color: transportMeta.color }}
            data-testid="brain-transport"
          >
            <Icon name={transportMeta.icon} className={cn("h-3.5 w-3.5", transport === "connecting" && "animate-pulse")} />
            {transportMeta.label}
          </span>
          <button
            type="button"
            onClick={refresh}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.03] px-4 text-[12px] text-hollow-parchment/85 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            <Icon name="refresh" className="h-3.5 w-3.5" />
            Refresh
          </button>
          <span className="w-full text-[11px] text-white/60 lg:w-auto lg:max-w-[190px] lg:text-right">
            Updated {lastUpdated ? formatClockTime(new Date(lastUpdated).toISOString()) : "—"}
            {liveMode ? ` · Signal: ${synapseUi(liveMode).label}` : " · Waiting for live signal"}
          </span>
        </div>
      </header>

      {error ? (
        <p role="alert" className="rounded-xl border border-hollow-lantern/35 bg-hollow-lantern/[0.07] px-3.5 py-2.5 text-[12px] text-hollow-parchment/90">
          Live signal interrupted: {error}
        </p>
      ) : null}

      {!data ? (
        error ? (
          <Panel className="p-5">
            <h2 className="font-display text-xl text-hollow-parchment">The brain plate could not be read</h2>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-white/65">
              Alder&apos;s mind is still running; this page only lost its live connection. {error}
            </p>
            <button
              type="button"
              onClick={refresh}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-hollow-lantern/50 bg-hollow-lantern/10 px-4 text-[12px] font-semibold text-hollow-lantern transition hover:bg-hollow-lantern/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
            >
              <Icon name="refresh" className="h-4 w-4" />
              Try again
            </button>
          </Panel>
        ) : (
          <BrainSkeleton />
        )
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
            <div className="min-w-0">
              <BrainAtlas data={data} />
            </div>

            <div className="min-w-0 space-y-4">
              <VitalMeters data={data} />
              <StageList active={clampStage(data.ring_stage)} source={data.callout.source} />
              <MriLegend />
            </div>
          </div>

          <CharacterSheetPanels data={data} />

          <section aria-label="Memory partitions" className="min-w-0 space-y-3">
            <SectionHeading
              title="Memory partitions"
              note="30-day recall strips · oldest → today"
              action={
                <Link href="/memories" className="inline-flex min-h-[44px] items-center text-[13px] text-hollow-lantern underline decoration-hollow-lantern/40 underline-offset-2 transition hover:text-[#ffc76f]">
                  All memories
                </Link>
              }
            />
            <p className="text-[12px] leading-relaxed text-white/60">
              Each bar is one day. Taller bars mean that memory was recalled more; a dot marks two or more recalls.
            </p>
            <MemoryPartitionsPanel partitions={data.memory_partitions} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <EvictionsPanel data={data} />
            <ThreadsPanel data={data} />
          </div>
        </>
      )}
    </div>
  );
}
