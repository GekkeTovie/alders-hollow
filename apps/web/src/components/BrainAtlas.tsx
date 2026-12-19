"use client";

import { useId, useMemo, useState } from "react";
import {
  MRI_RING_STAGES,
  type BrainMriResponse,
  type MriEdge,
  type MriNodeId,
} from "@alders-hollow/shared";
import {
  ATLAS_CALLOUT_ANCHOR,
  ATLAS_CENTER,
  ATLAS_MOBILE_CALLOUT_ANCHOR,
  ATLAS_MOBILE_CENTER,
  ATLAS_MOBILE_RING_RADIUS,
  ATLAS_MOBILE_SCALE,
  ATLAS_MOBILE_VIEWBOX,
  ATLAS_NODES,
  ATLAS_RING_RADIUS,
  ATLAS_VIEWBOX,
  atlasLeaderPath,
  atlasMobileNodes,
  atlasNodePositions,
  atlasRingPoint,
  type BrainNodePosition,
} from "@/lib/brainLayout";
import {
  MRI_ORDERED_NODES,
  edgeEncoding,
  nodeEncoding,
  ringStageAngle,
  ringStageLabel,
  synapseUi,
} from "@/lib/v21Ui";
import { energyPercent, moodPercent } from "@/lib/percent";
import { Icon } from "./Icon";
import { PatternLine } from "./V21Bits";

const C = 2 * Math.PI;

const ATLAS_CSS = `
.ba-leader { stroke-dasharray: 1; stroke-dashoffset: 1; animation: ba-draw 0.9s cubic-bezier(0.3, 0.7, 0.2, 1) forwards; }
.ba-arc-active { stroke-dasharray: 1; stroke-dashoffset: 1; animation: ba-draw 0.65s ease-out forwards; }
@keyframes ba-draw { to { stroke-dashoffset: 0; } }
.ba-pulse { transform-box: fill-box; transform-origin: center; animation: ba-pulse 2.6s ease-out infinite; }
@keyframes ba-pulse { 0% { transform: scale(0.82); opacity: 0.75; } 70% { transform: scale(1.55); opacity: 0; } 100% { opacity: 0; } }
.ba-breathe { transform-box: fill-box; transform-origin: center; animation: ba-breathe 4.2s ease-in-out infinite; }
@keyframes ba-breathe { 0%, 100% { transform: scale(1); opacity: 0.8; } 50% { transform: scale(1.04); opacity: 1; } }
.ba-flow { stroke-dasharray: 4 12; animation: ba-flow 1.5s linear infinite; }
@keyframes ba-flow { to { stroke-dashoffset: -32; } }
.ba-scan { animation: ba-scan 8s ease-in-out infinite; }
@keyframes ba-scan { 0%, 100% { transform: translateY(0); opacity: 0; } 12% { opacity: 0.65; } 52% { transform: translateY(360px); opacity: 0.5; } 62%, 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .ba-leader, .ba-arc-active, .ba-pulse, .ba-breathe, .ba-flow, .ba-scan { animation: none !important; }
  .ba-leader, .ba-arc-active { stroke-dashoffset: 0; }
  .ba-pulse, .ba-scan { opacity: 0; }
}
`;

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
    default:
      return (
        <g {...common}>
          <circle r="2.2" />
        </g>
      );
  }
}

/* ----------------------------- anatomy geometry ----------------------------- */

const HEMISPHERE_LEFT =
  "M 380 70 C 344 64 300 72 264 92 C 222 114 186 154 174 204 C 162 252 170 306 190 348 C 210 390 248 420 298 438 C 326 448 354 452 380 452 Z";

const STEM = "M 346 448 C 348 472 344 500 338 528 C 352 536 372 538 380 536 C 388 538 408 536 422 528 C 416 500 412 472 414 448 Z";

const CEREBELLUM_LEFT =
  "M 296 446 C 286 468 296 492 324 498 C 346 502 366 492 374 474 C 360 462 332 450 296 446 Z";

const TUFT_LEFT = "M 286 78 C 274 58 268 44 270 34 C 284 44 300 56 318 66 Z";

