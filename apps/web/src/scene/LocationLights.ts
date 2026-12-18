import * as THREE from "three";
import type { TownLayout } from "@alders-hollow/shared";
import { groundHeightAt, isZoneOpen, mistGroundAt } from "@alders-hollow/shared";
import type { WorldCtx } from "./WorldProps";

/**
 * Thematische sfeerlichten per locatie.
 *
 * De ankers staan in een declaratieve lijst en worden pas in de wereld
 * uitgerekend. Daardoor blijven ze kloppen als de wereld groter wordt of als
 * er later een locatie bijkomt. De dure echte PointLights staan NIET hier:
 * TownWorld houdt een pool van maximaal 3 lichten bij de camera. Deze module
 * maakt alleen goedkope emissive markers, glow-sprites en additive
 * grondlicht-poelen.
 */

export type LightKind = "lantern" | "candle" | "ember" | "glow" | "pool";

export type LightPlacement =
  | { type: "location"; location: string; x: number; y: number; z: number }
  | { type: "water"; water: string; u: number; v: number; y: number }
  | { type: "bridge"; bridge: string; t: number; side: number; y: number };

export interface ThematicLightDef {
  id: string;
  locationId: string;
  kind: LightKind;
  color: string;
  /** Intensiteit van een echte PointLight als dit anker bij de camera hoort (nacht). */
  intensity: number;
  /** Bereik van de PointLight in wereldunits. */
  distance: number;
  /** Straal van de zichtbare glow en de grondpoel. */
  radius: number;
  placement: LightPlacement;
  flicker?: number;
}

export interface ResolvedLightAnchor {
  id: string;
  locationId: string;
  kind: LightKind;
  color: string;
  intensity: number;
  distance: number;
  radius: number;
  flicker: number;
  x: number;
  y: number;
  z: number;
  poolY: number;
}

export interface LocationLightsRig {
  group: THREE.Group;
  anchors: ResolvedLightAnchor[];
  update(lanternFactor: number, nightFactor: number, elapsed: number): void;
  dispose(): void;
}

