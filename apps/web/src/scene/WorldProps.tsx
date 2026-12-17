import * as THREE from "three";
import type { TownLayout, TownLocation, TownPalette } from "@alders-hollow/shared";
import { createDitherMaterial, createDitherStandardMaterial } from "./DitherMaterial";

/* ------------------------------- Sky / tijd ------------------------------- */

export interface SkyState {
  skyColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  nightFactor: number;
  dayFactor: number;
  lanternFactor: number;
  starOpacity: number;
  lightColor: THREE.Color;
}

/** Kleurverloop van de hemel op basis van world_minute (0..1440). */
export function computeSky(palette: TownPalette, minute: number): SkyState {
  const night = new THREE.Color(palette.night_sky);
  const dusk = new THREE.Color(palette.dusk_sky);
  const day = new THREE.Color(palette.day_sky);
  const t = ((Number.isFinite(minute) ? minute : 1080) % 1440 + 1440) % 1440;

  const stops: { t: number; color: THREE.Color; night: number }[] = [
    { t: 0, color: night.clone(), night: 1 },
    { t: 295, color: night.clone(), night: 1 },
    { t: 405, color: dusk.clone(), night: 0.58 },
    { t: 510, color: dusk.clone().lerp(day, 0.78), night: 0.2 },
    { t: 575, color: day.clone(), night: 0 },
    { t: 940, color: day.clone(), night: 0 },
    { t: 1075, color: dusk.clone(), night: 0.46 },
    { t: 1210, color: night.clone(), night: 0.97 },
    { t: 1440, color: night.clone(), night: 1 },
  ];

  let a = stops[0]!;
  let b = stops[stops.length - 1]!;
  for (let i = 0; i < stops.length - 1; i += 1) {
    if (t >= stops[i]!.t && t <= stops[i + 1]!.t) {
      a = stops[i]!;
      b = stops[i + 1]!;
      break;
    }
  }
  const span = Math.max(1, b.t - a.t);
  const f = THREE.MathUtils.clamp((t - a.t) / span, 0, 1);
  const eased = f * f * (3 - 2 * f);
  const skyColor = a.color.clone().lerp(b.color, eased);
  const nightFactor = THREE.MathUtils.lerp(a.night, b.night, eased);
  const dayFactor = 1 - nightFactor;

  return {
    skyColor,
    fogColor: skyColor.clone().lerp(new THREE.Color("#090C13"), 0.18 + nightFactor * 0.14),
    fogDensity: 0.0072 + nightFactor * 0.0062,
    nightFactor,
    dayFactor,
    lanternFactor: 0.22 + 0.78 * nightFactor,
    starOpacity: 0.06 + 0.88 * nightFactor,
    lightColor: new THREE.Color("#BFD4FF").lerp(new THREE.Color("#FFE8C4"), dayFactor),
  };
}

/* ------------------------------ Bouwcontext ------------------------------ */

interface GlowEntry {
  material: THREE.SpriteMaterial;
  baseOpacity: number;
  nightWeight: number;
}

interface FlameEntry {
  flame: THREE.Mesh;
  sprite: THREE.Sprite;
  spriteMat: THREE.SpriteMaterial;
  phase: number;
  baseScale: number;
}

interface RippleEntry {
  mesh: THREE.Mesh;
  phase: number;
  speed: number;
  maxScale: number;
}

interface WorldCtx {
  levels: number;
  palette: TownPalette;
  glowTex: THREE.CanvasTexture | null;
  lamMap: Map<string, THREE.MeshLambertMaterial>;
  stdMap: Map<string, THREE.MeshStandardMaterial>;
  basicMap: Map<string, THREE.MeshBasicMaterial>;
  glowEntries: GlowEntry[];
  flames: FlameEntry[];
  ripples: RippleEntry[];
  lam(color: THREE.ColorRepresentation, extra?: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial;
  std(
    color: THREE.ColorRepresentation,
    extra?: THREE.MeshStandardMaterialParameters,
    strength?: number,
  ): THREE.MeshStandardMaterial;
  basic(color: THREE.ColorRepresentation, extra?: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial;
  addGlow(
    parent: THREE.Object3D,
    color: THREE.ColorRepresentation,
    scale: number,
    x: number,
    y: number,
    z: number,
    baseOpacity?: number,
    nightWeight?: number,
  ): THREE.Sprite;
}

function makeGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.28, "rgba(255,255,255,0.62)");
  grad.addColorStop(0.62, "rgba(255,255,255,0.18)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function stableKey(color: THREE.ColorRepresentation, extra: object): string {
  const c = typeof color === "string" || typeof color === "number" ? String(color) : color.getHexString();
  return `${c}|${JSON.stringify(extra, Object.keys(extra).sort())}`;
}

function createCtx(palette: TownPalette, levels: number, glowTex: THREE.CanvasTexture | null): WorldCtx {
  const lamMap = new Map<string, THREE.MeshLambertMaterial>();
  const stdMap = new Map<string, THREE.MeshStandardMaterial>();
  const basicMap = new Map<string, THREE.MeshBasicMaterial>();
  const glowEntries: GlowEntry[] = [];
  const flames: FlameEntry[] = [];
  const ripples: RippleEntry[] = [];

  const ctx: WorldCtx = {
    levels,
    palette,
    glowTex,
    lamMap,
    stdMap,
    basicMap,
    glowEntries,
    flames,
    ripples,
    lam(color, extra = {}) {
      const key = stableKey(color, extra);
      const cached = lamMap.get(key);
      if (cached) return cached;
      const material = createDitherMaterial({ color, flatShading: true, ...extra }, { levels, strength: 0.9 });
      lamMap.set(key, material);
      return material;
    },
    std(color, extra = {}, strength = 0.62) {
      const key = `${stableKey(color, extra)}|${strength}`;
      const cached = stdMap.get(key);
      if (cached) return cached;
      const material = createDitherStandardMaterial({ color, flatShading: true, ...extra }, { levels, strength });
      stdMap.set(key, material);
      return material;
    },
    basic(color, extra = {}) {
      const key = stableKey(color, extra);
      const cached = basicMap.get(key);
      if (cached) return cached;
      const material = new THREE.MeshBasicMaterial({ color, ...extra });
      basicMap.set(key, material);
      return material;
    },
    addGlow(parent, color, scale, x, y, z, baseOpacity = 0.6, nightWeight = 1) {
      const material = new THREE.SpriteMaterial({
        map: glowTex ?? undefined,
        color,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.scale.set(scale, scale, 1);
      sprite.position.set(x, y, z);
      parent.add(sprite);
      glowEntries.push({ material, baseOpacity, nightWeight });
      return sprite;
    },
  };
  return ctx;
}

/* ------------------------------ Mesh-helpers ------------------------------ */

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

interface Rot {
  rx?: number;
  ry?: number;
  rz?: number;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rot: Rot = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(UNIT_BOX, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  if (rot.rx) mesh.rotation.x = rot.rx;
  if (rot.ry) mesh.rotation.y = rot.ry;
  if (rot.rz) mesh.rotation.z = rot.rz;
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Object3D,
  rTop: number,
  rBottom: number,
  height: number,
  segments: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rot: Rot = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, height, segments), material);
  mesh.position.set(x, y, z);
  if (rot.rx) mesh.rotation.x = rot.rx;
  if (rot.ry) mesh.rotation.y = rot.ry;
  if (rot.rz) mesh.rotation.z = rot.rz;
  parent.add(mesh);
  return mesh;
}

function addCone(
  parent: THREE.Object3D,
  radius: number,
  height: number,
  segments: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rot: Rot = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(radius, height, segments), material);
  mesh.position.set(x, y, z);
  if (rot.rx) mesh.rotation.x = rot.rx;
  if (rot.ry) mesh.rotation.y = rot.ry;
  if (rot.rz) mesh.rotation.z = rot.rz;
  parent.add(mesh);
  return mesh;
}

function addIco(
  parent: THREE.Object3D,
  radius: number,
  detail: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, detail), material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  parent.add(mesh);
  return mesh;
}

function addDisc(
  parent: THREE.Object3D,
  radius: number,
  segments: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  scaleX = 1,
  scaleZ = 1,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, segments), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  mesh.scale.set(scaleX, scaleZ, 1);
  parent.add(mesh);
  return mesh;
}

function addShadow(parent: THREE.Object3D, ctx: WorldCtx, x: number, z: number, sx: number, sz: number, opacity = 0.3): void {
  addDisc(parent, 1, 14, ctx.basic(0x04060a, { transparent: true, opacity, depthWrite: false }), x, 0.04, z, sx, sz);
}

function addGable(
  parent: THREE.Object3D,
  width: number,
  height: number,
  material: THREE.Material,
  y: number,
  z: number,
): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-width / 2, 0, 0, width / 2, 0, 0, 0, height, 0], 3),
  );
  geometry.setIndex([0, 1, 2]);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, y, z);
  parent.add(mesh);
  return mesh;
}

