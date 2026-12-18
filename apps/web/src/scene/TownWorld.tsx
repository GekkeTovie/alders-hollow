import * as THREE from "three";
import type { BountyBoardCard, TownLayout, TownLocation, TownWaypoint, Vec3 } from "@alders-hollow/shared";
import {
  FIXED_LANTERN_SPOTS,
  distanceToSegment,
  groundHeightAt,
  isZoneOpen,
  mistGroundAt,
  pointInWater,
} from "@alders-hollow/shared";
import { createLocationLights } from "./LocationLights";
import { INTERIORS_BY_BUILDING } from "../lib/interiorsConfig";
import revampBuildings from "../../../server/config/trellis-buildings.json";
import collisionWorld from "../../../server/config/collision-world.json";

const REVAMP_LOCATIONS = new Set(
  (revampBuildings as { buildings: Array<{ location_id: string }> }).buildings.map((b) => b.location_id),
);
import {
  BUILDERS,
  PROP_OFFSET_Z,
  addBox,
  addCone,
  addCyl,
  addDisc,
  addIco,
  addLantern,
  computeSky,
  createCtx,
  makeGlowTexture,
} from "./WorldProps";
import { EXTRA_BUILDERS, OLD_BRIDGE_DECK_TOP_LOCAL } from "./NewProps";
import type { LocationBuilder } from "./WorldProps";
import { loadTrellisModel } from "./TrellisAssets";

export type BountyBoardCardInput = Pick<BountyBoardCard, "title" | "color" | "kind_label" | "status">;

export interface TownWorldRig {
  group: THREE.Group;
  hitTargets: THREE.Object3D[];
  propGroups: Map<string, THREE.Group>;
  attachModel(locationId: string, model: THREE.Object3D): boolean;
  setBountyBoardCards(cards: BountyBoardCardInput[]): boolean;
  update(dt: number, elapsed: number, minute: number, cameraPosition?: Vec3, wind?: number): void;
  setHover(locationId: string | null): void;
  dispose(): void;
}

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

function edgeTouchesWater(town: TownLayout, a: Vec3, b: Vec3): boolean {
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    if (pointInWater(town, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.05)) return true;
  }
  return false;
}

