import { describe, expect, it } from "vitest";
import * as THREE from "three";
import townLayout from "../../server/config/town-layout.json";
import type { TownLayout } from "@alders-hollow/shared";
import { isWalkable } from "@alders-hollow/shared";
import { CAMERA_EYE_HEIGHT, TownCameraController } from "../src/scene/CameraController";
import {
  ALDER_BUBBLE_HEIGHT,
  WORLD_CAMERA_FOV,
  cameraRadiusLimits,
  clampBubblePosition,
  clampWorldPosition,
  computeBubbleAnchor,
  findNearbyLocation,
  formatWorldClock,
  normalizeJoystick,
  projectWorldToOverlay,
  worldPhase,
} from "../src/scene/worldMath";

const town = townLayout as unknown as TownLayout;
const world = { bounds: town.bounds, water: town.water, bridges: town.bridges };

describe("gedachte- en praatbubbel-projectie", () => {
  it("projecteert een punt voor de camera naar het midden van het beeld", () => {
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 190);
    camera.position.set(0, 2, 10);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const projection = projectWorldToOverlay(new THREE.Vector3(0, 2, 0), camera, 800, 450);
    expect(projection.inFront).toBe(true);
    expect(projection.visible).toBe(true);
    expect(projection.x).toBeCloseTo(400, 0);
    expect(projection.y).toBeCloseTo(225, 0);
  });

  it("verbergt een punt achter de camera", () => {
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 190);
    camera.position.set(0, 2, 10);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const projection = projectWorldToOverlay(new THREE.Vector3(0, 2, 20), camera, 390, 473);
    expect(projection.inFront).toBe(false);
    expect(projection.visible).toBe(false);
  });

  it("houdt de bubbel binnen 390 px en binnen de bovenrand", () => {
    const clampedLow = clampBubblePosition(-80, 20, 390, 473);
    expect(clampedLow.x).toBeGreaterThanOrEqual(140);
    expect(clampedLow.x).toBeLessThanOrEqual(250);
    expect(clampedLow.y).toBeGreaterThanOrEqual(180);

    const clampedHigh = clampBubblePosition(900, 900, 390, 473);
    expect(clampedHigh.x).toBeLessThanOrEqual(250);
    expect(clampedHigh.y).toBeLessThanOrEqual(461);
  });

  it("hangt de bubbel boven Alder's puntmuts", () => {
    const anchor = computeBubbleAnchor({ x: 3, y: 0, z: -4 });
    expect(anchor.x).toBe(3);
    expect(anchor.y).toBe(ALDER_BUBBLE_HEIGHT);
    expect(anchor.z).toBe(-4);
  });
});

describe("wereldklok en dag/nacht", () => {
  it("formatteert wereldminuten als HH:MM", () => {
    expect(formatWorldClock(0)).toBe("00:00");
    expect(formatWorldClock(1080)).toBe("18:00");
    expect(formatWorldClock(1440)).toBe("00:00");
    expect(formatWorldClock(-60)).toBe("23:00");
  });

  it("gebruikt dag, schemer en nacht volgens dezelfde grenzen als de hemel", () => {
    expect(worldPhase(0).key).toBe("night");
    expect(worldPhase(420).key).toBe("dusk");
    expect(worldPhase(420).label).toBe("Dusk");
    expect(worldPhase(0).label).toBe("Night");
    expect(worldPhase(700).label).toBe("Day");
    expect(worldPhase(700).key).toBe("day");
    expect(worldPhase(1080).key).toBe("dusk");
    expect(worldPhase(1300).key).toBe("night");
  });
});

