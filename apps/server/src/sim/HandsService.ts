import type { HandName, HandsView, WorldPropRecord } from "@alders-hollow/shared";
import { WorldPropsState, type MovableState } from "./WorldPropsState";

export type HandsError =
  | "not_found"
  | "not_movable"
  | "already_held"
  | "worn"
  | "hand_full"
  | "hands_full"
  | "not_held"
  | "invalid_place"
  | "locked_zone"
  | "already_worn"
  | "not_worn"
  | "too_far"
  | "unavailable";

export type HandsResult =
  | { ok: true; prop: WorldPropRecord; view: HandsView }
  | { ok: false; error: HandsError; message: string };

type DropResult = { ok: true; props: WorldPropRecord[] } | { ok: false; error: HandsError; message: string };

const HANDS: HandName[] = ["left", "right"];
/** Alder must stand within this distance of a prop to pick it up or place it. */
export const HANDS_REACH = 4.5;

/**
 * Golf 3 two-hand slice: pick up, carry and place movable props from world_props_state without
 * an inventory. One prop per hand; a hat can also rest on Alder and return to a free hand.
 */
export class HandsService {
  private readonly props: WorldPropsState;
  private readonly alderPosition: () => { x: number; z: number };

  constructor(props: WorldPropsState, alderPosition: () => { x: number; z: number }) {
    this.props = props;
    this.alderPosition = alderPosition;
  }

  private alderPoint(): { x: number; z: number } {
    const raw = this.alderPosition();
    const x = Number(raw?.x);
    const z = Number(raw?.z);
    return { x: Number.isFinite(x) ? x : 0, z: Number.isFinite(z) ? z : 0 };
  }

  private distanceTo(x: number, z: number): number {
    const alder = this.alderPoint();
    return Math.hypot(alder.x - x, alder.z - z);
  }

  private movableProps(): WorldPropRecord[] {
    return this.props.list().filter((prop) => prop.kind === "item" || prop.kind === "hat");
  }

  private stateOf(prop: WorldPropRecord): MovableState {
    return this.props.movableState(prop) ?? { x: 0, z: 0, held_by: null, hand: null, worn_by: null };
  }

  private heldIn(visitorId: string, hand: HandName): WorldPropRecord | null {
    return (
      this.movableProps().find((prop) => {
        if (prop.kind !== "item" && prop.kind !== "hat") return false;
        const state = this.stateOf(prop);
        return state.held_by === visitorId && state.hand === hand;
      }) ?? null
    );
  }

  private freeHand(visitorId: string): HandName | null {
    for (const hand of HANDS) {
      if (!this.heldIn(visitorId, hand)) return hand;
    }
    return null;
  }

  view(visitorId: string): HandsView {
    const movable = this.movableProps();
    const left = movable.find((prop) => {
      const state = this.stateOf(prop);
      return state.held_by === visitorId && state.hand === "left";
    });
    const right = movable.find((prop) => {
      const state = this.stateOf(prop);
      return state.held_by === visitorId && state.hand === "right";
    });
    return {
      visitor_id: visitorId,
      hands: { left: left ?? null, right: right ?? null },
      hat_on_alder: movable.some((prop) => prop.kind === "hat" && this.stateOf(prop).worn_by === "alder"),
      movable_props: movable,
      alder: this.alderPoint(),
      reach: HANDS_REACH,
    };
  }

  pickup(visitorId: string, propId: string, hand?: HandName): HandsResult {
    const prop = this.props.get(propId);
    if (!prop) return { ok: false, error: "not_found", message: "Unknown movable prop." };
    if (prop.kind !== "item" && prop.kind !== "hat") {
      return { ok: false, error: "not_movable", message: "That prop cannot be picked up." };
    }
    const state = this.stateOf(prop);
    if (state.held_by) {
      return { ok: false, error: "already_held", message: "That prop is already being carried." };
    }
    if (state.worn_by) return { ok: false, error: "worn", message: "That hat is resting on Alder." };

    let target = hand ?? null;
    if (target) {
      if (this.heldIn(visitorId, target)) {
        return { ok: false, error: "hand_full", message: "That hand is already full." };
      }
    } else {
      target = this.freeHand(visitorId);
      if (!target) return { ok: false, error: "hands_full", message: "Both hands are already full." };
    }
    if (this.distanceTo(state.x, state.z) > HANDS_REACH) {
      return {
        ok: false,
        error: "too_far",
        message: `Alder is too far from that prop. Move Alder within ${HANDS_REACH} m to pick it up.`,
      };
    }

    const updated = this.props.setMovableState(
      prop.id,
      { ...state, held_by: visitorId, hand: target, worn_by: null },
      { actor: visitorId },
    );
    if (!updated.ok) {
      return {
        ok: false,
        error: updated.error === "locked_zone" ? "locked_zone" : updated.error === "not_found" ? "not_found" : "unavailable",
        message: updated.message,
      };
    }
    return { ok: true, prop: updated.prop, view: this.view(visitorId) };
  }

