import * as THREE from "three";
import type { CharacterCore, CompanionState } from "@alders-hollow/shared";
import { createDitherStandardMaterial } from "./DitherMaterial";

export interface TikRig {
  group: THREE.Group;
  update(companion: CompanionState, dt: number, elapsed: number, yawHint?: number): void;
  dispose(): void;
}

const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

function shortestAngle(target: number, current: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function makeSoftShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,0.58)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.24)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Procedureel opwindbaar koperen kevertje Tik. */
export function createTikMesh(character: CharacterCore, levels = 6): TikRig {
  const npc = character.companion_npc;
  const copper = npc.color || "#C88A3B";
  const brass = character.visuals.accent_color || "#D49B54";

  const root = new THREE.Group();
  root.name = npc.name || "Tik";

  const tikShadowTex = makeSoftShadowTexture();
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 24),
    new THREE.MeshBasicMaterial({
      color: 0x04060a,
      ...(tikShadowTex ? { map: tikShadowTex } : {}),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  shadow.scale.set(1.0, 0.72, 1);
  root.add(shadow);

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.3;
  root.add(bodyGroup);

  const shellMat = createDitherStandardMaterial(
    { color: copper, metalness: 0.55, roughness: 0.38, flatShading: true },
    { levels, strength: 0.82 },
  );
  const darkCopperMat = createDitherStandardMaterial(
    { color: "#6E4525", metalness: 0.5, roughness: 0.45, flatShading: true },
    { levels, strength: 0.82 },
  );
  const brassMat = createDitherStandardMaterial(
    { color: brass, metalness: 0.7, roughness: 0.3, flatShading: true },
    { levels, strength: 0.65 },
  );
  const legMat = createDitherStandardMaterial(
    { color: "#3B2B20", metalness: 0.25, roughness: 0.6, flatShading: true },
    { levels, strength: 0.88 },
  );

  // Lijf: koperen dekschild, beetje plat en langwerpig.
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), shellMat);
  body.scale.set(0.96, 0.66, 1.28);
  body.position.z = -0.02;
  bodyGroup.add(body);

  // Dekschild-naad over de rug.
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.03, 0.52), legMat);
  ridge.position.set(0, 0.19, -0.04);
  bodyGroup.add(ridge);

  // Kop en oogjes.
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), darkCopperMat);
  head.position.set(0, 0.02, 0.34);
  head.scale.set(1.0, 0.86, 0.95);
  bodyGroup.add(head);

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe8ad });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), eyeMat);
    eye.position.set(side * 0.095, 0.075, 0.44);
    bodyGroup.add(eye);
  }

  // Voelsprieten.
  const antennae: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const antenna = new THREE.Group();
    antenna.position.set(side * 0.07, 0.13, 0.36);
    antenna.rotation.z = -side * 0.42;
    antenna.rotation.x = 0.52;
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.26, 5), legMat);
    stalk.position.y = 0.12;
    antenna.add(stalk);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), brassMat);
    tip.position.y = 0.26;
    antenna.add(tip);
    bodyGroup.add(antenna);
    antennae.push(antenna);
  }

  // Zes pootjes aan scharniergroepen.
  const legs: { pivot: THREE.Group; phase: number; side: number }[] = [];
  const legGeometry = new THREE.CylinderGeometry(0.022, 0.03, 0.3, 5);
  let legIndex = 0;
  for (const side of [-1, 1]) {
    for (const z of [-0.2, 0.0, 0.2]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.21, -0.07, z);
      const leg = new THREE.Mesh(legGeometry, legMat);
      leg.position.set(side * 0.075, -0.12, 0);
      leg.rotation.z = side * 0.72;
      pivot.add(leg);
      bodyGroup.add(pivot);
      legs.push({ pivot, phase: legIndex * 1.15, side });
      legIndex += 1;
    }
  }

  // Opwind-sleutel op de rug.
  const keyGroup = new THREE.Group();
  keyGroup.position.set(0, 0.2, -0.1);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.17, 6), brassMat);
  stem.position.y = 0.08;
  keyGroup.add(stem);
  const keyRing = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.028, 5, 10), brassMat);
  keyRing.position.y = 0.19;
  keyRing.scale.set(1.05, 0.82, 1);
  keyGroup.add(keyRing);
  const keyBar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.035, 0.035), brassMat);
  keyBar.position.y = 0.19;
  keyGroup.add(keyBar);
  bodyGroup.add(keyGroup);

  const currentPos = new THREE.Vector3(0, 0, -12);
  const targetPos = new THREE.Vector3(0, 0, -12);
  let facing = 0;
  let scuttle = 0;
  let flipped = 0;
  let initialized = false;

  const update = (companion: CompanionState, dt: number, elapsed: number, yawHint?: number): void => {
    const c = companion ?? ({} as CompanionState);
    const px = Number.isFinite(c.position?.x) ? (c.position?.x as number) : 0;
    const py = Number.isFinite(c.position?.y) ? (c.position?.y as number) : 0;
    const pz = Number.isFinite(c.position?.z) ? (c.position?.z as number) : -12;
    targetPos.set(px, py, pz);

    if (!initialized) {
      currentPos.copy(targetPos);
      initialized = true;
    }

    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const prevX = currentPos.x;
    const prevZ = currentPos.z;
    if (dt > 0) {
      currentPos.lerp(targetPos, 1 - Math.exp(-6 * safeDt));
    } else {
      currentPos.copy(targetPos);
    }
    const dx = targetPos.x - prevX;
    const dz = targetPos.z - prevZ;
    const remaining = Math.hypot(targetPos.x - currentPos.x, targetPos.z - currentPos.z);
    const isMoving = remaining > 0.08;

    if (typeof yawHint === "number" && Number.isFinite(yawHint)) {
      facing += shortestAngle(yawHint, facing) * (1 - Math.exp(-11 * safeDt));
    } else if (Math.hypot(dx, dz) > 0.06) {
      facing += shortestAngle(Math.atan2(dx, dz), facing) * (1 - Math.exp(-8 * safeDt));
    }

    const mode = c.mode === "flipped" ? "flipped" : "roaming";
    scuttle = damp(scuttle, mode === "roaming" && isMoving ? 1 : 0, 9, safeDt);
    flipped = damp(flipped, mode === "flipped" ? 1 : 0, 7, safeDt);

    root.position.set(currentPos.x, currentPos.y, currentPos.z);
    root.rotation.y = facing;

    // Omrollen: lichaam kantelt op zijn rug; de pootjes komen omhoog.
    bodyGroup.rotation.z = Math.PI * flipped;
    bodyGroup.rotation.x = Math.sin(elapsed * 21) * 0.055 * flipped;
    bodyGroup.position.y =
      0.3 - flipped * 0.025 + scuttle * Math.abs(Math.sin(elapsed * 16)) * 0.028 + Math.sin(elapsed * 2.2) * 0.012;

    for (const leg of legs) {
      const scuttleSwing = Math.sin(elapsed * 16 + leg.phase) * 0.58 * scuttle;
      const flail = Math.sin(elapsed * 24 + leg.phase * 1.6) * (0.9 + 0.25 * Math.sin(elapsed * 9 + leg.phase)) * flipped;
      leg.pivot.rotation.x = scuttleSwing + flail;
      leg.pivot.rotation.y = leg.side * flipped * 0.18 * Math.sin(elapsed * 11 + leg.phase);
    }

    for (const antenna of antennae) {
      antenna.rotation.x = 0.52 + Math.sin(elapsed * 3.1 + (antenna.position.x > 0 ? 0.7 : 0)) * (0.1 + flipped * 0.25);
    }

    // Sleutel draait bij het lopen en langzamer/schokkerig wanneer Tik vastligt.
    keyGroup.rotation.y += safeDt * (mode === "roaming" ? 7.5 * (0.4 + scuttle * 0.6) : 1.4 + Math.sin(elapsed * 5) * 1.2);
    keyGroup.rotation.x = Math.sin(elapsed * 4) * 0.12 * flipped;
    shadow.scale.set(1.0 - flipped * 0.08, 0.72 - flipped * 0.06, 1);
  };

  const dispose = (): void => {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const mat of mats) {
        const map = (mat as THREE.MeshBasicMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
    });
  };

  return { group: root, update, dispose };
}
