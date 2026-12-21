import * as THREE from "three";
import type { BridgeZone, Collider2D, DoorTrigger, DoorwayPortal, TownBounds, TownTerrain, WaterZone } from "@alders-hollow/shared";
import {
  TERRAIN_MAX_STEP_DOWN,
  TERRAIN_MAX_STEP_UP,
  V21_CAMERA_EYE_HEIGHT,
  V21_STEP_OVER_HEIGHT,
  clampToWorldBounds,
  isCircleFree,
  isWalkable,
  moveCircleV21,
  portalTriggerRadius,
  surfaceHeightAt,
} from "@alders-hollow/shared";
import { cameraRadiusLimits, normalizeJoystick } from "./worldMath";

export type CameraMode = "first" | "follow" | "orbit";

export interface CameraRoomInfo {
  entry: { x: number; z: number };
  outside: { x: number; z: number };
  colliders: Collider2D[];
  exit: DoorTrigger | null;
}

export interface CameraWorldBounds {
  bounds?: TownBounds;
  water?: WaterZone[];
  bridges?: BridgeZone[];
  /** Gedeelde buitenwereld-colliders (gebouwen, obstakels, lantaarns). */
  colliders?: Collider2D[];
  /** Terreinreliëf, brugdek en altaartrappen voor hoogtetraversie. */
  terrain?: TownTerrain;
  /** Deurtriggers buiten die naar een interieur leiden. */
  doors?: DoorTrigger[];
  /** Per gebouw: entreepunt, buitendeur, kamercolliders en binnentrigger. */
  rooms?: Record<string, CameraRoomInfo>;
  /** v2.1 doorway portals (exterior world point + interior room-local point). */
  portals?: DoorwayPortal[];
  /** Wordt aangeroepen bij binnenkomen/verlaten van een kamer. */
  onInteriorChange?: (buildingId: string | null) => void;
}

const PLAYER_RADIUS = 0.34;
/** v2.1 camera eye height (raised from 1.72). Floor/low-stone colliders account for it. */
export const CAMERA_EYE_HEIGHT = V21_CAMERA_EYE_HEIGHT;

