/**
 * Pure helpers for the world HUD: joystick, shortcuts, minimap and day/night.
 * No DOM or React dependencies, so they can be tested in isolation.
 */

export type CameraMode = "first" | "follow" | "orbit";
export type FocusTarget = "alder" | "orbit" | "location";

export interface FocusRequest {
  seq: number;
  target: FocusTarget;
  locationId?: string;
}

export interface JoystickVector {
  x: number;
  y: number;
}

export interface ViewerState {
  viewerX: number;
  viewerZ: number;
  viewerYaw: number;
  alderX: number;
  alderZ: number;
  mode: CameraMode;
  nearbyLocationId: string | null;
  hoveredLocationId?: string | null;
  /** Active interior room of the player (null when outside). */
  interior?: { building_id: string; name_nl: string; prop_id: string | null } | null;
}

export interface WorldContextMenuInfo {
  clientX: number;
  clientY: number;
  locationId: string | null;
  alder: boolean;
}

export interface InteriorInteractInfo {
  buildingId: string;
  propId: string;
  propName: string;
  interactionLabel: string;
}

/** A spot in front of the viewer on the ground: forward is (-sin(yaw), -cos(yaw)). */
export function pointTarget(
  viewer: Pick<ViewerState, "viewerX" | "viewerZ" | "viewerYaw">,
  distance = 4,
): { x: number; z: number } {
  const safeDistance = Number.isFinite(distance) ? Math.max(0.5, Math.min(20, distance)) : 4;
  const yaw = Number.isFinite(viewer.viewerYaw) ? viewer.viewerYaw : 0;
  return {
    x: Math.round((viewer.viewerX - Math.sin(yaw) * safeDistance) * 100) / 100,
    z: Math.round((viewer.viewerZ - Math.cos(yaw) * safeDistance) * 100) / 100,
  };
}

/** Ripple animation for a visitor point: grows from 1 to 6 while fading out over the duration. */
export function rippleFrame(ageSeconds: number, durationSeconds = 1.4): { visible: boolean; scale: number; opacity: number } {
  const duration = Number.isFinite(durationSeconds) && durationSeconds > 0.1 ? durationSeconds : 1.4;
  const age = Number.isFinite(ageSeconds) ? ageSeconds : 0;
  if (age < 0 || age >= duration) return { visible: false, scale: 1, opacity: 0 };
  const progress = age / duration;
  return { visible: true, scale: 1 + progress * 5, opacity: 0.85 * Math.pow(1 - progress, 1.4) };
}

export interface WorldSceneExtras {
  joystick?: JoystickVector | null;
  focusRequest?: FocusRequest | null;
  selectedLocationId?: string | null;
  onViewerState?: (state: ViewerState) => void;
  onContextMenu?: (info: WorldContextMenuInfo) => void;
  /** E pressed on an interior prop: opens the visitor action for that room. */
  onInteriorInteract?: (info: InteriorInteractInfo) => void;
}

export type WorldShortcut =
  | "fullscreen"
  | "toggle-ui"
  | "map"
  | "interact"
  | "cycle-camera"
  | "camera-first"
  | "camera-follow"
  | "camera-orbit"
  | "escape";

export interface ShortcutInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export const WORLD_SHORTCUT_HINTS = [
  "WASD to walk",
  "drag to look",
  "E to interact",
  "F fullscreen",
  "M map",
  "C camera",
] as const;

const CAMERA_ORDER: CameraMode[] = ["first", "follow", "orbit"];

/** Normalizes a joystick vector with deadzone into a unit vector (-1..1). */
export function normalizeJoystick(x: number, y: number, deadzone = 0.12): JoystickVector {
  const nx = Number.isFinite(x) ? x : 0;
  const ny = Number.isFinite(y) ? y : 0;
  const magnitude = Math.hypot(nx, ny);
  if (magnitude === 0 || magnitude <= deadzone) return { x: 0, y: 0 };
  const clamped = Math.min(1, magnitude);
  const safeDeadzone = Math.min(0.95, Math.max(0, deadzone));
  const rescaled = Math.min(1, (clamped - safeDeadzone) / Math.max(0.0001, 1 - safeDeadzone));
  return { x: (nx / magnitude) * rescaled, y: (ny / magnitude) * rescaled };
}

/** Joystick to walking input: y = forward, x = strafe. */
export function joystickToInput(vector: JoystickVector | null | undefined, deadzone = 0.05): { forward: number; strafe: number } {
  if (!vector) return { forward: 0, strafe: 0 };
  const normalized = normalizeJoystick(vector.x, vector.y, deadzone);
  return { forward: normalized.y, strafe: normalized.x };
}

