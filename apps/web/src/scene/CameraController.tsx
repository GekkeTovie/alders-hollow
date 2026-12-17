import * as THREE from "three";
import type { BridgeZone, TownBounds, WaterZone } from "@alders-hollow/shared";
import { clampToWorldBounds, isWalkable } from "@alders-hollow/shared";
import { cameraRadiusLimits, normalizeJoystick } from "./worldMath";

export type CameraMode = "first" | "follow" | "orbit";

export interface CameraWorldBounds {
  bounds?: TownBounds;
  water?: WaterZone[];
  bridges?: BridgeZone[];
}

const DEFAULT_BOUNDS: TownBounds = {
  minX: -22,
  maxX: 22,
  minZ: -18.5,
  maxZ: 20.5,
  width: 44,
  depth: 39,
  previous_width: 22,
  previous_depth: 26,
};
const DEFAULT_ORBIT_CENTER = new THREE.Vector3(0, 1.0, 1.2);
const EYE_HEIGHT = 1.72;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/**
 * Drie camerastanden:
 * - first: ooghoogte in de wereld (standaard), bewegen met WASD/pijltjes/joystick,
 *   omkijken met slepen; binnen de wereldgrenzen en niet door het water (behalve op de brug);
 * - follow: volgt Alder op afstand, draaien/zoomen kan met muis of touch;
 * - orbit: vrije baan rond de wereld (of rond een gekozen locatie).
 *
 * Pointer-events worden door TownScene op window-niveau opgevangen en via de
 * handleExternal*-methoden doorgegeven. Zo blijft slepen soepel als de HUD-laag
 * boven het canvas ligt en blijft er geen pointer-capture hangen na blur/cancel.
 */
