import * as THREE from "three";
import type { TownBounds, TownLayout, TownLocation } from "@alders-hollow/shared";
import { clampToWorldBounds, isWalkable } from "@alders-hollow/shared";

export type WorldPhaseKey = "day" | "dusk" | "night";


export interface WorldPhase {
  key: WorldPhaseKey;
  label: string;
  icon: string;
}

/** Hoogte van het punt boven Alder waar de gedachte-/praatbubbel hangt. */
export const ALDER_BUBBLE_HEIGHT = 4.05;

/** v2.1: wider field of view for the visitor camera (was 46). */
export const WORLD_CAMERA_FOV = 58;

const DEFAULT_MINUTE = 1080;

export function normalizeWorldMinute(minute: number): number {
  return ((Number.isFinite(minute) ? minute : DEFAULT_MINUTE) % 1440 + 1440) % 1440;
}

/** Wereldklok als leesbare HH:MM-string. */
export function formatWorldClock(minute: number): string {
  const total = Math.floor(normalizeWorldMinute(minute));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** Dag/schemer/nacht op basis van dezelfde grenzen als computeSky(). */
export function worldPhase(minute: number): WorldPhase {
  const t = normalizeWorldMinute(minute);
  if (t >= 575 && t < 940) return { key: "day", label: "Day", icon: "☀" };
  if ((t >= 405 && t < 575) || (t >= 940 && t < 1210)) return { key: "dusk", label: "Dusk", icon: "◐" };
  return { key: "night", label: "Night", icon: "☾" };
}

export interface OverlayProjection {
  x: number;
  y: number;
  inFront: boolean;
  visible: boolean;
}

/** Projecteer een wereldpunt naar pixelcoördinaten van het canvas/overlay. */
export function projectWorldToOverlay(
  point: THREE.Vector3,
  camera: THREE.Camera,
  width: number,
  height: number,
): OverlayProjection {
  const cameraSpace = point.clone().applyMatrix4(camera.matrixWorldInverse);
  const inFront = cameraSpace.z < 0;
  const ndc = point.clone().project(camera);
  const x = (ndc.x * 0.5 + 0.5) * width;
  const y = (-ndc.y * 0.5 + 0.5) * height;
  const visible = inFront && Math.abs(ndc.x) <= 1.15 && Math.abs(ndc.y) <= 1.25;
  return { x, y, inFront, visible };
}

/** Houd de bubbel binnen het zichtbare deel van de wereld, ook op 390 px. */
export function clampBubblePosition(
  x: number,
  y: number,
  width: number,
  height: number,
  options: { marginX?: number; minY?: number; bottomMargin?: number } = {},
): { x: number; y: number } {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const marginX = options.marginX ?? Math.min(150, Math.max(12, w / 2 - 6));
  const minY = options.minY ?? Math.min(190, Math.max(12, h - 12));
  const bottomMargin = options.bottomMargin ?? 12;
  const maxY = Math.max(minY, h - bottomMargin);
  return {
    x: Math.min(Math.max(x, marginX), Math.max(marginX, w - marginX)),
    y: Math.min(Math.max(y, minY), maxY),
  };
}

/** Wereldpunt boven Alder's hoofd (inclusief puntmuts). */
export function computeBubbleAnchor(position: { x: number; y: number; z: number }): THREE.Vector3 {
  return new THREE.Vector3(position.x, position.y + ALDER_BUBBLE_HEIGHT, position.z);
}

export type LocationPoint = Pick<TownLocation, "id" | "position">;

/** Dichtstbijzijnde locatie binnen maxDistance (x/z-vlak), of null. */
export function findNearbyLocation(
  locations: readonly LocationPoint[],
  x: number,
  z: number,
  maxDistance = 5,
): string | null {
  let bestId: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const location of locations) {
    const distance = Math.hypot(location.position.x - x, location.position.z - z);
    if (distance <= maxDistance && distance < bestDistance) {
      bestDistance = distance;
      bestId = location.id;
    }
  }
  return bestId;
}

/** Joystick-vector begrenzen tot een eenheidsvector met kleine deadzone. */
export function normalizeJoystick(x: number, y: number): { x: number; y: number } {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  const length = Math.hypot(safeX, safeY);
  if (length < 0.06) return { x: 0, y: 0 };
  if (length > 1) return { x: safeX / length, y: safeY / length };
  return { x: safeX, y: safeY };
}

/** Houd een loper binnen de ronde rand van het eiland. */
export function clampIslandPosition(
  x: number,
  z: number,
  maxRadius = 17.2,
  centerZ = 1,
): { x: number; z: number } {
  const dx = x;
  const dz = z - centerZ;
  const distance = Math.hypot(dx, dz);
  if (distance <= maxRadius || distance === 0) return { x, z };
  const scale = maxRadius / distance;
  return { x: dx * scale, z: centerZ + dz * scale };
}

/** Houd een loper binnen de rechthoekige wereldgrenzen (nieuwe 3x-wereld). */
export function clampWorldPosition(
  x: number,
  z: number,
  bounds: TownBounds,
  margin = 0.9,
): { x: number; z: number } {
  return clampToWorldBounds(bounds, x, z, margin);
}

/** Mag de bezoeker hier lopen? Binnen de grenzen en niet in het water, behalve op de brug. */
export function isPointWalkable(town: Pick<TownLayout, "bounds" | "water" | "bridges">, x: number, z: number): boolean {
  return isWalkable(town, x, z);
}

/** Zoomgrenzen per cameramodus. */
export function cameraRadiusLimits(mode: "first" | "follow" | "orbit"): { min: number; max: number } {
  return mode === "orbit" ? { min: 10, max: 120 } : { min: 7, max: 45 };
}
