import { randomUUID } from "node:crypto";
import type { LetterBoardLetter, LetterBoardView, WorldPropRecord } from "@alders-hollow/shared";
import { LETTER_BOARD_ID, type LetterBoardStoredState, type WorldPropsState } from "./WorldPropsState";

export const LETTER_BOARD_CAPACITY = 12;
export const LETTER_BOARD_MAX_LENGTH = 140;
export const LETTER_BOARD_RATE_MAX = 2;
export const LETTER_BOARD_RATE_WINDOW_MS = 10 * 60 * 1000;
export const LETTER_BOARD_SEED_POSITION = { x: 0.6, z: -27.4 };

export type LetterBoardError =
  | "not_found"
  | "unavailable"
  | "locked_zone"
  | "invalid_letter"
  | "board_full"
  | "rate_limited";

export type LetterBoardViewResult =
  | { ok: true; prop: WorldPropRecord; board: LetterBoardView }
  | { ok: false; error: LetterBoardError; message: string };

export type LetterBoardPostResult =
  | { ok: true; letter: LetterBoardLetter; prop: WorldPropRecord; board: LetterBoardView }
  | { ok: false; error: LetterBoardError; message: string; retryAfterSec?: number };

const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;

function cleanLetters(raw: unknown): LetterBoardLetter[] {
  if (!Array.isArray(raw)) return [];
  const out: LetterBoardLetter[] = [];
  for (const entry of raw.slice(0, LETTER_BOARD_CAPACITY)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = String(item.id ?? "").trim().slice(0, 64);
    const visitorId = String(item.visitor_id ?? "").trim().slice(0, 40);
    const text = String(item.text ?? "").trim().slice(0, LETTER_BOARD_MAX_LENGTH);
    const createdAt = String(item.created_at ?? "").trim().slice(0, 40);
    if (!id || !visitorId || !text || !createdAt) continue;
    out.push({ id, visitor_id: visitorId, text, created_at: createdAt });
  }
  return out;
}

function cleanRecent(raw: unknown, now: number): Record<string, number[]> {
  const recent: Record<string, number[]> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return recent;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, 600)) {
    const cleanKey = String(key).trim().toLowerCase().slice(0, 40);
    if (!cleanKey || !Array.isArray(value)) continue;
    const stamps = value
      .map((stamp) => Number(stamp))
      .filter((stamp) => Number.isFinite(stamp) && stamp <= now && now - stamp < LETTER_BOARD_RATE_WINDOW_MS)
      .sort((a, b) => a - b)
      .slice(-20);
    if (stamps.length > 0) recent[cleanKey] = stamps;
  }
  return recent;
}

function normalizeState(prop: WorldPropRecord): LetterBoardStoredState {
  const raw = prop.state ?? {};
  const xRaw = Number(raw.x);
  const zRaw = Number(raw.z);
  return {
    x: Number.isFinite(xRaw) ? xRaw : LETTER_BOARD_SEED_POSITION.x,
    z: Number.isFinite(zRaw) ? zRaw : LETTER_BOARD_SEED_POSITION.z,
    letters: cleanLetters(raw.letters),
    recent: raw.recent && typeof raw.recent === "object" && !Array.isArray(raw.recent)
      ? (raw.recent as Record<string, number[]>)
      : {},
  };
}

/**
 * Visitor letter board backed by world_props_state. The board keeps a bounded queue
 * of short letters and remembers recent posts per visitor so nobody can fill it.
 */
export class LetterBoardService {
  private readonly props: WorldPropsState;
  private readonly nowMs: () => number;

