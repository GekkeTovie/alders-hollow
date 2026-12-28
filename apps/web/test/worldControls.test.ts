import { describe, expect, it } from "vitest";
import {
  cameraModeForShortcut,
  cameraModeLabel,
  cycleCameraMode,
  dayPhase,
  dayProgress,
  joystickToInput,
  minimapBounds,
  minimapPoint,
  nextFocusRequest,
  normalizeJoystick,
  pointTarget,
  rippleFrame,
  resolveWorldShortcut,
  worldPaceLabel,
} from "../src/lib/worldControls";

describe("joystick-helpers", () => {
  it("damps the deadzone and normalizes the direction", () => {
    expect(normalizeJoystick(0.05, 0.02)).toEqual({ x: 0, y: 0 });
    const up = normalizeJoystick(0, -0.6);
    expect(up.x).toBe(0);
    expect(up.y).toBeLessThan(-0.3);
    expect(Math.hypot(up.x, up.y)).toBeLessThanOrEqual(1);
    const full = normalizeJoystick(3, 4);
    expect(Math.hypot(full.x, full.y)).toBeCloseTo(1, 5);
    expect(full.x).toBeGreaterThan(0.5);
    expect(joystickToInput(null)).toEqual({ forward: 0, strafe: 0 });
    expect(joystickToInput({ x: 0, y: 0.8 }).forward).toBeGreaterThan(0.7);
  });
});

describe("camera and shortcuts", () => {
  it("cycles the camera in fixed order and returns English labels", () => {
    expect(cycleCameraMode("first")).toBe("follow");
    expect(cycleCameraMode("follow")).toBe("orbit");
    expect(cycleCameraMode("orbit")).toBe("first");
    expect(cameraModeLabel("first")).toBe("First person");
    expect(cameraModeLabel("follow")).toBe("Follow Alder");
    expect(cameraModeLabel("orbit")).toBe("Free orbit");
  });

  it("maps keys to world actions and ignores modifier keys", () => {
    expect(resolveWorldShortcut({ key: "f" })).toBe("fullscreen");
    expect(resolveWorldShortcut({ key: "F" })).toBe("fullscreen");
    expect(resolveWorldShortcut({ key: "m" })).toBe("map");
    expect(resolveWorldShortcut({ key: "e" })).toBe("interact");
    expect(resolveWorldShortcut({ key: "c" })).toBe("cycle-camera");
    expect(resolveWorldShortcut({ key: "1" })).toBe("camera-first");
    expect(resolveWorldShortcut({ key: "2" })).toBe("camera-follow");
    expect(resolveWorldShortcut({ key: "3" })).toBe("camera-orbit");
    expect(resolveWorldShortcut({ key: "h" })).toBe("toggle-ui");
    expect(resolveWorldShortcut({ key: "Escape" })).toBe("escape");
    expect(resolveWorldShortcut({ key: "f", ctrlKey: true })).toBeNull();
    expect(resolveWorldShortcut({ key: "m", metaKey: true })).toBeNull();
    expect(resolveWorldShortcut({ key: "x" })).toBeNull();
    expect(cameraModeForShortcut("camera-first")).toBe("first");
    expect(cameraModeForShortcut("camera-follow")).toBe("follow");
    expect(cameraModeForShortcut("camera-orbit")).toBe("orbit");
    expect(cameraModeForShortcut("fullscreen")).toBeNull();
  });

  it("gives focus requests increasing sequence numbers", () => {
    const first = nextFocusRequest(null, "alder");
    expect(first).toEqual({ seq: 1, target: "alder" });
    const second = nextFocusRequest(first, "location", "atelier");
    expect(second).toEqual({ seq: 2, target: "location", locationId: "atelier" });
    expect(nextFocusRequest(second, "location").target).toBe("alder");
  });
});

