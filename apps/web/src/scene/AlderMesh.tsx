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
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const c = new THREE.Color(color);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.32, `rgba(${r},${g},${b},0.55)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* ----------------------- Procedurele 1024px-texturen ----------------------- */

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function makeCanvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function makeFeatherTexture(base: string, light: string, dark: string, rows = 14, perRow = 16): THREE.CanvasTexture | null {
  return makeCanvasTexture(1024, (ctx, size) => {
    const rand = seeded(7331);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    const cellW = size / perRow;
    const cellH = size / rows;
    for (let row = 0; row < rows + 1; row++) {
      const y = row * cellH;
      const offset = (row % 2) * cellW * 0.5;
      for (let col = -1; col <= perRow; col++) {
        const x = col * cellW + offset;
        const jitter = (rand() - 0.5) * cellW * 0.18;
        const w = cellW * 0.86;
        const h = cellH * 1.15;
        const shade = rand();
        // Schaduwrand onder de veer.
        ctx.strokeStyle = dark;
        ctx.globalAlpha = 0.35 + shade * 0.2;
        ctx.lineWidth = Math.max(1.5, size / 380);
        ctx.beginPath();
        ctx.moveTo(x + jitter, y);
        ctx.quadraticCurveTo(x + jitter, y + h * 0.72, x + jitter + w * 0.5, y + h * 0.92);
        ctx.quadraticCurveTo(x + jitter + w, y + h * 0.72, x + jitter + w, y);
        ctx.stroke();
        // Lichte veerrand.
        ctx.strokeStyle = light;
        ctx.globalAlpha = 0.22 + shade * 0.16;
        ctx.lineWidth = Math.max(1, size / 620);
        ctx.beginPath();
        ctx.moveTo(x + jitter + 2, y + 2);
        ctx.quadraticCurveTo(x + jitter + 2, y + h * 0.58, x + jitter + w * 0.5, y + h * 0.78);
        ctx.stroke();
        // Fijne veerschacht.
        ctx.globalAlpha = 0.12;
        ctx.beginPath();
        ctx.moveTo(x + jitter + w * 0.5, y);
        ctx.lineTo(x + jitter + w * 0.5, y + h * 0.7);
        ctx.stroke();
      }
    }
    // Zachte ruis voor een geschilderde, niet-plastic look.
    for (let i = 0; i < 9000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const a = 0.02 + rand() * 0.05;
      ctx.fillStyle = rand() > 0.5 ? light : dark;
      ctx.globalAlpha = a;
      ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 3);
    }
    ctx.globalAlpha = 1;
  });
}

function makeBellyTexture(cream: string, dark: string, light: string): THREE.CanvasTexture | null {
  return makeCanvasTexture(1024, (ctx, size) => {
    const rand = seeded(1997);
    ctx.fillStyle = cream;
    ctx.fillRect(0, 0, size, size);
    const rows = 12;
    const perRow = 12;
    const cellW = size / perRow;
    const cellH = size / rows;
    for (let row = 0; row <= rows; row++) {
      const y = row * cellH;
      const offset = (row % 2) * cellW * 0.5;
      for (let col = -1; col <= perRow; col++) {
        const x = col * cellW + offset;
        const w = cellW * 0.9;
        const h = cellH * 1.05;
        ctx.fillStyle = rand() > 0.5 ? light : dark;
        ctx.globalAlpha = 0.14 + rand() * 0.12;
        ctx.beginPath();
        ctx.ellipse(x + w * 0.5, y + h * 0.42, w * 0.44, h * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = dark;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + w * 0.5, y + h * 0.75, x + w, y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  });
}

function makeHatTexture(base: string, light: string, dark: string): THREE.CanvasTexture | null {
  return makeCanvasTexture(1024, (ctx, size) => {
    const rand = seeded(4242);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    // Grove stofweefsel-draden.
    ctx.lineWidth = 2;
    for (let i = 0; i < 220; i++) {
      const y = rand() * size;
      ctx.strokeStyle = rand() > 0.5 ? light : dark;
      ctx.globalAlpha = 0.05 + rand() * 0.08;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(size * 0.33, y + (rand() - 0.5) * 14, size * 0.66, y + (rand() - 0.5) * 14, size, y);
      ctx.stroke();
    }
    for (let i = 0; i < 90; i++) {
      const x = rand() * size;
      ctx.strokeStyle = dark;
      ctx.globalAlpha = 0.04 + rand() * 0.06;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + (rand() - 0.5) * 30, size);
      ctx.stroke();
    }
    // Kleine geweven sterren.
    for (let i = 0; i < 520; i++) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.fillStyle = light;
      ctx.globalAlpha = 0.08 + rand() * 0.14;
      ctx.beginPath();
      ctx.arc(x, y, 1.2 + rand() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });
}

function makeLeatherTexture(base: string, light: string, dark: string): THREE.CanvasTexture | null {
  return makeCanvasTexture(1024, (ctx, size) => {
    const rand = seeded(8128);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 160; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 6 + rand() * 34;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, rand() > 0.5 ? light : dark);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.12 + rand() * 0.1;
      ctx.fillStyle = grad;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Nerfkorrel.
    for (let i = 0; i < 12000; i++) {
      ctx.globalAlpha = 0.05 + rand() * 0.07;
      ctx.fillStyle = rand() > 0.5 ? light : dark;
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
    }
    // Stikselrand langs de boven- en onderkant.
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = light;
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.moveTo(0, size * 0.08);
    ctx.lineTo(size, size * 0.08);
    ctx.moveTo(0, size * 0.92);
    ctx.lineTo(size, size * 0.92);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  });
}

/**
 * Procedurele alchemie-uil Alder, hogere-definitie versie:
 * compacte ronde uil met 1024px-veer/hoed/leer-texturen, te grote scheve puntmuts,
 * oplichtende koperen monocle, leren schoudertas en stemming-animaties uit
 * character-core.json. De oogleden zijn losse kapvormige schalen rond het
 * oogcentrum die als echte boven-/onderleden over de oogbol schuiven.
 *
 * Contract (zie docs/ALDER-MODEL.md): voeten op y=0, front naar +Z, schaal 1.18,
 * root motion komt uit de scene; update() interpoleert positie en oriëntatie.
 */
export function createAlderMesh(character: CharacterCore, levels = 6): AlderRig {
  const vis = character.visuals;
  const primary = vis.primary_color || "#4A3B32";
  const accent = vis.accent_color || "#D49B54";
  const hatColor = vis.hat_color || "#2C2E43";
  const monocleColor = vis.emissive_monocle_color || "#FFB84C";

  const mixHex = (a: string, b: string, t: number): string => {
    const c = new THREE.Color(a).lerp(new THREE.Color(b), t);
    return `#${c.getHexString()}`;
  };

  /* ------------------------------ Texturen ------------------------------ */
  const textures: THREE.Texture[] = [];
  const keep = <T extends THREE.Texture | null>(tex: T): T => {
    if (tex) textures.push(tex);
    return tex;
  };
  const featherLight = mixHex(primary, "#C7A980", 0.34);
  const featherDark = mixHex(primary, "#120D0A", 0.5);
  const primaryTex = keep(makeFeatherTexture(primary, featherLight, featherDark));
  const primaryDarkTex = keep(
    makeFeatherTexture(mixHex(primary, "#1B1512", 0.3), mixHex(primary, "#9C7A57", 0.22), mixHex(primary, "#0D0A08", 0.55), 12, 14),
  );
  const cream = new THREE.Color(accent).lerp(new THREE.Color("#F2E4C8"), 0.56);
  const creamHex = `#${cream.getHexString()}`;
  const bellyTex = keep(makeBellyTexture(creamHex, mixHex(creamHex, "#A98B62", 0.55), mixHex(creamHex, "#FFF7E6", 0.6)));
  const hatTex = keep(makeHatTexture(hatColor, mixHex(hatColor, "#8B93C4", 0.55), mixHex(hatColor, "#0B0C15", 0.55)));
  const leatherBase = "#6A472A";
  const leatherTex = keep(makeLeatherTexture(leatherBase, mixHex(leatherBase, "#D9B184", 0.55), mixHex(leatherBase, "#1D120B", 0.6)));
  const leatherDarkBase = "#4B3222";
  const leatherDarkTex = keep(
    makeLeatherTexture(leatherDarkBase, mixHex(leatherDarkBase, "#B58A60", 0.5), mixHex(leatherDarkBase, "#140C08", 0.6)),
  );
  const discTex = keep(makeFeatherTexture(creamHex, mixHex(creamHex, "#FFF8EC", 0.6), mixHex(creamHex, "#9E7F58", 0.5), 16, 16));

  const lam = (color: THREE.ColorRepresentation, extra: THREE.MeshLambertMaterialParameters = {}) =>
    createDitherMaterial({ color, flatShading: false, ...extra }, { levels, strength: 0.9 });

  const mats = {
    // De textuur bevat al de palettekleur; materiaalkleur wit voorkomt dubbel vermenigvuldigen.
    primary: lam(primaryTex ? "#ffffff" : primary, { map: primaryTex ?? undefined }),
    primaryDark: lam(primaryDarkTex ? "#ffffff" : mixHex(primary, "#1B1512", 0.3), { map: primaryDarkTex ?? undefined }),
    cream: lam(bellyTex ? "#ffffff" : creamHex, { map: bellyTex ?? undefined }),
    disc: lam(discTex ? "#ffffff" : creamHex, { map: discTex ?? undefined }),
    accent: lam(accent),
    eyelid: lam(mixHex(primary, "#301F17", 0.12)),
    hat: lam(hatTex ? "#ffffff" : hatColor, { map: hatTex ?? undefined }),
    hatBand: lam(new THREE.Color(accent).multiplyScalar(0.82)),
    leather: lam(leatherTex ? "#ffffff" : leatherBase, { map: leatherTex ?? undefined }),
    leatherDark: lam(leatherDarkTex ? "#ffffff" : leatherDarkBase, { map: leatherDarkTex ?? undefined }),
    eyeWhite: lam("#F7E9CD"),
    iris: lam(mixHex(accent, "#B8792E", 0.4)),
    pupil: new THREE.MeshBasicMaterial({ color: 0x1a130e }),
    eyeGlint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    beak: lam(new THREE.Color(accent).lerp(new THREE.Color("#E7A94F"), 0.4)),
    beakLower: lam(mixHex(accent, "#8A5A24", 0.45)),
    brass: createDitherStandardMaterial(
      {
        color: accent,
        emissive: monocleColor,
        emissiveIntensity: 2.1,
        metalness: 0.65,
        roughness: 0.26,
        flatShading: false,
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

  // Zachte schaduwvlek onder de uil (blijft op de grond tijdens huppen/lopen).
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32), mats.shadow);
  shadow.name = "alder-shadow";
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  shadow.scale.set(1.05, 0.72, 1);
  root.add(shadow);

  /* ------------------------------- Voeten ------------------------------- */
  const footMat = mats.accent;
  const footGeom = new THREE.ConeGeometry(0.05, 0.25, 8);
  footGeom.rotateX(Math.PI / 2);
  const clawGeom = new THREE.ConeGeometry(0.022, 0.085, 8);
  clawGeom.rotateX(Math.PI / 2);
  const makeFoot = (side: number): THREE.Group => {
    const foot = new THREE.Group();
    foot.name = side < 0 ? "alder-foot-L" : "alder-foot-R";
    foot.position.set(side * 0.27, 0.2, 0.1);
    for (const offset of [-0.085, 0, 0.085]) {
      const toe = new THREE.Mesh(footGeom, footMat);
      toe.position.set(offset, -0.14, 0.08);
      toe.rotation.y = offset * 2.2;
      foot.add(toe);
      const claw = new THREE.Mesh(clawGeom, mats.leatherDark);
      claw.position.set(offset * 1.25, -0.155, 0.235);
      claw.rotation.y = offset * 2.2;
      foot.add(claw);
    }
    // Achterteen voor balans.
    const backToe = new THREE.Mesh(footGeom, footMat);
    backToe.position.set(0, -0.14, -0.08);
    backToe.rotation.y = Math.PI;
    backToe.scale.setScalar(0.68);
    foot.add(backToe);
    return foot;
  };
  const footL = makeFoot(-1);
  const footR = makeFoot(1);
  root.add(footL, footR);

  /* -------------------------------- Lijf -------------------------------- */
  const bodyGroup = new THREE.Group();
  bodyGroup.name = "alder-body";
  bodyGroup.position.y = 1.05;
  root.add(bodyGroup);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.68, 40, 28), mats.primary);
  body.scale.set(1.0, 1.08, 0.9);
  bodyGroup.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 22), mats.cream);
  belly.scale.set(0.8, 0.88, 0.42);
  belly.position.set(0, -0.08, 0.36);
  bodyGroup.add(belly);

  // Vleugels aan scharniergroepen, met veerlobben onderaan.
  const wingGeometry = new THREE.SphereGeometry(0.27, 24, 18);
  const wingFeatherGeometry = new THREE.SphereGeometry(0.075, 12, 10);
  const makeWing = (side: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.name = side < 0 ? "alder-wing-L" : "alder-wing-R";
    pivot.position.set(side * 0.58, 0.12, -0.02);
    const wing = new THREE.Mesh(wingGeometry, mats.primaryDark);
    wing.scale.set(0.64, 1.5, 0.92);
    wing.position.set(side * 0.035, -0.32, 0);
    pivot.add(wing);
    for (let i = -1; i <= 1; i++) {
      const feather = new THREE.Mesh(wingFeatherGeometry, mats.primaryDark);
      feather.position.set(side * 0.035 + i * 0.062, -0.62 - Math.abs(i) * 0.05, 0.02 + i * 0.035);
      feather.scale.set(0.56, 1.9, 0.78);
      feather.rotation.z = side * i * 0.16;
      pivot.add(feather);
    }
    return pivot;
  };
  const wingL = makeWing(-1);
  const wingR = makeWing(1);
  bodyGroup.add(wingL, wingR);
  wingL.rotation.z = -0.17;
  wingR.rotation.z = 0.17;

  // Staartveertjes achter (drie veren in een waaier).
  const tail = new THREE.Group();
  tail.name = "alder-tail";
  tail.position.set(0, -0.32, -0.5);
  tail.rotation.x = -0.85;
  for (const spread of [-0.22, 0, 0.22]) {
    const feather = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.52, 10), mats.primaryDark);
    feather.position.set(spread * 0.5, 0.2, 0);
    feather.rotation.z = spread;
    tail.add(feather);
  }
  bodyGroup.add(tail);

  // Leren schoudertas + riem.
  const satchel = new THREE.Group();
  satchel.name = "alder-satchel";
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
  const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 28, 0.035, 8, false), mats.leatherDark);
  bodyGroup.add(strap);

  /* -------------------------------- Hoofd ------------------------------- */
  const headGroup = new THREE.Group();
  headGroup.name = "alder-head";
  headGroup.position.set(0, 0.5, 0);
  bodyGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.52, 40, 30), mats.primary);
  head.scale.set(1.08, 0.96, 0.98);
  head.position.y = 0.06;
  headGroup.add(head);

  const discGeom = new THREE.SphereGeometry(0.26, 28, 20);
  const eyeRadius = 0.115;
  const upperLidGeom = new THREE.SphereGeometry(0.124, 32, 16, 0, Math.PI * 2, 0, 1.5);
  const lowerLidGeom = new THREE.SphereGeometry(0.123, 28, 12, 0, Math.PI * 2, Math.PI - 0.62, 0.62);
  const eyeWhiteGeom = new THREE.SphereGeometry(eyeRadius, 28, 20);
  const irisGeom = new THREE.SphereGeometry(0.068, 22, 16);
  const pupilGeom = new THREE.SphereGeometry(0.05, 20, 14);
  const glintGeom = new THREE.SphereGeometry(0.016, 10, 8);

  type EyeRig = {
    group: THREE.Group;
    upperLid: THREE.Mesh;
    lowerLid: THREE.Mesh;
    pupil: THREE.Mesh;
    glint: THREE.Mesh;
  };

  const makeEye = (side: number): EyeRig => {
    const label = side < 0 ? "L" : "R";
    const disc = new THREE.Mesh(discGeom, mats.disc);
    disc.scale.set(1.0, 0.95, 0.3);
    disc.position.set(side * 0.2, 0.08, 0.515);
    headGroup.add(disc);

    const eyeGroup = new THREE.Group();
    eyeGroup.name = `alder-eye-${label}`;
    eyeGroup.position.set(side * 0.2, 0.1, 0.49);
    // Licht uitwaarts gericht zodat de ogen de ronding van de kop volgen.
    eyeGroup.rotation.y = side * 0.1;

    const white = new THREE.Mesh(eyeWhiteGeom, mats.eyeWhite);
    eyeGroup.add(white);
    const iris = new THREE.Mesh(irisGeom, mats.iris);
    iris.position.set(side * -0.006, 0.0, 0.062);
    iris.scale.set(1, 1, 0.62);
    eyeGroup.add(iris);
    const pupil = new THREE.Mesh(pupilGeom, mats.pupil);
    pupil.position.set(side * -0.006, 0.0, 0.088);
    pupil.scale.set(1, 1, 0.7);
    eyeGroup.add(pupil);
    const glint = new THREE.Mesh(glintGeom, mats.eyeGlint);
    glint.position.set(side * -0.006 + 0.022, 0.03, 0.124);
    eyeGroup.add(glint);

    // Boven-ooglid: kap rond het oogcentrum (origin = oogcentrum, pivot = oogcentrum).
    // Open wijst de kap omhoog/achter; dicht draait hij over de voorzijde van de oogbol.
    const upperLid = new THREE.Mesh(upperLidGeom, mats.eyelid);
    upperLid.name = `alder-upper-lid-${label}`;
    upperLid.rotation.x = Math.PI / 2 - 2.35;
    eyeGroup.add(upperLid);

    // Onder-ooglid: kleinere kap rond hetzelfde oogcentrum die bij het knipperen omhoog komt.
    const lowerLid = new THREE.Mesh(lowerLidGeom, mats.eyelid);
    lowerLid.name = `alder-lower-lid-${label}`;
    lowerLid.rotation.x = 0.15;
    eyeGroup.add(lowerLid);

    headGroup.add(eyeGroup);
    return { group: eyeGroup, upperLid, lowerLid, pupil, glint };
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  // Snavel: boven- en ondersnavel zodat praten een echte kaakbeweging geeft.
  const beakGroup = new THREE.Group();
  beakGroup.name = "alder-beak";
  beakGroup.position.set(0, -0.03, 0.54);
  headGroup.add(beakGroup);

  const upperBeakGeom = new THREE.ConeGeometry(0.115, 0.3, 10);
  upperBeakGeom.rotateX(Math.PI / 2);
  const upperBeak = new THREE.Mesh(upperBeakGeom, mats.beak);
  upperBeak.position.set(0, 0.0, 0.06);
  upperBeak.rotation.x = 0.1;
  beakGroup.add(upperBeak);

  const lowerBeakPivot = new THREE.Group();
  lowerBeakPivot.name = "alder-beak-lower";
  lowerBeakPivot.position.set(0, -0.055, -0.02);
  const lowerBeakGeom = new THREE.ConeGeometry(0.085, 0.22, 10);
  lowerBeakGeom.rotateX(Math.PI / 2);
  const lowerBeak = new THREE.Mesh(lowerBeakGeom, mats.beakLower);
  lowerBeak.position.set(0, -0.01, 0.08);
  lowerBeak.rotation.x = 0.08;
  lowerBeakPivot.add(lowerBeak);
  beakGroup.add(lowerBeakPivot);

  // Oorpluimen (perken bij nieuwsgierigheid).
  const makeTuft = (side: number): THREE.Group => {
    const tuft = new THREE.Group();
    tuft.name = side < 0 ? "alder-tuft-L" : "alder-tuft-R";
    tuft.position.set(side * 0.32, 0.42, -0.01);
    const main = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.38, 10), mats.primary);
    main.position.y = 0.19;
    tuft.add(main);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 10), mats.accent);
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
  hatGroup.name = "alder-hat";
  hatGroup.position.set(0, 0.36, -0.01);
  hatGroup.rotation.set(0.05, 0.03, -0.21);
  headGroup.add(hatGroup);

  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.85, 0.085, 32), mats.hat);
  brim.position.y = 0.03;
  hatGroup.add(brim);

  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.16, 28), mats.hat);
  crown.position.y = 0.6;
  hatGroup.add(crown);

  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.515, 0.55, 0.16, 32), mats.hatBand);
  hatBand.position.y = 0.2;
  hatGroup.add(hatBand);
  const hatBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.17, 0.06), mats.brass);
  hatBuckle.position.set(0, 0.2, 0.49);
  hatGroup.add(hatBuckle);

  const bentTip = new THREE.Group();
  bentTip.name = "alder-hat-tip";
  bentTip.position.set(0.02, 1.16, 0);
  bentTip.rotation.z = -0.72;
  const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.64, 24), mats.hat);
  tipCone.position.y = 0.25;
  bentTip.add(tipCone);
  const hatStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), mats.goldBasic);
  hatStar.position.set(0.1, 0.56, 0.02);
  bentTip.add(hatStar);
  hatGroup.add(bentTip);

  const charmPivot = new THREE.Group();
  charmPivot.position.set(-0.58, 0.0, 0.24);
  const charmString = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), mats.brass);
  charmString.position.y = -0.06;
  charmPivot.add(charmString);
  const charm = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), mats.goldBasic);
  charm.position.y = -0.14;
  charmPivot.add(charm);
  hatGroup.add(charmPivot);

  // Koperen monocle met gloed.
  const monocle = new THREE.Group();
  monocle.name = "alder-monocle";
  monocle.position.set(0.235, 0.11, 0.57);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.026, 10, 32), mats.brass);
  ring.position.z = 0.075;
  monocle.add(ring);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.15, 32), mats.glass);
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
  const monocleChain = new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 16, 0.008, 6, false), mats.brass);
  monocle.add(monocleChain);

  /* ---------------------------- Animatietoestand ---------------------------- */
  const currentPos = new THREE.Vector3(0, 0, -12);
  const targetPos = new THREE.Vector3(0, 0, -12);
  let facing = 0;
  let walkBlend = 0;
  let eyeClose = 0;
  let initialized = false;

  // Knipper-schema: snelle sluiting, korte stand, langzame opening; af en toe een dubbele knipoog.
  let blinkTimer = 0;
  let nextBlinkIn = 2.2;
  let blinkT = -1;
  let blinkIndex = 0;
  let secondBlinkPending = false;

  const blinkEnvelope = (t: number): number => {
    const closeEnd = 0.055;
    const holdEnd = 0.085;
    const openEnd = 0.195;
    if (t < closeEnd) return t / closeEnd;
    if (t < holdEnd) return 1;
    if (t < openEnd) return 1 - (t - holdEnd) / (openEnd - holdEnd);
    return 0;
  };

  const blinkWant = (dtSafe: number, sleeping: boolean, slouch: number): number => {
    if (sleeping) return 1;
    blinkTimer += dtSafe;
    let envelope = 0;
    if (blinkT >= 0) {
      blinkT += dtSafe;
      envelope = blinkEnvelope(blinkT);
      if (blinkT >= 0.195) {
        blinkT = -1;
        if (secondBlinkPending) {
          secondBlinkPending = false;
          nextBlinkIn = 0.075;
        } else {
          blinkIndex += 1;
          nextBlinkIn = 2.7 + (blinkIndex % 3) * 0.75;
        }
      }
    }
    if (blinkT < 0) {
      nextBlinkIn -= dtSafe;
      if (nextBlinkIn <= 0) {
        blinkT = 0;
        envelope = 0;
        // Elke derde keer een dubbele knipoog.
        if (blinkIndex > 0 && blinkIndex % 3 === 0) secondBlinkPending = true;
      }
    }
    // Vermoeide, trage knipoog bij slungelen.
    let slow = 0;
    if (slouch > 0.55) {
      const slot = blinkTimer % 2.4;
      const d = slouch > 0.85 ? 0.4 : 0.3;
      if (slot < d) slow = slot < d * 0.4 ? slot / (d * 0.4) : slot < d * 0.65 ? 1 : 1 - (slot - d * 0.65) / (d * 0.35);
    }
    return Math.max(envelope, slow);
  };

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
    const speaking = Boolean(now?.speech) && !sleeping;

    const wantBlink = blinkWant(dt > 0 ? safeDt : 0, sleeping, slouch);
    eyeClose = sleeping ? damp(eyeClose, 1, 12, safeDt) : wantBlink;

    /* Lijf en loop. */
    const waddle = walkBlend * Math.sin(elapsed * 11);
    const breathing = Math.sin(elapsed * (sleeping ? 1.15 : 1.8)) * (sleeping ? 0.035 : 0.022);
    bodyGroup.position.y = 1.05 + hop * 0.015 + walkBlend * 0.01;
    bodyGroup.rotation.z = waddle * 0.05 + (sleeping ? 0.04 : 0);
    bodyGroup.rotation.x = walkBlend * 0.045 + (sleeping ? 0.02 : 0);
    bodyGroup.scale.set(
      1 + slouch * 0.028,
      1 - slouch * 0.07 + breathing + (speaking ? Math.sin(elapsed * 7) * 0.012 : 0),
      1 + slouch * 0.028,
    );

    const walkBob = walkBlend * Math.abs(Math.sin(elapsed * 11)) * 0.045;
    const lift = walkBob + hop * 0.075;
    root.position.set(currentPos.x, currentPos.y + lift, currentPos.z);
    root.rotation.y = facing;
    root.rotation.z = waddle * 0.055;

    // Schaduw op de grond houden en iets krimpen bij sprong.
    shadow.position.y = 0.025 - lift;
    shadow.rotation.z = -root.rotation.z;
    shadow.scale.set(1.05 - lift * 0.9, 0.72 - lift * 0.6, 1);

    const stepL = Math.sin(elapsed * 11);
    footL.rotation.x = walkBlend * stepL * 0.4 + hop * 0.32;
    footR.rotation.x = -walkBlend * stepL * 0.4 + hop * 0.32;
    footL.position.y = 0.2 + walkBlend * Math.max(0, stepL) * 0.055 + hop * 0.05;
    footR.position.y = 0.2 + walkBlend * Math.max(0, -stepL) * 0.055 + hop * 0.05;

    /* Hoofd: denken, slapen, slungelen. */
    const tilt = thinking ? Math.sin(elapsed * 0.75) * 0.17 : Math.sin(elapsed * 0.35) * 0.025;
    headGroup.rotation.z = damp(headGroup.rotation.z, tilt, 4, safeDt);
    headGroup.rotation.x = damp(headGroup.rotation.x, sleeping ? 0.24 : slouch * 0.12 + walkBlend * 0.02, 4, safeDt);
    headGroup.rotation.y = damp(
      headGroup.rotation.y,
      thinking ? Math.sin(elapsed * 0.42) * 0.1 : speaking ? Math.sin(elapsed * 5.5) * 0.035 : 0,
      4,
      safeDt,
    );
    headGroup.position.y = 0.5 - slouch * 0.045 - (sleeping ? 0.035 : 0) + Math.sin(elapsed * 1.8) * 0.008;

    /* Ogen en oogleden. */
    for (const eye of [eyeL, eyeR]) {
      // Bovenlid: omhoog/achter (open) naar over de voorzijde (dicht).
      eye.upperLid.rotation.x = Math.PI / 2 - 2.35 + 2.35 * eyeClose;
      // Onderlid: omlaag (open) naar omhoog tegen het bovenlid (dicht).
      eye.lowerLid.rotation.x = 0.15 - 1.1 * eyeClose;
      eye.pupil.scale.y = Math.max(0.2, 1 - eyeClose * 0.82);
      eye.glint.visible = eyeClose < 0.65;
    }

    /* Snavel: kleine kaakbeweging tijdens praten. */
    const beakOpen = speaking ? 0.06 + Math.abs(Math.sin(elapsed * 8.5)) * 0.2 : 0;
    lowerBeakPivot.rotation.x = damp(lowerBeakPivot.rotation.x, beakOpen, 16, safeDt);

    /* Oorpluimen. */
    const tuftTarget = 0.28 - perk * 0.22;
    tuftL.rotation.z = damp(tuftL.rotation.z, tuftTarget, 6, safeDt);
    tuftR.rotation.z = damp(tuftR.rotation.z, -tuftTarget, 6, safeDt);
    const tuftScale = 1 + perk * 0.16;
    tuftL.scale.setScalar(damp(tuftL.scale.x, tuftScale, 6, safeDt));
    tuftR.scale.setScalar(damp(tuftR.scale.x, tuftScale, 6, safeDt));

    /* Muts wiebelt mee. */
    hatGroup.rotation.z = damp(hatGroup.rotation.z, -0.21 + (thinking ? tilt * 0.22 : 0) + waddle * 0.025, 5, safeDt);
    hatGroup.rotation.x = damp(hatGroup.rotation.x, 0.05 + (sleeping ? 0.07 : 0) - slouch * 0.025, 4, safeDt);
    charmPivot.rotation.z = Math.sin(elapsed * 2.1) * 0.3 + waddle * 0.18;
    charmPivot.rotation.x = Math.sin(elapsed * 1.7 + 0.6) * 0.12 - walkBlend * 0.12;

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
    for (const tex of textures) tex.dispose();
    glowTexture?.dispose();
  };

  return { group: root, update, dispose };
}