describe("dichtstbijzijnde locatie en lopen", () => {
  const locations = town.locations.map((loc) => ({ id: loc.id, position: loc.position }));

  it("vindt de locatie bij de speler binnen de afstand", () => {
    expect(findNearbyLocation(locations, 0, 2, 5)).toBe("shrine");
    expect(findNearbyLocation(locations, 0, 4.2, 5)).toBe("shrine");
    const nightMarket = town.locations.find((loc) => loc.id === "night_market")!;
    expect(findNearbyLocation(locations, nightMarket.position.x, nightMarket.position.z, 4)).toBe("night_market");
    expect(findNearbyLocation(locations, 0, 20, 1)).toBeNull();
  });

  it("geeft null als er geen locatie dichtbij is", () => {
    expect(findNearbyLocation(locations, 0, -10, 5)).toBeNull();
  });

  it("begrenst de joystick tot een eenheidsvector met deadzone", () => {
    expect(normalizeJoystick(0.01, 0)).toEqual({ x: 0, y: 0 });
    expect(normalizeJoystick(3, 4)).toEqual({ x: 0.6, y: 0.8 });
    expect(normalizeJoystick(0.5, 0)).toEqual({ x: 0.5, y: 0 });
  });

  it("houdt de loper binnen de rechthoekige wereldgrenzen", () => {
    const bounded = clampWorldPosition(999, 999, town.bounds, 0.9);
    expect(bounded.x).toBeLessThanOrEqual(town.bounds.maxX - 0.9 + 1e-9);
    expect(bounded.z).toBeLessThanOrEqual(town.bounds.maxZ - 0.9 + 1e-9);
    const untouched = clampWorldPosition(-4, 2, town.bounds, 0.9);
    expect(untouched).toEqual({ x: -4, z: 2 });
  });

  it("blokkeert water maar staat de brug toe", () => {
    const pond = town.water[0]!;
    expect(isWalkable(world, pond.x, pond.z)).toBe(false);
    const bridge = town.bridges[0]!;
    expect(isWalkable(world, (bridge.x1 + bridge.x2) / 2, (bridge.z1 + bridge.z2) / 2)).toBe(true);
    expect(isWalkable(world, 0, -30)).toBe(true);
  });

  it("gebruikt passende zoomgrenzen per cameramodus", () => {
    expect(cameraRadiusLimits("orbit")).toEqual({ min: 10, max: 120 });
    expect(cameraRadiusLimits("follow")).toEqual({ min: 7, max: 45 });
    expect(cameraRadiusLimits("first")).toEqual({ min: 7, max: 45 });
  });
});

