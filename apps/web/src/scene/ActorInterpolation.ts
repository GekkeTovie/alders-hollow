/**
 * Interpoleert de hoge-frequentie actor_posities (Alder en Tik) van de server.
 * Alleen positie en yaw; de rest van de scène-state komt uit de 1 Hz snapshot.
 */
export interface ActorPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Kamer-ID als de acteur binnen is, anders null. */
  roomId?: string | null;
  /** Gebouw-ID van het interieur waarin de acteur is. */
  buildingId?: string | null;
  /** Actie voor animatie (bijv. play_piano tijdens een prop-interactie). */
  action?: string | null;
  moving?: boolean;
}

export interface ActorPositionsPayload {
  sequence?: number;
  alder?: {
    position?: { x?: unknown; y?: unknown; z?: unknown };
    yaw?: unknown;
    room_id?: unknown;
    interior?: unknown;
    action?: unknown;
    interaction_action?: unknown;
    moving?: unknown;
  } | null;
  tik?: {
    position?: { x?: unknown; y?: unknown; z?: unknown };
    yaw?: unknown;
    mode?: unknown;
  } | null;
}

export interface ActorSample {
  alder: ActorPoint | null;
  tik: ActorPoint | null;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function shortestAngle(target: number, current: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function readActor(
  raw:
    | {
        position?: { x?: unknown; y?: unknown; z?: unknown };
        yaw?: unknown;
        room_id?: unknown;
        interior?: unknown;
        action?: unknown;
        interaction_action?: unknown;
        moving?: unknown;
      }
    | null
    | undefined,
  previous: ActorPoint | null,
): ActorPoint | null {
  if (!raw || !raw.position) return previous;
  const x = num(raw.position.x, previous?.x ?? 0);
  const y = num(raw.position.y, previous?.y ?? 0);
  const z = num(raw.position.z, previous?.z ?? 0);
  const yaw = num(raw.yaw, previous?.yaw ?? 0);
  const interior =
    raw.interior && typeof raw.interior === "object"
      ? (raw.interior as { building_id?: unknown; room_id?: unknown })
      : null;
  const roomId =
    typeof raw.room_id === "string" && raw.room_id.trim()
      ? raw.room_id.trim()
      : typeof interior?.room_id === "string"
        ? interior.room_id
        : null;
  const buildingId =
    typeof interior?.building_id === "string" && interior.building_id.trim()
      ? interior.building_id.trim()
      : null;
  const action =
    typeof raw.interaction_action === "string" && raw.interaction_action.trim()
      ? raw.interaction_action.trim()
      : typeof raw.action === "string" && raw.action.trim()
        ? raw.action.trim()
        : null;
  return {
    x,
    y,
    z,
    yaw,
    roomId,
    buildingId,
    action,
    moving: raw.moving === true,
  };
}

/** Houdt de laatste serverdoelen bij en geeft per frame een vloeiende positie. */
export class ActorPositionBuffer {
  private targetAlder: ActorPoint | null = null;
  private targetTik: ActorPoint | null = null;
  private smoothAlder: ActorPoint | null = null;
  private smoothTik: ActorPoint | null = null;
  private lastSequence = -1;

  push(payload: unknown): boolean {
    if (!payload || typeof payload !== "object") return false;
    const data = payload as ActorPositionsPayload;
    if (typeof data.sequence === "number" && data.sequence <= this.lastSequence) return false;
    if (typeof data.sequence === "number") this.lastSequence = data.sequence;
    if (data.alder) {
      const next = readActor(data.alder, this.targetAlder ?? this.smoothAlder);
      if (next) {
        const prev = this.targetAlder ?? this.smoothAlder;
        // Een grote sprong is een kamerwissel of slaapreset: niet langzaam door de kaart schuiven.
        if (prev && Math.hypot(next.x - prev.x, next.z - prev.z) > 25) this.smoothAlder = { ...next };
        this.targetAlder = next;
      }
    }
    if (data.tik) {
      const next = readActor(data.tik, this.targetTik ?? this.smoothTik);
      if (next) {
        const prev = this.targetTik ?? this.smoothTik;
        if (prev && Math.hypot(next.x - prev.x, next.z - prev.z) > 25) this.smoothTik = { ...next };
        this.targetTik = next;
      }
    }
    return true;
  }

  hasData(): boolean {
    return this.targetAlder !== null || this.targetTik !== null;
  }

  sample(dt: number): ActorSample {
    const safeDt = clamp(dt, 0.001, 0.05);
    const blend = 1 - Math.exp(-18 * safeDt);
    const yawBlend = 1 - Math.exp(-12 * safeDt);
    if (this.targetAlder) {
      if (!this.smoothAlder) this.smoothAlder = { ...this.targetAlder };
      const s = this.smoothAlder;
      const t = this.targetAlder;
      s.x += (t.x - s.x) * blend;
      s.y += (t.y - s.y) * blend;
      s.z += (t.z - s.z) * blend;
      s.yaw += shortestAngle(t.yaw, s.yaw) * yawBlend;
    }
    if (this.targetTik) {
      if (!this.smoothTik) this.smoothTik = { ...this.targetTik };
      const s = this.smoothTik;
      const t = this.targetTik;
      s.x += (t.x - s.x) * blend;
      s.y += (t.y - s.y) * blend;
      s.z += (t.z - s.z) * blend;
      s.yaw += shortestAngle(t.yaw, s.yaw) * yawBlend;
    }
    return {
      alder: this.smoothAlder ? { ...this.smoothAlder } : null,
      tik: this.smoothTik ? { ...this.smoothTik } : null,
    };
  }

  reset(): void {
    this.targetAlder = null;
    this.targetTik = null;
    this.smoothAlder = null;
    this.smoothTik = null;
    this.lastSequence = -1;
  }
}
