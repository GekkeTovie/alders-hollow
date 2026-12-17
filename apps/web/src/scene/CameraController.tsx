import * as THREE from "three";

export type CameraMode = "follow" | "orbit" | "walk";

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/**
 * Drie camerastanden:
 * - follow: volgt Alder op afstand, draaien/zoomen kan met muis of touch;
 * - orbit: vrije baan rond het stadje;
 * - walk: ooghoogte in het stadje, bewegen met WASD/pijltjes, omkijken met slepen.
 */
export class TownCameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly dom: HTMLCanvasElement;
  private mode: CameraMode = "follow";

  private theta = 0.62;
  private elevation = 0.5;
  private radius = 15.5;

  private readonly smoothCenter = new THREE.Vector3(0, 1.3, -12);
  private readonly smoothLook = new THREE.Vector3(0, 1.1, -12);
  private readonly orbitCenter = new THREE.Vector3(0, 1.0, 1.2);
  private readonly desiredPos = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly walkPos = new THREE.Vector3(0, 0, -8);
  private walkYaw = 0.62;
  private walkPitch = 0.02;
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly moveVec = new THREE.Vector3();

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly lastPointer = new THREE.Vector2();
  private dragging = false;
  private lastPinch = 0;
  private readonly keys = new Set<string>();

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLCanvasElement) {
    this.camera = camera;
    this.dom = dom;
    this.dom.addEventListener("pointerdown", this.onPointerDown);
    this.dom.addEventListener("pointermove", this.onPointerMove);
    this.dom.addEventListener("pointerup", this.onPointerUp);
    this.dom.addEventListener("pointercancel", this.onPointerUp);
    this.dom.addEventListener("pointerleave", this.onPointerLeave);
    this.dom.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  }

  getMode(): CameraMode {
    return this.mode;
  }

  /**
   * Fallback-ingangen voor wanneer een transparante HUD-laag boven het canvas
   * het eerste pointer/wheel-event ontvangt. Daarna neemt pointer capture het over.
   */
  handleExternalPointerDown(event: PointerEvent): void {
    this.onPointerDown(event);
  }

  handleExternalPointerMove(event: PointerEvent): void {
    this.onPointerMove(event);
  }

  handleExternalPointerUp(event: PointerEvent): void {
    this.onPointerUp(event);
  }

  handleExternalWheel(event: WheelEvent): void {
    this.onWheel(event);
  }

  isDragging(): boolean {
    return this.dragging;
  }

  /** Wissel van camerastand. `alderPosition` is nodig om direct goed in te zoomen. */
  setMode(mode: CameraMode, alderPosition?: THREE.Vector3): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.pointers.clear();
    this.dragging = false;
    this.lastPinch = 0;
    this.keys.clear();

    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    if (mode === "orbit") {
      this.smoothCenter.copy(this.orbitCenter);
      this.smoothLook.copy(this.orbitCenter);
      // Standaard op de ruimste stand, zodat alle acht locaties in één oogopslag passen.
      this.radius = clamp(Math.max(this.radius, 34), 8, 34);
      this.elevation = clamp(Math.max(this.elevation, 0.58), 0.12, 1.2);
      this.snapCameraAround(this.orbitCenter);
    } else if (mode === "follow") {
      this.smoothCenter.set(alder.x, Math.max(0.2, alder.y) + 1.3, alder.z);
      this.smoothLook.copy(this.smoothCenter);
      this.radius = clamp(this.radius, 8, 24);
      this.snapCameraAround(this.smoothCenter);
    } else {
      // Walk: zet de speler op ooghoogte een eind vóór Alder, met zicht op hem en het stadje.
      const back = 6.6;
      let wx = alder.x + Math.sin(this.theta) * back;
      let wz = alder.z + Math.cos(this.theta) * back;
      // Blijf binnen de randen van het eiland.
      const dx = wx;
      const dz = wz - 1;
      const dist = Math.hypot(dx, dz);
      const maxRadius = 17.0;
      if (dist > maxRadius) {
        const scale = maxRadius / dist;
        wx = dx * scale;
        wz = 1 + dz * scale;
      }
      this.walkPos.set(wx, 0, wz);
      this.walkYaw = Math.atan2(wx - alder.x, wz - alder.z);
      this.walkPitch = 0.04;
      this.camera.rotation.order = "YXZ";
      this.camera.position.set(this.walkPos.x, 1.72, this.walkPos.z);
      this.camera.rotation.set(this.walkPitch, this.walkYaw, 0);
    }
  }

  private snapCameraAround(center: THREE.Vector3): void {
    const ce = Math.cos(this.elevation);
    this.desiredPos.set(
      center.x + Math.sin(this.theta) * ce * this.radius,
      Math.max(0.7, center.y + Math.sin(this.elevation) * this.radius),
      center.z + Math.cos(this.theta) * ce * this.radius,
    );
    this.camera.position.copy(this.desiredPos);
    this.camera.lookAt(this.smoothLook);
  }

  update(dt: number, alderPosition: THREE.Vector3): void {
    dt = clamp(dt, 0.001, 0.05);

    if (this.mode === "walk") {
      this.updateWalk(dt);
      return;
    }

    let center: THREE.Vector3;
    if (this.mode === "orbit") {
      center = this.orbitCenter;
    } else {
      const targetCenter = this.lookTarget.set(
        alderPosition.x,
        Math.max(0.2, alderPosition.y) + 1.3,
        alderPosition.z,
      );
      this.smoothCenter.lerp(targetCenter, 1 - Math.exp(-5.5 * dt));
      center = this.smoothCenter;
    }

    const ce = Math.cos(this.elevation);
    this.desiredPos.set(
      center.x + Math.sin(this.theta) * ce * this.radius,
      Math.max(0.75, center.y + Math.sin(this.elevation) * this.radius),
      center.z + Math.cos(this.theta) * ce * this.radius,
    );

    this.camera.position.lerp(this.desiredPos, 1 - Math.exp(-7 * dt));
    const lookY = this.mode === "follow" ? 0.22 : 0;
    this.lookTarget.copy(center);
    this.lookTarget.y += lookY;
    this.smoothLook.lerp(this.lookTarget, 1 - Math.exp(-8 * dt));
    this.camera.lookAt(this.smoothLook);
  }

  private updateWalk(dt: number): void {
    const forwardInput =
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    const strafeInput =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);

    if (forwardInput !== 0 || strafeInput !== 0) {
      this.forwardVec.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw));
      this.rightVec.set(Math.cos(this.walkYaw), 0, -Math.sin(this.walkYaw));
      this.moveVec
        .copy(this.forwardVec)
        .multiplyScalar(forwardInput)
        .addScaledVector(this.rightVec, strafeInput)
        .normalize();
      const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 6.4 : 4.0;
      this.walkPos.addScaledVector(this.moveVec, speed * dt);
      // Blijf binnen de randen van het eiland (licht ovaal rond het stadje).
      const dx = this.walkPos.x;
      const dz = this.walkPos.z - 1;
      const dist = Math.hypot(dx, dz);
      const maxRadius = 17.2;
      if (dist > maxRadius) {
        const scale = maxRadius / dist;
        this.walkPos.x = dx * scale;
        this.walkPos.z = 1 + dz * scale;
      }
    }

    const bob = forwardInput !== 0 || strafeInput !== 0 ? Math.sin(performance.now() * 0.009) * 0.025 : 0;
    this.camera.position.set(this.walkPos.x, 1.72 + bob, this.walkPos.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.walkPitch, this.walkYaw, 0);
  }

  /* ----------------------------- Input events ----------------------------- */

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    try {
      this.dom.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optioneel */
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 1) {
      this.dragging = true;
      this.lastPointer.set(event.clientX, event.clientY);
      this.lastPinch = 0;
    } else if (this.pointers.size === 2) {
      const pts = Array.from(this.pointers.values());
      this.lastPinch = Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0));
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const stored = this.pointers.get(event.pointerId);
    if (!stored) return;
    stored.x = event.clientX;
    stored.y = event.clientY;

    if (this.pointers.size >= 2) {
      const pts = Array.from(this.pointers.values());
      const dist = Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0));
      if (this.lastPinch > 0 && this.mode !== "walk") {
        const factor = this.lastPinch / Math.max(dist, 1);
        this.radius = clamp(this.radius * factor, this.mode === "orbit" ? 8 : 7, this.mode === "orbit" ? 34 : 24);
      }
      this.lastPinch = dist;
      return;
    }

    if (!this.dragging) return;
    const dx = event.clientX - this.lastPointer.x;
    const dy = event.clientY - this.lastPointer.y;
    this.lastPointer.set(event.clientX, event.clientY);

    if (this.mode === "walk") {
      this.walkYaw -= dx * 0.0042;
      this.walkPitch = clamp(this.walkPitch - dy * 0.0032, -1.0, 0.8);
    } else {
      this.theta -= dx * 0.006;
      this.elevation = clamp(this.elevation + dy * 0.004, 0.12, 1.2);
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size === 0) {
      this.dragging = false;
      this.lastPinch = 0;
    } else if (this.pointers.size === 1) {
      const remaining = Array.from(this.pointers.values())[0];
      if (remaining) this.lastPointer.set(remaining.x, remaining.y);
      this.lastPinch = 0;
    }
    try {
      if (this.dom.hasPointerCapture(event.pointerId)) this.dom.releasePointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optioneel */
    }
  };

  private readonly onPointerLeave = (): void => {
    if (!this.dragging) this.lastPinch = 0;
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (this.mode === "walk") return;
    event.preventDefault();
    const factor = Math.exp(event.deltaY * 0.0011);
    const min = this.mode === "orbit" ? 8 : 7;
    const max = this.mode === "orbit" ? 34 : 24;
    this.radius = clamp(this.radius * factor, min, max);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isTypingTarget(event.target)) return;
    const code = event.code;
    if (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "ShiftLeft" ||
      code === "ShiftRight"
    ) {
      this.keys.add(code);
      if (
        this.mode === "walk" &&
        (code.startsWith("Arrow") || code === "KeyW" || code === "KeyA" || code === "KeyS" || code === "KeyD")
      ) {
        event.preventDefault();
      }
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.pointers.clear();
    this.dragging = false;
    this.lastPinch = 0;
  };

  dispose(): void {
    this.dom.removeEventListener("pointerdown", this.onPointerDown);
    this.dom.removeEventListener("pointermove", this.onPointerMove);
    this.dom.removeEventListener("pointerup", this.onPointerUp);
    this.dom.removeEventListener("pointercancel", this.onPointerUp);
    this.dom.removeEventListener("pointerleave", this.onPointerLeave);
    this.dom.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.pointers.clear();
    this.keys.clear();
  }

  /** Huidige kijkrichting als eenheidsvector (voor eventuele HUD-hints). */
  getForward(): THREE.Vector3 {
    return this.forwardVec.set(-Math.sin(this.theta), 0, -Math.cos(this.theta)).clone();
  }
}
