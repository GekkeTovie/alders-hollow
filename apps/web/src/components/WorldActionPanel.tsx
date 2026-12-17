"use client";

import type { ArtifactKind } from "@alders-hollow/shared";
import { locationDescription, locationName, locationsById } from "@/lib/config";
import { cn } from "./Ui";

const LOCATION_ARTIFACT_KINDS: Record<string, ArtifactKind[] | null> = {
  roost: ["diary", "compass"],
  atelier: ["drawing", "code", "music_patch"],
  terminal: ["code"],
  sound_corner: ["music_patch"],
};

interface WorldActionPanelProps {
  locationId: string;
  nearby?: boolean;
  onClose: () => void;
  onOpenShrine: () => void;
  onShowArtifacts: (kinds: ArtifactKind[] | null) => void;
  onShowFeed: () => void;
  onFocusLocation: (locationId: string) => void;
  onFollowAlder: () => void;
}

export function WorldActionPanel({
  locationId,
  nearby = false,
  onClose,
  onOpenShrine,
  onShowArtifacts,
  onShowFeed,
  onFocusLocation,
  onFollowAlder,
}: WorldActionPanelProps) {
  const location = locationsById[locationId];
  if (!location) return null;

  const artifactKinds = LOCATION_ARTIFACT_KINDS[locationId] ?? null;
  const isShrine = locationId === "shrine";
  const isVending = locationId === "vending_contraption";
  const hasArtifacts = artifactKinds !== null && artifactKinds.length > 0;
  const name = locationName(locationId);
  const description = locationDescription(locationId);

  return (
    <div
      data-testid="world-object-panel"
      role="region"
      aria-label={`Object: ${name}`}
      className="panel pointer-events-auto w-full rounded-2xl border-hollow-lantern/25 p-4 shadow-[0_18px_50px_rgba(0,0,0,0.45)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">{nearby ? "Right here" : "Object in the world"}</p>
          <h3 className="mt-1 break-words font-display text-xl leading-snug text-hollow-parchment">{name}</h3>
        </div>
        <button
          type="button"
          data-testid="world-object-close"
          onClick={onClose}
          aria-label="Close object"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {description ? <p className="mt-2 break-words text-sm leading-relaxed text-white/60">{description}</p> : null}

      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.025] px-3 py-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/35">Alder can here</p>
        <ul className="mt-1.5 space-y-1">
          {location.actions.map((action) => (
            <li key={action.id} className="flex items-start justify-between gap-3 text-[12px] leading-snug text-white/65">
              <span className="flex min-w-0 items-start gap-2">
                <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-hollow-lantern/70" />
                <span className="break-words">{action.label}</span>
              </span>
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.1em] text-white/30">{action.duration_sec}s</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {isShrine ? (
          <button
            type="button"
            data-testid="world-object-primary"
            onClick={onOpenShrine}
            className="btn-primary min-h-[40px] flex-1 !px-3 !py-2 !text-xs"
          >
            Leave a note
          </button>
        ) : hasArtifacts ? (
          <button
            type="button"
            data-testid="world-object-primary"
            onClick={() => onShowArtifacts(artifactKinds)}
            className="btn-primary min-h-[40px] flex-1 !px-3 !py-2 !text-xs"
          >
            See what Alder made here
          </button>
        ) : (
          <button
            type="button"
            data-testid="world-object-primary"
            onClick={onShowFeed}
            className="btn-primary min-h-[40px] flex-1 !px-3 !py-2 !text-xs"
          >
            View in the log
          </button>
        )}
        <button
          type="button"
          data-testid="world-object-go"
          onClick={() => onFocusLocation(locationId)}
          className={cn("btn-ghost min-h-[40px] !px-3 !py-2 !text-xs")}
        >
          Go here
        </button>
        <button type="button" onClick={onFollowAlder} className="btn-ghost min-h-[40px] !px-3 !py-2 !text-xs">
          Follow Alder
        </button>
      </div>
      {isVending ? (
        <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.12em] text-hollow-lantern/70">
          Gift items via the vending contraption: always drops.
        </p>
      ) : null}
    </div>
  );
}
