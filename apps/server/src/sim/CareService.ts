import {
  CARE_DRINK_RESTORE,
  CARE_EAT_RESTORE,
  CARE_ID,
  CARE_SLOW_THRESHOLD,
  CARE_WARN_THRESHOLD,
  POCKET_INITIAL_FEED,
  TROUGH_CAPACITY,
  TROUGH_ID,
  TROUGH_INITIAL_FEED,
  WATER_BUTT_COST,
  WATER_BUTT_ID,
  WATER_DITCH_COST,
  WATER_DITCH_ID,
  WATER_MIN_LEVEL,
  careEffects,
  carePercentText,
  careValuesFromStored,
  careWarning,
  type CareView,
  type CareWaterSource,
  type CareWaterView,
  type CareTroughView,
  type CareStoredState,
  type TroughStoredState,
  type WorldPropRecord,
} from "@alders-hollow/shared";
import type { WorldPropsState } from "./WorldPropsState";

export type CareError =
  | "not_found"
  | "locked_zone"
  | "water_empty"
  | "trough_empty"
  | "trough_full"
  | "trough_already_empty"
  | "pocket_empty"
  | "unavailable";

type Failure = { ok: false; error: CareError; message: string };

export type CareViewResult = { ok: true; prop: WorldPropRecord; care: CareView } | Failure;
export type CareActionResult =
  | { ok: true; care: CareView; note: string; changed_props: WorldPropRecord[] }
  | Failure;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function cleanText(value: unknown, max: number, fallback: string): string {
  const text = String(value ?? "").trim().slice(0, max);
  return text || fallback;
}

function cleanNullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().slice(0, 40);
  return text || null;
}

function toCareState(prop: WorldPropRecord | null): CareStoredState {
  const raw = prop?.state ?? {};
  const base = careValuesFromStored(raw);
  return {
    thirst: round3(base.thirst),
    hunger: round3(base.hunger),
    last_tick_at: cleanText(raw.last_tick_at, 40, new Date(0).toISOString()),
    last_drink_at: cleanNullableText(raw.last_drink_at),
    last_eat_at: cleanNullableText(raw.last_eat_at),
  };
}

function toTroughState(prop: WorldPropRecord | null): TroughStoredState {
  const raw = prop?.state ?? {};
  const feedRaw = Number(raw.feed);
  const capacityRaw = Number(raw.capacity);
  const pocketRaw = Number(raw.pocket_feed);
  const capacity = Number.isFinite(capacityRaw)
    ? Math.max(1, Math.min(TROUGH_CAPACITY, Math.floor(capacityRaw)))
    : TROUGH_CAPACITY;
  return {
    feed: Number.isFinite(feedRaw)
      ? Math.max(0, Math.min(capacity, Math.floor(feedRaw)))
      : TROUGH_INITIAL_FEED,
    capacity,
    pocket_feed: Number.isFinite(pocketRaw)
      ? Math.max(0, Math.min(99, Math.floor(pocketRaw)))
      : POCKET_INITIAL_FEED,
    last_filled_at: cleanNullableText(raw.last_filled_at),
    last_emptied_at: cleanNullableText(raw.last_emptied_at),
  };
}

function waterLevel(prop: WorldPropRecord | null): number {
  const raw = Number(prop?.state?.level);
  return Number.isFinite(raw) ? clamp01(raw) : 1;
}

/**
 * Golf 8 care slice: thirst and hunger rise slowly, Alder drinks from the water butt or ditch,
 * eats from the feed trough, and visitors can empty or refill the trough from his pocket.
 * Everything lives on world_props_state. No illness and no death: only a quiet slowdown.
 */
export class CareService {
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

  private requireProp(id: string, kind: WorldPropRecord["kind"]) {
    const prop = this.props.get(id);
    if (!prop || prop.kind !== kind) {
      return { ok: false as const, error: "not_found" as const, message: `${id} is not available.` };
    }
    if (prop.locked) return { ok: false as const, error: "locked_zone" as const, message: "That place is still closed." };
    return { ok: true as const, prop };
  }