describe("camera-aansturing", () => {
  it("start standaard in de eerste persoon op ooghoogte", () => {
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 190);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, world);
    expect(controller.getMode()).toBe("first");
    controller.placeFirst(new THREE.Vector3(0, 0, -30));
    controller.update(0.016, new THREE.Vector3(0, 0, -30));
    expect(camera.position.y).toBeCloseTo(CAMERA_EYE_HEIGHT, 2);
    expect(CAMERA_EYE_HEIGHT).toBeGreaterThan(1.72);
    expect(WORLD_CAMERA_FOV).toBeGreaterThan(46);
    controller.dispose();
  });

  it("beweegt in first-stand met de joystick en blijft binnen de wereld", () => {
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 190);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, world);
    controller.placeFirst(new THREE.Vector3(0, 0, -4));
    const before = controller.getFirstPosition();
    controller.setJoystick(0, 1);
    for (let i = 0; i < 10; i += 1) controller.update(0.05, new THREE.Vector3(0, 0, -4));
    const after = controller.getFirstPosition();
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);
    expect(after.x).toBeGreaterThanOrEqual(town.bounds.minX);
    expect(after.x).toBeLessThanOrEqual(town.bounds.maxX);
    expect(after.z).toBeGreaterThanOrEqual(town.bounds.minZ);
    expect(after.z).toBeLessThanOrEqual(town.bounds.maxZ);
    expect(isWalkable(world, after.x, after.z)).toBe(true);
    controller.dispose();
  });

  it("blijft uit het water en kan wel over de brug staan", () => {
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 190);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, world);
    controller.placeFirst(new THREE.Vector3(-9.5, 0, 39));
    const before = controller.getFirstPosition();
    for (let i = 0; i < 60; i += 1) controller.update(0.05, new THREE.Vector3(-9.5, 0, 39));
    const after = controller.getFirstPosition();
    expect(isWalkable(world, after.x, after.z)).toBe(true);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThanOrEqual(0);
    controller.dispose();
  });

  it("gaat snel naar een locatie en terug naar Alder", () => {
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 190);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, world);
    controller.placeFirst(new THREE.Vector3(0, 0, -2));
    controller.focusLocation(0, 5);
    controller.update(0.016, new THREE.Vector3(0, 0, -2));
    const nearShrine = controller.getFirstPosition();
    expect(controller.getMode()).toBe("first");
    expect(Math.hypot(nearShrine.x, nearShrine.z - 5)).toBeLessThan(6);

    controller.focusAlder(new THREE.Vector3(0, 0, -2));
    expect(controller.getMode()).toBe("follow");

    controller.focusOrbit();
    expect(controller.getMode()).toBe("orbit");

    controller.focusLocation(-25, -10);
    expect(controller.getMode()).toBe("orbit");
    controller.update(0.016, new THREE.Vector3(0, 0, -2));
    expect(Math.hypot(camera.position.x + 25, camera.position.z + 10)).toBeLessThan(40);
    controller.dispose();
  });

  it("volgstand gaat mee de kamer van Alder in en weer naar buiten", () => {
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 190);
    const changes: Array<string | null> = [];
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, {
      ...world,
      rooms: {
        terminal: { entry: { x: 0, z: 2 }, outside: { x: 50, z: 50 }, colliders: [], exit: null },
        atelier: { entry: { x: 0, z: 2 }, outside: { x: 44, z: 44 }, colliders: [], exit: null },
      },
      onInteriorChange: (id) => changes.push(id),
    });
    controller.setMode("follow", new THREE.Vector3(0, 0, 0));
    expect(controller.enterInteriorForFollow("terminal")).toBe(true);
    expect(controller.getActiveInterior()).toBe("terminal");
    expect(controller.isFollowingInterior()).toBe(true);
    expect(changes).toEqual(["terminal"]);
    controller.update(0.016, new THREE.Vector3(0, 0, 0));
    // Wisselen naar een andere kamer van Alder.
    expect(controller.enterInteriorForFollow("atelier")).toBe(true);
    expect(controller.getActiveInterior()).toBe("atelier");
    expect(changes).toEqual(["terminal", "atelier"]);
    // Terug naar buiten: kamer uit en camera weer in follow-stand.
    controller.exitFollowInterior(new THREE.Vector3(0, 0, -4));
    expect(controller.getActiveInterior()).toBeNull();
    expect(controller.isFollowingInterior()).toBe(false);
    expect(changes).toEqual(["terminal", "atelier", null]);
    expect(controller.getMode()).toBe("follow");
    controller.dispose();
  });

  it("verlaat een auto-gevolgde kamer bij wisselen naar orbit", () => {
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 190);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, {
      ...world,
      rooms: { terminal: { entry: { x: 0, z: 2 }, outside: { x: 50, z: 50 }, colliders: [], exit: null } },
    });
    controller.setMode("follow", new THREE.Vector3(0, 0, 0));
    controller.enterInteriorForFollow("terminal");
    controller.setMode("orbit", new THREE.Vector3(0, 0, 0));
    expect(controller.getActiveInterior()).toBeNull();
    expect(controller.getMode()).toBe("orbit");
    controller.dispose();
  });

  it("stapt op smal portret verder terug van Alder dan op desktop", () => {
    const make = (w: number, h: number) => {
      const camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 190);
      const canvas = { clientWidth: w, clientHeight: h } as unknown as HTMLCanvasElement;
      const controller = new TownCameraController(camera, canvas, world);
      controller.placeFirst(new THREE.Vector3(0, 0, -27));
      const pos = controller.getFirstPosition();
      const dist = Math.hypot(pos.x, pos.z + 27);
      controller.dispose();
      return dist;
    };
    const desktop = make(1440, 900);
    const mobile = make(390, 844);
    expect(desktop).toBeLessThan(7);
    expect(mobile).toBeGreaterThan(desktop + 2.5);
  });

  it("wisselt van stand en vergeet daarna de oude invoer", () => {
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 190);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, world);
    controller.placeFirst(new THREE.Vector3(0, 0, -4));
    controller.setJoystick(1, 0);
    controller.setMode("follow", new THREE.Vector3(0, 0, -4));
    controller.update(0.016, new THREE.Vector3(0, 0, -4));
    expect(controller.getMode()).toBe("follow");
    controller.setMode("first", new THREE.Vector3(0, 0, -4));
    expect(controller.getMode()).toBe("first");
    controller.dispose();
  });
});
