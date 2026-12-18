"use client";

import type { ReactNode } from "react";
import { cn } from "./Ui";

/** Shared hero for the non-first-person pages: editorial copy on the left, a live visual on the right. */
export function ObservatoryHero({
  eyebrow,
  title,
  lead,
  meta,
  visual,
  accent = "#FFB84C",
}: {
  eyebrow: string;
  title: string;
  lead: string;
  meta?: ReactNode;
  visual: ReactNode;
  accent?: string;
}) {
  return (
    <header className="relative overflow-hidden border-b border-white/10">
      <div className="pointer-events-none absolute inset-0 hollow-grid opacity-40" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -left-24 -top-32 h-80 w-80 rounded-full blur-3xl"
        style={{ background: `radial-gradient(circle, ${accent}22, transparent 68%)` }}
        aria-hidden="true"
      />
      <div className="pointer-events-none absolute right-[-8%] top-[-30%] h-[420px] w-[420px] rounded-full bg-[#2B2438]/60 blur-3xl" aria-hidden="true" />
      <div className="relative mx-auto grid w-full max-w-7xl min-w-0 gap-8 px-4 pb-9 pt-8 sm:px-6 sm:pb-11 sm:pt-11 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-center lg:gap-12 lg:px-8">
        <div className="min-w-0 hollow-reveal">
          <p className="flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.2em] text-hollow-lantern">
            <span className="relative inline-flex h-2 w-2" aria-hidden="true">
              <span className="absolute inset-0 rounded-full bg-hollow-lantern/60 hollow-signal" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-hollow-lantern" />
            </span>
            {eyebrow}
          </p>
          <h1 className="mt-3 text-balance font-display text-4xl leading-[1.04] tracking-[-0.02em] text-hollow-parchment sm:text-5xl lg:text-[3.4rem]">
            {title}
          </h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-white/60 sm:text-base">{lead}</p>
          {meta ? (
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/40">
              {meta}
            </div>
          ) : null}
        </div>
        <div className="min-w-0 hollow-reveal hollow-reveal-delay-1">{visual}</div>
      </div>
    </header>
  );
}

/** Small live status pill with a breathing dot. */
export function LivePill({ label, color = "#FFB84C", pulse = true }: { label: string; color?: string; pulse?: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em]"
      style={{ borderColor: `${color}55`, backgroundColor: `${color}12`, color }}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", pulse && "hollow-blink")} style={{ backgroundColor: color }} aria-hidden="true" />
      {label}
    </span>
  );
}

function VisualFrame({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div className={cn("hollow-card relative overflow-hidden rounded-2xl p-4 sm:p-5", className)}>
      <div className="pointer-events-none absolute inset-0 hollow-grid opacity-30" aria-hidden="true" />
      {label ? (
        <p className="relative mb-3 font-mono text-[9px] uppercase tracking-[0.18em] text-white/35">{label}</p>
      ) : null}
      <div className="relative">{children}</div>
    </div>
  );
}

