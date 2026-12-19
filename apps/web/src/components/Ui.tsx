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
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] leading-none",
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
    <Tag className={cn("panel", className)}>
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
    <header className="relative overflow-hidden border-b border-[rgba(232,217,184,0.16)] pb-9 pt-8 sm:pb-12 sm:pt-12">
      <div className="pointer-events-none absolute inset-0 hollow-grid opacity-30" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(255,184,76,0.5)] to-transparent" aria-hidden="true" />
      <div className={cn(CONTAINER, "relative")}>
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-3xl">
            <p className="eyebrow mb-3 flex items-center gap-3">
              <span className="inline-block h-px w-6 bg-hollow-lantern/70" aria-hidden="true" />
              {eyebrow}
            </p>
            <h1 className="text-balance font-display text-4xl leading-[1.06] tracking-[-0.015em] text-hollow-parchment sm:text-5xl lg:text-[3.25rem]">
              {title}
            </h1>
            {lead ? <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[rgba(232,217,184,0.72)] sm:text-base">{lead}</p> : null}
          </div>
          {meta ? (
            <p className="shrink-0 font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.58)] md:text-right">{meta}</p>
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
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[rgba(232,217,184,0.18)] pb-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        {index ? <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-hollow-lantern">{index}</span> : null}
        <h2 className="font-display text-2xl leading-tight text-hollow-parchment sm:text-[1.65rem]">{title}</h2>
        {note ? <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-[rgba(232,217,184,0.56)]">{note}</span> : null}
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
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[rgba(232,217,184,0.12)]", className)}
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
    <div
      className="relative min-w-0 rounded-xl border border-[rgba(232,217,184,0.16)] bg-[linear-gradient(170deg,rgba(24,21,17,0.9),rgba(13,15,20,0.94))] p-4 sm:p-5"
      title={hint}
    >
      <span className="absolute left-4 top-0 h-px w-8 bg-hollow-lantern/70" aria-hidden="true" />
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[rgba(232,217,184,0.62)]">{label}</p>
      <p className="mt-2 break-words font-display text-2xl leading-none tabular-nums text-hollow-parchment sm:text-[2.1rem]">{value}</p>
      {sub ? <div className="mt-2.5 text-xs leading-relaxed text-[rgba(232,217,184,0.66)]">{sub}</div> : null}
    </div>
  );
}

/** Skeleton in de vorm van de inhoud: kop, plaat en een rij kaarten. */
export function LoadingBlock({ label = "Reading the Hollow…" }: { label?: string }) {
  return (
    <div
      className="panel min-h-[260px] px-4 py-8 sm:px-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="loading-skeleton"
    >
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="atlas-skeleton h-3 w-28" />
        <div className="atlas-skeleton h-8 w-2/3 max-w-md" />
        <div className="atlas-skeleton h-3 w-full max-w-xl" />
        <div className="atlas-skeleton h-3 w-4/5 max-w-lg" />
        <div className="grid gap-3 pt-3 sm:grid-cols-3">
          <div className="atlas-skeleton h-24" />
          <div className="atlas-skeleton h-24" />
          <div className="atlas-skeleton h-24" />
        </div>
        <p className="pt-1 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.6)]">{label}</p>
      </div>
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      className="panel flex min-h-[200px] flex-col items-center justify-center gap-4 px-6 py-10 text-center"
      role="alert"
      style={{ borderColor: "rgba(255,184,76,0.38)" }}
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-hollow-lantern/50 font-display text-xl text-hollow-lantern" aria-hidden="true">
        !
      </span>
      <p className="max-w-md text-sm leading-relaxed text-hollow-parchment/90">{message}</p>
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
    <div className="atlas-hatch flex min-h-[150px] flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[rgba(232,217,184,0.24)] bg-[rgba(232,217,184,0.02)] px-6 py-8 text-center">
      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[rgba(232,217,184,0.28)] font-display text-lg text-hollow-lantern" aria-hidden="true">
        ◇
      </span>
      <p className="font-display text-xl text-hollow-parchment/90">{title}</p>
      {children ? <p className="max-w-md text-sm leading-relaxed text-[rgba(232,217,184,0.68)]">{children}</p> : null}
    </div>
  );
}