describe("visitor point", () => {
  it("targets a spot in front of the viewer on the ground", () => {
    expect(pointTarget({ viewerX: 0, viewerZ: 0, viewerYaw: 0 }, 4)).toEqual({ x: 0, z: -4 });
    expect(pointTarget({ viewerX: 2, viewerZ: 3, viewerYaw: Math.PI / 2 }, 4)).toEqual({ x: -2, z: 3 });
    expect(pointTarget({ viewerX: 0, viewerZ: 0, viewerYaw: Number.NaN }, 100)).toEqual({ x: 0, z: -20 });
  });

  it("grows and fades the ripple ring over its duration", () => {
    expect(rippleFrame(-1)).toEqual({ visible: false, scale: 1, opacity: 0 });
    const early = rippleFrame(0.1);
    const late = rippleFrame(1.2);
    expect(early.visible).toBe(true);
    expect(early.scale).toBeGreaterThan(1);
    expect(early.scale).toBeLessThan(late.scale);
    expect(early.opacity).toBeGreaterThan(late.opacity);
    expect(late.opacity).toBeGreaterThan(0);
    expect(rippleFrame(1.5).visible).toBe(false);
  });
});

describe("day/night", () => {
  it("computes progress and phase from the world clock in English", () => {
    expect(dayProgress(0)).toBe(0);
    expect(dayProgress(720)).toBeCloseTo(0.5, 5);
    expect(dayProgress(1440)).toBe(0);
    expect(dayProgress(-60)).toBeCloseTo(1380 / 1440, 5);
    expect(dayPhase(120).label).toBe("Night");
    expect(dayPhase(400).label).toBe("Dawn");
    expect(dayPhase(700).label).toBe("Day");
    expect(dayPhase(1000).label).toBe("Dusk");
    expect(dayPhase(1300)).toMatchObject({ label: "Night", isNight: true, icon: "moon" });
  });

  it("labels the world clock pace and real day length", () => {
    expect(worldPaceLabel(3)).toBe("Pace ×3 · 8 h/day");
    expect(worldPaceLabel(1)).toBe("Pace 1:1 · 24 h/day");
    expect(worldPaceLabel(12)).toBe("Pace ×12 · 2 h/day");
    expect(worldPaceLabel(Number.NaN)).toBe("Pace 1:1 · 24 h/day");
  });
});

describe("minimap", () => {
  const locations = [
    { position: { x: -10, z: -4 } },
    { position: { x: 11, z: 7 } },
    { position: { x: 0, z: -12 } },
    { position: { x: 6, z: 14 } },
  ];

  it("spans the map around all locations with margin", () => {
    const bounds = minimapBounds(locations);
    expect(bounds).toEqual({ minX: -12, maxX: 13, minZ: -14, maxZ: 16 });
    expect(minimapBounds([]).maxX).toBeGreaterThan(0);
  });

  it("projects points within the map and keeps the order", () => {
    const bounds = minimapBounds(locations);
    const leftTop = minimapPoint(-10, -12, bounds, 200, 180);
    const rightBottom = minimapPoint(11, 14, bounds, 200, 180);
    expect(leftTop.x).toBeGreaterThanOrEqual(0);
    expect(leftTop.y).toBeGreaterThanOrEqual(0);
    expect(rightBottom.x).toBeLessThanOrEqual(200);
    expect(rightBottom.y).toBeLessThanOrEqual(180);
    expect(rightBottom.x).toBeGreaterThan(leftTop.x);
    expect(rightBottom.y).toBeGreaterThan(leftTop.y);
  });

  it("clamps the map to the rectangular world bounds", () => {
    const bounds = { minX: -22, maxX: 22, minZ: -18.5, maxZ: 20.5 };
    const center = minimapPoint(0, 1, bounds, 200, 200);
    expect(center.x).toBeCloseTo(100, 0);
    expect(center.y).toBeCloseTo(100, 0);
    const min = minimapPoint(-22, -18.5, bounds, 200, 200);
    expect(min.x).toBeGreaterThanOrEqual(0);
    expect(min.y).toBeGreaterThanOrEqual(0);
    const max = minimapPoint(22, 20.5, bounds, 200, 200);
    expect(max.x).toBeLessThanOrEqual(200);
    expect(max.y).toBeLessThanOrEqual(200);
  });
});