/** 30-day recall garden: one bar per day, tallest bars are recent recalls. */
export function MemoryGardenVisual({ bars, colors }: { bars?: number[]; colors?: string[] }) {
  const values = bars && bars.length === 30 ? bars : [0, 0, 1, 0, 2, 0, 0, 1, 0, 3, 0, 1, 0, 0, 2, 0, 1, 0, 4, 0, 1, 0, 0, 2, 0, 1, 0, 3, 1, 2];
  const palette = colors && colors.length > 0 ? colors : ["#FFB84C", "#38BDF8", "#A78BFA", "#C88A3B", "#7C8FA6"];
  const max = Math.max(1, ...values);
  return (
    <VisualFrame label="Recall garden · 30 days">
      <div className="flex h-28 items-end gap-[3px] sm:h-32" role="img" aria-label="Thirty-day recall activity">
        {values.map((value, index) => {
          const height = value === 0 ? 8 : 18 + Math.sqrt(value / max) * 82;
          const color = palette[index % palette.length];
          return (
            <span key={index} className="relative flex h-full flex-1 items-end">
              <span
                className="hollow-bar block w-full rounded-t-[3px]"
                style={{
                  height: `${height}%`,
                  backgroundColor: value === 0 ? "rgba(124,143,166,0.22)" : color,
                  opacity: value === 0 ? 1 : 0.55 + (value / max) * 0.45,
                  animationDelay: `${index * 22}ms`,
                }}
              />
            </span>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">
        <span>30 days ago</span>
        <span className="flex items-center gap-2">
          {palette.map((color) => (
            <span key={color} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
          ))}
          five partitions
        </span>
        <span>today</span>
      </div>
    </VisualFrame>
  );
}

/** Blueprint slip with a turning gear for the Wants page. */
export function WantsBlueprintVisual({ pending = 0, slots = 0 }: { pending?: number; slots?: number }) {
  return (
    <VisualFrame label="Maker's desk · request slip">
      <div className="flex items-center gap-4">
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-hollow-lantern/25 bg-[#0E131F]">
          <svg viewBox="0 0 80 80" className="h-20 w-20" aria-hidden="true">
            <circle cx="40" cy="40" r="26" fill="none" stroke="rgba(255,184,76,0.25)" strokeDasharray="4 5" className="hollow-spin-slow" />
            <g className="hollow-spin-slow" style={{ animationDuration: "26s" }}>
              <path d="M40 20l4 6 7-1 1 7 6 4-4 6 4 6-6 4-1 7-7-1-4 6-4-6-7 1-1-7-6-4 4-6-4-6 6-4 1-7 7 1z" fill="rgba(255,184,76,0.12)" stroke="#FFB84C" strokeWidth="1.4" />
              <circle cx="40" cy="40" r="7" fill="#0E131F" stroke="#FFB84C" strokeWidth="1.6" />
            </g>
            <circle cx="40" cy="40" r="3" fill="#FFB84C" className="hollow-signal" />
          </svg>
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Waiting for the Maker</p>
            <p className="mt-0.5 font-display text-2xl text-hollow-parchment">{pending}</p>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.1em] text-white/45">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" aria-hidden="true" />
            {slots} open slot{slots === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      <div className="mt-4 space-y-1.5">
        {[0, 1, 2].map((line) => (
          <div key={line} className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
            <span
              className="hollow-shimmer absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-hollow-lantern/50 to-transparent"
              style={{ animationDelay: `${line * 0.35}s` }}
            />
          </div>
        ))}
      </div>
    </VisualFrame>
  );
}

/** Pinned frames on a noticeboard for the Bounties page. */
export function BountyBoardVisual({ open = 0, entries = 0 }: { open?: number; entries?: number }) {
  return (
    <VisualFrame label="Visitor noticeboard">
      <div className="grid grid-cols-3 gap-2.5">
        {[0, 1, 2].map((frame) => (
          <div
            key={frame}
            className="hollow-float relative flex h-24 flex-col justify-between rounded-lg border border-white/12 bg-[#0E131F] p-2 shadow-[0_10px_24px_rgba(0,0,0,0.35)] sm:h-28"
            style={{ animationDelay: `${frame * 0.7}s`, rotate: `${(frame - 1) * 2.2}deg` }}
          >
            <span className="absolute left-1/2 top-1.5 h-2 w-2 -translate-x-1/2 rounded-full bg-hollow-lantern/80 shadow-[0_0_8px_rgba(255,184,76,0.6)]" aria-hidden="true" />
            <svg viewBox="0 0 80 54" className="mt-2 h-full w-full" aria-hidden="true">
              {frame === 0 ? (
                <>
                  <path d="M8 44 C 22 18, 38 40, 52 22 C 60 12, 68 20, 74 12" fill="none" stroke="#FFB84C" strokeWidth="1.6" strokeLinecap="round" className="hollow-draw" />
                  <circle cx="52" cy="22" r="3" fill="#FFB84C" className="hollow-signal" />
                </>
              ) : frame === 1 ? (
                <>
                  <circle cx="40" cy="26" r="13" fill="none" stroke="#38BDF8" strokeWidth="1.4" strokeDasharray="3 4" />
                  <path d="M40 13v26M27 26h26" stroke="rgba(232,217,184,0.35)" strokeWidth="1" />
                  <circle cx="40" cy="26" r="4" fill="#38BDF8" className="hollow-blink" />
                </>
              ) : (
                <>
                  <path d="M12 42 L 28 26 L 40 36 L 54 16 L 70 42 Z" fill="rgba(167,139,250,0.16)" stroke="#A78BFA" strokeWidth="1.4" strokeLinejoin="round" />
                  <circle cx="58" cy="14" r="4" fill="#FFB84C" className="hollow-float" />
                </>
              )}
            </svg>
            <span className="h-1 w-8 rounded-full bg-white/15" aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] uppercase tracking-[0.1em] text-white/45">
        <span className="text-hollow-parchment">{open} open</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" aria-hidden="true" />
          {entries} approved entr{entries === 1 ? "y" : "ies"}
        </span>
      </div>
    </VisualFrame>
  );
}

/** Oscilloscope-style live telemetry for the Admin page. */
export function AdminScopeVisual({ okCount, total }: { okCount: number; total: number }) {
  const healthy = total > 0 && okCount === total;
  return (
    <VisualFrame label="Live telemetry">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-display text-3xl text-hollow-parchment">
            {okCount}
            <span className="text-lg text-white/35">/{total}</span>
          </p>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">endpoints answering</p>
        </div>
        <LivePill label={healthy ? "all systems live" : "partial signal"} color={healthy ? "#38BDF8" : "#FFB84C"} />
      </div>
      <svg viewBox="0 0 320 70" className="mt-3 h-16 w-full" role="img" aria-label="Live API signal trace">
        <defs>
          <linearGradient id="admin-scope" x1="0" x2="1">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.1" />
            <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#FFB84C" stopOpacity="0.9" />
          </linearGradient>
        </defs>
        <path d="M0 36 H 320" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 5" />
        <path
          d="M0 38 L 26 38 L 34 20 L 42 52 L 50 30 L 58 38 L 92 38 L 100 14 L 108 58 L 116 28 L 124 38 L 160 38 L 168 24 L 176 48 L 184 32 L 192 38 L 228 38 L 236 16 L 244 54 L 252 30 L 260 38 L 320 38"
          fill="none"
          stroke="url(#admin-scope)"
          strokeWidth="1.8"
          strokeLinejoin="round"
          className="hollow-draw"
        />
        <circle cx="300" cy="38" r="3" fill="#FFB84C" className="hollow-blink" />
      </svg>
    </VisualFrame>
  );
}

/** Request flow diagram for the Developers page. */
export function ApiFlowVisual() {
  return (
    <VisualFrame label="Request path">
      <svg viewBox="0 0 360 150" className="h-auto w-full" role="img" aria-label="Browser to API server to SQLite and local model">
        <defs>
          <marker id="api-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 Z" fill="#FFB84C" />
          </marker>
        </defs>
        <g fontFamily="ui-monospace, monospace" fontSize="8" fill="rgba(232,217,184,0.75)">
          <rect x="8" y="52" width="82" height="44" rx="10" fill="rgba(56,189,248,0.1)" stroke="#38BDF8" strokeWidth="1.2" />
          <text x="49" y="70" textAnchor="middle">Browser</text>
          <text x="49" y="84" textAnchor="middle" fill="rgba(255,255,255,0.4)">Next.js UI</text>
          <rect x="138" y="44" width="88" height="60" rx="10" fill="rgba(255,184,76,0.1)" stroke="#FFB84C" strokeWidth="1.2" />
          <text x="182" y="68" textAnchor="middle">Fastify API</text>
          <text x="182" y="82" textAnchor="middle" fill="rgba(255,255,255,0.4)">/api/v1</text>
          <rect x="272" y="12" width="80" height="44" rx="10" fill="rgba(167,139,250,0.1)" stroke="#A78BFA" strokeWidth="1.2" />
          <text x="312" y="30" textAnchor="middle">SQLite WAL</text>
          <text x="312" y="44" textAnchor="middle" fill="rgba(255,255,255,0.4)">world state</text>
          <rect x="272" y="94" width="80" height="44" rx="10" fill="rgba(56,189,248,0.1)" stroke="#38BDF8" strokeWidth="1.2" />
          <text x="312" y="112" textAnchor="middle">Local LLM</text>
          <text x="312" y="126" textAnchor="middle" fill="rgba(255,255,255,0.4)">event-driven</text>
        </g>
        <path d="M90 74 H 136" stroke="#FFB84C" strokeWidth="1.4" markerEnd="url(#api-arrow)" className="brain-flow" />
        <path d="M226 64 C 250 64, 250 34, 270 34" fill="none" stroke="#A78BFA" strokeWidth="1.4" markerEnd="url(#api-arrow)" className="brain-flow" />
        <path d="M226 86 C 250 86, 250 116, 270 116" fill="none" stroke="#38BDF8" strokeWidth="1.4" markerEnd="url(#api-arrow)" className="brain-flow" />
        <circle cx="112" cy="74" r="3" fill="#FFB84C" className="hollow-signal" />
        <circle cx="250" cy="48" r="3" fill="#A78BFA" className="hollow-signal" />
        <circle cx="250" cy="102" r="3" fill="#38BDF8" className="hollow-signal" />
      </svg>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {["hello", "state", "speech", "brain_mri_tick", "inventory_tick"].map((event, index) => (
          <span
            key={event}
            className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[9px] text-white/55 hollow-reveal"
            style={{ animationDelay: `${index * 90}ms` }}
          >
            {event}
          </span>
        ))}
      </div>
    </VisualFrame>
  );
}
