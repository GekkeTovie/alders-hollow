import { describe, expect, it } from "vitest";
import * as THREE from "three";
import townLayoutJson from "../../server/config/town-layout.json";
import type { TownLayout } from "@alders-hollow/shared";
import { ALDER_TERRAIN_PROFILE, TIK_TERRAIN_PROFILE, surfaceHeightAt } from "@alders-hollow/shared";
import { createWalkDebug, disposeWalkDebug, walkDebugColor } from "../src/scene/WalkDebug";

const town = townLayoutJson as unknown as TownLayout;

describe("hoogte-debugweergave (?debugWalk=1)", () => {
  it("maakt per profiel een instanced mesh op de terreinhoogte", () => {
    const group = createWalkDebug(town, ALDER_TERRAIN_PROFILE, 8);
    const mesh = group.getObjectByName("walk-debug-cells") as THREE.InstancedMesh;
    expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(mesh.count).toBe(group.userData.cells);
    expect(group.userData.profile).toBe("alder");
    const matrix = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (let i = 0; i < mesh.count; i += 1) {
      mesh.getMatrixAt(i, matrix);
      pos.setFromMatrixPosition(matrix);
      expect(pos.y).toBeGreaterThanOrEqual(surfaceHeightAt(town, pos.x, pos.z) - 0.01);
      break;
    }
    disposeWalkDebug(group);
  });

  it("geeft elk profiel een eigen steun en houdt de kleurcodering gescheiden", () => {
    const alder = createWalkDebug(town, ALDER_TERRAIN_PROFILE, 8);
    const tik = createWalkDebug(town, TIK_TERRAIN_PROFILE, 8);
    expect(alder.userData.profile).toBe("alder");
    expect(tik.userData.profile).toBe("tik");
    expect(walkDebugColor("walk")).not.toBe(walkDebugColor("step"));
    expect(walkDebugColor("wall")).not.toBe(walkDebugColor("water"));
    disposeWalkDebug(alder);
    disposeWalkDebug(tik);
  });
});