const DEFAULT_BOUNDS: TownBounds = {
  minX: -100,
  maxX: 100,
  minZ: -70,
  maxZ: 75,
  width: 200,
  depth: 145,
  previous_width: 80,
  previous_depth: 58,
};
const DEFAULT_ORBIT_CENTER = new THREE.Vector3(0, 1.15, 3);
const FOLLOW_CENTER_HEIGHT = 1.45;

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
  private readonly colliders: Collider2D[];
  private readonly doors: DoorTrigger[];
  private readonly rooms?: Record<string, CameraRoomInfo>;
  private readonly portals: DoorwayPortal[];
  private readonly onInteriorChange?: (buildingId: string | null) => void;
  private readonly terrain?: TownTerrain;
  private readonly heightWorld: { bounds: TownBounds; water?: WaterZone[]; bridges?: BridgeZone[]; terrain?: TownTerrain };
  private readonly movementWorld: {
    bounds: TownBounds;
    water?: WaterZone[];
    bridges?: BridgeZone[];
    useTerrain: boolean;
    heightAt?: (x: number, z: number) => number;
    maxStepUp?: number;
    maxStepDown?: number;
  };
  private activeInterior: string | null = null;
  /** Kamer waar de follow-stand automatisch is binnengegaan (HUD blijft op follow). */
  private followInterior: string | null = null;
  private activePortalId: string | null = null;
  private doorArmed = true;
  private exitArmed = false;
  private mode: CameraMode = "first";

  private theta = 0.62;
  private elevation = 0.5;
  private radius = 15.5;

  private readonly smoothCenter = new THREE.Vector3(0, FOLLOW_CENTER_HEIGHT, -30);
  private readonly smoothLook = new THREE.Vector3(0, 1.2, -30);
  private readonly orbitCenter = DEFAULT_ORBIT_CENTER.clone();
  private readonly desiredPos = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly firstPos = new THREE.Vector3(0, 0, -27);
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
    this.colliders = world.colliders ?? [];
    this.doors = world.doors ?? [];
    this.rooms = world.rooms;
    this.portals = world.portals ?? [];
    this.onInteriorChange = world.onInteriorChange;
    this.terrain = world.terrain;
    this.heightWorld = { bounds: this.bounds, water: this.water, bridges: this.bridges, terrain: this.terrain };
    const inset = 0.9;
    this.movementWorld = {
      bounds: {
        ...this.bounds,
        minX: this.bounds.minX + inset,
        maxX: this.bounds.maxX - inset,
        minZ: this.bounds.minZ + inset,
        maxZ: this.bounds.maxZ - inset,
      },
      water: this.water,
      bridges: this.bridges,
      useTerrain: true,
      heightAt: (x, z) => this.outdoorFootHeight(x, z),
      maxStepUp: TERRAIN_MAX_STEP_UP,
      maxStepDown: TERRAIN_MAX_STEP_DOWN,
    };
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.onKeyDown);
      window.addEventListener("keyup", this.onKeyUp);
      window.addEventListener("blur", this.onBlur);
    }
  }

  getMode(): CameraMode {
    return this.mode;
  }

  getActiveInterior(): string | null {
    return this.activeInterior;
  }

  getActivePortalId(): string | null {
    return this.activePortalId;
  }

  private findPortal(buildingId: string | null | undefined): DoorwayPortal | null {
    if (!buildingId || this.portals.length === 0) return null;
    return (
      this.portals.find(
        (portal) => portal.building_id === buildingId || portal.room_id === buildingId || portal.id === buildingId,
      ) ?? null
    );
  }

  /** Eerste collider-vrije plek rond (x,z), zodat niemand in een muur of prop spawnt. */
  private nearestFreeSpot(
    x: number,
    z: number,
    colliders: Collider2D[],
    radius: number,
    checkTerrain: boolean,
  ): { x: number; z: number } {
    const fits = (px: number, pz: number): boolean => {
      if (checkTerrain) {
        const bounded = clampToWorldBounds(this.bounds, px, pz, 0.9);
        if (Math.abs(bounded.x - px) > 1e-6 || Math.abs(bounded.z - pz) > 1e-6) return false;
        if (this.water && this.bridges && !isWalkable({ bounds: this.bounds, water: this.water, bridges: this.bridges }, px, pz)) {
          return false;
        }
      }
      return isCircleFree(colliders, px, pz, radius);
    };
    if (fits(x, z)) return { x, z };
    for (let ring = 1; ring <= 24; ring += 1) {
      const r = ring * 0.2;
      const steps = ring <= 6 ? 12 : 24;
      for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        const px = x + Math.cos(angle) * r;
        const pz = z + Math.sin(angle) * r;
        if (fits(px, pz)) return { x: px, z: pz };
      }
    }
    return { x, z };
  }

  /** Stap een kamer binnen: eerste persoon op een vrije plek bij het entreepunt, kamer-colliders actief. */
  enterInterior(buildingId: string): boolean {
    const room = this.rooms?.[buildingId];
    if (!room) return false;
    const entry = this.nearestFreeSpot(room.entry.x, room.entry.z, room.colliders, PLAYER_RADIUS, false);
    this.mode = "first";
    this.activeInterior = buildingId;
    this.activePortalId = this.findPortal(buildingId)?.id ?? null;
    this.exitArmed = false;
    this.doorArmed = false;
    this.firstPos.set(entry.x, 0, entry.z);
    this.firstYaw = 0;
    this.firstPitch = 0.02;
    this.applyFirstCamera(0);
    this.onInteriorChange?.(buildingId);
    return true;
  }

  /**
   * Follow-stand: stap de kamer van Alder binnen zonder de logische camerastand
   * te wijzigen. De HUD blijft "Follow Alder" tonen; de kamer is het beeld.
   */
  enterInteriorForFollow(buildingId: string, focus?: THREE.Vector3): boolean {
    if (!this.rooms?.[buildingId]) return false;
    if (this.activeInterior === buildingId && this.followInterior === buildingId) return false;
    this.followInterior = buildingId;
    const ok = this.enterInterior(buildingId);
    if (!ok) {
      this.followInterior = null;
      return false;
    }
    // Kijk in de kamer meteen naar Alder in plaats van blind de deur in.
    if (focus) {
      const dx = focus.x - this.firstPos.x;
      const dz = focus.z - this.firstPos.z;
      if (Math.hypot(dx, dz) > 0.25) {
        this.firstYaw = Math.atan2(-dx, -dz);
        this.firstPitch = 0.06;
        this.applyFirstCamera(0);
      }
    }
    return true;
  }

  /** True als de huidige kamer automatisch via de follow-stand is geopend. */
  isFollowingInterior(): boolean {
    return this.followInterior !== null;
  }

  /** Follow-stand: verlaat de kamer en ga weer buiten om Alder heen staan. */
  exitFollowInterior(alderPosition?: THREE.Vector3): void {
    this.followInterior = null;
    if (this.activeInterior) this.exitInterior();
    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    this.setMode("follow", alder);
  }

  /** Stap via een portaal naar binnen (voor de deur-prompt of E-toets). */
  enterPortal(portalId: string): boolean {
    const portal =
      this.portals.find((item) => item.id === portalId || item.building_id === portalId) ?? null;
    if (!portal) return false;
    const buildingId = this.rooms?.[portal.building_id]
      ? portal.building_id
      : this.rooms?.[portal.room_id]
        ? portal.room_id
        : null;
    if (!buildingId) return false;
    return this.enterInterior(buildingId);
  }

  /** Dichtstbijzijnde buitendeur binnen loopafstand (voor de "Enter ..."-prompt). */
  getNearbyPortal(maxDistance = 4.2): DoorwayPortal | null {
    if (this.activeInterior || this.portals.length === 0) return null;
    let best: DoorwayPortal | null = null;
    let bestDist = maxDistance;
    for (const portal of this.portals) {
      const hasRoom = Boolean(this.rooms?.[portal.building_id] ?? this.rooms?.[portal.room_id]);
      if (!hasRoom) continue;
      const dist = Math.hypot(this.firstPos.x - portal.exterior.x, this.firstPos.z - portal.exterior.z);
      if (dist < bestDist) {
        bestDist = dist;
        best = portal;
      }
    }
    return best;
  }

  /** Ga weer naar buiten via de deur en zet de speler op een vrije plek bij het buitenpunt. */
  exitInterior(): void {
    if (!this.activeInterior) return;
    const room = this.rooms?.[this.activeInterior];
    const portal = this.findPortal(this.activeInterior);
    this.activeInterior = null;
    this.followInterior = null;
    this.activePortalId = null;
    this.exitArmed = false;
    this.doorArmed = false;
    if (portal) {
      const outside = this.nearestFreeSpot(portal.exterior.x, portal.exterior.z, this.colliders, PLAYER_RADIUS, true);
      this.firstPos.set(outside.x, 0, outside.z);
      this.firstYaw = Math.PI;
      this.firstPitch = 0.02;
    } else if (room) {
      const outside = this.nearestFreeSpot(room.outside.x, room.outside.z, this.colliders, PLAYER_RADIUS, true);
      this.firstPos.set(outside.x, 0, outside.z);
      this.firstYaw = Math.PI;
      this.firstPitch = 0.02;
    }
    this.firstPos.y = this.outdoorFootHeight(this.firstPos.x, this.firstPos.z);
    this.applyFirstCamera(0);
    this.onInteriorChange?.(null);
  }

  /** Alleen voor tests: zet de eerste-persoonspositie direct. */
  setFirstPosition(x: number, z: number): void {
    this.firstPos.set(x, this.activeInterior ? 0 : this.outdoorFootHeight(x, z), z);
    this.applyFirstCamera(0);
  }

  /** Loopvlakhoogte buiten: terrein, brugdek en altaartrappen. */
  private outdoorFootHeight(x: number, z: number): number {
    if (!this.terrain) return 0;
    return surfaceHeightAt(this.heightWorld, x, z);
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
    // Wie vanuit een kamer naar orbit/follow wisselt, verlaat eerst het interieur.
    if (this.activeInterior && mode !== "first") this.exitInterior();
    this.mode = mode;
    this.resetInteraction();

    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    if (mode === "orbit") {
      this.orbitCenter.copy(DEFAULT_ORBIT_CENTER);
      this.smoothCenter.copy(this.orbitCenter);
      this.smoothLook.copy(this.orbitCenter);
      this.radius = clamp(Math.max(this.radius, 70), 10, 120);
      this.elevation = clamp(Math.max(this.elevation, 0.62), 0.12, 1.2);
      this.snapCameraAround(this.orbitCenter);
    } else if (mode === "follow") {
      this.smoothCenter.set(alder.x, Math.max(0.2, alder.y) + FOLLOW_CENTER_HEIGHT, alder.z);
      this.smoothLook.copy(this.smoothCenter);
      this.radius = clamp(this.radius, 10, 45);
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
    if (this.activeInterior) this.exitInterior();
    this.mode = "follow";
    this.resetInteraction();
    const alder = alderPosition ?? this.smoothCenter.clone().setY(0);
    this.smoothCenter.set(alder.x, Math.max(0.2, alder.y) + FOLLOW_CENTER_HEIGHT, alder.z);
    this.smoothLook.copy(this.smoothCenter);
    this.radius = clamp(this.radius, 10, 45);
    this.snapCameraAround(this.smoothCenter);
  }

  /** Overzichtsstand rond de hele wereld. */
  focusOrbit(): void {
    if (this.activeInterior) this.exitInterior();
    this.mode = "orbit";
    this.resetInteraction();
    this.orbitCenter.copy(DEFAULT_ORBIT_CENTER);
    this.smoothCenter.copy(this.orbitCenter);
    this.smoothLook.copy(this.orbitCenter);
    this.radius = clamp(Math.max(this.radius, 70), 10, 120);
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
    this.radius = 28;
    this.elevation = clamp(Math.max(this.elevation, 0.54), 0.12, 1.2);
    this.snapCameraAround(this.orbitCenter);
  }

  private placeFirstSpotNear(x: number, z: number, targetX: number, targetZ: number): void {
    this.firstPos.set(x, this.outdoorFootHeight(x, z), z);
    this.firstYaw = Math.atan2(x - targetX, z - targetZ);
    this.firstPitch = 0.03;
    this.applyFirstCamera(0);
  }

  private placeFirstNearAlder(alder: THREE.Vector3): void {
    // Portret (mobiel 390 px) heeft een smalle horizontale kijkhoek: stap verder
    // terug zodat de wereld en Alder samen in beeld passen in plaats van een close-up.
    const domWidth = this.dom && typeof this.dom.clientWidth === "number" ? this.dom.clientWidth : 0;
    const domHeight = this.dom && typeof this.dom.clientHeight === "number" ? this.dom.clientHeight : 0;
    const aspect = domWidth > 1 && domHeight > 1 ? domWidth / domHeight : this.camera.aspect > 0 ? this.camera.aspect : 16 / 9;
    const back = aspect < 0.8 ? 5.5 + (0.8 - aspect) * 11 : 5.5;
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
    this.camera.position.set(this.firstPos.x, this.firstPos.y + CAMERA_EYE_HEIGHT + bob, this.firstPos.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.firstPitch, this.firstYaw, 0);
  }

  private snapCameraAround(center: THREE.Vector3): void {
    const ce = Math.cos(this.elevation);
    this.desiredPos.set(
      center.x + Math.sin(this.theta) * ce * this.radius,
      Math.max(0.9, center.y + Math.sin(this.elevation) * this.radius),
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
        Math.max(0.2, alderPosition.y) + FOLLOW_CENTER_HEIGHT,
        alderPosition.z,
      );
      this.smoothCenter.lerp(targetCenter, 1 - Math.exp(-5.5 * dt));
      center = this.smoothCenter;
    }

    const ce = Math.cos(this.elevation);
    this.desiredPos.set(
      center.x + Math.sin(this.theta) * ce * this.radius,
      Math.max(0.95, center.y + Math.sin(this.elevation) * this.radius),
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
      const dx = this.moveVec.x * step;
      const dz = this.moveVec.z * step;
      const collisionOptions = { eyeHeight: CAMERA_EYE_HEIGHT, stepOverHeight: V21_STEP_OVER_HEIGHT };
      if (this.activeInterior) {
        const room = this.rooms?.[this.activeInterior];
        const moved = moveCircleV21(
          room?.colliders ?? [],
          this.firstPos.x,
          this.firstPos.z,
          dx,
          dz,
          PLAYER_RADIUS,
          collisionOptions,
        );
        this.firstPos.x = moved.x;
        this.firstPos.z = moved.z;
      } else {
        const moved = moveCircleV21(
          this.colliders,
          this.firstPos.x,
          this.firstPos.z,
          dx,
          dz,
          PLAYER_RADIUS,
          { ...collisionOptions, world: this.movementWorld },
        );
        this.firstPos.x = moved.x;
        this.firstPos.z = moved.z;
        this.firstPos.y = this.outdoorFootHeight(moved.x, moved.z);
      }
    }
    // Check doorway portals every first-person frame, so entering/exiting is
    // also detected when Alder is placed exactly on a portal point.
    this.updateInteriorTriggers();

    const bob = moving ? Math.sin(performance.now() * 0.009) * 0.025 * Math.min(1, magnitude) : 0;
    this.applyFirstCamera(bob);
  }

  /** Buiten: deurportaal leidt naar de kamer. Binnen: portaal leidt naar buiten. */
  private updateInteriorTriggers(): void {
    if (this.activeInterior) {
      const room = this.rooms?.[this.activeInterior];
      const portal = this.findPortal(this.activeInterior);
      const exit = portal ? portal.interior : room?.exit;
      if (!exit) return;
      const dist = Math.hypot(this.firstPos.x - exit.x, this.firstPos.z - exit.z);
      if (dist > exit.radius + 0.25) this.exitArmed = true;
      const triggerRadius = portal ? portalTriggerRadius(portal, "interior") : Math.max(0.45, exit.radius * 0.65);
      if (this.exitArmed && dist <= triggerRadius) {
        this.exitInterior();
        return;
      }
      return;
    }
    if (this.portals.length > 0) {
      let anyNear = false;
      for (const portal of this.portals) {
        const buildingId = this.rooms?.[portal.building_id]
          ? portal.building_id
          : this.rooms?.[portal.room_id]
            ? portal.room_id
            : null;
        if (!buildingId) continue;
        const dist = Math.hypot(this.firstPos.x - portal.exterior.x, this.firstPos.z - portal.exterior.z);
        if (dist <= portalTriggerRadius(portal, "exterior") && this.doorArmed) {
          this.enterInterior(buildingId);
          return;
        }
        if (dist <= portal.exterior.radius + 0.72) anyNear = true;
      }
      if (!anyNear) this.doorArmed = true;
      return;
    }
    if (this.doors.length === 0) return;
    let anyNear = false;
    for (const door of this.doors) {
      const dist = Math.hypot(this.firstPos.x - door.x, this.firstPos.z - door.z);
      if (dist <= Math.max(0.45, door.radius * 0.72) && this.doorArmed && this.rooms?.[door.building_id]) {
        this.enterInterior(door.building_id);
        return;
      }
      if (dist <= door.radius + 0.72) anyNear = true;
    }
    if (!anyNear) this.doorArmed = true;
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
  getFirstPosition(): { x: number; y: number; z: number } {
    return { x: this.firstPos.x, y: this.firstPos.y, z: this.firstPos.z };
  }
}
