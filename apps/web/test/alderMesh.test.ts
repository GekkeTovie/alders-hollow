import { describe, expect, it } from "vitest";
import * as THREE from "three";
import character from "../../server/config/character-core.json";
import { ALDER_CHAIR_SEAT_HEIGHT, createAlderMesh, resolveAlderGesture, type AlderRig } from "../src/scene/AlderMesh";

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
    world: { sleeping: state === "sleep", minute: 1080, day: 4, clock: "18:00", phase: state === "sleep" ? "sleep" : "active", weather: "clear", time_scale: 3 },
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

  it("tilt bij zitten naar stoelhoogte en zakt bij slapen in 0,8 s", () => {
    const rig = createAlderMesh(character as never, 6);
    const idle = makeNow("idle");
    rig.update(idle as never, 0, 1);
    for (let i = 0; i < 60; i++) rig.update(idle as never, 1 / 60, 1 + i / 60);
    expect(rig.group.position.y).toBeCloseTo(0, 1);
    expect(rig.group.userData.sleepMix).toBe(0);

    const sit = makeNow("sit", { doing: { ...makeNow("sit").doing, action: "sit_at_piano", prop_id: "sound_stool" } });
    rig.update(sit as never, 0, 2);
    for (let i = 0; i < 80; i++) rig.update(sit as never, 1 / 60, 2 + i / 60);
    expect(rig.group.userData.propPose).toBe("piano");
    expect(ALDER_CHAIR_SEAT_HEIGHT).toBe(0.42);
    expect(rig.group.position.y).toBeGreaterThan(0.35);
    expect(rig.group.position.y).toBeLessThanOrEqual(ALDER_CHAIR_SEAT_HEIGHT + 0.01);

    // Neerleggen: na 0,4 s half, na 0,8 s volledig; daarna weer opstaan in 0,8 s.
    const awake = makeNow("thinking");
    rig.update(awake as never, 0, 3);
    for (let i = 0; i < 80; i++) rig.update(awake as never, 1 / 60, 3 + i / 60);
    const asleep = makeNow("sleep");
    for (let i = 0; i < 24; i++) rig.update(asleep as never, 1 / 60, 4.5 + i / 60);
    expect(rig.group.userData.sleepMix).toBeCloseTo(0.5, 1);
    for (let i = 0; i < 26; i++) rig.update(asleep as never, 1 / 60, 5 + i / 60);
    expect(rig.group.userData.sleepMix).toBe(1);
    for (let i = 0; i < 24; i++) rig.update(awake as never, 1 / 60, 6 + i / 60);
    expect(rig.group.userData.sleepMix).toBeCloseTo(0.5, 1);
    for (let i = 0; i < 30; i++) rig.update(awake as never, 1 / 60, 7 + i / 60);
    expect(rig.group.userData.sleepMix).toBe(0);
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

  it("houdt boek, lepel of flesje vast, luistert en knipoogt op een groet", () => {
    const rig = createAlderMesh(character as never, 6);
    const withAction = (action: string, extra: Record<string, unknown> = {}) =>
      makeNow("idle", { doing: { ...makeNow("idle").doing, action }, ...extra });
    rig.update(makeNow("idle") as never, 0, 1);

    const hold = (action: string, frames = 18) => {
      const now = withAction(action);
      rig.update(now as never, 1 / 60, 1 + frames / 60);
      for (let i = 0; i < frames; i++) rig.update(now as never, 1 / 60, 1 + (i + 1) / 60);
    };
    hold("read_table");
    expect(rig.group.userData.heldProp).toBe("book");
    expect(mesh(rig, "alder-book").visible).toBe(true);
    expect(mesh(rig, "alder-spoon").visible).toBe(false);
    hold("stir_cauldron");
    expect(rig.group.userData.heldProp).toBe("spoon");
    expect(mesh(rig, "alder-spoon").visible).toBe(true);
    expect(mesh(rig, "alder-book").visible).toBe(false);
    hold("mix_flasks");
    expect(rig.group.userData.heldProp).toBe("vial");
    expect(mesh(rig, "alder-vial").visible).toBe(true);
    hold("play_piano");
    expect(rig.group.userData.heldProp).toBe("none");
    expect(mesh(rig, "alder-vial").visible).toBe(false);

    // Luisteren: hoofd 0,25 rad gekanteld en oorpluim op; stemmen: eigen subvariant.
    hold("listen_owls", 40);
    expect(rig.group.userData.playVariant).toBe("listen");
    expect(rig.group.userData.listenPose).toBe(true);
    expect((rig.group.getObjectByName("alder-head") as THREE.Object3D).rotation.z).toBeGreaterThan(0.2);
    hold("tune_instrument", 40);
    expect(rig.group.userData.playVariant).toBe("tune");
    expect(rig.group.userData.listenPose).toBe(false);

    // Event-gestuurde knipoog op een groet: alleen het rechterooglid gaat dicht.
    const calm = makeNow("idle");
    rig.update(calm as never, 1 / 60, 9);
    const hello = makeNow("idle", { speech: "Good evening!", active_offering_count: 0 });
    for (let i = 0; i < 6; i++) rig.update(hello as never, 1 / 60, 9.05 + i / 60);
    expect(rig.group.userData.eventWink).toBe(true);
    expect(rig.group.userData.eventWave).toBe(true);
    const left = mesh(rig, "alder-upper-lid-L").rotation.x;
    const right = mesh(rig, "alder-upper-lid-R").rotation.x;
    expect(right - left).toBeGreaterThan(0.4);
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