function addCandle(
  ctx: WorldCtx,
  parent: THREE.Object3D,
  x: number,
  z: number,
  baseY: number,
  height: number,
  radius = 0.06,
  phase = 0,
): void {
  const wax = ctx.lam("#D9C9A8");
  addCyl(parent, radius * 0.92, radius, height, 6, wax, x, baseY + height / 2, z);
  // Gesmolten waxdruppel.
  addIco(parent, radius * 0.55, 0, wax, x + radius * 0.55, baseY + height * 0.86, z + radius * 0.2, 1, 1.4, 1);
  const flameY = baseY + height + radius * 1.15;
  const flame = addCone(parent, radius * 0.58, radius * 2.0, 5, ctx.basic("#FFD27A"), x, flameY, z);
  const spriteMat = new THREE.SpriteMaterial({
    map: ctx.glowTex ?? undefined,
    color: "#FFB84C",
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const sprite = new THREE.Sprite(spriteMat);
  const baseScale = Math.max(0.55, radius * 11);
  sprite.scale.set(baseScale, baseScale, 1);
  sprite.position.set(x, flameY, z);
  parent.add(sprite);
  ctx.flames.push({ flame, sprite, spriteMat, phase, baseScale });
}

function addLantern(
  ctx: WorldCtx,
  parent: THREE.Object3D,
  x: number,
  z: number,
  height = 2.7,
  options: { light?: boolean; lightColor?: string; lightIntensity?: number } = {},
): void {
  const metal = ctx.lam("#25272E");
  addCyl(parent, 0.16, 0.24, 0.18, 6, metal, x, 0.09, z);
  addCyl(parent, 0.065, 0.095, height, 6, metal, x, height / 2, z);
  addCyl(parent, 0.11, 0.075, 0.1, 6, metal, x, height + 0.02, z);
  addBox(parent, 0.36, 0.06, 0.36, metal, x, height + 0.1, z);
  addBox(parent, 0.26, 0.3, 0.26, ctx.basic("#FFD489"), x, height + 0.29, z);
  // Smalle metalen spijlen om het glas.
  for (const dx of [-0.145, 0.145]) {
    for (const dz of [-0.145, 0.145]) {
      addBox(parent, 0.028, 0.32, 0.028, metal, x + dx, height + 0.29, z + dz);
    }
  }
  addCone(parent, 0.27, 0.2, 4, metal, x, height + 0.54, z, { ry: Math.PI / 4 });
  addIco(parent, 0.055, 0, ctx.lam("#C8934A"), x, height + 0.66, z);
  ctx.addGlow(parent, ctx.palette.lantern_glow, 3.0, x, height + 0.29, z, 0.52, 1);
  if (options.light) {
    const light = new THREE.PointLight(options.lightColor ?? ctx.palette.lantern_glow, options.lightIntensity ?? 16, 9, 2);
    light.position.set(x, height + 0.28, z);
    parent.add(light);
  }
}

/* ------------------------------- Locaties ------------------------------- */

type LocationBuilder = (ctx: WorldCtx, loc: TownLocation) => THREE.Group;

const buildRoost: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const stone = ctx.lam("#4B4D53");
  const stoneDark = ctx.lam("#33363C");
  const stoneLight = ctx.lam("#5F6168");
  const roof = ctx.lam("#2C2E43");
  const wood = ctx.lam("#4A3428");
  const woodDark = ctx.lam("#2C201A");
  const metal = ctx.lam("#25272E");
  const brass = ctx.lam("#C8934A");
  const warm = ctx.basic("#FFC66B");

  addShadow(g, ctx, 0, 0.2, 3.4, 2.8, 0.34);
  addCyl(g, 2.55, 2.95, 0.42, 8, stoneDark, 0, 0.21, 0);
  addCyl(g, 1.55, 1.92, 6.2, 7, stone, 0, 3.52, 0);
  addCyl(g, 1.66, 1.77, 0.3, 7, stoneLight, 0, 4.9, 0);
  addCyl(g, 1.7, 1.9, 0.34, 7, stoneDark, 0, 6.34, 0);
  addCyl(g, 1.98, 2.02, 0.26, 8, stoneDark, 0, 6.62, 0);
  addCone(g, 2.55, 2.5, 7, roof, 0, 7.98, 0);
  addCyl(g, 0.045, 0.06, 1.5, 5, metal, 0, 9.0, 0);
  addIco(g, 0.12, 0, brass, 0, 9.78, 0);
  addBox(g, 0.75, 0.05, 0.05, metal, 0.3, 9.5, 0);
  addBox(g, 0.2, 0.2, 0.05, metal, 0.66, 9.5, 0);

  // Deur met omlijsting en drempel.
  addBox(g, 1.25, 2.15, 0.1, woodDark, 0, 1.3, 1.74);
  addBox(g, 1.04, 1.95, 0.16, wood, 0, 1.25, 1.83);
  addIco(g, 0.07, 0, brass, 0.33, 1.25, 1.94);
  addBox(g, 1.55, 0.2, 0.5, stoneLight, 0, 0.36, 2.05);
  for (let i = 0; i < 4; i += 1) {
    addBox(g, 0.1, 0.1, 0.06, metal, -0.28 + i * 0.19, 1.72 - i * 0.012, 1.93);
  }

  // Warm verlicht venster aan de voorzijde.
  addBox(g, 1.08, 1.38, 0.12, woodDark, 0, 4.35, 1.68);
  addBox(g, 0.8, 1.08, 0.08, warm, 0, 4.35, 1.75);
  addBox(g, 0.06, 1.1, 0.1, woodDark, 0, 4.35, 1.8);
  addBox(g, 0.84, 0.06, 0.1, woodDark, 0, 4.35, 1.8);
  addBox(g, 1.28, 0.12, 0.3, stoneLight, 0, 3.58, 1.82);
  ctx.addGlow(g, "#FFC66B", 2.9, 0, 4.35, 2.05, 0.5, 1);

  // Klein zijvenster.
  addBox(g, 0.12, 0.95, 0.72, woodDark, 1.54, 3.25, 0.25);
  addBox(g, 0.08, 0.7, 0.5, warm, 1.6, 3.25, 0.25);
  ctx.addGlow(g, "#FFC66B", 1.8, 1.72, 3.25, 0.25, 0.36, 1);

  // Nestbalkon aan de zijkant.
  addBox(g, 1.7, 0.16, 1.4, wood, 1.6, 3.1, 1.15);
  addBox(g, 1.76, 0.1, 0.12, woodDark, 1.6, 3.72, 1.82);
  for (const bx of [0.78, 1.6, 2.42]) {
    addBox(g, 0.09, 0.55, 0.09, woodDark, bx, 3.42, 1.84);
  }
  addCyl(g, 0.52, 0.4, 0.25, 8, ctx.lam("#6B4E2E"), 1.6, 3.32, 1.15);
  for (const [ex, ez] of [
    [-0.16, 0.08],
    [0.1, -0.1],
    [0.2, 0.16],
  ] as const) {
    addIco(g, 0.105, 1, ctx.lam("#E7D6B4"), 1.6 + ex, 3.5, 1.15 + ez, 0.9, 1.15, 0.9);
  }
  addCyl(g, 0.05, 0.06, 0.4, 5, woodDark, 2.32, 3.95, 1.78);
  addBox(g, 0.2, 0.24, 0.2, warm, 2.32, 4.25, 1.78);
  addCone(g, 0.2, 0.14, 4, metal, 2.32, 4.43, 1.78, { ry: Math.PI / 4 });
  ctx.addGlow(g, ctx.palette.lantern_glow, 1.6, 2.32, 4.25, 1.78, 0.45, 1);

  // Ladder naar de deur.
  addBox(g, 0.07, 2.1, 0.07, wood, 1.34, 1.15, 2.06);
  addBox(g, 0.07, 2.1, 0.07, wood, 1.96, 1.15, 2.06);
  for (let i = 0; i < 5; i += 1) {
    addBox(g, 0.64, 0.06, 0.06, wood, 1.65, 0.5 + i * 0.38, 2.08);
  }

  // Regenton en houtstapel.
  addCyl(g, 0.3, 0.34, 0.62, 8, wood, -1.72, 0.72, 1.42);
  addCyl(g, 0.36, 0.36, 0.07, 8, metal, -1.72, 0.9, 1.42);
  addCyl(g, 0.36, 0.36, 0.07, 8, metal, -1.72, 0.56, 1.42);
  for (let i = 0; i < 3; i += 1) {
    addCyl(g, 0.13, 0.13, 0.7, 6, woodDark, -2.05, 0.2 + i * 0.22, 0.85, { rz: Math.PI / 2 });
  }

  const light = new THREE.PointLight(0xffb84c, 24, 10, 2);
  light.position.set(0.2, 4.6, 2.4);
  g.add(light);
  return g;
};

const buildAtelier: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const plaster = ctx.lam("#887966", { side: THREE.DoubleSide });
  const plasterFront = ctx.lam("#96846E");
  const wood = ctx.lam("#4C3528");
  const woodDark = ctx.lam("#2D211B");
  const woodLight = ctx.lam("#6B4D34");
  const roof = ctx.lam("#353640");
  const stone = ctx.lam("#5A5550");
  const warm = ctx.basic("#FFD28A");
  const parchment = ctx.lam("#D9C39A", { side: THREE.DoubleSide });

  addShadow(g, ctx, 0, 0.3, 3.7, 2.9, 0.34);
  addBox(g, 4.5, 3.0, 3.3, plaster, 0, 1.52, -0.1);
  addBox(g, 4.66, 0.24, 3.46, stone, 0, 0.2, -0.1);

  // Vakwerkbalken.
  for (const bx of [-2.2, 2.2]) {
    for (const bz of [-1.66, 1.54]) {
      addBox(g, 0.18, 3.05, 0.18, wood, bx, 1.63, bz);
    }
  }
  addBox(g, 4.66, 0.2, 0.18, wood, 0, 3.02, 1.55);
  addBox(g, 4.66, 0.18, 0.18, wood, 0, 1.45, 1.55);
  addBox(g, 4.66, 0.2, 0.18, wood, 0, 3.02, -1.72);
  for (const side of [-1, 1]) {
    addBox(g, 0.16, 1.8, 0.12, wood, side * 2.14, 2.15, 1.6, { rz: side * 0.5 });
    addBox(g, 0.12, 0.18, 3.25, wood, side * 2.28, 1.45, -0.1);
  }

  // Geveltoppen en dak.
  addGable(g, 4.5, 1.5, plasterFront, 3.02, 1.56);
  addGable(g, 4.5, 1.5, plaster, 3.02, -1.76);
  addBox(g, 5.1, 0.16, 2.45, roof, 0, 3.78, 0.92, { rx: 0.62 });
  addBox(g, 5.1, 0.16, 2.45, roof, 0, 3.78, -1.0, { rx: -0.62 });
  addBox(g, 5.22, 0.16, 0.2, ctx.lam("#25262E"), 0, 4.5, -0.04);

  // Schoorsteen.
  addBox(g, 0.55, 1.65, 0.55, ctx.lam("#5A4339"), 1.38, 4.55, -0.85);
  addBox(g, 0.68, 0.14, 0.68, stone, 1.38, 5.42, -0.85);
  ctx.addGlow(g, "#9AA0A8", 1.15, 1.55, 5.85, -0.9, 0.1, 0);

  // Deur.
  addBox(g, 1.25, 2.18, 0.12, woodDark, 1.15, 1.28, 1.62);
  addBox(g, 0.98, 1.92, 0.16, wood, 1.15, 1.2, 1.69);
  addIco(g, 0.06, 0, ctx.lam("#C8934A"), 1.46, 1.22, 1.8);
  addBox(g, 1.45, 0.16, 0.6, stone, 1.15, 0.22, 1.94);
  addCyl(g, 0.06, 0.07, 0.65, 5, woodLight, 0.5, 1.85, 1.62, { rz: Math.PI / 2 });

  // Groot atelierraam.
  addBox(g, 1.62, 1.3, 0.12, woodDark, -1.05, 2.02, 1.62);
  addBox(g, 1.3, 0.98, 0.08, warm, -1.05, 2.02, 1.69);
  addBox(g, 0.07, 1.0, 0.1, woodDark, -1.05, 2.02, 1.74);
  addBox(g, 1.32, 0.07, 0.1, woodDark, -1.05, 2.02, 1.74);
  addBox(g, 1.85, 0.14, 0.32, stone, -1.05, 1.3, 1.78);
  ctx.addGlow(g, "#FFC66B", 2.5, -1.05, 2.02, 2.0, 0.48, 1);

  // Ezel buiten, schuin naar het plein.
  const easel = new THREE.Group();
  easel.position.set(2.95, 0, 2.05);
  easel.rotation.y = -0.42;
  g.add(easel);
  addCyl(easel, 0.045, 0.055, 2.15, 5, woodDark, -0.42, 1.05, 0.2, { rx: -0.13 });
  addCyl(easel, 0.045, 0.055, 2.15, 5, woodDark, 0.42, 1.05, 0.2, { rx: -0.13 });
  addCyl(easel, 0.045, 0.055, 2.2, 5, woodDark, 0, 1.05, -0.36, { rx: 0.4 });
  addBox(easel, 1.02, 0.08, 0.12, wood, 0, 0.86, 0.24);
  addBox(easel, 1.22, 0.09, 0.1, wood, 0, 2.08, 0.02);
  addBox(easel, 1.18, 1.38, 0.07, woodDark, 0, 1.55, 0.1, { rx: -0.13 });
  addBox(easel, 1.08, 1.28, 0.05, parchment, 0, 1.55, 0.15, { rx: -0.13 });
  // Alchemistische schets op het doek: zon, maan en driehoeken.
  addDisc(easel, 0.2, 12, ctx.basic("#D49B54"), -0.2, 1.82, 0.19, 1, 1).rotation.set(-0.13, 0, 0);
  addDisc(easel, 0.21, 10, ctx.basic("#6E8E9E"), 0.24, 1.92, 0.185, 1, 1).rotation.set(-0.13, 0, 0);
  addDisc(easel, 0.165, 10, ctx.basic("#D9C39A"), 0.24, 1.92, 0.192, 1, 1).rotation.set(-0.13, 0, 0);
  addBox(easel, 0.04, 0.45, 0.02, ctx.basic("#3E5C57"), -0.12, 1.32, 0.18, { rz: 0.28 });
  addBox(easel, 0.45, 0.04, 0.02, ctx.basic("#3E5C57"), -0.05, 1.24, 0.18, { rz: 0.15 });
  addBox(easel, 0.3, 0.04, 0.02, ctx.basic("#8A4B3F"), 0.25, 1.44, 0.3);
  // Verfpotjes en kwasten.
  addCyl(easel, 0.1, 0.085, 0.22, 7, ctx.lam("#8A4B3F"), 0.78, 0.15, 0.45);
  addCyl(easel, 0.09, 0.08, 0.2, 7, ctx.lam("#D49B54"), 0.98, 0.14, 0.3);
  addCyl(easel, 0.085, 0.075, 0.19, 7, ctx.lam("#4E7A78"), 0.72, 0.14, 0.15);
  addCyl(easel, 0.02, 0.025, 0.62, 5, woodLight, 0.86, 0.38, 0.52, { rz: 0.65 });

  // Opgeslagen doeken en een ton.
  addBox(g, 0.95, 1.15, 0.12, woodDark, -2.3, 0.72, 1.76, { rx: -0.12, ry: 0.2 });
  addBox(g, 0.82, 1.0, 0.08, ctx.lam("#C4B18E"), -2.32, 0.72, 1.82, { rx: -0.12, ry: 0.2 });
  addCyl(g, 0.3, 0.34, 0.64, 8, wood, 2.0, 0.52, 1.35);
  addBox(g, 1.0, 0.14, 1.05, woodDark, 2.0, 0.85, 1.35);
  return g;
};

