import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { DoorwayPortal, TownLayout } from "@alders-hollow/shared";
import { isCircleFree } from "@alders-hollow/shared";
import { createDoorMarkers } from "../src/scene/DoorVisuals";
import { createInteriorRoom } from "../src/scene/InteriorWorld";
import { V21_PORTALS } from "../src/scene/roomsV21";
import { INTERIORS_BY_BUILDING, EXTERIOR_COLLIDERS, interiorColliders } from "../src/lib/interiorsConfig";
import { TownCameraController } from "../src/scene/CameraController";
import townLayout from "../../server/config/town-layout.json";

const town = townLayout as unknown as TownLayout;

function makeController(): TownCameraController {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
  const rooms: Record<
    string,
    { entry: { x: number; z: number }; outside: { x: number; z: number }; colliders: ReturnType<typeof interiorColliders>; exit: null }
  > = {};
  for (const room of Object.values(INTERIORS_BY_BUILDING)) {
    rooms[room.building_id] = {
      entry: { x: room.entry_point.x, z: room.entry_point.z },
      outside: { x: room.outside_door.x, z: room.outside_door.z },
      colliders: interiorColliders(room.building_id),
      exit: null,
    };
  }
  return new TownCameraController(camera, {} as HTMLCanvasElement, {
    bounds: town.bounds,
    water: town.water,
    bridges: town.bridges,
    colliders: EXTERIOR_COLLIDERS,
    rooms,
    portals: V21_PORTALS,
  });
}

describe("deurmarkeringen en Enter-prompt bij elk interieurgebouw", () => {
  it("bouwt voor elk portaal een deurpost, bord en gloed", () => {
    const rig = createDoorMarkers(V21_PORTALS, INTERIORS_BY_BUILDING);
    expect(V21_PORTALS.length).toBeGreaterThanOrEqual(7);
    expect(rig.markers).toHaveLength(V21_PORTALS.length);
    expect(rig.group.children).toHaveLength(V21_PORTALS.length);
    for (const marker of rig.markers) {
      expect(marker.name.length).toBeGreaterThan(2);
      expect(marker.promptRadius).toBeGreaterThan(2);
      expect(marker.portalId).toMatch(/^portal:/);
    }
    for (const marker of rig.markers) {
      const markerGroup = rig.group.getObjectByName(`door-marker:${marker.buildingId}`) as THREE.Group;
      expect(markerGroup).toBeTruthy();
      expect(markerGroup.getObjectByName(`door-sign:${marker.buildingId}`)).toBeTruthy();
      expect(markerGroup.children.length).toBeGreaterThan(20);
      expect(INTERIORS_BY_BUILDING[marker.buildingId]).toBeTruthy();
    }
    rig.update(1.2, "sound_corner");
    const sound = rig.group.getObjectByName("door-marker:sound_corner") as THREE.Group;
    const roost = rig.group.getObjectByName("door-marker:roost") as THREE.Group;
    expect((sound.userData.ring as THREE.Mesh).visible).toBe(true);
    expect((roost.userData.ring as THREE.Mesh).visible).toBe(false);
    rig.update(1.3, null);
    expect((sound.userData.ring as THREE.Mesh).visible).toBe(false);
    rig.dispose();
  });
});

describe("rijkere interieurafwerking", () => {
  it("geeft elke kamer lambrisering, plafondbalken, ramen, wandlampen en themadetails", () => {
    for (const [buildingId, room] of Object.entries(INTERIORS_BY_BUILDING)) {
      const rig = createInteriorRoom(room);
      let meshes = 0;
      let lights = 0;
      rig.group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) meshes += 1;
        if ((obj as THREE.Light).isLight) lights += 1;
      });
      expect(meshes, `${buildingId} meshes`).toBeGreaterThan(140);
      expect(lights).toBeGreaterThanOrEqual(2);
      const bounds = new THREE.Box3().setFromObject(rig.group);
      expect(bounds.min.y).toBeLessThan(1);
      expect(bounds.max.y).toBeGreaterThanOrEqual((room.wall_height ?? 3.1) - 0.01);
      expect(interiorColliders(buildingId).length).toBeGreaterThan(5);
      rig.dispose();
    }
  });

  it("valt niet buiten de kamerbounds wat betreft vloer en wanden", () => {
    const room = INTERIORS_BY_BUILDING.sound_corner!;
    const rig = createInteriorRoom(room);
    rig.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.group);
    const b = room.room_bounds;
    expect(box.min.x).toBeLessThan(b.minX);
    expect(box.max.x).toBeGreaterThan(b.maxX);
    expect(box.min.z).toBeLessThan(b.minZ);
    expect(box.max.z).toBeGreaterThan(b.maxZ);
    rig.dispose();
  });
});

describe("portaalovergangen voor de speler", () => {
  it("geeft bij naderen een portaal, laat E binnenkomen en zet de speler veilig terug buiten", () => {
    const controller = makeController();
    const portal = V21_PORTALS.find((item: DoorwayPortal) => item.building_id === "atelier")!;
    controller.placeFirst(new THREE.Vector3(-25, 0, -8));
    controller.setFirstPosition(portal.exterior.x + 2.0, portal.exterior.z + 0.4);
    expect(controller.getNearbyPortal(4.2)?.id).toBe(portal.id);

    expect(controller.enterPortal(portal.id)).toBe(true);
    expect(controller.getActiveInterior()).toBe("atelier");
    const inside = controller.getFirstPosition();
    expect(isCircleFree(interiorColliders("atelier"), inside.x, inside.z, 0.34)).toBe(true);
    expect(controller.getNearbyPortal(4.2)).toBeNull();

    controller.exitInterior();
    expect(controller.getActiveInterior()).toBeNull();
    const outside = controller.getFirstPosition();
    expect(isCircleFree(EXTERIOR_COLLIDERS, outside.x, outside.z, 0.34)).toBe(true);
    expect(Math.hypot(outside.x - portal.exterior.x, outside.z - portal.exterior.z)).toBeLessThan(0.6);

    controller.update(0.016, new THREE.Vector3(outside.x, 0, outside.z));
    controller.update(0.016, new THREE.Vector3(outside.x, 0, outside.z));
    expect(controller.getActiveInterior()).toBeNull();
    controller.dispose();
  });

  it("kan ook alle andere deuren binnenkomen en veilig verlaten", () => {
    const controller = makeController();
    controller.placeFirst(new THREE.Vector3(0, 0, -27));
    for (const portal of V21_PORTALS) {
      controller.setFirstPosition(portal.exterior.x, portal.exterior.z);
      expect(controller.enterPortal(portal.id), portal.id).toBe(true);
      expect(controller.getActiveInterior()).toBe(portal.building_id);
      controller.exitInterior();
      expect(controller.getActiveInterior()).toBeNull();
      const pos = controller.getFirstPosition();
      expect(isCircleFree(EXTERIOR_COLLIDERS, pos.x, pos.z, 0.34), `${portal.id} exit vrij`).toBe(true);
    }
    controller.dispose();
  });
});
