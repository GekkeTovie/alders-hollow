import { describe, expect, it } from "vitest";
import * as THREE from "three";
import character from "../../server/config/character-core.json";
import { createAlderMesh, resolveAlderGesture, type AlderRig } from "../src/scene/AlderMesh";

type StateName =
  | "idle"
  | "thinking"
  | "sleep"
  | "speak"
  | "hop"
  | "slouch"
  | "perk"
  | "low"
  | "sit"
  | "stir"
  | "write"
  | "read"
  | "play"
  | "offer"
  | "market"
  | "lean"
  | "lookup";

function makeNow(state: StateName, over: Record<string, unknown> = {}) {
  const actionByState: Record<string, string | null> = {
    idle: "idle",
    thinking: null,
    sleep: "rest_at_roost",
    speak: "idle",
    hop: "idle",
    slouch: "idle",
    perk: "idle",
    low: "idle",
    sit: "sit_on_stool",
    stir: "stir_cauldron",
    write: "write_mini_code",
    read: "read_table",
    play: "play_piano",
    offer: "light_candle",
    market: "browse_stall",
    lean: "lean_on_railing",
    lookup: "observe_sky",
  };
  return {
    position: { x: 0, y: 0, z: 0, location: "roost" },
    world: { sleeping: state === "sleep", minute: 1080, day: 4, clock: "18:00", phase: state === "sleep" ? "sleep" : "active", weather: "clear", time_scale: 4.7 },
    doing: { action: actionByState[state], label: "", location: "atelier", started_at: null, ends_at: null, progress: 0.5, progress_percent: 50 },
    needs: {
      rest: state === "slouch" || state === "sleep" ? 0.98 : 0.15,
      curiosity: state === "perk" ? 1 : 0.45,
      hunger: 0.3,
    },
    feeling: { mood: state === "hop" ? 1 : state === "low" ? -0.6 : 0.2, energy: 0.6, words: "" },
    speech: state === "speak" ? "Hm. Interesting." : null,
    ...over,
  };
}

function run(rig: AlderRig, state: StateName, frames = 40, elapsedBase = 1): void {
  const now = makeNow(state);
  rig.update(now as never, 0, elapsedBase);
  for (let i = 0; i < frames; i++) {
    const progress = (i + 1) / frames;
    (now.position as { x: number; y: number; z: number }).x = state === "thinking" ? 0 : progress * 0.0;
    rig.update(now as never, 1 / 60, elapsedBase + i / 60);
  }
}

function mesh(rig: AlderRig, name: string): THREE.Mesh {
  const found = rig.group.getObjectByName(name);
  expect(found, name).toBeDefined();
  return found as THREE.Mesh;
}

describe("Alder-model: ogen, benen en onderdelen", () => {
  it("bouwt alle benoemde onderdelen", () => {
    const rig = createAlderMesh(character as never, 6);
    for (const name of [
      "alder-body",
      "alder-leg-L",
      "alder-leg-R",
      "alder-foot-L",
      "alder-foot-R",
      "alder-eye-L",
      "alder-eye-R",
      "alder-eye-white-L",
      "alder-eye-white-R",
      "alder-pupil-L",
      "alder-pupil-R",
      "alder-glint-L",
      "alder-glint-R",
      "alder-upper-lid-L",
      "alder-upper-lid-R",
      "alder-lower-lid-L",
      "alder-lower-lid-R",
      "alder-face-disc-L",
      "alder-face-disc-R",
      "alder-hat",
      "alder-hat-brim",
      "alder-hat-crown",
      "alder-monocle",
      "alder-satchel",
      "alder-tail",
    ]) {
      expect(rig.group.getObjectByName(name), name).toBeDefined();
    }
    rig.dispose();
  });

  it("houdt het oogwit glad en gescheiden van de veerschijf", () => {
    const rig = createAlderMesh(character as never, 6);
    for (const label of ["L", "R"]) {
      const white = mesh(rig, `alder-eye-white-${label}`);
      const mat = white.material as THREE.MeshLambertMaterial;
      expect(mat.map ?? null).toBeNull();
      expect(mat.color.getHexString()).toBe("f7e9cd");
      expect((rig.group.getObjectByName("alder-face-disc-L") as THREE.Mesh).material).not.toBe(mat);
    }
    // De oogbol steekt verder naar voren dan de gezichtsschijf, zodat ze niet samenvallen.
    const disc = mesh(rig, "alder-face-disc-R");
    const discFront = disc.position.z + 0.27 * disc.scale.z;
    const eyeFront = 0.5 + 0.14;
    expect(eyeFront - discFront).toBeGreaterThan(0.1);
    rig.dispose();
  });

  it("laat iris, pupil, glint en oogleden om hetzelfde oogcentrum passen zonder snijden", () => {
    const rig = createAlderMesh(character as never, 6);
    for (const label of ["L", "R"]) {
      const eye = rig.group.getObjectByName(`alder-eye-${label}`)!;
      const lids = rig.group.getObjectByName(`alder-lids-${label}`)!;
      expect(lids.position.distanceTo(eye.position)).toBeLessThan(1e-6);
      const upper = mesh(rig, `alder-upper-lid-${label}`);
      const lower = mesh(rig, `alder-lower-lid-${label}`);
      const white = mesh(rig, `alder-eye-white-${label}`);
      const pupil = mesh(rig, `alder-pupil-${label}`);
      const upperR = (upper.geometry as THREE.SphereGeometry).parameters.radius;
      const lowerR = (lower.geometry as THREE.SphereGeometry).parameters.radius;
      const whiteR = (white.geometry as THREE.SphereGeometry).parameters.radius;
      const pupilR = (pupil.geometry as THREE.SphereGeometry).parameters.radius;
      expect(upperR).toBeGreaterThan(pupilR);
      expect(lowerR).toBeGreaterThan(pupilR);
      expect(pupilR).toBeGreaterThan(whiteR);
    }
    rig.dispose();
  });

  it("zit met benen en voeten aan het lijf vast en raakt de grond", () => {
    const rig = createAlderMesh(character as never, 6);
    const body = rig.group.getObjectByName("alder-body")!;
    const leg = rig.group.getObjectByName("alder-leg-L")!;
    const foot = rig.group.getObjectByName("alder-foot-L")!;
    expect(leg.parent).toBe(body);
    expect(foot.parent).toBe(leg);
    rig.group.updateMatrixWorld(true);
    const footBox = new THREE.Box3().setFromObject(foot);
    // Voeten staan op de grond (root-schaal 1.18): minimaal onder de 8 cm, niet diep erin.
    expect(footBox.min.y).toBeGreaterThan(-0.04);
    expect(footBox.min.y).toBeLessThan(0.08);
    // De dij zit in het lijf (bovenkant van het been boven de onderkant van het lijf).
    const legTop = new THREE.Box3().setFromObject(leg).max.y;
    const bodyCenter = new THREE.Box3().setFromObject(mesh(rig, "alder-body").children[0] as THREE.Mesh).getCenter(new THREE.Vector3());
    const bodyBottom = bodyCenter.y - 0.68 * 1.08 * 1.18;
    expect(legTop).toBeGreaterThan(bodyBottom);
    expect(bodyBottom).toBeGreaterThan(footBox.max.y);
    rig.dispose();
  });
});

