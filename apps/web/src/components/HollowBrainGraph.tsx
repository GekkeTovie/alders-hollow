"use client";

import { useId, useMemo } from "react";
import {
  MRI_RING_STAGES,
  type BrainMriResponse,
  type MriEdge,
  type MriNodeId,
} from "@alders-hollow/shared";
import {
  BRAIN_CENTER,
  BRAIN_MOBILE_CENTER,
  BRAIN_MOBILE_NODE_LAYOUT,
  BRAIN_MOBILE_VIEWBOX,
  BRAIN_NODE_LAYOUT,
  BRAIN_VIEWBOX,
  brainEdgeCurveFor,
  type BrainNodeLayout,
} from "@/lib/brainLayout";
import {
  MRI_ORDERED_NODES,
  edgeEncoding,
  nodeEncoding,
  ringStageLabel,
  synapseUi,
} from "@/lib/v21Ui";
import { Icon } from "./Icon";
import { PatternLine } from "./V21Bits";

function clampStage(stage: number): number {
  return Math.max(1, Math.min(10, Math.round(stage)));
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

const HEMISPHERE_LEFT =
  "M 380 74 C 340 66 292 78 258 104 C 224 130 206 174 204 224 C 202 274 212 322 236 360 C 260 398 300 424 344 436 C 358 440 370 442 380 442 Z";

const GYRI_LEFT = [
  "M 380 90 C 350 96 330 112 318 134",
  "M 380 120 C 352 126 334 142 326 164",
  "M 380 154 C 350 158 326 176 314 202",
  "M 380 190 C 352 194 330 212 320 238",
  "M 380 226 C 350 230 326 246 314 272",
  "M 380 262 C 356 266 338 280 328 300",
  "M 380 300 C 352 300 330 312 316 332",
  "M 380 336 C 356 338 338 350 326 368",
  "M 380 372 C 356 374 338 386 326 404",
  "M 380 406 C 360 408 344 418 334 430",
  "M 300 110 C 276 128 262 154 256 182",
  "M 262 140 C 244 164 236 194 234 224",
  "M 240 210 C 226 238 224 270 232 300",
  "M 244 300 C 244 330 256 356 276 378",
  "M 286 380 C 306 398 330 412 356 420",
];

const GYRI_LIVE = new Set([2, 5, 8, 12]);

function BrainSilhouette({ clipId, uid }: { clipId: string; uid: string }) {
  return (
    <g>
      {/* Brainstem */}
      <path
        d="M 362 432 C 360 460 356 486 350 508 C 362 514 398 514 410 508 C 404 486 400 460 398 432 Z"
        fill="#17131C"
        stroke="rgba(232,217,184,0.32)"
        strokeWidth="1.4"
      />
      {/* Cerebellum */}
      {[0, 1].map((side) => (
        <g key={side} transform={side === 0 ? undefined : "translate(760 0) scale(-1 1)"}>
          <path
            d="M 300 430 C 286 448 292 474 318 480 C 340 485 360 472 366 452 C 352 444 326 434 300 430 Z"
            fill="#1B1622"
            stroke="rgba(232,217,184,0.3)"
            strokeWidth="1.3"
          />
          <path d="M 304 446 C 318 452 336 456 356 456" fill="none" stroke="rgba(232,217,184,0.2)" strokeWidth="1" />
          <path d="M 306 460 C 320 466 338 468 356 466" fill="none" stroke="rgba(232,217,184,0.16)" strokeWidth="1" />
        </g>
      ))}
      {/* Two hemispheres */}
      {[0, 1].map((side) => (
        <g key={side} transform={side === 0 ? undefined : "translate(760 0) scale(-1 1)"}>
          <path
            d={HEMISPHERE_LEFT}
            fill={`url(#${uid}-fill)`}
            stroke="rgba(232,217,184,0.42)"
            strokeWidth="1.6"
          />
        </g>
      ))}
      {/* Central fissure */}
      <path d="M 380 78 C 376 150 384 220 378 300 C 374 360 380 410 380 440" fill="none" stroke="rgba(8,10,16,0.75)" strokeWidth="2.4" />
      {/* Gyri */}
      <g clipPath={`url(#${clipId})`}>
        {[0, 1].map((side) => (
          <g key={side} transform={side === 0 ? undefined : "translate(760 0) scale(-1 1)"}>
            {GYRI_LEFT.map((d, index) => (
              <path
                key={index}
                d={d}
                fill="none"
                stroke={GYRI_LIVE.has(index) ? "rgba(255,184,76,0.55)" : "rgba(232,217,184,0.24)"}
                strokeWidth={GYRI_LIVE.has(index) ? 2 : 1.7}
                strokeLinecap="round"
                className={GYRI_LIVE.has(index) ? "brain-gyri-live" : undefined}
                style={GYRI_LIVE.has(index) ? { animationDelay: `${index * 0.35}s` } : undefined}
              />
            ))}
          </g>
        ))}
        {/* Scan line sweeping down the brain */}
        <g className="hollow-scan" aria-hidden="true">
          <rect x="198" y="66" width="364" height="3" fill={`url(#${uid}-scan)`} />
          <rect x="198" y="69" width="364" height="26" fill={`url(#${uid}-scan-tail)`} />
        </g>
      </g>
    </g>
  );
}

function BrainCanvas({
  data,
  activeNodes,
  edges,
  layout,
  center,
  viewBox,
  mobile,
}: {
  data: BrainMriResponse;
  activeNodes: Set<MriNodeId>;
  edges: MriEdge[];
  layout: Record<MriNodeId, BrainNodeLayout>;
  center: { x: number; y: number };
  viewBox: { width: number; height: number };
  mobile: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const activeStage = clampStage(data.ring_stage);
  const stageLabel = ringStageLabel(activeStage);
  const brainTransform = mobile ? "translate(1 67) scale(0.55)" : undefined;
  const labelFont = mobile ? 12.5 : 11.5;
  const pillFont = mobile ? 12 : 11;

  return (
    <svg
      viewBox={`0 0 ${viewBox.width} ${viewBox.height}`}
      className="relative h-auto w-full select-none"
      role="img"
      aria-label={`Owl brain graph: stage ${activeStage} of 10, ${stageLabel}. Active nodes: ${data.active_nodes.join(", ") || "none"}.`}
    >
      <defs>
        <radialGradient id={`${uid}-fill`} cx="42%" cy="34%" r="78%">
          <stop offset="0%" stopColor="#3A2E3F" />
          <stop offset="55%" stopColor="#241D2C" />
          <stop offset="100%" stopColor="#15111B" />
        </radialGradient>
        <radialGradient id={`${uid}-core`} cx="50%" cy="42%" r="60%">
          <stop offset="0%" stopColor="#FFD79A" />
          <stop offset="45%" stopColor="#FFB84C" />
          <stop offset="100%" stopColor="#B86A22" />
        </radialGradient>
        <linearGradient id={`${uid}-scan`} x1="0" x2="1">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
          <stop offset="50%" stopColor="#7DD3FC" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-scan-tail`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${uid}-clip`}>
          <path d={HEMISPHERE_LEFT} />
          <path d={HEMISPHERE_LEFT} transform="translate(760 0) scale(-1 1)" />
        </clipPath>
        <filter id={`${uid}-glow`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <g stroke="rgba(232,217,184,0.12)" strokeWidth="1" aria-hidden="true">
        <path
          d={`M 20 20 H 44 M 20 20 V 44 M ${viewBox.width - 20} 20 H ${viewBox.width - 44} M ${viewBox.width - 20} 20 V 44 M 20 ${viewBox.height - 20} H 44 M 20 ${viewBox.height - 20} V ${viewBox.height - 44} M ${viewBox.width - 20} ${viewBox.height - 20} H ${viewBox.width - 44} M ${viewBox.width - 20} ${viewBox.height - 20} V ${viewBox.height - 44}`}
        />
      </g>
      {!mobile ? (
        <>
          <text x="40" y="26" fill="rgba(232,217,184,0.32)" fontSize="9" letterSpacing="0.16em" fontFamily="ui-monospace, monospace">
            OWL BRAIN · TOP VIEW
          </text>
          <text x={viewBox.width - 40} y="26" textAnchor="end" fill="rgba(232,217,184,0.32)" fontSize="9" letterSpacing="0.16em" fontFamily="ui-monospace, monospace">
            STAGE {activeStage}/10 · {stageLabel.toUpperCase()}
          </text>
        </>
      ) : null}

      <g className="hollow-breathe">
        <g transform={brainTransform}>
          <BrainSilhouette clipId={`${uid}-clip`} uid={uid} />
          <circle cx={BRAIN_CENTER.x} cy={BRAIN_CENTER.y} r="46" fill="none" stroke="rgba(255,184,76,0.18)" strokeWidth="1" />
          <circle cx={BRAIN_CENTER.x} cy={BRAIN_CENTER.y} r="34" fill={`url(#${uid}-core)`} opacity="0.22" filter={`url(#${uid}-glow)`} />
          <circle cx={BRAIN_CENTER.x} cy={BRAIN_CENTER.y} r="26" fill="#0E131F" stroke="#FFB84C" strokeWidth="2" />
          <circle cx={BRAIN_CENTER.x} cy={BRAIN_CENTER.y} r="18" fill={`url(#${uid}-core)`} opacity="0.9" />
          <g transform={`translate(${BRAIN_CENTER.x} ${BRAIN_CENTER.y}) scale(1.5)`}>
            <NodeGlyph symbol="heart" color="#1A1208" />
          </g>
          <circle
            cx={BRAIN_CENTER.x}
            cy={BRAIN_CENTER.y}
            r="30"
            fill="none"
            stroke="#FFB84C"
            strokeWidth="1.2"
            className="brain-pulse-ring"
          />
        </g>
      </g>

      {/* Synapses */}
      {edges.map((edge, index) => {
        const from = layout[edge.from];
        const to = layout[edge.to];
        if (!from || !to) return null;
        const enc = edgeEncoding(edge);
        const curve = brainEdgeCurveFor(edge.from, edge.to, layout, center, mobile ? 0.16 : 0.13);
        const curve2 = brainEdgeCurveFor(edge.from, edge.to, layout, center, mobile ? 0.22 : 0.19);
        const double = enc.pattern === "double";
        const markerCollides = Object.values(layout).some(
          (node) =>
            Math.hypot(curve.midX - node.x, curve.midY - node.y) < (mobile ? 18 : 24) ||
            Math.hypot(curve.midX - node.labelX, curve.midY - (node.labelY - 4)) < (mobile ? 14 : 18),
        );
        const marker = (edge.active || edge.mode === "stopped") && !markerCollides;
        return (
          <g key={`${edge.from}-${edge.to}-${index}`} opacity={edge.active ? 0.95 : 0.3}>
            <path
              d={curve.d}
              fill="none"
              stroke={enc.color}
              strokeWidth={edge.active ? (mobile ? 2 : 2.4) : 1.2}
              strokeDasharray={enc.pattern === "dashed" ? "6 5" : undefined}
              strokeLinecap="round"
            />
            {double ? (
              <path
                d={curve2.d}
                fill="none"
                stroke={enc.color}
                strokeWidth={edge.active ? 1.8 : 1}
                strokeLinecap="round"
              />
            ) : null}
            {edge.active ? (
              <path
                d={curve.d}
                fill="none"
                stroke="#FFF3D6"
                strokeWidth={mobile ? 1.4 : 1.6}
                strokeLinecap="round"
                className="brain-flow"
                style={{ animationDelay: `${index * 0.18}s` }}
              />
            ) : null}
            {marker ? (
              <g transform={`translate(${curve.midX.toFixed(1)} ${curve.midY.toFixed(1)})`}>
                <circle r={mobile ? 6.5 : 9} fill="#0E131F" stroke={enc.color} strokeWidth="1.2" />
                <g transform={mobile ? "scale(0.75)" : undefined}>
                  <NodeGlyph symbol={enc.icon} color={enc.color} />
                </g>
              </g>
            ) : null}
          </g>
        );
      })}

      {/* Nodes + labels */}
      {MRI_ORDERED_NODES.map((id) => {
        const pos = layout[id];
        if (!pos) return null;
        const enc = nodeEncoding(id);
        const active = activeNodes.has(id);
        const isFeelings = id === "feelings";
        const isTown = id === "the_town";
        const radius = mobile ? (isTown ? 13 : 11) : isTown ? 17 : 15;
        const labelWidth = mobile ? (isTown ? 76 : 68) : isTown ? 86 : 76;
        return (
          <g key={id}>
            {!isFeelings ? (
              <>
                {active ? (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={radius + (mobile ? 5 : 7)}
                    fill="none"
                    stroke={enc.color}
                    strokeWidth="1.2"
                    className="brain-pulse-ring"
                  />
                ) : null}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={radius}
                  fill="#0E131F"
                  stroke={enc.color}
                  strokeWidth={active ? 2.2 : 1.3}
                  opacity={active ? 1 : 0.6}
                />
                <g
                  transform={`translate(${pos.x} ${pos.y})${mobile ? " scale(0.8)" : ""}`}
                  opacity={active ? 1 : 0.55}
                >
                  <NodeGlyph symbol={enc.symbol} color={enc.color} />
                </g>
              </>
            ) : null}

            {isFeelings || isTown ? (
              <g>
                <rect
                  x={pos.labelX - labelWidth / 2}
                  y={pos.labelY - (mobile ? 15 : 15)}
                  width={labelWidth}
                  height={mobile ? 22 : 22}
                  rx="11"
                  fill="#0B1019"
                  stroke={isFeelings ? "rgba(255,184,76,0.55)" : "rgba(167,139,250,0.55)"}
                  strokeWidth="1"
                />
                <text
                  x={pos.labelX}
                  y={pos.labelY}
                  textAnchor="middle"
                  fontSize={pillFont}
                  fontWeight="700"
                  letterSpacing="0.04em"
                  fill={active ? "#F4E9D0" : "rgba(232,217,184,0.7)"}
                  style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
                >
                  {pos.title}
                </text>
              </g>
            ) : (
              <text
                x={pos.labelX}
                y={pos.labelY}
                textAnchor={pos.anchor}
                fontSize={labelFont}
                fontWeight="600"
                letterSpacing="0.02em"
                fill={active ? "#F4E9D0" : "rgba(232,217,184,0.62)"}
                style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
              >
                {pos.title}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** The owl brain with a readable 12-node graph around it. */
export function HollowBrainGraph({ data }: { data: BrainMriResponse }) {
  const activeStage = clampStage(data.ring_stage);
  const activeNodes = useMemo(() => new Set<MriNodeId>(data.active_nodes), [data.active_nodes]);
  const edges: MriEdge[] = data.edges ?? [];
  const callout = data.callout;
  const calloutUi = synapseUi(callout.source);
  const calloutColor = /^#[0-9A-Fa-f]{6}$/.test(calloutUi.color) ? calloutUi.color : "#FFB84C";
  const stageLabel = ringStageLabel(activeStage);

  return (
    <div className="min-w-0">
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#080C14]">
        <div className="pointer-events-none absolute inset-0 hollow-grid opacity-25" aria-hidden="true" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,184,76,0.12),transparent_65%)]" aria-hidden="true" />
        <div className="relative hidden sm:block">
          <BrainCanvas
            data={data}
            activeNodes={activeNodes}
            edges={edges}
            layout={BRAIN_NODE_LAYOUT}
            center={BRAIN_CENTER}
            viewBox={BRAIN_VIEWBOX}
            mobile={false}
          />
        </div>
        <div className="relative sm:hidden">
          <BrainCanvas
            data={data}
            activeNodes={activeNodes}
            edges={edges}
            layout={BRAIN_MOBILE_NODE_LAYOUT}
            center={BRAIN_MOBILE_CENTER}
            viewBox={BRAIN_MOBILE_VIEWBOX}
            mobile
          />
        </div>
      </div>

      <div
        data-testid="mri-callout"
        aria-live="polite"
        className="relative z-10 mt-3 rounded-xl border bg-[#0E0B08]/95 px-3.5 py-3 shadow-[0_14px_36px_rgba(0,0,0,0.35)]"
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
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-white/40">
            <PatternLine pattern={calloutUi.lineStyle} color={calloutColor} width={18} />
            {callout.station ? callout.station : stageLabel}
          </span>
        </div>
        <p className="mt-1.5 break-words text-[12px] leading-relaxed text-hollow-parchment/90">{callout.text}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2.5">
          {MRI_RING_STAGES.map((label, index) => {
            const stage = index + 1;
            const isActive = stage === activeStage;
            return (
              <span
                key={label}
                title={label}
                className={
                  isActive
                    ? "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[9px] font-bold text-[#0E0B08]"
                    : "inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-white/10 px-1.5 font-mono text-[9px] text-white/35"
                }
                style={isActive ? { backgroundColor: calloutColor } : undefined}
              >
                {stage}
              </span>
            );
          })}
          <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.1em] text-white/35">
            {activeStage}/10 · {stageLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
