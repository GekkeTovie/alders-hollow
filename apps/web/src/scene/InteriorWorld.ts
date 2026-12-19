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

/* --------------------------- Rijke interieurafwerking -------------------------- */

interface RoomDetailArgs {
  wallHeight: number;
  width: number;
  depth: number;
  bounds: InteriorRoomDef["room_bounds"];
  door: { x: number; z: number; width: number; height?: number };
  gapHalf: number;
  wallT: number;
  ambience: NonNullable<InteriorRoomDef["ambience"]>;
}

/**
 * Voegt materiaalvariatie en detail toe aan een kale kamer: houten vloerplanken,
 * lambrisering met stijl en rail, kroonlijst, plafondbalken, hoge ramen,
 * wandlampen, een open deurblad en thema-details per gebouw. Alleen visueel;
 * de botsingen blijven exact uit buildRoomColliders komen.
 */
function addRoomDetails(group: THREE.Group, room: InteriorRoomDef, args: RoomDetailArgs): void {
  const { wallHeight, width, depth, bounds, door, gapHalf, wallT, ambience } = args;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const accent = ambience.light_color ?? SCENE_PALETTE.amber;
  const rawFloor = new THREE.Color(ambience.floor_color);
  const rawWall = new THREE.Color(ambience.wall_color);
  const rawTrim = new THREE.Color(ambience.trim_color ?? SCENE_PALETTE.copper);
  const hex = (c: THREE.Color): string => `#${c.getHexString()}`;

  const floorA = material(hex(rawFloor.clone().offsetHSL(0, 0.03, 0.045)), { rough: 0.78 });
  const floorB = material(hex(rawFloor.clone().offsetHSL(0, 0.01, -0.035)), { rough: 0.82 });
  const floorSeam = material(hex(rawFloor.clone().offsetHSL(0, 0, -0.09)), { rough: 0.9 });
  const wainscot = material(hex(rawTrim.clone().offsetHSL(0, 0.02, -0.05)), { rough: 0.72 });
  const wainscotDark = material(hex(rawTrim.clone().offsetHSL(0, 0.01, -0.14)), { rough: 0.78 });
  const rail = material(hex(rawTrim.clone().offsetHSL(0, 0.04, 0.06)), { rough: 0.6 });
  const wallLight = material(hex(rawWall.clone().offsetHSL(0, 0.01, 0.06)), { rough: 0.94 });
  const wallDark = material(hex(rawWall.clone().offsetHSL(0, 0, -0.05)), { rough: 0.95 });
  const beamMat = material(hex(rawTrim.clone().offsetHSL(0, 0.01, -0.18)), { rough: 0.85 });
  const glowMat = material(accent, { emissive: accent, emissiveIntensity: 0.9, rough: 0.4 });
  const glassNight = material("#93A9CC", { rough: 0.25, emissive: "#5A6F96", emissiveIntensity: 0.55 });
  const paperMat = material("#D9CBA8", { rough: 0.9 });
  const inkMat = material("#2B2622", { rough: 0.9 });

  /* Vloerplanken: langs de kamer, om en om lichter/donkerder met smalle voegen. */
  const plankCount = Math.max(6, Math.round(width / 0.72));
  const plankWidth = width / plankCount;
  for (let i = 0; i < plankCount; i += 1) {
    const px = bounds.minX + plankWidth * (i + 0.5);
    addBox(group, plankWidth - 0.02, 0.03, depth, i % 2 === 0 ? floorA : floorB, px, 0.006, cz);
    addBox(group, 0.018, 0.032, depth, floorSeam, bounds.minX + plankWidth * i, 0.007, cz);
  }
  addBox(group, width, 0.035, 0.05, floorSeam, cx, 0.008, bounds.minZ + 0.04);
  addBox(group, width, 0.035, 0.05, floorSeam, cx, 0.008, bounds.maxZ - 0.04);

  /* Lambrisering + stijlwerk op noord, west en oost. */
  const wainscotH = 1.02;
  const dadoY = wainscotH + 0.04;
  const innerNorth = bounds.minZ + 0.025;
  const innerWest = bounds.minX + 0.025;
  const innerEast = bounds.maxX - 0.025;
  addBox(group, width, wainscotH, 0.05, wainscot, cx, wainscotH / 2, innerNorth);
  addBox(group, 0.05, wainscotH, depth, wainscot, innerWest, wainscotH / 2, cz);
  addBox(group, 0.05, wainscotH, depth, wainscot, innerEast, wainscotH / 2, cz);
  const bayCount = Math.max(4, Math.round(width / 1.1));
  for (let i = 0; i <= bayCount; i += 1) {
    const px = bounds.minX + (width * i) / bayCount;
    addBox(group, 0.075, wainscotH, 0.065, wainscotDark, px, wainscotH / 2, innerNorth);
  }
  const sideBays = Math.max(4, Math.round(depth / 1.1));
  for (let i = 0; i <= sideBays; i += 1) {
    const pz = bounds.minZ + (depth * i) / sideBays;
    addBox(group, 0.065, wainscotH, 0.075, wainscotDark, innerWest, wainscotH / 2, pz);
    addBox(group, 0.065, wainscotH, 0.075, wainscotDark, innerEast, wainscotH / 2, pz);
  }
  addBox(group, width, 0.09, 0.09, rail, cx, dadoY, innerNorth + 0.01);
  addBox(group, 0.09, 0.09, depth, rail, innerWest + 0.01, dadoY, cz);
  addBox(group, 0.09, 0.09, depth, rail, innerEast - 0.01, dadoY, cz);
  addBox(group, width, 0.14, 0.07, wainscotDark, cx, 0.09, innerNorth + 0.005);
  addBox(group, 0.07, 0.14, depth, wainscotDark, innerWest + 0.005, 0.09, cz);
  addBox(group, 0.07, 0.14, depth, wainscotDark, innerEast - 0.005, 0.09, cz);
  addBox(group, width, 0.12, 0.12, rail, cx, wallHeight - 0.1, innerNorth + 0.02);
  addBox(group, 0.12, 0.12, depth, rail, innerWest + 0.02, wallHeight - 0.1, cz);
  addBox(group, 0.12, 0.12, depth, rail, innerEast - 0.02, wallHeight - 0.1, cz);

  /* Bovenwand: afwisselende panelen voor materiaalvariatie. */
  const upperH = wallHeight - wainscotH - 0.3;
  const upperY = wainscotH + 0.12 + upperH / 2;
  const panelW = Math.max(1.4, width / 6);
  for (let i = 0; i < 6; i += 1) {
    const px = bounds.minX + panelW * (i + 0.5);
    addBox(group, panelW - 0.12, upperH, 0.035, i % 2 === 0 ? wallLight : wallDark, px, upperY, innerNorth + 0.012);
  }
  const panelD = Math.max(1.4, depth / 5);
  for (let i = 0; i < 5; i += 1) {
    const pz = bounds.minZ + panelD * (i + 0.5);
    addBox(group, 0.035, upperH, panelD - 0.12, i % 2 === 0 ? wallLight : wallDark, innerWest + 0.012, upperY, pz);
    addBox(group, 0.035, upperH, panelD - 0.12, i % 2 === 0 ? wallDark : wallLight, innerEast - 0.012, upperY, pz);
  }

  /* Zuidwand naast de deur: lambrisering, rail en plint. */
  const southInner = bounds.maxZ - 0.025;
  const leftW = Math.max(0, door.x - gapHalf - bounds.minX);
  const rightW = Math.max(0, bounds.maxX - (door.x + gapHalf));
  for (const side of [-1, 1]) {
    const segW = side < 0 ? leftW : rightW;
    if (segW <= 0.08) continue;
    const segX = side < 0 ? bounds.minX + leftW / 2 : bounds.maxX - rightW / 2;
    addBox(group, segW, wainscotH, 0.05, wainscot, segX, wainscotH / 2, southInner);
    addBox(group, segW, 0.09, 0.09, rail, segX, dadoY, southInner - 0.01);
    addBox(group, segW, 0.14, 0.07, wainscotDark, segX, 0.09, southInner - 0.005);
    addBox(group, segW, 0.12, 0.12, rail, segX, wallHeight - 0.1, southInner - 0.02);
    const bays = Math.max(2, Math.round(segW / 1.05));
    for (let i = 0; i <= bays; i += 1) {
      const px = side < 0 ? bounds.minX + (leftW * i) / bays : door.x + gapHalf + (rightW * i) / bays;
      addBox(group, 0.075, wainscotH, 0.065, wainscotDark, px, wainscotH / 2, southInner);
    }
  }

  /* Plafondbalken en -lijst. */
  const beamCount = Math.max(4, Math.round(depth / 1.25));
  for (let i = 0; i <= beamCount; i += 1) {
    const pz = bounds.minZ + (depth * i) / beamCount;
    addBox(group, width, 0.16, 0.16, beamMat, cx, wallHeight - 0.08, pz);
  }
  addBox(group, 0.14, 0.16, depth, beamMat, bounds.minX + 0.07, wallHeight - 0.08, cz);
  addBox(group, 0.14, 0.16, depth, beamMat, bounds.maxX - 0.07, wallHeight - 0.08, cz);

  /* Hoge ramen op de west- en oostwand met kozijn en roeden. */
  for (const side of [-1, 1]) {
    const wallX = side < 0 ? bounds.minX + 0.02 : bounds.maxX - 0.02;
    for (const winZ of [-depth * 0.22, depth * 0.18]) {
      const wy = Math.min(wallHeight - 0.55, 2.38);
      addBox(group, 0.09, 1.0, 1.55, beamMat, wallX, wy, winZ);
      addBox(group, 0.1, 0.78, 1.3, glassNight, wallX - side * 0.012, wy, winZ);
      addBox(group, 0.12, 0.06, 1.32, beamMat, wallX - side * 0.03, wy, winZ);
      addBox(group, 0.12, 0.8, 0.06, beamMat, wallX - side * 0.03, wy, winZ);
      addBox(group, 0.16, 0.08, 1.7, rail, wallX - side * 0.05, wy - 0.54, winZ);
    }
  }

  /* Wandlampen (sconces) op de korte en lange wanden. */
  const sconces: Array<[number, number, "x" | "z"]> = [
    [cx, innerNorth + 0.06, "x"],
    [innerWest + 0.06, cz, "z"],
    [innerEast - 0.06, cz, "z"],
  ];
  for (const [sx, sz, axis] of sconces) {
    const y = 2.02;
    if (axis === "x") addBox(group, 0.14, 0.22, 0.08, rail, sx, y, sz);
    else addBox(group, 0.08, 0.22, 0.14, rail, sx, y, sz);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), glowMat);
    bulb.position.set(axis === "x" ? sx : sx + (sx < cx ? 0.07 : -0.07), y + 0.02, axis === "x" ? sz + 0.06 : sz);
    group.add(bulb);
    if (axis === "x") addBox(group, 0.2, 0.05, 0.12, beamMat, sx, y + 0.16, sz);
    else addBox(group, 0.12, 0.05, 0.2, beamMat, sx, y + 0.16, sz);
  }

  /* Open deurblad, tegen de binnenmuur aan de linkerkant. */
  const doorLeafW = Math.min(1.25, gapHalf * 1.45);
  const leafH = (door.height ?? 2.25) - 0.16;
  const leaf = new THREE.Group();
  leaf.position.set(door.x - gapHalf + 0.04, leafH / 2 + 0.04, bounds.maxZ - 0.16);
  leaf.rotation.y = -0.32;
  addBox(leaf, 0.09, leafH, doorLeafW, wainscot, 0, 0, -doorLeafW / 2);
  addBox(leaf, 0.11, 0.16, doorLeafW, wainscotDark, 0, leafH / 2 - 0.12, -doorLeafW / 2);
  addBox(leaf, 0.11, 0.16, doorLeafW, wainscotDark, 0, -leafH / 2 + 0.12, -doorLeafW / 2);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), material(SCENE_PALETTE.copper));
  knob.position.set(0.09, 0, -doorLeafW + 0.16);
  leaf.add(knob);
  group.add(leaf);

  /* Hangende lampenkappen rond de bestaande lichtpunten. */
  for (const def of room.lights ?? []) {
    addCylinder(group, 0.02, 0.02, Math.max(0.1, wallHeight - def.y - 0.2), beamMat, def.x, wallHeight - 0.16, def.z, 6);
    addCylinder(group, 0.2, 0.34, 0.22, rail, def.x, def.y + 0.14, def.z, 10);
  }

  /* Themadetails per gebouw (geen nieuwe botsingen, alleen sfeer). */
  const building = room.building_id;
  if (building === "roost") {
    for (let i = 0; i < 3; i += 1) {
      const fx = cx - 1.4 + i * 1.4;
      addBox(group, 0.72, 0.52, 0.06, rail, fx, 1.86, innerNorth + 0.04);
      addBox(group, 0.56, 0.36, 0.03, i % 2 === 0 ? paperMat : glowMat, fx, 1.86, innerNorth + 0.075);
    }
    addBox(group, 0.16, 0.06, 2.0, rail, innerWest + 0.08, 1.62, -2.6);
    for (let i = 0; i < 6; i += 1) {
      addBox(group, 0.1, 0.3 + (i % 3) * 0.05, 0.24, i % 2 === 0 ? wainscot : paperMat, innerWest + 0.13, 1.8, -3.4 + i * 0.3);
    }
  } else if (building === "atelier") {
    for (let i = 0; i < 5; i += 1) {
      const hx = -3.6 + i * 1.5;
      addCylinder(group, 0.02, 0.02, 0.42, inkMat, hx, wallHeight - 0.38, -2.2, 6);
      addCylinder(group, 0.14, 0.04, 0.36, material(i % 2 === 0 ? "#5E7F4A" : "#8A7A3C"), hx, wallHeight - 0.68, -2.2, 7);
    }
    addBox(group, 0.16, 0.06, 2.4, rail, innerEast - 0.1, 1.72, 1.2);
    for (let i = 0; i < 5; i += 1) {
      addCylinder(group, 0.07, 0.09, 0.24, i % 2 === 0 ? material("#6FA8A0", { rough: 0.3 }) : glassNight, innerEast - 0.16, 1.88, 0.2 + i * 0.46, 8);
    }
    addBox(group, 0.06, 1.1, 1.7, inkMat, innerEast - 0.05, 1.78, -2.9);
    for (let i = 0; i < 4; i += 1) {
      addBox(group, 0.02, 0.04, 1.1 - i * 0.14, paperMat, innerEast - 0.085, 2.1 - i * 0.2, -2.7 + (i % 2) * 0.2);
    }
  } else if (building === "terminal") {
    for (let i = 0; i < 3; i += 1) {
      addBox(group, width - 0.4, 0.07, 0.08, beamMat, cx, wallHeight - 0.36 - i * 0.07, innerNorth + 0.07);
      addBox(group, 0.08, 0.07, depth - 0.4, beamMat, innerEast - 0.07, wallHeight - 0.36 - i * 0.07, cz);
    }
    addBox(group, 0.08, 0.9, 1.35, beamMat, innerWest + 0.06, 1.95, -1.9);
    addBox(group, 0.05, 0.72, 1.14, material(SCENE_PALETTE.cyan, { emissive: SCENE_PALETTE.cyan, emissiveIntensity: 0.65 }), innerWest + 0.1, 1.95, -1.9);
    for (let i = 0; i < 7; i += 1) {
      addBox(group, 0.02, 0.14, 0.14, i % 2 === 0 ? paperMat : glowMat, innerEast - 0.055, 1.7 + (i % 3) * 0.2, -2.4 + i * 0.22);
    }
  } else if (building === "archive") {
    for (const px of [-3.3, 3.3]) addBox(group, 0.34, wallHeight - 0.2, 0.2, material("#5B5650"), px, wallHeight / 2, innerNorth + 0.06);
    for (const px of [bounds.minX + 0.6, bounds.maxX - 0.6]) addBox(group, 0.24, wallHeight - 0.2, 0.24, material("#5B5650"), px, wallHeight / 2, innerNorth + 0.04);
    for (const side of [-1, 1]) {
      const segW = Math.min(1.8, (side < 0 ? leftW : rightW) - 0.4);
      if (segW < 0.5) continue;
      const sx = side < 0 ? bounds.minX + leftW / 2 : bounds.maxX - rightW / 2;
      addBox(group, segW, 0.08, 0.3, beamMat, sx, 1.62, southInner + 0.02);
      addBox(group, segW, 0.08, 0.3, beamMat, sx, 2.02, southInner + 0.02);
      for (let i = 0; i < 5; i += 1) {
        addBox(group, 0.16, 0.3, 0.24, i % 2 === 0 ? wainscot : paperMat, sx - segW / 2 + 0.25 + i * ((segW - 0.4) / 4), 1.82, southInner + 0.05);
      }
    }
    const map = addBox(group, 0.04, 0.95, 1.5, paperMat, innerWest + 0.05, 2.05, 1.9);
    map.rotation.z = 0.02;
    for (let i = 0; i < 4; i += 1) addBox(group, 0.02, 0.03, 0.9 - i * 0.12, inkMat, innerWest + 0.08, 2.3 - i * 0.18, 1.9);
  } else if (building === "watchtower") {
    for (const pz of [-2.2, 0.2]) {
      addBox(group, 0.05, 1.1, 1.0, paperMat, innerWest + 0.05, 2.05, pz);
      addBox(group, 0.06, 0.06, 1.12, beamMat, innerWest + 0.07, 2.62, pz);
      addBox(group, 0.06, 0.06, 1.12, beamMat, innerWest + 0.07, 1.48, pz);
      for (let i = 0; i < 5; i += 1) {
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), glowMat);
        star.position.set(innerWest + 0.09, 1.75 + (i % 3) * 0.28, pz - 0.32 + i * 0.16);
        group.add(star);
      }
    }
    for (let i = 0; i < 9; i += 1) {
      const fx = bounds.minX + 0.6 + i * ((width - 1.2) / 8);
      const pennant = addBox(group, 0.22, 0.26, 0.03, i % 2 === 0 ? glowMat : wainscot, fx, wallHeight - 0.44 - Math.sin((i / 8) * Math.PI) * 0.16, innerNorth + 0.06);
      pennant.rotation.z = Math.PI / 4;
    }
    addBox(group, 0.06, 0.06, depth - 0.8, rail, innerEast - 0.1, 1.0, cz);
  } else if (building === "sound_corner") {
    const foam = material("#3A3542", { rough: 0.98 });
    for (const side of [-1, 1]) {
      const wallX = side < 0 ? innerWest + 0.05 : innerEast - 0.05;
      for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          addBox(group, 0.1, 0.4, 0.4, foam, wallX, 1.35 + row * 0.44, 1.4 + col * 0.46);
        }
      }
    }
    for (let i = 0; i < 8; i += 1) {
      const colors = ["#C1762F", "#7C3E3E", "#3E5470", "#5C8F86"];
      addBox(group, 0.06, 0.06, 0.62, beamMat, innerNorth + 0.06, 2.72, -2.5 + i * 0.7);
      addBox(group, 0.58, 0.58, 0.03, material(colors[i % colors.length]!), -3.8 + i * 1.08, 1.72, innerNorth + 0.05);
    }
  } else if (building === "museum_newsstand") {
    const marble = material("#8E8A83", { rough: 0.45 });
    addBox(group, width, 0.1, 0.09, marble, cx, 1.1, innerNorth + 0.04);
    addBox(group, 0.09, 0.1, depth, marble, innerWest + 0.04, 1.1, cz);
    for (let i = 0; i < 4; i += 1) {
      const fx = -3.6 + i * 2.4;
      addBox(group, 1.05, 0.78, 0.06, rail, fx, 2.1, innerNorth + 0.04);
      addBox(group, 0.84, 0.56, 0.03, i % 2 === 0 ? paperMat : glowMat, fx, 2.14, innerNorth + 0.075);
      addBox(group, 0.42, 0.08, 0.04, material(SCENE_PALETTE.copper), fx, 1.62, innerNorth + 0.08);
    }
    for (const side of [-1, 1]) {
      const segW = Math.min(2.2, (side < 0 ? leftW : rightW) - 0.2);
      if (segW < 0.6) continue;
      const startX = side < 0 ? bounds.minX + (leftW - segW) / 2 : door.x + gapHalf + (rightW - segW) / 2;
      for (let i = 0; i < 7; i += 1) {
        addBox(group, segW / 7 - 0.03, 0.26, 0.24, i % 2 === 0 ? material("#B5533C") : paperMat, startX + (segW / 7) * (i + 0.5), wallHeight - 0.3, southInner - 0.06);
      }
    }
  }
  void wallT;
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

  // Rijke afwerking: planken, lambrisering, balken, ramen, lampen en thema-details.
  addRoomDetails(group, room, {
    wallHeight,
    width,
    depth,
    bounds,
    door: { x: door.x, z: door.z, width: door.width, height: door.height },
    gapHalf,
    wallT,
    ambience,
  });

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