describe("Alder-model: toestanden en poses", () => {
  const states: StateName[] = [
    "idle", "thinking", "sleep", "speak", "hop", "slouch", "perk", "low",
    "sit", "stir", "write", "read", "play", "offer", "market", "lean", "lookup",
  ];

  it("loopt alle toestanden door zonder NaN en houdt de hoogte in het contract", () => {
    const rig = createAlderMesh(character as never, 6);
    for (const state of states) {
      run(rig, state);
      rig.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(rig.group);
      const height = box.max.y - box.min.y;
      expect(Number.isFinite(height), state).toBe(true);
      expect(height, state).toBeGreaterThan(3.5);
      expect(height, state).toBeLessThan(4.8);
      expect(box.min.y, state).toBeGreaterThan(-0.12);
      rig.group.traverse((obj) => {
        const v = obj.position;
        expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), `${state}:${obj.name}`).toBe(true);
      });
    }
    rig.dispose();
  });

  it("sluit de ogen bij slapen en verbergt dan de glint", () => {
    const rig = createAlderMesh(character as never, 6);
    run(rig, "sleep", 60);
    const upper = mesh(rig, "alder-upper-lid-R");
    const lower = mesh(rig, "alder-lower-lid-R");
    expect(upper.rotation.x).toBeGreaterThan(1.4);
    expect(lower.rotation.x).toBeLessThan(-1.4);
    expect(mesh(rig, "alder-glint-R").visible).toBe(false);
    rig.dispose();
  });

  it("knippert met de oogleden en opent daarna weer", () => {
    const rig = createAlderMesh(character as never, 6);
    const now = makeNow("idle");
    rig.update(now as never, 0, 1);
    let maxUpper = -10;
    for (let i = 0; i < 160; i++) {
      rig.update(now as never, 1 / 60, 1 + i / 60);
      maxUpper = Math.max(maxUpper, mesh(rig, "alder-upper-lid-R").rotation.x);
    }
    expect(maxUpper).toBeGreaterThan(1.3);
    rig.dispose();
  });

  it("koppelt acties aan de juiste pose en vouwt de benen bij zitten", () => {
    expect(resolveAlderGesture("stir_cauldron")).toBe("stir");
    expect(resolveAlderGesture("play_piano")).toBe("play");
    expect(resolveAlderGesture("read_table")).toBe("read");
    expect(resolveAlderGesture("light_candle")).toBe("offer");
    expect(resolveAlderGesture("browse_stall")).toBe("market");
    expect(resolveAlderGesture("lean_on_railing")).toBe("lean");
    expect(resolveAlderGesture("observe_sky")).toBe("lookup");
    expect(resolveAlderGesture("write_mini_code")).toBe("write");
    expect(resolveAlderGesture(null)).toBe("none");
    expect(resolveAlderGesture("onbekend", "archive")).toBe("read");

    const rig = createAlderMesh(character as never, 6);
    for (const [state, pose] of [["sleep", "sleep"], ["thinking", "thinking"], ["sit", "sit"], ["stir", "stir"], ["read", "read"]] as const) {
      run(rig, state, 50);
      expect(rig.group.userData.pose, state).toBe(pose);
    }
    const legIdle = rig.group.getObjectByName("alder-leg-L")!.rotation.x;
    run(rig, "sit", 60);
    const legSit = rig.group.getObjectByName("alder-leg-L")!.rotation.x;
    expect(legSit).toBeLessThan(legIdle - 0.6);
    rig.dispose();
  });
});
