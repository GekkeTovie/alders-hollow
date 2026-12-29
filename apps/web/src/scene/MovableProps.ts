import * as THREE from "three";
import {
  NEST_SEED_POSITION,
  WORKBENCH_SEED_POSITION,
  type HandName,
  type WorldPropRecord,
} from "@alders-hollow/shared";

/**
 * Golf 3 visible lathe-free props: the brass cup, paper lantern and spare hat on
 * world_props_state. Resting props stand on the ground at their recorded x/z;
 * carried props hang from Alder's left or right hand; a worn hat sits on Alder's head.
 */

export type MovableModelKind =
  | "cup"
  | "lantern"
  | "hat"
  | "letter_board"
  | "workbench"
  | "nest"
  | "gift_bell"
  | "gift_leaf"
  | "gift_tin"
  | "pot"
  | "pot_shards";
export type MovableVisualAnchor = "ground" | "left-hand" | "right-hand" | "alder-head";

export interface MovableVisualPose {
  id: string;
  kind: "item" | "hat" | "letter_board" | "workbench" | "nest" | "gift" | "pot";
  label: string;
  model: MovableModelKind;
  anchor: MovableVisualAnchor;
  x: number;
  z: number;
  heldBy: string | null;
  hand: HandName | null;
  wornBy: "alder" | null;
}

export interface MovableVisualDebugEntry {
  id: string;
  kind: "item" | "hat" | "letter_board" | "workbench" | "nest" | "gift" | "pot";
  label: string;
  model: MovableModelKind;
  anchor: MovableVisualAnchor;
  attachedTo: "ground" | "alder";
  x: number;
  z: number;
  position: { x: number; y: number; z: number };
  visible: boolean;
}

export interface MovableVisualDebugState {
  at: number;
  props: MovableVisualDebugEntry[];
}

export interface MovablePropsRig {
  readonly group: THREE.Group;
  setProps(raw: unknown): void;
  update(dt: number, elapsed: number, alderRoot: THREE.Object3D): void;
  debugState(): MovableVisualDebugState;
  dispose(): void;
}

function modelFor(prop: Pick<WorldPropRecord, "id" | "kind">): MovableModelKind {
  if (prop.kind === "letter_board") return "letter_board";
  if (prop.kind === "workbench") return "workbench";
  if (prop.kind === "nest") return "nest";
  if (prop.id === "item:paper_lantern") return "lantern";
  if (prop.id === "hat:spare" || prop.kind === "hat") return "hat";
  return "cup";
}

function giftModelFor(propId: string): MovableModelKind {
  if (propId.endsWith(":bell")) return "gift_bell";
  if (propId.endsWith(":leaf")) return "gift_leaf";
  return "gift_tin";
}

export function parseMovableProps(raw: unknown): WorldPropRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: WorldPropRecord[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Partial<WorldPropRecord>;
    if (typeof record.id !== "string" || !record.id.trim()) continue;
    if (
      record.kind !== "item" &&
      record.kind !== "hat" &&
      record.kind !== "letter_board" &&
      record.kind !== "workbench" &&
      record.kind !== "nest" &&
      record.kind !== "gift" &&
      record.kind !== "pot"
    )
      continue;
    const state =
      record.state && typeof record.state === "object" && !Array.isArray(record.state)
        ? (record.state as Record<string, unknown>)
        : {};
    out.push({
      id: record.id,
      kind: record.kind,
      zone_id: typeof record.zone_id === "string" ? record.zone_id : null,
      building_id: typeof record.building_id === "string" ? record.building_id : null,
      location_id: typeof record.location_id === "string" ? record.location_id : null,
      label: typeof record.label === "string" && record.label.trim() ? record.label.trim() : record.id,
      state,
      locked: record.locked === true,
      updated_at: typeof record.updated_at === "string" ? record.updated_at : "",
      updated_by: typeof record.updated_by === "string" ? record.updated_by : "seed",
    });
  }
  return out;
}