/** Alle locaties hebben een eigen kleur/karakter; geen aparte smederij-locatie in de repo. */
export const LOCATION_LIGHT_DEFS: readonly ThematicLightDef[] = [
  {
    id: "roost_window_warm",
    locationId: "roost",
    kind: "glow",
    color: "#FFC66B",
    intensity: 22,
    distance: 24,
    radius: 2.2,
    placement: { type: "location", location: "roost", x: -2.6, y: 2.7, z: -1.0 },
  },
  {
    id: "roost_porch_lantern",
    locationId: "roost",
    kind: "lantern",
    color: "#FFB84C",
    intensity: 18,
    distance: 18,
    radius: 1.35,
    placement: { type: "location", location: "roost", x: 2.4, y: 1.9, z: -0.8 },
  },
  {
    id: "atelier_cool_glow",
    locationId: "atelier",
    kind: "glow",
    color: "#7FD6C0",
    intensity: 24,
    distance: 26,
    radius: 2.15,
    flicker: 0.16,
    placement: { type: "location", location: "atelier", x: -2.8, y: 2.05, z: -1.0 },
  },
  {
    id: "atelier_ember_fire",
    locationId: "atelier",
    kind: "ember",
    color: "#FF8A3D",
    intensity: 28,
    distance: 24,
    radius: 1.65,
    flicker: 0.55,
    placement: { type: "location", location: "atelier", x: 4.0, y: 1.05, z: -1.05 },
  },
  {
    id: "atelier_flask_glow",
    locationId: "atelier",
    kind: "glow",
    color: "#A8E8C8",
    intensity: 14,
    distance: 18,
    radius: 1.25,
    flicker: 0.2,
    placement: { type: "location", location: "atelier", x: 1.7, y: 1.6, z: -1.0 },
  },
  {
    id: "terminal_crt_green",
    locationId: "terminal",
    kind: "glow",
    color: "#5CE28D",
    intensity: 24,
    distance: 24,
    radius: 1.9,
    flicker: 0.22,
    placement: { type: "location", location: "terminal", x: 0, y: 1.85, z: -1.0 },
  },
  {
    id: "terminal_sign_green",
    locationId: "terminal",
    kind: "glow",
    color: "#78F0A4",
    intensity: 12,
    distance: 16,
    radius: 1.15,
    flicker: 0.12,
    placement: { type: "location", location: "terminal", x: 3.2, y: 2.1, z: -1.2 },
  },
  {
    id: "shrine_altar_candle_w",
    locationId: "shrine",
    kind: "candle",
    color: "#FFC66B",
    intensity: 13,
    distance: 18,
    radius: 1.3,
    flicker: 0.35,
    placement: { type: "location", location: "shrine", x: -1.5, y: 1.0, z: -3.2 },
  },
  {
    id: "shrine_altar_candle_e",
    locationId: "shrine",
    kind: "candle",
    color: "#FFD489",
    intensity: 13,
    distance: 18,
    radius: 1.3,
    flicker: 0.35,
    placement: { type: "location", location: "shrine", x: 1.5, y: 1.0, z: -3.2 },
  },
  {
    id: "shrine_front_candle",
    locationId: "shrine",
    kind: "candle",
    color: "#FFB84C",
    intensity: 9,
    distance: 14,
    radius: 1.05,
    flicker: 0.4,
    placement: { type: "location", location: "shrine", x: 0, y: 0.5, z: -1.9 },
  },
  {
    id: "payphone_booth_glow",
    locationId: "payphone",
    kind: "glow",
    color: "#FFC66B",
    intensity: 17,
    distance: 18,
    radius: 1.45,
    flicker: 0.14,
    placement: { type: "location", location: "payphone", x: 0, y: 1.85, z: -1.55 },
  },
  {
    id: "payphone_soft_lamp",
    locationId: "payphone",
    kind: "lantern",
    color: "#FFE0A0",
    intensity: 10,
    distance: 14,
    radius: 1.05,
    placement: { type: "location", location: "payphone", x: 0.85, y: 1.1, z: -0.95 },
  },
  {
    id: "sound_corner_violet",
    locationId: "sound_corner",
    kind: "glow",
    color: "#D8A8FF",
    intensity: 20,
    distance: 22,
    radius: 1.75,
    flicker: 0.18,
    placement: { type: "location", location: "sound_corner", x: -1.2, y: 1.75, z: -1.8 },
  },
  {
    id: "sound_corner_warm",
    locationId: "sound_corner",
    kind: "glow",
    color: "#FFC66B",
    intensity: 15,
    distance: 18,
    radius: 1.45,
    placement: { type: "location", location: "sound_corner", x: 1.8, y: 1.35, z: -1.0 },
  },
  {
    id: "pond_dusk_west",
    locationId: "pond",
    kind: "glow",
    color: "#8FC7E8",
    intensity: 18,
    distance: 24,
    radius: 2.35,
    flicker: 0.12,
    placement: { type: "water", water: "pond", u: -0.5, v: 0.12, y: 0.55 },
  },
  {
    id: "pond_dusk_east",
    locationId: "pond",
    kind: "glow",
    color: "#6FB7C8",
    intensity: 16,
    distance: 22,
    radius: 2.05,
    flicker: 0.1,
    placement: { type: "water", water: "pond", u: 0.52, v: -0.22, y: 0.5 },
  },
  {
    id: "pond_reed_green",
    locationId: "pond",
    kind: "glow",
    color: "#7FD6C0",
    intensity: 10,
    distance: 15,
    radius: 1.15,
    flicker: 0.2,
    placement: { type: "location", location: "pond", x: -2.4, y: 0.45, z: 0.7 },
  },
  {
    id: "lookout_edge_w",
    locationId: "lookout",
    kind: "lantern",
    color: "#FFB84C",
    intensity: 20,
    distance: 22,
    radius: 1.5,
    placement: { type: "location", location: "lookout", x: -2.8, y: 2.2, z: -1.2 },
  },
  {
    id: "lookout_edge_e",
    locationId: "lookout",
    kind: "lantern",
    color: "#FFCF7A",
    intensity: 20,
    distance: 22,
    radius: 1.5,
    placement: { type: "location", location: "lookout", x: 2.8, y: 2.2, z: -1.2 },
  },
  {
    id: "bridge_west_lantern",
    locationId: "old_bridge",
    kind: "lantern",
    color: "#FFB84C",
    intensity: 20,
    distance: 22,
    radius: 1.45,
    placement: { type: "bridge", bridge: "old_bridge", t: 0.22, side: -0.3, y: 2.2 },
  },
  {
    id: "bridge_east_lantern",
    locationId: "old_bridge",
    kind: "lantern",
    color: "#FFCF7A",
    intensity: 20,
    distance: 22,
    radius: 1.45,
    placement: { type: "bridge", bridge: "old_bridge", t: 0.78, side: 0.3, y: 2.2 },
  },
  {
    id: "bridge_water_cool",
    locationId: "old_bridge",
    kind: "glow",
    color: "#8FC7E8",
    intensity: 10,
    distance: 16,
    radius: 1.35,
    flicker: 0.15,
    placement: { type: "bridge", bridge: "old_bridge", t: 0.5, side: 0, y: 0.7 },
  },
  {
    id: "market_lantern_w",
    locationId: "night_market",
    kind: "lantern",
    color: "#FFB84C",
    intensity: 26,
    distance: 28,
    radius: 1.8,
    flicker: 0.28,
    placement: { type: "location", location: "night_market", x: -3.0, y: 2.6, z: -1.8 },
  },
  {
    id: "market_lantern_c",
    locationId: "night_market",
    kind: "lantern",
    color: "#FFC66B",
    intensity: 28,
    distance: 30,
    radius: 1.9,
    flicker: 0.3,
    placement: { type: "location", location: "night_market", x: 0, y: 2.85, z: -2.2 },
  },
  {
    id: "market_lantern_e",
    locationId: "night_market",
    kind: "lantern",
    color: "#FFB84C",
    intensity: 26,
    distance: 28,
    radius: 1.8,
    flicker: 0.28,
    placement: { type: "location", location: "night_market", x: 3.0, y: 2.6, z: -1.8 },
  },
  {
    id: "garden_growth_w",
    locationId: "kitchen_garden",
    kind: "glow",
    color: "#8FCF7E",
    intensity: 14,
    distance: 18,
    radius: 1.45,
    flicker: 0.16,
    placement: { type: "location", location: "kitchen_garden", x: -1.6, y: 0.85, z: -1.2 },
  },
  {
    id: "garden_growth_e",
    locationId: "kitchen_garden",
    kind: "glow",
    color: "#7FD6A0",
    intensity: 12,
    distance: 16,
    radius: 1.25,
    flicker: 0.18,
    placement: { type: "location", location: "kitchen_garden", x: 1.8, y: 0.75, z: 0 },
  },
  {
    id: "archive_reading_glow",
    locationId: "archive",
    kind: "glow",
    color: "#FFC66B",
    intensity: 21,
    distance: 24,
    radius: 1.9,
    placement: { type: "location", location: "archive", x: -2.2, y: 2.1, z: -1.0 },
  },
  {
    id: "archive_door_lamp",
    locationId: "archive",
    kind: "lantern",
    color: "#FFD489",
    intensity: 16,
    distance: 18,
    radius: 1.25,
    flicker: 0.24,
    placement: { type: "location", location: "archive", x: 2.8, y: 2.2, z: -0.9 },
  },
  {
    id: "watchtower_door_lantern",
    locationId: "watchtower",
    kind: "lantern",
    color: "#FFB84C",
    intensity: 20,
    distance: 22,
    radius: 1.5,
    flicker: 0.3,
    placement: { type: "location", location: "watchtower", x: 0, y: 2.0, z: -1.0 },
  },
  {
    id: "watchtower_beacon",
    locationId: "watchtower",
    kind: "glow",
    color: "#FFD489",
    intensity: 26,
    distance: 30,
    radius: 2.0,
    flicker: 0.16,
    placement: { type: "location", location: "watchtower", x: 0.9, y: 4.6, z: -0.6 },
  },
  {
    id: "grove_mushroom_w",
    locationId: "dark_grove",
    kind: "glow",
    color: "#7FD6C0",
    intensity: 15,
    distance: 19,
    radius: 1.55,
    flicker: 0.45,
    placement: { type: "location", location: "dark_grove", x: -1.8, y: 0.4, z: -2.0 },
  },
  {
    id: "grove_mushroom_e",
    locationId: "dark_grove",
    kind: "glow",
    color: "#5CE2C8",
    intensity: 14,
    distance: 18,
    radius: 1.4,
    flicker: 0.5,
    placement: { type: "location", location: "dark_grove", x: 1.4, y: 0.35, z: -1.2 },
  },
  {
    id: "grove_mushroom_back",
    locationId: "dark_grove",
    kind: "glow",
    color: "#7FD6C0",
    intensity: 11,
    distance: 16,
    radius: 1.2,
    flicker: 0.4,
    placement: { type: "location", location: "dark_grove", x: 0, y: 0.3, z: -3.0 },
  },
];