const GYRI_LEFT = [
  "M 366 96 C 330 104 300 128 286 160",
  "M 372 136 C 340 140 312 160 294 186 C 316 190 340 180 358 162",
  "M 368 178 C 336 180 306 202 288 232 C 312 238 338 224 360 204",
  "M 370 222 C 334 224 300 248 280 280 C 306 288 338 272 366 250",
  "M 368 268 C 336 270 308 292 292 320 C 318 326 346 312 368 294",
  "M 370 314 C 342 318 312 340 292 368 C 318 374 348 358 370 338",
  "M 368 360 C 344 364 318 382 300 408 C 326 416 356 400 372 382",
  "M 360 406 C 342 410 326 424 318 438",
  "M 246 150 C 220 174 204 208 200 244",
  "M 214 206 C 194 238 188 274 196 308",
  "M 204 306 C 208 342 224 372 250 396",
  "M 258 404 C 280 426 310 440 342 446",
  "M 280 110 C 254 128 232 154 216 186",
  "M 334 112 C 320 124 310 140 306 158",
  "M 326 196 C 312 208 302 226 298 244",
  "M 330 286 C 314 298 304 316 300 334",
  "M 330 370 C 314 380 302 394 294 408",
  "M 232 260 C 222 280 220 302 224 322",
];
const GYRI_LIVE = new Set([2, 5, 9, 12, 15]);
const CEREBELLUM_FOLIA = [
  "M 302 462 C 322 470 346 474 368 474",
  "M 302 478 C 322 486 348 490 370 488",
];

function arcPath(radius: number, a1: number, a2: number, center: BrainNodePosition): string {
  const p1 = { x: center.x + Math.cos(a1) * radius, y: center.y + Math.sin(a1) * radius };
  const p2 = { x: center.x + Math.cos(a2) * radius, y: center.y + Math.sin(a2) * radius };
  const large = a2 - a1 > Math.PI ? 1 : 0;
  return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${radius} ${radius} 0 ${large} 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
}

interface EdgeCurve {
  d: string;
  midX: number;
  midY: number;
}

function atlasEdgeCurve(from: BrainNodePosition, to: BrainNodePosition, center: BrainNodePosition, curvature: number, offset = 0): EdgeCurve {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / length;
  const ny = dx / length;
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  const away = nx * (midX - center.x) + ny * (midY - center.y) >= 0 ? 1 : -1;
  const bow = length * curvature;
  const a = { x: from.x + nx * offset, y: from.y + ny * offset };
  const b = { x: to.x + nx * offset, y: to.y + ny * offset };
  const cx = midX + nx * away * bow + nx * offset;
  const cy = midY + ny * away * bow + ny * offset;
  return {
    d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
    midX: 0.25 * a.x + 0.5 * cx + 0.25 * b.x,
    midY: 0.25 * a.y + 0.5 * cy + 0.25 * b.y,
  };
}