/** Pure state -> visual anchor mapping. No Three.js objects, easy to test. */
export function resolveMovablePose(
  prop: Pick<WorldPropRecord, "id" | "kind" | "label" | "state">,
): MovableVisualPose | null {
  if (
    prop.kind !== "item" &&
    prop.kind !== "hat" &&
    prop.kind !== "letter_board" &&
    prop.kind !== "workbench" &&
    prop.kind !== "nest" &&
    prop.kind !== "gift" &&
    prop.kind !== "pot"
  ) {
    return null;
  }
  const state = prop.state ?? {};
  if (prop.kind === "nest") {
    const nx = Number(state.x);
    const nz = Number(state.z);
    return {
      id: prop.id,
      kind: "nest",
      label: prop.label || "Roost nest",
      model: "nest",
      anchor: "ground",
      x: Number.isFinite(nx) ? nx : NEST_SEED_POSITION.x,
      z: Number.isFinite(nz) ? nz : NEST_SEED_POSITION.z,
      heldBy: null,
      hand: null,
      wornBy: null,
    };
  }
  if (prop.kind === "gift") {
    const status = state.status === "approved" ? "approved" : state.status === "tossed" ? "tossed" : "waiting";
    if (status === "tossed") return null;
    const gx = Number(state.x);
    const gz = Number(state.z);
    return {
      id: prop.id,
      kind: "gift",
      label: prop.label || prop.id,
      model: giftModelFor(prop.id),
      anchor: "ground",
      x: Number.isFinite(gx) ? gx : 0,
      z: Number.isFinite(gz) ? gz : 0,
      heldBy: null,
      hand: null,
      wornBy: null,
    };
  }
  if (prop.kind === "pot") {
    const status = state.status === "broken" ? "broken" : state.status === "cleaned" ? "cleaned" : "intact";
    if (status === "cleaned") return null;
    const px = Number(state.x);
    const pz = Number(state.z);
    return {
      id: prop.id,
      kind: "pot",
      label: prop.label || prop.id,
      model: status === "broken" ? "pot_shards" : "pot",
      anchor: "ground",
      x: Number.isFinite(px) ? px : 0,
      z: Number.isFinite(pz) ? pz : 0,
      heldBy: null,
      hand: null,
      wornBy: null,
    };
  }
  if (prop.kind === "workbench") {
    const wx = Number(state.x);
    const wz = Number(state.z);
    return {
      id: prop.id,
      kind: "workbench",
      label: prop.label || prop.id,
      model: "workbench",
      anchor: "ground",
      x: Number.isFinite(wx) ? wx : WORKBENCH_SEED_POSITION.x,
      z: Number.isFinite(wz) ? wz : WORKBENCH_SEED_POSITION.z,
      heldBy: null,
      hand: null,
      wornBy: null,
    };
  }
  if (prop.kind === "letter_board") {
    const bx = Number(state.x);
    const bz = Number(state.z);
    return {
      id: prop.id,
      kind: "letter_board",
      label: prop.label || prop.id,
      model: "letter_board",
      anchor: "ground",
      x: Number.isFinite(bx) ? bx : 0.6,
      z: Number.isFinite(bz) ? bz : -27.4,
      heldBy: null,
      hand: null,
      wornBy: null,
    };
  }
  const xRaw = Number(state.x);
  const zRaw = Number(state.z);
  const heldBy = typeof state.held_by === "string" && state.held_by.trim() ? state.held_by.trim() : null;
  const hand: HandName | null = state.hand === "left" || state.hand === "right" ? state.hand : null;
  const wornBy = state.worn_by === "alder" ? "alder" : null;
  let anchor: MovableVisualAnchor = "ground";
  if (wornBy === "alder") anchor = "alder-head";
  else if (heldBy && hand) anchor = hand === "left" ? "left-hand" : "right-hand";
  return {
    id: prop.id,
    kind: prop.kind,
    label: prop.label || prop.id,
    model: modelFor(prop),
    anchor,
    x: Number.isFinite(xRaw) ? xRaw : 0,
    z: Number.isFinite(zRaw) ? zRaw : 0,
    heldBy,
    hand,
    wornBy,
  };
}

interface AnchorOffsets {
  left: [number, number, number];
  right: [number, number, number];
  head: [number, number, number];
}

/** Root-local anchor positions for the procedural rig and the rigged GLB. */
export function alderAnchorOffsets(glbLoaded: boolean): AnchorOffsets {
  if (glbLoaded) {
    return {
      left: [-0.62, 1.95, 0.58],
      right: [0.62, 1.95, 0.58],
      head: [0, 2.95, 0.04],
    };
  }
  return {
    left: [-0.42, 1.24, 0.5],
    right: [0.42, 1.24, 0.5],
    head: [0, 1.95, 0.02],
  };
}

