/**
 * Instrument reservations for the Sound Corner.
 *
 * One instrument can be held by one leader at a time. A duet may add exactly
 * one follower (Tik or a visitor) to the same slot; a third actor is refused
 * until the slot is released. All times are simulation milliseconds.
 */

export type MusicRole = "leader" | "follower";

export interface MusicReservationInput {
  instrument: string;
  actor: string;
  action: string;
  startedAtMs: number;
  endsAtMs: number;
}

export interface MusicReservation {
  instrument: string;
  leader: string;
  follower: string | null;
  follower_offset_ms: number;
  action: string;
  started_at_ms: number;
  ends_at_ms: number;
}

export interface MusicReservationSnapshot extends MusicReservation {
  duet: boolean;
}

export type ReserveResult =
  | { ok: true; reservation: MusicReservationSnapshot }
  | { ok: false; reason: "reserved"; holder: string };

function snapshot(reservation: MusicReservation): MusicReservationSnapshot {
  return {
    ...reservation,
    duet: reservation.follower !== null,
  };
}

export class MusicReservations {
  private readonly slots = new Map<string, MusicReservation>();

  /** Removes expired slots. */
  sweep(nowMs: number): void {
    for (const [instrument, reservation] of this.slots) {
      if (reservation.ends_at_ms <= nowMs) {
        // A follower may run a little longer than the leader's action.
        if (reservation.follower === null || reservation.ends_at_ms + reservation.follower_offset_ms <= nowMs) {
          this.slots.delete(instrument);
        }
      }
    }
  }

  reserve(input: MusicReservationInput): ReserveResult {
    this.sweep(input.startedAtMs);
    const existing = this.slots.get(input.instrument);
    if (existing && existing.leader !== input.actor) {
      return { ok: false, reason: "reserved", holder: existing.leader };
    }
    const reservation: MusicReservation = {
      instrument: input.instrument,
      leader: input.actor,
      follower: null,
      follower_offset_ms: 0,
      action: input.action,
      started_at_ms: input.startedAtMs,
      ends_at_ms: input.endsAtMs,
    };
    this.slots.set(input.instrument, reservation);
    return { ok: true, reservation: snapshot(reservation) };
  }

  /** Adds one follower to an existing leader's slot. Returns null when no duet is possible. */
  joinFollower(instrument: string, actor: string, offsetMs: number): MusicReservationSnapshot | null {
    const existing = this.slots.get(instrument);
    if (!existing) return null;
    if (existing.leader === actor || existing.follower !== null) return null;
    existing.follower = actor;
    existing.follower_offset_ms = Math.max(0, Math.round(offsetMs));
    return snapshot(existing);
  }

  /** Releases the instrument only for its leader. */
  release(instrument: string, actor: string): boolean {
    const existing = this.slots.get(instrument);
    if (!existing || existing.leader !== actor) return false;
    this.slots.delete(instrument);
    return true;
  }

  releaseByActor(actor: string): void {
    for (const [instrument, reservation] of this.slots) {
      if (reservation.leader === actor || reservation.follower === actor) this.slots.delete(instrument);
    }
  }

  isBusy(instrument: string, actor?: string): boolean {
    const existing = this.slots.get(instrument);
    if (!existing) return false;
    if (actor && existing.leader === actor) return false;
    return true;
  }

  get(instrument: string): MusicReservationSnapshot | null {
    const existing = this.slots.get(instrument);
    return existing ? snapshot(existing) : null;
  }

  list(): MusicReservationSnapshot[] {
    return [...this.slots.values()].map(snapshot);
  }
}
