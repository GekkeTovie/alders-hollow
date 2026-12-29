import {
  NEST_GIFTS,
  NEST_ID,
  NEST_POTS,
  NEST_SEED_POSITION,
  getNestGift,
  getNestPot,
  type NestFavorite,
  type NestGiftDef,
  type NestGiftId,
  type NestGiftView,
  type NestPotDef,
  type NestPotId,
  type NestPotView,
  type NestView,
  type WorldPropRecord,
} from "@alders-hollow/shared";
import type {
  GiftStoredState,
  NestStoredState,
  PotStoredState,
  WorldPropsState,
} from "./WorldPropsState";

export type NestError =
  | "not_found"
  | "locked_zone"
  | "invalid_place"
  | "gift_not_inspected"
  | "gift_already_approved"
  | "gift_tossed"
  | "gift_not_approved"
  | "pot_not_intact"
  | "pot_not_broken"
  | "pot_cleaned"
  | "unavailable";

type Failure = { ok: false; error: NestError; message: string };

export type NestViewResult = { ok: true; prop: WorldPropRecord; nest: NestView } | Failure;
export type NestGiftResult =
  | { ok: true; prop: WorldPropRecord; gift: NestGiftView; nest: NestView }
  | Failure;
export type NestPotResult =
  | { ok: true; prop: WorldPropRecord; pot: NestPotView; nest: NestView }
  | Failure;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function cleanNullableText(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  const text = cleanText(value, max);
  return text || null;
}

function toGiftState(prop: WorldPropRecord | null, def: NestGiftDef): GiftStoredState {
  const raw = prop?.state ?? {};
  const status = raw.status === "approved" || raw.status === "tossed" ? raw.status : "waiting";
  const stateX = Number(raw.x);
  const stateZ = Number(raw.z);
  const defaultPos = status === "approved" ? def.approved : def.waiting;
  return {
    status,
    slug: def.slug,
    label: def.label,
    blurb: def.blurb,
    x: Number.isFinite(stateX) ? stateX : defaultPos.x,
    z: Number.isFinite(stateZ) ? stateZ : defaultPos.z,
    approved_x: def.approved.x,
    approved_z: def.approved.z,
    inspected: raw.inspected === true,
    inspected_by: cleanNullableText(raw.inspected_by, 40),
    inspected_at: cleanNullableText(raw.inspected_at, 40),
    decided_by: cleanNullableText(raw.decided_by, 40),
    decided_at: cleanNullableText(raw.decided_at, 40),
    pick_count: Math.max(0, Math.min(999, Math.floor(Number(raw.pick_count) || 0))),
    message: cleanNullableText(raw.message, 240),
  };
}

function toPotState(prop: WorldPropRecord | null, def: NestPotDef): PotStoredState {
  const raw = prop?.state ?? {};
  const status = raw.status === "broken" || raw.status === "cleaned" ? raw.status : "intact";
  const stateX = Number(raw.x);
  const stateZ = Number(raw.z);
  const shardCount = status === "broken" ? Math.max(0, Math.min(5, Math.floor(Number(raw.shard_count) || 0))) : 0;
  return {
    status,
    slug: def.slug,
    label: def.label,
    x: Number.isFinite(stateX) ? stateX : def.x,
    z: Number.isFinite(stateZ) ? stateZ : def.z,
    shard_count: shardCount,
    placed_by: cleanNullableText(raw.placed_by, 40),
    placed_at: cleanNullableText(raw.placed_at, 40),
    cleaned_by: cleanNullableText(raw.cleaned_by, 40),
    cleaned_at: cleanNullableText(raw.cleaned_at, 40),
    message: cleanNullableText(raw.message, 240),
  };
}

function favoriteLine(label: string): string {
  return `Alder keeps reaching for the ${label}.`;
}

function obsessionLine(label: string): string {
  return `Alder turns the ${label} over and talks about it while tidying the nest.`;
}

function toFavorite(raw: unknown): NestFavorite | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const def = NEST_GIFTS.find((entry) => entry.id === value.gift_id);
  if (!def) return null;
  const pickCount = Math.max(1, Math.min(999, Math.floor(Number(value.pick_count) || 1)));
  return {
    gift_id: def.id,
    slug: def.slug,
    label: cleanText(value.label, 60) || def.label,
    pick_count: pickCount,
    line: cleanText(value.line, 160) || favoriteLine(def.label),
    obsession: cleanText(value.obsession, 200) || obsessionLine(def.label),
    chosen_at: cleanText(value.chosen_at, 40),
  };
}

/**
 * Nest slice backed by world_props_state: inspect/approve/toss gifts at the Roost, break pots
 * on placing, sweep their shards, and keep Alder's favorite item and obsession as one choice.
 */
export class NestService {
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

