import { z } from "zod";
import { VisitorIdSchema } from "./api-schemas.js";
import type { ApiEnvelope, HandName } from "./types.js";

/** Alder's notebook and fixed places for movable props, all stored on world_props_state. */
export const NOTEBOOK_ID = "notebook:alder";
export const NOTEBOOK_POSITION = { x: 0, z: -29.4 };
export const MOVED_COOLDOWN_MS = 10_000;
export const MOVED_HOME_TOLERANCE = 0.05;
export const NOTEBOOK_NOTE_MAX = 60;

export const MOVED_PLACE_SLUGS = ["brass_cup", "paper_lantern", "spare_hat"] as const;
export const MovedPlaceSlugSchema = z.enum(MOVED_PLACE_SLUGS);
export type MovedPlaceSlug = z.infer<typeof MovedPlaceSlugSchema>;

export const MovedFixedPlaceSchema = z
  .object({
    prop_id: z.string().trim().regex(/^(item|hat):[a-z0-9_:-]{2,48}$/, "use a movable prop id"),
    slug: MovedPlaceSlugSchema,
    label: z.string().trim().min(1).max(60),
    home_x: z.number().finite().min(-500).max(500),
    home_z: z.number().finite().min(-500).max(500),
  })
  .strict();
export type MovedFixedPlace = z.infer<typeof MovedFixedPlaceSchema>;

/** Fixed places for the movable props; Alder notices when one leaves or returns to its place. */
export const MOVED_FIXED_PLACES: MovedFixedPlace[] = z
  .array(MovedFixedPlaceSchema)
  .length(3)
  .superRefine((places, ctx) => {
    const ids = new Set<string>();
    const slugs = new Set<string>();
    places.forEach((place, index) => {
      if (ids.has(place.prop_id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "prop_id"], message: "duplicate fixed prop id" });
      }
      ids.add(place.prop_id);
      if (slugs.has(place.slug)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "slug"], message: "duplicate fixed place slug" });
      }
      slugs.add(place.slug);
    });
  })
  .parse([
    { prop_id: "item:brass_cup", slug: "brass_cup", label: "Small brass cup", home_x: 4.5, home_z: -27 },
    { prop_id: "item:paper_lantern", slug: "paper_lantern", label: "Paper lantern", home_x: -4.5, home_z: -27 },
    { prop_id: "hat:spare", slug: "spare_hat", label: "Spare brimmed hat", home_x: 4.5, home_z: -31 },
  ]);

export const MovedObserveInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
  })
  .strict();
export type MovedObserveInput = z.infer<typeof MovedObserveInputSchema>;

export type MovedNoteKind = "moved" | "returned";
export type MovedPlaceStatus = "home" | "moved" | "carried" | "worn";

export interface MovedNote {
  id: string;
  kind: MovedNoteKind;
  prop_id: string;
  label: string;
  x: number;
  z: number;
  home_x: number;
  home_z: number;
  text: string;
  created_at: string;
  created_by: string;
}

export interface NotebookTrack {
  x: number;
  z: number;
  displaced: boolean;
  last_note_kind: MovedNoteKind | null;
  last_noted_at: string | null;
  last_noted_ms: number;
  note_count: number;
  pending_kind: MovedNoteKind | null;
}

export interface MovedPlaceView {
  prop_id: string;
  slug: MovedPlaceSlug;
  label: string;
  home_x: number;
  home_z: number;
  x: number;
  z: number;
  held_by: string | null;
  hand: HandName | null;
  worn_by: "alder" | null;
  status: MovedPlaceStatus;
  displaced: boolean;
  last_note_kind: MovedNoteKind | null;
  note_count: number;
}

export interface NotebookView {
  prop_id: string;
  label: string;
  x: number;
  z: number;
  cooldown_ms: number;
  notes: MovedNote[];
  places: MovedPlaceView[];
  counts: {
    moved: number;
    home: number;
    carried: number;
    worn: number;
    notes: number;
    max_notes: number;
  };
}

export interface NotebookResponse extends ApiEnvelope {
  notebook: NotebookView;
}

export interface NotebookObserveResponse extends ApiEnvelope {
  observed: number;
  changed: boolean;
  note: MovedNote | null;
  notebook: NotebookView;
}

export function getMovedFixedPlace(propId: string): MovedFixedPlace | null {
  return MOVED_FIXED_PLACES.find((place) => place.prop_id === propId) ?? null;
}

export function formatMovedCoords(x: number, z: number): string {
  const round = (value: number): string => {
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  return `(${round(x)}, ${round(z)})`;
}

export function movedNoteText(
  kind: MovedNoteKind,
  label: string,
  x: number,
  z: number,
  homeX: number,
  homeZ: number,
): string {
  if (kind === "returned") {
    return `${label} is back in its fixed place at ${formatMovedCoords(homeX, homeZ)}.`;
  }
  return `${label} is no longer in its fixed place ${formatMovedCoords(homeX, homeZ)}. It now stands at ${formatMovedCoords(x, z)}.`;
}