function standard(color: string, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...options });
}

function buildCup(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-cup";
  const brass = standard("#c99745", { roughness: 0.35, metalness: 0.75 });
  const darkBrass = standard("#7d5b28", { roughness: 0.45, metalness: 0.65 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.025, 16), darkBrass);
  base.name = "model-cup-base";
  base.position.y = 0.0125;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.034, 0.12, 12), brass);
  stem.name = "model-cup-stem";
  stem.position.y = 0.08;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.07, 0.13, 18), brass);
  bowl.name = "model-cup-bowl";
  bowl.position.y = 0.2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 20), darkBrass);
  rim.name = "model-cup-rim";
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.267;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 8, 18, Math.PI * 1.35), darkBrass);
  handle.name = "model-cup-handle";
  handle.position.set(0.1, 0.2, 0);
  handle.rotation.z = -Math.PI * 0.35;
  group.add(base, stem, bowl, rim, handle);
  return group;
}

function buildLantern(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-lantern";
  const paper = standard("#f2dfb0", {
    roughness: 0.85,
    metalness: 0,
    emissive: new THREE.Color("#ffbe66"),
    emissiveIntensity: 0.65,
    side: THREE.DoubleSide,
  });
  const wood = standard("#4b3526", { roughness: 0.8, metalness: 0.05 });
  const wire = standard("#9c8246", { roughness: 0.5, metalness: 0.55 });
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.13, 0.035, 16), wood);
  bottom.name = "model-lantern-bottom";
  bottom.position.y = 0.0175;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.29, 18, 1, true), paper);
  body.name = "model-lantern-paper";
  body.position.y = 0.18;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.035, 16), wood);
  top.name = "model-lantern-top";
  top.position.y = 0.3425;
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 8, 18, Math.PI), wire);
  loop.name = "model-lantern-loop";
  loop.position.y = 0.36;
  group.add(bottom, body, top, loop);
  return group;
}

function buildHat(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-hat";
  const felt = standard("#6f2634", { roughness: 0.9, metalness: 0.02 });
  const band = standard("#2b1a20", { roughness: 0.75, metalness: 0.05 });
  const buckle = standard("#d0a04a", { roughness: 0.35, metalness: 0.7 });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.58, 0.04, 28), felt);
  brim.name = "model-hat-brim";
  brim.position.y = 0.02;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.33, 0.24, 24), felt);
  crown.name = "model-hat-crown";
  crown.position.y = 0.15;
  const bandMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.338, 0.07, 24, 1, true), band);
  bandMesh.name = "model-hat-band";
  bandMesh.position.y = 0.075;
  const buckleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.025), buckle);
  buckleMesh.name = "model-hat-buckle";
  buckleMesh.position.set(0, 0.075, 0.342);
  group.add(brim, crown, bandMesh, buckleMesh);
  return group;
}

function buildLetterBoard(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-letter-board";
  const wood = standard("#6d4a2d", { roughness: 0.85, metalness: 0.03 });
  const darkWood = standard("#3c2a1c", { roughness: 0.9, metalness: 0.02 });
  const paper = standard("#efe3c6", { roughness: 0.95, metalness: 0 });
  const ink = standard("#4a3b2a", { roughness: 0.9, metalness: 0 });
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 0.16), darkWood);
  post.name = "model-letter-board-post";
  post.position.y = 0.725;
  const plank = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.0, 0.11), wood);
  plank.name = "model-letter-board-plank";
  plank.position.y = 1.68;
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.1, 0.2), darkWood);
  frameTop.name = "model-letter-board-top";
  frameTop.position.y = 2.22;
  const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.08, 0.16), darkWood);
  frameLeft.name = "model-letter-board-left";
  frameLeft.position.set(-0.88, 1.68, 0);
  const frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.08, 0.16), darkWood);
  frameRight.name = "model-letter-board-right";
  frameRight.position.set(0.88, 1.68, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.07, 0.42), darkWood);
  roof.name = "model-letter-board-roof";
  roof.position.set(0, 2.3, 0.02);
  roof.rotation.x = 0.12;
  group.add(post, plank, frameTop, frameLeft, frameRight, roof);
  const sheets: Array<[number, number, number, number]> = [
    [-0.45, 1.92, 0.36, 0.26],
    [0.12, 1.86, 0.44, 0.32],
    [0.52, 1.42, 0.34, 0.24],
  ];
  sheets.forEach(([x, y, w, h], index) => {
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.015), paper);
    sheet.name = `model-letter-board-paper-${index + 1}`;
    sheet.position.set(x, y, 0.065);
    sheet.rotation.z = (index - 1) * 0.05;
    const line = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.018, 0.008), ink);
    line.name = `model-letter-board-ink-${index + 1}`;
    line.position.set(x, y + 0.02, 0.076);
    line.rotation.z = sheet.rotation.z;
    group.add(sheet, line);
  });
  return group;
}