const buildTerminal: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const wall = ctx.lam("#3B3C46");
  const wallDark = ctx.lam("#2A2B34");
  const beige = ctx.lam("#9B9484");
  const deskWood = ctx.lam("#3A2B23");
  const deskTop = ctx.lam("#594335");
  const darkMetal = ctx.lam("#24262C");
  const green = ctx.basic("#5CE28D");
  const greenSoft = ctx.basic("#9BFFC0");
  const screenDark = ctx.basic("#1F4F36");

  addShadow(g, ctx, 0, 0.3, 3.3, 2.7, 0.34);
  addBox(g, 3.75, 2.9, 0.28, wall, 0, 1.47, -1.45);
  addBox(g, 0.28, 2.9, 2.75, wallDark, -1.74, 1.47, -0.18);
  addBox(g, 0.28, 2.9, 2.75, wallDark, 1.74, 1.47, -0.18);
  addBox(g, 4.12, 0.22, 3.35, wallDark, 0, 2.98, -0.14);

  // Gestreepte luifel.
  for (let i = 0; i < 6; i += 1) {
    addBox(g, 0.64, 0.08, 0.98, i % 2 === 0 ? ctx.lam("#8B6438") : ctx.lam("#2E303A"), -1.6 + i * 0.64, 2.82, 1.48, {
      rx: 0.3,
    });
  }

  // Balie.
  addBox(g, 3.5, 0.86, 0.95, deskWood, 0, 0.46, 0.88);
  addBox(g, 3.62, 0.11, 1.08, deskTop, 0, 0.94, 0.88);
  addBox(g, 3.3, 0.5, 0.08, ctx.lam("#2B201B"), 0, 0.45, 1.38);
  for (let i = 0; i < 3; i += 1) {
    addBox(g, 0.95, 0.3, 0.06, ctx.lam("#4A372C"), -1.05 + i * 1.05, 0.45, 1.41);
  }

  // CRT-monitor.
  const crt = new THREE.Group();
  crt.position.set(0, 1.68, 0.4);
  g.add(crt);
  addBox(crt, 1.32, 1.06, 0.82, beige, 0, 0, 0);
  addBox(crt, 1.0, 0.7, 0.52, ctx.lam("#7F796A"), 0, 0.24, -0.5);
  addBox(crt, 1.12, 0.88, 0.09, darkMetal, 0, 0, 0.43);
  addBox(crt, 0.95, 0.71, 0.04, green, 0, 0, 0.485);
  for (let i = 0; i < 5; i += 1) {
    addBox(crt, 0.78 - (i % 3) * 0.14, 0.035, 0.015, i % 2 === 0 ? greenSoft : screenDark, -0.04, 0.24 - i * 0.105, 0.51);
  }
  addBox(crt, 0.2, 0.04, 0.02, screenDark, 0.26, -0.25, 0.515);
  addBox(crt, 0.1, 0.07, 0.06, ctx.basic("#FFB84C"), 0.48, -0.4, 0.47);
  addBox(crt, 0.1, 0.03, 0.04, darkMetal, 0.37, -0.4, 0.475);
  ctx.addGlow(g, "#5CE28D", 3.3, 0, 1.7, 1.08, 0.48, 1.15);
  ctx.addGlow(g, "#5CE28D", 1.7, 0, 2.15, -1.25, 0.25, 1);

  // Toetsenbord.
  addBox(g, 1.42, 0.07, 0.44, darkMetal, 0, 1.02, 1.32, { rx: -0.08 });
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      addBox(g, 0.12, 0.035, 0.11, ctx.lam("#B7AC98"), -0.54 + col * 0.155, 1.075, 1.24 + row * 0.14);
    }
  }

  // Floppy's en stapeltjes.
  const floppyColors = ["#3F6C8A", "#8A4B3F", "#C8934A", "#31353C", "#57756D"];
  for (let i = 0; i < 6; i += 1) {
    addBox(g, 0.46, 0.055, 0.5, ctx.lam(floppyColors[i % floppyColors.length]!), -1.22, 1.02 + i * 0.052, 0.98, {
      ry: 0.18 + i * 0.05,
    });
  }
  for (let i = 0; i < 3; i += 1) {
    addBox(g, 0.44, 0.05, 0.48, ctx.lam(floppyColors[(i + 2) % floppyColors.length]!), 1.25, 1.02 + i * 0.052, 0.9, {
      ry: -0.25 + i * 0.12,
    });
  }
  // Floppy-standaard bij de muur.
  addBox(g, 1.1, 0.12, 0.32, darkMetal, 1.18, 1.35, -1.1, { rx: -0.2 });
  for (let i = 0; i < 4; i += 1) {
    addBox(g, 0.18, 0.42, 0.34, ctx.lam(floppyColors[i % floppyColors.length]!), 0.84 + i * 0.22, 1.6, -1.14, {
      rx: -0.2,
      rz: 0.05 * (i - 1.5),
    });
  }

  // Kabel van monitor naar de vloer.
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.3, 1.15, 0.55),
    new THREE.Vector3(0.65, 0.92, 0.75),
    new THREE.Vector3(0.5, 0.2, 1.1),
    new THREE.Vector3(1.2, 0.08, 1.4),
  ]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 14, 0.035, 5, false), ctx.lam("#111216")));

  // Aanplakbriefje op de muur en een kruk.
  addBox(g, 0.55, 0.7, 0.03, ctx.lam("#D7C8A8"), -1.34, 2.05, -1.275, { rz: 0.05 });
  for (let i = 0; i < 4; i += 1) {
    addBox(g, 0.36, 0.025, 0.02, ctx.lam("#6D6558"), -1.34, 2.25 - i * 0.11, -1.255, { rz: 0.05 });
  }
  addBox(g, 0.58, 0.1, 0.58, deskTop, 1.3, 0.55, 1.7);
  for (const [lx, lz] of [
    [-0.22, -0.22],
    [0.22, -0.22],
    [-0.22, 0.22],
    [0.22, 0.22],
  ] as const) {
    addBox(g, 0.07, 0.55, 0.07, darkMetal, 1.3 + lx, 0.28, 1.7 + lz);
  }

  const greenLight = new THREE.PointLight(0x62e39a, 20, 9, 2);
  greenLight.position.set(0, 1.75, 1.55);
  g.add(greenLight);
  return g;
};

