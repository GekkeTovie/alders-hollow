import * as THREE from "three";
import {
  V21_PALETTE,
  buildWalkabilityDebug,
  type ActorTerrainProfile,
  type TownLayout,
  type WalkabilityDebugData,
} from "@alders-hollow/shared";

/**
 * Hoogtekaart en beloopbare stappen per acteur (`?debugWalk=1` voor Alder,
 * `?debugWalk=tik` voor Tik). Elke tegel ligt op de terreinhoogte en is dubbel
 * gecodeerd: kleur plus hoogteverschil/patroon.
 * - walk: cyaan (vlakke stap)
 * - step: amber (kleine hoogtestap, trap/helling)
 * - wall: violet (klif/rand, geen stap mogelijk)
 * - water: slate (niet loopbaar water)
 */
export type WalkDebugProfileId = "alder" | "tik";

const STATE_COLORS: Record<WalkabilityDebugData["cells"][number]["state"], string> = {
  walk: V21_PALETTE.cyan,
  step: V21_PALETTE.amber,
  wall: V21_PALETTE.violet,
  water: V21_PALETTE.slate,
};

export function walkDebugColor(state: WalkabilityDebugData["cells"][number]["state"]): string {
  return STATE_COLORS[state];
}

/** Maakt een instanced mesh met één tegel per gridcel, op de echte terreinhoogte. */
export function createWalkDebug(town: TownLayout, profile: ActorTerrainProfile, cell = 1): THREE.Group {
  const data = buildWalkabilityDebug(town, profile, cell);
  const group = new THREE.Group();
  group.name = `walk-debug:${profile.id}`;
  const size = Math.max(0.25, data.cell) * 0.82;
  const geometry = new THREE.PlaneGeometry(size, size);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: false,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, data.cells.length);
  mesh.name = "walk-debug-cells";
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  data.cells.forEach((entry, index) => {
    // 'water' ligt iets onder het oppervlak, 'wall' iets erboven zodat de status leesbaar blijft.
    const lift = entry.state === "water" ? 0.04 : entry.state === "wall" ? 0.14 : 0.08;
    matrix.makeTranslation(entry.x, entry.height + lift, entry.z);
    mesh.setMatrixAt(index, matrix);
    mesh.setColorAt(index, color.set(STATE_COLORS[entry.state]));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  group.add(mesh);
  group.userData = { cols: data.cols, rows: data.rows, profile: profile.id, cells: data.cells.length };
  return group;
}

export function disposeWalkDebug(group: THREE.Group): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of materials) mat.dispose();
    }
  });
}
