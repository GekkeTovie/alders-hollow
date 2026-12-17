import * as THREE from "three";
import { cameraRadiusLimits, clampIslandPosition, normalizeJoystick } from "./worldMath";

export type CameraMode = "follow" | "orbit" | "walk";

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const DEFAULT_ORBIT_CENTER = new THREE.Vector3(0, 1.0, 1.2);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/**
 * Drie camerastanden:
 * - follow: volgt Alder op afstand, draaien/zoomen kan met muis of touch;
 * - orbit: vrije baan rond het stadje (of rond een gekozen locatie);
 * - walk: ooghoogte in het stadje, bewegen met WASD/pijltjes/joystick, omkijken met slepen.
 *
 * Pointer-events worden door TownScene op window-niveau opgevangen en via de
 * handleExternal*-methoden doorgegeven. Zo blijft slepen soepel als de HUD-laag
 * boven het canvas ligt en blijft er geen pointer-capture hangen na blur/cancel.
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
  private readonly orbitCenter = DEFAULT_ORBIT_CENTER.clone();
  private readonly desiredPos = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly walkPos = new THREE.Vector3(0, 0, -8);
  private walkYaw = 0.62;
  private walkPitch = 0.02;
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly moveVec = new THREE.Vector3();
  private readonly joystick = { x: 0, y: 0 };

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly lastPointer = new THREE.Vector2();
  private dragging = false;
  private lastPinch = 0;
  private readonly keys = new Set<string>();

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLCanvasElement) {
    this.camera = camera;
    this.dom = dom;
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.onKeyDown);
      window.addEventListener("keyup", this.onKeyUp);
      window.addEventListener("blur", this.onBlur);
    }
  }

  getMode(): CameraMode {
    return this.mode;
  }

  isDragging(): boolean {
    return this.dragging;
  }

  hasPointer(pointerId: number): boolean {
    return this.pointers.has(pointerId);
  }

  /** Externe bewegingsvector van de touch-joystick (-1..1). */
  setJoystick(x: number, y: number): void {
    const next = normalizeJoystick(x, y);
    this.joystick.x = next.x;
    this.joystick.y = next.y;
  }

  /**
   * Fallback-ingangen voor de HUD-laag die boven het canvas ligt. TownScene
   * roept deze aan voor pointer-events op het canvas en op de lege HUD-wrapper.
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

  private resetInteraction(): void {
    this.pointers.clear();
    this.dragging = false;
    this.lastPinch = 0;
    this.keys.clear();
  }

  /** Wissel van camerastand. `alderPosition` is nodig om direct goed in te zoomen. */
  setMode(mode: CameraMode, alderPosition?: THREE.Vector3): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.resetInteraction();

    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    if (mode === "orbit") {
      this.orbitCenter.copy(DEFAULT_ORBIT_CENTER);
      this.smoothCenter.copy(this.orbitCenter);
      this.smoothLook.copy(this.orbitCenter);
      this.radius = clamp(Math.max(this.radius, 34), 8, 34);
      this.elevation = clamp(Math.max(this.elevation, 0.58), 0.12, 1.2);
      this.snapCameraAround(this.orbitCenter);
    } else if (mode === "follow") {
      this.smoothCenter.set(alder.x, Math.max(0.2, alder.y) + 1.3, alder.z);
      this.smoothLook.copy(this.smoothCenter);
      this.radius = clamp(this.radius, 8, 24);
      this.snapCameraAround(this.smoothCenter);
    } else {
      this.placeWalkNearAlder(alder);
    }
  }

  /** Direct naar Alder (follow-stand), gebruikt door de "Naar Alder"-knop. */
  focusAlder(alderPosition?: THREE.Vector3): void {
    this.mode = "follow";
    this.resetInteraction();
    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    this.smoothCenter.set(alder.x, Math.max(0.2, alder.y) + 1.3, alder.z);
    this.smoothLook.copy(this.smoothCenter);
    this.radius = clamp(this.radius, 8, 24);
    this.snapCameraAround(this.smoothCenter);
  }

  /** Overzichtsstand rond het hele stadje. */
  focusOrbit(): void {
    this.mode = "orbit";
    this.resetInteraction();
    this.orbitCenter.copy(DEFAULT_ORBIT_CENTER);
    this.smoothCenter.copy(this.orbitCenter);
    this.smoothLook.copy(this.orbitCenter);
    this.radius = clamp(Math.max(this.radius, 34), 8, 34);
    this.elevation = clamp(Math.max(this.elevation, 0.58), 0.12, 1.2);
    this.snapCameraAround(this.orbitCenter);
  }

  /**
   * Ga snel naar een locatie: in walk-stand wandel je dichterbij en kijk je
   * ernaar; in follow/orbit centreert de camera op de locatie.
   */
  focusLocation(x: number, z: number): void {
    if (this.mode === "walk") {
      this.placeWalkNearLocation(x, z);
      return;
    }
    this.mode = "orbit";
    this.resetInteraction();
    this.orbitCenter.set(x, 1.0, z);
    this.smoothCenter.copy(this.orbitCenter);
    this.smoothLook.copy(this.orbitCenter);
    this.radius = 17.5;
    this.elevation = clamp(Math.max(this.elevation, 0.52), 0.12, 1.2);
    this.snapCameraAround(this.orbitCenter);
  }

  private placeWalkNearAlder(alder: THREE.Vector3): void {
    const back = 6.6;
    let wx = alder.x + Math.sin(this.theta) * back;
    let wz = alder.z + Math.cos(this.theta) * back;
    const bounded = clampIslandPosition(wx, wz, 17.0);
    wx = bounded.x;
    wz = bounded.z;
    this.walkPos.set(wx, 0, wz);
    this.walkYaw = Math.atan2(wx - alder.x, wz - alder.z);
    this.walkPitch = 0.04;
    this.applyWalkCamera(0);
  }

  private placeWalkNearLocation(x: number, z: number): void {
    const dx = x;
    const dz = z - 1;
    const length = Math.hypot(dx, dz) || 1;
    // Sta tussen het centrum en de locatie in, zodat je het object van voren ziet.
    const px = x - (dx / length) * 3.6;
    const pz = z - (dz / length) * 3.6;
    const bounded = clampIslandPosition(px, pz, 17.0);
    this.walkPos.set(bounded.x, 0, bounded.z);
    this.walkYaw = Math.atan2(-(x - bounded.x), -(z - bounded.z));
    this.walkPitch = 0.02;
    this.applyWalkCamera(0);
  }

  private applyWalkCamera(bob: number): void {
    this.camera.position.set(this.walkPos.x, 1.72 + bob, this.walkPos.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.walkPitch, this.walkYaw, 0);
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

    const joyX = this.joystick.x;
    const joyY = this.joystick.y;
    const limits = cameraRadiusLimits(this.mode);
    if (Math.abs(joyX) > 0.01) this.theta -= joyX * 1.8 * dt;
    if (Math.abs(joyY) > 0.01) {
      this.radius = clamp(this.radius * Math.exp(-joyY * 1.15 * dt), limits.min, limits.max);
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
    const keyForward =
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    const keyStrafe =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
    const rawForward = clamp(keyForward + this.joystick.y, -1, 1);
    const rawStrafe = clamp(keyStrafe + this.joystick.x, -1, 1);
    const magnitude = Math.hypot(rawForward, rawStrafe);
    const forwardInput = magnitude > 1 ? rawForward / magnitude : rawForward;
    const strafeInput = magnitude > 1 ? rawStrafe / magnitude : rawStrafe;
    const moving = magnitude > 0.06;

    if (moving) {
      this.forwardVec.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw));
      this.rightVec.set(Math.cos(this.walkYaw), 0, -Math.sin(this.walkYaw));
      this.moveVec
        .copy(this.forwardVec)
        .multiplyScalar(forwardInput)
        .addScaledVector(this.rightVec, strafeInput)
        .normalize()
        .multiplyScalar(Math.min(1, magnitude));
      const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 6.4 : 4.0;
      this.walkPos.addScaledVector(this.moveVec, speed * dt);
      const bounded = clampIslandPosition(this.walkPos.x, this.walkPos.z, 17.2);
      this.walkPos.x = bounded.x;
      this.walkPos.z = bounded.z;
    }

    const bob = moving ? Math.sin(performance.now() * 0.009) * 0.025 * Math.min(1, magnitude) : 0;
    this.applyWalkCamera(bob);
  }

  /* ----------------------------- Input events ----------------------------- */

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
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
        const limits = cameraRadiusLimits(this.mode);
        this.radius = clamp(this.radius * factor, limits.min, limits.max);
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
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (this.mode === "walk") return;
    event.preventDefault();
    const factor = Math.exp(event.deltaY * 0.0011);
    const limits = cameraRadiusLimits(this.mode);
    this.radius = clamp(this.radius * factor, limits.min, limits.max);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isTypingTarget(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (typeof document !== "undefined" && document.querySelector('[role="dialog"]')) return;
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
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.onKeyDown);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("blur", this.onBlur);
    }
    this.pointers.clear();
    this.keys.clear();
  }

  /** Kijkpositie van de bezoeker voor de mini-kaart. */
  getViewPosition(): { x: number; z: number; yaw: number } {
    if (this.mode === "walk") return { x: this.walkPos.x, z: this.walkPos.z, yaw: this.walkYaw };
    return { x: this.camera.position.x, z: this.camera.position.z, yaw: this.theta };
  }

  /** Huidige kijkrichting als eenheidsvector (voor eventuele HUD-hints). */
  getForward(): THREE.Vector3 {
    return this.forwardVec.set(-Math.sin(this.theta), 0, -Math.cos(this.theta)).clone();
  }
}