function buildWorkbench(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-workbench";
  const wood = standard("#76512f", { roughness: 0.85, metalness: 0.03 });
  const darkWood = standard("#3f2b1b", { roughness: 0.9, metalness: 0.02 });
  const iron = standard("#5b6068", { roughness: 0.5, metalness: 0.55 });
  const brass = standard("#c99745", { roughness: 0.35, metalness: 0.75 });
  const paper = standard("#efe3c6", { roughness: 0.95, metalness: 0 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.13, 0.9), wood);
  top.name = "model-workbench-top";
  top.position.y = 0.86;
  const apron = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, 0.72), darkWood);
  apron.name = "model-workbench-apron";
  apron.position.y = 0.72;
  group.add(top, apron);
  const legPositions: Array<[number, number]> = [
    [-0.78, -0.34],
    [0.78, -0.34],
    [-0.78, 0.34],
    [0.78, 0.34],
  ];
  legPositions.forEach(([x, z], index) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.82, 0.13), darkWood);
    leg.name = `model-workbench-leg-${index + 1}`;
    leg.position.set(x, 0.41, z);
    group.add(leg);
  });
  const vise = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.28), iron);
  vise.name = "model-workbench-vise";
  vise.position.set(0.62, 1.0, -0.22);
  const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.34, 12), brass);
  screw.name = "model-workbench-screw";
  screw.rotation.z = Math.PI / 2;
  screw.position.set(0.86, 0.98, -0.22);
  const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.12), iron);
  hammerHead.name = "model-workbench-hammer-head";
  hammerHead.position.set(-0.48, 0.98, 0.12);
  const hammerHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.48, 10), wood);
  hammerHandle.name = "model-workbench-hammer-handle";
  hammerHandle.rotation.z = Math.PI / 2;
  hammerHandle.position.set(-0.28, 0.96, 0.12);
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.02, 0.26), paper);
  sheet.name = "model-workbench-sheet";
  sheet.position.set(0.06, 0.94, 0.18);
  sheet.rotation.y = 0.18;
  group.add(vise, screw, hammerHead, hammerHandle, sheet);
  return group;
}

function buildNest(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-nest";
  const twig = standard("#6f5334", { roughness: 0.9 });
  const straw = standard("#a8894f", { roughness: 0.95 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.14, 8, 20), twig);
  rim.name = "model-nest-rim";
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.16;
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.68, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), straw);
  bowl.name = "model-nest-bowl";
  bowl.scale.y = -0.45;
  bowl.position.y = 0.42;
  const lining = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.42, 0.08, 16), standard("#caa96a", { roughness: 1 }));
  lining.name = "model-nest-lining";
  lining.position.y = 0.18;
  group.add(rim, bowl, lining);
  return group;
}