const buildShrine: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const stoneDark = ctx.lam("#3A3E46");
  const stone = ctx.lam("#585C63");
  const stoneLight = ctx.lam("#74746F");
  const altarStone = ctx.lam("#69696B");
  const gold = ctx.lam("#C8934A");
  const amber = ctx.basic("#FFB84C");
  const creamPaper = ctx.lam("#E2D2AE");

  addShadow(g, ctx, 0, 0.1, 3.4, 3.2, 0.36);
  addCyl(g, 2.62, 2.9, 0.28, 8, stoneDark, 0, 0.14, 0);
  addCyl(g, 2.02, 2.28, 0.28, 8, stone, 0, 0.42, 0);
  addCyl(g, 1.68, 1.84, 0.16, 8, stoneLight, 0, 0.64, 0);

  // Twee steenpilaren met latei.
  for (const side of [-1, 1]) {
    addBox(g, 0.92, 0.3, 0.85, stoneDark, side * 1.42, 0.78, -0.24);
    addBox(g, 0.72, 2.72, 0.62, ctx.lam("#65686E"), side * 1.42, 2.25, -0.24, { ry: side * 0.08, rz: side * -0.02 });
    addBox(g, 0.85, 0.22, 0.75, stone, side * 1.42, 3.71, -0.24);
    // Mosplekken op de pilaren.
    addBox(g, 0.2, 0.34, 0.04, ctx.lam("#3D5A48"), side * 1.42 - 0.18, 1.55, 0.08);
    addBox(g, 0.24, 0.2, 0.04, ctx.lam("#3D5A48"), side * 1.42 + 0.16, 2.72, 0.08);
  }
  addBox(g, 3.48, 0.42, 0.76, stone, 0, 4.02, -0.24);
  addBox(g, 3.76, 0.15, 0.94, stoneLight, 0, 4.29, -0.24);
  // Verweerde hoekstenen op de latei.
  addBox(g, 0.35, 0.32, 0.8, stoneDark, -1.62, 4.03, -0.24, { rz: 0.04 });
  addBox(g, 0.35, 0.32, 0.8, stoneDark, 1.62, 4.03, -0.24, { rz: -0.04 });

  // Oplichtende alchemistische tekens.
  const runeRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.032, 6, 14), amber);
  runeRing.position.set(0, 4.02, 0.165);
  g.add(runeRing);
  addBox(g, 0.055, 0.36, 0.04, amber, 0, 4.02, 0.17);
  addBox(g, 0.055, 0.18, 0.04, amber, 0, 3.94, 0.17, { rz: Math.PI / 2 });
  for (const side of [-1, 1]) {
    const smallRing = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.024, 5, 10), amber);
    smallRing.position.set(side * 1.02, 4.02, 0.16);
    g.add(smallRing);
    addBox(g, 0.04, 0.24, 0.04, amber, side * 0.52, 4.02, 0.16, { rz: side * 0.6 });
  }
  ctx.addGlow(g, "#FFB84C", 2.3, 0, 4.05, 0.3, 0.48, 1);

  // Altaar.
  addBox(g, 1.55, 0.85, 0.95, altarStone, 0, 1.145, 0.55);
  addBox(g, 1.78, 0.16, 1.14, stoneLight, 0, 1.64, 0.55);
  addBox(g, 1.2, 0.14, 0.08, stoneDark, 0, 1.24, 1.04);
  addBox(g, 0.75, 0.1, 0.06, gold, 0, 1.08, 1.035);
  // Offerschaal met briefjes en een veer.
  addCyl(g, 0.43, 0.32, 0.18, 8, gold, 0, 1.82, 0.55);
  addCyl(g, 0.34, 0.34, 0.035, 8, ctx.lam("#3B2E25"), 0, 1.91, 0.55);
  addBox(g, 0.26, 0.025, 0.34, creamPaper, -0.08, 1.97, 0.52, { ry: 0.3, rz: 0.05 });
  addBox(g, 0.22, 0.025, 0.3, creamPaper, 0.12, 1.98, 0.6, { ry: -0.25, rz: -0.04 });
  addCone(g, 0.045, 0.55, 4, ctx.lam("#E7DCC4"), 0.24, 2.1, 0.38, { rz: -0.5, rx: 0.2 });
  // Briefjes aan de voet van het altaar.
  addBox(g, 0.25, 0.02, 0.33, creamPaper, -0.55, 0.74, 1.28, { ry: 0.35, rz: 0.03 });
  addBox(g, 0.23, 0.02, 0.3, creamPaper, 0.62, 0.74, 1.2, { ry: -0.4, rz: -0.02 });

  // Kaarsen op de bovenste trede.
  addCandle(ctx, g, -1.28, 0.72, 0.72, 0.5, 0.065, 0.2);
  addCandle(ctx, g, 1.2, 0.68, 0.72, 0.36, 0.06, 1.1);
  addCandle(ctx, g, -0.98, -0.22, 0.72, 0.28, 0.055, 2.2);
  addCandle(ctx, g, 0.98, -0.34, 0.72, 0.44, 0.062, 3.4);
  addCandle(ctx, g, 0.02, 1.42, 0.72, 0.26, 0.055, 4.3);
  addCandle(ctx, g, -0.24, 1.46, 0.72, 0.4, 0.058, 5.2);
  // Kaarsen op de onderste trede.
  addCandle(ctx, g, -2.12, 0.34, 0.28, 0.34, 0.06, 0.8);
  addCandle(ctx, g, 2.1, 0.22, 0.28, 0.46, 0.062, 1.8);
  addCandle(ctx, g, 1.84, -1.0, 0.28, 0.3, 0.055, 2.7);

  const light = new THREE.PointLight(0xffb84c, 28, 11, 2);
  light.position.set(0, 2.35, 1.15);
  g.add(light);
  return g;
};

