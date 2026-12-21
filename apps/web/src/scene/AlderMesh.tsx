import * as THREE from "three";
import type { CharacterCore, NowResponse } from "@alders-hollow/shared";
import { createDitherMaterial, createDitherStandardMaterial } from "./DitherMaterial";
import {
  ALDER_HOP_SEC,
  ALDER_SLEEP_TRANSITION_SEC,
  ALDER_WAVE_SEC,
  createAlderGlbController,
  createAlderHandProps,
  initialAlderEventState,
  resolveAlderHeldProp,
  resolveAlderPlayVariant,
  resolveAlderPropPose,
  stepAlderEvents,
  type AlderPlayVariant,
  type AlderPropPose,
} from "./AlderGlb";

/** Stoelhoogte waarop Alder gaat zitten (meters). */
export const ALDER_CHAIR_SEAT_HEIGHT = 0.42;

export interface AlderRig {
  group: THREE.Group;
  update(now: NowResponse, dt: number, elapsed: number, yawHint?: number): void;
  dispose(): void;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * clamp(t, 0, 1);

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
  grad.addColorStop(0, `rgba(${r},${g},${b},0.85)`);
  grad.addColorStop(0.35, `rgba(${r},${g},${b},0.4)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSoftShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,0.62)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.28)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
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
        ctx.strokeStyle = dark;
        ctx.globalAlpha = 0.35 + shade * 0.2;
        ctx.lineWidth = Math.max(1.5, size / 380);
        ctx.beginPath();
        ctx.moveTo(x + jitter, y);
        ctx.quadraticCurveTo(x + jitter, y + h * 0.72, x + jitter + w * 0.5, y + h * 0.92);
        ctx.quadraticCurveTo(x + jitter + w, y + h * 0.72, x + jitter + w, y);
        ctx.stroke();
        ctx.strokeStyle = light;
        ctx.globalAlpha = 0.22 + shade * 0.16;
        ctx.lineWidth = Math.max(1, size / 620);
        ctx.beginPath();
        ctx.moveTo(x + jitter + 2, y + 2);
        ctx.quadraticCurveTo(x + jitter + 2, y + h * 0.58, x + jitter + w * 0.5, y + h * 0.78);
        ctx.stroke();
        ctx.globalAlpha = 0.12;
        ctx.beginPath();
        ctx.moveTo(x + jitter + w * 0.5, y);
        ctx.lineTo(x + jitter + w * 0.5, y + h * 0.7);
        ctx.stroke();
      }
    }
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
        ctx.globalAlpha = 0.12 + rand() * 0.1;
        ctx.beginPath();
        ctx.ellipse(x + w * 0.5, y + h * 0.42, w * 0.44, h * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = dark;
        ctx.globalAlpha = 0.22;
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
    for (let i = 0; i < 12000; i++) {
      ctx.globalAlpha = 0.05 + rand() * 0.07;
      ctx.fillStyle = rand() > 0.5 ? light : dark;
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
    }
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

/* ---------------------------- Interactie-poses ---------------------------- */

export type AlderGesture = "none" | "stir" | "write" | "read" | "play" | "offer" | "market" | "lean" | "lookup";

const ACTION_GESTURE: Record<string, AlderGesture> = {
  stir_cauldron: "stir", mix_flasks: "stir", mix_ink: "stir", patch_synth: "stir", tune_strings: "stir",
  clean_brushes: "stir", water_herbs: "stir",
  write_mini_code: "write", write_tiny_script: "write", draw_in_atelier: "write", draw_blueprint: "write",
  sketch_floor_plan: "write", write_note: "write", copy_passage: "write", clip_notes: "write",
  sketch_arch: "write", sketch_sky_chart: "write", run_floppy: "write", organize_floppies: "write",
  read_table: "read", read_archive: "read", read_aloud_softly: "read", read_compass: "read",
  browse_shelf: "read", browse_parchment: "read", read_newsstand: "read", read_article: "read",
  browse_magazines: "read", sort_shelf: "read", sort_cart: "read", sort_zines: "read",
  browse_records: "read", study_old_notes: "read", study_patterns: "read", study_symbols: "read",
  inspect_notes: "read", inspect_flasks: "read", inspect_fossils: "read", inspect_shrine: "read",
  check_signal: "read", read_screen: "read", read_old_mail: "read", check_dial_tone: "read",
  inspect_pinboard: "read", browse_notice_board: "read", study_star_chart: "read",
  check_acoustic_panel: "read", check_lantern: "read", polish_monocle: "read",
  polish_display_glass: "read", examine_crystals: "read",
  play_piano: "play", tune_piano: "play", hum_with_synth: "play", tap_rhythm: "play", write_lullaby: "play",
  listen_owls: "play", listen_roof_rain: "play", listen_reeds: "play", listen_under_bridge: "play",
  listen_to_monitors: "play", listen_static: "play", listen_newsstand_radio: "play", listen_wind_vane: "play",
  light_candle: "offer", reply_to_offering: "offer", tidy_altar: "offer", leave_voice_note: "offer",
  use_payphone: "offer", drop_pebble: "offer", skip_stones: "offer", collect_leaf: "offer", touch_bark: "offer",
  fold_cloth: "market", arrange_basket: "market", browse_stall: "market", count_lanterns: "market",
  taste_spice: "market", haggle_with_echo: "market", watch_lamps: "market", eat_snack: "market",
  pick_beans: "market", tend_garden: "market", smell_soil: "market", sip_tea: "market", tidy_nest: "market",
  straighten_rug: "market", count_distant_lights: "market", count_roofs: "market",
  count_bridge_stones: "market", spin_globe: "market", open_chest: "market", roll_charts: "market",
  pick_postcard: "market",
  lean_on_railing: "lean", trail_hand_on_rail: "lean", watch_water: "lean", watch_reflections: "lean",
  observe_edge: "lean", watch_horizon: "lean", stare_at_pond: "lean", observe_ripples: "lean",
  descend_slowly: "lean", map_landmarks: "lean",
  observe_sky: "lookup", map_stars: "lookup", look_through_telescope: "lookup",
  chase_marginalia: "lookup", follow_fireflies: "lookup", explore_grove: "lookup",
};

const LOCATION_GESTURE: Record<string, AlderGesture> = {
  atelier: "stir", archive: "read", sound_corner: "play", shrine: "offer",
  night_market: "market", kitchen_garden: "market", terminal: "write",
  terminal_cafe: "write", ruins_archive: "read", ruins: "read", pendulum_chamber: "read",
  watchtower: "read", roost: "read", museum_newsstand: "read",
};

const SIT_ACTIONS = new Set([
  "sit_on_stool", "sit_at_desk", "sit_at_piano", "sit_at_terminal", "sit_and_listen",
  "sit_in_silence", "sit_between_roots", "rest_in_armchair", "rest_in_nest", "rest_at_roost",
]);
const REST_ACTIONS = new Set(["rest_in_armchair", "rest_in_nest", "rest_at_roost"]);

export function resolveAlderGesture(action: string | null | undefined, location?: string | null): AlderGesture {
  if (!action) return "none";
  if (SIT_ACTIONS.has(action) || REST_ACTIONS.has(action)) return "none";
  return ACTION_GESTURE[action] ?? (location ? LOCATION_GESTURE[location] ?? "none" : "none");
}

/**
 * Procedurele alchemie-uil Alder, verfijnde versie:
 * compacte ronde uil met 1024px-veer/hoed/leer-texturen, te grote scheve puntmuts
 * met passende band, schone oogbollen (glad oogwit, iris, pupil en catchlight)
 * met kapvormige oogleden die om het oogcentrum klappen, korte gevederde benen
 * met poten die aan het lijf vastzitten, zichtbare buik, leren schoudertas en
 * stemming- en interactie-animaties op basis van NowResponse.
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
  // Gezichtsveerpatroon hoort op de gezichtsschijf, niet op de oogbol.
  const discTex = keep(makeFeatherTexture(creamHex, mixHex(creamHex, "#FFF8EC", 0.6), mixHex(creamHex, "#9E7F58", 0.5), 18, 18));

  const lam = (color: THREE.ColorRepresentation, extra: THREE.MeshLambertMaterialParameters = {}) => {
    const params = { ...extra };
    if (params.map === undefined) delete params.map;
    return createDitherMaterial({ color, flatShading: false, ...params }, { levels, strength: 0.9 });
  };

  const softShadowTex = makeSoftShadowTexture();
  const mats = {
    // De textuur bevat al de palettekleur; materiaalkleur wit voorkomt dubbel vermenigvuldigen.
    primary: lam(primaryTex ? "#ffffff" : primary, { map: primaryTex ?? undefined }),
    primaryDark: lam(primaryDarkTex ? "#ffffff" : mixHex(primary, "#1B1512", 0.3), { map: primaryDarkTex ?? undefined }),
    belly: lam(bellyTex ? "#ffffff" : creamHex, { map: bellyTex ?? undefined }),
    disc: lam(discTex ? "#ffffff" : creamHex, { map: discTex ?? undefined }),
    accent: lam(accent),
    eyelid: lam(mixHex(primary, creamHex, 0.3)),
    hat: lam(hatTex ? "#ffffff" : hatColor, { map: hatTex ?? undefined, side: THREE.DoubleSide }),
    hatBand: lam(new THREE.Color(accent).lerp(new THREE.Color("#6B4A24"), 0.3)),
    leather: lam(leatherTex ? "#ffffff" : leatherBase, { map: leatherTex ?? undefined }),
    leatherDark: lam(leatherDarkTex ? "#ffffff" : leatherDarkBase, { map: leatherDarkTex ?? undefined }),
    // Glad, zonder textuur: het oogwit mag geen veerpatroon hebben.
    eyeWhite: createDitherMaterial(
      { color: "#F7E9CD", emissive: new THREE.Color("#3B2F22"), emissiveIntensity: 0.35, flatShading: false },
      { levels, strength: 0.3 },
    ),
    iris: lam(mixHex(accent, "#B8792E", 0.4), {
      emissive: new THREE.Color(mixHex(accent, "#7A4A1E", 0.4)),
      emissiveIntensity: 0.22,
    }),
    pupil: new THREE.MeshBasicMaterial({ color: 0x17110c }),
    eyeGlint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    beak: lam(new THREE.Color(accent).lerp(new THREE.Color("#E7A94F"), 0.45)),
    beakLower: lam(mixHex(accent, "#8A5A24", 0.3)),
    brass: createDitherStandardMaterial(
      {
        color: mixHex(accent, "#B0793A", 0.55),
        emissive: monocleColor,
        emissiveIntensity: 0.55,
        metalness: 0.7,
        roughness: 0.32,
        flatShading: false,
      },
      { levels, strength: 0.5 },
    ),
    brassDark: lam(mixHex(accent, "#3A2716", 0.55)),
    gold: createDitherStandardMaterial(
      {
        color: mixHex(accent, "#E2B25A", 0.5),
        emissive: monocleColor,
        emissiveIntensity: 0.28,
        metalness: 0.45,
        roughness: 0.4,
        flatShading: false,
      },
      { levels, strength: 0.5 },
    ),
    glass: new THREE.MeshBasicMaterial({
      color: monocleColor,
      transparent: true,
      opacity: 0.07,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
    shadow: new THREE.MeshBasicMaterial({
      color: 0x04060a,
      ...(softShadowTex ? { map: softShadowTex } : {}),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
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

  /* -------------------------------- Lijf -------------------------------- */
  const BODY_Y = 1.05;
  const bodyGroup = new THREE.Group();
  bodyGroup.name = "alder-body";
  bodyGroup.position.y = BODY_Y;
  root.add(bodyGroup);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.68, 40, 28), mats.primary);
  body.scale.set(1.0, 1.08, 0.9);
  bodyGroup.add(body);

  // Buik: steekt voor de borst uit zodat het lichte verenvel zichtbaar is.
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 22), mats.belly);
  belly.scale.set(0.86, 0.96, 0.36);
  belly.position.set(0, -0.12, 0.455);
  bodyGroup.add(belly);

  /* --------------------------- Benen en voeten --------------------------- */
  const HIP_Y = 0.4;
  const LEG_LENGTH = 0.4;
  const toeGeom = new THREE.ConeGeometry(0.042, 0.21, 8);
  toeGeom.rotateX(Math.PI / 2);
  const clawGeom = new THREE.ConeGeometry(0.02, 0.075, 6);
  clawGeom.rotateX(Math.PI / 2);
  const tarsusGeom = new THREE.CylinderGeometry(0.032, 0.04, 0.18, 10);
  const thighGeom = new THREE.SphereGeometry(0.135, 18, 14);
  const cuffGeom = new THREE.SphereGeometry(0.085, 14, 10);

  type LegRig = { leg: THREE.Group; foot: THREE.Group };
  const makeLeg = (side: number): LegRig => {
    const label = side < 0 ? "L" : "R";
    const leg = new THREE.Group();
    leg.name = `alder-leg-${label}`;
    leg.position.set(side * 0.26, HIP_Y - BODY_Y, 0.02);

    // Gevederde dij die in het lijf zit en tot onder het lijf zichtbaar is.
    const thigh = new THREE.Mesh(thighGeom, mats.primary);
    thigh.scale.set(1.05, 1.3, 1.1);
    thigh.position.set(0, -0.09, 0.01);
    leg.add(thigh);

    const cuff = new THREE.Mesh(cuffGeom, mats.primaryDark);
    cuff.scale.set(1, 0.78, 1);
    cuff.position.set(0, -0.2, 0.02);
    leg.add(cuff);

    // Geschubde loopbeen.
    const tarsus = new THREE.Mesh(tarsusGeom, mats.accent);
    tarsus.position.set(0, -0.3, 0.025);
    leg.add(tarsus);

    const foot = new THREE.Group();
    foot.name = `alder-foot-${label}`;
    foot.position.set(0, -LEG_LENGTH + 0.008, 0.03);
    for (const offset of [-0.075, 0, 0.075]) {
      const toe = new THREE.Mesh(toeGeom, mats.accent);
      toe.position.set(offset, 0.045, 0.1);
      toe.rotation.y = offset * 2.6;
      foot.add(toe);
      const claw = new THREE.Mesh(clawGeom, mats.leatherDark);
      claw.position.set(offset * 1.32, 0.04, 0.22);
      claw.rotation.y = offset * 2.6;
      foot.add(claw);
    }
    const backToe = new THREE.Mesh(toeGeom, mats.accent);
    backToe.position.set(0, 0.045, -0.075);
    backToe.rotation.y = Math.PI;
    backToe.scale.setScalar(0.68);
    foot.add(backToe);
    leg.add(foot);
    return { leg, foot };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  bodyGroup.add(legL.leg, legR.leg);

  /* ------------------------------- Vleugels ------------------------------- */
  const wingGeometry = new THREE.SphereGeometry(0.27, 24, 18);
  const wingFeatherGeometry = new THREE.SphereGeometry(0.075, 12, 10);
  const makeWing = (side: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.name = side < 0 ? "alder-wing-L" : "alder-wing-R";
    pivot.position.set(side * 0.62, 0.22, 0.16);
    const wing = new THREE.Mesh(wingGeometry, mats.primaryDark);
    wing.scale.set(0.5, 1.5, 0.88);
    wing.position.set(side * 0.04, -0.36, 0);
    pivot.add(wing);
    for (let i = -1; i <= 1; i++) {
      const feather = new THREE.Mesh(wingFeatherGeometry, mats.primaryDark);
      feather.position.set(side * 0.04 + i * 0.055, -0.68 - Math.abs(i) * 0.045, 0.02 + i * 0.035);
      feather.scale.set(0.56, 1.9, 0.78);
      feather.rotation.z = side * i * 0.16;
      pivot.add(feather);
    }
    return pivot;
  };
  const wingL = makeWing(-1);
  const wingR = makeWing(1);
  bodyGroup.add(wingL, wingR);

  /* -------------------------------- Staart ------------------------------- */
  const tail = new THREE.Group();
  tail.name = "alder-tail";
  tail.position.set(0, -0.2, -0.44);
  const tailFeatherGeom = new THREE.ConeGeometry(0.115, 0.5, 10);
  tailFeatherGeom.translate(0, 0.25, 0);
  for (const spread of [-0.32, 0, 0.32]) {
    const feather = new THREE.Mesh(tailFeatherGeom, mats.primaryDark);
    feather.position.set(spread * 0.42, 0, 0);
    feather.rotation.set(-1.85, 0, spread);
    tail.add(feather);
  }
  bodyGroup.add(tail);

  /* ------------------------ Leren schoudertas + riem ---------------------- */
  const satchel = new THREE.Group();
  satchel.name = "alder-satchel";
  satchel.position.set(-0.58, -0.24, 0.18);
  satchel.rotation.set(0.08, 0.32, 0.14);
  const satchelBody = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.4, 0.2), mats.leather);
  satchel.add(satchelBody);
  const satchelFlap = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.22), mats.leatherDark);
  satchelFlap.position.set(0, 0.12, 0.01);
  satchel.add(satchelFlap);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.03), mats.gold);
  buckle.position.set(0, 0.08, 0.115);
  satchel.add(buckle);
  bodyGroup.add(satchel);

  // Riem over de borst van rechterschouder naar de tas op de linkerheup, op het bolloppervlak.
  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.38, 0.5, 0.08),
    new THREE.Vector3(0.34, 0.4, 0.42),
    new THREE.Vector3(0.08, 0.24, 0.62),
    new THREE.Vector3(-0.2, 0.0, 0.63),
    new THREE.Vector3(-0.42, -0.14, 0.5),
    new THREE.Vector3(-0.56, -0.16, 0.3),
  ]);
  const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 36, 0.032, 8, false), mats.leatherDark);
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

  /* ------------------------------- Ogen --------------------------------- */
  const EYE_X = 0.2;
  const EYE_Y = 0.1;
  const EYE_Z = 0.5;
  const EYE_R = 0.14;
  const LID_UPPER_R = 0.162;
  const LID_LOWER_R = 0.16;

  // Gezichtsschijf met veerpatroon, achter de ogen (nooit door de oogbol heen).
  const discGeom = new THREE.SphereGeometry(0.27, 28, 20);
  // Oogbol: glad, effen roomkleur; geen veerpatroon en geen overlappende schijf.
  const eyeWhiteGeom = new THREE.SphereGeometry(EYE_R, 30, 22);
  // Iris en pupil zijn kappen met een iets grotere straal dan de oogbol, zodat
  // ze strak op de oogbol liggen zonder z-fighting.
  const irisGeom = new THREE.SphereGeometry(0.143, 26, 16, 0, Math.PI * 2, 0, 0.56);
  const pupilGeom = new THREE.SphereGeometry(0.146, 22, 14, 0, Math.PI * 2, 0, 0.33);
  const glintGeom = new THREE.SphereGeometry(0.014, 10, 8);
  const glintSmallGeom = new THREE.SphereGeometry(0.007, 8, 6);
  // Oogleden: kappen rond hetzelfde oogcentrum met een straal groter dan de
  // iris/pupil (0.162 tegen 0.146), zodat ze nooit door het oog snijden.
  const upperLidGeom = new THREE.SphereGeometry(LID_UPPER_R, 32, 16, 0, Math.PI * 2, 0, 1.15);
  const lowerLidGeom = new THREE.SphereGeometry(LID_LOWER_R, 28, 12, 0, Math.PI * 2, Math.PI - 0.78, 0.78);

  const UPPER_LID_OPEN = -0.15;
  const UPPER_LID_CLOSED = Math.PI / 2;
  const LOWER_LID_OPEN = 0.22;
  const LOWER_LID_CLOSED = -Math.PI / 2;

  type EyeRig = {
    group: THREE.Group;
    lids: THREE.Group;
    upperLid: THREE.Mesh;
    lowerLid: THREE.Mesh;
    glint: THREE.Mesh;
  };

  const makeEye = (side: number): EyeRig => {
    const label = side < 0 ? "L" : "R";
    const disc = new THREE.Mesh(discGeom, mats.disc);
    disc.name = `alder-face-disc-${label}`;
    disc.scale.set(0.95, 0.92, 0.22);
    disc.position.set(side * EYE_X, 0.07, 0.46);
    headGroup.add(disc);

    const eyeGroup = new THREE.Group();
    eyeGroup.name = `alder-eye-${label}`;
    eyeGroup.position.set(side * EYE_X, EYE_Y, EYE_Z);
    eyeGroup.rotation.y = side * 0.05;

    const white = new THREE.Mesh(eyeWhiteGeom, mats.eyeWhite);
    white.name = `alder-eye-white-${label}`;
    eyeGroup.add(white);

    const iris = new THREE.Mesh(irisGeom, mats.iris);
    iris.name = `alder-iris-${label}`;
    iris.rotation.x = Math.PI / 2;
    eyeGroup.add(iris);
    const pupil = new THREE.Mesh(pupilGeom, mats.pupil);
    pupil.name = `alder-pupil-${label}`;
    pupil.rotation.x = Math.PI / 2;
    eyeGroup.add(pupil);
    const glint = new THREE.Mesh(glintGeom, mats.eyeGlint);
    glint.name = `alder-glint-${label}`;
    glint.position.set(0.03, 0.032, 0.143);
    eyeGroup.add(glint);
    const glintSmall = new THREE.Mesh(glintSmallGeom, mats.eyeGlint);
    glintSmall.position.set(-0.028, -0.03, 0.142);
    eyeGroup.add(glintSmall);

    const lids = new THREE.Group();
    lids.name = `alder-lids-${label}`;
    lids.position.set(side * EYE_X, EYE_Y, EYE_Z);
    const upperLid = new THREE.Mesh(upperLidGeom, mats.eyelid);
    upperLid.name = `alder-upper-lid-${label}`;
    upperLid.rotation.x = UPPER_LID_OPEN;
    lids.add(upperLid);
    const lowerLid = new THREE.Mesh(lowerLidGeom, mats.eyelid);
    lowerLid.name = `alder-lower-lid-${label}`;
    lowerLid.rotation.x = LOWER_LID_OPEN;
    lids.add(lowerLid);

    headGroup.add(eyeGroup, lids);
    return { group: eyeGroup, lids, upperLid, lowerLid, glint };
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  /* ------------------------------- Snavel -------------------------------- */
  const beakGroup = new THREE.Group();
  beakGroup.name = "alder-beak";
  beakGroup.position.set(0, -0.03, 0.53);
  headGroup.add(beakGroup);

  const upperBeakGeom = new THREE.ConeGeometry(0.105, 0.28, 12);
  upperBeakGeom.rotateX(Math.PI / 2);
  const upperBeak = new THREE.Mesh(upperBeakGeom, mats.beak);
  upperBeak.scale.set(1, 0.88, 1);
  upperBeak.position.set(0, 0.0, 0.07);
  upperBeak.rotation.x = 0.22;
  beakGroup.add(upperBeak);
  const beakRoot = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), mats.beak);
  beakRoot.scale.set(1, 0.85, 0.55);
  beakRoot.position.set(0, 0.0, 0.02);
  beakGroup.add(beakRoot);

  const lowerBeakPivot = new THREE.Group();
  lowerBeakPivot.name = "alder-beak-lower";
  lowerBeakPivot.position.set(0, -0.065, -0.02);
  const lowerBeakGeom = new THREE.ConeGeometry(0.078, 0.19, 10);
  lowerBeakGeom.rotateX(Math.PI / 2);
  const lowerBeak = new THREE.Mesh(lowerBeakGeom, mats.beakLower);
  lowerBeak.position.set(0, -0.005, 0.075);
  lowerBeak.rotation.x = 0.12;
  lowerBeakPivot.add(lowerBeak);
  beakGroup.add(lowerBeakPivot);

  /* ------------------------------ Oorpluimen ----------------------------- */
  const makeTuft = (side: number): THREE.Group => {
    const tuft = new THREE.Group();
    tuft.name = side < 0 ? "alder-tuft-L" : "alder-tuft-R";
    tuft.position.set(side * 0.45, 0.13, -0.07);
    const main = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 10), mats.primary);
    main.position.y = 0.15;
    tuft.add(main);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.15, 10), mats.accent);
    tip.position.y = 0.34;
    tuft.add(tip);
    headGroup.add(tuft);
    return tuft;
  };
  const tuftL = makeTuft(-1);
  const tuftR = makeTuft(1);

  /* --------------------------- Puntmuts (scheef) -------------------------- */
  const hatGroup = new THREE.Group();
  hatGroup.name = "alder-hat";
  hatGroup.position.set(0, 0.46, -0.01);
  hatGroup.rotation.set(0.05, 0.03, -0.21);
  headGroup.add(hatGroup);

  // Brim met een gat voor het hoofd (zodat de kop niet door de rand snijdt).
  const brimProfile = [
    new THREE.Vector2(0.43, 0.03),
    new THREE.Vector2(0.62, 0.022),
    new THREE.Vector2(0.86, 0.006),
    new THREE.Vector2(0.86, -0.022),
    new THREE.Vector2(0.62, -0.014),
    new THREE.Vector2(0.43, -0.02),
    new THREE.Vector2(0.43, 0.03),
  ];
  const brim = new THREE.Mesh(new THREE.LatheGeometry(brimProfile, 40), mats.hat);
  brim.name = "alder-hat-brim";
  hatGroup.add(brim);

  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.47, 1.1, 32), mats.hat);
  crown.name = "alder-hat-crown";
  crown.position.y = 0.58;
  hatGroup.add(crown);

  // Band sluit precies op de kegel aan (kegelstraal op h=0.135..0.285 is 0.412..0.348).
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.395, 0.46, 0.15, 32), mats.hatBand);
  hatBand.position.y = 0.21;
  hatGroup.add(hatBand);
  const hatBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.15, 0.05), mats.gold);
  hatBuckle.position.set(0, 0.21, 0.445);
  hatGroup.add(hatBuckle);

  const bentTip = new THREE.Group();
  bentTip.name = "alder-hat-tip";
  bentTip.position.set(0, 1.1, 0);
  bentTip.rotation.z = -0.72;
  const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.6, 24), mats.hat);
  tipCone.position.y = 0.2;
  bentTip.add(tipCone);
  const hatStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), mats.gold);
  hatStar.position.set(0, 0.54, 0.02);
  bentTip.add(hatStar);
  hatGroup.add(bentTip);

  const charmPivot = new THREE.Group();
  charmPivot.position.set(-0.62, 0.0, 0.24);
  const charmString = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), mats.brassDark);
  charmString.position.y = -0.06;
  charmPivot.add(charmString);
  const charm = new THREE.Mesh(new THREE.OctahedronGeometry(0.062, 0), mats.gold);
  charm.position.y = -0.14;
  charmPivot.add(charm);
  hatGroup.add(charmPivot);

  /* ------------------------ Koperen monocle + ketting ---------------------- */
  const monocle = new THREE.Group();
  monocle.name = "alder-monocle";
  monocle.position.set(EYE_X, EYE_Y, 0.585);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 10, 36), mats.brass);
  ring.position.z = 0.0;
  monocle.add(ring);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.16, 32), mats.glass);
  lens.position.z = -0.005;
  monocle.add(lens);

  const glowTexture = makeGlowTexture(monocleColor);
  const glowMaterial = new THREE.SpriteMaterial({
    map: glowTexture,
    color: monocleColor,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const monocleGlow = new THREE.Sprite(glowMaterial);
  monocleGlow.name = "alder-monocle-glow";
  monocleGlow.scale.set(0.46, 0.46, 1);
  monocleGlow.position.set(0, 0, 0.03);
  monocle.add(monocleGlow);
  headGroup.add(monocle);

  const chainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.08, -0.15, 0.0),
    new THREE.Vector3(0.15, -0.3, -0.01),
    new THREE.Vector3(0.07, -0.46, 0.0),
    new THREE.Vector3(-0.12, -0.52, 0.02),
  ]);
  const monocleChain = new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 20, 0.007, 6, false), mats.brassDark);
  monocleChain.name = "alder-monocle-chain";
  monocle.add(monocleChain);

  /* -------------------------- GLB-rig (met terugval) ------------------------- */
  // De procedurele uil hieronder blijft de terugval; zodra de GLB laadt, verbergt
  // hij de procedurele onderdelen (behalve de schaduw) en speelt hij de clips.
  const glb = createAlderGlbController(root, {
    onReady: () => {
      for (const child of root.children) {
        if (child === glb.group) continue;
        if (child.name === "alder-shadow") continue;
        child.visible = false;
      }
    },
  });

  /* ---------------------------- Animatietoestand ---------------------------- */
  const currentPos = new THREE.Vector3(0, 0, -12);
  const targetPos = new THREE.Vector3(0, 0, -12);
  let facing = 0;
  let walkBlend = 0;
  let eyeClose = 0;
  let initialized = false;
  let prevSleeping: boolean | null = null;
  let eventState = initialAlderEventState();

  // Klein boek/papier, lepel en flesje voor de procedurele terugval. Zodra de GLB
  // laadt, verbergt onReady dit groepje net als de rest van de procedurele uil.
  const handProps = createAlderHandProps();
  handProps.group.position.set(0.42, 1.28, 0.55);
  handProps.group.scale.setScalar(0.72);
  root.add(handProps.group);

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
        if (blinkIndex > 0 && blinkIndex % 3 === 0) secondBlinkPending = true;
      }
    }
    let slow = 0;
    if (slouch > 0.55) {
      const slot = blinkTimer % 2.4;
      const d = slouch > 0.85 ? 0.4 : 0.3;
      if (slot < d) slow = slot < d * 0.4 ? slot / (d * 0.4) : slot < d * 0.65 ? 1 : 1 - (slot - d * 0.65) / (d * 0.35);
    }
    return Math.max(envelope, slow);
  };

  // Huidige, zacht gedempte posewaarden.
  const cur = {
    bodyDrop: 0,
    bodyPitch: 0,
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    gazeX: 0,
    gazeY: 0,
    wLx: 0,
    wLy: 0,
    wLz: -0.12,
    wRx: 0,
    wRy: 0,
    wRz: 0.12,
    sitLeg: 0,
    sitLift: 0,
    sleepMix: 0,
    squint: 0,
    wink: 0,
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
    if (prevSleeping === null) {
      prevSleeping = sleeping;
      cur.sleepMix = sleeping ? 1 : 0;
    } else if (sleeping !== prevSleeping) {
      prevSleeping = sleeping;
    }
    // Opsta-/neerleg-overgang: lineair over 0,8 s, net als de GLB-crossfade.
    const sleepTarget = sleeping ? 1 : 0;
    const sleepStep = safeDt / ALDER_SLEEP_TRANSITION_SEC;
    cur.sleepMix = cur.sleepMix < sleepTarget
      ? Math.min(sleepTarget, cur.sleepMix + sleepStep)
      : Math.max(sleepTarget, cur.sleepMix - sleepStep);
    const propPose: AlderPropPose = sleeping ? "none" : resolveAlderPropPose(now);
    const events = stepAlderEvents(eventState, now, elapsed);
    eventState = events.state;
    const playVariant: AlderPlayVariant = sleeping ? "play" : resolveAlderPlayVariant(now);
    const heldProp = sleeping ? "none" : resolveAlderHeldProp(now);
    handProps.update(heldProp);
    // interact_with_prop is de generieke engine-actie; interaction_action is de echte
    // prop-actie (play_piano, stir_cauldron, sit_at_piano) voor de juiste pose.
    const action = now?.doing?.interaction_action ?? now?.doing?.action ?? null;
    const location = now?.doing?.location ?? now?.position?.location ?? null;
    const thinking = !sleeping && !action;
    const needs = now?.needs;
    const rest = clamp(needs?.rest ?? 0.15, 0, 1);
    const curiosity = clamp(needs?.curiosity ?? 0.45, 0, 1);
    const mood = clamp(now?.feeling?.mood ?? 0, -1, 1);
    const slouch = sleeping ? 0 : clamp((rest - 0.55) / 0.4, 0, 1);
    const perk = sleeping ? 0 : clamp((curiosity - 0.5) / 0.35, 0, 1);
    const flutter = sleeping ? 0 : clamp((mood - 0.25) / 0.5, 0, 1);
    const hop = flutter * Math.abs(Math.sin(elapsed * 2.6));
    const hopPulse = events.flags.hop
      ? Math.sin(Math.PI * clamp(1 - (events.state.hopUntil - elapsed) / ALDER_HOP_SEC, 0, 1))
      : 0;
    const speaking = Boolean(now?.speech) && !sleeping;

    const wantBlink = blinkWant(dt > 0 ? safeDt : 0, sleeping, slouch);
    eyeClose = sleeping ? damp(eyeClose, 1, 12, safeDt) : wantBlink;

    /* ----------------------- Pose-doelen per state ----------------------- */
    const sitting = !sleeping && Boolean(action && SIT_ACTIONS.has(action));
    const resting = !sleeping && Boolean(action && REST_ACTIONS.has(action));
    const gesture: AlderGesture = sleeping ? "none" : resolveAlderGesture(action, location);

    const thinkTilt = thinking ? Math.sin(elapsed * 0.75) * 0.17 : Math.sin(elapsed * 0.35) * 0.025;
    const thinkYaw = thinking ? Math.sin(elapsed * 0.42) * 0.12 : 0;
    const t = {
      bodyDrop: sitting ? 0.18 : 0,
      bodyPitch: 0,
      headPitch: 0,
      headYaw: thinkYaw,
      headRoll: thinkTilt,
      gazeX: thinking ? Math.sin(elapsed * 0.42) * 0.18 : 0,
      gazeY: 0,
      wLx: 0,
      wLy: 0,
      wLz: -0.12,
      wRx: 0,
      wRy: 0,
      wRz: 0.12,
      sitLeg: sitting ? 1 : 0,
      sitLift: sitting ? ALDER_CHAIR_SEAT_HEIGHT : 0,
      squint: 0,
    };

    // Event-gestuurde zwaai (groet of nieuwe bezoeker), geen tijdslot meer.
    const waveEnv = !sleeping && !sitting && events.flags.wave
      ? Math.sin(Math.PI * clamp(1 - (events.state.waveUntil - elapsed) / ALDER_WAVE_SEC, 0, 1))
      : 0;
    const listenPose = !sleeping && gesture === "play" && playVariant === "listen";

    // Traag hoofdschudden bij moeheid of sombere stemming.
    const shakeSlot = elapsed % 11;
    const canShake = !sleeping && !moving && (slouch > 0.35 || mood < -0.25) && gesture === "none";
    const shakeEnv = canShake && shakeSlot < 1.0 ? Math.sin(Math.PI * (shakeSlot / 1.0)) * Math.sin(shakeSlot * 14) : 0;

    switch (gesture) {
      case "stir": {
        t.bodyPitch = 0.14;
        t.headPitch = 0.24;
        t.gazeY = 0.22;
        t.headYaw = 0.12 + Math.sin(elapsed * 0.9) * 0.04;
        t.wRx = -1.15 + Math.sin(elapsed * 5.2) * 0.12;
        t.wRy = -0.22;
        t.wRz = 0.16 + Math.cos(elapsed * 5.2) * 0.1;
        t.wLx = -0.3;
        t.wLy = 0.18;
        t.wLz = -0.1;
        break;
      }
      case "write": {
        t.bodyPitch = 0.16;
        t.headPitch = 0.28;
        t.gazeY = 0.25;
        t.headYaw = -0.06 + Math.sin(elapsed * 1.1) * 0.04;
        t.wRx = -1.2 + Math.sin(elapsed * 9) * 0.07;
        t.wRy = -0.22;
        t.wRz = 0.12 + Math.cos(elapsed * 9) * 0.05;
        t.wLx = -0.65;
        t.wLy = 0.25;
        t.wLz = -0.12;
        break;
      }
      case "read": {
        t.bodyPitch = 0.1;
        t.headPitch = 0.24 + Math.sin(elapsed * 1.2) * 0.02;
        t.gazeY = 0.22;
        t.headYaw = Math.sin(elapsed * 0.7) * 0.07;
        t.wLx = -0.9;
        t.wLy = 0.32;
        t.wLz = -0.14;
        t.wRx = -1.08 + Math.sin(elapsed * 1.7) * 0.08;
        t.wRy = -0.32;
        t.wRz = 0.14;
        break;
      }
      case "play": {
        t.gazeY = 0.12;
        if (playVariant === "listen") {
          // Luisteren: stil zitten, hoofd 0,25 rad gekanteld, oorpluimen omhoog.
          t.bodyPitch = 0.02;
          t.headPitch = 0.06;
          t.headRoll = 0.25;
          t.headYaw = -0.06;
          t.squint = 0.16;
          t.wLx = -0.16;
          t.wLy = 0.14;
          t.wLz = -0.3;
          t.wRx = -0.16;
          t.wRy = -0.14;
          t.wRz = 0.3;
        } else if (playVariant === "tune") {
          // Stemmen: één vleugel draait aan een stemknop, de andere blijft laag.
          const turn = elapsed * 4.2;
          t.bodyPitch = 0.07;
          t.headPitch = 0.12;
          t.headRoll = 0.06 + Math.sin(turn * 0.5) * 0.03;
          t.headYaw = 0.1;
          t.wLx = -0.2;
          t.wLy = 0.12;
          t.wLz = -0.2;
          t.wRx = -0.84 + Math.cos(turn) * 0.16;
          t.wRy = -0.5 + Math.sin(turn) * 0.24;
          t.wRz = 0.24 + Math.sin(turn) * 0.14;
        } else {
          t.bodyPitch = 0.06;
          t.headPitch = 0.1;
          t.headRoll += Math.sin(elapsed * 3.1) * 0.09;
          t.wLx = -1.08 + Math.sin(elapsed * 8.5) * 0.07;
          t.wLy = 0.28;
          t.wLz = -0.12;
          t.wRx = -1.08 + Math.sin(elapsed * 8.5 + Math.PI) * 0.07;
          t.wRy = -0.28;
          t.wRz = 0.12;
        }
        break;
      }
      case "offer": {
        t.bodyPitch = 0.08;
        t.headPitch = 0.16 + Math.sin(elapsed * 1.4) * 0.03;
        t.headYaw = 0.16;
        t.gazeY = 0.12;
        t.wRx = -1.25 + Math.sin(elapsed * 2.2) * 0.05;
        t.wRy = -0.18;
        t.wRz = 0.28 + Math.sin(elapsed * 2.2) * 0.05;
        t.wLx = -0.35;
        t.wLy = 0.18;
        t.wLz = -0.1;
        break;
      }
      case "market": {
        const toBeak = action === "taste_spice" || action === "eat_snack" || action === "sip_tea";
        t.bodyPitch = 0.1;
        t.headPitch = toBeak ? 0.04 : 0.12;
        t.headYaw = toBeak ? 0.05 : 0.2;
        t.gazeY = 0.14;
        if (toBeak) {
          t.wRx = -1.55 + Math.sin(elapsed * 3.2) * 0.05;
          t.wRy = -0.5;
          t.wRz = 0.34;
        } else {
          t.wRx = -1.08 + Math.sin(elapsed * 1.6) * 0.08;
          t.wRy = -0.2;
          t.wRz = 0.14 + Math.cos(elapsed * 1.6) * 0.04;
        }
        t.wLx = -0.35;
        t.wLy = 0.18;
        t.wLz = -0.1;
        break;
      }
      case "lean": {
        t.bodyPitch = 0.22;
        t.headPitch = 0.08 + Math.sin(elapsed * 1.1) * 0.02;
        t.headYaw = Math.sin(elapsed * 0.5) * 0.16;
        t.gazeY = 0.1;
        t.wLx = -1.0;
        t.wLy = 0.2;
        t.wLz = -0.12;
        t.wRx = -1.0;
        t.wRy = -0.2;
        t.wRz = 0.12;
        break;
      }
      case "lookup": {
        t.bodyPitch = -0.06;
        t.headPitch = -0.36 + Math.sin(elapsed * 1.0) * 0.03;
        t.headYaw = Math.sin(elapsed * 0.45) * 0.12;
        t.gazeY = -0.26;
        if (action === "look_through_telescope") {
          t.wRx = -1.15;
          t.wRy = -0.4;
          t.wRz = 0.3;
          t.wLx = -0.45;
          t.wLy = 0.2;
          t.wLz = -0.12;
        }
        break;
      }
      default:
        break;
    }

    if (resting) {
      t.bodyPitch = -0.1;
      t.headPitch = 0.1;
      t.gazeY = 0.1;
      t.wLx = -0.2;
      t.wRx = -0.2;
      t.squint = 0.2;
    }
    if (slouch > 0) {
      t.bodyPitch += slouch * 0.06;
      t.headPitch += slouch * 0.12;
      t.headRoll += slouch * 0.04;
      t.squint = Math.max(t.squint, slouch * 0.22);
    }
    if (perk > 0) {
      t.headRoll += perk * 0.03;
      t.headPitch -= perk * 0.04;
    }
    if (speaking) {
      t.headPitch += Math.max(0, Math.sin(elapsed * 3.4)) * 0.045;
    }
    if (waveEnv > 0) {
      t.wRx = lerp(t.wRx, -0.55, waveEnv);
      t.wRy = lerp(t.wRy, -0.55, waveEnv);
      t.wRz = lerp(t.wRz, 0.92 + Math.sin(elapsed * 11) * 0.28, waveEnv);
      t.headRoll += waveEnv * 0.06;
    }
    t.headYaw += shakeEnv * 0.22;

    if (sleeping) {
      t.bodyDrop = 0;
      t.bodyPitch = 0.03;
      t.headPitch = 0.24;
      t.headYaw = 0;
      t.headRoll = 0.1;
      t.gazeX = 0;
      t.gazeY = 0.1;
      t.wLx = 0.2;
      t.wLy = 0.1;
      t.wLz = -0.04;
      t.wRx = 0.2;
      t.wRy = -0.1;
      t.wRz = 0.04;
      t.sitLeg = 0;
      t.sitLift = 0;
      t.squint = 0;
    }

    // Object-afhankelijke pose: het meubel (prop_id) past de houding aan.
    if (propPose !== "none" && !sleeping) {
      switch (propPose) {
        case "piano": {
          const sway = Math.sin(elapsed * 5) * 0.05;
          t.bodyPitch = 0.06;
          t.headPitch = 0.14;
          t.gazeY = 0.12;
          t.wLx = -0.85 + sway;
          t.wLy = 0.24;
          t.wLz = -0.1;
          t.wRx = -0.85 - sway;
          t.wRy = -0.24;
          t.wRz = 0.1;
          break;
        }
        case "bookshelf": {
          const reach = Math.sin(elapsed * 1.3) * 0.06;
          t.bodyPitch = -0.08;
          t.headPitch = -0.27;
          t.gazeY = -0.18;
          t.wLx = -1.95 + reach;
          t.wLy = 0.2;
          t.wLz = -0.28;
          t.wRx = -1.95 + reach;
          t.wRy = -0.2;
          t.wRz = 0.28;
          break;
        }
        case "cauldron": {
          const stir = Math.sin(elapsed * 5.2) * 0.13;
          t.bodyPitch = 0.14;
          t.headPitch = 0.22;
          t.gazeY = 0.2;
          t.wRx = -0.85 + stir;
          t.wRy = -0.2;
          t.wRz = 0.18 + stir;
          t.wLx = -0.4;
          t.wLy = 0.16;
          t.wLz = -0.1;
          break;
        }
        case "altar": {
          t.bodyPitch = 0.34;
          t.headPitch = 0.24;
          t.gazeY = 0.14;
          t.wLx = -0.7;
          t.wLy = 0.16;
          t.wLz = -0.2;
          t.wRx = -0.7;
          t.wRy = -0.16;
          t.wRz = 0.2;
          break;
        }
        case "nest": {
          t.bodyPitch = 0.3;
          t.headPitch = 0.3;
          t.gazeY = 0.16;
          t.wLx = -0.5;
          t.wLy = 0.12;
          t.wLz = -0.4;
          t.wRx = -0.5;
          t.wRy = -0.12;
          t.wRz = 0.4;
          break;
        }
        default:
          break;
      }
    }

    cur.bodyDrop = damp(cur.bodyDrop, t.bodyDrop, 6, safeDt);
    cur.bodyPitch = damp(cur.bodyPitch, t.bodyPitch, 7, safeDt);
    cur.headPitch = damp(cur.headPitch, t.headPitch, 4, safeDt);
    cur.headYaw = damp(cur.headYaw, t.headYaw, 4, safeDt);
    cur.headRoll = damp(cur.headRoll, t.headRoll, 4, safeDt);
    cur.gazeX = damp(cur.gazeX, t.gazeX, 6, safeDt);
    cur.gazeY = damp(cur.gazeY, t.gazeY, 6, safeDt);
    cur.wLx = damp(cur.wLx, t.wLx, 9, safeDt);
    cur.wLy = damp(cur.wLy, t.wLy, 9, safeDt);
    cur.wLz = damp(cur.wLz, t.wLz, 9, safeDt);
    cur.wRx = damp(cur.wRx, t.wRx, 9, safeDt);
    cur.wRy = damp(cur.wRy, t.wRy, 9, safeDt);
    cur.wRz = damp(cur.wRz, t.wRz, 9, safeDt);
    cur.sitLeg = damp(cur.sitLeg, t.sitLeg, 8, safeDt);
    cur.sitLift = damp(cur.sitLift, t.sitLift, 8, safeDt);
    cur.squint = damp(cur.squint, t.squint, 6, safeDt);
    cur.wink = damp(cur.wink, events.flags.wink ? 1 : 0, 22, safeDt);

    /* Lijf en loop. */
    const waddle = walkBlend * Math.sin(elapsed * 11);
    const breathing = Math.sin(elapsed * (sleeping ? 1.15 : 1.8)) * (sleeping ? 0.035 : 0.022);
    bodyGroup.position.y = BODY_Y - cur.bodyDrop + hop * 0.015 + walkBlend * 0.01;
    bodyGroup.rotation.z = waddle * 0.05 + (sleeping ? 0.02 : 0);
    bodyGroup.rotation.x = cur.bodyPitch + walkBlend * 0.045 + cur.sleepMix * 0.22;
    bodyGroup.scale.set(
      1 + slouch * 0.028,
      1 - slouch * 0.07 + breathing + (speaking ? Math.sin(elapsed * 7) * 0.012 : 0),
      1 + slouch * 0.028,
    );

    const walkBob = walkBlend * Math.abs(Math.sin(elapsed * 11)) * 0.045;
    const lift = walkBob + hop * 0.075 + hopPulse * 0.3;
    root.position.set(currentPos.x, currentPos.y + lift + cur.sitLift - cur.sleepMix * 0.02, currentPos.z);
    root.rotation.y = facing;
    root.rotation.z = waddle * 0.055;
    root.userData.sleepMix = cur.sleepMix;
    root.userData.propPose = propPose;

    // Schaduw op de grond houden en iets krimpen bij sprong.
    shadow.position.y = 0.025 - lift - cur.sitLift + cur.sleepMix * 0.02;
    shadow.rotation.z = -root.rotation.z;
    shadow.scale.set(1.05 - lift * 0.9, 0.72 - lift * 0.6, 1);

    /* Benen en voeten: stappen, tucken bij hop, opvouwen bij zitten. */
    const step = Math.sin(elapsed * 11);
    const tuck = hop * 0.35;
    legL.leg.rotation.x = walkBlend * step * 0.5 - cur.sitLeg * 1.05 + tuck;
    legR.leg.rotation.x = -walkBlend * step * 0.5 - cur.sitLeg * 1.05 + tuck;
    legL.foot.rotation.x = -walkBlend * step * 0.25 + hop * 0.3 + cur.sitLeg * 1.05;
    legR.foot.rotation.x = walkBlend * step * 0.25 + hop * 0.3 + cur.sitLeg * 1.05;
    // Ademhalings- en slungelschaal van het lijf mag de voeten niet in de grond duwen.
    const legInvScale = 1 / bodyGroup.scale.y;
    legL.leg.position.y = (HIP_Y - BODY_Y) * legInvScale + (walkBlend * Math.max(0, step) * 0.05 + hop * 0.03) * legInvScale;
    legR.leg.position.y = (HIP_Y - BODY_Y) * legInvScale + (walkBlend * Math.max(0, -step) * 0.05 + hop * 0.03) * legInvScale;

    /* Hoofd: denken, slapen, slungelen en interactie. */
    headGroup.rotation.z = cur.headRoll;
    headGroup.rotation.x = cur.headPitch + walkBlend * 0.02;
    headGroup.rotation.y = cur.headYaw + (speaking ? Math.sin(elapsed * 5.5) * 0.035 : 0);
    headGroup.position.y = 0.5 - slouch * 0.045 - (sleeping ? 0.035 : 0) + Math.sin(elapsed * 1.8) * 0.008;

    /* Ogen en oogleden. */
    const lidClose = clamp(Math.max(eyeClose, cur.squint), 0, 1);
    for (const eye of [eyeL, eyeR]) {
      const eyeCloseAmt = eye === eyeR ? clamp(Math.max(lidClose, cur.wink), 0, 1) : lidClose;
      eye.upperLid.rotation.x = lerp(UPPER_LID_OPEN, UPPER_LID_CLOSED, eyeCloseAmt);
      eye.lowerLid.rotation.x = lerp(LOWER_LID_OPEN, LOWER_LID_CLOSED, eyeCloseAmt);
      eye.glint.visible = eyeCloseAmt < 0.6;
    }
    const eyeYawBase = 0.05;
    eyeL.group.rotation.y = -eyeYawBase + cur.gazeX;
    eyeR.group.rotation.y = eyeYawBase + cur.gazeX;
    eyeL.group.rotation.x = cur.gazeY;
    eyeR.group.rotation.x = cur.gazeY;

    /* Snavel: kleine kaakbeweging tijdens praten of proeven. */
    const chewing = gesture === "market" && (action === "taste_spice" || action === "eat_snack" || action === "sip_tea");
    const beakOpen = speaking
      ? 0.06 + Math.abs(Math.sin(elapsed * 8.5)) * 0.2
      : chewing
        ? 0.04 + Math.abs(Math.sin(elapsed * 6)) * 0.11
        : 0;
    lowerBeakPivot.rotation.x = damp(lowerBeakPivot.rotation.x, beakOpen, 16, safeDt);

    /* Oorpluimen: laag langs de kop, richten op bij nieuwsgierigheid of luisteren. */
    const tuftPerk = clamp(perk + (listenPose ? 0.4 : 0), 0, 1);
    const tuftAngle = 1.15 - tuftPerk * 0.3;
    tuftL.rotation.z = damp(tuftL.rotation.z, tuftAngle, 6, safeDt);
    tuftR.rotation.z = damp(tuftR.rotation.z, -tuftAngle, 6, safeDt);
    const tuftScale = 1 + tuftPerk * 0.16;
    tuftL.scale.setScalar(damp(tuftL.scale.x, tuftScale, 6, safeDt));
    tuftR.scale.setScalar(damp(tuftR.scale.x, tuftScale, 6, safeDt));

    /* Muts wiebelt mee. */
    hatGroup.rotation.z = damp(hatGroup.rotation.z, -0.21 + cur.headRoll * 0.22 + waddle * 0.025, 5, safeDt);
    hatGroup.rotation.x = damp(hatGroup.rotation.x, 0.05 + (sleeping ? 0.07 : 0) - slouch * 0.025 + cur.bodyPitch * 0.18, 4, safeDt);
    charmPivot.rotation.z = Math.sin(elapsed * 2.1) * 0.28 + waddle * 0.18;
    charmPivot.rotation.x = Math.sin(elapsed * 1.7 + 0.6) * 0.12 - walkBlend * 0.12;

    /* Vleugels: pose plus fladderen bij vrolijkheid. */
    const flutterWave = flutter * (0.34 + 0.22 * Math.sin(elapsed * 9));
    const tuckIn = slouch * 0.04;
    wingL.rotation.x = cur.wLx;
    wingL.rotation.y = cur.wLy;
    wingL.rotation.z = cur.wLz + tuckIn - (walkBlend * 0.08 + flutterWave);
    wingR.rotation.x = cur.wRx;
    wingR.rotation.y = cur.wRy;
    wingR.rotation.z = cur.wRz - tuckIn + (walkBlend * 0.08 + flutterWave);

    /* Staart: lichte beweging en extra bij vrolijkheid. */
    tail.rotation.x = damp(tail.rotation.x, -0.06 + slouch * 0.06 - hop * 0.2, 5, safeDt);
    tail.rotation.z = damp(tail.rotation.z, waddle * 0.12 + Math.sin(elapsed * 1.4) * 0.03, 5, safeDt);

    /* Monocle: warme koperen gloed, gedimd bij slapen. */
    const m = monocleGlow.material as THREE.SpriteMaterial;
    const glowTarget = sleeping ? 0.06 : 0.22 + 0.05 * Math.sin(elapsed * 2.3) + (thinking ? 0.05 : 0);
    m.opacity = damp(m.opacity, glowTarget, 4, safeDt);
    mats.brass.emissiveIntensity = damp(
      mats.brass.emissiveIntensity,
      sleeping ? 0.18 : 0.55 + 0.12 * Math.sin(elapsed * 2.3) + (thinking ? 0.15 : 0),
      4,
      safeDt,
    );

    root.userData.pose = sleeping
      ? "sleep"
      : gesture !== "none"
        ? gesture
        : sitting
          ? "sit"
          : thinking
            ? "thinking"
            : "idle";
    root.userData.playVariant = playVariant;
    root.userData.heldProp = heldProp;
    root.userData.listenPose = listenPose;
    root.userData.eventWave = events.flags.wave;
    root.userData.eventHop = events.flags.hop;
    root.userData.eventWink = events.flags.wink;

    /* GLB-animaties: positie en yaw komen uit de root hierboven; de mixer speelt de clip. */
    glb.update(now, safeDt, elapsed, { moving, gesture, sitting, propPose });
  };

  const dispose = (): void => {
    glb.dispose();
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
