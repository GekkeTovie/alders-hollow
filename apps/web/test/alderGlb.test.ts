import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { NowResponse } from "@alders-hollow/shared";
import character from "../../server/config/character-core.json";
import { createAlderMesh, resolveAlderGesture } from "../src/scene/AlderMesh";
import {
  ALDER_GLB_SCALE,
  ALDER_GLB_URL,
  ALDER_REQUIRED_CLIPS,
  GESTURE_TO_CLIP,
  createAlderGlbController,
  resolveAlderClip,
} from "../src/scene/AlderGlb";

const GLB_PATH = path.resolve(__dirname, "../public/assets/alder/alder_rigged.glb");

interface GltfJson {
  asset?: { version?: string };
  nodes?: Array<{ name?: string; mesh?: number; skin?: number; camera?: number }>;
  meshes?: Array<{ name?: string; primitives?: Array<{ attributes?: Record<string, number>; indices?: number }> }>;
  skins?: Array<{ joints?: number[] }>;
  animations?: Array<{
    name?: string;
    channels?: Array<{ sampler?: number; target?: { node?: number; path?: string } }>;
    samplers?: Array<{ input?: number; output?: number }>;
  }>;
  accessors?: Array<{ type?: string; count?: number; min?: number[]; max?: number[]; bufferView?: number; componentType?: number; byteOffset?: number }>;
  bufferViews?: Array<{ buffer?: number; byteOffset?: number; byteLength?: number; byteStride?: number }>;
  materials?: Array<{ name?: string }>;
  cameras?: unknown[];
  extensions?: Record<string, unknown>;
}

function readGlb(file: string): { json: GltfJson; bin: Buffer; binLength: number; fileLength: number; magic: string; version: number } {
  const buf = fs.readFileSync(file);
  const magic = buf.toString("utf8", 0, 4);
  const version = buf.readUInt32LE(4);
  const fileLength = buf.readUInt32LE(8);
  let off = 12;
  let json: GltfJson | null = null;
  let bin = Buffer.alloc(0);
  let binLength = 0;
  while (off < fileLength) {
    const chunkLength = buf.readUInt32LE(off);
    const chunkType = buf.toString("utf8", off + 4, off + 8);
    if (chunkType === "JSON") json = JSON.parse(buf.toString("utf8", off + 8, off + 8 + chunkLength)) as GltfJson;
    if (chunkType === "BIN\0") {
      bin = buf.subarray(off + 8, off + 8 + chunkLength);
      binLength = chunkLength;
    }
    off += 8 + chunkLength;
  }
  if (!json) throw new Error("GLB has no JSON chunk");
  return { json, bin, binLength, fileLength, magic, version };
}

function readAccessor(json: GltfJson, bin: Buffer, index: number): number[] | number[][] {
  const accessor = json.accessors?.[index];
  const view = accessor?.bufferView !== undefined ? json.bufferViews?.[accessor.bufferView] : undefined;
  if (!accessor || !view) throw new Error(`accessor ${index} missing`);
  const comps = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[accessor.type ?? ""] ?? 1;
  const bytes = ({ 5126: 4, 5123: 2, 5121: 1, 5125: 4 } as Record<number, number>)[accessor.componentType ?? 5126] ?? 4;
  const stride = view.byteStride || comps * bytes;
  const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out: Array<number | number[]> = [];
  for (let i = 0; i < (accessor.count ?? 0); i++) {
    const row: number[] = [];
    for (let c = 0; c < comps; c++) {
      const o = base + i * stride + c * bytes;
      if (accessor.componentType === 5126) row.push(bin.readFloatLE(o));
      else if (accessor.componentType === 5123) row.push(bin.readUInt16LE(o));
      else if (accessor.componentType === 5121) row.push(bin.readUInt8(o));
      else row.push(bin.readUInt32LE(o));
    }
    out.push(comps === 1 ? row[0]! : row);
  }
  return out as number[] | number[][];
}