function resolveDef(town: TownLayout, def: ThematicLightDef): ResolvedLightAnchor | null {
  const placement = def.placement;
  if (placement.type === "location") {
    const loc = town.locations.find((item) => item.id === placement.location);
    if (!loc || !isZoneOpen(town, loc.zone ?? null)) return null;
    const x = loc.position.x + placement.x;
    const z = loc.position.z + placement.z;
    const baseY = groundHeightAt(town, x, z);
    return {
      id: def.id,
      locationId: def.locationId,
      kind: def.kind,
      color: def.color,
      intensity: def.intensity,
      distance: def.distance,
      radius: def.radius,
      flicker: def.flicker ?? 0.22,
      x,
      y: baseY + placement.y,
      z,
      poolY: baseY + 0.14,
    };
  }
  if (placement.type === "water") {
    const water = (town.water ?? []).find((item) => item.id === placement.water) ?? town.water?.[0];
    const loc = town.locations.find((item) => item.id === def.locationId);
    if (!water || !loc || !isZoneOpen(town, loc.zone ?? null)) return null;
    const wx = water.x + water.rx * placement.u;
    const wz = water.z + water.rz * placement.v;
    const wBase = mistGroundAt(town, wx, wz);
    return {
      id: def.id,
      locationId: def.locationId,
      kind: def.kind,
      color: def.color,
      intensity: def.intensity,
      distance: def.distance,
      radius: def.radius,
      flicker: def.flicker ?? 0.22,
      x: wx,
      y: wBase + placement.y,
      z: wz,
      poolY: wBase + 0.02,
    };
  }
  const bridge = (town.bridges ?? []).find((item) => item.id === placement.bridge) ?? town.bridges?.[0];
  const loc = town.locations.find((item) => item.id === def.locationId);
  if (!bridge || !loc || !isZoneOpen(town, loc.zone ?? null)) return null;
  const dx = bridge.x2 - bridge.x1;
  const dz = bridge.z2 - bridge.z1;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const offset = placement.side * bridge.width;
  return {
    id: def.id,
    locationId: def.locationId,
    kind: def.kind,
    color: def.color,
    intensity: def.intensity,
    distance: def.distance,
    radius: def.radius,
    flicker: def.flicker ?? 0.22,
    x: bridge.x1 + dx * placement.t + nx * offset,
    y: (town.terrain?.bridgeDeckY ?? 0) + placement.y,
    z: bridge.z1 + dz * placement.t + nz * offset,
    poolY: (town.terrain?.bridgeDeckY ?? 0) + 0.02,
  };
}

