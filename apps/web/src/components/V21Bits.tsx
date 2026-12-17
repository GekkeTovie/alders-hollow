"use client";

import { useState, type ReactNode } from "react";
import type { EffectModifiers, ItemAssetStatus } from "@alders-hollow/shared";
import {
  assetStatusUi,
  categoryUi,
  effectFxUi,
  sourceUi,
  type UiEncoding,
  type UiPattern,
} from "@/lib/v21Ui";
import { Icon } from "./Icon";
import { cn } from "./Ui";

/** Preview data shared by the inventory drawer, grimoire and turntable modal. */
export interface ItemPreviewModel {
  slug: string;
  name: string;
  category: string;
  description: string;
  effects: EffectModifiers;
  alchemyTags: string[];
  inventedBy: string | null;
  assetStatus: ItemAssetStatus;
  modelGlbUrl: string | null;
  photoUrl: string | null;
  meta: Array<{ label: string; value: string }>;
}

/** Same safe-asset rules as the scene registry: only v2.1 item output folders. */
export function safePhotoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("..") || /^[a-z]+:/i.test(trimmed)) return null;
  if (!trimmed.startsWith("/images/items/")) return null;
  const rest = trimmed.slice("/images/items/".length);
  return /\.(webp|png)$/i.test(rest) ? trimmed : null;
}

export function safeModelUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("..") || /^[a-z]+:/i.test(trimmed)) return null;
  if (!trimmed.startsWith("/models/items/")) return null;
  const rest = trimmed.slice("/models/items/".length);
  return /\.glb$/i.test(rest) ? trimmed : null;
}

/** Small line sample for the double-encoded legend (solid / double / dashed). */
export function PatternLine({
  pattern,
  color,
  className,
  width = 40,
}: {
  pattern: UiPattern;
  color: string;
  className?: string;
  width?: number;
}) {
  return (
    <svg viewBox="0 0 40 10" className={cn("h-2.5 shrink-0", className)} style={{ width }} aria-hidden="true">
      {pattern === "double" ? (
        <>
          <line x1="1" y1="3.2" x2="39" y2="3.2" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
          <line x1="1" y1="6.8" x2="39" y2="6.8" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
        </>
      ) : pattern === "dashed" ? (
        <line x1="1" y1="5" x2="39" y2="5" stroke={color} strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round" />
      ) : (
        <line x1="1" y1="5" x2="39" y2="5" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
      )}
    </svg>
  );
}

/** Badge with icon + label + pattern sample; color is never the only signal. */
export function EncodedBadge({
  encoding,
  label,
  className,
  compact = false,
}: {
  encoding: UiEncoding;
  label?: string;
  className?: string;
  compact?: boolean;
}) {
  const text = label ?? encoding.label;
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-[0.08em]",
        className,
      )}
      style={{ borderColor: `${encoding.color}66`, color: encoding.color, backgroundColor: `${encoding.color}14` }}
      title={text}
    >
      <Icon name={encoding.symbol} className="h-3 w-3 shrink-0" />
      {!compact ? <span className="truncate">{text}</span> : <span className="sr-only">{text}</span>}
      <PatternLine pattern={encoding.pattern} color={encoding.color} width={16} />
    </span>
  );
}

export function CategoryBadge({ category, className }: { category: string; className?: string }) {
  return <EncodedBadge encoding={categoryUi(category)} className={className} />;
}

export function SourceBadge({ source, className }: { source: string; className?: string }) {
  return <EncodedBadge encoding={sourceUi(source)} className={className} />;
}

export function AssetStatusBadge({ status, className }: { status: string; className?: string }) {
  return <EncodedBadge encoding={assetStatusUi(status)} className={className} />;
}

/** Studio photo when ready, otherwise a stylized category tile with icon + pattern. */
export function ItemThumb({
  slug,
  name,
  category,
  photoUrl,
  ready,
  className,
  iconClassName = "h-6 w-6",
}: {
  slug: string;
  name: string;
  category: string;
  photoUrl: string | null;
  ready: boolean;
  className?: string;
  iconClassName?: string;
}) {
  const ui = categoryUi(category);
  const [failed, setFailed] = useState(false);
  const safe = ready ? safePhotoUrl(photoUrl) : null;
  if (safe && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={safe}
        alt={`${name} — ${ui.label}`}
        loading="lazy"
        onError={() => setFailed(true)}
        className={cn("shrink-0 rounded-xl border bg-[#0E0B08] object-cover", className ?? "h-12 w-12")}
        style={{ borderColor: `${ui.color}66` }}
      />
    );
  }
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl border",
        ui.pattern === "dashed" ? "border-dashed" : "border-solid",
        className ?? "h-12 w-12",
      )}
      style={{ borderColor: `${ui.color}66`, backgroundColor: `${ui.color}14`, color: ui.color }}
      role="img"
      aria-label={`${name} — ${ui.label} placeholder`}
      title={`${slug} — ${ui.label}`}
    >
      <Icon name={ui.symbol} className={iconClassName} />
    </span>
  );
}

/** Active effect pill: FX icon + label + remaining time. */
export function EffectBadge({
  label,
  visualFx,
  remaining,
  className,
}: {
  label: string;
  visualFx: string | null | undefined;
  remaining?: string;
  className?: string;
}) {
  const fx = effectFxUi(visualFx);
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-medium leading-none",
        className,
      )}
      style={{ borderColor: `${fx.color}66`, backgroundColor: `${fx.color}14`, color: "#f4e9d0" }}
      title={`${label}${remaining ? ` · ${remaining}` : ""}`}
    >
      <Icon name={fx.symbol} className="h-3.5 w-3.5 shrink-0" style={{ color: fx.color }} />
      <span className="truncate">{label}</span>
      {remaining ? <span className="shrink-0 font-mono text-[9px] opacity-70">{remaining}</span> : null}
    </span>
  );
}

export function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-white/5 py-1.5 last:border-b-0">
      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40">{label}</span>
      <span className="min-w-0 break-words text-right text-[11px] text-hollow-parchment/85">{children}</span>
    </div>
  );
}
