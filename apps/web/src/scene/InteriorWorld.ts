import * as THREE from "three";
import { canonicalizeRoomId, type InteriorPropDef, type InteriorRoomDef } from "@alders-hollow/shared";
import { createV21Material, SCENE_PALETTE } from "./V21Palette";
import { loadTrellisModel } from "./TrellisAssets";

/**
 * Procedurele kamers en props voor de vijf interieurs.
 * Elke kamer krijgt vloer, wanden met een vrij deurgat, plafond, sfeerlicht
 * en per prop een low-poly placeholder. Bestaat de TRELLIS-GLB op
 * /assets/models/interiors/<gebouw>/<prop>.glb, dan vervangt die de placeholder.
 */

export interface InteriorRig {
  group: THREE.Group;
  props: InteriorPropDef[];
  dispose(): void;
}

function material(color: string, options: { rough?: number; emissive?: string; emissiveIntensity?: number } = {}): THREE.MeshStandardMaterial {
  return createV21Material(color, {
    roughness: options.rough ?? 0.85,
    metalness: 0.05,
    emissive: options.emissive,
    emissiveIntensity: options.emissiveIntensity,
  });
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addCylinder(
  parent: THREE.Object3D,
  rTop: number,
  rBottom: number,
  h: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  radialSegments = 10,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, radialSegments), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Eenvoudige placeholder per prop-type; afmetingen komen uit de collider. */
export function createPropPlaceholder(prop: InteriorPropDef): THREE.Group {
  const group = new THREE.Group();
  const palette = {
    wood: material("#6B4A2F"),
    woodDark: material("#4A3320"),
    woodLight: material("#8A613C"),
    cloth: material("#7C3E3E"),
    clothBlue: material("#3E5470"),
    metal: material("#7C7F86"),
    brass: material(SCENE_PALETTE.copper),
    glass: material("#5C8F86", { rough: 0.25 }),
    glow: material(SCENE_PALETTE.amber, { emissive: SCENE_PALETTE.amber, emissiveIntensity: 1.1 }),
    green: material("#4E8C5A"),
    screen: material(SCENE_PALETTE.cyan, { emissive: SCENE_PALETTE.cyan, emissiveIntensity: 0.55 }),
    paper: material("#D9CBA8"),
    stone: material(SCENE_PALETTE.slate),
    teal: material(SCENE_PALETTE.cyan, { emissive: SCENE_PALETTE.cyan, emissiveIntensity: 0.6, rough: 0.2 }),
  };
  const radius = prop.collider?.radius ?? 0.4;
  const w = prop.collider?.width ?? radius * 2;
  const d = prop.collider?.depth ?? radius * 2;
  const h = prop.collider?.height ?? 1;
  const kind = prop.placeholder ?? prop.id;

  switch (kind) {
    case "desk":
    case "table":
    case "star_table":
    case "workbench":
    case "computer_desk":
    case "rune_table": {
      addBox(group, w, 0.09, d, palette.woodLight, 0, h - 0.045, 0);
      const leg = 0.08;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(group, leg, h - 0.09, leg, palette.wood, sx * (w / 2 - 0.1), (h - 0.09) / 2, sz * (d / 2 - 0.1));
        }
      }
      if (kind === "workbench") {
        addBox(group, w * 0.8, 0.06, d * 0.6, palette.woodDark, 0, 0.28, 0);
        addCylinder(group, 0.05, 0.05, 0.16, palette.glass, -w * 0.25, h + 0.08, 0, 8);
        addCylinder(group, 0.04, 0.04, 0.12, material("#D07A3A"), w * 0.1, h + 0.06, 0.05, 8);
      }
      if (kind === "star_table") addBox(group, w * 0.55, 0.02, d * 0.55, palette.paper, 0, h + 0.02, 0);
      if (kind === "computer_desk") addBox(group, w * 0.9, 0.12, d * 0.8, palette.metal, 0, h - 0.14, 0);
      if (kind === "rune_table") {
        addBox(group, w * 0.78, 0.02, d * 0.55, palette.clothBlue, 0, h + 0.015, 0);
        for (let i = 0; i < 4; i += 1) addCylinder(group, 0.06, 0.07, 0.05, i % 2 === 0 ? palette.glass : palette.paper, -w * 0.27 + i * w * 0.18, h + 0.055, 0, 6);
      }
      break;
    }
    case "chair":
    case "office_chair": {
      addBox(group, w * 0.84, h * 0.08, d * 0.82, palette.clothBlue, 0, h * 0.48, 0);
      addBox(group, w * 0.84, h * 0.52, d * 0.14, palette.clothBlue, 0, h * 0.74, -d * 0.35);
      if (kind === "office_chair") {
        addCylinder(group, 0.05, 0.05, 0.42, palette.metal, 0, 0.22, 0);
        addCylinder(group, 0.28, 0.28, 0.05, palette.metal, 0, 0.03, 0);
      } else {
        addBox(group, 0.07, 0.44, 0.07, palette.woodDark, -0.2, 0.22, 0.2);
        addBox(group, 0.07, 0.44, 0.07, palette.woodDark, 0.2, 0.22, 0.2);
        addBox(group, 0.07, h, 0.07, palette.woodDark, -0.2, h / 2, -0.22);
        addBox(group, 0.07, h, 0.07, palette.woodDark, 0.2, h / 2, -0.22);
      }
      break;
    }
    case "stool": {
      addCylinder(group, w * 0.46, w * 0.46, h * 0.1, palette.woodLight, 0, h * 0.95, 0, 10);
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2;
        const leg = addCylinder(group, 0.04, 0.05, h * 0.9, palette.wood, Math.cos(a) * w * 0.28, h * 0.45, Math.sin(a) * d * 0.28, 6);
        leg.rotation.z = Math.cos(a) * 0.12;
        leg.rotation.x = -Math.sin(a) * 0.12;
      }
      break;
    }
    case "bookshelf":
    case "archive_shelf":
    case "flask_rack":
    case "chart_shelf": {
      addBox(group, w, h, d, palette.wood, 0, h / 2, 0);
      const rows = kind === "archive_shelf" ? 5 : 4;
      for (let i = 0; i < rows; i += 1) {
        const y = 0.25 + (i * (h - 0.4)) / rows;
        addBox(group, w * 0.86, 0.04, d * 0.7, palette.woodDark, 0, y, d * 0.12);
        if (kind === "flask_rack") {
          addCylinder(group, 0.06, 0.07, 0.22, palette.glass, -w * 0.25 + (i % 2) * 0.12, y + 0.13, d * 0.2, 8);
          addCylinder(group, 0.05, 0.06, 0.18, palette.green, w * 0.18, y + 0.11, d * 0.2, 8);
        } else if (kind === "chart_shelf") {
          addCylinder(group, 0.05, 0.05, w * 0.6, palette.paper, 0, y + 0.08, d * 0.2, 8).rotation.z = Math.PI / 2;
        } else {
          addBox(
            group,
            w * 0.16,
            0.26,
            d * 0.55,
            i % 2 === 0 ? palette.paper : palette.cloth,
            -w * 0.3 + (i % 3) * w * 0.14,
            y + 0.15,
            d * 0.15,
          );
        }
      }
      break;
    }
    case "nest": {
      const nestRadius = Math.min(w, d) * 0.47;
      addCylinder(group, nestRadius, nestRadius * 0.82, h * 0.45, palette.woodDark, 0, h * 0.25, 0, 14);
      addCylinder(group, nestRadius * 0.9, nestRadius * 0.9, h * 0.18, palette.cloth, 0, h * 0.58, 0, 14);
      addCylinder(group, nestRadius * 1.04, nestRadius * 1.04, h * 0.12, palette.wood, 0, h * 0.12, 0, 14);
      break;
    }
    case "lantern":
    case "floor_lamp": {
      addCylinder(group, 0.16, 0.18, 0.06, palette.metal, 0, 0.03, 0, 8);
      addCylinder(group, 0.035, 0.035, h * 0.72, palette.metal, 0, h * 0.36, 0, 6);
      addBox(group, 0.24, 0.3, 0.24, palette.glow, 0, h * 0.78, 0);
      addBox(group, 0.3, 0.05, 0.3, palette.metal, 0, h * 0.93, 0);
      break;
    }
    case "rug": {
      addBox(group, w, 0.03, d, palette.cloth, 0, 0.015, 0);
      addBox(group, w * 0.7, 0.032, d * 0.65, palette.clothBlue, 0, 0.017, 0);
      break;
    }
    case "alembic": {
      addCylinder(group, 0.36, 0.4, 0.18, palette.stone, 0, 0.09, 0, 10);
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), palette.glass);
      sphere.position.set(0, 0.46, 0);
      group.add(sphere);
      addCylinder(group, 0.05, 0.08, 0.5, palette.glass, 0, 0.95, 0, 8);
      addCylinder(group, 0.03, 0.03, 0.35, palette.brass, 0.22, 0.7, 0, 6).rotation.z = -0.7;
      break;
    }
    case "cauldron": {
      addCylinder(group, 0.6, 0.48, 0.6, palette.metal, 0, 0.4, 0, 14);
      addCylinder(group, 0.5, 0.5, 0.04, palette.green, 0, 0.71, 0, 14);
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2;
        addBox(group, 0.12, 0.14, 0.12, palette.stone, Math.cos(a) * 0.34, 0.07, Math.sin(a) * 0.34);
      }
      break;
    }
    case "crystal": {
      addCylinder(group, 0.28, 0.32, 0.08, palette.stone, 0, 0.04, 0, 8);
      const shape = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), palette.teal);
      shape.position.set(0, 0.78, 0);
      shape.scale.set(0.8, 1.7, 0.8);
      group.add(shape);
      addCylinder(group, 0.03, 0.03, 0.52, palette.brass, 0, 0.3, 0, 6);
      break;
    }
    case "crt": {
      addBox(group, w * 0.9, h * 0.84, d * 0.78, palette.metal, 0, h * 0.52, 0);
      addBox(group, w * 0.72, h * 0.62, d * 0.08, palette.screen, 0, h * 0.55, d * 0.43);
      addBox(group, 0.5, 0.06, 0.35, palette.woodDark, 0, 0.05, 0);
      break;
    }
    case "mug": {
      addCylinder(group, 0.09, 0.1, 0.18, palette.paper, 0, 0.09, 0, 10);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 6, 10), palette.paper);
      handle.position.set(0.11, 0.1, 0);
      group.add(handle);
      break;
    }
    case "pinboard": {
      addBox(group, w, h, 0.08, palette.woodDark, 0, h / 2, 0);
      addBox(group, w * 0.86, h * 0.8, 0.09, palette.paper, 0, h / 2, 0);
      for (let i = 0; i < 5; i += 1) {
        addBox(
          group,
          0.14,
          0.16,
          0.1,
          i % 2 === 0 ? palette.cloth : palette.clothBlue,
          -w * 0.32 + i * w * 0.16,
          h * 0.55 + (i % 2) * 0.18,
          0,
        );
      }
      break;
    }
    case "plant": {
      addCylinder(group, 0.24, 0.2, 0.36, palette.cloth, 0, 0.18, 0, 10);
      addCylinder(group, 0.03, 0.03, 0.42, palette.woodDark, 0, 0.55, 0, 6);
      const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), palette.green);
      leaves.position.set(0, h * 0.72, 0);
      leaves.scale.set(1, 0.85, 1);
      group.add(leaves);
      break;
    }
    case "globe": {
      addCylinder(group, 0.26, 0.3, 0.06, palette.woodDark, 0, 0.03, 0, 10);
      addCylinder(group, 0.03, 0.03, 0.5, palette.brass, 0, 0.3, 0, 6);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), palette.clothBlue);
      ball.position.set(0, 0.86, 0);
      group.add(ball);
      break;
    }
    case "armchair": {
      addBox(group, w, h * 0.42, d, palette.cloth, 0, h * 0.27, 0);
      addBox(group, w, h * 0.62, d * 0.2, palette.cloth, 0, h * 0.62, -d * 0.4);
      addBox(group, w * 0.16, h * 0.56, d * 0.95, palette.clothBlue, -w * 0.42, h * 0.34, 0);
      addBox(group, w * 0.16, h * 0.56, d * 0.95, palette.clothBlue, w * 0.42, h * 0.34, 0);
      addBox(group, w * 0.78, h * 0.12, d * 0.85, palette.clothBlue, 0, h * 0.52, d * 0.02);
      break;
    }
    case "telescope": {
      addCylinder(group, 0.04, 0.05, h * 0.5, palette.woodDark, 0, h * 0.28, 0, 6);
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2;
        const leg = addCylinder(group, 0.03, 0.035, 1.05, palette.wood, Math.cos(a) * 0.22, 0.48, Math.sin(a) * 0.22, 6);
        leg.rotation.z = Math.cos(a) * 0.32;
        leg.rotation.x = -Math.sin(a) * 0.32;
      }
      const tube = addCylinder(group, 0.085, 0.13, h * 0.48, palette.brass, 0, h * 0.63, -0.08, 10);
      tube.rotation.x = 1.08;
      break;
    }
    case "chest": {
      addBox(group, w, h * 0.66, d, palette.wood, 0, h * 0.33, 0);
      addBox(group, w, h * 0.3, d, palette.woodDark, 0, h * 0.8, 0);
      addBox(group, 0.12, 0.12, 0.05, palette.brass, 0, h * 0.62, d / 2 + 0.02);
      break;
    }
    case "book_cart": {
      addBox(group, w, 0.08, d, palette.woodDark, 0, 0.5, 0);
      addBox(group, w, 0.08, d, palette.woodDark, 0, 0.9, 0);
      addBox(group, 0.06, 0.9, 0.06, palette.wood, -w / 2 + 0.05, 0.45, 0);
      addBox(group, 0.06, 0.9, 0.06, palette.wood, w / 2 - 0.05, 0.45, 0);
      for (let i = 0; i < 4; i += 1) {
        addBox(
          group,
          w * 0.16,
          0.3,
          d * 0.6,
          i % 2 === 0 ? palette.paper : palette.cloth,
          -w * 0.3 + i * w * 0.2,
          0.7,
          0,
        );
      }
      addCylinder(group, 0.1, 0.1, 0.06, palette.metal, -w / 2 + 0.1, 0.06, 0, 8);
      addCylinder(group, 0.1, 0.1, 0.06, palette.metal, w / 2 - 0.1, 0.06, 0, 8);
      break;
    }
    default: {
      addBox(group, w, h, d, palette.wood, 0, h / 2, 0);
      break;
    }
  }
  group.name = `prop:${prop.id}`;
  return group;
}

