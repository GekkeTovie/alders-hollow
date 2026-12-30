import {
  YARD_POTS,
  YARD_POT_THROW_RANGE,
  getYardPot,
  type YardPotBreakAction,
  type YardPotDef,
  type YardPotId,
  type YardPotStatus,
  type YardPotView,
  type WorldPropRecord,
} from "@alders-hollow/shared";
import type { PotStoredState, WorldPropsState } from "./WorldPropsState";

export type YardPotError =
  | "not_found"
  | "locked_zone"
  | "invalid_place"
  | "pot_already_broken"
  | "pot_cleaned"
  | "unavailable";

type Failure = { ok: false; error: YardPotError; message: string };

export type YardPotViewResult = { ok: true; pots: YardPotView[] } | Failure;
export type YardPotBreakResult = { ok: true; prop: WorldPropRecord; pot: YardPotView; pots: YardPotView[] } | Failure;
export type YardPotCleanResult = { ok: true; prop: WorldPropRecord; pot: YardPotView; def: YardPotDef } | Failure;

/** Alder sweeps up shards at least this many world minutes after a visitor broke the pot. */
export const YARD_POT_SWEEP_DELAY_MINUTES = 10;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function nullableText(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  const text = cleanText(value, max);
  return text || null;
}

export function toYardPotState(prop: WorldPropRecord | null, def: YardPotDef): PotStoredState {
  const raw = prop?.state ?? {};
  const status: YardPotStatus =
    raw.status === "broken" || raw.status === "cleaned" ? raw.status : "intact";
  const stateX = Number(raw.x);
  const stateZ = Number(raw.z);
  const action = raw.broken_action === "push" || raw.broken_action === "throw" ? raw.broken_action : null;
  const brokenMinute = Number(raw.broken_world_minute);
  return {
    status,
    slug: def.slug,
    label: def.label,
    x: Number.isFinite(stateX) ? stateX : def.x,
    z: Number.isFinite(stateZ) ? stateZ : def.z,
    shard_count: status === "broken" ? Math.max(0, Math.min(5, Math.floor(Number(raw.shard_count) || 0))) : 0,
    placed_by: nullableText(raw.placed_by, 40),
    placed_at: nullableText(raw.placed_at, 40),
    cleaned_by: nullableText(raw.cleaned_by, 40),
    cleaned_at: nullableText(raw.cleaned_at, 40),
    message: nullableText(raw.message, 240),
    broken_by: nullableText(raw.broken_by, 40),
    broken_at: nullableText(raw.broken_at, 40),
    broken_action: action,
    broken_world_minute: Number.isFinite(brokenMinute) ? Math.floor(brokenMinute) : null,
  };
}

function toView(def: YardPotDef, prop: WorldPropRecord | null): YardPotView {
  const state = toYardPotState(prop, def);
  return {
    ...def,
    status: state.status,
    x: round3(state.x),
    z: round3(state.z),
    shard_count: state.shard_count,
    broken_by: state.broken_by ?? null,
    broken_at: state.broken_at ?? null,
    broken_action: state.broken_action === "push" || state.broken_action === "throw" ? state.broken_action : null,
    cleaned_by: state.cleaned_by ?? null,
    cleaned_at: state.cleaned_at ?? null,
    message: state.message,
  };
}

/**
 * Breakable yard pots: a visitor pushes or throws an intact pot near the altar or the garden.
 * It breaks into shards on world_props_state; the shards stay until a visitor or Alder sweeps them.
 */
export class YardPotService {
  private readonly props: WorldPropsState;
  private readonly nowMs: () => number;

