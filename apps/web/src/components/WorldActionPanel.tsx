"use client";

import type { ArtifactKind } from "@alders-hollow/shared";
import { locationDescription, locationName } from "@/lib/config";
import { DEDICATED_VISITOR_PLACES, VISITOR_PLACES } from "@/lib/visitorPlaces";
import { cn } from "./Ui";
import { VisitorPlaceAction } from "./VisitorPlaceAction";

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
  onSubmitted?: () => void;
  onFocusLocation: (locationId: string) => void;
  onFollowAlder: () => void;
}

export function WorldActionPanel({
  locationId,
  nearby = false,
  onClose,
  onOpenShrine,
  onShowArtifacts,
  onSubmitted,
  onFocusLocation,
  onFollowAlder,
}: WorldActionPanelProps) {
  const name = locationName(locationId);
  const description = locationDescription(locationId);
  const artifactKinds = LOCATION_ARTIFACT_KINDS[locationId] ?? null;
  const hasArtifacts = artifactKinds !== null && artifactKinds.length > 0;
  const hasVisitorAction = Boolean(VISITOR_PLACES[locationId]);
  const dedicated = DEDICATED_VISITOR_PLACES[locationId];

  return (
    <div
      data-testid="world-object-panel"
      role="region"
      aria-label={`Place: ${name}`}
      className="panel pointer-events-auto max-h-[calc(100dvh-7.5rem)] w-full overflow-y-auto overscroll-contain rounded-2xl border-hollow-lantern/25 p-4 shadow-[0_18px_50px_rgba(0,0,0,0.45)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">{nearby ? "Right here" : "Place in the world"}</p>
          <h3 className="mt-1 break-words font-display text-xl leading-snug text-hollow-parchment">{name}</h3>
        </div>
        <button
          type="button"
          data-testid="world-object-close"
          onClick={onClose}
          aria-label="Close place panel"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {description ? <p className="mt-2 break-words text-[13px] leading-relaxed text-white/55">{description}</p> : null}

      {hasVisitorAction ? (
        <div className="mt-3">
          <VisitorPlaceAction placeId={locationId} onSubmitted={onSubmitted} />
        </div>
      ) : locationId === "shrine" ? (
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.025] p-3">
          <p className="eyebrow text-hollow-copper">Do something for Alder</p>
          <p className="mt-1 font-display text-[15px] leading-snug text-hollow-parchment">Leave a note on the altar</p>
          <p className="mt-1 text-[12px] leading-relaxed text-white/55">
            Write a thought, question or request. Alder reads it as soon as dusk falls.
          </p>
          <button
            type="button"
            data-testid="world-object-primary"
            onClick={onOpenShrine}
            className="btn-primary mt-3 min-h-[40px] w-full !px-3 !py-2 !text-xs"
          >
            Write a note for the altar
          </button>
        </div>
      ) : dedicated ? (
        <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-[11px] text-white/45">
          Visitor actions here: {dedicated}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {hasArtifacts ? (
          <button
            type="button"
            data-testid="world-object-artifacts"
            onClick={() => onShowArtifacts(artifactKinds)}
            className="btn-ghost min-h-[38px] flex-1 !px-3 !py-2 !text-[11px]"
          >
            What Alder made here
          </button>
        ) : null}
        <button
          type="button"
          data-testid="world-object-go"
          onClick={() => onFocusLocation(locationId)}
          className={cn("btn-ghost min-h-[38px] !px-3 !py-2 !text-[11px]", hasArtifacts ? "" : "flex-1")}
        >
          Go here
        </button>
        <button type="button" onClick={onFollowAlder} className="btn-ghost min-h-[38px] !px-3 !py-2 !text-[11px]">
          Follow Alder
        </button>
      </div>
    </div>
  );
}
