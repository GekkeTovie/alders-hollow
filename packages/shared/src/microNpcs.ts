/**
 * Ambient micro-NPCs: two small, original Hollow dwellers with their own slow round
 * and a short neutral reaction when a visitor points close to them.
 * Position is a pure function of the absolute world minute, so the sim is
 * deterministic and needs no stored state.
 * All texts are neutral English and stay inside Alder's own Hollow.
 */

export type MicroNpcKind = "snail" | "moth";

export interface MicroNpcLoopPoint {
  x: number;
  z: number;
}

export interface MicroNpcDef {
  id: string;
  name: string;
  kind: MicroNpcKind;
  color: string;
  /** Closed loop of ground points walked or flown each cycle. */
  loop: MicroNpcLoopPoint[];
  /** World minutes for one full round. */
  cycle_minutes: number;
  /** Offset in world minutes so the rounds are not in step. */
  offset_minutes: number;
  /** Height above the ground in metres (snail near the ground, moth by the lantern). */
  hover_m: number;
  /** Short neutral line when the visitor points close by. */
  reaction: string;
}

/** A visitor point within this distance of a micro-NPC makes it react. */
export const MICRO_NPC_REACT_RADIUS = 3.5;
/** How long a reaction stays visible on the real clock. */
export const MICRO_NPC_REACTION_MS = 12_000;

export interface MicroNpcView {
  id: string;
  name: string;
  kind: MicroNpcKind;
  color: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  reaction: string | null;
}

export const MICRO_NPCS: MicroNpcDef[] = [
  {
    id: "moss",
    name: "Moss",
    kind: "snail",
    color: "#8A6A4A",
    // Slow round over the open plaza around the Offering Altar.
    loop: [
      { x: 4.2, z: 5 },
      { x: 2.1, z: 8.64 },
      { x: -2.1, z: 8.64 },
      { x: -4.2, z: 5 },
      { x: -2.1, z: 1.36 },
      { x: 2.1, z: 1.36 },
    ],
    cycle_minutes: 90,
    offset_minutes: 0,
    hover_m: 0.02,
    reaction: "Moss the snail pauses and lifts its feelers toward the spot.",
  },
  {
    id: "wick",
    name: "Wick",
    kind: "moth",
    color: "#D8C9A6",
    // Small flutter around the pond lantern.
    loop: [
      { x: -1.9, z: 32.5 },
      { x: -2.7, z: 33.89 },
      { x: -4.3, z: 33.89 },
      { x: -5.1, z: 32.5 },
      { x: -4.3, z: 31.11 },
      { x: -2.7, z: 31.11 },
    ],
    cycle_minutes: 6,
    offset_minutes: 2,
    hover_m: 2.3,
    reaction: "Wick the moth flutters once toward the spot, then drifts back to the lantern.",
  },
];

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/** Position and facing of a micro-NPC on its closed loop at an absolute world minute. */
export function microNpcPosition(def: MicroNpcDef, worldMinute: number): { x: number; z: number; yaw: number } {
  const points = def.loop;
  if (points.length === 0) return { x: 0, z: 0, yaw: 0 };
  if (points.length === 1) return { x: points[0]!.x, z: points[0]!.z, yaw: 0 };
  const segments: Array<{ ax: number; az: number; dx: number; dz: number; length: number }> = [];
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (length <= 0) continue;
    segments.push({ ax: a.x, az: a.z, dx, dz, length });
    total += length;
  }
  if (total <= 0) return { x: points[0]!.x, z: points[0]!.z, yaw: 0 };
  const cycle = Math.max(1e-6, def.cycle_minutes);
  const minute = Number.isFinite(worldMinute) ? worldMinute : 0;
  const phase = (((minute + def.offset_minutes) % cycle) + cycle) % cycle;
  let remaining = (phase / cycle) * total;
  for (const seg of segments) {
    if (remaining <= seg.length) {
      const t = remaining / seg.length;
      return {
        x: round3(seg.ax + seg.dx * t),
        z: round3(seg.az + seg.dz * t),
        yaw: Math.atan2(seg.dx, seg.dz),
      };
    }
    remaining -= seg.length;
  }
  const last = segments[segments.length - 1]!;
  return { x: round3(last.ax + last.dx), z: round3(last.az + last.dz), yaw: Math.atan2(last.dx, last.dz) };
}