  private giftView(def: NestGiftDef, prop: WorldPropRecord | null): NestGiftView {
    const state = toGiftState(prop, def);
    return {
      ...def,
      waiting: { ...def.waiting },
      approved: { ...def.approved },
      status: state.status,
      inspected: state.inspected,
      inspected_by: state.inspected_by,
      inspected_at: state.inspected_at,
      decided_by: state.decided_by,
      decided_at: state.decided_at,
      pick_count: state.pick_count,
      x: state.x,
      z: state.z,
      visible: state.status !== "tossed",
      message: state.message,
    };
  }

  private potView(def: NestPotDef, prop: WorldPropRecord | null): NestPotView {
    const state = toPotState(prop, def);
    return {
      ...def,
      status: state.status,
      x: state.x,
      z: state.z,
      shard_count: state.shard_count,
      placed_by: state.placed_by,
      placed_at: state.placed_at,
      cleaned_by: state.cleaned_by,
      cleaned_at: state.cleaned_at,
      visible: state.status !== "cleaned",
      message: state.message,
    };
  }

  private buildView(nestProp: WorldPropRecord): NestView {
    const raw = nestProp.state ?? {};
    const xRaw = Number(raw.x);
    const zRaw = Number(raw.z);
    const gifts = NEST_GIFTS.map((def) => this.giftView(def, this.props.get(def.id)));
    const pots = NEST_POTS.map((def) => this.potView(def, this.props.get(def.id)));
    const rawFavorite = toFavorite(raw.favorite);
    const favorite =
      rawFavorite && gifts.some((gift) => gift.id === rawFavorite.gift_id && gift.status === "approved")
        ? rawFavorite
        : null;
    return {
      prop_id: nestProp.id,
      label: nestProp.label || "Roost nest",
      x: Number.isFinite(xRaw) ? xRaw : NEST_SEED_POSITION.x,
      z: Number.isFinite(zRaw) ? zRaw : NEST_SEED_POSITION.z,
      gifts,
      pots,
      favorite,
      counts: {
        waiting: gifts.filter((gift) => gift.status === "waiting").length,
        approved: gifts.filter((gift) => gift.status === "approved").length,
        tossed: gifts.filter((gift) => gift.status === "tossed").length,
        intact: pots.filter((pot) => pot.status === "intact").length,
        broken: pots.filter((pot) => pot.status === "broken").length,
        cleaned: pots.filter((pot) => pot.status === "cleaned").length,
        shards_remaining: pots.reduce((sum, pot) => sum + (pot.status === "broken" ? pot.shard_count : 0), 0),
      },
    };
  }