function makeNow(over: Record<string, unknown> = {}) {
  return {
    position: { x: 0, y: 0, z: 0, location: "roost" },
    world: { sleeping: false, minute: 1080, day: 4, clock: "18:00", phase: "active", weather: "clear", time_scale: 3 },
    doing: {
      action: null as string | null,
      label: "",
      location: "roost",
      started_at: null,
      ends_at: null,
      progress: 0,
      progress_percent: 0,
    },
    needs: { rest: 0.15, curiosity: 0.45, social: 0.5, expression: 0.5, quiet: 0.5, food: 0.5, stimulation: 0.5 },
    feeling: { mood: 0.1, energy: 0.6, words: "" },
    speech: null as string | null,
    ...over,
  } as unknown as NowResponse;
}

describe("Alder rigged GLB asset", () => {
  it("is een geldige binaire glTF 2.0 met skin, botten en alle clips", () => {
    expect(fs.existsSync(GLB_PATH)).toBe(true);
    expect(ALDER_GLB_URL).toBe("/assets/alder/alder_rigged.glb");
    const { json, magic, version, fileLength } = readGlb(GLB_PATH);
    expect(magic).toBe("glTF");
    expect(version).toBe(2);
    expect(fileLength).toBe(fs.statSync(GLB_PATH).size);
    expect(json.asset?.version).toBe("2.0");

    expect(json.skins?.length ?? 0).toBeGreaterThanOrEqual(1);
    const joints = json.skins![0]!.joints ?? [];
    expect(joints.length).toBeGreaterThanOrEqual(10);
    const jointNames = joints.map((idx) => json.nodes?.[idx]?.name ?? "");
    for (const bone of ["root", "hips", "chest", "head", "wing_L", "wing_R", "leg_L", "leg_R", "foot_L", "foot_R", "tail", "hat", "satchel"]) {
      expect(jointNames, bone).toContain(bone);
    }
    expect(json.meshes?.length).toBe(1);
    expect(json.meshes![0]!.primitives?.every((p) => p.attributes?.JOINTS_0 !== undefined && p.attributes?.WEIGHTS_0 !== undefined)).toBe(true);

    const names = (json.animations ?? []).map((a) => a.name ?? "");
    for (const clip of ALDER_REQUIRED_CLIPS) expect(names, clip).toContain(clip);
    for (const animation of json.animations ?? []) {
      expect(animation.channels?.length ?? 0).toBeGreaterThan(10);
      expect(animation.samplers?.length ?? 0).toBeGreaterThan(0);
    }
    expect(json.cameras).toBeUndefined();
    expect(json.extensions?.KHR_lights_punctual).toBeUndefined();
    expect(json.materials?.length ?? 0).toBeGreaterThanOrEqual(10);
  });

  it("animeert de juiste botten en verplaatst de heup op de verticale as", () => {
    const { json, bin } = readGlb(GLB_PATH);
    expect(JSON.stringify(json)).not.toContain("ground_shadow");
    const nodeName = (index: number | undefined) => json.nodes?.[index ?? -1]?.name ?? "";
    const rotationValues = (clip: string, bone: string) => {
      const animation = (json.animations ?? []).find((a) => a.name === clip);
      const channel = animation?.channels?.find((c) => c.target?.path === "rotation" && nodeName(c.target?.node) === bone);
      const sampler = channel?.sampler !== undefined ? animation?.samplers?.[channel.sampler] : undefined;
      return readAccessor(json, bin, sampler!.output!) as number[][];
    };
    const translationValues = (clip: string, bone: string) => {
      const animation = (json.animations ?? []).find((a) => a.name === clip);
      const channel = animation?.channels?.find((c) => c.target?.path === "translation" && nodeName(c.target?.node) === bone);
      const sampler = channel?.sampler !== undefined ? animation?.samplers?.[channel.sampler] : undefined;
      return readAccessor(json, bin, sampler!.output!) as number[][];
    };
    const maxAngle = (quats: number[][]) => {
      let max = 0;
      for (let i = 1; i < quats.length; i++) {
        const a = quats[0]!;
        const b = quats[i]!;
        const dot = Math.abs(a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!);
        max = Math.max(max, (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI);
      }
      return max;
    };
    const range = (values: number[][], axis: number) => {
      const list = values.map((v) => v[axis]!);
      return Math.max(...list) - Math.min(...list);
    };

    // call opens the beak and gestures with the right wing; play taps both wings.
    expect(maxAngle(rotationValues("call", "beak_lower"))).toBeGreaterThan(10);
    expect(maxAngle(rotationValues("call", "wing_R"))).toBeGreaterThan(5);
    expect(maxAngle(rotationValues("play", "wing_L"))).toBeGreaterThan(5);
    expect(maxAngle(rotationValues("play", "wing_R"))).toBeGreaterThan(5);

    // hop, walk and sit move the hips along glTF Y (up); X and Z stay constant.
    for (const [clip, minY, maxY] of [
      ["hop", 0.2, 0.4],
      ["walk", 0.03, 0.08],
      ["sit", 0.005, 0.2],
    ] as const) {
      const hips = translationValues(clip, "hips");
      expect(range(hips, 1), `${clip} hips Y`).toBeGreaterThan(minY);
      expect(range(hips, 1), `${clip} hips Y`).toBeLessThan(maxY);
      expect(range(hips, 0), `${clip} hips X`).toBeLessThan(0.001);
      expect(range(hips, 2), `${clip} hips Z`).toBeLessThan(0.001);
    }
    const sit = translationValues("sit", "hips");
    expect(Math.max(...sit.map((v) => v[1]!))).toBeLessThan(0.62);
  });

  it("heeft de juiste maat, staat op de grond en kijkt naar +Z", () => {
    const { json } = readGlb(GLB_PATH);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const mesh of json.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        const acc = json.accessors?.[primitive.attributes!.POSITION!];
        expect(acc?.min?.length).toBe(3);
        expect(acc?.max?.length).toBe(3);
        minX = Math.min(minX, acc!.min![0]!);
        maxX = Math.max(maxX, acc!.max![0]!);
        minY = Math.min(minY, acc!.min![1]!);
        maxY = Math.max(maxY, acc!.max![1]!);
        minZ = Math.min(minZ, acc!.min![2]!);
        maxZ = Math.max(maxZ, acc!.max![2]!);
      }
    }
    expect(minY).toBeGreaterThan(-0.05);
    expect(minY).toBeLessThan(0.08);
    expect(maxY).toBeGreaterThan(3.4);
    expect(maxY).toBeLessThan(3.9);
    expect(maxY * 1.18 * ALDER_GLB_SCALE).toBeGreaterThan(4.0);
    expect(maxY * 1.18 * ALDER_GLB_SCALE).toBeLessThan(4.35);
    expect(maxX - minX).toBeGreaterThan(1.4);
    expect(maxX - minX).toBeLessThan(2.1);
    expect(maxZ - minZ).toBeGreaterThan(1.4);
    expect(maxZ - minZ).toBeLessThan(2.2);
    expect(maxZ).toBeGreaterThan(Math.abs(minZ) * 0.8);
    expect(minZ).toBeLessThan(0);
  });
});

