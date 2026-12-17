import * as THREE from "three";
import {
  V21_PALETTE,
  V21_SYNAPSE_ENCODING,
  colliderDebugHeight,
  type Collider2D,
  type DoorTrigger,
  type DoorwayPortal,
  type NavEdge,
  type NavNode,
} from "@alders-hollow/shared";

/**
 * v2.1 wireframe debug for colliders, door triggers, doorway portals and the
 * navigation graph (`?debugColliders=1`). Every element is double encoded:
 * palette color plus a distinct shape/line pattern:
 * - walls/buildings: solid amber (#FFB84C)
 * - props/furniture: solid cyan (#38BDF8)
 * - doorway portals / doors: copper (#C1762F)
 * - triggers / prop access: dashed violet (#A78BFA)
 * - nav paths: solid (outdoor), double (doorway), dashed (prop_access)
 */

export interface ColliderDebugExtras {
  portals?: DoorwayPortal[];
  /** Which side of the portal to draw in the current coordinate space. */
  portalSide?: "exterior" | "interior" | "both";
  navNodes?: NavNode[];
  navEdges?: NavEdge[];
}

function tagColor(tag: string | undefined): number {
  if (tag === "building" || tag === "wall") return new THREE.Color(V21_PALETTE.amber).getHex();
  if (tag === "door") return new THREE.Color(V21_PALETTE.copper).getHex();
  if (tag === "trigger") return new THREE.Color(V21_PALETTE.violet).getHex();
  if (tag === "prop" || tag === "furniture") return new THREE.Color(V21_PALETTE.cyan).getHex();
  if (tag === "lantern") return new THREE.Color(V21_PALETTE.amber).getHex();
  return new THREE.Color(V21_PALETTE.slate).getHex();
}

function nodeGeometry(kind: NavNode["kind"]): THREE.BufferGeometry {
  switch (kind) {
    case "building_entrance":
      return new THREE.ConeGeometry(0.32, 0.7, 5);
    case "door":
      return new THREE.BoxGeometry(0.42, 0.42, 0.42);
    case "prop_interact":
      return new THREE.DodecahedronGeometry(0.3, 0);
    case "indoor_waypoint":
      return new THREE.CylinderGeometry(0.24, 0.24, 0.3, 6);
    case "outdoor_waypoint":
    default:
      return new THREE.OctahedronGeometry(0.3, 0);
  }
}

function nodeColor(kind: NavNode["kind"]): number {
  switch (kind) {
    case "building_entrance":
      return new THREE.Color(V21_PALETTE.amber).getHex();
    case "door":
      return new THREE.Color(V21_PALETTE.copper).getHex();
    case "prop_interact":
      return new THREE.Color(V21_PALETTE.violet).getHex();
    case "indoor_waypoint":
      return new THREE.Color(V21_PALETTE.cyan).getHex();
    case "outdoor_waypoint":
    default:
      return new THREE.Color(V21_PALETTE.slate).getHex();
  }
}

function edgeColor(kind: NavEdge["kind"]): number {
  switch (kind) {
    case "doorway":
      return new THREE.Color(V21_PALETTE.copper).getHex();
    case "indoor_path":
      return new THREE.Color(V21_PALETTE.cyan).getHex();
    case "prop_access":
      return new THREE.Color(V21_PALETTE.violet).getHex();
    case "outdoor_path":
    default:
      return new THREE.Color(V21_PALETTE.amber).getHex();
  }
}

