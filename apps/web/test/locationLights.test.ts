import { describe, expect, it } from "vitest";
import * as THREE from "three";
import townLayout from "../../server/config/town-layout.json";
import type { TownLayout } from "@alders-hollow/shared";
import { collectLightAnchors } from "../src/scene/LocationLights";
import { createTownWorld } from "../src/scene/TownWorld";

const town = townLayout as unknown as TownLayout;

function pointLights(root: THREE.Object3D): THREE.PointLight[] {
  const lights: THREE.PointLight[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.PointLight) lights.push(object);
  });
  return lights;
}

describe("thematische locatieverlichting", () => {
  it("dekt elke open locatie met thematische ankers", () => {
    const anchors = collectLightAnchors(town);
    for (const location of town.locations) {
      expect(anchors.some((anchor) => anchor.locationId === location.id), location.id).toBe(true);
    }
    expect(anchors.length).toBeGreaterThanOrEqual(28);
  });

  it("gebruikt maximaal drie echte lichten en schakelt ze overdag uit", () => {
    const world = createTownWorld(town);
    const roost = town.locations.find((loc) => loc.id === "roost")!;
    const cameraAtRoost = new THREE.Vector3(roost.position.x, 1.7, roost.position.z);
    world.update(0.016, 1, 0, cameraAtRoost);
    expect(pointLights(world.group)).toHaveLength(3);
    expect(pointLights(world.group).filter((light) => light.visible)).toHaveLength(3);
    expect(pointLights(world.group).every((light) => light.intensity > 0)).toBe(true);

    world.update(0.016, 2, 720, cameraAtRoost);
    expect(pointLights(world.group).every((light) => !light.visible && light.intensity === 0)).toBe(true);
    world.dispose();
  });

  it("verplaatst de lichtpool met de camera", () => {
    const world = createTownWorld(town);
    const roost = town.locations.find((loc) => loc.id === "roost")!;
    world.update(0.016, 1, 0, new THREE.Vector3(roost.position.x, 1.7, roost.position.z));
    const before = pointLights(world.group).map((light) => light.position.clone());
    const terminal = town.locations.find((loc) => loc.id === "terminal")!;
    world.update(0.016, 2, 0, new THREE.Vector3(terminal.position.x, 1.7, terminal.position.z));
    const after = pointLights(world.group).map((light) => light.position.clone());
    expect(after.some((position, index) => position.distanceTo(before[index]!) > 1)).toBe(true);
    world.dispose();
  });
});