  place(visitorId: string, hand: HandName, x: number, z: number): HandsResult {
    const prop = this.heldIn(visitorId, hand);
    if (!prop) return { ok: false, error: "not_held", message: "That hand is empty." };
    const placement = this.props.validatePlacement(x, z, { ignorePropId: prop.id });
    if (!placement.ok) {
      return { ok: false, error: placement.error, message: placement.message };
    }
    if (this.distanceTo(x, z) > HANDS_REACH) {
      return {
        ok: false,
        error: "too_far",
        message: `Alder is too far from that spot. Place it within ${HANDS_REACH} m of Alder.`,
      };
    }
    const state = this.stateOf(prop);
    const updated = this.props.setMovableState(
      prop.id,
      { ...state, x, z, held_by: null, hand: null, worn_by: null },
      { actor: visitorId },
    );
    if (!updated.ok) {
      return { ok: false, error: updated.error === "locked_zone" ? "locked_zone" : "unavailable", message: updated.message };
    }
    return { ok: true, prop: updated.prop, view: this.view(visitorId) };
  }

  hat(visitorId: string, action: "put_on" | "take_off", hand?: HandName): HandsResult {
    const hats = this.movableProps().filter((prop) => prop.kind === "hat");
    if (action === "put_on") {
      let carried: WorldPropRecord | null = null;
      let carriedHand: HandName | null = null;
      for (const candidateHand of HANDS) {
        if (hand && candidateHand !== hand) continue;
        const held = this.heldIn(visitorId, candidateHand);
        if (held && held.kind === "hat") {
          carried = held;
          carriedHand = candidateHand;
          break;
        }
      }
      if (!carried || !carriedHand) {
        if (hats.some((hat) => this.stateOf(hat).worn_by === "alder")) {
          return { ok: false, error: "already_worn", message: "Alder is already wearing a hat." };
        }
        return { ok: false, error: "not_held", message: "Pick up a hat first." };
      }
      const updated = this.props.setMovableState(
        carried.id,
        { ...this.stateOf(carried), held_by: null, hand: null, worn_by: "alder" },
        { actor: visitorId },
      );
      if (!updated.ok) {
        return { ok: false, error: updated.error === "locked_zone" ? "locked_zone" : "unavailable", message: updated.message };
      }
      return { ok: true, prop: updated.prop, view: this.view(visitorId) };
    }

    const worn = hats.find((hat) => this.stateOf(hat).worn_by === "alder");
    if (!worn) return { ok: false, error: "not_worn", message: "Alder is not wearing a hat." };
    let target = hand ?? null;
    if (target) {
      if (this.heldIn(visitorId, target)) return { ok: false, error: "hand_full", message: "That hand is already full." };
    } else {
      target = this.freeHand(visitorId);
      if (!target) return { ok: false, error: "hands_full", message: "Both hands are already full." };
    }
    const updated = this.props.setMovableState(
      worn.id,
      { ...this.stateOf(worn), held_by: visitorId, hand: target, worn_by: null },
      { actor: visitorId },
    );
    if (!updated.ok) {
      return { ok: false, error: updated.error === "locked_zone" ? "locked_zone" : "unavailable", message: updated.message };
    }
    return { ok: true, prop: updated.prop, view: this.view(visitorId) };
  }

  /** Drop everything this visitor holds at a valid spot near each prop's last resting place. */
  dropAll(visitorId: string): DropResult {
    const held = this.movableProps().filter((prop) => this.stateOf(prop).held_by === visitorId);
    if (held.length === 0) return { ok: true, props: [] };
    const dropped: WorldPropRecord[] = [];
    for (const prop of held) {
      const state = this.stateOf(prop);
      const spot = this.findDropSpot(prop.id, state.x, state.z);
      if (!spot) return { ok: false, error: "invalid_place", message: "Could not find a free spot to drop that prop." };
      const updated = this.props.setMovableState(
        prop.id,
        { x: spot.x, z: spot.z, held_by: null, hand: null, worn_by: null },
        { actor: visitorId },
      );
      if (!updated.ok) {
        return { ok: false, error: updated.error === "locked_zone" ? "locked_zone" : "unavailable", message: updated.message };
      }
      dropped.push(updated.prop);
    }
    return { ok: true, props: dropped };
  }

  private findDropSpot(propId: string, x: number, z: number): { x: number; z: number } | null {
    const fits = (px: number, pz: number): boolean =>
      this.props.validatePlacement(px, pz, { ignorePropId: propId }).ok;
    if (fits(x, z)) return { x, z };
    for (let ring = 1; ring <= 32; ring += 1) {
      const radius = ring * 0.5;
      const steps = ring <= 6 ? 12 : 24;
      for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        const px = x + Math.cos(angle) * radius;
        const pz = z + Math.sin(angle) * radius;
        if (fits(px, pz)) return { x: px, z: pz };
      }
    }
    return null;
  }
}