  constructor(props: WorldPropsState, opts: { nowMs?: () => number } = {}) {
    this.props = props;
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  private currentNow(): string {
    const now = this.nowMs();
    return new Date(Number.isFinite(now) ? now : Date.now()).toISOString();
  }

  view(): YardPotViewResult {
    const props = this.props.list();
    if (props.length === 0) {
      return { ok: false, error: "unavailable", message: "World prop state is not available." };
    }
    return { ok: true, pots: YARD_POTS.map((def) => toView(def, this.props.get(def.id))) };
  }

  breakPot(
    visitorId: string,
    potId: YardPotId,
    action: YardPotBreakAction,
    worldMinute: number,
    target?: { x: number; z: number },
  ): YardPotBreakResult {
    const def = getYardPot(potId);
    if (!def) return { ok: false, error: "not_found", message: "Unknown pot." };
    const prop = this.props.get(def.id);
    if (!prop || prop.kind !== "pot") return { ok: false, error: "not_found", message: `${def.label} is not in the yard.` };
    if (prop.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const visitor = cleanText(visitorId, 40) || "visitor";
    const state = toYardPotState(prop, def);
    if (state.status === "cleaned") {
      return { ok: false, error: "pot_cleaned", message: `${def.label} is already broken and its shards are cleaned up.` };
    }
    if (state.status === "broken") {
      return { ok: false, error: "pot_already_broken", message: `${def.label} is already broken; its shards are on the ground.` };
    }

    let x = state.x;
    let z = state.z;
    if (action === "throw") {
      if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) {
        return { ok: false, error: "invalid_place", message: "Throwing a pot needs a target spot." };
      }
      const distance = Math.hypot(target.x - state.x, target.z - state.z);
      if (distance < 0.3 || distance > YARD_POT_THROW_RANGE) {
        return {
          ok: false,
          error: "invalid_place",
          message: `Throw the pot within ${YARD_POT_THROW_RANGE} m of where it stands.`,
        };
      }
      const placement = this.props.validatePlacement(target.x, target.z, { ignorePropId: prop.id });
      if (!placement.ok) {
        return {
          ok: false,
          error: placement.error === "locked_zone" ? "locked_zone" : "invalid_place",
          message: placement.message,
        };
      }
      x = round3(target.x);
      z = round3(target.z);
    }

    const now = this.currentNow();
    const text =
      action === "throw"
        ? `A visitor threw ${def.label}; it shattered into ${def.shards} shards.`
        : `A visitor pushed ${def.label}; it tipped over and broke into ${def.shards} shards.`;
    const next: PotStoredState = {
      ...state,
      status: "broken",
      x,
      z,
      shard_count: def.shards,
      placed_by: null,
      placed_at: null,
      cleaned_by: null,
      cleaned_at: null,
      broken_by: visitor,
      broken_at: now,
      broken_action: action,
      broken_world_minute: Number.isFinite(worldMinute) ? Math.floor(worldMinute) : null,
      message: text,
    };
    const saved = this.props.setPotState(prop.id, next, { actor: visitor, now });
    if (!saved.ok) {
      return {
        ok: false,
        error: saved.error === "locked_zone" ? "locked_zone" : saved.error === "not_found" ? "not_found" : "unavailable",
        message: saved.message,
      };
    }
    const pots = YARD_POTS.map((entry) => toView(entry, this.props.get(entry.id)));
    return { ok: true, prop: saved.prop, pot: toView(def, saved.prop), pots };
  }

  /** Broken yard pots whose shards are old enough to be swept up. */
  dueBrokenPots(worldMinute: number): Array<{ def: YardPotDef; prop: WorldPropRecord; state: PotStoredState }> {
    const due: Array<{ def: YardPotDef; prop: WorldPropRecord; state: PotStoredState }> = [];
    for (const def of YARD_POTS) {
      const prop = this.props.get(def.id);
      if (!prop || prop.kind !== "pot" || prop.locked) continue;
      const state = toYardPotState(prop, def);
      if (state.status !== "broken") continue;
      const brokenAt = state.broken_world_minute;
      if (typeof brokenAt !== "number" || !Number.isFinite(brokenAt)) continue;
      if (worldMinute - brokenAt < YARD_POT_SWEEP_DELAY_MINUTES) continue;
      due.push({ def, prop, state });
    }
    return due;
  }

  cleanPot(potId: YardPotId, actor: string): YardPotCleanResult {
    const def = getYardPot(potId);
    if (!def) return { ok: false, error: "not_found", message: "Unknown pot." };
    const prop = this.props.get(def.id);
    if (!prop || prop.kind !== "pot") return { ok: false, error: "not_found", message: `${def.label} is not in the yard.` };
    if (prop.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const state = toYardPotState(prop, def);
    if (state.status === "cleaned") {
      return { ok: false, error: "pot_cleaned", message: `${def.label} is already cleaned up.` };
    }
    if (state.status !== "broken") {
      return { ok: false, error: "pot_already_broken", message: `${def.label} is still intact.` };
    }
    const who = cleanText(actor, 40) || "visitor";
    const now = this.currentNow();
    const next: PotStoredState = {
      ...state,
      status: "cleaned",
      shard_count: 0,
      cleaned_by: who,
      cleaned_at: now,
      message: `${who === "alder" ? "Alder" : "A visitor"} swept up the shards of ${def.label}.`,
    };
    const saved = this.props.setPotState(prop.id, next, { actor: who, now });
    if (!saved.ok) {
      return {
        ok: false,
        error: saved.error === "locked_zone" ? "locked_zone" : saved.error === "not_found" ? "not_found" : "unavailable",
        message: saved.message,
      };
    }
    return { ok: true, prop: saved.prop, pot: toView(def, saved.prop), def };
  }
}
