import * as THREE from "three";
import type { Collider2D, DoorTrigger } from "@alders-hollow/shared";

/**
 * Wireframe-debug voor colliders en deurtriggers (?debugColliders=1).
 * Groen = muren/gebouwen, cyaan = props/obstakels, oranje = deurtriggers.
 */

function tagColor(tag: string | undefined): number {
  if (tag === "building" || tag === "wall") return 0x5ce28d;
  if (tag === "door") return 0xffb84c;
  if (tag === "trigger") return 0xff7a45;
  if (tag === "prop" || tag === "furniture") return 0x5cc8ff;
  return 0xd6c36a;
}

export function createColliderDebug(colliders: Collider2D[], triggers: DoorTrigger[] = []): THREE.Group {
  const group = new THREE.Group();
  group.name = "collider-debug";
  group.renderOrder = 999;

  for (const collider of colliders) {
    if (collider.walkable) continue;
    const color = tagColor(collider.tag);
    const height = Math.max(0.35, Math.min(4, collider.height ?? 1.1));
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, depthTest: false });
    let mesh: THREE.LineSegments;
    if (collider.type === "circle") {
      const geometry = new THREE.CylinderGeometry(collider.radius, collider.radius, height, 14, 1, true);
      const edges = new THREE.EdgesGeometry(geometry, 1);
      geometry.dispose();
      mesh = new THREE.LineSegments(edges, material);
      mesh.position.set(collider.x, height / 2, collider.z);
    } else {
      const geometry = new THREE.BoxGeometry(collider.halfW * 2, height, collider.halfD * 2);
      const edges = new THREE.EdgesGeometry(geometry);
      geometry.dispose();
      mesh = new THREE.LineSegments(edges, material);
      mesh.position.set(collider.x, height / 2, collider.z);
      mesh.rotation.y = -(collider.rotation ?? 0);
    }
    mesh.userData.colliderId = collider.id;
    group.add(mesh);
  }

  for (const trigger of triggers) {
    const material = new THREE.LineBasicMaterial({
      color: trigger.inside ? 0xff7a45 : 0xffb84c,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    });
    const geometry = new THREE.CylinderGeometry(trigger.radius, trigger.radius, 0.12, 23, 1, true);
    const edges = new THREE.EdgesGeometry(geometry, 1);
    geometry.dispose();
    const ring = new THREE.LineSegments(edges, material);
    ring.position.set(trigger.x, 0.4, trigger.z);
    ring.userData.triggerId = trigger.id;
    group.add(ring);
  }

  return group;
}

export function disposeColliderDebug(group: THREE.Group): void {
  group.traverse((obj) => {
    const line = obj as THREE.LineSegments;
    if (line.geometry) line.geometry.dispose();
    const mat = line.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
  group.clear();
}