export function cycleCameraMode(mode: CameraMode): CameraMode {
  const index = CAMERA_ORDER.indexOf(mode);
  return CAMERA_ORDER[(index + 1) % CAMERA_ORDER.length] ?? "first";
}

export function cameraModeLabel(mode: CameraMode): string {
  if (mode === "first") return "First person";
  if (mode === "orbit") return "Free orbit";
  return "Follow Alder";
}

/** Maps a keyboard event to a world action; modifier keys block everything. */
export function resolveWorldShortcut(input: ShortcutInput): WorldShortcut | null {
  if (input.ctrlKey || input.metaKey || input.altKey) return null;
  const key = input.key.trim().toLowerCase();
  if (!key) return null;
  switch (key) {
    case "f":
      return "fullscreen";
    case "h":
      return "toggle-ui";
    case "m":
      return "map";
    case "e":
      return "interact";
    case "c":
      return "cycle-camera";
    case "1":
      return "camera-first";
    case "2":
      return "camera-follow";
    case "3":
      return "camera-orbit";
    case "escape":
    case "esc":
      return "escape";
    default:
      return null;
  }
}

export function cameraModeForShortcut(shortcut: WorldShortcut | null): CameraMode | null {
  if (shortcut === "camera-first") return "first";
  if (shortcut === "camera-follow") return "follow";
  if (shortcut === "camera-orbit") return "orbit";
  return null;
}

/** Creates a new focus request with an increasing sequence number, consumed once by the scene. */
export function nextFocusRequest(previous: FocusRequest | null | undefined, target: FocusTarget, locationId?: string): FocusRequest {
  const seq = (previous?.seq ?? 0) + 1;
  if (target === "location") {
    return locationId ? { seq, target, locationId } : { seq, target: "alder" };
  }
  return { seq, target };
}

export interface DayPhase {
  label: string;
  icon: "sun" | "moon" | "dusk";
  isNight: boolean;
}

/** HUD label for the world clock pace and real length of one world day. */
export function worldPaceLabel(timeScale: number): string {
  const safe = Number.isFinite(timeScale) && timeScale > 0 ? timeScale : 1;
  const pace = Math.abs(safe - 1) < 0.011 ? "1:1" : `×${String(Number(safe.toFixed(2)))}`;
  const hours = 24 / safe;
  const rounded = Math.round(hours);
  const day = Math.abs(hours - rounded) < 0.05 ? `${rounded} h/day` : `${hours.toFixed(1)} h/day`;
  return `Pace ${pace} · ${day}`;
}

export function normalizeWorldMinute(minute: number): number {
  if (!Number.isFinite(minute)) return 0;
  return ((minute % 1440) + 1440) % 1440;
}

/** Progress of the 24-hour day, 0 = midnight, 1 = end of day. */
export function dayProgress(minute: number): number {
  return normalizeWorldMinute(minute) / 1440;
}

/** Phase of the day using the same boundaries as the sky in WorldProps. */
export function dayPhase(minute: number): DayPhase {
  const m = normalizeWorldMinute(minute);
  if (m < 295) return { label: "Night", icon: "moon", isNight: true };
  if (m < 575) return { label: "Dawn", icon: "dusk", isNight: false };
  if (m < 940) return { label: "Day", icon: "sun", isNight: false };
  if (m < 1210) return { label: "Dusk", icon: "dusk", isNight: false };
  return { label: "Night", icon: "moon", isNight: true };
}

export interface MinimapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function minimapBounds(locations: Array<{ position: { x: number; z: number } }>): MinimapBounds {
  if (!locations.length) return { minX: -24, maxX: 24, minZ: -20.5, maxZ: 22.5 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const location of locations) {
    minX = Math.min(minX, location.position.x);
    maxX = Math.max(maxX, location.position.x);
    minZ = Math.min(minZ, location.position.z);
    maxZ = Math.max(maxZ, location.position.z);
  }
  const pad = 2;
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

/** Projects world coordinates (x, z) onto the minimap while keeping proportions. */
export function minimapPoint(
  x: number,
  z: number,
  bounds: MinimapBounds,
  width: number,
  height: number,
  padding = 14,
): { x: number; y: number } {
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
  const innerW = Math.max(1, width - padding * 2);
  const innerH = Math.max(1, height - padding * 2);
  const scale = Math.min(innerW / spanX, innerH / spanZ);
  const drawnW = spanX * scale;
  const drawnH = spanZ * scale;
  const offsetX = (width - drawnW) / 2;
  const offsetY = (height - drawnH) / 2;
  return {
    x: offsetX + (x - bounds.minX) * scale,
    y: offsetY + (z - bounds.minZ) * scale,
  };
}
