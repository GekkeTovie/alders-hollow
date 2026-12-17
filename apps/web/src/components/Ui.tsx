"use client";

import type { ReactNode } from "react";
import { clamp, toneClasses, type Tone } from "@/lib/format";

export const CONTAINER = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8";

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export function Badge({
  children,
  tone = "muted",
  className,
  title,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] leading-none",
        toneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Panel({
  children,
  className,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article" | "aside";
}) {
  return (
    <Tag
      className={cn(
        "rounded-2xl border border-white/10 bg-[#0c131f]/80 shadow-[0_18px_50px_rgba(0,0,0,0.28)] backdrop-blur-md",
        className,
      )}
    >
      {children}
    </Tag>
  );
}

export function PageHeader({
  eyebrow,
  title,
  lead,
  meta,
}: {
  eyebrow: string;
  title: string;
  lead?: string;
  meta?: string;
}) {
  return (
    <header className="relative overflow-hidden border-b border-white/10 pb-10 pt-10 sm:pb-14 sm:pt-14">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(255,184,76,0.10),transparent_55%),radial-gradient(ellipse_at_80%_20%,rgba(43,36,56,0.65),transparent_60%)]"
        aria-hidden="true"
      />
      <div className={cn(CONTAINER, "relative")}>
        <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div className="max-w-3xl">
            <p className="eyebrow mb-4 flex items-center gap-2.5">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" />
              {eyebrow}
            </p>
            <h1 className="text-balance font-display text-4xl leading-[1.05] tracking-[-0.02em] text-hollow-parchment sm:text-5xl lg:text-6xl">
              {title}
            </h1>
            {lead ? <p className="mt-5 max-w-2xl text-base leading-relaxed text-white/60 sm:text-lg">{lead}</p> : null}
          </div>
          {meta ? (
            <p className="shrink-0 font-mono text-[10px] uppercase tracking-[0.2em] text-white/35 md:text-right">{meta}</p>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export function SectionHeading({
  index,
  title,
  note,
  action,
}: {
  index?: string;
  title: string;
  note?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3">
      <div className="flex min-w-0 items-baseline gap-3">
        {index ? <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-hollow-lantern">{index}</span> : null}
        <h2 className="font-display text-2xl leading-tight text-hollow-parchment sm:text-[1.7rem]">{title}</h2>
        {note ? <span className="hidden font-mono text-[10px] uppercase tracking-[0.16em] text-white/35 sm:inline">{note}</span> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function Meter({
  value,
  tone = "amber",
  className,
}: {
  value: number;
  tone?: "amber" | "teal" | "rose" | "parchment";
  className?: string;
}) {
  const pct = clamp(value) * 100;
  const bar =
    tone === "teal"
      ? "bg-teal-300"
      : tone === "rose"
        ? "bg-rose-300"
        : tone === "parchment"
          ? "bg-hollow-parchment"
          : "bg-hollow-lantern";
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-white/10", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", bar)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  hint,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5" title={hint}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">{label}</p>
      <p className="mt-2 break-words font-display text-2xl leading-none tabular-nums text-hollow-parchment sm:text-4xl">{value}</p>
      {sub ? <div className="mt-2.5 text-xs leading-relaxed text-white/50">{sub}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = "Reading the Hollow…" }: { label?: string }) {
  return (
    <div
      className="flex min-h-[220px] flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-white/[0.02] px-6 py-12 text-center"
      role="status"
    >
      <span className="h-7 w-7 animate-spin rounded-full border-2 border-hollow-lantern/25 border-t-hollow-lantern" aria-hidden="true" />
      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/45">{label}</p>
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      className="flex min-h-[200px] flex-col items-center justify-center gap-4 rounded-2xl border border-rose-300/20 bg-rose-300/[0.04] px-6 py-10 text-center"
      role="alert"
    >
      <p className="max-w-md text-sm leading-relaxed text-rose-100/85">{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="btn-ghost">
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyBlock({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-6 py-8 text-center">
      <p className="font-display text-xl text-white/70">{title}</p>
      {children ? <p className="max-w-md text-sm leading-relaxed text-white/45">{children}</p> : null}
    </div>
  );
}
