/**
 * Pure helpers voor de wereld-HUD: joystick, sneltoetsen, mini-kaart en dag/nacht.
 * Geen DOM- of React-afhankelijkheden, zodat ze los te testen zijn.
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
  /** Actieve binnenruimte van de speler (null als hij buiten staat). */
  interior?: { building_id: string; name_nl: string; prop_id: string | null } | null;
}

export interface WorldContextMenuInfo {
  clientX: number;
  clientY: number;
  locationId: string | null;
  alder: boolean;
}

export interface WorldSceneExtras {
  joystick?: JoystickVector | null;
  focusRequest?: FocusRequest | null;
  selectedLocationId?: string | null;
  onViewerState?: (state: ViewerState) => void;
  onContextMenu?: (info: WorldContextMenuInfo) => void;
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
  "WASD lopen",
  "sleep kijken",
  "E interactie",
  "F volledig scherm",
  "M kaart",
  "C camera",
] as const;

const CAMERA_ORDER: CameraMode[] = ["first", "follow", "orbit"];

/** Normaliseert een joystick-vector met deadzone naar een eenheidsvector (-1..1). */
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

/** Joystick naar loopinvoer: y = vooruit, x =zijwaarts. */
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
  if (mode === "first") return "Eerste persoon";
  if (mode === "orbit") return "Vrije orbit";
  return "Volg Alder";
}

/** Vertaalt een toetsenbord-event naar een wereldactie; modificatietoetsen blokkeren alles. */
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

/** Maakt een nieuwe focus-aanvraag met oplopend volgnummer, zodat de scene hem eenmalig uitvoert. */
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

export function normalizeWorldMinute(minute: number): number {
  if (!Number.isFinite(minute)) return 0;
  return ((minute % 1440) + 1440) % 1440;
}

/** Voortgang van de 24-uursdag, 0 = middernacht, 1 = einde van de dag. */
export function dayProgress(minute: number): number {
  return normalizeWorldMinute(minute) / 1440;
}

/** Fase van de dag volgens dezelfde grenzen als de hemel in WorldProps. */
export function dayPhase(minute: number): DayPhase {
  const m = normalizeWorldMinute(minute);
  if (m < 295) return { label: "Nacht", icon: "moon", isNight: true };
  if (m < 575) return { label: "Dageraad", icon: "dusk", isNight: false };
  if (m < 940) return { label: "Dag", icon: "sun", isNight: false };
  if (m < 1210) return { label: "Schemer", icon: "dusk", isNight: false };
  return { label: "Nacht", icon: "moon", isNight: true };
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

/** Projecteert wereldcoördinaten (x, z) op de mini-kaart met behoud van verhoudingen. */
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