  private requireAll():
    | { ok: true; careProp: WorldPropRecord; butt: WorldPropRecord; ditch: WorldPropRecord; trough: WorldPropRecord }
    | Failure {
    const care = this.requireProp(CARE_ID, "care");
    if (!care.ok) return care;
    const butt = this.requireProp(WATER_BUTT_ID, "water");
    if (!butt.ok) return butt;
    const ditch = this.requireProp(WATER_DITCH_ID, "water");
    if (!ditch.ok) return ditch;
    const trough = this.requireProp(TROUGH_ID, "trough");
    if (!trough.ok) return trough;
    return { ok: true, careProp: care.prop, butt: butt.prop, ditch: ditch.prop, trough: trough.prop };
  }

  private syncCare(careProp: WorldPropRecord): { state: CareStoredState; changed: boolean } {
    const state = toCareState(careProp);
    const now = this.now();
    const lastMs = Date.parse(state.last_tick_at);
    if (!Number.isFinite(lastMs)) {
      return { state: { ...state, last_tick_at: new Date(now).toISOString() }, changed: true };
    }
    const elapsed = Math.max(0, (now - lastMs) / 1000);
    if (elapsed <= 0) return { state, changed: false };
    const next = careValuesFromStored({ ...state, last_tick_at: new Date(lastMs).toISOString() }, now);
    const changed = Math.abs(next.thirst - state.thirst) > 0.0005 || Math.abs(next.hunger - state.hunger) > 0.0005;
    return {
      state: { ...state, ...next, last_tick_at: new Date(now).toISOString() },
      changed,
    };
  }

  private buildView(
    careProp: WorldPropRecord,
    careState: CareStoredState,
    butt: WorldPropRecord,
    ditch: WorldPropRecord,
    trough: WorldPropRecord,
  ): CareView {
    const troughState = toTroughState(trough);
    const thirst = round3(careState.thirst);
    const hunger = round3(careState.hunger);
    const waters: CareWaterView[] = [
      {
        prop_id: WATER_BUTT_ID,
        source: "butt",
        label: cleanText(butt.label, 60, "Roost water butt"),
        level: round3(waterLevel(butt)),
        cost: WATER_BUTT_COST,
        can_drink: waterLevel(butt) >= WATER_MIN_LEVEL,
      },
      {
        prop_id: WATER_DITCH_ID,
        source: "ditch",
        label: cleanText(ditch.label, 60, "Kitchen garden ditch"),
        level: round3(waterLevel(ditch)),
        cost: WATER_DITCH_COST,
        can_drink: waterLevel(ditch) >= WATER_MIN_LEVEL,
      },
    ];
    const troughView: CareTroughView = {
      prop_id: TROUGH_ID,
      label: cleanText(trough.label, 60, "Roost feed trough"),
      x: Number(trough.state?.x ?? 3),
      z: Number(trough.state?.z ?? -28),
      feed: troughState.feed,
      capacity: troughState.capacity,
      pocket_feed: troughState.pocket_feed,
      can_eat: troughState.feed > 0,
      can_fill: troughState.feed < troughState.capacity && troughState.pocket_feed > 0,
      can_empty: troughState.feed > 0,
    };
    return {
      prop_id: careProp.id,
      label: cleanText(careProp.label, 60, "Alder's thirst and hunger"),
      x: Number(careProp.state?.x ?? 0),
      z: Number(careProp.state?.z ?? -30),
      thirst,
      hunger,
      thresholds: { warn: CARE_WARN_THRESHOLD, slow: CARE_SLOW_THRESHOLD },
      effects: careEffects(thirst, hunger),
      warning: careWarning(thirst, hunger),
      waters,
      trough: troughView,
      updated_at: careProp.updated_at,
    };
  }