function buildGift(model: "gift_bell" | "gift_leaf" | "gift_tin"): THREE.Group {
  const group = new THREE.Group();
  group.name = `model-${model.replace("_", "-")}`;
  if (model === "gift_bell") {
    const brass = standard("#d9ad4f", { roughness: 0.35, metalness: 0.7 });
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.26, 12), brass);
    body.name = "model-gift-bell-body";
    body.position.y = 0.2;
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.018, 6, 12), brass);
    loop.name = "model-gift-bell-loop";
    loop.position.y = 0.36;
    const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), standard("#7a5a2b", { roughness: 0.5, metalness: 0.5 }));
    clapper.name = "model-gift-bell-clapper";
    clapper.position.y = 0.06;
    group.add(body, loop, clapper);
    return group;
  }
  if (model === "gift_leaf") {
    const leaf = standard("#7fa36b", { roughness: 0.8 });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.18), leaf);
    blade.name = "model-gift-leaf-blade";
    blade.position.y = 0.05;
    blade.rotation.y = 0.4;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), standard("#5c7a4b", { roughness: 0.85 }));
    stem.name = "model-gift-leaf-stem";
    stem.rotation.z = Math.PI / 2;
    stem.rotation.y = 0.4;
    stem.position.set(0.2, 0.055, -0.08);
    group.add(blade, stem);
    return group;
  }
  const tin = standard("#8c9aa3", { roughness: 0.45, metalness: 0.55 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 14), tin);
  body.name = "model-gift-tin-body";
  body.position.y = 0.15;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.035, 14), standard("#b7c2c8", { roughness: 0.4, metalness: 0.6 }));
  lid.name = "model-gift-tin-lid";
  lid.position.y = 0.285;
  group.add(body, lid);
  return group;
}

function buildPot(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-pot";
  const clay = standard("#b86a45", { roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.46, 16), clay);
  body.name = "model-pot-body";
  body.position.y = 0.26;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.045, 8, 18), standard("#c97b53", { roughness: 0.75 }));
  rim.name = "model-pot-rim";
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.5;
  group.add(body, rim);
  return group;
}

function buildPotShards(): THREE.Group {
  const group = new THREE.Group();
  group.name = "model-pot-shards";
  const clay = standard("#b86a45", { roughness: 0.85 });
  const glaze = standard("#5a88a3", { roughness: 0.55, metalness: 0.2 });
  const spots: Array<[number, number, number, number]> = [
    [0, 0.05, 0, 0.2],
    [0.22, 0.04, 0.12, 0.24],
    [-0.2, 0.045, 0.14, 0.18],
    [0.08, 0.04, -0.22, 0.16],
  ];
  spots.forEach(([x, y, z, size], index) => {
    const shard = new THREE.Mesh(new THREE.ConeGeometry(size, 0.11, 4), index % 2 === 0 ? clay : glaze);
    shard.name = `model-pot-shard-${index + 1}`;
    shard.position.set(x, y, z);
    shard.rotation.set(0.2 * index, 0.7 * index, 0.15 * index);
    group.add(shard);
  });
  return group;
}

function buildModel(model: MovableModelKind): THREE.Group {
  if (model === "cup") return buildCup();
  if (model === "lantern") return buildLantern();
  if (model === "letter_board") return buildLetterBoard();
  if (model === "workbench") return buildWorkbench();
  if (model === "nest") return buildNest();
  if (model === "gift_bell" || model === "gift_leaf" || model === "gift_tin") return buildGift(model);
  if (model === "pot") return buildPot();
  if (model === "pot_shards") return buildPotShards();
  return buildHat();
}

const ANCHOR_TILT: Record<MovableVisualAnchor, [number, number, number]> = {
  ground: [0, 0, 0],
  "left-hand": [0.18, 0, 0.12],
  "right-hand": [0.18, 0, -0.12],
  "alder-head": [0.04, 0.04, -0.08],
};

interface Entry {
  group: THREE.Group;
  model: MovableModelKind;
  pose: MovableVisualPose;
}

/**
 * World-space visual rig. Props are not parented to the Alder root so a placed
 * prop stays in the world; hand and head props are projected from the Alder root
 * each frame, which follows walking, turning, scaling and GLB/procedural handover.
 */