const buildPayphone: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const copper = ctx.lam("#A9763A");
  const copperDark = ctx.lam("#6E4A28");
  const patina = ctx.lam("#4F7A6B");
  const metal = ctx.lam("#2A2B30");
  const phoneBody = ctx.lam("#3B3630");
  const warm = ctx.basic("#FFD58A");
  const glass = ctx.basic("#8FB3C2", { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });

  addShadow(g, ctx, 0, 0, 2.0, 1.9, 0.34);
  addBox(g, 1.95, 0.16, 1.72, ctx.lam("#55534F"), 0, 0.08, 0);
  for (const cx of [-0.76, 0.76]) {
    for (const cz of [-0.64, 0.64]) {
      addBox(g, 0.14, 2.95, 0.14, copper, cx, 1.62, cz);
      addBox(g, 0.2, 0.16, 0.2, copperDark, cx, 0.2, cz);
      addBox(g, 0.19, 0.12, 0.19, copperDark, cx, 3.05, cz);
      // Groene patinalijnen.
      addBox(g, 0.03, 0.9, 0.15, patina, cx + Math.sign(cx) * 0.07, 1.2, cz, { ry: 0.05 });
    }
  }
  addBox(g, 1.98, 0.3, 1.8, copperDark, 0, 3.28, 0);
  addBox(g, 1.68, 0.18, 1.5, copper, 0, 3.5, 0);
  addBox(g, 1.1, 0.16, 0.92, copperDark, 0, 3.64, 0);
  addIco(g, 0.12, 0, ctx.lam("#C8934A"), 0, 3.82, 0);

  // Zijruiten en achterwand.
  addBox(g, 0.035, 2.15, 1.05, glass, -0.77, 1.85, 0);
  addBox(g, 0.035, 2.15, 1.05, glass, 0.77, 1.85, 0);
  addBox(g, 1.3, 2.2, 0.07, ctx.lam("#3E2F26"), 0, 1.82, -0.65);
  addBox(g, 0.04, 1.2, 0.08, ctx.lam("#C7D8DE", { transparent: true, opacity: 0.3 }), -0.64, 2.05, 0.27, { ry: 0.4 });

  // Telefoontoestel aan de achterwand.
  addBox(g, 0.6, 0.86, 0.24, phoneBody, 0, 1.72, -0.48);
  addBox(g, 0.44, 0.46, 0.06, ctx.lam("#847358"), 0, 1.72, -0.33);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      addBox(g, 0.075, 0.075, 0.035, ctx.basic("#E4D2AC"), -0.11 + c * 0.11, 1.85 - r * 0.11, -0.29);
    }
  }
  // Hoorn met krulsnoer.
  addCyl(g, 0.07, 0.07, 0.36, 7, copperDark, -0.26, 2.16, -0.18, { rz: 0.18 });
  addIco(g, 0.095, 0, metal, -0.32, 2.36, -0.18, 1.2, 0.85, 0.9);
  addIco(g, 0.095, 0, metal, -0.19, 1.98, -0.18, 1.2, 0.85, 0.9);
  const cordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.2, 2.0, -0.2),
    new THREE.Vector3(-0.36, 1.8, -0.12),
    new THREE.Vector3(-0.18, 1.62, -0.08),
    new THREE.Vector3(-0.34, 1.44, -0.06),
    new THREE.Vector3(-0.12, 1.28, -0.02),
  ]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 18, 0.024, 5, false), metal));
  addBox(g, 0.32, 0.5, 0.06, ctx.lam("#5C4A33"), 0.36, 2.2, -0.33);
  ctx.addGlow(g, "#FFC66B", 1.2, 0.02, 1.82, -0.12, 0.3, 1);

  // Verweerd uithangbord met koperen embleem.
  addBox(g, 0.86, 0.3, 0.1, ctx.lam("#352A22"), 0, 2.82, 0.74);
  const badge = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.028, 5, 10), ctx.lam("#C8934A"));
  badge.position.set(0, 2.82, 0.8);
  g.add(badge);
  addBox(g, 0.04, 0.14, 0.03, ctx.basic("#FFB84C"), 0, 2.82, 0.81);

  // Hanglampje en spinnenweb-achtige draden.
  addBox(g, 0.26, 0.2, 0.26, warm, 0, 3.02, 0.62);
  addCone(g, 0.24, 0.16, 4, metal, 0, 3.2, 0.62, { ry: Math.PI / 4 });
  ctx.addGlow(g, ctx.palette.lantern_glow, 2.1, 0, 2.98, 0.68, 0.4, 1);

  // Onkruid en een plasje bij de voet.
  for (let i = 0; i < 5; i += 1) {
    addCone(g, 0.055, 0.36 + (i % 2) * 0.14, 4, ctx.lam("#3D5A48"), -0.95 + i * 0.46, 0.18, 0.82 + (i % 2) * 0.12, {
      rz: 0.15 * (i - 2),
    });
  }
  addDisc(g, 0.42, 12, ctx.basic("#1B2A33", { transparent: true, opacity: 0.5, depthWrite: false }), 0.92, 0.165, 0.92, 1.3, 0.75);
  return g;
};

const buildSoundCorner: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const wood = ctx.lam("#3B2E28");
  const woodDark = ctx.lam("#2B2220");
  const lacquer = ctx.lam("#2D2220");
  const lacquerLight = ctx.lam("#48332D");
  const metal = ctx.lam("#2A2D35");
  const cream = ctx.lam("#E8D9B8");
  const black = ctx.basic("#15110D");
  const brass = ctx.lam("#C8934A");

  addShadow(g, ctx, 0, 0, 2.9, 2.2, 0.32);
  addBox(g, 4.7, 0.16, 3.2, woodDark, 0, 0.08, 0);
  for (let i = 0; i < 5; i += 1) {
    addBox(g, 0.86, 0.035, 3.12, i % 2 === 0 ? wood : ctx.lam("#44352E"), -1.86 + i * 0.93, 0.17, 0);
  }

  /* Piano */
  const piano = new THREE.Group();
  piano.position.set(-0.92, 0.16, -0.35);
  g.add(piano);
  addBox(piano, 1.95, 2.25, 0.95, lacquer, 0, 1.25, 0);
  addBox(piano, 2.06, 0.1, 1.06, lacquerLight, 0, 2.4, 0.02);
  addBox(piano, 0.16, 2.3, 1.02, lacquerLight, -0.95, 1.26, 0.02);
  addBox(piano, 0.16, 2.3, 1.02, lacquerLight, 0.95, 1.26, 0.02);
  // Toetsenbord.
  addBox(piano, 1.95, 0.16, 0.46, lacquer, 0, 1.2, 0.68);
  addBox(piano, 1.64, 0.06, 0.3, cream, 0, 1.3, 0.75);
  const blackOffsets = [-0.58, -0.46, -0.22, -0.1, 0.02, 0.26, 0.38, 0.5];
  for (const bx of blackOffsets) {
    addBox(piano, 0.055, 0.045, 0.18, black, bx, 1.345, 0.68);
  }
  addBox(piano, 1.8, 0.38, 0.06, lacquerLight, 0, 1.56, 0.58);
  addBox(piano, 1.24, 0.62, 0.05, lacquerLight, 0, 2.04, 0.62, { rx: -0.12 });
  addBox(piano, 0.72, 0.46, 0.025, cream, 0, 2.08, 0.66, { rx: -0.12 });
  for (let i = 0; i < 4; i += 1) {
    addBox(piano, 0.5, 0.015, 0.02, ctx.lam("#5C5140"), 0, 2.0 + i * 0.085, 0.69, { rx: -0.12 });
  }
  // Kandelaars op de piano.
  for (const cx of [-0.72, 0.72]) {
    addCyl(piano, 0.09, 0.11, 0.06, 7, brass, cx, 2.48, 0.25);
    addCyl(piano, 0.025, 0.03, 0.2, 5, brass, cx, 2.6, 0.25);
    addCandle(ctx, piano, cx, 0.25, 2.7, 0.28, 0.05, cx * 2);
  }
  // Pianokruk.
  addBox(piano, 1.1, 0.12, 0.42, wood, 0.08, 0.66, 1.36);
  addBox(piano, 0.92, 0.08, 0.34, ctx.lam("#5B3C36"), 0.08, 0.74, 1.36);
  for (const [lx, lz] of [
    [-0.42, -0.13],
    [0.42, -0.13],
    [-0.42, 0.13],
    [0.42, 0.13],
  ] as const) {
    addBox(piano, 0.06, 0.58, 0.06, woodDark, 0.08 + lx, 0.33, 1.36 + lz);
  }

  /* Modulaire synth */
  const synth = new THREE.Group();
  synth.position.set(1.55, 0.16, 0.08);
  synth.rotation.y = -0.22;
  g.add(synth);
  for (const [lx, lz] of [
    [-0.55, -0.2],
    [0.55, -0.2],
    [-0.55, 0.2],
    [0.55, 0.2],
  ] as const) {
    addBox(synth, 0.06, 1.42, 0.06, metal, lx, 0.71, lz, { rx: lz * 0.25, rz: -lx * 0.12 });
  }
  addBox(synth, 1.3, 0.85, 0.52, ctx.lam("#2A2D35"), 0, 1.34, 0, { rx: -0.2 });
  // Modules met knoppen en LED's.
  const panelColors = ["#39404A", "#323842", "#414750"];
  for (let i = 0; i < 3; i += 1) {
    const px = -0.42 + i * 0.42;
    addBox(synth, 0.36, 0.7, 0.04, ctx.lam(panelColors[i]!), px, 1.34, 0.255, { rx: -0.2 });
    for (let k = 0; k < 3; k += 1) {
      addCyl(synth, 0.042, 0.048, 0.055, 7, ctx.lam(k === 1 ? "#D49B54" : "#9AA3AE"), px - 0.09 + k * 0.09, 1.5 - (k % 2) * 0.14, 0.305);
    }
  }
  const ledColors = ["#FFB84C", "#5CE28D", "#E06B5A", "#6EC5D8"];
  for (let i = 0; i < 6; i += 1) {
    addBox(synth, 0.045, 0.045, 0.03, ctx.basic(ledColors[i % ledColors.length]!), -0.48 + i * 0.19, 1.13, 0.275);
  }
  // Patchkabels.
  const cableColors = ["#5CE28D", "#FFB84C", "#E06B5A"];
  for (let i = 0; i < 3; i += 1) {
    const ox = -0.42 + i * 0.42;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ox, 1.64, 0.28),
      new THREE.Vector3(ox + 0.18, 1.86, 0.4),
      new THREE.Vector3(ox + 0.4, 1.56, 0.42),
      new THREE.Vector3(ox + 0.36, 1.22, 0.3),
    ]);
    synth.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.018, 5, false), ctx.lam(cableColors[i]!)));
  }
  addBox(synth, 1.1, 0.3, 0.42, ctx.lam("#262932"), 0, 2.02, -0.08, { rx: 0.25 });
  for (let i = 0; i < 4; i += 1) {
    addCyl(synth, 0.038, 0.042, 0.05, 7, ctx.lam("#D49B54"), -0.36 + i * 0.24, 2.02, 0.11, { rx: 0.25 });
  }
  // Kleine versterker naast de synth.
  addBox(synth, 0.58, 0.52, 0.42, ctx.lam("#262932"), 0.95, 0.42, 0.85);
  addDisc(synth, 0.17, 12, ctx.lam("#17191E"), 0.95, 0.43, 1.065, 1, 1).rotation.set(0, 0, 0);
  addDisc(synth, 0.08, 10, ctx.lam("#393D45"), 0.95, 0.43, 1.07, 1, 1).rotation.set(0, 0, 0);

  // Lantaarn boven de hoek.
  addLantern(ctx, g, -0.1, 1.05, 3.0);
  ctx.addGlow(g, "#FFB84C", 2.5, 0.2, 2.0, 0.6, 0.26, 1);
  return g;
};