/**
 * Lost alle ankers op voor de huidige wereld. Elke locatie krijgt minstens
 * één passend anker; onbekende/nieuwe locaties krijgen een neutrale noodlamp.
 */
export function collectLightAnchors(town: TownLayout): ResolvedLightAnchor[] {
  const anchors: ResolvedLightAnchor[] = [];
  const covered = new Set<string>();
  for (const def of LOCATION_LIGHT_DEFS) {
    const resolved = resolveDef(town, def);
    if (!resolved) continue;
    anchors.push(resolved);
    covered.add(resolved.locationId);
  }
  for (const loc of town.locations) {
    if (!isZoneOpen(town, loc.zone ?? null)) continue;
    if (covered.has(loc.id)) continue;
    anchors.push({
      id: `${loc.id}_fallback_glow`,
      locationId: loc.id,
      kind: "glow",
      color: "#FFB84C",
      intensity: 14,
      distance: 18,
      radius: 1.4,
      flicker: 0.2,
      x: loc.position.x,
      y: groundHeightAt(town, loc.position.x, loc.position.z) + 1.8,
      z: loc.position.z - 1.2,
      poolY: groundHeightAt(town, loc.position.x, loc.position.z) + 0.14,
    });
  }
  return anchors;
}

function markerScale(kind: LightKind): number {
  switch (kind) {
    case "candle":
      return 0.62;
    case "ember":
      return 1.05;
    case "lantern":
      return 0.95;
    case "pool":
      return 0.45;
    default:
      return 0.8;
  }
}

function anchorFlickerSpeed(anchor: ResolvedLightAnchor): number {
  return anchor.kind === "ember" || anchor.kind === "candle" ? 7.5 : 2.4;
}

