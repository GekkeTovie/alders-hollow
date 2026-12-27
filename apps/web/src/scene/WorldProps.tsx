import * as THREE from "three";
import type { TownLocation, TownPalette } from "@alders-hollow/shared";
import { createDitherMaterial, createDitherStandardMaterial } from "./DitherMaterial";
import { INTERIORS_BY_BUILDING } from "../lib/interiorsConfig";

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

export interface WindEntry {
  mesh: THREE.InstancedMesh;
  base: Float32Array;
  sway: number;
}

export interface WorldCtx {
  levels: number;
  palette: TownPalette;
  glowTex: THREE.CanvasTexture | null;
  lamMap: Map<string, THREE.MeshLambertMaterial>;
  stdMap: Map<string, THREE.MeshStandardMaterial>;
  basicMap: Map<string, THREE.MeshBasicMaterial>;
  glowEntries: GlowEntry[];
  flames: FlameEntry[];
  ripples: RippleEntry[];
  windEntries: WindEntry[];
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

export function makeGlowTexture(): THREE.CanvasTexture | null {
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

export function createCtx(palette: TownPalette, levels: number, glowTex: THREE.CanvasTexture | null): WorldCtx {
  const lamMap = new Map<string, THREE.MeshLambertMaterial>();
  const stdMap = new Map<string, THREE.MeshStandardMaterial>();
  const basicMap = new Map<string, THREE.MeshBasicMaterial>();
  const glowEntries: GlowEntry[] = [];
  const flames: FlameEntry[] = [];
  const ripples: RippleEntry[] = [];
  const windEntries: WindEntry[] = [];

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
    windEntries,
    lam(color, extra = {}) {
      const key = stableKey(color, extra);
      const cached = lamMap.get(key);
      if (cached) return cached;
      const material = createDitherMaterial({ color, flatShading: true, ...extra }, { levels, strength: 0.6 });
      lamMap.set(key, material);
      return material;
    },
    std(color, extra = {}, strength = 0.5) {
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
      // Smaller, softer halos: big additive discs washed out walls and windows.
      const softenedScale = scale * 0.82;
      const softenedOpacity = baseOpacity * 0.65;
      const material = new THREE.SpriteMaterial({
        map: glowTex ?? undefined,
        color,
        transparent: true,
        opacity: softenedOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.scale.set(softenedScale, softenedScale, 1);
      sprite.position.set(x, y, z);
      parent.add(sprite);
      glowEntries.push({ material, baseOpacity: softenedOpacity, nightWeight });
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

export function addBox(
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

export function addCyl(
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

export function addCone(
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

export function addIco(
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

export function addDisc(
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

export function addShadow(parent: THREE.Object3D, ctx: WorldCtx, x: number, z: number, sx: number, sz: number, opacity = 0.3): void {
  addDisc(parent, 1, 14, ctx.basic(0x04060a, { transparent: true, opacity, depthWrite: false }), x, 0.04, z, sx, sz);
}

export function addCandle(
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

export function addLantern(
  ctx: WorldCtx,
  parent: THREE.Object3D,
  x: number,
  z: number,
  height = 2.7,
  options: { light?: boolean; lightColor?: string; lightIntensity?: number; baseY?: number } = {},
): void {
  const metal = ctx.lam("#25272E");
  const baseY = options.baseY ?? 0;
  addCyl(parent, 0.16, 0.24, 0.18, 6, metal, x, baseY + 0.09, z);
  addCyl(parent, 0.065, 0.095, height, 6, metal, x, baseY + height / 2, z);
  addCyl(parent, 0.11, 0.075, 0.1, 6, metal, x, baseY + height + 0.02, z);
  addBox(parent, 0.36, 0.06, 0.36, metal, x, baseY + height + 0.1, z);
  addBox(parent, 0.26, 0.3, 0.26, ctx.basic("#FFD489"), x, baseY + height + 0.29, z);
  // Smalle metalen spijlen om het glas.
  for (const dx of [-0.145, 0.145]) {
    for (const dz of [-0.145, 0.145]) {
      addBox(parent, 0.028, 0.32, 0.028, metal, x + dx, baseY + height + 0.29, z + dz);
    }
  }
  addCone(parent, 0.27, 0.2, 4, metal, x, baseY + height + 0.54, z, { ry: Math.PI / 4 });
  addIco(parent, 0.055, 0, ctx.lam("#C8934A"), x, baseY + height + 0.66, z);
  ctx.addGlow(parent, ctx.palette.lantern_glow, 3.0, x, baseY + height + 0.29, z, 0.52, 1);
  if (options.light) {
    const light = new THREE.PointLight(options.lightColor ?? ctx.palette.lantern_glow, options.lightIntensity ?? 16, 9, 2);
    light.position.set(x, baseY + height + 0.28, z);
    parent.add(light);
  }
}

/* ------------------------------- Locaties ------------------------------- */

export type LocationBuilder = (ctx: WorldCtx, loc: TownLocation) => THREE.Group;

export interface ExteriorShellStyle {
  buildingId: "roost" | "atelier" | "terminal" | "archive" | "watchtower" | "bank";
  wall: string;
  trim: string;
  roof: string;
  glow: string;
  roofStyle?: "hip" | "gable" | "flat";
  woodFrame?: boolean;
  chimney?: boolean;
}

/** Buitenschil met room_bounds-maat en een echte deuropening in de zuidgevel. */
export function buildInteriorExterior(ctx: WorldCtx, style: ExteriorShellStyle): THREE.Group {
  const room = INTERIORS_BY_BUILDING[style.buildingId];
  if (!room) throw new Error(`Onbekend interieurgebouw: ${style.buildingId}`);
  const width = room.room_bounds.maxX - room.room_bounds.minX;
  const depth = room.room_bounds.maxZ - room.room_bounds.minZ;
  const wallHeight = room.wall_height ?? 3.2;
  const doorWidth = room.door?.width ?? 1.7;
  const doorHeight = room.door?.height ?? 2.25;
  const southZ = depth / 2;
  const g = new THREE.Group();
  g.name = `exterior:${style.buildingId}`;
  g.userData.exterior = {
    buildingId: style.buildingId,
    width,
    depth,
    door: { x: 0, z: southZ, width: doorWidth, height: doorHeight },
  };

  const wall = ctx.lam(style.wall);
  const trim = ctx.lam(style.trim);
  const roof = ctx.lam(style.roof);
  const glow = ctx.basic(style.glow);
  const floor = ctx.lam("#24262C");
  addShadow(g, ctx, 0, 0.25, width / 2 + 0.8, depth / 2 + 0.8, 0.3);
  addBox(g, width, 0.12, depth, floor, 0, 0.06, 0);
  addBox(g, width, wallHeight, 0.3, wall, 0, wallHeight / 2, -depth / 2);
  addBox(g, 0.3, wallHeight, depth, wall, -width / 2, wallHeight / 2, 0);
  addBox(g, 0.3, wallHeight, depth, wall, width / 2, wallHeight / 2, 0);

  const sideWidth = (width - doorWidth) / 2;
  addBox(g, sideWidth, wallHeight, 0.3, wall, -doorWidth / 2 - sideWidth / 2, wallHeight / 2, southZ);
  addBox(g, sideWidth, wallHeight, 0.3, wall, doorWidth / 2 + sideWidth / 2, wallHeight / 2, southZ);
  const lintelHeight = Math.max(0.1, wallHeight - doorHeight);
  addBox(g, doorWidth, lintelHeight, 0.3, wall, 0, doorHeight + lintelHeight / 2, southZ);
  for (const side of [-1, 1]) {
    addBox(g, 0.14, doorHeight + 0.06, 0.42, trim, side * (doorWidth / 2 + 0.07), doorHeight / 2, southZ + 0.04);
  }
  addBox(g, doorWidth + 0.28, 0.14, 0.42, trim, 0, doorHeight + 0.04, southZ + 0.04);
  addBox(g, doorWidth + 0.5, 0.12, 0.85, trim, 0, 0.08, southZ + 0.35);

  if (style.woodFrame) {
    for (const x of [-width / 2, width / 2]) {
      for (const z of [-depth / 2, depth / 2]) addBox(g, 0.2, wallHeight + 0.12, 0.2, trim, x, wallHeight / 2, z);
    }
    for (const z of [-depth / 2 - 0.02, depth / 2 + 0.02]) {
      addBox(g, width + 0.12, 0.18, 0.16, trim, 0, wallHeight - 0.12, z);
      addBox(g, width + 0.12, 0.15, 0.16, trim, 0, 1.45, z);
    }
  }

  for (const side of [-1, 1]) {
    const wx = side * width * 0.29;
    addBox(g, 1.32, 1.06, 0.14, trim, wx, 1.85, southZ + 0.12);
    addBox(g, 1.06, 0.8, 0.08, glow, wx, 1.85, southZ + 0.22);
    addBox(g, 0.07, 0.84, 0.1, trim, wx, 1.85, southZ + 0.27);
    addBox(g, 1.1, 0.07, 0.1, trim, wx, 1.85, southZ + 0.27);
    ctx.addGlow(g, style.glow, 2.3, wx, 1.85, southZ + 0.36, 0.38, 1);
  }

  const roofStyle = style.roofStyle ?? "hip";
  if (roofStyle === "flat") {
    addBox(g, width + 0.5, 0.25, depth + 0.5, roof, 0, wallHeight + 0.13, 0);
  } else if (roofStyle === "gable") {
    for (const side of [-1, 1]) {
      addBox(g, width + 0.65, 0.18, depth * 0.64, roof, 0, wallHeight + 0.68, side * depth * 0.23, { rx: side * 0.55 });
    }
    addBox(g, width + 0.75, 0.18, 0.2, trim, 0, wallHeight + 1.35, 0);
  } else {
    addCone(g, Math.max(width, depth) * 0.72, 1.85, 4, roof, 0, wallHeight + 0.95, 0, { ry: Math.PI / 4 });
  }

  if (style.chimney) {
    const cx = width * 0.28;
    const cz = -depth * 0.18;
    addBox(g, 0.58, 1.25, 0.58, trim, cx, wallHeight + 1.05, cz);
    addBox(g, 0.72, 0.14, 0.72, roof, cx, wallHeight + 1.72, cz);
    ctx.addGlow(g, style.glow, 1.15, cx, wallHeight + 1.95, cz, 0.08, 0);
  }
  return g;
}

const buildRoost: LocationBuilder = (ctx) =>
  buildInteriorExterior(ctx, {
    buildingId: "roost",
    wall: "#4B4D53",
    trim: "#5F6168",
    roof: "#2C2E43",
    glow: "#FFC66B",
    roofStyle: "hip",
    chimney: true,
  });

const buildAtelier: LocationBuilder = (ctx) =>
  buildInteriorExterior(ctx, {
    buildingId: "atelier",
    wall: "#887966",
    trim: "#4C3528",
    roof: "#353640",
    glow: "#7FD6C0",
    roofStyle: "gable",
    woodFrame: true,
    chimney: true,
  });

const buildTerminal: LocationBuilder = (ctx) =>
  buildInteriorExterior(ctx, {
    buildingId: "terminal",
    wall: "#3B3C46",
    trim: "#24262C",
    roof: "#2A2B34",
    glow: "#5CE28D",
    roofStyle: "flat",
  });

const buildBank: LocationBuilder = (ctx) =>
  buildInteriorExterior(ctx, {
    buildingId: "bank",
    wall: "#4A4F58",
    trim: "#B98A45",
    roof: "#2A2E38",
    glow: "#FFD27A",
    roofStyle: "hip",
    woodFrame: false,
    chimney: false,
  });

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
  ctx.windEntries.push(
    { mesh: reeds, base: Float32Array.from(reeds.instanceMatrix.array as Float32Array), sway: 0.045 },
    { mesh: cattails, base: Float32Array.from(cattails.instanceMatrix.array as Float32Array), sway: 0.06 },
  );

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

  water.userData.baseY = 0.14;
  g.scale.setScalar(2.5);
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

const buildBountyBoard: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const wood = ctx.lam("#6B4A2F");
  const woodDark = ctx.lam("#3E2A1C");
  const cork = ctx.lam("#B58A58");
  // Twee staanders en een groot kurken bord met een klein dak.
  addBox(g, 0.2, 2.35, 0.2, woodDark, -1.42, 1.18, 0);
  addBox(g, 0.2, 2.35, 0.2, woodDark, 1.42, 1.18, 0);
  addBox(g, 3.05, 1.82, 0.2, woodDark, 0, 1.6, 0);
  addBox(g, 2.72, 1.5, 0.08, cork, 0, 1.6, 0.13);
  addBox(g, 3.35, 0.16, 0.62, wood, 0, 2.62, 0.03, { rx: 0.08 });
  addBox(g, 0.3, 0.1, 0.46, woodDark, -1.42, 2.5, 0.03);
  addBox(g, 0.3, 0.1, 0.46, woodDark, 1.42, 2.5, 0.03);
  // De kaarten komen dynamisch uit de API/WS in deze groep.
  const cards = new THREE.Group();
  cards.name = "bounty-board-cards";
  cards.position.set(0, 1.6, 0.19);
  g.add(cards);
  return g;
};

export const BUILDERS: Record<string, LocationBuilder> = {
  bounty_board_with_pinned_cards: buildBountyBoard,
  small_stone_tower_with_warm_window: buildRoost,
  timber_workshop_with_easel: buildAtelier,
  retro_crt_booth_with_green_glow: buildTerminal,
  stone_bank_with_brass_vault_door: buildBank,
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

/**
 * De waypoints uit town-layout.json zijn loop- en sta-plekken. De gebouwen
 * staan daarom iets naar achteren (-z), zodat Alder bij aankomst vóór de deur
 * of het altaar staat en niet in de prop verdwijnt.
 */
export const PROP_OFFSET_Z: Record<string, number> = {
  bounty_board_with_pinned_cards: -1.0,
  small_stone_tower_with_warm_window: -5.85,
  timber_workshop_with_easel: -5.85,
  retro_crt_booth_with_green_glow: -5.85,
  stone_bank_with_brass_vault_door: -5.85,
  stone_shrine_with_candles: -3.5,
  brass_payphone_booth: -2.0,
  upright_piano_and_mini_synth: -2.4,
  reflective_dark_pond_with_reeds: -4.4,
  wooden_railing_at_world_edge: -1.5,
  micro_museum_and_newsstand: -2.8,
  night_market_stall_with_canopy: -2.6,
  old_stone_pond_bridge: 0,
  vegetable_garden_beds_basket: -2.8,
  archive_bookshelf_cabinet: -5.85,
  wooden_watchtower: -5.35,
  dark_grove_gate: -2.2,
  stone_forge_with_warm_chimney: -5.85,
};