function BrainAnatomy({ uid }: { uid: string }) {
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-brain-fill`} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor="#1B2230" />
          <stop offset="55%" stopColor="#121824" />
          <stop offset="100%" stopColor="#0B1018" />
        </linearGradient>
        <clipPath id={`${uid}-brain-clip`}>
          <path d={HEMISPHERE_LEFT} />
          <path d={HEMISPHERE_LEFT} transform="translate(760 0) scale(-1 1)" />
        </clipPath>
        <linearGradient id={`${uid}-scan`} x1="0" x2="1">
          <stop offset="0%" stopColor="#FFB84C" stopOpacity="0" />
          <stop offset="50%" stopColor="#FFE2B0" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#FFB84C" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Brainstem */}
      <path d={STEM} fill="#111722" stroke="rgba(232,217,184,0.5)" strokeWidth="1.4" />
      <path d="M 358 462 C 356 490 352 512 348 526" fill="none" stroke="rgba(232,217,184,0.28)" strokeWidth="1" />
      <path d="M 402 462 C 404 490 408 512 412 526" fill="none" stroke="rgba(232,217,184,0.28)" strokeWidth="1" />
      <path d="M 380 458 V 532" fill="none" stroke="rgba(232,217,184,0.22)" strokeWidth="1" />

      {/* Ear tufts (owl) */}
      {[0, 1].map((side) => (
        <g key={`tuft-${side}`} transform={side === 0 ? undefined : "translate(760 0) scale(-1 1)"}>
          <path d={TUFT_LEFT} fill="#141B28" stroke="rgba(232,217,184,0.5)" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M 279 60 L 276 42 M 291 64 L 285 48 M 300 68 L 295 55" fill="none" stroke="rgba(232,217,184,0.26)" strokeWidth="0.9" strokeLinecap="round" />
        </g>
      ))}

      {/* Cerebellum */}
      {[0, 1].map((side) => (
        <g key={`cerebellum-${side}`} transform={side === 0 ? undefined : "translate(760 0) scale(-1 1)"}>
          <path d={CEREBELLUM_LEFT} fill="#101620" stroke="rgba(232,217,184,0.46)" strokeWidth="1.3" />
          {CEREBELLUM_FOLIA.map((d, index) => (
            <path key={index} d={d} fill="none" stroke="rgba(232,217,184,0.26)" strokeWidth="0.95" strokeLinecap="round" />
          ))}
        </g>
      ))}

      {/* Two hemispheres */}
      {[0, 1].map((side) => (
        <g key={`hemisphere-${side}`} transform={side === 0 ? undefined : "translate(760 0) scale(-1 1)"}>
          <path
            d={HEMISPHERE_LEFT}
            fill={`url(#${uid}-brain-fill)`}
            stroke="rgba(232,217,184,0.62)"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </g>
      ))}

      {/* Median fissure */}
      <path d="M 380 70 C 375 140 385 210 379 280 C 374 340 381 400 380 452" fill="none" stroke="rgba(6,9,14,0.9)" strokeWidth="2.6" />
      <path d="M 380 70 C 375 140 385 210 379 280 C 374 340 381 400 380 452" fill="none" stroke="rgba(232,217,184,0.18)" strokeWidth="0.8" transform="translate(2.2 0)" />

      {/* Etched gyri */}
      <g clipPath={`url(#${uid}-brain-clip)`}>
        {[0, 1].map((side) => (
          <g key={`gyri-${side}`} transform={side === 0 ? undefined : "translate(760 0) scale(-1 1)"}>
            {GYRI_LEFT.map((d, index) => (
              <path
                key={index}
                d={d}
                fill="none"
                stroke={GYRI_LIVE.has(index) ? "rgba(255,184,76,0.5)" : "rgba(232,217,184,0.3)"}
                strokeWidth={GYRI_LIVE.has(index) ? 1.7 : 1.15}
                strokeLinecap="round"
              />
            ))}
            {/* Owl brow / facial-disc hint */}
            <path d="M 296 112 C 318 94 346 88 368 98" fill="none" stroke="rgba(232,217,184,0.34)" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M 282 128 C 306 108 340 102 370 112" fill="none" stroke="rgba(232,217,184,0.2)" strokeWidth="0.9" strokeLinecap="round" />
          </g>
        ))}
        {/* Slow scanning bar (decoration only) */}
        <g className="ba-scan" aria-hidden="true">
          <rect x="164" y="66" width="432" height="2" fill={`url(#${uid}-scan)`} />
        </g>
      </g>
    </g>
  );
}

interface PlateProps {
  data: BrainMriResponse;
  mobile: boolean;
  uid: string;
}

function radiusDot(active: boolean): number {
  return active ? 2.4 : 1.8;
}