export function createMovablePropsRig(options: { groundY?: (x: number, z: number) => number } = {}): MovablePropsRig {
  const group = new THREE.Group();
  group.name = "movable-props-rig";
  const entries = new Map<string, Entry>();
  const groundY = options.groundY ?? (() => 0);
  const worldPos = new THREE.Vector3();
  const localVec = new THREE.Vector3();
  const worldQuat = new THREE.Quaternion();
  let debug: MovableVisualDebugState = { at: 0, props: [] };

  const removeEntry = (id: string): void => {
    const entry = entries.get(id);
    if (!entry) return;
    group.remove(entry.group);
    entry.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const mat of mats) mat.dispose();
    });
    entries.delete(id);
  };

  const setProps = (raw: unknown): void => {
    const props = parseMovableProps(raw);
    const keep = new Set<string>();
    for (const prop of props) {
      const pose = resolveMovablePose(prop);
      if (!pose) continue;
      keep.add(prop.id);
      const existing = entries.get(prop.id);
      if (existing && existing.model !== pose.model) removeEntry(prop.id);
      if (!entries.has(prop.id)) {
        const model = buildModel(pose.model);
        const propGroup = new THREE.Group();
        propGroup.name = `movable-prop-${prop.id}`;
        propGroup.userData.propId = prop.id;
        propGroup.add(model);
        propGroup.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = false;
          }
        });
        group.add(propGroup);
        entries.set(prop.id, { group: propGroup, model: pose.model, pose });
      } else {
        entries.get(prop.id)!.pose = pose;
      }
    }
    for (const id of [...entries.keys()]) {
      if (!keep.has(id)) removeEntry(id);
    }
  };

  const debugState = (): MovableVisualDebugState => debug;

  const update = (dt: number, elapsed: number, alderRoot: THREE.Object3D): void => {
    const safeDt = Number.isFinite(dt) ? dt : 0;
    const offsets = alderAnchorOffsets(alderRoot.userData?.glbLoaded === true);
    alderRoot.updateWorldMatrix(true, false);
    const nextProps: MovableVisualDebugEntry[] = [];
    for (const entry of entries.values()) {
      const pose = entry.pose;
      const propGroup = entry.group;
      let attachedTo: "ground" | "alder" = "ground";
      if (pose.anchor === "ground") {
        propGroup.position.set(pose.x, groundY(pose.x, pose.z), pose.z);
        propGroup.quaternion.identity();
        propGroup.rotation.y =
          pose.model === "letter_board" || pose.model === "workbench" || pose.model === "nest"
            ? 0
            : Math.round(pose.x * 0.37 + pose.z * 0.21) * 0.35;
        propGroup.scale.setScalar(1);
        propGroup.visible = true;
      } else {
        attachedTo = "alder";
        const local = pose.anchor === "alder-head" ? offsets.head : pose.anchor === "left-hand" ? offsets.left : offsets.right;
        localVec.set(local[0], local[1], local[2]);
        worldPos.copy(localVec);
        alderRoot.localToWorld(worldPos);
        propGroup.position.copy(worldPos);
        alderRoot.getWorldQuaternion(worldQuat);
        propGroup.quaternion.copy(worldQuat);
        const tilt = ANCHOR_TILT[pose.anchor];
        propGroup.rotateX(tilt[0]);
        propGroup.rotateY(tilt[1]);
        propGroup.rotateZ(tilt[2]);
        if (pose.anchor === "left-hand" || pose.anchor === "right-hand") {
          const sway = Math.sin(elapsed * 2.2 + (pose.anchor === "left-hand" ? 0 : 1.4)) * 0.035 * safeDt;
          propGroup.rotateZ(sway);
        }
        propGroup.scale.setScalar(1);
        propGroup.visible = Boolean(alderRoot.visible);
      }
      propGroup.userData.anchor = pose.anchor;
      propGroup.userData.attachedTo = attachedTo;
      propGroup.userData.model = entry.model;
      nextProps.push({
        id: pose.id,
        kind: pose.kind,
        label: pose.label,
        model: entry.model,
        anchor: pose.anchor,
        attachedTo,
        x: pose.x,
        z: pose.z,
        position: {
          x: Math.round(propGroup.position.x * 1000) / 1000,
          y: Math.round(propGroup.position.y * 1000) / 1000,
          z: Math.round(propGroup.position.z * 1000) / 1000,
        },
        visible: propGroup.visible,
      });
    }
    debug = { at: Date.now(), props: nextProps };
    group.userData.movableVisuals = debug;
    if (typeof window !== "undefined") {
      (window as unknown as { __alderMovableVisuals?: MovableVisualDebugState }).__alderMovableVisuals = debug;
    }
  };

  const dispose = (): void => {
    for (const id of [...entries.keys()]) removeEntry(id);
    group.userData.movableVisuals = undefined;
    if (typeof window !== "undefined") {
      delete (window as unknown as { __alderMovableVisuals?: MovableVisualDebugState }).__alderMovableVisuals;
    }
  };

  return { group, setProps, update, debugState, dispose };
}