describe("Alder clip-mapping en controller", () => {
  it("koppelt toestanden en poses aan de juiste GLB-clip", () => {
    expect(resolveAlderGesture("stir_cauldron")).toBe("stir");
    expect(GESTURE_TO_CLIP.lookup).toBe("look_around");
    expect(resolveAlderClip(makeNow({ world: { ...makeNow().world, sleeping: true } }))).toBe("sleep");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "walk_to" } }), { moving: true })).toBe("walk");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "rest_at_roost" } }), { sitting: true })).toBe("sit");
    expect(resolveAlderClip(makeNow({ speech: "Good evening." }))).toBe("call");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "speak_aloud" } }))).toBe("call");
    expect(resolveAlderClip(makeNow(), { elapsed: 0.2 })).toBe("think");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "stir_cauldron" } }), { gesture: "stir" })).toBe("stir");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "write_mini_code" } }), { gesture: "write" })).toBe("write");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "read_archive" } }), { gesture: "read" })).toBe("read");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "play_piano" } }), { gesture: "play" })).toBe("play");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "light_candle" } }), { gesture: "offer" })).toBe("offer");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "browse_stall" } }), { gesture: "market" })).toBe("market");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "observe_edge" } }), { gesture: "lean" })).toBe("lean");
    expect(resolveAlderClip(makeNow({ doing: { ...makeNow().doing, action: "observe_sky" } }), { gesture: "lookup" })).toBe("look_around");

    const happy = makeNow({ feeling: { mood: 0.8, energy: 0.7, words: "" } });
    expect(resolveAlderClip(happy, { elapsed: 0.5 })).toBe("wave");
    expect(resolveAlderClip(happy, { elapsed: 9.3 })).toBe("hop");
    expect(resolveAlderClip(happy, { elapsed: 4 })).toBe("think");
  });

  it("laadt de GLB asynchroon, speelt clips en valt stil terug bij falen", async () => {
    const scene = new THREE.Group();
    const node = new THREE.Object3D();
    node.name = "root";
    scene.add(node);
    const animations = ALDER_REQUIRED_CLIPS.map(
      (name) => new THREE.AnimationClip(name, 1, [new THREE.NumberKeyframeTrack("root.position[x]", [0, 1], [0, 0.2])]),
    );
    const root = new THREE.Group();
    let ready: string[] = [];
    const controller = createAlderGlbController(root, {
      load: async () => ({ scene, animations }),
      onReady: (names) => {
        ready = names;
      },
    });
    expect(root.getObjectByName("alder-glb")).toBeDefined();
    expect(controller.isLoaded()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(controller.isLoaded()).toBe(true);
    expect(ready.sort()).toEqual([...ALDER_REQUIRED_CLIPS].sort());
    controller.update(makeNow({ doing: { ...makeNow().doing, action: "walk_to" } }), 0.016, 0.1, { moving: true });
    expect(controller.currentClip()).toBe("walk");
    controller.update(makeNow({ speech: "Hm." }), 0.016, 0.2);
    expect(controller.currentClip()).toBe("call");
    controller.update(makeNow({ world: { ...makeNow().world, sleeping: true } }), 0.016, 0.3);
    expect(controller.currentClip()).toBe("sleep");

    // A finished one-shot (wave) rests in idle for the rest of its window and can play again later.
    controller.dispose();
    const greetRoot = new THREE.Group();
    const greeting = createAlderGlbController(greetRoot, { load: async () => ({ scene, animations }) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const happyNow = makeNow({ feeling: { mood: 0.8, energy: 0.7, words: "" } });
    for (let i = 0; i < 12; i++) greeting.update(happyNow, 0.1, 0.5);
    expect(greeting.currentClip()).toBe("idle");
    greeting.update(happyNow, 0.1, 0.6);
    expect(greeting.currentClip()).toBe("idle");
    greeting.update(happyNow, 0.1, 4.0);
    expect(greeting.currentClip()).toBe("think");
    greeting.update(happyNow, 0.1, 16.5);
    expect(greeting.currentClip()).toBe("wave");
    greeting.dispose();
    controller.dispose();
    expect(root.getObjectByName("alder-glb")).toBeUndefined();
    expect(controller.isLoaded()).toBe(false);

    const fallbackRoot = new THREE.Group();
    const errors: unknown[] = [];
    const failed = createAlderGlbController(fallbackRoot, {
      load: async () => {
        throw new Error("offline");
      },
      onError: (error) => errors.push(error),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(failed.isLoaded()).toBe(false);
    expect(errors.length).toBe(1);
    failed.dispose();
  });

  it("houdt de procedurele uil als terugval zonder browser en geeft alles netjes vrij", () => {
    const rig = createAlderMesh(character as never, 6);
    expect(rig.group.getObjectByName("alder-glb")).toBeDefined();
    expect(rig.group.userData.glbLoaded).toBeUndefined();
    expect(rig.group.getObjectByName("alder-body")).toBeDefined();
    const now = makeNow();
    rig.update(now as never, 0, 0);
    rig.update(now as never, 1 / 60, 0.1);
    expect(rig.group.getObjectByName("alder-body")!.visible).toBe(true);
    rig.dispose();
  });
});