const buildPond: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const mud = ctx.lam("#1E2428");
  const reedMat = ctx.lam("#3F5B48");
  const cattailMat = ctx.lam("#5A3E2B");
  const lilyMat = ctx.lam("#3E6552");
  const rockMat = ctx.lam("#343A44");

  addDisc(g, 3.95, 16, mud, 0, 0.06, 0, 1.27, 0.96);
  const waterMat = ctx.std(
    "#07151E",
    { roughness: 0.12, metalness: 0.72, color: "#0A1A24", envMapIntensity: 0.8 },
    0.38,
  );
  const water = addDisc(g, 3.35, 18, waterMat, 0, 0.14, 0, 1.24, 0.92);

  // Reflectieplekken van maan en lantaarns op het water.
  addDisc(g, 0.55, 14, ctx.basic("#AEC8DF", { transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }), 0.35, 0.165, 1.1, 0.7, 1.9);
  addDisc(g, 0.46, 12, ctx.basic("#FFB84C", { transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending }), -1.5, 0.17, -0.2, 1.5, 0.65);
  addDisc(g, 0.38, 12, ctx.basic("#FFB84C", { transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }), 1.45, 0.17, 0.55, 1.4, 0.6);

  // Rimpels.
  for (let i = 0; i < 5; i += 1) {
    const mat = ctx.basic("#A6C4D8", { transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.58, 22), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set([-1.3, 0.6, 1.4, -0.4, 0.9][i]!, 0.18, [-0.3, 0.8, 0.2, -0.75, -0.5][i]!);
    g.add(ring);
    ctx.ripples.push({ mesh: ring, phase: i * 0.21, speed: 0.11 + i * 0.018, maxScale: 2.9 + (i % 2) * 1.1 });
  }

  // Riet en lisdodden rond de achter- en zijkant.
  const rng = mulberry32(0x51f0a1);
  const reedGeometry = new THREE.CylinderGeometry(0.02, 0.032, 1.15, 4);
  const reeds = new THREE.InstancedMesh(reedGeometry, reedMat, 34);
  const cattails = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.055, 0.26, 5), cattailMat, 14);
  const dummy = new THREE.Object3D();
  let ci = 0;
  for (let i = 0; i < 34; i += 1) {
    const angle = -0.35 + (i / 33) * (Math.PI + 0.7);
    const rx = 3.52 + (rng() - 0.5) * 0.38;
    const rz = 2.88 + (rng() - 0.5) * 0.32;
    const x = Math.cos(angle) * rx;
    const z = Math.sin(angle) * rz - 0.15;
    const h = 0.7 + rng() * 0.65;
    dummy.position.set(x, 0.1 + h * 0.55, z);
    dummy.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI, (rng() - 0.5) * 0.22);
    dummy.scale.set(0.8 + rng() * 0.5, h, 0.8 + rng() * 0.5);
    dummy.updateMatrix();
    reeds.setMatrixAt(i, dummy.matrix);
    if (i % 2 === 0 && ci < 14) {
      dummy.position.set(x, 0.1 + h * 1.02, z);
      dummy.rotation.set(0, 0, (rng() - 0.5) * 0.25);
      dummy.scale.setScalar(0.85 + rng() * 0.4);
      dummy.updateMatrix();
      cattails.setMatrixAt(ci, dummy.matrix);
      ci += 1;
    }
  }
  reeds.instanceMatrix.needsUpdate = true;
  cattails.count = ci;
  cattails.instanceMatrix.needsUpdate = true;
  g.add(reeds, cattails);

  // Waterlelies.
  for (const [lx, lz, ls] of [
    [-1.4, 0.6, 0.55],
    [1.0, -0.65, 0.48],
    [1.75, 0.9, 0.38],
    [-0.65, -0.95, 0.42],
  ] as const) {
    addDisc(g, ls, 10, lilyMat, lx, 0.175, lz, 1, 0.82);
    if (ls > 0.45) addIco(g, 0.085, 0, ctx.lam("#E7D8BF"), lx + 0.1, 0.25, lz, 1.1, 0.6, 1.1);
  }

  // Rotsen langs de oever.
  for (const [rx, rz, rs] of [
    [-3.7, 0.6, 0.62],
    [3.6, 0.4, 0.72],
    [-2.6, -2.2, 0.48],
    [2.7, -2.05, 0.55],
    [3.25, -1.35, 0.36],
  ] as const) {
    addIco(g, rs, 0, rockMat, rx, 0.18 + rs * 0.25, rz, 1.15, 0.72, 1.0);
  }

  // Klein houten vlondertje aan de voorzijde.
  for (let i = 0; i < 3; i += 1) {
    addBox(g, 0.42, 0.07, 1.75, ctx.lam("#4B372A"), 2.45 + i * 0.46, 0.24, 2.55, { ry: -0.16 });
  }
  addCyl(g, 0.055, 0.065, 1.0, 5, ctx.lam("#392A21"), 3.12, 0.4, 1.85);
  addCyl(g, 0.055, 0.065, 1.0, 5, ctx.lam("#392A21"), 2.55, 0.4, 3.15);

  const light = new THREE.PointLight(0x86b6d8, 9, 9, 2);
  light.position.set(0, 2.1, 0.2);
  g.add(light);
  water.userData.baseY = 0.14;
  return g;
};

const buildLookout: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const wood = ctx.lam("#5B4230");
  const woodDark = ctx.lam("#3E2D22");
  const woodLight = ctx.lam("#73553A");
  const metal = ctx.lam("#25272E");
  const brass = ctx.lam("#C8934A");

  addShadow(g, ctx, 0, 0.8, 3.3, 2.7, 0.32);
  // Vlonderplanken.
  for (let i = 0; i < 5; i += 1) {
    addBox(g, 0.95, 0.16, 3.35, i % 2 === 0 ? wood : woodLight, -2.08 + i * 1.04, 0.12, 0.8);
  }
  addBox(g, 4.9, 0.15, 0.18, woodDark, 0, 0.08, 2.28);
  addBox(g, 4.9, 0.15, 0.18, woodDark, 0, 0.08, -0.68);

  // Balustrade aan de voorzijde en zijkanten.
  for (const px of [-2.3, -1.15, 0, 1.15, 2.3]) {
    addBox(g, 0.16, 1.4, 0.16, woodDark, px, 0.82, 2.36);
    addBox(g, 0.2, 0.08, 0.2, woodLight, px, 1.54, 2.36);
  }
  for (const side of [-1, 1]) {
    for (const pz of [-0.6, 0.88]) {
      addBox(g, 0.16, 1.4, 0.16, woodDark, side * 2.3, 0.82, pz);
    }
    addBox(g, 0.14, 0.14, 3.05, wood, side * 2.3, 1.42, 0.88);
    addBox(g, 0.1, 0.1, 2.95, wood, side * 2.3, 0.96, 0.88);
    // Schoren.
    addBox(g, 0.1, 0.1, 1.35, woodDark, side * 2.3, 0.55, 1.62, { rx: -0.65 });
  }
  addBox(g, 4.95, 0.14, 0.18, wood, 0, 1.42, 2.36);
  addBox(g, 4.85, 0.09, 0.12, wood, 0, 0.96, 2.36);

  // Kleine hanglantaarn aan de rechterpaal.
  addBox(g, 0.09, 0.09, 0.55, metal, 2.08, 1.66, 2.36);
  addCyl(g, 0.02, 0.02, 0.24, 5, metal, 1.84, 1.55, 2.36);
  addBox(g, 0.25, 0.3, 0.25, ctx.basic("#FFD489"), 1.84, 1.29, 2.36);
  addCone(g, 0.2, 0.16, 4, metal, 1.84, 1.52, 2.36, { ry: Math.PI / 4 });
  ctx.addGlow(g, ctx.palette.lantern_glow, 2.5, 1.84, 1.29, 2.42, 0.5, 1);

  // Telescoop op een driepoot, gericht op de leegte.
  const telescope = new THREE.Group();
  telescope.position.set(1.05, 0, 1.55);
  g.add(telescope);
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    addCyl(telescope, 0.035, 0.045, 1.35, 5, woodDark, Math.cos(a) * 0.16, 0.68, Math.sin(a) * 0.16, {
      rx: Math.sin(a) * 0.28,
      rz: -Math.cos(a) * 0.28,
    });
  }
  addCyl(telescope, 0.08, 0.095, 1.15, 7, brass, 0, 1.52, 0.3, { rx: 1.08 });
  addCyl(telescope, 0.115, 0.105, 0.22, 7, ctx.lam("#3B2E25"), 0, 1.99, 0.84, { rx: 1.08 });
  addCyl(telescope, 0.05, 0.065, 0.28, 6, brass, 0, 1.09, -0.22, { rx: 1.08 });
  addIco(telescope, 0.075, 0, metal, 0, 1.35, 0.08);

  // Houten wegwijzer.
  addBox(g, 0.1, 1.85, 0.1, woodDark, -1.95, 0.95, 1.05);
  addBox(g, 0.95, 0.27, 0.07, woodLight, -1.62, 1.55, 1.05, { ry: 0.16, rz: 0.04 });
  addCone(g, 0.16, 0.25, 3, woodLight, -1.09, 1.57, 1.05, { rz: -Math.PI / 2, ry: 0.16 });
  addBox(g, 0.72, 0.22, 0.06, wood, -1.78, 1.2, 1.03, { ry: -0.12, rz: -0.04 });
  for (let i = 0; i < 2; i += 1) {
    addBox(g, 0.48, 0.025, 0.02, woodDark, -1.62, 1.58 - i * 0.08, 1.09, { ry: 0.16 });
  }

  // Krat en wat graspollen aan de rand.
  addBox(g, 0.62, 0.56, 0.62, wood, -1.68, 0.48, 0.25, { ry: 0.2 });
  addBox(g, 0.68, 0.08, 0.68, woodDark, -1.68, 0.74, 0.25, { ry: 0.2 });
  for (let i = 0; i < 4; i += 1) {
    addCone(g, 0.06, 0.42 + (i % 2) * 0.15, 4, ctx.lam("#3D5A48"), -2.55 + i * 0.32, 0.25, -0.3 + (i % 2) * 0.2, {
      rz: (i - 1.5) * 0.12,
    });
  }
  return g;
};