  private persistCare(
    careProp: WorldPropRecord,
    state: CareStoredState,
    actor: string,
  ): { ok: true; prop: WorldPropRecord } | Failure {
    const nowIso = new Date(this.now()).toISOString();
    const saved = this.props.setCareState(CARE_ID, state, { actor, now: nowIso });
    if (!saved.ok) {
      if (saved.error === "locked_zone") return { ok: false, error: "locked_zone", message: saved.message };
      if (saved.error === "not_found") return { ok: false, error: "not_found", message: saved.message };
      return { ok: false, error: "unavailable", message: saved.message };
    }
    return { ok: true, prop: saved.prop };
  }

  view(): CareViewResult {
    const all = this.requireAll();
    if (!all.ok) return all;
    const synced = this.syncCare(all.careProp);
    let careProp = all.careProp;
    if (synced.changed) {
      const saved = this.persistCare(all.careProp, synced.state, "care-tick");
      if (!saved.ok) return saved;
      careProp = saved.prop;
    }
    return {
      ok: true,
      prop: careProp,
      care: this.buildView(careProp, synced.state, all.butt, all.ditch, all.trough),
    };
  }

  drink(visitorId: string, source: CareWaterSource): CareActionResult {
    const visitor = cleanText(visitorId, 40, "visitor");
    const all = this.requireAll();
    if (!all.ok) return all;
    const waterProp = source === "butt" ? all.butt : all.ditch;
    const level = waterLevel(waterProp);
    if (level < WATER_MIN_LEVEL) {
      return {
        ok: false,
        error: "water_empty",
        message: source === "butt" ? "The water butt is empty." : "The ditch is too low to drink from.",
      };
    }
    const synced = this.syncCare(all.careProp);
    const cost = source === "butt" ? WATER_BUTT_COST : WATER_DITCH_COST;
    const nowIso = new Date(this.now()).toISOString();
    const nextCare: CareStoredState = {
      ...synced.state,
      thirst: round3(Math.max(0, synced.state.thirst - CARE_DRINK_RESTORE)),
      last_tick_at: nowIso,
      last_drink_at: nowIso,
    };
    const savedCare = this.persistCare(all.careProp, nextCare, visitor);
    if (!savedCare.ok) return savedCare;
    const savedWater = this.props.update(
      waterProp.id,
      { level: round3(Math.max(0, level - cost)) },
      { actor: visitor, now: nowIso },
    );
    if (!savedWater.ok) {
      if (savedWater.error === "locked_zone") return { ok: false, error: "locked_zone", message: savedWater.message };
      if (savedWater.error === "not_found") return { ok: false, error: "not_found", message: savedWater.message };
      return { ok: false, error: "unavailable", message: savedWater.message };
    }
    const care = this.buildView(
      savedCare.prop,
      nextCare,
      source === "butt" ? savedWater.prop : all.butt,
      source === "ditch" ? savedWater.prop : all.ditch,
      all.trough,
    );
    const where = source === "butt" ? "the Roost water butt" : "the kitchen garden ditch";
    return {
      ok: true,
      care,
      note: `Alder drank from ${where}. Thirst eased to ${carePercentText(care.thirst)}.`,
      changed_props: [savedCare.prop, savedWater.prop],
    };
  }

  eat(visitorId: string): CareActionResult {
    const visitor = cleanText(visitorId, 40, "visitor");
    const all = this.requireAll();
    if (!all.ok) return all;
    const troughState = toTroughState(all.trough);
    if (troughState.feed <= 0) {
      return { ok: false, error: "trough_empty", message: "The feed trough is empty. Refill it from Alder's pocket first." };
    }
    const synced = this.syncCare(all.careProp);
    const nowIso = new Date(this.now()).toISOString();
    const nextCare: CareStoredState = {
      ...synced.state,
      hunger: round3(Math.max(0, synced.state.hunger - CARE_EAT_RESTORE)),
      last_tick_at: nowIso,
      last_eat_at: nowIso,
    };
    const nextTrough: TroughStoredState = { ...troughState, feed: troughState.feed - 1 };
    const savedCare = this.persistCare(all.careProp, nextCare, visitor);
    if (!savedCare.ok) return savedCare;
    const savedTrough = this.props.setTroughState(TROUGH_ID, nextTrough, { actor: visitor, now: nowIso });
    if (!savedTrough.ok) {
      if (savedTrough.error === "locked_zone") return { ok: false, error: "locked_zone", message: savedTrough.message };
      if (savedTrough.error === "not_found") return { ok: false, error: "not_found", message: savedTrough.message };
      return { ok: false, error: "unavailable", message: savedTrough.message };
    }
    const care = this.buildView(savedCare.prop, nextCare, all.butt, all.ditch, savedTrough.prop);
    return {
      ok: true,
      care,
      note: `Alder ate from the feed trough. Hunger eased to ${carePercentText(care.hunger)}.`,
      changed_props: [savedCare.prop, savedTrough.prop],
    };
  }