/** Terreinmesh met attentie voor vlakke bouwplekken, vijverbed en hoogtekleuring. */
function addTerrainMesh(group: THREE.Group, town: TownLayout, palette: TownLayout["palette"]): void {
  const bounds = town.bounds;
  const margin = 1.2;
  const minX = bounds.minX - margin;
  const maxX = bounds.maxX + margin;
  const minZ = bounds.minZ - margin;
  const maxZ = bounds.maxZ + margin;
  const segX = 150;
  const segZ = 108;
  const cols = segX + 1;
  const rows = segZ + 1;
  const positions = new Float32Array(cols * rows * 3);
  const colors = new Float32Array(cols * rows * 3);
  const indices = new Uint32Array(segX * segZ * 6);
  const low = new THREE.Color("#232E34");
  const mid = new THREE.Color("#35483D");
  const high = new THREE.Color("#5F6656");
  const rock = new THREE.Color("#50525A");
  const wet = new THREE.Color("#2B3A40");
  const baseGround = new THREE.Color(palette.ground);
  const color = new THREE.Color();
  const waterLevel = town.terrain?.waterLevel ?? 0.1;

  let vi = 0;
  for (let j = 0; j < rows; j += 1) {
    const z = minZ + (j / segZ) * (maxZ - minZ);
    for (let i = 0; i < cols; i += 1) {
      const x = minX + (i / segX) * (maxX - minX);
      const y = groundHeightAt(town, x, z);
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;
      const hx = groundHeightAt(town, Math.min(bounds.maxX - 0.01, x + 1), z);
      const hz = groundHeightAt(town, x, Math.min(bounds.maxZ - 0.01, z + 1));
      const slope = Math.hypot(hx - y, hz - y);
      const t = Math.min(1, Math.max(0, y / 5.2));
      const grain = 0.92 + 0.08 * Math.sin(x * 0.73 + z * 0.41) * Math.sin(z * 0.59 - x * 0.23);
      color.copy(low).lerp(mid, Math.min(1, t * 1.65));
      if (t > 0.52) color.lerp(high, ((t - 0.52) / 0.48) * 0.82);
      if (slope > 0.5) color.lerp(rock, Math.min(1, (slope - 0.5) / 0.75));
      if (y < waterLevel + 0.16) color.lerp(wet, Math.min(1, (waterLevel + 0.16 - y) / 0.5));
      color.lerp(baseGround, 0.14).multiplyScalar(grain);
      colors[vi * 3] = color.r;
      colors[vi * 3 + 1] = color.g;
      colors[vi * 3 + 2] = color.b;
      vi += 1;
    }
  }
  let ii = 0;
  for (let j = 0; j < segZ; j += 1) {
    for (let i = 0; i < segX; i += 1) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[ii++] = a;
      indices[ii++] = c;
      indices[ii++] = b;
      indices[ii++] = b;
      indices[ii++] = c;
      indices[ii++] = d;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "terrain-relief";
  mesh.receiveShadow = true;
  group.add(mesh);
}

/** Bouwt de volledige low-poly wereld (200 x 145, 2,5x grotere afstanden) uit town-layout.json. */
export function createTownWorld(town: TownLayout, levels = town.palette.dither_color_levels || 6): TownWorldRig {
  const palette = town.palette;
  const glowTex = makeGlowTexture();
  const ctx = createCtx(palette, levels, glowTex);
  const group = new THREE.Group();
  group.name = "Alder's Hollow";

  const bounds = town.bounds;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  const width = bounds.width;
  const depth = bounds.depth;
  const waterLevel = town.terrain?.waterLevel ?? 0.28;
  const deckY = town.terrain?.bridgeDeckY ?? 1.3;
  const ground = (x: number, z: number): number => groundHeightAt(town, x, z);

  const locationsById = new Map<string, TownLocation>();
  for (const loc of town.locations) locationsById.set(loc.id, loc);

  const nodeById = new Map<string, { id: string; x: number; z: number; name: string; zone: string | null }>();
  for (const loc of town.locations) {
    nodeById.set(loc.id, { id: loc.id, x: loc.position.x, z: loc.position.z, name: loc.name_nl, zone: loc.zone ?? null });
  }
  for (const wp of town.waypoints as TownWaypoint[]) {
    nodeById.set(wp.id, { id: wp.id, x: wp.position.x, z: wp.position.z, name: wp.name_nl, zone: wp.zone ?? null });
  }
  const nodeOpen = (node: { zone: string | null }): boolean => isZoneOpen(town, node.zone);

  /* ------------------------- Grote zwevende wereldplaat ------------------------- */
  // De oude plaat zakt onder het terrein zodat het reliëf en het vijverbed zichtbaar zijn.
  addBox(group, width + 2.4, 1.35, depth + 2.4, ctx.lam(palette.ground), centerX, -1.925, centerZ);
  addBox(group, width - 2.5, 6.2, depth - 3.0, ctx.lam("#12161C"), centerX, -4.45, centerZ);
  addTerrainMesh(group, town, palette);
  // Randschorten sluiten de wereldplaat netjes aan op het terrein.
  const skirtMat = ctx.lam("#161B22");
  addBox(group, width + 2.4, 1.5, 0.34, skirtMat, centerX, -0.74, bounds.minZ - 1.04);
  addBox(group, width + 2.4, 1.5, 0.34, skirtMat, centerX, -0.74, bounds.maxZ + 1.04);
  addBox(group, 0.34, 1.5, depth + 2.4, skirtMat, bounds.minX - 1.04, -0.74, centerZ);
  addBox(group, 0.34, 1.5, depth + 2.4, skirtMat, bounds.maxX + 1.04, -0.74, centerZ);

  // Kliffen en rotsblokken langs de rand.
  const rngEdge = mulberry32(0x0a1de2);
  for (let i = 0; i < 26; i += 1) {
    const side = i % 4;
    const t = (Math.floor(i / 4) / 6) * 2 - 1;
    const jitter = (rngEdge() - 0.5) * 1.6;
    let px: number;
    let pz: number;
    if (side === 0) {
      px = centerX + t * (width / 2 + 1.3);
      pz = bounds.minZ - 1.4 + jitter;
    } else if (side === 1) {
      px = centerX + t * (width / 2 + 1.3);
      pz = bounds.maxZ + 1.4 + jitter;
    } else if (side === 2) {
      px = bounds.minX - 1.4 + jitter;
      pz = centerZ + t * (depth / 2 + 1.3);
    } else {
      px = bounds.maxX + 1.4 + jitter;
      pz = centerZ + t * (depth / 2 + 1.3);
    }
    const s = 1.0 + rngEdge() * 0.9;
    addIco(group, s, 0, ctx.lam("#1A1F27"), px, -0.75 - rngEdge() * 0.75, pz, 1.2, 0.85, 1.1);
  }

  /* ------------------------------- Paden -------------------------------- */
  const edgeKeys = new Set<string>();
  const edges: { ax: number; az: number; bx: number; bz: number }[] = [];
  for (const [fromId, neighbours] of Object.entries(town.waypoint_graph)) {
    const from = nodeById.get(fromId);
    if (!from || !nodeOpen(from)) continue;
    for (const toId of neighbours) {
      const to = nodeById.get(toId);
      if (!to || !nodeOpen(to)) continue;
      const key = [fromId, toId].sort().join("|");
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({ ax: from.x, az: from.z, bx: to.x, bz: to.z });
    }
  }
  // Eén samengevoegde lintgeometrie die het terrein volgt in plaats van losse vlakke dozen.
  const pathPositions: number[] = [];
  const pathIndices: number[] = [];
  const pathHalfWidth = 0.6;
  for (const edge of edges) {
    const a: Vec3 = { x: edge.ax, y: 0, z: edge.az };
    const b: Vec3 = { x: edge.bx, y: 0, z: edge.bz };
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    // Brugranden en water worden apart getekend (brugdek / water).
    if (edgeTouchesWater(town, a, b)) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const steps = Math.max(2, Math.ceil(len / 1.15));
    const baseVertex = pathPositions.length / 3;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const cx = a.x + dx * t;
      const cz = a.z + dz * t;
      for (const side of [-1, 1]) {
        const px = cx + nx * side * pathHalfWidth;
        const pz = cz + nz * side * pathHalfWidth;
        pathPositions.push(px, ground(px, pz) + 0.065, pz);
      }
    }
    for (let i = 0; i < steps; i += 1) {
      const p0 = baseVertex + i * 2;
      const p1 = p0 + 1;
      const p2 = p0 + 2;
      const p3 = p0 + 3;
      pathIndices.push(p0, p2, p1, p1, p2, p3);
    }
  }
  if (pathPositions.length > 0) {
    const pathGeo = new THREE.BufferGeometry();
    pathGeo.setAttribute("position", new THREE.Float32BufferAttribute(pathPositions, 3));
    pathGeo.setIndex(pathIndices);
    pathGeo.computeVertexNormals();
    pathGeo.computeBoundingSphere();
    const pathMat = ctx.lam("#5B5F5F", {
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    const pathMesh = new THREE.Mesh(pathGeo, pathMat);
    pathMesh.name = "terrain-paths";
    pathMesh.receiveShadow = true;
    pathMesh.renderOrder = 0;
    group.add(pathMesh);
  }

  /* ---------------------------- Water en bruggen ---------------------------- */
  for (const zone of town.water) {
    const waterMat = ctx.std(
      "#07151E",
      { roughness: 0.12, metalness: 0.72, color: "#0A1A24", envMapIntensity: 0.8 },
      0.38,
    );
    addDisc(group, 1, 40, waterMat, zone.x, waterLevel, zone.z, zone.rx, zone.rz);
    // Reflectieplekken van maan en lantaarns.
    addDisc(
      group,
      1,
      14,
      ctx.basic("#AEC8DF", { transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }),
      zone.x + 0.35,
      waterLevel + 0.015,
      zone.z + 0.25,
      0.55,
      0.55,
    );
    addDisc(
      group,
      1,
      12,
      ctx.basic("#FFB84C", { transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending }),
      zone.x - 1.3,
      waterLevel + 0.02,
      zone.z - 0.15,
      0.5,
      0.4,
    );
    // Rimpels op de vijver.
    for (let i = 0; i < 5; i += 1) {
      const mat = ctx.basic("#A6C4D8", { transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.58, 22), mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(
        zone.x + [-1.5, 0.7, 1.6, -0.5, 1.0][i]! * (zone.rx / 4.2),
        waterLevel + 0.035,
        zone.z + [-0.2, 0.5, 0.15, -0.55, -0.35][i]! * (zone.rz / 2),
      );
      group.add(ring);
      ctx.ripples.push({ mesh: ring, phase: i * 0.21, speed: 0.11 + i * 0.018, maxScale: 2.4 + (i % 2) * 0.9 });
    }
  }
  // Algemene brugdekken voor bruggen zonder eigen prop-builder (de Oude brug heeft een eigen builder).
  const oldBridgeLoc = locationsById.get("old_bridge");
  for (const bridge of town.bridges) {
    if (oldBridgeLoc && bridge.id === "old_bridge") continue;
    const dx = bridge.x2 - bridge.x1;
    const dz = bridge.z2 - bridge.z1;
    const len = Math.hypot(dx, dz);
    const mx = (bridge.x1 + bridge.x2) / 2;
    const mz = (bridge.z1 + bridge.z2) / 2;
    const angle = Math.atan2(dx, dz);
    addBox(group, bridge.width, 0.28, len + 0.6, ctx.lam("#585C63"), mx, deckY - 0.24, mz, { ry: angle });
    addBox(group, bridge.width + 0.2, 0.12, len + 0.8, ctx.lam("#74746F"), mx, deckY - 0.06, mz, { ry: angle });
    for (const side of [-1, 1]) {
      addBox(
        group,
        0.2,
        0.7,
        len,
        ctx.lam("#3A3E46"),
        mx + Math.cos(angle) * side * (bridge.width / 2 - 0.1),
        deckY + 0.35,
        mz - Math.sin(angle) * side * (bridge.width / 2 - 0.1),
        { ry: angle },
      );
    }
  }

  /* ------------------------ Afgesloten zones (toekomst) ------------------------ */
  for (const zone of (town.zones ?? []).filter((item) => item.unlocked === false)) {
    const zoneY = ground(zone.center.x, zone.center.z);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(1, zone.radius - 0.35), zone.radius, 44),
      ctx.basic("#8A7857", { transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(zone.center.x, zoneY + 0.1, zone.center.z);
    group.add(ring);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(Math.max(0.5, zone.radius - 0.4), 40),
      ctx.basic("#10141A", { transparent: true, opacity: 0.32, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(zone.center.x, zoneY + 0.09, zone.center.z);
    group.add(floor);
    const gate = (town.waypoints as TownWaypoint[]).find((wp) => wp.zone === zone.id);
    if (gate) {
      const gateY = ground(gate.position.x, gate.position.z);
      addCyl(group, 0.13, 0.2, 2.25, 6, ctx.lam("#3E3429"), gate.position.x, gateY + 1.12, gate.position.z);
      const facing = Math.atan2(-gate.position.x, -gate.position.z);
      addBox(group, 1.9, 0.5, 0.12, ctx.lam("#4B3D2E"), gate.position.x, gateY + 2.05, gate.position.z, { ry: facing });
      addBox(group, 0.24, 0.24, 0.16, ctx.basic("#FFB84C", { transparent: true, opacity: 0.55 }), gate.position.x, gateY + 2.05, gate.position.z);
      for (const side of [-1, 1]) {
        const ox = Math.cos(facing) * side * 3.4;
        const oz = -Math.sin(facing) * side * 3.4;
        addCyl(group, 0.1, 0.14, 1.1, 5, ctx.lam("#363B43"), gate.position.x + ox, gateY + 0.55, gate.position.z + oz);
      }
    }
  }

  /* -------------------------- Locaties en placeholders -------------------------- */
  const hitTargets: THREE.Object3D[] = [];
  const propGroups = new Map<string, THREE.Group>();
  const waterByLoc = locationsById.get("pond")
    ? town.water.find((w) => w.id === "pond") ?? town.water[0]
    : undefined;

  const rotationFor = (loc: TownLocation): number => {
    if (loc.prop_style === "old_stone_pond_bridge") {
      const bridge = town.bridges.find((b) => b.id === "old_bridge") ?? town.bridges[0];
      if (bridge) return Math.atan2(bridge.x2 - bridge.x1, bridge.z2 - bridge.z1);
    }
    return 0;
  };

  /** Wereldanker (x,z, y, rotatie) van een prop, inclusief terreinhoogte. */
  const propAnchor = (loc: TownLocation): { x: number; z: number; y: number; ry: number } => {
    if (loc.prop_style === "reflective_dark_pond_with_reeds" && waterByLoc) {
      return { x: waterByLoc.x, z: waterByLoc.z, y: waterLevel + 0.01, ry: 0 };
    }
    if (loc.prop_style === "old_stone_pond_bridge") {
      const bridge = town.bridges.find((b) => b.id === "old_bridge") ?? town.bridges[0];
      if (bridge) {
        const dx = bridge.x2 - bridge.x1;
        const dz = bridge.z2 - bridge.z1;
        return {
          x: (bridge.x1 + bridge.x2) / 2,
          z: (bridge.z1 + bridge.z2) / 2,
          y: deckY - OLD_BRIDGE_DECK_TOP_LOCAL,
          ry: Math.atan2(dx, dz),
        };
      }
    }
    const offsetZ = PROP_OFFSET_Z[loc.prop_style] ?? 0;
    const x = loc.position.x;
    const z = loc.position.z + offsetZ;
    return { x, z, y: ground(x, z) + 0.02, ry: 0 };
  };

  for (const loc of town.locations) {
    const pad = ctx.lam("#2F343C");
    const padY = ground(loc.position.x, loc.position.z);
    addCyl(group, 2.34, 2.5, 0.14, 8, pad, loc.position.x, padY + 0.04, loc.position.z);
    addCyl(group, 2.48, 2.56, 0.04, 8, ctx.lam("#3D434C"), loc.position.x, padY - 0.01, loc.position.z);

    const builder: LocationBuilder | undefined = EXTRA_BUILDERS[loc.prop_style] ?? BUILDERS[loc.prop_style];
    const holder = new THREE.Group();
    holder.name = `prop:${loc.id}`;
    const prop = builder ? builder(ctx, loc) : new THREE.Group();
    const anchor = propAnchor(loc);
    holder.position.set(anchor.x, anchor.y, anchor.z);
    holder.rotation.y = anchor.ry;
    holder.add(prop);
    group.add(holder);
    propGroups.set(loc.id, holder);

    // Onzichtbare, royale hitbox voor klik/tap (ook op mobiel).
    const hitMat = ctx.basic(0x000000, { transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    const isInteriorBuilding = [
      "small_stone_tower_with_warm_window",
      "timber_workshop_with_easel",
      "retro_crt_booth_with_green_glow",
      "archive_bookshelf_cabinet",
      "wooden_watchtower",
      "stone_forge_with_warm_chimney",
    ].includes(loc.prop_style);
    const hitRadius = isInteriorBuilding ? 7.2 : 4.2;
    const isTall = loc.prop_style === "wooden_watchtower";
    const hitbox = new THREE.Mesh(new THREE.CylinderGeometry(hitRadius, hitRadius, isTall ? 10.5 : 7.2, 8), hitMat);
    hitbox.position.set(loc.position.x, padY + (isTall ? 4.6 : 3.0), loc.position.z);
    hitbox.userData.locationId = loc.id;
    hitbox.renderOrder = 999;
    group.add(hitbox);
    hitTargets.push(hitbox);

    // Decoratieve TRELLIS-props rond de locatie (offsets t.o.v. loc.position).
    for (const decor of loc.decor ?? []) {
      const dx = loc.position.x + decor.position[0];
      const dz = loc.position.z + decor.position[2];
      const decorHolder = new THREE.Group();
      decorHolder.name = `decor:${loc.id}:${decor.id}`;
      decorHolder.position.set(dx, ground(dx, dz) + decor.position[1] + 0.05, dz);
      decorHolder.rotation.y = decor.rotation_y ?? 0;
      if (decor.scale !== undefined) decorHolder.scale.setScalar(decor.scale);
      decorHolder.userData.locationId = loc.id;
      decorHolder.userData.decorId = decor.id;
      decorHolder.userData.asset = decor.asset;
      group.add(decorHolder);
      void loadTrellisModel(decor.asset).then((model) => {
        if (model) decorHolder.add(model);
      });
    }
  }

  /* ------------------------------- Lantaarns ------------------------------- */
  const lanternSpots: { x: number; z: number; y: number; height: number }[] = FIXED_LANTERN_SPOTS.map((spot) => ({
    x: spot.x,
    z: spot.z,
    y: ground(spot.x, spot.z),
    height: spot.height ?? 2.8,
  }));
  const seenLantern = new Set<string>();
  const addSpot = (x: number, z: number, height = 2.8): void => {
    const key = `${Math.round(x * 10)}|${Math.round(z * 10)}`;
    if (seenLantern.has(key)) return;
    seenLantern.add(key);
    lanternSpots.push({ x, z, y: ground(x, z), height });
  };
  for (const wp of town.waypoints) {
    if (wp.lantern && isZoneOpen(town, wp.zone ?? null)) addSpot(wp.position.x, wp.position.z, 2.85);
  }
  for (const loc of town.locations) {
    for (const spot of loc.lanterns ?? []) addSpot(spot.x, spot.z, spot.height ?? 2.8);
  }
  lanternSpots.forEach((spot, index) => {
    if (index > 52) return;
    addLantern(ctx, group, spot.x, spot.z, spot.height, { baseY: spot.y });
  });

  // Goedkope sfeerlichten overal; maximaal drie echte PointLights bij de camera.
  const locationLights = createLocationLights(town, ctx);
  group.add(locationLights.group);
  const nearbyLights = Array.from({ length: 3 }, () => {
    const light = new THREE.PointLight("#FFB84C", 0, 18, 2);
    light.visible = false;
    group.add(light);
    return light;
  });

  /* -------------------------- Bomen, rotsen en details -------------------------- */
  const rng = mulberry32(0x0a1de2);
  const locPoints = town.locations.map((loc) => ({ x: loc.position.x, z: loc.position.z }));
  const wpPoints = town.waypoints.map((wp) => ({ x: wp.position.x, z: wp.position.z }));
  const nearEdge = (x: number, z: number): boolean =>
    edges.some((e) => distanceToSegment(x, z, e.ax, e.az, e.bx, e.bz) < 1.9);

  const trees: { x: number; z: number; y: number; s: number }[] = [];
  const treeOk = (x: number, z: number, minLoc = 4.3): boolean => {
    if (x < bounds.minX + 1.5 || x > bounds.maxX - 1.5 || z < bounds.minZ + 1.5 || z > bounds.maxZ - 1.5) return false;
    if (locPoints.some((p) => Math.hypot(p.x - x, p.z - z) < minLoc)) return false;
    if (wpPoints.some((p) => Math.hypot(p.x - x, p.z - z) < 2.6)) return false;
    if (pointInWater(town, x, z, 1.1)) return false;
    if (nearEdge(x, z)) return false;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.2)) return false;
    return true;
  };
  // Donker bosje: dicht bij de poort extra bomen.
  for (let attempt = 0; attempt < 120 && trees.length < 12; attempt += 1) {
    const grove = locationsById.get("dark_grove")?.position ?? { x: 0, y: 0, z: 40.3 };
    const x = grove.x - 3.5 + rng() * 7.5;
    const z = grove.z - 1.52 + rng() * 5.2;
    if (!treeOk(x, z, 3.4)) continue;
    trees.push({ x, z, y: ground(x, z), s: 0.9 + rng() * 0.6 });
  }
  for (let attempt = 0; attempt < 2400 && trees.length < 74; attempt += 1) {
    const x = bounds.minX + 1.8 + rng() * (width - 3.6);
    const z = bounds.minZ + 1.8 + rng() * (depth - 3.6);
    if (!treeOk(x, z)) continue;
    trees.push({ x, z, y: ground(x, z), s: 0.78 + rng() * 0.52 });
  }
  const treeDummy = new THREE.Object3D();
  const trunkMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.32, 1.5, 5), ctx.lam("#3A2C25"), trees.length);
  const foliageMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1.15, 1.9, 6), ctx.lam("#223331"), trees.length * 3);
  trees.forEach((tree, i) => {
    treeDummy.position.set(tree.x, tree.y + 0.75 * tree.s - 0.06, tree.z);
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
      treeDummy.position.set(tree.x, tree.y + y * tree.s, tree.z);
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
  const foliageBase = Float32Array.from(foliageMesh.instanceMatrix.array as Float32Array);

  const rocks: { x: number; z: number; y: number; s: number }[] = [];
  for (let attempt = 0; attempt < 1200 && rocks.length < 46; attempt += 1) {
    const x = bounds.minX + 1.4 + rng() * (width - 2.8);
    const z = bounds.minZ + 1.4 + rng() * (depth - 2.8);
    if (locPoints.some((p) => Math.hypot(p.x - x, p.z - z) < 3.6)) continue;
    if (wpPoints.some((p) => Math.hypot(p.x - x, p.z - z) < 2.2)) continue;
    if (pointInWater(town, x, z, 0.5)) continue;
    if (nearEdge(x, z)) continue;
    rocks.push({ x, z, y: ground(x, z), s: 0.45 + rng() * 0.65 });
  }
  const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.55, 0), ctx.lam("#343A44"), rocks.length);
  rocks.forEach((rock, i) => {
    treeDummy.position.set(rock.x, rock.y + rock.s * 0.3 - 0.05, rock.z);
    treeDummy.rotation.set(i * 0.6, i * 1.4, i * 0.25);
    treeDummy.scale.set(rock.s * 1.25, rock.s * 0.8, rock.s);
    treeDummy.updateMatrix();
    rockMesh.setMatrixAt(i, treeDummy.matrix);
  });
  rockMesh.instanceMatrix.needsUpdate = true;
  rockMesh.computeBoundingSphere();
  group.add(rockMesh);

  // Gloeiende paddenstoelen bij het bosje en de vijver.
  const shroomMat = ctx.basic("#7FD6C0");
  const shroomSpots: [number, number][] = [
    [-16.25, 41.5], [2.25, 43.25], [5.25, 45.25], [13.5, 39.75], [-7.25, 45.75], [8, 48],
  ];
  for (const [sx, sz] of shroomSpots) {
    const sy = ground(sx, sz);
    addCyl(group, 0.03, 0.04, 0.16, 5, ctx.lam("#D8CFB8"), sx, sy + 0.1, sz);
    addCone(group, 0.11, 0.12, 6, shroomMat, sx, sy + 0.23, sz);
  }

  // Zwevende eilandjes aan de rand van de grote wereld. De sterren, zon en maan
  // komen uit de weer-hemel (SkyDome) in TownScene.
  const floating: { group: THREE.Group; baseY: number; phase: number }[] = [];
  for (const [fx, fy, fz, fs, phase] of [
    [-90, 9, -57.5, 1.45, 0.4],
    [92.5, 12, -22.5, 1.15, 2.1],
    [70, 7, 75, 1.05, 4.2],
    [-77.5, 6, 67.5, 0.95, 5.4],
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

  /* ------------------------------ Vuurvliegjes ------------------------------ */
  const waterZone = town.water[0] ?? { id: "pond", x: -5.4, z: 15.7, rx: 3.6, rz: 1.9 };
  const fireflyCount = 52;
  const fireflyBase = new Float32Array(fireflyCount * 3);
  const fireflyPhase = new Float32Array(fireflyCount);
  for (let i = 0; i < fireflyCount; i += 1) {
    let fx: number;
    let fz: number;
    if (i < 28) {
      const a = rng() * Math.PI * 2;
      const r = 0.9 + rng() * 1.25;
      fx = waterZone.x + Math.cos(a) * waterZone.rx * r;
      fz = waterZone.z + Math.sin(a) * waterZone.rz * r;
    } else {
      const a = rng() * Math.PI * 2;
      const r = 5 + rng() * 20;
      fx = centerX + Math.cos(a) * r;
      fz = centerZ + Math.sin(a) * r;
    }
    fireflyBase[i * 3] = fx;
    fireflyBase[i * 3 + 2] = fz;
    fireflyBase[i * 3 + 1] = mistGroundAt(town, fx, fz) + 0.7 + rng() * 2.2;
    fireflyPhase[i] = rng() * Math.PI * 2;
  }
  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute("position", new THREE.BufferAttribute(fireflyBase.slice(), 3));
  const fireflyMat = new THREE.PointsMaterial({
    size: 0.45,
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

  /* ------------------------------- Hover-ring ------------------------------- */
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
    hoverRing.position.set(loc.position.x, ground(loc.position.x, loc.position.z) + 0.18, loc.position.z);
    hoverRing.visible = true;
  };

  /** Vervangt de procedurele placeholder van een locatie door een geladen GLB. */
  const attachModel = (locationId: string, model: THREE.Object3D): boolean => {
    const loc = locationsById.get(locationId);
    const holder = propGroups.get(locationId);
    if (!loc || !holder) return false;
    const fallback = holder.children[0];
    if (fallback) fallback.visible = false;

    // D2: nieuwe gebouw-GLB's (building_*) staan al op hun doelmaat (breedte x diepte x hoogte)
    // en gecentreerd op de grond; plaats ze exact op de footprint zonder ze te verschalen.
    const trellisId = typeof model.userData?.trellisId === "string" ? (model.userData.trellisId as string) : "";
    const anchor = propAnchor(loc);
    if (REVAMP_LOCATIONS.has(locationId) && /^(building_|landmark_)/.test(trellisId)) {
      if (locationId === "old_bridge" && town.bridges[0]) {
        model.rotation.y = anchor.ry;
        model.position.set(anchor.x, anchor.y, anchor.z);
      } else {
        const fp = (
          collisionWorld as {
            buildings?: Record<string, { footprint?: { minX: number; maxX: number; minZ: number; maxZ: number } }>;
          }
        ).buildings?.[locationId]?.footprint;
        if (fp) {
          const cx = (fp.minX + fp.maxX) / 2;
          const cz = (fp.minZ + fp.maxZ) / 2;
          model.position.set(cx, ground(cx, cz) + 0.02, cz);
        } else {
          model.position.set(loc.position.x, ground(loc.position.x, loc.position.z) + 0.02, loc.position.z);
        }
      }
    } else if (locationId === "old_bridge" && town.bridges[0]) {
      model.scale.multiplyScalar(2.5);
      model.rotation.y = anchor.ry;
      model.position.set(anchor.x, deckY - OLD_BRIDGE_DECK_TOP_LOCAL, anchor.z);
    } else if (INTERIORS_BY_BUILDING[locationId]) {
      const room = INTERIORS_BY_BUILDING[locationId]!;
      const roomWidth = room.room_bounds.maxX - room.room_bounds.minX;
      const roomDepth = room.room_bounds.maxZ - room.room_bounds.minZ;
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const sx = size.x > 0.001 ? roomWidth / size.x : 1;
      const sy = size.y > 0.001 ? ((room.wall_height ?? 3.2) + 1.85) / size.y : 1;
      const sz = size.z > 0.001 ? roomDepth / size.z : 1;
      model.scale.multiply(new THREE.Vector3(sx, sy, sz));
      const offsetZ = PROP_OFFSET_Z[loc.prop_style] ?? -1.35 - roomDepth / 2;
      const modelX = loc.position.x;
      const modelZ = loc.position.z + offsetZ;
      model.position.set(
        modelX - center.x * sx,
        ground(anchor.x, anchor.z) + 0.02 - box.min.y * sy,
        modelZ - center.z * sz,
      );
    } else {
      model.position.set(loc.position.x, ground(loc.position.x, loc.position.z) + 0.02, loc.position.z);
    }
    model.name = `glb:${locationId}`;
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (mat && !(mat as THREE.Material).transparent) mesh.castShadow = true;
    });
    group.add(model);
    return true;
  };

  const fireflyPositions = fireflyGeometry.getAttribute("position") as THREE.BufferAttribute;
  let lastWind = 0;

  const update = (dt: number, elapsed: number, minute: number, cameraPosition?: Vec3, wind = 0): void => {
    const sky = computeSky(palette, minute);
    locationLights.update(sky.lanternFactor, sky.nightFactor, elapsed);

    const focus = cameraPosition ?? { x: 0, y: 0, z: 0 };
    const lightStrength = THREE.MathUtils.clamp((sky.lanternFactor - 0.22) / 0.78, 0, 1);
    const nearest = [...locationLights.anchors]
      .sort(
        (a, b) =>
          (a.x - focus.x) ** 2 + (a.z - focus.z) ** 2 - ((b.x - focus.x) ** 2 + (b.z - focus.z) ** 2),
      )
      .slice(0, nearbyLights.length);
    nearbyLights.forEach((light, index) => {
      const anchor = nearest[index];
      light.visible = Boolean(anchor) && lightStrength > 0.02;
      light.intensity = anchor ? anchor.intensity * lightStrength * 0.55 : 0;
      if (anchor) {
        light.position.set(anchor.x, anchor.y, anchor.z);
        light.color.set(anchor.color);
        light.distance = Math.min(anchor.distance, 18);
      }
    });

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
    fireflyMat.opacity = (0.12 + 0.72 * sky.nightFactor) * (1 - wind * 0.25);

    // Wind sway for the instanced tree foliage and pond reeds/cattails. The local
    // Y axis is tilted around each instance origin so the base stays in place.
    if (wind > 0.002 || lastWind > 0.002) {
      const foliageArr = foliageMesh.instanceMatrix.array as Float32Array;
      const foliageSway = 0.032 + wind * 0.055;
      for (let i = 0; i < foliageMesh.count; i += 1) {
        const o = i * 16;
        const angle = Math.sin(elapsed * (1.1 + wind * 0.9) + i * 0.41) * foliageSway;
        foliageArr[o + 4] = foliageBase[o + 4]! + angle;
        foliageArr[o + 6] = foliageBase[o + 6]! + angle * 0.35;
      }
      foliageMesh.instanceMatrix.needsUpdate = true;
      for (const entry of ctx.windEntries) {
        const arr = entry.mesh.instanceMatrix.array as Float32Array;
        for (let i = 0; i < entry.mesh.count; i += 1) {
          const o = i * 16;
          const angle =
            Math.sin(elapsed * (1.5 + wind * 1.3) + i * 0.63 + entry.sway * 10) * entry.sway * (0.35 + wind * 1.15);
          arr[o + 4] = entry.base[o + 4]! + angle;
          arr[o + 6] = entry.base[o + 6]! + angle * 0.3;
        }
        entry.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    lastWind = wind;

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

  const setBountyBoardCards = (cards: BountyBoardCardInput[]): boolean => {
    const holder = propGroups.get("bounty_board");
    if (!holder) return false;
    const cardGroup = holder.getObjectByName("bounty-board-cards") as THREE.Group | null;
    if (!cardGroup) return false;
    for (const child of [...cardGroup.children]) {
      cardGroup.remove(child);
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.MeshBasicMaterial | undefined;
      if (mat?.map) mat.map.dispose();
      mat?.dispose();
    }
    const cols = 4;
    cards.slice(0, 12).forEach((card, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const color = card.color || "#C1762F";
      let material: THREE.Material;
      if (typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 120;
        const c = canvas.getContext("2d");
        if (c) {
          c.fillStyle = "#F3E5C8";
          c.fillRect(0, 0, 160, 120);
          c.strokeStyle = color;
          c.lineWidth = 10;
          c.strokeRect(5, 5, 150, 110);
          c.fillStyle = color;
          c.fillRect(5, 5, 150, 26);
          c.fillStyle = "#FFF7E6";
          c.font = "bold 14px sans-serif";
          c.fillText(String(card.kind_label || "Wish").toUpperCase().slice(0, 16), 13, 23);
          c.fillStyle = "#2B2118";
          c.font = "bold 15px sans-serif";
          const words = String(card.title || "").split(/\s+/);
          const lines: string[] = [];
          let line = "";
          for (const word of words) {
            const next = line ? `${line} ${word}` : word;
            if (next.length > 16 && line) {
              lines.push(line);
              line = word;
            } else {
              line = next;
            }
          }
          if (line) lines.push(line);
          lines.slice(0, 3).forEach((text, i) => c.fillText(text, 12, 55 + i * 20));
          if (card.status !== "pending") {
            c.fillStyle = "rgba(20,20,20,0.18)";
            c.fillRect(0, 0, 160, 120);
          }
          const texture = new THREE.CanvasTexture(canvas);
          texture.colorSpace = THREE.SRGBColorSpace;
          material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
        } else {
          material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
        }
      } else {
        material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
      }
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.35), material);
      mesh.position.set(-0.93 + col * 0.62, 0.48 - row * 0.42, 0.01);
      mesh.rotation.z = ((index % 5) - 2) * 0.025;
      mesh.userData = { bountyCard: true, title: card.title, kindLabel: card.kind_label, status: card.status };
      cardGroup.add(mesh);
      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 6, 4),
        new THREE.MeshBasicMaterial({ color: "#FFD37A" }),
      );
      pin.position.set(mesh.position.x, mesh.position.y + 0.16, 0.04);
      cardGroup.add(pin);
    });
    return true;
  };

  const dispose = (): void => {
    locationLights.dispose();
    for (const light of nearbyLights) light.dispose();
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

  return { group, hitTargets, propGroups, attachModel, setBountyBoardCards, update, setHover, dispose };
}