const BUILDERS: Record<string, LocationBuilder> = {
  small_stone_tower_with_warm_window: buildRoost,
  timber_workshop_with_easel: buildAtelier,
  retro_crt_booth_with_green_glow: buildTerminal,
  stone_shrine_with_candles: buildShrine,
  brass_payphone_booth: buildPayphone,
  upright_piano_and_mini_synth: buildSoundCorner,
  reflective_dark_pond_with_reeds: buildPond,
  wooden_railing_at_world_edge: buildLookout,
};

/* --------------------------- Omgeving en sterren --------------------------- */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export interface TownWorldRig {
  group: THREE.Group;
  hitTargets: THREE.Object3D[];
  update(dt: number, elapsed: number, minute: number): void;
  setHover(locationId: string | null): void;
  dispose(): void;
}

/**
 * De waypoints uit town-layout.json zijn loop- en sta-plekken. De gebouwen
 * staan daarom iets naar achteren (-z), zodat Alder bij aankomst vóór de deur
 * of het altaar staat en niet in de prop verdwijnt.
 */
export const PROP_OFFSET_Z: Record<string, number> = {
  small_stone_tower_with_warm_window: -3.5,
  timber_workshop_with_easel: -3.0,
  retro_crt_booth_with_green_glow: -2.8,
  stone_shrine_with_candles: -3.5,
  brass_payphone_booth: -2.0,
  upright_piano_and_mini_synth: -2.4,
  reflective_dark_pond_with_reeds: -4.4,
  wooden_railing_at_world_edge: -1.5,
};

/**
 * Bouwt de volledige low-poly wereld van Alder's Hollow uit town-layout.json:
 * alle locaties op hun eigen coördinaten, paden volgens waypoint_graph,
 * lantaarns, dag/nacht-hemel, sterren, dichtbijzijnde details en hover-ring.
 */
