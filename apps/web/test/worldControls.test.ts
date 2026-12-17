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
  resolveWorldShortcut,
} from "../src/lib/worldControls";

describe("joystick-helpers", () => {
  it("dempt de deadzone en normaliseert de richting", () => {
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

describe("camera en sneltoetsen", () => {
  it("wisselt camera in vaste volgorde en geeft Nederlandse labels", () => {
    expect(cycleCameraMode("first")).toBe("follow");
    expect(cycleCameraMode("follow")).toBe("orbit");
    expect(cycleCameraMode("orbit")).toBe("first");
    expect(cameraModeLabel("first")).toBe("Eerste persoon");
    expect(cameraModeLabel("follow")).toBe("Volg Alder");
    expect(cameraModeLabel("orbit")).toBe("Vrije orbit");
  });

  it("mapt toetsen naar wereldacties en negeert modificatietoetsen", () => {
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

  it("geeft focus-aanvragen oplopende volgnummers", () => {
    const first = nextFocusRequest(null, "alder");
    expect(first).toEqual({ seq: 1, target: "alder" });
    const second = nextFocusRequest(first, "location", "atelier");
    expect(second).toEqual({ seq: 2, target: "location", locationId: "atelier" });
    expect(nextFocusRequest(second, "location").target).toBe("alder");
  });
});

describe("dag/nacht", () => {
  it("berekent voortgang en fase op basis van de wereldklok", () => {
    expect(dayProgress(0)).toBe(0);
    expect(dayProgress(720)).toBeCloseTo(0.5, 5);
    expect(dayProgress(1440)).toBe(0);
    expect(dayProgress(-60)).toBeCloseTo(1380 / 1440, 5);
    expect(dayPhase(120).label).toBe("Nacht");
    expect(dayPhase(400).label).toBe("Dageraad");
    expect(dayPhase(700).label).toBe("Dag");
    expect(dayPhase(1000).label).toBe("Schemer");
    expect(dayPhase(1300)).toMatchObject({ label: "Nacht", isNight: true, icon: "moon" });
  });
});

describe("mini-kaart", () => {
  const locations = [
    { position: { x: -10, z: -4 } },
    { position: { x: 11, z: 7 } },
    { position: { x: 0, z: -12 } },
    { position: { x: 6, z: 14 } },
  ];

  it("spant de kaart om alle locaties met marge", () => {
    const bounds = minimapBounds(locations);
    expect(bounds).toEqual({ minX: -12, maxX: 13, minZ: -14, maxZ: 16 });
    expect(minimapBounds([]).maxX).toBeGreaterThan(0);
  });

  it("projecteert punten binnen de kaart en houdt de volgorde", () => {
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

  it("begrenst de kaart op de rechthoekige wereldgrenzen", () => {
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
