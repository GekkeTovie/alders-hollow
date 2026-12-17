import * as THREE from "three";
import type { CharacterCore, NowResponse } from "@alders-hollow/shared";
import { createDitherMaterial, createDitherStandardMaterial } from "./DitherMaterial";

export interface AlderRig {
  group: THREE.Group;
  update(now: NowResponse, dt: number, elapsed: number, yawHint?: number): void;
  dispose(): void;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

function shortestAngle(target: number, current: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function makeGlowTexture(color: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const c = new THREE.Color(color);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.32, `rgba(${r},${g},${b},0.55)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Procedurele low-poly alchemie-uil Alder:
 * compacte ronde uil, te grote scheve puntmuts, oplichtende koperen monocle,
 * leren schoudertas en stemming-animaties uit character-core.json.
 */
export function createAlderMesh(character: CharacterCore, levels = 6): AlderRig {
  const vis = character.visuals;
  const primary = vis.primary_color || "#4A3B32";
  const accent = vis.accent_color || "#D49B54";
  const hatColor = vis.hat_color || "#2C2E43";
  const monocleColor = vis.emissive_monocle_color || "#FFB84C";

  const lam = (color: THREE.ColorRepresentation, extra: THREE.MeshLambertMaterialParameters = {}) =>
    createDitherMaterial({ color, flatShading: true, ...extra }, { levels, strength: 0.9 });

  const mats = {
    primary: lam(primary),
    primaryDark: lam(new THREE.Color(primary).multiplyScalar(0.72)),
    cream: lam(new THREE.Color(accent).lerp(new THREE.Color("#F2E4C8"), 0.56)),
    accent: lam(accent),
    hat: lam(hatColor),
    hatBand: lam(new THREE.Color(accent).multiplyScalar(0.82)),
    leather: lam("#6A472A"),
    leatherDark: lam("#4B3222"),
    eyeWhite: lam("#F7E9CD"),
    pupil: new THREE.MeshBasicMaterial({ color: 0x1a130e }),
    eyeGlint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    beak: lam(new THREE.Color(accent).lerp(new THREE.Color("#E7A94F"), 0.4)),
    brass: createDitherStandardMaterial(
      {
        color: accent,
        emissive: monocleColor,
        emissiveIntensity: 2.1,
        metalness: 0.65,
        roughness: 0.26,
        flatShading: true,
      },
      { levels, strength: 0.55 },
    ),
    goldBasic: new THREE.MeshBasicMaterial({ color: monocleColor }),
    glass: new THREE.MeshBasicMaterial({
      color: monocleColor,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x04060a, transparent: true, opacity: 0.34, depthWrite: false }),
  };

  const root = new THREE.Group();
  root.name = character.name || "Alder";
  root.scale.setScalar(1.18);

  // Zachte schaduwvlek onder de uil.
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.75, 16), mats.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  shadow.scale.set(1.05, 0.72, 1);
  root.add(shadow);

  /* ------------------------------- Voeten ------------------------------- */
  const footMat = mats.accent;
  const footGeom = new THREE.ConeGeometry(0.055, 0.24, 4);
  footGeom.rotateX(Math.PI / 2);
  const makeFoot = (side: number): THREE.Group => {
    const foot = new THREE.Group();
    foot.position.set(side * 0.27, 0.2, 0.12);
    for (const offset of [-0.085, 0, 0.085]) {
      const toe = new THREE.Mesh(footGeom, footMat);
      toe.position.set(offset, 0, 0.06);
      toe.rotation.y = offset * 2.2;
      foot.add(toe);
    }
    return foot;
  };
  const footL = makeFoot(-1);
  const footR = makeFoot(1);
  root.add(footL, footR);

  /* -------------------------------- Lijf -------------------------------- */
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 1.05;
  root.add(bodyGroup);

  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68, 1), mats.primary);
  body.scale.set(1.0, 1.08, 0.9);
  bodyGroup.add(body);

  const belly = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), mats.cream);
  belly.scale.set(0.8, 0.88, 0.42);
  belly.position.set(0, -0.08, 0.36);
  bodyGroup.add(belly);

  // Vleugels aan scharniergroepen.
  const wingGeometry = new THREE.IcosahedronGeometry(0.27, 0);
  const makeWing = (side: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.6, 0.1, -0.02);
    const wing = new THREE.Mesh(wingGeometry, mats.primaryDark);
    wing.scale.set(0.66, 1.55, 0.92);
    wing.position.set(side * 0.03, -0.34, 0);
    pivot.add(wing);
    return pivot;
  };
  const wingL = makeWing(-1);
  const wingR = makeWing(1);
  bodyGroup.add(wingL, wingR);
  wingL.rotation.z = -0.17;
  wingR.rotation.z = 0.17;

  // Staartveertjes achter.
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 5), mats.primaryDark);
  tail.position.set(0, -0.3, -0.52);
  tail.rotation.x = -0.85;
  bodyGroup.add(tail);

  // Leren schoudertas + riem.
  const satchel = new THREE.Group();
  satchel.position.set(-0.56, -0.27, 0.2);
  satchel.rotation.set(0.08, 0.32, 0.14);
  const satchelBody = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.18), mats.leather);
  satchel.add(satchelBody);
  const satchelFlap = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.17, 0.2), mats.leatherDark);
  satchelFlap.position.set(0, 0.13, 0.01);
  satchel.add(satchelFlap);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.035), mats.brass);
  buckle.position.set(0, 0.09, 0.105);
  satchel.add(buckle);
  bodyGroup.add(satchel);

  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.42, 0.42, 0.34),
    new THREE.Vector3(0.2, 0.26, 0.57),
    new THREE.Vector3(-0.18, 0.02, 0.6),
    new THREE.Vector3(-0.5, -0.15, 0.39),
  ]);
  const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 14, 0.035, 4, false), mats.leatherDark);
  bodyGroup.add(strap);

  /* -------------------------------- Hoofd ------------------------------- */
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.5, 0);
  bodyGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, 1), mats.primary);
  head.scale.set(1.08, 0.96, 0.98);
  head.position.y = 0.06;
  headGroup.add(head);

  const discGeom = new THREE.SphereGeometry(0.26, 10, 8);
  const makeEye = (side: number): { group: THREE.Group; lid: THREE.Mesh; pupil: THREE.Mesh } => {
    const disc = new THREE.Mesh(discGeom, mats.cream);
    disc.scale.set(1.0, 0.95, 0.32);
    disc.position.set(side * 0.2, 0.08, 0.4);
    headGroup.add(disc);

    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.2, 0.1, 0.49);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), mats.eyeWhite);
    eyeGroup.add(white);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 6), mats.pupil);
    pupil.position.set(side * -0.012, 0.004, 0.082);
    eyeGroup.add(pupil);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.019, 5, 4), mats.eyeGlint);
    glint.position.set(side * -0.012 + 0.028, 0.032, 0.132);
    eyeGroup.add(glint);

    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mats.primary);
    lid.scale.set(1, 0.02, 0.62);
    lid.position.z = 0.032;
    lid.visible = false;
    eyeGroup.add(lid);

    headGroup.add(eyeGroup);
    return { group: eyeGroup, lid, pupil };
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  const beakGeom = new THREE.ConeGeometry(0.115, 0.27, 4);
  beakGeom.rotateX(Math.PI / 2);
  const beak = new THREE.Mesh(beakGeom, mats.beak);
  beak.position.set(0, -0.05, 0.58);
  headGroup.add(beak);

  // Oorpluimen (perken bij nieuwsgierigheid).
  const makeTuft = (side: number): THREE.Group => {
    const tuft = new THREE.Group();
    tuft.position.set(side * 0.32, 0.42, -0.01);
    const main = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.38, 4), mats.primary);
    main.position.y = 0.19;
    tuft.add(main);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 4), mats.accent);
    tip.position.y = 0.4;
    tuft.add(tip);
    tuft.rotation.z = side * -0.28; // linkertuim (-x) kantelt naar buiten
    headGroup.add(tuft);
    return tuft;
  };
  const tuftL = makeTuft(-1);
  const tuftR = makeTuft(1);

  // Te grote, scheefstaande puntmuts.
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 0.36, -0.01);
  hatGroup.rotation.set(0.05, 0.03, -0.21);
  headGroup.add(hatGroup);

  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.85, 0.085, 9), mats.hat);
  brim.position.y = 0.03;
  hatGroup.add(brim);

  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.16, 7), mats.hat);
  crown.position.y = 0.6;
  hatGroup.add(crown);

  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.515, 0.55, 0.16, 9), mats.hatBand);
  hatBand.position.y = 0.2;
  hatGroup.add(hatBand);
  const hatBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.17, 0.06), mats.brass);
  hatBuckle.position.set(0, 0.2, 0.49);
  hatGroup.add(hatBuckle);

  const bentTip = new THREE.Group();
  bentTip.position.set(0.02, 1.16, 0);
  bentTip.rotation.z = -0.72;
  const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.64, 7), mats.hat);
  tipCone.position.y = 0.25;
  bentTip.add(tipCone);
  const hatStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), mats.goldBasic);
  hatStar.position.set(0.1, 0.56, 0.02);
  bentTip.add(hatStar);
  hatGroup.add(bentTip);

  const charm = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), mats.goldBasic);
  charm.position.set(-0.58, 0.0, 0.24);
  hatGroup.add(charm);

  // Koperen monocle met gloed.
  const monocle = new THREE.Group();
  monocle.position.set(0.235, 0.11, 0.57);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.026, 6, 16), mats.brass);
  ring.position.z = 0.075;
  monocle.add(ring);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.15, 16), mats.glass);
  lens.position.z = 0.06;
  monocle.add(lens);

  const glowTexture = makeGlowTexture(monocleColor);
  const glowMaterial = new THREE.SpriteMaterial({
    map: glowTexture,
    color: monocleColor,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const monocleGlow = new THREE.Sprite(glowMaterial);
  monocleGlow.scale.set(0.78, 0.78, 1);
  monocleGlow.position.set(0, 0, 0.11);
  monocle.add(monocleGlow);
  headGroup.add(monocle);

  const chainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.06, -0.1, 0.02),
    new THREE.Vector3(0.13, -0.28, 0.0),
    new THREE.Vector3(0.23, -0.48, -0.02),
  ]);
  const monocleChain = new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 8, 0.008, 4, false), mats.brass);
  monocle.add(monocleChain);

  /* ---------------------------- Animatietoestand ---------------------------- */
  const currentPos = new THREE.Vector3(0, 0, -12);
  const targetPos = new THREE.Vector3(0, 0, -12);
  let facing = 0;
  let walkBlend = 0;
  let eyeClose = 0;
  let blinkClock = 0;
  let initialized = false;

  const update = (now: NowResponse, dt: number, elapsed: number, yawHint?: number): void => {
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const pos = now?.position ?? { x: 0, y: 0, z: -12 };
    targetPos.set(Number.isFinite(pos.x) ? pos.x : 0, Number.isFinite(pos.y) ? pos.y : 0, Number.isFinite(pos.z) ? pos.z : -12);

    if (!initialized) {
      currentPos.copy(targetPos);
      initialized = true;
    }

    const prevX = currentPos.x;
    const prevZ = currentPos.z;
    if (dt > 0) {
      currentPos.lerp(targetPos, 1 - Math.exp(-7.5 * safeDt));
    } else {
      currentPos.copy(targetPos);
    }
    const travelX = targetPos.x - prevX;
    const travelZ = targetPos.z - prevZ;
    const remaining = Math.hypot(targetPos.x - currentPos.x, targetPos.z - currentPos.z);
    const moving = remaining > 0.1;
    if (typeof yawHint === "number" && Number.isFinite(yawHint)) {
      facing += shortestAngle(yawHint, facing) * (1 - Math.exp(-11 * safeDt));
    } else if (Math.hypot(travelX, travelZ) > 0.07) {
      facing += shortestAngle(Math.atan2(travelX, travelZ), facing) * (1 - Math.exp(-8 * safeDt));
    }
    walkBlend = damp(walkBlend, moving ? 1 : 0, 8, safeDt);

    const sleeping = Boolean(now?.world?.sleeping);
    const action = now?.doing?.action ?? null;
    const thinking = !sleeping && (action === null || action === "read_compass");
    const needs = now?.needs;
    const rest = clamp(needs?.rest ?? 0.15, 0, 1);
    const curiosity = clamp(needs?.curiosity ?? 0.45, 0, 1);
    const mood = clamp(now?.feeling?.mood ?? 0, -1, 1);
    const slouch = sleeping ? 0 : clamp((rest - 0.55) / 0.4, 0, 1);
    const perk = sleeping ? 0 : clamp((curiosity - 0.5) / 0.35, 0, 1);
    const flutter = sleeping ? 0 : clamp((mood - 0.25) / 0.5, 0, 1);
    const hop = flutter * Math.abs(Math.sin(elapsed * 2.6));
    const speaking = Boolean(now?.speech);

    if (dt > 0) blinkClock += safeDt;
    const blinkSlot = blinkClock % 3.4;
    const slowBlinkSlot = blinkClock % 2.3;
    const wantBlink = sleeping
      ? 1
      : blinkSlot < 0.13
        ? 1
        : slouch > 0.55 && slowBlinkSlot < 0.24
          ? 1
          : 0;
    eyeClose = damp(eyeClose, wantBlink, sleeping ? 10 : 22, safeDt);

    /* Lijf en loop. */
    const waddle = walkBlend * Math.sin(elapsed * 11);
    const breathing = Math.sin(elapsed * (sleeping ? 1.15 : 1.8)) * (sleeping ? 0.035 : 0.022);
    bodyGroup.position.y = 1.05 + hop * 0.015;
    bodyGroup.rotation.z = waddle * 0.055 + (sleeping ? 0.04 : 0);
    bodyGroup.scale.set(
      1 + slouch * 0.028,
      1 - slouch * 0.075 + breathing + (speaking ? Math.sin(elapsed * 7) * 0.012 : 0),
      1 + slouch * 0.028,
    );

    root.position.set(
      currentPos.x,
      currentPos.y + walkBlend * Math.abs(Math.sin(elapsed * 11)) * 0.055 + hop * 0.075,
      currentPos.z,
    );
    root.rotation.y = facing;
    root.rotation.z = waddle * 0.06;

    footL.rotation.x = walkBlend * Math.sin(elapsed * 11) * 0.62 + hop * 0.35;
    footR.rotation.x = -walkBlend * Math.sin(elapsed * 11) * 0.62 + hop * 0.35;

    /* Hoofd: denken, slapen, slungelen. */
    const tilt = thinking ? Math.sin(elapsed * 0.75) * 0.17 : Math.sin(elapsed * 0.35) * 0.025;
    headGroup.rotation.z = damp(headGroup.rotation.z, tilt, 4, safeDt);
    headGroup.rotation.x = damp(headGroup.rotation.x, sleeping ? 0.3 : slouch * 0.14, 4, safeDt);
    headGroup.rotation.y = damp(
      headGroup.rotation.y,
      thinking ? Math.sin(elapsed * 0.42) * 0.1 : speaking ? Math.sin(elapsed * 5.5) * 0.035 : 0,
      4,
      safeDt,
    );
    headGroup.position.y = 0.5 - slouch * 0.075 - (sleeping ? 0.055 : 0) + Math.sin(elapsed * 1.8) * 0.008;

    /* Ogen. */
    for (const eye of [eyeL, eyeR]) {
      eye.lid.visible = eyeClose > 0.06;
      eye.lid.scale.y = 0.04 + eyeClose * 1.05;
      eye.pupil.scale.y = Math.max(0.16, 1 - eyeClose * 0.9);
    }

    /* Oorpluimen. */
    const tuftTarget = 0.28 - perk * 0.22;
    tuftL.rotation.z = damp(tuftL.rotation.z, tuftTarget, 6, safeDt);
    tuftR.rotation.z = damp(tuftR.rotation.z, -tuftTarget, 6, safeDt);
    const tuftScale = 1 + perk * 0.16;
    tuftL.scale.setScalar(damp(tuftL.scale.x, tuftScale, 6, safeDt));
    tuftR.scale.setScalar(damp(tuftR.scale.x, tuftScale, 6, safeDt));

    /* Muts wiebelt mee. */
    hatGroup.rotation.z = damp(hatGroup.rotation.z, -0.21 + (thinking ? tilt * 0.22 : 0) + waddle * 0.025, 5, safeDt);
    hatGroup.rotation.x = damp(hatGroup.rotation.x, 0.05 + (sleeping ? 0.08 : 0) - slouch * 0.03, 4, safeDt);
    charm.rotation.z = Math.sin(elapsed * 2.1) * 0.35 + waddle * 0.2;

    /* Vleugels. */
    const flutterWave = flutter * (0.34 + 0.22 * Math.sin(elapsed * 9));
    const tuck = sleeping ? 0.11 : slouch * 0.05;
    const wingLeftTarget = -0.17 + tuck - (walkBlend * 0.1 + flutterWave);
    const wingRightTarget = 0.17 - tuck + (walkBlend * 0.1 + flutterWave);
    wingL.rotation.z = damp(wingL.rotation.z, wingLeftTarget, 7, safeDt);
    wingR.rotation.z = damp(wingR.rotation.z, wingRightTarget, 7, safeDt);
    wingL.rotation.x = damp(wingL.rotation.x, sleeping ? 0.25 : 0, 5, safeDt);
    wingR.rotation.x = damp(wingR.rotation.x, sleeping ? 0.25 : 0, 5, safeDt);

    /* Monocle-gloed. */
    const m = monocleGlow.material as THREE.SpriteMaterial;
    m.opacity = 0.5 + 0.2 * Math.sin(elapsed * 2.3) + (thinking ? 0.12 : 0) + (sleeping ? -0.22 : 0);
    mats.brass.emissiveIntensity = 1.75 + 0.45 * Math.sin(elapsed * 2.3) + (thinking ? 0.55 : 0) - (sleeping ? 0.6 : 0);
  };

  const dispose = (): void => {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const mat of materials) {
        const map = (mat as THREE.MeshBasicMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
    });
    glowTexture?.dispose();
  };

  return { group: root, update, dispose };
}
