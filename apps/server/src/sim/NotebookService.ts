import { randomUUID } from "node:crypto";
import {
  MOVED_COOLDOWN_MS,
  MOVED_FIXED_PLACES,
  MOVED_HOME_TOLERANCE,
  NOTEBOOK_ID,
  NOTEBOOK_NOTE_MAX,
  NOTEBOOK_POSITION,
  getMovedFixedPlace,
  movedNoteText,
  type MovedFixedPlace,
  type MovedNote,
  type MovedNoteKind,
  type MovedPlaceView,
  type MovedPlaceStatus,
  type NotebookTrack,
  type NotebookView,
  type WorldPropRecord,
} from "@alders-hollow/shared";
import type { NotebookStoredState, WorldPropsState } from "./WorldPropsState";

export type NotebookError = "not_found" | "locked_zone" | "unavailable";

type Failure = { ok: false; error: NotebookError; message: string };

export type NotebookViewResult = { ok: true; prop: WorldPropRecord; notebook: NotebookView } | Failure;
export type NotebookObserveResult =
  | {
      ok: true;
      prop: WorldPropRecord;
      observed: number;
      changed: boolean;
      note: MovedNote | null;
      notebook: NotebookView;
    }
  | Failure;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function cleanNotes(raw: unknown): MovedNote[] {
  if (!Array.isArray(raw)) return [];
  const out: MovedNote[] = [];
  for (const entry of raw.slice(-NOTEBOOK_NOTE_MAX)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = cleanText(item.id, 64);
    const kind: MovedNoteKind | null = item.kind === "moved" || item.kind === "returned" ? item.kind : null;
    const propId = cleanText(item.prop_id, 48);
    const place = getMovedFixedPlace(propId);
    const label = cleanText(item.label, 60) || place?.label || propId;
    const x = Number(item.x);
    const z = Number(item.z);
    const homeX = Number(item.home_x);
    const homeZ = Number(item.home_z);
    const text = cleanText(item.text, 240);
    const createdAt = cleanText(item.created_at, 40);
    const createdBy = cleanText(item.created_by, 40) || "visitor";
    if (!id || !kind || !propId || !place || !label || !text || !createdAt) continue;
    if (![x, z, homeX, homeZ].every(Number.isFinite)) continue;
    out.push({
      id,
      kind,
      prop_id: propId,
      label,
      x: round3(x),
      z: round3(z),
      home_x: round3(homeX),
      home_z: round3(homeZ),
      text,
      created_at: createdAt,
      created_by: createdBy,
    });
  }
  return out;
}

function cleanTracks(raw: unknown): Record<string, NotebookTrack> {
  const out: Record<string, NotebookTrack> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const place of MOVED_FIXED_PLACES) {
    const entry = (raw as Record<string, unknown>)[place.prop_id];
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const x = Number(item.x);
    const z = Number(item.z);
    const lastNotedMs = Number(item.last_noted_ms);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    out[place.prop_id] = {
      x: round3(x),
      z: round3(z),
      displaced: item.displaced === true,
      last_note_kind: item.last_note_kind === "moved" || item.last_note_kind === "returned" ? item.last_note_kind : null,
      last_noted_at:
        item.last_noted_at === null || item.last_noted_at === undefined ? null : cleanText(item.last_noted_at, 40) || null,
      last_noted_ms: Number.isFinite(lastNotedMs) && lastNotedMs > 0 ? Math.floor(lastNotedMs) : 0,
      note_count: Math.max(0, Math.min(9999, Math.floor(Number(item.note_count) || 0))),
      pending_kind: item.pending_kind === "moved" || item.pending_kind === "returned" ? item.pending_kind : null,
    };
  }
  return out;
}

function fixedHome(prop: WorldPropRecord, place: MovedFixedPlace): { x: number; z: number } {
  const raw = prop.state ?? {};
  const x = Number(raw.home_x);
  const z = Number(raw.home_z);
  return {
    x: Number.isFinite(x) ? x : place.home_x,
    z: Number.isFinite(z) ? z : place.home_z,
  };
}

/**
 * Moved-spot slice: reads fixed places from world_props_state, notices when a movable prop
 * leaves or returns to its place, and stores at most one note per move with a short cooldown.
 */