  constructor(props: WorldPropsState, opts: { nowMs?: () => number } = {}) {
    this.props = props;
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  private currentNow(): number {
    const now = this.nowMs();
    return Number.isFinite(now) ? now : Date.now();
  }

  private buildView(prop: WorldPropRecord, visitorId: string | null | undefined, now: number): LetterBoardView {
    const state = normalizeState(prop);
    const letters = state.letters.slice(-LETTER_BOARD_CAPACITY);
    const recent = cleanRecent(state.recent, now);
    const key = String(visitorId ?? "").trim().toLowerCase();
    let visitor: LetterBoardView["visitor"];
    if (key) {
      const used = recent[key]?.length ?? 0;
      const remaining = Math.max(0, LETTER_BOARD_RATE_MAX - used);
      let retryAfterSec = 0;
      if (remaining <= 0 && recent[key]?.length) {
        const oldest = recent[key][0];
        retryAfterSec = Math.max(1, Math.ceil((oldest + LETTER_BOARD_RATE_WINDOW_MS - now) / 1000));
      }
      visitor = { remaining, retry_after_sec: retryAfterSec };
    }
    return {
      prop_id: prop.id,
      label: prop.label || "Letter board",
      x: state.x,
      z: state.z,
      capacity: LETTER_BOARD_CAPACITY,
      count: letters.length,
      remaining: Math.max(0, LETTER_BOARD_CAPACITY - letters.length),
      max_length: LETTER_BOARD_MAX_LENGTH,
      rate_limit: { max: LETTER_BOARD_RATE_MAX, window_sec: Math.round(LETTER_BOARD_RATE_WINDOW_MS / 1000) },
      letters,
      ...(visitor ? { visitor } : {}),
    };
  }

  view(visitorId?: string | null): LetterBoardViewResult {
    const prop = this.props.get(LETTER_BOARD_ID);
    if (!prop || prop.kind !== "letter_board") {
      return { ok: false, error: "not_found", message: "The letter board is not available." };
    }
    const now = this.currentNow();
    return { ok: true, prop, board: this.buildView(prop, visitorId, now) };
  }

  post(visitorId: string, rawText: string): LetterBoardPostResult {
    const prop = this.props.get(LETTER_BOARD_ID);
    if (!prop || prop.kind !== "letter_board") {
      return { ok: false, error: "not_found", message: "The letter board is not available." };
    }
    if (prop.locked) {
      return { ok: false, error: "locked_zone", message: "That place is still closed." };
    }
    const visitor = String(visitorId ?? "").trim().slice(0, 40);
    if (!visitor) return { ok: false, error: "invalid_letter", message: "A visitor name is required." };
    const text = String(rawText ?? "").trim();
    if (!text) return { ok: false, error: "invalid_letter", message: "Write a short letter first." };
    if (text.length > LETTER_BOARD_MAX_LENGTH) {
      return { ok: false, error: "invalid_letter", message: `Keep the letter to ${LETTER_BOARD_MAX_LENGTH} characters.` };
    }
    if (CONTROL_RE.test(text)) {
      return { ok: false, error: "invalid_letter", message: "Use plain text only." };
    }
    const now = this.currentNow();
    const state = normalizeState(prop);
    const letters = state.letters.slice(-LETTER_BOARD_CAPACITY);
    if (letters.length >= LETTER_BOARD_CAPACITY) {
      return { ok: false, error: "board_full", message: "The letter board is full. Wait until a letter is cleared." };
    }
    const recent = cleanRecent(state.recent, now);
    const key = visitor.toLowerCase();
    const used = recent[key] ?? [];
    if (used.length >= LETTER_BOARD_RATE_MAX) {
      const oldest = used[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + LETTER_BOARD_RATE_WINDOW_MS - now) / 1000));
      return {
        ok: false,
        error: "rate_limited",
        message: `You left ${LETTER_BOARD_RATE_MAX} letters. Try again in ${retryAfterSec} s.`,
        retryAfterSec,
      };
    }
    const createdAt = new Date(now).toISOString();
    const letter: LetterBoardLetter = {
      id: `letter-${randomUUID().slice(0, 8)}`,
      visitor_id: visitor,
      text,
      created_at: createdAt,
    };
    const nextState: LetterBoardStoredState = {
      x: state.x,
      z: state.z,
      letters: [...letters, letter],
      recent: { ...recent, [key]: [...used, now].slice(-20) },
    };
    const saved = this.props.setLetterBoardState(prop.id, nextState, { actor: visitor, now: createdAt });
    if (!saved.ok) {
      if (saved.error === "locked_zone") return { ok: false, error: "locked_zone", message: saved.message };
      if (saved.error === "not_found") return { ok: false, error: "not_found", message: saved.message };
      return { ok: false, error: "unavailable", message: saved.message };
    }
    return { ok: true, letter, prop: saved.prop, board: this.buildView(saved.prop, visitor, now) };
  }
}