export function createTownWorld(town: TownLayout, levels = town.palette.dither_color_levels || 6): TownWorldRig {
  const palette = town.palette;
  const glowTex = makeGlowTexture();
  const ctx = createCtx(palette, levels, glowTex);
  const group = new THREE.Group();
  group.name = "Alder's Hollow";

  const locationsById = new Map<string, TownLocation>();
  for (const loc of town.locations) locationsById.set(loc.id, loc);

  /* Eiland en kliffen. */
  addCyl(group, 20.6, 18.6, 1.35, 12, ctx.lam(palette.ground), 0, -0.675, 1);
  addCyl(group, 23.5, 21.5, 0.18, 12, ctx.lam("#171C22"), 0, 0.01, 1.2);
  addCone(group, 18.3, 6.8, 12, ctx.lam("#12161C"), 0, -4.45, 1, { rx: Math.PI });
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    addIco(group, 1.1 + (i % 3) * 0.35, 0, ctx.lam("#1A1F27"), Math.cos(a) * 15.5, -1.8 - (i % 2) * 0.7, 1 + Math.sin(a) * 15.5, 1.1, 0.8, 1.1);
  }

  /* Paden volgens waypoint_graph. */
  const edgeKeys = new Set<string>();
  const edges: { a: TownLocation; b: TownLocation }[] = [];
  for (const [fromId, neighbours] of Object.entries(town.waypoint_graph)) {
    const from = locationsById.get(fromId);
    if (!from) continue;
    for (const toId of neighbours) {
      const to = locationsById.get(toId);
      if (!to) continue;
      const key = [fromId, toId].sort().join("|");
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({ a: from, b: to });
    }
  }
  for (const { a, b } of edges) {
    const dx = b.position.x - a.position.x;
    const dz = b.position.z - a.position.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const path = addBox(
      group,
      1.15,
      0.055,
      len,
      ctx.lam(palette.path),
      (a.position.x + b.position.x) / 2,
      0.035,
      (a.position.z + b.position.z) / 2,
      { ry: Math.atan2(dx, dz) },
    );
    path.renderOrder = 0;
  }

  /* Locaties en hun stevige voetstukken. */
  const hitTargets: THREE.Object3D[] = [];
  for (const loc of town.locations) {
    const pad = ctx.lam("#2F343C");
    addCyl(group, 2.34, 2.5, 0.14, 8, pad, loc.position.x, 0.07, loc.position.z);
    addCyl(group, 2.48, 2.56, 0.04, 8, ctx.lam("#3D434C"), loc.position.x, 0.02, loc.position.z);
    const builder = BUILDERS[loc.prop_style];
    const prop = builder ? builder(ctx, loc) : new THREE.Group();
    const offsetZ = PROP_OFFSET_Z[loc.prop_style] ?? 0;
    prop.position.set(loc.position.x, 0.12, loc.position.z + offsetZ);
    group.add(prop);

    // Onzichtbare, royale hitbox voor klik/tap (ook op mobiel).
    // Centreer hem tussen de sta-plek en de verschoven prop in.
    const hitMat = ctx.basic(0x000000, { transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    const hitRadius = offsetZ === 0 ? 3.3 : 4.15;
    const hitbox = new THREE.Mesh(new THREE.CylinderGeometry(hitRadius, hitRadius, 6.8, 8), hitMat);
    hitbox.position.set(loc.position.x, 3.0, loc.position.z + offsetZ * 0.55);
    hitbox.userData.locationId = loc.id;
    hitbox.renderOrder = 999;
    group.add(hitbox);
    hitTargets.push(hitbox);
  }

  /* Lantaarns langs de paden en het plein. */
  const lanternSpots: [number, number, number][] = [
    [-1.9, -8.2, 2.9],
    [2.1, -8.2, 2.9],
    [-5.4, -8.0, 2.8],
    [5.4, -8.0, 2.85],
    [-3.3, 3.8, 2.7],
    [3.5, 3.2, 2.8],
    [-8.4, 8.1, 2.75],
    [8.3, 8.8, 2.8],
    [-2.1, 14.6, 2.7],
    [3.2, 15.2, 2.75],
  ];
  for (const [lx, lz, lh] of lanternSpots) addLantern(ctx, group, lx, lz, lh);

  /* Bomen (instanced) en rotsen (instanced). */
  const rng = mulberry32(0x0a1de2);
  const locPoints = town.locations.map((loc) => ({ x: loc.position.x, z: loc.position.z }));
  const pond = locationsById.get("pond");
  const pondPoint = pond ? { x: pond.position.x, z: pond.position.z } : { x: -5, z: 13 };
  const trees: { x: number; z: number; s: number }[] = [];
  for (let attempt = 0; attempt < 700 && trees.length < 17; attempt += 1) {
    const x = (rng() * 2 - 1) * 17.2;
    const z = 1 + (rng() * 2 - 1) * 16.6;
    if (Math.hypot(x, z - 1) > 16.8) continue;
    if (locPoints.some((p) => Math.hypot(p.x - x, p.z - z) < 4.7)) continue;
    if (Math.hypot(pondPoint.x - x, pondPoint.z - z) < 5.9) continue;
    if (edges.some(({ a, b }) => distToSegment(x, z, a.position.x, a.position.z, b.position.x, b.position.z) < 1.9)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.15)) continue;
    trees.push({ x, z, s: 0.78 + rng() * 0.5 });
  }
  const treeDummy = new THREE.Object3D();
  const trunkMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.2, 0.32, 1.5, 5),
    ctx.lam("#3A2C25"),
    trees.length,
  );
  const foliageMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1.15, 1.9, 6),
    ctx.lam("#223331"),
    trees.length * 3,
  );
  trees.forEach((tree, i) => {
    treeDummy.position.set(tree.x, 0.75 * tree.s, tree.z);
    treeDummy.rotation.set(0, i * 1.3, 0);
    treeDummy.scale.set(tree.s, tree.s, tree.s);
    treeDummy.updateMatrix();
    trunkMesh.setMatrixAt(i, treeDummy.matrix);

    const layers: [number, number, number][] = [
      [1.18, 1.9, 1.82],
      [0.9, 1.62, 2.72],
      [0.6, 1.32, 3.5],
    ];
    layers.forEach(([radius, height, y], layer) => {
      treeDummy.position.set(tree.x, y * tree.s, tree.z);
      treeDummy.rotation.set(0, i * 0.7 + layer * 0.5, 0);
      treeDummy.scale.set(radius * tree.s * 0.95, height * tree.s, radius * tree.s * 0.95);
      treeDummy.updateMatrix();
      foliageMesh.setMatrixAt(i * 3 + layer, treeDummy.matrix);
    });
  });
  trunkMesh.instanceMatrix.needsUpdate = true;
  foliageMesh.instanceMatrix.needsUpdate = true;
  trunkMesh.computeBoundingSphere();
  foliageMesh.computeBoundingSphere();
  group.add(trunkMesh, foliageMesh);

  const rocks: { x: number; z: number; s: number }[] = [];
  for (let attempt = 0; attempt < 400 && rocks.length < 16; attempt += 1) {
    const x = (rng() * 2 - 1) * 17.5;
    const z = 1 + (rng() * 2 - 1) * 16.8;
    if (Math.hypot(x, z - 1) > 16.7) continue;
    if (locPoints.some((p) => Math.hypot(p.x - x, p.z - z) < 3.6)) continue;
    if (edges.some(({ a, b }) => distToSegment(x, z, a.position.x, a.position.z, b.position.x, b.position.z) < 1.6)) continue;
    rocks.push({ x, z, s: 0.45 + rng() * 0.65 });
  }
  const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.55, 0), ctx.lam("#343A44"), rocks.length);
  rocks.forEach((rock, i) => {
    treeDummy.position.set(rock.x, rock.s * 0.3, rock.z);
    treeDummy.rotation.set(i * 0.6, i * 1.4, i * 0.25);
    treeDummy.scale.set(rock.s * 1.25, rock.s * 0.8, rock.s);
    treeDummy.updateMatrix();
    rockMesh.setMatrixAt(i, treeDummy.matrix);
  });
  rockMesh.instanceMatrix.needsUpdate = true;
  rockMesh.computeBoundingSphere();
  group.add(rockMesh);

  // Gloeiende paddenstoelen bij bomen en de vijver.
  const shroomMat = ctx.basic("#7FD6C0");
  for (let i = 0; i < 7; i += 1) {
    const a = i * 1.7;
    const sx = Math.cos(a) * (4.2 + (i % 3) * 0.7) - 2.2;
    const sz = 11.2 + Math.sin(a) * 2.1 + (i % 2) * 0.8;
    addCyl(group, 0.03, 0.04, 0.16, 5, ctx.lam("#D8CFB8"), sx, 0.1, sz);
    addCone(group, 0.11, 0.12, 6, shroomMat, sx, 0.23, sz);
  }

  /* Sterrenhemel, maan en zon. */
  const starGeometry = new THREE.BufferGeometry();
  const starCount = 460;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const theta = rng() * Math.PI * 2;
    const y = 0.1 + rng() * 0.88;
    const radius = 52 + rng() * 30;
    const horizontal = Math.sqrt(Math.max(0, 1 - y * y)) * radius;
    starPositions[i * 3] = Math.cos(theta) * horizontal;
    starPositions[i * 3 + 1] = y * radius + 3;
    starPositions[i * 3 + 2] = Math.sin(theta) * horizontal;
  }
  starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  const starMaterial = new THREE.PointsMaterial({
    size: 0.68,
    map: glowTex ?? undefined,
    color: 0xfff0d2,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
  const stars = new THREE.Points(starGeometry, starMaterial);
  stars.frustumCulled = false;
  group.add(stars);

  const moonMat = new THREE.MeshBasicMaterial({ color: "#EFE4C6", fog: false, transparent: true, opacity: 1 });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(2.9, 16, 12), moonMat);
  moon.position.set(-27, 29, -38);
  group.add(moon);
  const moonGlowMat = new THREE.SpriteMaterial({
    map: glowTex ?? undefined,
    color: "#BFD4FF",
    transparent: true,
    opacity: 0.38,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const moonGlow = new THREE.Sprite(moonGlowMat);
  moonGlow.scale.set(22, 22, 1);
  moonGlow.position.copy(moon.position);
  group.add(moonGlow);

  const sunMat = new THREE.MeshBasicMaterial({ color: "#FFE2AD", fog: false, transparent: true, opacity: 0 });
  const sun = new THREE.Mesh(new THREE.SphereGeometry(3.1, 16, 12), sunMat);
  sun.position.set(24, 27, -42);
  sun.visible = false;
  group.add(sun);
  const sunGlowMat = new THREE.SpriteMaterial({
    map: glowTex ?? undefined,
    color: "#FFD08A",
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const sunGlow = new THREE.Sprite(sunGlowMat);
  sunGlow.scale.set(20, 20, 1);
  sunGlow.position.copy(sun.position);
  group.add(sunGlow);

  // Zwevende eilandjes aan de rand van de wereld.
  const floating: { group: THREE.Group; baseY: number; phase: number }[] = [];
  for (const [fx, fy, fz, fs, phase] of [
    [-24, 7, -17, 1.3, 0.4],
    [25, 10, -7, 1.05, 2.1],
    [20, 5, 21, 0.95, 4.2],
  ] as const) {
    const island = new THREE.Group();
    const rock = new THREE.Mesh(new THREE.ConeGeometry(2.2 * fs, 2.4 * fs, 6), ctx.lam("#1B2029"));
    rock.rotation.x = Math.PI;
    rock.position.y = -0.5 * fs;
    island.add(rock);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.35 * fs, 2.2 * fs, 0.35 * fs, 6), ctx.lam("#273039"));
    island.add(cap);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.34 * fs, 0), ctx.basic("#6EC5D8"));
    crystal.position.set(0.4 * fs, 0.65 * fs, 0.1);
    island.add(crystal);
    island.position.set(fx, fy, fz);
    group.add(island);
    floating.push({ group: island, baseY: fy, phase });
  }

  /* Vuurvliegjes boven de vijver en het plein. */
  const fireflyCount = 38;
  const fireflyBase = new Float32Array(fireflyCount * 3);
  const fireflyPhase = new Float32Array(fireflyCount);
  for (let i = 0; i < fireflyCount; i += 1) {
    if (i < 22) {
      const a = rng() * Math.PI * 2;
      const r = 1.2 + rng() * 3.4;
      fireflyBase[i * 3] = pondPoint.x + Math.cos(a) * r;
      fireflyBase[i * 3 + 2] = pondPoint.z + Math.sin(a) * r * 0.8;
    } else {
      const a = rng() * Math.PI * 2;
      const r = 2 + rng() * 6;
      fireflyBase[i * 3] = Math.cos(a) * r;
      fireflyBase[i * 3 + 2] = 2 + Math.sin(a) * r;
    }
    fireflyBase[i * 3 + 1] = 0.7 + rng() * 1.9;
    fireflyPhase[i] = rng() * Math.PI * 2;
  }
  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute("position", new THREE.BufferAttribute(fireflyBase.slice(), 3));
  const fireflyMat = new THREE.PointsMaterial({
    size: 0.42,
    map: glowTex ?? undefined,
    color: 0xffd27a,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
  const fireflies = new THREE.Points(fireflyGeometry, fireflyMat);
  fireflies.frustumCulled = false;
  group.add(fireflies);

  /* Hover-ring voor locaties. */
  const hoverRingMat = new THREE.MeshBasicMaterial({
    color: palette.lantern_glow,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const hoverRing = new THREE.Mesh(new THREE.RingGeometry(2.45, 2.78, 36), hoverRingMat);
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.position.y = 0.17;
  hoverRing.visible = false;
  group.add(hoverRing);

  const setHover = (locationId: string | null): void => {
    if (!locationId) {
      hoverRing.visible = false;
      return;
    }
    const loc = locationsById.get(locationId);
    if (!loc) {
      hoverRing.visible = false;
      return;
    }
    hoverRing.position.set(loc.position.x, 0.17, loc.position.z);
    hoverRing.visible = true;
  };

  const fireflyPositions = fireflyGeometry.getAttribute("position") as THREE.BufferAttribute;

  const update = (dt: number, elapsed: number, minute: number): void => {
    const sky = computeSky(palette, minute);

    for (const entry of ctx.glowEntries) {
      entry.material.opacity = entry.baseOpacity * (1 - entry.nightWeight + entry.nightWeight * sky.lanternFactor);
    }

    for (const flame of ctx.flames) {
      const f = 0.8 + 0.2 * Math.sin(elapsed * 10 + flame.phase) + 0.08 * Math.sin(elapsed * 23 + flame.phase * 2.1);
      flame.flame.scale.set(0.9 + 0.12 * f, 0.7 + 0.55 * f, 0.9 + 0.12 * f);
      flame.flame.rotation.z = Math.sin(elapsed * 5 + flame.phase) * 0.12;
      flame.spriteMat.opacity = (0.45 + 0.55 * sky.lanternFactor) * (0.72 + 0.28 * f);
      flame.sprite.scale.setScalar(flame.baseScale * (0.88 + 0.18 * f));
    }

    for (const ripple of ctx.ripples) {
      const t = (((elapsed * ripple.speed + ripple.phase) % 1) + 1) % 1;
      const scale = 0.55 + t * ripple.maxScale;
      ripple.mesh.scale.set(scale, scale, 1);
      (ripple.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.28 * (0.45 + 0.55 * sky.nightFactor);
    }

    for (let i = 0; i < fireflyCount; i += 1) {
      const phase = fireflyPhase[i] ?? 0;
      fireflyPositions.setXYZ(
        i,
        (fireflyBase[i * 3] ?? 0) + Math.sin(elapsed * 0.55 + phase) * 0.55,
        (fireflyBase[i * 3 + 1] ?? 1) + Math.sin(elapsed * 0.9 + phase * 1.7) * 0.3,
        (fireflyBase[i * 3 + 2] ?? 0) + Math.cos(elapsed * 0.48 + phase * 1.3) * 0.55,
      );
    }
    fireflyPositions.needsUpdate = true;
    fireflyMat.opacity = 0.12 + 0.72 * sky.nightFactor;

    starMaterial.opacity = sky.starOpacity;
    stars.rotation.y += dt * 0.0028;
    moonMat.opacity = THREE.MathUtils.clamp(sky.nightFactor * 1.15, 0, 1);
    moon.visible = moonMat.opacity > 0.03;
    moonGlowMat.opacity = 0.38 * sky.nightFactor;
    moonGlow.visible = moon.visible;

    sunMat.opacity = sky.dayFactor;
    sun.visible = sky.dayFactor > 0.04;
    sunGlowMat.opacity = 0.3 * sky.dayFactor;
    sunGlow.visible = sun.visible;

    for (const item of floating) {
      item.group.position.y = item.baseY + Math.sin(elapsed * 0.24 + item.phase) * 0.45;
      item.group.rotation.y += dt * 0.035;
    }

    if (hoverRing.visible) {
      const pulse = 1 + 0.035 * Math.sin(elapsed * 3.4);
      hoverRing.scale.set(pulse, pulse, 1);
      hoverRingMat.opacity = 0.55 + 0.22 * Math.sin(elapsed * 3.4);
    }
  };

  const dispose = (): void => {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const mat of materials) {
        const map = (mat as THREE.MeshBasicMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
    });
    glowTex?.dispose();
  };

  return { group, hitTargets, update, setHover, dispose };
}
