import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  alderAnchorOffsets,
  createMovablePropsRig,
  parseMovableProps,
  resolveMovablePose,
} from "../src/scene/MovableProps";

const base = {
  zone_id: "hearth_ring",
  building_id: null,
  location_id: "roost",
  locked: false,
  updated_at: "2026-12-29T10:00:00.000Z",
  updated_by: "seed",
};

describe("Golf 3 — visible movable props", () => {
  it("maps world_props_state to ground, hand and head anchors", () => {
    const resting = resolveMovablePose({
      id: "item:brass_cup",
      kind: "item",
      label: "Small brass cup",
      state: { x: 4.5, z: -27, held_by: null, hand: null, worn_by: null },
    })!;
    expect(resting).toMatchObject({ model: "cup", anchor: "ground", x: 4.5, z: -27 });
    const left = resolveMovablePose({
      id: "item:paper_lantern",
      kind: "item",
      label: "Paper lantern",
      state: { x: 1, z: 2, held_by: "Rook", hand: "left", worn_by: null },
    })!;
    expect(left).toMatchObject({ model: "lantern", anchor: "left-hand", heldBy: "Rook", hand: "left" });
    const right = resolveMovablePose({
      id: "hat:spare",
      kind: "hat",
      label: "Spare brimmed hat",
      state: { x: 0, z: 0, held_by: "Rook", hand: "right", worn_by: null },
    })!;
    expect(right).toMatchObject({ model: "hat", anchor: "right-hand" });
    const worn = resolveMovablePose({
      id: "hat:spare",
      kind: "hat",
      label: "Spare brimmed hat",
      state: { x: 4.5, z: -31, held_by: null, hand: null, worn_by: "alder" },
    })!;
    expect(worn).toMatchObject({ model: "hat", anchor: "alder-head", wornBy: "alder" });
    expect(resolveMovablePose({ id: "door:archive", kind: "door", state: {} } as never)).toBeNull();
  });

  it("parses only movable props with finite fallback coordinates", () => {
    const parsed = parseMovableProps([
      { id: "item:brass_cup", kind: "item", label: "Small brass cup", state: { x: 4.5, z: -27 } },
      { id: "hat:spare", kind: "hat", state: { x: "bad", z: null } },
      { id: "door:archive", kind: "door", state: { open: true } },
      null,
      "nope",
    ]);
    expect(parsed.map((prop) => prop.id)).toEqual(["item:brass_cup", "hat:spare"]);
    const hatPose = resolveMovablePose(parsed[1]!)!;
    expect(hatPose.x).toBe(0);
    expect(hatPose.z).toBe(0);
  });

  it("builds named models and places them on ground, in hands and on Alder's head", () => {
    const rig = createMovablePropsRig({ groundY: (x, z) => (x === 4.5 && z === -27 ? 0.4 : 0) });
    rig.setProps([
      {
        ...base,
        id: "item:brass_cup",
        kind: "item",
        label: "Small brass cup",
        state: { x: 4.5, z: -27, held_by: null, hand: null, worn_by: null },
      },
      {
        ...base,
        id: "item:paper_lantern",
        kind: "item",
        label: "Paper lantern",
        state: { x: 1, z: 2, held_by: "Rook", hand: "left", worn_by: null },
      },
      {
        ...base,
        id: "hat:spare",
        kind: "hat",
        label: "Spare brimmed hat",
        state: { x: 0, z: 0, held_by: null, hand: null, worn_by: "alder" },
      },
    ]);
    expect(rig.group.getObjectByName("movable-prop-item:brass_cup")).toBeDefined();
    expect(rig.group.getObjectByName("model-cup-bowl")).toBeDefined();
    expect(rig.group.getObjectByName("model-lantern-paper")).toBeDefined();
    expect(rig.group.getObjectByName("model-hat-brim")).toBeDefined();

    const alder = new THREE.Group();
    alder.position.set(10, 2, 20);
    alder.rotation.y = Math.PI / 2;
    alder.updateMatrixWorld(true);
    rig.update(1 / 60, 1, alder);

    const cup = rig.group.getObjectByName("movable-prop-item:brass_cup")!;
    expect(cup.position.toArray()).toEqual([4.5, 0.4, -27]);
    expect(cup.userData.anchor).toBe("ground");

    const offsets = alderAnchorOffsets(false);
    const expectedLeft = new THREE.Vector3(...offsets.left);
    alder.localToWorld(expectedLeft);
    const lantern = rig.group.getObjectByName("movable-prop-item:paper_lantern")!;
    expect(lantern.position.distanceTo(expectedLeft)).toBeLessThan(1e-6);
    expect(lantern.userData).toMatchObject({ anchor: "left-hand", attachedTo: "alder" });

    const expectedHead = new THREE.Vector3(...offsets.head);
    alder.localToWorld(expectedHead);
    const hat = rig.group.getObjectByName("movable-prop-hat:spare")!;
    expect(hat.position.distanceTo(expectedHead)).toBeLessThan(1e-6);
    expect(hat.userData).toMatchObject({ anchor: "alder-head", attachedTo: "alder" });
    expect(hat.position.y).toBeGreaterThan(lantern.position.y);

    const debug = rig.debugState();
    expect(debug.props).toHaveLength(3);
    expect(debug.props.find((prop) => prop.id === "hat:spare")).toMatchObject({
      model: "hat",
      anchor: "alder-head",
      attachedTo: "alder",
      visible: true,
    });

    // Removing a row removes its model; a GLB Alder uses higher anchor offsets.
    rig.setProps([
      {
        ...base,
        id: "item:paper_lantern",
        kind: "item",
        label: "Paper lantern",
        state: { x: 1, z: 2, held_by: "Rook", hand: "right", worn_by: null },
      },
    ]);
    expect(rig.group.getObjectByName("movable-prop-item:brass_cup")).toBeUndefined();
    expect(rig.group.getObjectByName("movable-prop-hat:spare")).toBeUndefined();
    alder.userData.glbLoaded = true;
    rig.update(1 / 60, 2, alder);
    const glbRight = new THREE.Vector3(...alderAnchorOffsets(true).right);
    alder.localToWorld(glbRight);
    const rightLantern = rig.group.getObjectByName("movable-prop-item:paper_lantern")!;
    expect(rightLantern.position.distanceTo(glbRight)).toBeLessThan(1e-6);
    expect(rightLantern.userData.anchor).toBe("right-hand");

    alder.visible = false;
    rig.update(1 / 60, 3, alder);
    expect(rightLantern.visible).toBe(false);

    rig.dispose();
    expect(rig.group.children).toHaveLength(0);
  });

  it("renders the workbench as a grounded 3D model", () => {
    const benchProp = {
      ...base,
      id: "workbench:roost",
      kind: "workbench" as const,
      label: "Roost workbench",
      state: { x: 7.2, z: -28.8, prototypes: [] },
    };
    expect(resolveMovablePose(benchProp)).toMatchObject({
      model: "workbench",
      anchor: "ground",
      x: 7.2,
      z: -28.8,
    });
    const rig = createMovablePropsRig({ groundY: () => 0.75 });
    const alder = new THREE.Group();
    rig.setProps([benchProp]);
    rig.update(1 / 60, 1, alder);
    const bench = rig.group.getObjectByName("movable-prop-workbench:roost") as THREE.Group;
    expect(bench).toBeTruthy();
    expect(bench.position.y).toBeCloseTo(0.75);
    expect(bench.getObjectByName("model-workbench-top")).toBeTruthy();
    expect(bench.getObjectByName("model-workbench-vise")).toBeTruthy();
    expect(rig.debugState().props[0]).toMatchObject({
      id: "workbench:roost",
      kind: "workbench",
      model: "workbench",
      anchor: "ground",
      attachedTo: "ground",
    });
    rig.dispose();
    expect(rig.group.children).toHaveLength(0);
  });

  it("renders the letter board as a grounded 3D model", () => {
    const boardProp = {
      ...base,
      id: "letter_board:roost",
      kind: "letter_board" as const,
      label: "Roost letter board",
      state: { x: 0.6, z: -27.4, letters: [], recent: {} },
    };
    expect(resolveMovablePose(boardProp)).toMatchObject({
      model: "letter_board",
      anchor: "ground",
      x: 0.6,
      z: -27.4,
    });
    const rig = createMovablePropsRig({ groundY: () => 1.5 });
    const alder = new THREE.Group();
    rig.setProps([boardProp]);
    rig.update(1 / 60, 1, alder);
    const board = rig.group.getObjectByName("movable-prop-letter_board:roost") as THREE.Group;
    expect(board).toBeTruthy();
    expect(board.position.y).toBeCloseTo(1.5);
    expect(board.getObjectByName("model-letter-board-plank")).toBeTruthy();
    expect(board.getObjectByName("model-letter-board-paper-1")).toBeTruthy();
    expect(rig.debugState().props[0]).toMatchObject({
      id: "letter_board:roost",
      kind: "letter_board",
      model: "letter_board",
      anchor: "ground",
      attachedTo: "ground",
    });
    rig.dispose();
    expect(rig.group.children).toHaveLength(0);
  });

  it("renders the nest, approved gifts and broken pot shards, and hides tossed gifts and cleaned shards", () => {
    const nestProp = {
      ...base,
      id: "nest:roost",
      kind: "nest" as const,
      label: "Roost nest",
      state: { x: 0, z: -29.4, favorite: null },
    };
    const bellApproved = {
      ...base,
      id: "gift:roost:bell",
      kind: "gift" as const,
      label: "Little brass bell",
      state: { status: "approved", x: 2.2, z: -28.9 },
    };
    const leafTossed = {
      ...base,
      id: "gift:roost:leaf",
      kind: "gift" as const,
      label: "Pressed moon leaf",
      state: { status: "tossed", x: 0, z: -28.7 },
    };
    const clayBroken = {
      ...base,
      id: "pot:roost:clay",
      kind: "pot" as const,
      label: "Terracotta herb pot",
      state: { status: "broken", x: 0.6, z: -29.6, shard_count: 3 },
    };
    const glazedCleaned = {
      ...base,
      id: "pot:roost:glazed",
      kind: "pot" as const,
      label: "Blue-glazed pot",
      state: { status: "cleaned", x: -2.5, z: -28.9, shard_count: 0 },
    };

    expect(resolveMovablePose(nestProp)).toMatchObject({ model: "nest", anchor: "ground", x: 0, z: -29.4 });
    expect(resolveMovablePose(bellApproved)).toMatchObject({ model: "gift_bell", anchor: "ground", x: 2.2, z: -28.9 });
    expect(resolveMovablePose(leafTossed)).toBeNull();
    expect(resolveMovablePose(clayBroken)).toMatchObject({ model: "pot_shards", anchor: "ground", x: 0.6, z: -29.6 });
    expect(resolveMovablePose(glazedCleaned)).toBeNull();

    const rig = createMovablePropsRig({ groundY: () => 0.25 });
    const alder = new THREE.Group();
    rig.setProps([nestProp, bellApproved, leafTossed, clayBroken, glazedCleaned]);
    rig.update(1 / 60, 1, alder);
    const nest = rig.group.getObjectByName("movable-prop-nest:roost") as THREE.Group;
    expect(nest.position.y).toBeCloseTo(0.25);
    expect(nest.getObjectByName("model-nest-rim")).toBeTruthy();
    const bell = rig.group.getObjectByName("movable-prop-gift:roost:bell") as THREE.Group;
    expect(bell.position.x).toBeCloseTo(2.2);
    expect(bell.position.z).toBeCloseTo(-28.9);
    expect(bell.getObjectByName("model-gift-bell-body")).toBeTruthy();
    expect(rig.group.getObjectByName("movable-prop-gift:roost:leaf")).toBeUndefined();
    const shards = rig.group.getObjectByName("movable-prop-pot:roost:clay") as THREE.Group;
    expect(shards.position.x).toBeCloseTo(0.6);
    expect(shards.getObjectByName("model-pot-shard-1")).toBeTruthy();
    expect(shards.getObjectByName("model-pot-shard-3")).toBeTruthy();
    expect(rig.group.getObjectByName("movable-prop-pot:roost:glazed")).toBeUndefined();
    expect(rig.debugState().props.map((prop) => prop.id).sort()).toEqual([
      "gift:roost:bell",
      "nest:roost",
      "pot:roost:clay",
    ]);

    rig.setProps([
      nestProp,
      { ...bellApproved, state: { status: "tossed", x: 2.2, z: -28.9 } },
      { ...clayBroken, state: { status: "cleaned", x: 0.6, z: -29.6, shard_count: 0 } },
    ]);
    expect(rig.group.getObjectByName("movable-prop-gift:roost:bell")).toBeUndefined();
    expect(rig.group.getObjectByName("movable-prop-pot:roost:clay")).toBeUndefined();
    expect(rig.group.getObjectByName("movable-prop-nest:roost")).toBeTruthy();
    rig.dispose();
    expect(rig.group.children).toHaveLength(0);
  });
});