export class TownCameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly dom: HTMLCanvasElement;
  private readonly bounds: TownBounds;
  private readonly water?: WaterZone[];
  private readonly bridges?: BridgeZone[];
  private mode: CameraMode = "first";

  private theta = 0.62;
  private elevation = 0.5;
  private radius = 15.5;

  private readonly smoothCenter = new THREE.Vector3(0, 1.3, -12);
  private readonly smoothLook = new THREE.Vector3(0, 1.1, -12);
  private readonly orbitCenter = DEFAULT_ORBIT_CENTER.clone();
  private readonly desiredPos = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly firstPos = new THREE.Vector3(0, 0, -8);
  private firstYaw = 0.62;
  private firstPitch = 0.02;
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly moveVec = new THREE.Vector3();
  private readonly joystick = { x: 0, y: 0 };

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly lastPointer = new THREE.Vector2();
  private dragging = false;
  private lastPinch = 0;
  private readonly keys = new Set<string>();

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLCanvasElement, world: CameraWorldBounds = {}) {
    this.camera = camera;
    this.dom = dom;
    this.bounds = world.bounds ?? DEFAULT_BOUNDS;
    this.water = world.water;
    this.bridges = world.bridges;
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

  /** Mag de bezoeker op (x,z) staan? Binnen de grenzen en droog (of op de brug). */
  private canStand(x: number, z: number): boolean {
    const bounded = clampToWorldBounds(this.bounds, x, z, 0.9);
    if (Math.abs(bounded.x - x) > 1e-6 || Math.abs(bounded.z - z) > 1e-6) return false;
    if (!this.water || !this.bridges) return true;
    return isWalkable(
      { bounds: this.bounds, water: this.water, bridges: this.bridges },
      bounded.x,
      bounded.z,
    );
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
      this.radius = clamp(Math.max(this.radius, 36), 10, 52);
      this.elevation = clamp(Math.max(this.elevation, 0.62), 0.12, 1.2);
      this.snapCameraAround(this.orbitCenter);
    } else if (mode === "follow") {
      this.smoothCenter.set(alder.x, Math.max(0.2, alder.y) + 1.3, alder.z);
      this.smoothLook.copy(this.smoothCenter);
      this.radius = clamp(this.radius, 10, 28);
      this.snapCameraAround(this.smoothCenter);
    } else {
      this.placeFirstNearAlder(alder);
    }
  }

  /** Zet de eerste-persoonscamera direct bij Alder neer (ook als de modus al "first" is). */
  placeFirst(alderPosition?: THREE.Vector3): void {
    this.mode = "first";
    this.resetInteraction();
    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    this.placeFirstNearAlder(alder);
  }

  /** Direct naar Alder (follow-stand). */
  focusAlder(alderPosition?: THREE.Vector3): void {
    this.mode = "follow";
    this.resetInteraction();
    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    this.smoothCenter.set(alder.x, Math.max(0.2, alder.y) + 1.3, alder.z);
    this.smoothLook.copy(this.smoothCenter);
    this.radius = clamp(this.radius, 10, 28);
    this.snapCameraAround(this.smoothCenter);
  }

  /** Overzichtsstand rond de hele wereld. */
  focusOrbit(): void {
    this.mode = "orbit";
    this.resetInteraction();
    this.orbitCenter.copy(DEFAULT_ORBIT_CENTER);
    this.smoothCenter.copy(this.orbitCenter);
    this.smoothLook.copy(this.orbitCenter);
    this.radius = clamp(Math.max(this.radius, 38), 10, 52);
    this.elevation = clamp(Math.max(this.elevation, 0.64), 0.12, 1.2);
    this.snapCameraAround(this.orbitCenter);
  }

  /**
   * Ga snel naar een locatie: in first-stand wandel je dichterbij en kijk je
   * ernaar; in follow/orbit centreert de camera op de locatie.
   */
  focusLocation(x: number, z: number): void {
    if (this.mode === "first") {
      this.placeFirstNearLocation(x, z);
      return;
    }
    this.mode = "orbit";
    this.resetInteraction();
    this.orbitCenter.set(x, 1.0, z);
    this.smoothCenter.copy(this.orbitCenter);
    this.smoothLook.copy(this.orbitCenter);
    this.radius = 22;
    this.elevation = clamp(Math.max(this.elevation, 0.54), 0.12, 1.2);
    this.snapCameraAround(this.orbitCenter);
  }

  private placeFirstSpotNear(x: number, z: number, targetX: number, targetZ: number): void {
    this.firstPos.set(x, 0, z);
    this.firstYaw = Math.atan2(x - targetX, z - targetZ);
    this.firstPitch = 0.03;
    this.applyFirstCamera(0);
  }

  private placeFirstNearAlder(alder: THREE.Vector3): void {
    const back = 5.5;
    const base = clampToWorldBounds(this.bounds, alder.x + Math.sin(this.theta) * back, alder.z + Math.cos(this.theta) * back, 1.2);
    let px = base.x;
    let pz = base.z;
    if (!this.canStand(px, pz)) {
      // Zoek een droge plek tussen Alder en het centrum van de wereld.
      for (let t = 0.2; t <= 1; t += 0.2) {
        const tx = alder.x + (0 - alder.x) * t * 0.35;
        const tz = alder.z + (1 - alder.z) * t * 0.35;
        if (this.canStand(tx, tz)) {
          px = tx;
          pz = tz;
          break;
        }
      }
      if (!this.canStand(px, pz)) {
        const fallback = clampToWorldBounds(this.bounds, 0.6, 0, 1.2);
        px = fallback.x;
        pz = fallback.z;
      }
    }
    this.placeFirstSpotNear(px, pz, alder.x, alder.z);
  }

  private placeFirstNearLocation(x: number, z: number): void {
    const center = { x: 0, z: 1 };
    const dx = x - center.x;
    const dz = z - center.z;
    const length = Math.hypot(dx, dz) || 1;
    // Sta tussen het centrum en de locatie in, zodat je het object van voren ziet.
    let px = x - (dx / length) * 3.8;
    let pz = z - (dz / length) * 3.8;
    const bounded = clampToWorldBounds(this.bounds, px, pz, 1.2);
    px = bounded.x;
    pz = bounded.z;
    if (!this.canStand(px, pz)) {
      // Schot voor de wal: dichter naar het centrum tot het droog is.
      for (let t = 0.1; t <= 1; t += 0.1) {
        const tx = px + (center.x - px) * t;
        const tz = pz + (center.z - pz) * t;
        const b = clampToWorldBounds(this.bounds, tx, tz, 1.2);
        if (this.canStand(b.x, b.z)) {
          px = b.x;
          pz = b.z;
          break;
        }
      }
    }
    this.placeFirstSpotNear(px, pz, x, z);
  }

  private applyFirstCamera(bob: number): void {
    this.camera.position.set(this.firstPos.x, EYE_HEIGHT + bob, this.firstPos.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.firstPitch, this.firstYaw, 0);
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

    if (this.mode === "first") {
      this.updateFirst(dt);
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

  private updateFirst(dt: number): void {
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
      this.forwardVec.set(-Math.sin(this.firstYaw), 0, -Math.cos(this.firstYaw));
      this.rightVec.set(Math.cos(this.firstYaw), 0, -Math.sin(this.firstYaw));
      this.moveVec
        .copy(this.forwardVec)
        .multiplyScalar(forwardInput)
        .addScaledVector(this.rightVec, strafeInput)
        .normalize()
        .multiplyScalar(Math.min(1, magnitude));
      const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 6.4 : 4.0;
      const step = speed * dt;
      const nx = this.firstPos.x + this.moveVec.x * step;
      const nz = this.firstPos.z + this.moveVec.z * step;
      if (this.canStand(nx, nz)) {
        this.firstPos.x = nx;
        this.firstPos.z = nz;
      } else if (this.canStand(nx, this.firstPos.z)) {
        this.firstPos.x = nx;
      } else if (this.canStand(this.firstPos.x, nz)) {
        this.firstPos.z = nz;
      }
    }

    const bob = moving ? Math.sin(performance.now() * 0.009) * 0.025 * Math.min(1, magnitude) : 0;
    this.applyFirstCamera(bob);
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
      if (this.lastPinch > 0 && this.mode !== "first") {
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

    if (this.mode === "first") {
      this.firstYaw -= dx * 0.0042;
      this.firstPitch = clamp(this.firstPitch - dy * 0.0032, -1.0, 0.8);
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
    if (this.mode === "first") return;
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
        this.mode === "first" &&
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
    if (this.mode === "first") return { x: this.firstPos.x, z: this.firstPos.z, yaw: this.firstYaw };
    return { x: this.camera.position.x, z: this.camera.position.z, yaw: this.theta };
  }

  /** Huidige kijkrichting als eenheidsvector (voor eventuele HUD-hints). */
  getForward(): THREE.Vector3 {
    return this.forwardVec.set(-Math.sin(this.theta), 0, -Math.cos(this.theta)).clone();
  }

  /** Alleen voor tests/diagnose: huidige eerste-persoonspositie. */
  getFirstPosition(): { x: number; z: number } {
    return { x: this.firstPos.x, z: this.firstPos.z };
  }
}