export class NotebookService {
  private readonly props: WorldPropsState;
  private readonly nowMs: () => number;

  constructor(props: WorldPropsState, opts: { nowMs?: () => number } = {}) {
    this.props = props;
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  private now(): number {
    const raw = this.nowMs();
    return Number.isFinite(raw) ? raw : Date.now();
  }

  private requireNotebook(): { ok: true; prop: WorldPropRecord; state: NotebookStoredState } | Failure {
    const prop = this.props.get(NOTEBOOK_ID);
    if (!prop || prop.kind !== "notebook") {
      return { ok: false, error: "not_found", message: "Alder's notebook is not available." };
    }
    if (prop.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const raw = prop.state ?? {};
    const x = Number(raw.x);
    const z = Number(raw.z);
    return {
      ok: true,
      prop,
      state: {
        x: Number.isFinite(x) ? x : NOTEBOOK_POSITION.x,
        z: Number.isFinite(z) ? z : NOTEBOOK_POSITION.z,
        notes: cleanNotes(raw.notes),
        tracks: cleanTracks(raw.tracks),
      },
    };
  }

  private buildView(prop: WorldPropRecord): NotebookView {
    const raw = prop.state ?? {};
    const x = Number(raw.x);
    const z = Number(raw.z);
    const notes = cleanNotes(raw.notes);
    const tracks = cleanTracks(raw.tracks);
    const places: MovedPlaceView[] = MOVED_FIXED_PLACES.map((place) => {
      const worldProp = this.props.get(place.prop_id);
      const movable = worldProp ? this.props.movableState(worldProp) : null;
      const home = worldProp ? fixedHome(worldProp, place) : { x: place.home_x, z: place.home_z };
      const track = tracks[place.prop_id] ?? null;
      const stateX = movable?.x ?? home.x;
      const stateZ = movable?.z ?? home.z;
      const heldBy = movable?.held_by ?? null;
      const hand = movable?.hand ?? null;
      const wornBy = movable?.worn_by ?? null;
      const displaced =
        !heldBy && !wornBy ? Math.hypot(stateX - home.x, stateZ - home.z) > MOVED_HOME_TOLERANCE : false;
      let status: MovedPlaceStatus = "home";
      if (wornBy) status = "worn";
      else if (heldBy) status = "carried";
      else if (displaced) status = "moved";
      return {
        prop_id: place.prop_id,
        slug: place.slug,
        label: place.label,
        home_x: home.x,
        home_z: home.z,
        x: round3(stateX),
        z: round3(stateZ),
        held_by: heldBy,
        hand,
        worn_by: wornBy,
        status,
        displaced,
        last_note_kind: track?.last_note_kind ?? null,
        note_count: track?.note_count ?? 0,
      };
    });
    return {
      prop_id: prop.id,
      label: prop.label || "Alder's notebook",
      x: Number.isFinite(x) ? x : NOTEBOOK_POSITION.x,
      z: Number.isFinite(z) ? z : NOTEBOOK_POSITION.z,
      cooldown_ms: MOVED_COOLDOWN_MS,
      notes: [...notes].reverse(),
      places,
      counts: {
        moved: places.filter((place) => place.status === "moved").length,
        home: places.filter((place) => place.status === "home").length,
        carried: places.filter((place) => place.status === "carried").length,
        worn: places.filter((place) => place.status === "worn").length,
        notes: notes.length,
        max_notes: NOTEBOOK_NOTE_MAX,
      },
    };
  }

  view(): NotebookViewResult {
    const notebook = this.requireNotebook();
    if (!notebook.ok) return notebook;
    return { ok: true, prop: notebook.prop, notebook: this.buildView(notebook.prop) };
  }

  observe(visitorId: string): NotebookObserveResult {
    const notebook = this.requireNotebook();
    if (!notebook.ok) return notebook;
    const visitor = cleanText(visitorId, 40) || "visitor";
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const notes = notebook.state.notes.map((note) => ({ ...note }));
    const tracks: Record<string, NotebookTrack> = {};
    for (const [key, track] of Object.entries(notebook.state.tracks)) {
      tracks[key] = { ...track };
    }
    let observed = 0;
    let changed = false;
    let lastNote: MovedNote | null = null;

    for (const place of MOVED_FIXED_PLACES) {
      const prop = this.props.get(place.prop_id);
      if (!prop) continue;
      const movable = this.props.movableState(prop);
      if (!movable) continue;
      // A prop in a hand or on Alder is not resting anywhere yet; wait until it is put down.
      if (movable.held_by || movable.worn_by) continue;
      observed += 1;
      const home = fixedHome(prop, place);
      const x = round3(movable.x);
      const z = round3(movable.z);
      const displaced = Math.hypot(x - home.x, z - home.z) > MOVED_HOME_TOLERANCE;
      const previous = tracks[place.prop_id] ?? null;
      const previousDisplaced = previous ? previous.displaced : false;
      const positionMoved = !previous || Math.hypot(x - previous.x, z - previous.z) > MOVED_HOME_TOLERANCE;
      let candidate: MovedNoteKind | null = null;
      if (positionMoved) {
        if (displaced) candidate = "moved";
        else if (previous && previousDisplaced) candidate = "returned";
      } else if (previous && previous.displaced !== displaced) {
        candidate = displaced ? "moved" : "returned";
      }

      const track: NotebookTrack = previous
        ? { ...previous }
        : {
            x,
            z,
            displaced,
            last_note_kind: null,
            last_noted_at: null,
            last_noted_ms: 0,
            note_count: 0,
            pending_kind: null,
          };

      const cooldownReady = nowMs - track.last_noted_ms >= MOVED_COOLDOWN_MS;
      let kindToNote: MovedNoteKind | null = null;
      if (candidate) {
        if (cooldownReady) {
          kindToNote = candidate;
          track.pending_kind = null;
        } else {
          // During the rest period, keep only the latest suppressed move as a pending note.
          track.pending_kind = candidate;
        }
      } else if (track.pending_kind && cooldownReady) {
        if (track.pending_kind === "moved" && displaced) kindToNote = "moved";
        else if (track.pending_kind === "returned" && !displaced) kindToNote = "returned";
        else track.pending_kind = null;
      }

      if (kindToNote) {
        const note: MovedNote = {
          id: randomUUID(),
          kind: kindToNote,
          prop_id: place.prop_id,
          label: place.label,
          x,
          z,
          home_x: round3(home.x),
          home_z: round3(home.z),
          text: movedNoteText(kindToNote, place.label, x, z, home.x, home.z),
          created_at: nowIso,
          created_by: visitor,
        };
        notes.push(note);
        if (notes.length > NOTEBOOK_NOTE_MAX) notes.splice(0, notes.length - NOTEBOOK_NOTE_MAX);
        lastNote = note;
        track.last_note_kind = kindToNote;
        track.last_noted_at = nowIso;
        track.last_noted_ms = nowMs;
        track.note_count += 1;
        track.pending_kind = null;
      }

      if (
        !previous ||
        Math.hypot(x - previous.x, z - previous.z) > 1e-9 ||
        previous.displaced !== displaced ||
        previous.last_note_kind !== track.last_note_kind ||
        previous.last_noted_ms !== track.last_noted_ms ||
        previous.note_count !== track.note_count ||
        previous.pending_kind !== track.pending_kind
      ) {
        changed = true;
      }
      track.x = x;
      track.z = z;
      track.displaced = displaced;
      tracks[place.prop_id] = track;
    }

    const next: NotebookStoredState = { x: notebook.state.x, z: notebook.state.z, notes, tracks };
    let prop = notebook.prop;
    if (changed) {
      const saved = this.props.setNotebookState(NOTEBOOK_ID, next, { actor: visitor, now: nowIso });
      if (!saved.ok) {
        if (saved.error === "locked_zone") return { ok: false, error: "locked_zone", message: saved.message };
        if (saved.error === "not_found") return { ok: false, error: "not_found", message: saved.message };
        return { ok: false, error: "unavailable", message: saved.message };
      }
      prop = saved.prop;
    }
    return { ok: true, prop, observed, changed, note: lastNote, notebook: this.buildView(prop) };
  }
}