/**
 * Bouwt de zichtbare lichtlaag: emissive markers, glow-sprites en additive
 * grondpoelen. Materialen en geometrieën worden per kleur gedeeld.
 */
export function createLocationLights(town: TownLayout, ctx: WorldCtx): LocationLightsRig {
  const group = new THREE.Group();
  group.name = "location-lights";
  const anchors = collectLightAnchors(town);

  const markerGeometry = new THREE.OctahedronGeometry(0.12, 0);
  const poolGeometry = new THREE.CircleGeometry(1, 18);
  poolGeometry.rotateX(-Math.PI / 2);

  const markerMaterials: { material: THREE.MeshStandardMaterial; color: string }[] = [];
  const poolMaterials: { material: THREE.MeshBasicMaterial; baseOpacity: number }[] = [];
  const markerByColor = new Map<string, ResolvedLightAnchor[]>();
  const poolByColor = new Map<string, ResolvedLightAnchor[]>();
  for (const anchor of anchors) {
    const markerList = markerByColor.get(anchor.color) ?? [];
    markerList.push(anchor);
    markerByColor.set(anchor.color, markerList);
    const poolList = poolByColor.get(anchor.color) ?? [];
    poolList.push(anchor);
    poolByColor.set(anchor.color, poolList);
  }

  const dummy = new THREE.Object3D();
  for (const [color, list] of markerByColor) {
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.4,
      roughness: 0.42,
      metalness: 0.08,
      flatShading: true,
    });
    markerMaterials.push({ material, color });
    const mesh = new THREE.InstancedMesh(markerGeometry, material, list.length);
    mesh.name = `light-markers:${color}`;
    list.forEach((anchor, index) => {
      const s = markerScale(anchor.kind);
      dummy.position.set(anchor.x, anchor.y, anchor.z);
      dummy.rotation.set(0, index * 0.7, 0);
      dummy.scale.set(s, anchor.kind === "ember" ? s * 1.45 : s, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  for (const [color, list] of poolByColor) {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color),
      ...(ctx.glowTex ? { map: ctx.glowTex } : {}),
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const baseOpacity = 0.26;
    poolMaterials.push({ material, baseOpacity });
    const mesh = new THREE.InstancedMesh(poolGeometry, material, list.length);
    mesh.name = `light-pools:${color}`;
    mesh.renderOrder = 2;
    list.forEach((anchor, index) => {
      dummy.position.set(anchor.x, anchor.poolY, anchor.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(anchor.radius * 1.35, 1, anchor.radius * 1.35);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  const glows: { sprite: THREE.Sprite; baseScale: number; anchor: ResolvedLightAnchor }[] = [];
  for (const anchor of anchors) {
    const sprite = ctx.addGlow(
      group,
      anchor.color,
      anchor.radius * 1.75,
      anchor.x,
      anchor.y,
      anchor.z,
      anchor.kind === "lantern" ? 0.3 : anchor.kind === "ember" ? 0.26 : 0.22,
      1,
    );
    glows.push({ sprite, baseScale: anchor.radius * 1.75, anchor });
  }

  const update = (lanternFactor: number, nightFactor: number, elapsed: number): void => {
    const strength = THREE.MathUtils.clamp((lanternFactor - 0.22) / 0.78, 0, 1);
    const nightLift = THREE.MathUtils.clamp(nightFactor, 0, 1);
    for (const entry of markerMaterials) {
      entry.material.emissiveIntensity = 0.08 + strength * 1.35;
    }
    for (const entry of poolMaterials) {
      entry.material.opacity = entry.baseOpacity * (0.14 + 0.86 * strength) * (0.75 + 0.25 * nightLift);
    }
    for (const entry of glows) {
      const flicker = entry.anchor.flicker;
      const speed = anchorFlickerSpeed(entry.anchor);
      const wave = Math.sin(elapsed * speed + entry.anchor.x * 0.13 + entry.anchor.z * 0.07);
      const pulse = 1 + wave * flicker * (0.25 + 0.75 * strength);
      entry.sprite.scale.set(entry.baseScale * pulse, entry.baseScale * pulse, 1);
    }
  };

  const dispose = (): void => {
    markerGeometry.dispose();
    poolGeometry.dispose();
    for (const entry of markerMaterials) entry.material.dispose();
    for (const entry of poolMaterials) entry.material.dispose();
    for (const entry of glows) entry.sprite.material.dispose();
    group.clear();
  };

  return { group, anchors, update, dispose };
}