  private requireNest(): { ok: true; prop: WorldPropRecord } | Failure {
    const prop = this.props.get(NEST_ID);
    if (!prop || prop.kind !== "nest") {
      return { ok: false, error: "not_found", message: "The nest is not available." };
    }
    if (prop.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    return { ok: true, prop };
  }

  private requireGift(giftId: NestGiftId): { ok: true; def: NestGiftDef; prop: WorldPropRecord; state: GiftStoredState } | Failure {
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    const def = getNestGift(giftId);
    const prop = this.props.get(def.id);
    if (!prop || prop.kind !== "gift") {
      return { ok: false, error: "not_found", message: `${def.label} is not in the nest.` };
    }
    if (prop.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    return { ok: true, def, prop, state: toGiftState(prop, def) };
  }

  private requirePot(potId: NestPotId): { ok: true; def: NestPotDef; prop: WorldPropRecord; state: PotStoredState } | Failure {
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    const def = getNestPot(potId);
    const prop = this.props.get(def.id);
    if (!prop || prop.kind !== "pot") {
      return { ok: false, error: "not_found", message: `${def.label} is not in the nest.` };
    }
    if (prop.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    return { ok: true, def, prop, state: toPotState(prop, def) };
  }

  private saveGift(id: string, state: GiftStoredState, actor: string, now: string): { ok: true; prop: WorldPropRecord } | Failure {
    const saved = this.props.setGiftState(id, state, { actor, now });
    if (!saved.ok) {
      if (saved.error === "locked_zone") return { ok: false, error: "locked_zone", message: saved.message };
      if (saved.error === "not_found") return { ok: false, error: "not_found", message: saved.message };
      return { ok: false, error: "unavailable", message: saved.message };
    }
    return { ok: true, prop: saved.prop };
  }

  private savePot(id: string, state: PotStoredState, actor: string, now: string): { ok: true; prop: WorldPropRecord } | Failure {
    const saved = this.props.setPotState(id, state, { actor, now });
    if (!saved.ok) {
      if (saved.error === "locked_zone") return { ok: false, error: "locked_zone", message: saved.message };
      if (saved.error === "not_found") return { ok: false, error: "not_found", message: saved.message };
      return { ok: false, error: "unavailable", message: saved.message };
    }
    return { ok: true, prop: saved.prop };
  }

  private saveFavorite(actor: string, now: string): { ok: true; favorite: NestFavorite | null } | Failure {
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    const raw = nest.prop.state ?? {};
    const xRaw = Number(raw.x);
    const zRaw = Number(raw.z);
    const approved = NEST_GIFTS.map((def, index) => {
      const prop = this.props.get(def.id);
      return { def, index, prop, state: toGiftState(prop, def) };
    }).filter((entry) => entry.state.status === "approved");
    approved.sort((a, b) => {
      if (b.state.pick_count !== a.state.pick_count) return b.state.pick_count - a.state.pick_count;
      const aDecided = a.state.decided_at ?? "";
      const bDecided = b.state.decided_at ?? "";
      if (bDecided !== aDecided) return bDecided.localeCompare(aDecided);
      return a.index - b.index;
    });
    const best = approved[0] ?? null;
    const favorite: NestFavorite | null = best
      ? {
          gift_id: best.def.id,
          slug: best.def.slug,
          label: best.def.label,
          pick_count: Math.max(1, best.state.pick_count),
          line: favoriteLine(best.def.label),
          obsession: obsessionLine(best.def.label),
          chosen_at: now,
        }
      : null;
    const next: NestStoredState = {
      x: Number.isFinite(xRaw) ? xRaw : NEST_SEED_POSITION.x,
      z: Number.isFinite(zRaw) ? zRaw : NEST_SEED_POSITION.z,
      favorite,
    };
    const saved = this.props.setNestState(NEST_ID, next, { actor, now });
    if (!saved.ok) {
      return { ok: false, error: saved.error === "locked_zone" ? "locked_zone" : "unavailable", message: saved.message };
    }
    return { ok: true, favorite };
  }

  view(): NestViewResult {
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    return { ok: true, prop: nest.prop, nest: this.buildView(nest.prop) };
  }

  inspectGift(visitorId: string, giftId: NestGiftId): NestGiftResult {
    const found = this.requireGift(giftId);
    if (!found.ok) return found;
    const { def, prop, state } = found;
    const visitor = cleanText(visitorId, 40) || "visitor";
    if (state.status === "tossed") {
      return { ok: false, error: "gift_tossed", message: `${def.label} was tossed out of the nest and is gone.` };
    }
    if (state.status === "approved") {
      return { ok: false, error: "gift_already_approved", message: `${def.label} already has a fixed place in the Roost.` };
    }
    const now = this.currentNow();
    if (state.inspected) {
      const nest = this.requireNest();
      if (!nest.ok) return nest;
      return { ok: true, prop, gift: this.giftView(def, prop), nest: this.buildView(nest.prop) };
    }
    const next: GiftStoredState = {
      ...state,
      inspected: true,
      inspected_by: visitor,
      inspected_at: now,
      message: `Alder inspected ${def.label}: ${def.blurb}`,
    };
    const saved = this.saveGift(prop.id, next, visitor, now);
    if (!saved.ok) return saved;
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    return { ok: true, prop: saved.prop, gift: this.giftView(def, saved.prop), nest: this.buildView(nest.prop) };
  }

  approveGift(visitorId: string, giftId: NestGiftId): NestGiftResult {
    const found = this.requireGift(giftId);
    if (!found.ok) return found;
    const { def, prop, state } = found;
    const visitor = cleanText(visitorId, 40) || "visitor";
    if (state.status === "tossed") {
      return { ok: false, error: "gift_tossed", message: `${def.label} was tossed out of the nest and is gone.` };
    }
    if (state.status === "approved") {
      return { ok: false, error: "gift_already_approved", message: `${def.label} already has a fixed place in the Roost.` };
    }
    if (!state.inspected) {
      return { ok: false, error: "gift_not_inspected", message: `Inspect ${def.label} before approving it.` };
    }
    const now = this.currentNow();
    const next: GiftStoredState = {
      ...state,
      status: "approved",
      x: def.approved.x,
      z: def.approved.z,
      decided_by: visitor,
      decided_at: now,
      pick_count: Math.max(1, state.pick_count + 1),
      message: `Alder approved ${def.label} and put it in its fixed place in the Roost.`,
    };
    const saved = this.saveGift(prop.id, next, visitor, now);
    if (!saved.ok) return saved;
    this.saveFavorite(visitor, now);
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    return { ok: true, prop: saved.prop, gift: this.giftView(def, saved.prop), nest: this.buildView(nest.prop) };
  }

  tossGift(visitorId: string, giftId: NestGiftId): NestGiftResult {
    const found = this.requireGift(giftId);
    if (!found.ok) return found;
    const { def, prop, state } = found;
    const visitor = cleanText(visitorId, 40) || "visitor";
    if (state.status === "tossed") {
      return { ok: false, error: "gift_tossed", message: `${def.label} was already tossed out of the nest.` };
    }
    if (state.status === "approved") {
      return { ok: false, error: "gift_already_approved", message: `${def.label} already has a fixed place in the Roost and cannot be tossed.` };
    }
    if (!state.inspected) {
      return { ok: false, error: "gift_not_inspected", message: `Inspect ${def.label} before tossing it out of the nest.` };
    }
    const now = this.currentNow();
    const next: GiftStoredState = {
      ...state,
      status: "tossed",
      x: def.waiting.x,
      z: def.waiting.z,
      pick_count: 0,
      decided_by: visitor,
      decided_at: now,
      message: `Alder tossed ${def.label} out of the nest. It is gone and cannot be picked up again.`,
    };
    const saved = this.saveGift(prop.id, next, visitor, now);
    if (!saved.ok) return saved;
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    return { ok: true, prop: saved.prop, gift: this.giftView(def, saved.prop), nest: this.buildView(nest.prop) };
  }

  pickGift(visitorId: string, giftId: NestGiftId): NestGiftResult {
    const found = this.requireGift(giftId);
    if (!found.ok) return found;
    const { def, prop, state } = found;
    const visitor = cleanText(visitorId, 40) || "visitor";
    if (state.status === "tossed") {
      return { ok: false, error: "gift_tossed", message: `${def.label} was tossed out of the nest and is gone.` };
    }
    if (state.status !== "approved") {
      return { ok: false, error: "gift_not_approved", message: `${def.label} must be approved before Alder can pick it up.` };
    }
    const now = this.currentNow();
    const next: GiftStoredState = {
      ...state,
      pick_count: Math.min(999, state.pick_count + 1),
      message: `Alder picked up ${def.label} again. ${favoriteLine(def.label)}`,
    };
    const saved = this.saveGift(prop.id, next, visitor, now);
    if (!saved.ok) return saved;
    this.saveFavorite(visitor, now);
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    return { ok: true, prop: saved.prop, gift: this.giftView(def, saved.prop), nest: this.buildView(nest.prop) };
  }

  placePot(visitorId: string, potId: NestPotId, x: number, z: number): NestPotResult {
    const found = this.requirePot(potId);
    if (!found.ok) return found;
    const { def, prop, state } = found;
    const visitor = cleanText(visitorId, 40) || "visitor";
    if (state.status !== "intact") {
      if (state.status === "cleaned") {
        return { ok: false, error: "pot_cleaned", message: `${def.label} broke and its shards are already cleaned up.` };
      }
      return { ok: false, error: "pot_not_intact", message: `${def.label} is already broken; its shards are on the ground.` };
    }
    const placement = this.props.validatePlacement(x, z, { ignorePropId: prop.id });
    if (!placement.ok) {
      return {
        ok: false,
        error: placement.error === "locked_zone" ? "locked_zone" : "invalid_place",
        message: placement.message,
      };
    }
    const now = this.currentNow();
    const next: PotStoredState = {
      ...state,
      status: "broken",
      x: round3(x),
      z: round3(z),
      shard_count: def.shards,
      placed_by: visitor,
      placed_at: now,
      message: `Alder set down ${def.label}. It broke; ${def.shards} shards stay on the ground.`,
    };
    const saved = this.savePot(prop.id, next, visitor, now);
    if (!saved.ok) return saved;
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    return { ok: true, prop: saved.prop, pot: this.potView(def, saved.prop), nest: this.buildView(nest.prop) };
  }

  cleanPot(visitorId: string, potId: NestPotId): NestPotResult {
    const found = this.requirePot(potId);
    if (!found.ok) return found;
    const { def, prop, state } = found;
    const visitor = cleanText(visitorId, 40) || "visitor";
    if (state.status === "cleaned") {
      return { ok: false, error: "pot_cleaned", message: `${def.label} is already cleaned up.` };
    }
    if (state.status !== "broken") {
      return { ok: false, error: "pot_not_broken", message: `${def.label} is still intact; place it to break it first.` };
    }
    const now = this.currentNow();
    const next: PotStoredState = {
      ...state,
      status: "cleaned",
      shard_count: 0,
      cleaned_by: visitor,
      cleaned_at: now,
      message: `Alder swept up the shards from ${def.label}.`,
    };
    const saved = this.savePot(prop.id, next, visitor, now);
    if (!saved.ok) return saved;
    const nest = this.requireNest();
    if (!nest.ok) return nest;
    return { ok: true, prop: saved.prop, pot: this.potView(def, saved.prop), nest: this.buildView(nest.prop) };
  }
}