export function createInteriorRoom(room: InteriorRoomDef): InteriorRig {
  const group = new THREE.Group();
  group.name = `interior:${room.building_id}`;
  group.userData = { buildingId: room.building_id, roomId: canonicalizeRoomId(room.building_id) ?? room.building_id };
  const bounds = room.room_bounds;
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const wallHeight = room.wall_height ?? 3.1;
  const ambience = room.ambience ?? {
    floor_color: "#352D27",
    wall_color: "#2B2A33",
    trim_color: SCENE_PALETTE.copper,
    ceiling_color: SCENE_PALETTE.obsidian,
    light_color: SCENE_PALETTE.amber,
  };
  const wallT = 0.28;

  const floorMat = material(ambience.floor_color);
  const wallMat = material(ambience.wall_color, { rough: 0.95 });
  const trimMat = material(ambience.trim_color ?? SCENE_PALETTE.copper);
  const ceilingMat = material(ambience.ceiling_color ?? SCENE_PALETTE.obsidian);

  addBox(group, width + wallT * 2, 0.12, depth + wallT * 2, floorMat, cx, -0.06, cz);
  addBox(group, width + wallT * 2, 0.1, depth + wallT * 2, ceilingMat, cx, wallHeight + 0.05, cz);

  // Wanden: noord, west, oost en zuid met een vrij deurgat.
  addBox(group, width + wallT * 2, wallHeight, wallT, wallMat, cx, wallHeight / 2, bounds.minZ - wallT / 2);
  addBox(group, wallT, wallHeight, depth, wallMat, bounds.minX - wallT / 2, wallHeight / 2, cz);
  addBox(group, wallT, wallHeight, depth, wallMat, bounds.maxX + wallT / 2, wallHeight / 2, cz);

  const door = room.door ?? { x: room.exit_trigger.x, z: bounds.maxZ, width: 1.7, height: 2.25 };
  const gapHalf = Math.min(2.4, Math.max(0.8, door.width)) / 2;
  const southZ = bounds.maxZ + wallT / 2;
  const leftWidth = Math.max(0, door.x - gapHalf - bounds.minX);
  const rightWidth = Math.max(0, bounds.maxX - (door.x + gapHalf));
  if (leftWidth > 0.05) addBox(group, leftWidth, wallHeight, wallT, wallMat, bounds.minX + leftWidth / 2, wallHeight / 2, southZ);
  if (rightWidth > 0.05) addBox(group, rightWidth, wallHeight, wallT, wallMat, bounds.maxX - rightWidth / 2, wallHeight / 2, southZ);
  const lintelBottom = door.height ?? 2.25;
  addBox(
    group,
    gapHalf * 2 + 0.2,
    Math.max(0.1, wallHeight - lintelBottom),
    wallT,
    wallMat,
    door.x,
    lintelBottom + (wallHeight - lintelBottom) / 2,
    southZ,
  );
  addBox(group, 0.14, lintelBottom + 0.05, wallT + 0.08, trimMat, door.x - gapHalf - 0.07, lintelBottom / 2, southZ);
  addBox(group, 0.14, lintelBottom + 0.05, wallT + 0.08, trimMat, door.x + gapHalf + 0.07, lintelBottom / 2, southZ);
  addBox(group, gapHalf * 2 + 0.28, 0.08, 0.4, trimMat, door.x, lintelBottom + 0.07, southZ);

  // Licht.
  const lights: THREE.PointLight[] = [];
  const lightDefs =
    room.lights && room.lights.length > 0
      ? room.lights
      : [{ x: cx, y: wallHeight - 0.5, z: cz, color: ambience.light_color, intensity: 14, distance: 10 }];
  for (const def of lightDefs) {
    const color = def.color ?? ambience.light_color ?? SCENE_PALETTE.amber;
    const light = new THREE.PointLight(new THREE.Color(color), def.intensity ?? 12, def.distance ?? 9, 1.6);
    light.position.set(def.x, def.y, def.z);
    group.add(light);
    lights.push(light);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), material(color, { emissive: color, emissiveIntensity: 1.2 }));
    bulb.position.set(def.x, def.y, def.z);
    group.add(bulb);
  }

  // Props.
  for (const prop of room.props) {
    const holder = new THREE.Group();
    holder.position.set(prop.position[0], prop.position[1], prop.position[2]);
    holder.rotation.y = prop.rotation_y ?? prop.rotation?.[1] ?? 0;
    if (prop.scale) holder.scale.set(prop.scale[0], prop.scale[1], prop.scale[2]);
    const placeholder = createPropPlaceholder(prop);
    holder.add(placeholder);
    holder.userData.propId = prop.id;
    group.add(holder);

    // TRELLIS-GLB, indien aanwezig in de repo; anders blijft de placeholder staan.
    if (typeof window !== "undefined" && prop.model) {
      void (async () => {
        try {
          const mod = (await import("three/examples/jsm/loaders/GLTFLoader.js")) as unknown as {
            GLTFLoader?: new () => { loadAsync(url: string): Promise<{ scene: THREE.Object3D }> };
          };
          if (!mod.GLTFLoader) return;
          const gltf = await new mod.GLTFLoader().loadAsync(`/${prop.model.replace(/^\/+/, "")}`);
          const model = gltf.scene;
          model.position.set(0, 0, 0);
          holder.remove(placeholder);
          holder.add(model);
        } catch {
          // Geen GLB: placeholder blijft staan.
        }
      })();
    }
  }

  // Decoratieve TRELLIS-props (zonder interactie) op hun vaste plek in de kamer.
  for (const decor of room.decor ?? []) {
    const holder = new THREE.Group();
    holder.name = `decor:${decor.id}`;
    holder.position.set(decor.position[0], decor.position[1], decor.position[2]);
    holder.rotation.y = decor.rotation_y ?? 0;
    if (decor.scale !== undefined) holder.scale.setScalar(decor.scale);
    holder.userData.decorId = decor.id;
    holder.userData.asset = decor.asset;
    group.add(holder);
    void loadTrellisModel(decor.asset).then((model) => {
      if (model) holder.add(model);
    });
  }

  const dispose = (): void => {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const mat of mats) mat.dispose();
    });
    for (const light of lights) light.dispose();
    group.clear();
  };

  return { group, props: room.props, dispose };
}
