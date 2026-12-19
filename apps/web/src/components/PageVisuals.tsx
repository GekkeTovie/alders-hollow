"use client";

import type { ReactNode } from "react";
import { cn } from "./Ui";

/** Shared field-atlas masthead: editorial copy on the left, one live plate on the right. */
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
    <header className="relative overflow-hidden border-b border-[rgba(232,217,184,0.18)]">
      <div className="pointer-events-none absolute inset-0 hollow-grid opacity-30" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px"
        style={{ background: `linear-gradient(90deg, transparent, ${accent}88, transparent)` }}
        aria-hidden="true"
      />
      <div className="relative mx-auto grid w-full max-w-7xl min-w-0 gap-7 px-4 pb-8 pt-7 sm:px-6 sm:pb-10 sm:pt-10 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)] lg:items-center lg:gap-12 lg:px-8">
        <div className="min-w-0">
          <p className="flex items-center gap-3 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-hollow-lantern">
            <span className="inline-block h-px w-6 bg-hollow-lantern/70" aria-hidden="true" />
            {eyebrow}
          </p>
          <h1 className="mt-3 text-balance font-display text-4xl leading-[1.05] tracking-[-0.015em] text-hollow-parchment sm:text-5xl lg:text-[3.35rem]">
            {title}
          </h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[rgba(232,217,184,0.74)] sm:text-base">{lead}</p>
          {meta ? (
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.62)]">
              {meta}
            </div>
          ) : null}
        </div>
        <div className="min-w-0">{visual}</div>
      </div>
    </header>
  );
}

/** Small live status pill with a breathing dot. */
export function LivePill({ label, color = "#FFB84C", pulse = true }: { label: string; color?: string; pulse?: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.08em]"
      style={{ borderColor: `${color}55`, backgroundColor: `${color}12`, color }}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", pulse && "hollow-blink")} style={{ backgroundColor: color }} aria-hidden="true" />
      {label}
    </span>
  );
}