  emptyTrough(visitorId: string): CareActionResult {
    const visitor = cleanText(visitorId, 40, "visitor");
    const all = this.requireAll();
    if (!all.ok) return all;
    const troughState = toTroughState(all.trough);
    if (troughState.feed <= 0) {
      return { ok: false, error: "trough_already_empty", message: "The feed trough is already empty." };
    }
    const nowIso = new Date(this.now()).toISOString();
    const synced = this.syncCare(all.careProp);
    let careProp = all.careProp;
    if (synced.changed) {
      const savedCare = this.persistCare(all.careProp, synced.state, "care-tick");
      if (!savedCare.ok) return savedCare;
      careProp = savedCare.prop;
    }
    const nextTrough: TroughStoredState = { ...troughState, feed: 0, last_emptied_at: nowIso };
    const savedTrough = this.props.setTroughState(TROUGH_ID, nextTrough, { actor: visitor, now: nowIso });
    if (!savedTrough.ok) {
      if (savedTrough.error === "locked_zone") return { ok: false, error: "locked_zone", message: savedTrough.message };
      if (savedTrough.error === "not_found") return { ok: false, error: "not_found", message: savedTrough.message };
      return { ok: false, error: "unavailable", message: savedTrough.message };
    }
    const care = this.buildView(careProp, synced.state, all.butt, all.ditch, savedTrough.prop);
    return {
      ok: true,
      care,
      note: "The feed trough is empty.",
      changed_props: [savedTrough.prop],
    };
  }

  fillTrough(visitorId: string): CareActionResult {
    const visitor = cleanText(visitorId, 40, "visitor");
    const all = this.requireAll();
    if (!all.ok) return all;
    const troughState = toTroughState(all.trough);
    if (troughState.feed >= troughState.capacity) {
      return { ok: false, error: "trough_full", message: "The feed trough is already full." };
    }
    if (troughState.pocket_feed <= 0) {
      return { ok: false, error: "pocket_empty", message: "Alder's pocket has no feed left." };
    }
    const nowIso = new Date(this.now()).toISOString();
    const synced = this.syncCare(all.careProp);
    let careProp = all.careProp;
    if (synced.changed) {
      const savedCare = this.persistCare(all.careProp, synced.state, "care-tick");
      if (!savedCare.ok) return savedCare;
      careProp = savedCare.prop;
    }
    const nextTrough: TroughStoredState = {
      ...troughState,
      feed: troughState.feed + 1,
      pocket_feed: troughState.pocket_feed - 1,
      last_filled_at: nowIso,
    };
    const savedTrough = this.props.setTroughState(TROUGH_ID, nextTrough, { actor: visitor, now: nowIso });
    if (!savedTrough.ok) {
      if (savedTrough.error === "locked_zone") return { ok: false, error: "locked_zone", message: savedTrough.message };
      if (savedTrough.error === "not_found") return { ok: false, error: "not_found", message: savedTrough.message };
      return { ok: false, error: "unavailable", message: savedTrough.message };
    }
    const care = this.buildView(careProp, synced.state, all.butt, all.ditch, savedTrough.prop);
    return {
      ok: true,
      care,
      note: `Alder filled the feed trough from his pocket (${nextTrough.pocket_feed} left in his pocket).`,
      changed_props: [savedTrough.prop],
    };
  }
}
