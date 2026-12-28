import type { DrawingContent, DrawingShape } from "@alders-hollow/shared";

/** Number of hanging spots on the art wall in The Ruins (matches the server). */
export const WALL_ART_CAPACITY = 40;

export interface WallArtItem {
  slot: number;
  artifact_id: number;
  title: string;
  created_at: string;
  drawing: DrawingContent;
}

export interface WallArtPose {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  rotationY: number;
}

const SHAPE_KINDS = new Set(["circle", "rect", "line", "polygon", "path", "text"]);

const ROWS = 5;
const LEFT_COLUMNS = 3;
const RIGHT_COLUMNS = 5;
const LEFT_SLOTS = LEFT_COLUMNS * ROWS;
const FRAME_WIDTH = 0.38;
const FRAME_HEIGHT = 0.38;
const FRAME_Z = -4.24;

/**
 * Position of one hanging spot on the north wall of The Ruins (archive).
 * Slots 1..15 hang left of the bookcase (x -3.2..-1.6), slots 16..40 hang
 * right of the tall filing cabinet (x -1.3..1.3). Every frame stays clear of
 * the props on the north wall, the wainscot rail and the ceiling.
 */
export function wallArtSlotPose(slot: number): WallArtPose | null {
  if (!Number.isInteger(slot) || slot < 1 || slot > WALL_ART_CAPACITY) return null;
  const index = slot - 1;
  const left = index < LEFT_SLOTS;
  const local = left ? index : index - LEFT_SLOTS;
  const columns = left ? LEFT_COLUMNS : RIGHT_COLUMNS;
  const col = local % columns;
  const row = Math.floor(local / columns);
  const x = left ? -4.56 + col * 0.5 : 1.82 + col * 0.66;
  const y = 1.26 + row * 0.43;
  return { x, y, z: FRAME_Z, width: FRAME_WIDTH, height: FRAME_HEIGHT, rotationY: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDrawingContent(value: unknown): value is DrawingContent {
  if (!isRecord(value)) return false;
  return (
    value.type === "drawing" &&
    typeof value.width === "number" &&
    Number.isFinite(value.width) &&
    typeof value.height === "number" &&
    Number.isFinite(value.height) &&
    typeof value.background === "string" &&
    Array.isArray(value.shapes)
  );
}

/**
 * Read the `/api/v1/world/art-wall` answer into safe wall items.
 * Invalid entries, duplicate slots and non-drawing content are dropped.
 */
export function parseWallArtResponse(payload: unknown): WallArtItem[] {
  const rawItems = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.items)
      ? payload.items
      : [];
  const seen = new Set<number>();
  const parsed: WallArtItem[] = [];
  for (const raw of rawItems) {
    if (!isRecord(raw)) continue;
    const slot = typeof raw.wall_slot === "number" ? raw.wall_slot : Number.NaN;
    const id =
      typeof raw.id === "number"
        ? raw.id
        : typeof raw.artifact_id === "number"
          ? raw.artifact_id
          : Number.NaN;
    if (!Number.isInteger(slot) || slot < 1 || slot > WALL_ART_CAPACITY || seen.has(slot)) continue;
    if (!Number.isInteger(id) || id <= 0) continue;
    if (typeof raw.content !== "string" || raw.content.length === 0) continue;
    let drawing: unknown;
    try {
      drawing = JSON.parse(raw.content);
    } catch {
      continue;
    }
    if (!isDrawingContent(drawing)) continue;
    seen.add(slot);
    parsed.push({
      slot,
      artifact_id: id,
      title: typeof raw.title === "string" ? raw.title.slice(0, 200) : "Untitled drawing",
      created_at: typeof raw.created_at === "string" ? raw.created_at : "",
      drawing: {
        ...drawing,
        shapes: (drawing.shapes as unknown[]).filter(
          (shape): shape is DrawingShape =>
            isRecord(shape) && typeof shape.kind === "string" && SHAPE_KINDS.has(shape.kind),
        ),
      },
    });
  }
  return parsed.sort((a, b) => a.slot - b.slot).slice(0, WALL_ART_CAPACITY);
}