function VisualFrame({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div className={cn("panel relative overflow-hidden p-4 sm:p-5", className)}>
      <div className="pointer-events-none absolute inset-0 hollow-grid opacity-25" aria-hidden="true" />
      {label ? (
        <p className="relative mb-3 font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.62)]">{label}</p>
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
                className="hollow-bar block w-full rounded-t-[2px]"
                style={{
                  height: `${height}%`,
                  backgroundColor: value === 0 ? "rgba(232,217,184,0.16)" : color,
                  opacity: value === 0 ? 1 : 0.6 + (value / max) * 0.4,
                  animationDelay: `${index * 22}ms`,
                }}
              />
            </span>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.08em] text-[rgba(232,217,184,0.58)]">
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

/** Blueprint slip with a turning gear for the Wants page. Geen nep-laadbalken. */
export function WantsBlueprintVisual({ pending = 0, slots = 0 }: { pending?: number; slots?: number }) {
  return (
    <VisualFrame label="Maker's desk · request slip">
      <div className="flex items-center gap-4">
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-hollow-lantern/30 bg-[#0E0B08]">
          <svg viewBox="0 0 80 80" className="h-20 w-20" aria-hidden="true">
            <circle cx="40" cy="40" r="26" fill="none" stroke="rgba(255,184,76,0.3)" strokeDasharray="4 5" className="hollow-spin-slow" />
            <g className="hollow-spin-slow" style={{ animationDuration: "32s" }}>
              <path d="M40 20l4 6 7-1 1 7 6 4-4 6 4 6-6 4-1 7-7-1-4 6-4-6-7 1-1-7-6-4 4-6-4-6 6-4 1-7 7 1z" fill="rgba(255,184,76,0.12)" stroke="#FFB84C" strokeWidth="1.4" />
              <circle cx="40" cy="40" r="7" fill="#0E0B08" stroke="#FFB84C" strokeWidth="1.6" />
            </g>
            <circle cx="40" cy="40" r="3" fill="#FFB84C" />
          </svg>
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="rounded-lg border border-[rgba(232,217,184,0.18)] bg-[rgba(232,217,184,0.03)] px-3 py-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.62)]">Waiting for the Maker</p>
            <p className="mt-0.5 font-display text-2xl text-hollow-parchment">{pending}</p>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[rgba(232,217,184,0.64)]">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
            {slots} open slot{slots === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      <div className="mt-4 space-y-1.5" aria-hidden="true">
        {[100, 82, 64].map((width) => (
          <div key={width} className="h-px bg-[rgba(232,217,184,0.18)]" style={{ width: `${width}%` }} />
        ))}
      </div>
      <p className="mt-2.5 text-[11px] leading-relaxed text-[rgba(232,217,184,0.58)]">
        A request becomes a note on the board and waits for Merlijn&apos;s answer.
      </p>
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
            className="hollow-float relative flex h-24 flex-col justify-between rounded-md border border-[rgba(232,217,184,0.2)] bg-[#0E0B08] p-2 shadow-[0_10px_24px_rgba(0,0,0,0.35)] sm:h-28"
            style={{ animationDelay: `${frame * 0.7}s`, rotate: `${(frame - 1) * 2.2}deg` }}
          >
            <span className="absolute left-1/2 top-1.5 h-2 w-2 -translate-x-1/2 rounded-full bg-hollow-lantern/85" aria-hidden="true" />
            <svg viewBox="0 0 80 54" className="mt-2 h-full w-full" aria-hidden="true">
              {frame === 0 ? (
                <>
                  <path d="M8 44 C 22 18, 38 40, 52 22 C 60 12, 68 20, 74 12" fill="none" stroke="#FFB84C" strokeWidth="1.6" strokeLinecap="round" className="hollow-draw" />
                  <circle cx="52" cy="22" r="3" fill="#FFB84C" />
                </>
              ) : frame === 1 ? (
                <>
                  <circle cx="40" cy="26" r="13" fill="none" stroke="#C1762F" strokeWidth="1.4" strokeDasharray="3 4" />
                  <path d="M40 13v26M27 26h26" stroke="rgba(232,217,184,0.35)" strokeWidth="1" />
                  <circle cx="40" cy="26" r="4" fill="#FFB84C" />
                </>
              ) : (
                <>
                  <path d="M12 42 L 28 26 L 40 36 L 54 16 L 70 42 Z" fill="rgba(193,118,47,0.16)" stroke="#C1762F" strokeWidth="1.4" strokeLinejoin="round" />
                  <circle cx="58" cy="14" r="3.5" fill="#FFB84C" />
                </>
              )}
            </svg>
            <span className="h-1 w-8 rounded-full bg-[rgba(232,217,184,0.2)]" aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] uppercase tracking-[0.08em] text-[rgba(232,217,184,0.66)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" />
          {open} open
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" aria-hidden="true" />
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
            <span className="text-lg text-[rgba(232,217,184,0.5)]">/{total}</span>
          </p>
          <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.62)]">endpoints answering</p>
        </div>
        <LivePill label={healthy ? "all systems live" : "partial signal"} color={healthy ? "#FFB84C" : "#E38B5A"} />
      </div>
      <svg viewBox="0 0 320 70" className="mt-3 h-16 w-full" role="img" aria-label="Live API signal trace">
        <defs>
          <linearGradient id="admin-scope" x1="0" x2="1">
            <stop offset="0%" stopColor="#FFB84C" stopOpacity="0.25" />
            <stop offset="50%" stopColor="#FFB84C" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#C1762F" stopOpacity="0.9" />
          </linearGradient>
        </defs>
        <path d="M0 36 H 320" stroke="rgba(232,217,184,0.12)" strokeDasharray="3 5" />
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
        <g fontFamily="ui-monospace, monospace" fontSize="8.5" fill="rgba(244,233,208,0.86)">
          <rect x="8" y="52" width="82" height="44" rx="7" fill="rgba(232,217,184,0.05)" stroke="rgba(232,217,184,0.42)" strokeWidth="1.2" />
          <text x="49" y="70" textAnchor="middle">Browser</text>
          <text x="49" y="84" textAnchor="middle" fill="rgba(232,217,184,0.58)">Next.js UI</text>
          <rect x="138" y="44" width="88" height="60" rx="7" fill="rgba(255,184,76,0.1)" stroke="#FFB84C" strokeWidth="1.2" />
          <text x="182" y="68" textAnchor="middle">Fastify API</text>
          <text x="182" y="82" textAnchor="middle" fill="rgba(232,217,184,0.58)">/api/v1</text>
          <rect x="268" y="12" width="84" height="44" rx="7" fill="rgba(193,118,47,0.1)" stroke="#C1762F" strokeWidth="1.2" />
          <text x="310" y="30" textAnchor="middle">SQLite WAL</text>
          <text x="310" y="44" textAnchor="middle" fill="rgba(232,217,184,0.58)">world state</text>
          <rect x="268" y="94" width="84" height="44" rx="7" fill="rgba(56,189,248,0.08)" stroke="#38BDF8" strokeWidth="1.2" />
          <text x="310" y="112" textAnchor="middle">Local LLM</text>
          <text x="310" y="126" textAnchor="middle" fill="rgba(232,217,184,0.58)">event-driven</text>
        </g>
        <path d="M90 74 H 136" stroke="#FFB84C" strokeWidth="1.4" markerEnd="url(#api-arrow)" className="brain-flow" />
        <path d="M226 64 C 250 64, 250 34, 266 34" fill="none" stroke="#C1762F" strokeWidth="1.4" markerEnd="url(#api-arrow)" className="brain-flow" />
        <path d="M226 86 C 250 86, 250 116, 266 116" fill="none" stroke="#38BDF8" strokeWidth="1.4" markerEnd="url(#api-arrow)" className="brain-flow" />
        <circle cx="112" cy="74" r="3" fill="#FFB84C" />
        <circle cx="248" cy="50" r="3" fill="#C1762F" />
        <circle cx="248" cy="100" r="3" fill="#38BDF8" />
      </svg>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {["hello", "state", "speech", "brain_mri_tick", "inventory_updated"].map((event) => (
          <span
            key={event}
            className="rounded-md border border-[rgba(232,217,184,0.16)] bg-[rgba(232,217,184,0.03)] px-2 py-0.5 font-mono text-[11px] text-[rgba(232,217,184,0.7)]"
          >
            {event}
          </span>
        ))}
      </div>
    </VisualFrame>
  );
}