export function createColliderDebug(
  colliders: Collider2D[],
  triggers: DoorTrigger[] = [],
  extras: ColliderDebugExtras = {},
): THREE.Group {
  const group = new THREE.Group();
  group.name = "collider-debug";
  group.renderOrder = 999;

  for (const collider of colliders) {
    if (collider.walkable) continue;
    const color = tagColor(collider.tag);
    const height = colliderDebugHeight(collider);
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
      color: trigger.inside ? new THREE.Color(V21_PALETTE.violet).getHex() : new THREE.Color(V21_PALETTE.copper).getHex(),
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

  /* Doorway portals: copper outer ring, violet inner trigger ring, door frame bar. */
  const side = extras.portalSide ?? "exterior";
  for (const portal of extras.portals ?? []) {
    if (side === "exterior" || side === "both") {
      addPortalMarker(group, portal.id, "exterior", portal.exterior.x, portal.exterior.z, portal.exterior.radius, portal.door.width);
    }
    if (side === "interior") {
      addPortalMarker(group, portal.id, "interior", portal.interior.x, portal.interior.z, portal.interior.radius, portal.door.width);
    }
  }

  /* Navigation graph: nodes + edges with line-style encoding. */
  const nodes = extras.navNodes ?? [];
  const edges = extras.navEdges ?? [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const edge of edges) {
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (!from || !to) continue;
    const start = new THREE.Vector3(from.position.x, 0.16, from.position.z);
    const end = new THREE.Vector3(to.position.x, 0.16, to.position.z);
    const color = edgeColor(edge.kind);
    const addLine = (offsetX = 0, offsetZ = 0, dashed = false): void => {
      const geometry = new THREE.BufferGeometry().setFromPoints([
        start.clone().add(new THREE.Vector3(offsetX, 0, offsetZ)),
        end.clone().add(new THREE.Vector3(offsetX, 0, offsetZ)),
      ]);
      const material = dashed
        ? new THREE.LineDashedMaterial({ color, transparent: true, opacity: 0.9, depthTest: false, dashSize: 0.32, gapSize: 0.22 })
        : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.78, depthTest: false });
      const line = new THREE.Line(geometry, material);
      if (dashed) line.computeLineDistances();
      line.userData = { navEdge: `${edge.from}->${edge.to}`, edgeKind: edge.kind, signal: V21_SYNAPSE_ENCODING.engine.label };
      group.add(line);
    };
    if (edge.kind === "prop_access") {
      addLine(0, 0, true);
    } else if (edge.kind === "doorway") {
      // Double line = doorway link (same secondary style as the cyan double AI call).
      addLine(-0.08, -0.08, false);
      addLine(0.08, 0.08, false);
    } else {
      addLine();
    }
  }
  for (const node of nodes) {
    const geometry = nodeGeometry(node.kind);
    const material = new THREE.LineBasicMaterial({
      color: nodeColor(node.kind),
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    });
    const edgesGeometry = new THREE.EdgesGeometry(geometry);
    geometry.dispose();
    const marker = new THREE.LineSegments(edgesGeometry, material);
    marker.position.set(node.position.x, 0.34, node.position.z);
    marker.userData = { navNodeId: node.id, navNodeKind: node.kind, roomId: node.room_id, propId: node.prop_id };
    group.add(marker);
  }

  return group;
}

function addPortalMarker(
  group: THREE.Group,
  id: string,
  side: "exterior" | "interior",
  x: number,
  z: number,
  radius: number,
  doorWidth: number,
): void {
  const outerMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(V21_PALETTE.copper).getHex(),
    transparent: true,
    opacity: 0.95,
    depthTest: false,
  });
  const outerGeom = new THREE.CylinderGeometry(radius, radius, 0.2, 24, 1, true);
  const outer = new THREE.LineSegments(new THREE.EdgesGeometry(outerGeom, 1), outerMat);
  outerGeom.dispose();
  outer.position.set(x, 0.5, z);
  outer.userData = { portalId: id, portalSide: side };
  group.add(outer);

  const frameGeom = new THREE.BoxGeometry(doorWidth, 0.1, 0.2);
  const inner = new THREE.LineSegments(
    new THREE.EdgesGeometry(frameGeom),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(V21_PALETTE.violet).getHex(),
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    }),
  );
  frameGeom.dispose();
  inner.position.set(x, 0.62, z);
  inner.userData = { portalId: id, portalSide: side, doorFrame: true };
  group.add(inner);
}

export function disposeColliderDebug(group: THREE.Group): void {
  group.traverse((obj) => {
    const drawable = obj as THREE.LineSegments | THREE.Line;
    if (drawable.geometry) drawable.geometry.dispose();
    const mat = drawable.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
  group.clear();
}