function AtlasPlate({ data, mobile, uid }: PlateProps) {
  const activeStage = Math.max(1, Math.min(10, Math.round(data.ring_stage)));
  const activeNodes = useMemo(() => new Set<MriNodeId>(data.active_nodes), [data.active_nodes]);
  const edges: MriEdge[] = data.edges ?? [];
  const callout = data.callout;
  const calloutUi = synapseUi(callout.source);
  const calloutColor = /^#[0-9A-Fa-f]{6}$/.test(calloutUi.color) ? calloutUi.color : "#FFB84C";

  const viewBox = mobile ? ATLAS_MOBILE_VIEWBOX : ATLAS_VIEWBOX;
  const center = mobile ? ATLAS_MOBILE_CENTER : ATLAS_CENTER;
  const ringRadius = mobile ? ATLAS_MOBILE_RING_RADIUS : ATLAS_RING_RADIUS;
  const anchor = mobile ? ATLAS_MOBILE_CALLOUT_ANCHOR : ATLAS_CALLOUT_ANCHOR;
  const positions = mobile ? atlasMobileNodes() : atlasNodePositions(ATLAS_NODES);
  const core = positions.feelings;
  const energy = Math.max(0, Math.min(100, energyPercent(data.vitals.energy)));
  const mood = Math.max(0, Math.min(100, moodPercent(data.vitals.mood)));
  const nodeScale = mobile ? 0.78 : 1;

  const leader = atlasLeaderPath(activeStage, anchor, ringRadius, center);
  const leaderD = mobile
    ? (() => {
        const side = leader.station.x < center.x ? -1 : 1;
        const elbow = { x: anchor.x + side * 58, y: anchor.y - 30 };
        const corner = { x: anchor.x + side * 14, y: anchor.y - 8 };
        return `M ${leader.station.x.toFixed(1)} ${leader.station.y.toFixed(1)} L ${elbow.x.toFixed(1)} ${elbow.y.toFixed(1)} L ${corner.x.toFixed(1)} ${corner.y.toFixed(1)} L ${anchor.x} ${anchor.y}`;
      })()
    : leader.d;

  const stageLabel = ringStageLabel(activeStage);

  return (
    <svg
      viewBox={`0 0 ${viewBox.width} ${viewBox.height}`}
      className="relative h-auto w-full select-none"
      role="img"
      aria-label={`Anatomical owl brain atlas inside the 10-stage execution ring. Stage ${activeStage} of 10: ${stageLabel}. Active nodes: ${data.active_nodes.join(", ") || "none"}. Mood ${mood}%, energy ${energy}%.`}
    >
      <defs>
        <radialGradient id={`${uid}-core-fill`} cx="50%" cy="42%" r="62%">
          <stop offset="0%" stopColor="#FFE4B8" />
          <stop offset="48%" stopColor="#FFB84C" />
          <stop offset="100%" stopColor="#A85F1E" />
        </radialGradient>
        <radialGradient id={`${uid}-plate`} cx="50%" cy="46%" r="62%">
          <stop offset="0%" stopColor="#FFB84C" stopOpacity="0.06" />
          <stop offset="70%" stopColor="#C1762F" stopOpacity="0.02" />
          <stop offset="100%" stopColor="#0B1018" stopOpacity="0" />
        </radialGradient>
        <filter id={`${uid}-soft`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <clipPath id={`${uid}-mobile-clip`}>
          <rect x="0" y="0" width={ATLAS_MOBILE_VIEWBOX.width} height={ATLAS_MOBILE_VIEWBOX.height} />
        </clipPath>
      </defs>

      <rect x="0" y="0" width={viewBox.width} height={viewBox.height} fill={`url(#${uid}-plate)`} aria-hidden="true" />

      {/* Field-atlas corner marks */}
      {!mobile ? (
        <g stroke="rgba(232,217,184,0.22)" strokeWidth="1" fill="none" aria-hidden="true">
          <path d="M 16 30 V 16 H 30 M 744 16 H 730 M 744 16 V 30 M 16 650 V 664 H 30 M 744 664 H 730 M 744 664 V 650" />
        </g>
      ) : null}
      {!mobile ? (
        <>
          <text x="40" y="26" fill="rgba(232,217,184,0.56)" fontSize="9.5" letterSpacing="0.16em" fontFamily="ui-monospace, monospace">
            PLATE I · OWL BRAIN · TOP VIEW
          </text>
          <text x="720" y="26" textAnchor="end" fill="rgba(232,217,184,0.56)" fontSize="9.5" letterSpacing="0.16em" fontFamily="ui-monospace, monospace">
            STAGE {activeStage}/10 · {stageLabel.toUpperCase()}
          </text>
        </>
      ) : null}

      {/* Engraved outer ticks */}
      <g aria-hidden="true">
        {Array.from({ length: 60 }, (_, index) => {
          const angle = (index / 60) * Math.PI * 2 - Math.PI / 2;
          const major = index % 6 === 0;
          const r1 = ringRadius + 18;
          const r2 = ringRadius + (major ? 27 : 22);
          return (
            <line
              key={index}
              x1={center.x + Math.cos(angle) * r1}
              y1={center.y + Math.sin(angle) * r1}
              x2={center.x + Math.cos(angle) * r2}
              y2={center.y + Math.sin(angle) * r2}
              stroke={major ? "rgba(232,217,184,0.34)" : "rgba(232,217,184,0.16)"}
              strokeWidth={major ? 1.1 : 0.8}
            />
          );
        })}
        <circle cx={center.x} cy={center.y} r={ringRadius} fill="none" stroke="rgba(232,217,184,0.12)" strokeWidth="1" />
      </g>

      {/* Brain + nodes */}
      <g>
        {mobile ? (
          <g clipPath={`url(#${uid}-mobile-clip)`}>
            <g transform={`translate(${ATLAS_MOBILE_CENTER.x} ${ATLAS_MOBILE_CENTER.y}) scale(${ATLAS_MOBILE_SCALE}) translate(-380 -300)`}>
              <BrainAnatomy uid={uid} />
            </g>
          </g>
        ) : (
          <BrainAnatomy uid={uid} />
        )}

        {/* Synapses */}
        {edges.map((edge, index) => {
          const from = positions[edge.from];
          const to = positions[edge.to];
          if (!from || !to) return null;
          const enc = edgeEncoding(edge);
          const curve = atlasEdgeCurve(from, to, center, mobile ? 0.18 : 0.14);
          const double = enc.pattern === "double";
          const curve2 = double ? atlasEdgeCurve(from, to, center, mobile ? 0.22 : 0.18, mobile ? 1.2 : 2.4) : null;
          return (
            <g key={`${edge.from}-${edge.to}-${index}`} opacity={edge.active ? 0.95 : 0.22}>
              <path
                d={curve.d}
                fill="none"
                stroke={enc.color}
                strokeWidth={edge.active ? (mobile ? 1.7 : 2.2) : mobile ? 0.9 : 1.1}
                strokeDasharray={enc.pattern === "dashed" ? "6 5" : undefined}
                strokeLinecap="round"
              />
              {curve2 ? (
                <path
                  d={curve2.d}
                  fill="none"
                  stroke={enc.color}
                  strokeWidth={edge.active ? (mobile ? 1.2 : 1.6) : mobile ? 0.7 : 0.9}
                  strokeLinecap="round"
                />
              ) : null}
              {edge.active ? (
                <path
                  d={curve.d}
                  fill="none"
                  stroke="#FFF3D6"
                  strokeWidth={mobile ? 1 : 1.4}
                  strokeLinecap="round"
                  className="ba-flow"
                  style={{ animationDelay: `${index * 0.16}s` }}
                />
              ) : null}
            </g>
          );
        })}

        {/* Feelings core: two vitals arcs around a breathing heart */}
        <g>
          <circle
            cx={core.x}
            cy={core.y}
            r={mobile ? 30 : 50}
            fill="#FFB84C"
            opacity="0.16"
            filter={`url(#${uid}-soft)`}
            className="ba-breathe"
            style={{ animationDuration: `${Math.max(2.2, 5.2 - (energy / 100) * 2.6)}s` }}
          />
          <circle cx={core.x} cy={core.y} r={mobile ? 20 : 39} fill="none" stroke="rgba(232,217,184,0.16)" strokeWidth={mobile ? 2 : 3} />
          <circle
            cx={core.x}
            cy={core.y}
            r={mobile ? 20 : 39}
            fill="none"
            stroke="#FFB84C"
            strokeWidth={mobile ? 2 : 3}
            strokeLinecap="round"
            strokeDasharray={`${(C * (mobile ? 20 : 39) * energy) / 100} ${C * (mobile ? 20 : 39)}`}
            transform={`rotate(-90 ${core.x} ${core.y})`}
            style={{ transition: "stroke-dasharray 0.8s ease" }}
          >
            <title>Energy {energy}%</title>
          </circle>
          <circle
            cx={core.x}
            cy={core.y}
            r={mobile ? 16 : 32}
            fill="none"
            stroke="#38BDF8"
            strokeWidth={mobile ? 1.6 : 2.2}
            strokeLinecap="round"
            strokeDasharray={`${(C * (mobile ? 16 : 32) * mood) / 100} ${C * (mobile ? 16 : 32)}`}
            transform={`rotate(-90 ${core.x} ${core.y})`}
            style={{ transition: "stroke-dasharray 0.8s ease" }}
          >
            <title>Mood {mood}%</title>
          </circle>
          <circle cx={core.x} cy={core.y} r={mobile ? 12 : 24} fill="#0B1018" stroke="rgba(255,184,76,0.85)" strokeWidth={mobile ? 1.4 : 1.8} />
          <circle cx={core.x} cy={core.y} r={mobile ? 9 : 18} fill={`url(#${uid}-core-fill)`} opacity="0.92" />
          <g transform={`translate(${core.x} ${core.y}) scale(${mobile ? 0.75 : 1.4})`}>
            <NodeGlyph symbol="heart" color="#1A1208" />
          </g>
        </g>

        {/* Nodes projected on the brain slice */}
        {MRI_ORDERED_NODES.map((id) => {
          const pos = positions[id];
          if (!pos) return null;
          if (id === "feelings") return null;
          const enc = nodeEncoding(id);
          const active = activeNodes.has(id);
          const isTown = id === "the_town";
          const radius = (isTown ? 15 : 13) * nodeScale;
          return (
            <g key={id}>
              <title>{`${ATLAS_NODES[id].title} · ${enc.label}${active ? " · active" : ""}`}</title>
              {active ? (
                <circle cx={pos.x} cy={pos.y} r={radius + (mobile ? 5 : 7)} fill="none" stroke={enc.color} strokeWidth="1.2" className="ba-pulse" />
              ) : null}
              <circle
                cx={pos.x}
                cy={pos.y}
                r={radius}
                fill="#0B111C"
                stroke={enc.color}
                strokeWidth={active ? 2.1 : 1.35}
                opacity={active ? 1 : 0.82}
              />
              <g transform={`translate(${pos.x} ${pos.y}) scale(${mobile ? 0.68 : 0.92})`} opacity={active ? 1 : 0.72}>
                <NodeGlyph symbol={enc.symbol} color={enc.color} />
              </g>
            </g>
          );
        })}
      </g>

      {/* Execution ring: completed arcs, active arc, stations */}
      {MRI_RING_STAGES.map((label, index) => {
        const stage = index + 1;
        const angle = ringStageAngle(stage);
        const half = Math.PI / 10 - 0.055;
        const active = stage === activeStage;
        const done = stage < activeStage;
        const pt = atlasRingPoint(stage, ringRadius, center);
        const r = mobile ? 11 : 14;
        return (
          <g key={label}>
            <title>{`Stage ${stage}: ${label}`}</title>
            <path
              d={arcPath(ringRadius, angle - half, angle + half, center)}
              fill="none"
              stroke={active ? calloutColor : done ? "rgba(255,184,76,0.42)" : "rgba(232,217,184,0.17)"}
              strokeWidth={active ? (mobile ? 4.5 : 6) : mobile ? 1.8 : 2.4}
              strokeLinecap="round"
              pathLength={active ? 1 : undefined}
              className={active ? "ba-arc-active" : undefined}
              key={`arc-${active ? activeStage : "idle"}`}
            />
            {active ? <circle cx={pt.x} cy={pt.y} r={r + 7} fill="none" stroke={calloutColor} strokeWidth="1.1" className="ba-pulse" key={`pulse-${activeStage}`} /> : null}
            <circle cx={pt.x} cy={pt.y} r={r} fill={active ? calloutColor : "#0B111C"} stroke={active ? "#0E0B08" : "rgba(232,217,184,0.36)"} strokeWidth="1.3" />
            <text
              x={pt.x}
              y={pt.y + (mobile ? 3.2 : 3.6)}
              textAnchor="middle"
              fontSize={mobile ? 9.5 : 11}
              fontWeight="700"
              fill={active ? "#0E0B08" : "rgba(232,217,184,0.78)"}
              style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace" }}
            >
              {stage}
            </text>
          </g>
        );
      })}

      {/* Desktop ink labels outside the ring, each with a hairline leader */}
      {!mobile
        ? MRI_ORDERED_NODES.map((id) => {
            const pos = positions[id];
            const node = ATLAS_NODES[id];
            if (!pos) return null;
            const enc = nodeEncoding(id);
            const active = activeNodes.has(id);
            if (id === "feelings") {
              return (
                <g key={`label-${id}`}>
                  <rect x={pos.x - 34} y={node.labelY - 13} width="68" height="18" rx="9" fill="#0B1018" stroke="rgba(255,184,76,0.55)" strokeWidth="1" />
                  <text x={pos.x} y={node.labelY} textAnchor="middle" fontSize="10.5" fontWeight="700" letterSpacing="0.04em" fill="#F4E9D0">
                    Feelings
                  </text>
                </g>
              );
            }
            if (id === "the_town") {
              return (
                <g key={`label-${id}`}>
                  <line x1={pos.x} y1={pos.y + 16} x2={node.labelX} y2={node.labelY - 15} stroke="rgba(167,139,250,0.5)" strokeWidth="1" />
                  <rect x={node.labelX - 38} y={node.labelY - 13} width="76" height="19" rx="9.5" fill="#0B1018" stroke="rgba(167,139,250,0.55)" strokeWidth="1" />
                  <text x={node.labelX} y={node.labelY + 0.5} textAnchor="middle" fontSize="10.5" fontWeight="700" letterSpacing="0.04em" fill={active ? "#F4E9D0" : "rgba(232,217,184,0.78)"}>
                    The town
                  </text>
                </g>
              );
            }
            const edgeX = node.anchor === "end" ? node.labelX + 7 : node.labelX - 7;
            return (
              <g key={`label-${id}`}>
                <line x1={pos.x} y1={pos.y} x2={edgeX} y2={node.labelY - 3.5} stroke={active ? enc.color : "rgba(232,217,184,0.28)"} strokeWidth={active ? 1.2 : 0.8} strokeDasharray={active ? undefined : "2 3"} />
                <circle cx={pos.x} cy={pos.y} r={radiusDot(active)} fill={enc.color} opacity={active ? 1 : 0.55} />
                <text
                  x={node.labelX}
                  y={node.labelY}
                  textAnchor={node.anchor}
                  fontSize="11.5"
                  fontWeight={active ? 700 : 500}
                  letterSpacing="0.02em"
                  fill={active ? "#F4E9D0" : "rgba(232,217,184,0.7)"}
                  style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
                >
                  {node.title}
                </text>
              </g>
            );
          })
        : null}

      {/* Leader line from the active station to the callout, redrawn on every tick */}
      <g pointerEvents="none" aria-hidden="true" key={`leader-${activeStage}-${mobile ? "m" : "d"}`}>
        <path d={leaderD} fill="none" stroke={calloutColor} strokeWidth={mobile ? 1.4 : 1.6} strokeLinejoin="round" pathLength={1} className="ba-leader" opacity="0.9" />
        <circle cx={leader.station.x} cy={leader.station.y} r={mobile ? 3 : 4} fill={calloutColor} />
        <circle cx={anchor.x} cy={anchor.y} r={mobile ? 3.2 : 4.2} fill={calloutColor} />
      </g>
    </svg>
  );
}

/** Anatomical owl-brain atlas plate with execution ring, projected nodes, vitals core and 3D depth toggle. */
export function BrainAtlas({ data }: { data: BrainMriResponse }) {
  const uid = useId().replace(/:/g, "");
  const [depth, setDepth] = useState(false);
  const activeStage = Math.max(1, Math.min(10, Math.round(data.ring_stage)));
  const activeNodes = useMemo(() => new Set<MriNodeId>(data.active_nodes), [data.active_nodes]);
  const callout = data.callout;
  const calloutUi = synapseUi(callout.source);
  const calloutColor = /^#[0-9A-Fa-f]{6}$/.test(calloutUi.color) ? calloutUi.color : "#FFB84C";
  const stageLabel = ringStageLabel(activeStage);

  return (
    <div className="relative min-w-0 overflow-hidden rounded-2xl border border-[#E8D9B8]/12 bg-[#080C14]" data-testid="brain-atlas">
      <style>{ATLAS_CSS}</style>
      <div className="relative mx-auto w-full max-w-[640px] px-1 pt-1 [perspective:1100px]">
        <div
          className={
            depth
              ? "origin-center transition-transform duration-500 ease-out [transform:rotateX(9deg)_scale(1.015)] motion-reduce:[transform:none] motion-reduce:transition-none"
              : "origin-center transition-transform duration-500 ease-out"
          }
        >
          <div className="hidden sm:block">
            <AtlasPlate data={data} mobile={false} uid={`${uid}d`} />
          </div>
          <div className="sm:hidden">
            <AtlasPlate data={data} mobile uid={`${uid}m`} />
          </div>
        </div>
      </div>

      <div
        data-testid="mri-callout"
        aria-live="polite"
        className="relative z-10 mx-3 mb-3 mt-1 rounded-xl border bg-[#0E0B08]/95 px-3.5 py-3 shadow-[0_14px_36px_rgba(0,0,0,0.4)] sm:mx-auto sm:mt-0 sm:w-[min(560px,94%)]"
        style={{ borderColor: `${calloutColor}66` }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: calloutColor }}>
            <Icon name={calloutUi.icon} className="h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{callout.badge}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-white/60">
            <PatternLine pattern={calloutUi.lineStyle} color={calloutColor} width={18} />
            {callout.station ? callout.station : stageLabel}
          </span>
        </div>
        <p className="mt-1.5 break-words text-[13px] leading-relaxed text-hollow-parchment/90">{callout.text}</p>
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
                    ? "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-bold text-[#0E0B08]"
                    : "inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-white/12 px-1.5 font-mono text-[10px] text-white/55"
                }
                style={isActive ? { backgroundColor: calloutColor } : undefined}
              >
                {stage}
              </span>
            );
          })}
          <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.08em] text-white/55">
            {activeStage}/10 · {stageLabel}
          </span>
        </div>
      </div>

      {/* Phone legend: readable node list under the plate instead of cramped SVG labels */}
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-white/10 px-4 py-3 sm:hidden" aria-label="Brain nodes">
        {MRI_ORDERED_NODES.map((id) => {
          const node = ATLAS_NODES[id];
          const enc = nodeEncoding(id);
          const active = activeNodes.has(id);
          return (
            <li key={id} className="flex min-w-0 items-center gap-2 text-[12px]">
              <svg viewBox="-6 -6 12 12" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                <NodeGlyph symbol={id === "feelings" ? "heart" : id === "the_town" ? "ring" : enc.symbol} color={enc.color} />
              </svg>
              <span className={`truncate ${active ? "font-semibold text-hollow-parchment" : "text-white/65"}`}>{node.title}</span>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-3">
        <p className="min-w-0 flex-1 text-[11.5px] leading-snug text-white/60">
          Nodes sit on the brain slice. Inner amber arc: energy {Math.round(energyPercent(data.vitals.energy))}% · cyan arc: mood{" "}
          {Math.round(moodPercent(data.vitals.mood))}%.
        </p>
        <button
          type="button"
          onClick={() => setDepth((value) => !value)}
          aria-pressed={depth}
          data-testid="brain-depth-toggle"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-hollow-lantern/45 bg-hollow-lantern/10 px-4 text-[12px] font-semibold text-hollow-lantern transition hover:bg-hollow-lantern/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
        >
          <Icon name="ring" className="h-4 w-4" />
          3D depth: {depth ? "on" : "off"}
        </button>
      </div>
    </div>
  );
}
