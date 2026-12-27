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

interface SignLine {
  text: string;
  y: number;
  size: number;
  color?: string;
  bold?: boolean;
  font?: string;
  align?: CanvasTextAlign;
  x?: number;
}

interface SignStyle {
  bg: string;
  border?: string;
  accent?: string;
  width?: number;
  height?: number;
  emissive?: string;
  pattern?: "disc" | "envelope" | "none";
}

/** Tekent een uithangbord, prijslijst of poster als CanvasTexture (alleen in de browser). */
function makeSignTexture(style: SignStyle, lines: SignLine[]): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = style.width ?? 512;
  canvas.height = style.height ?? 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = style.accent ?? "#FFB84C";
  ctx.lineWidth = Math.max(5, w * 0.018);
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
  ctx.fillStyle = style.accent ?? "#FFB84C";
  ctx.fillRect(w * 0.08, h * 0.07, w * 0.84, Math.max(2, h * 0.012));
  ctx.fillRect(w * 0.08, h * 0.91, w * 0.84, Math.max(2, h * 0.012));
  if (style.pattern === "disc") {
    ctx.beginPath();
    ctx.arc(w * 0.82, h * 0.3, w * 0.075, 0, Math.PI * 2);
    ctx.fillStyle = style.accent ?? "#FFF3DC";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w * 0.82, h * 0.3, w * 0.03, 0, Math.PI * 2);
    ctx.fillStyle = style.bg;
    ctx.fill();
    ctx.fillRect(w * 0.78, h * 0.22, w * 0.08, h * 0.025);
  } else if (style.pattern === "envelope") {
    ctx.strokeStyle = style.accent ?? "#FFF3DC";
    ctx.lineWidth = Math.max(4, w * 0.012);
    ctx.strokeRect(w * 0.76, h * 0.2, w * 0.15, h * 0.11);
    ctx.beginPath();
    ctx.moveTo(w * 0.76, h * 0.2);
    ctx.lineTo(w * 0.835, h * 0.27);
    ctx.lineTo(w * 0.91, h * 0.2);
    ctx.stroke();
  }
  ctx.textBaseline = "middle";
  for (const line of lines) {
    const weight = line.bold === false ? "" : "bold ";
    const family = line.font ?? "Georgia, serif";
    let fontSize = line.size;
    ctx.font = `${weight}${fontSize}px ${family}`;
    const maxWidth = w * 0.84;
    const measured = ctx.measureText(line.text).width;
    if (measured > maxWidth) {
      fontSize = Math.max(8, (fontSize * maxWidth) / measured);
      ctx.font = `${weight}${fontSize}px ${family}`;
    }
    ctx.fillStyle = line.color ?? "#FFF3DC";
    ctx.textAlign = line.align ?? "center";
    ctx.fillText(line.text, (line.x ?? 0.5) * w, line.y * h);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Wandbord met lijst; lokale +Z is de kijkrichting de kamer in. */
function addWallSign(
  parent: THREE.Object3D,
  width: number,
  height: number,
  style: SignStyle,
  lines: SignLine[],
  x: number,
  y: number,
  z: number,
  rotationY = 0,
  frameColor: string = SCENE_PALETTE.copper,
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = rotationY;
  parent.add(group);
  const frame = material(frameColor, { rough: 0.65 });
  addBox(group, width + 0.14, 0.09, 0.07, frame, 0, height / 2 + 0.02, 0);
  addBox(group, width + 0.14, 0.09, 0.07, frame, 0, -height / 2 - 0.02, 0);
  addBox(group, 0.09, height + 0.13, 0.07, frame, -width / 2 - 0.02, 0, 0);
  addBox(group, 0.09, height + 0.13, 0.07, frame, width / 2 + 0.02, 0, 0);
  const canvasWidth = style.width ?? (width / height > 2.5 ? 1024 : 512);
  const canvasHeight = style.height ?? Math.max(128, Math.round((canvasWidth * height) / width));
  const texture = makeSignTexture({ ...style, width: canvasWidth, height: canvasHeight }, lines);
  const mat = new THREE.MeshStandardMaterial({
    ...(texture ? { map: texture } : {}),
    color: texture ? "#FFFFFF" : style.bg,
    roughness: 0.78,
    emissive: new THREE.Color(style.emissive ?? style.accent ?? "#FFB84C"),
    ...(style.emissive && texture ? { emissiveMap: texture } : {}),
    emissiveIntensity: style.emissive ? 0.75 : 0.18,
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  face.position.z = 0.04;
  group.add(face);
  return group;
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
  } else if (building === "bank") {
    const brass = material("#B98A45", { rough: 0.35 });
    const brassDark = material("#7A5A2C", { rough: 0.45 });
    const bankStone = material("#3D434E", { rough: 0.9 });
    addWallSign(
      group, 3.4, 0.72,
      { bg: "#1B222D", accent: "#FFD27A", emissive: "#FFD27A" },
      [
        { text: "THE EMBER BANK", y: 0.4, size: 70, color: "#FFF3DC", font: "Georgia, serif" },
        { text: "SAVINGS · LEDGER · VAULT", y: 0.78, size: 27, color: "#FFD27A", font: "ui-monospace, monospace" },
      ],
      cx, 2.62, innerNorth + 0.12, 0, "#8A5A32",
    );
    // Round brass vault door on the west wall.
    for (const side of [-1, 1]) {
      addBox(group, 0.12, 2.2, 0.16, bankStone, innerWest + 0.1, 1.35, -1.0 + side * 1.05);
      addBox(group, 0.14, 0.18, 2.2, brass, innerWest + 0.13, 2.52, -1.0);
      addBox(group, 0.14, 0.18, 2.2, brass, innerWest + 0.13, 0.25, -1.0);
    }
    addBox(group, 0.06, 1.55, 1.55, brassDark, innerWest + 0.18, 1.38, -1.0);
    addBox(group, 0.08, 1.2, 1.2, brass, innerWest + 0.22, 1.38, -1.0);
    addBox(group, 0.1, 0.12, 0.95, brassDark, innerWest + 0.28, 1.38, -1.0);
    addBox(group, 0.1, 0.95, 0.12, brassDark, innerWest + 0.28, 1.38, -1.0);
    addCylinder(group, 0.14, 0.14, 0.1, brass, innerWest + 0.34, 1.38, -1.0, 12).rotation.z = Math.PI / 2;
    // Brass grille and ledger shelf behind the counter.
    addBox(group, 3.0, 0.1, 0.35, brass, 2.7, 2.05, innerNorth + 0.25);
    for (let i = 0; i < 7; i += 1) {
      addBox(group, 0.06, 0.95, 0.06, brassDark, 1.4 + i * 0.43, 1.55, innerNorth + 0.14);
    }
    addBox(group, 0.8, 0.05, 0.55, paperMat, 2.7, 1.36, -3.5);
    addBox(group, 0.75, 0.035, 0.5, material("#D7C8A3", { rough: 0.95 }), 2.75, 1.39, -3.48);
  } else if (building === "terminal") {
    const tWood = material("#6B4A2F", { rough: 0.78 });
    const tWoodDark = material("#3A2A1E", { rough: 0.85 });
    const tWoodLight = material("#9A6B3F", { rough: 0.72 });
    const tTeal = material("#2F4C45", { rough: 0.7 });
    const tTealPaint = material("#486C60", { rough: 0.75 });
    const tCream = material("#E3D7B8", { rough: 0.9 });
    const tBrass = material("#C1762F", { rough: 0.42 });
    const tMetal = material("#3E4047", { rough: 0.5 });
    const tCase = material("#333A3D", { rough: 0.6 });
    const tScreen = material("#5CE28D", { emissive: "#5CE28D", emissiveIntensity: 1.8, rough: 0.35 });
    const tScreenLine = material("#D8FFE4", { emissive: "#5CE28D", emissiveIntensity: 1.3, rough: 0.4 });
    const tClothTeal = material("#3E6E68", { rough: 0.92 });
    const tClothRust = material("#7C4A3A", { rough: 0.92 });
    const tCable = material("#1C1D20", { rough: 0.8 });

    /* Vloerkleed van de ingang naar de terminalrij. */
    addBox(group, 4.9, 0.022, 4.1, material("#6B3A32", { rough: 0.96 }), 0, 0.038, 0.55);
    addBox(group, 4.56, 0.012, 3.76, tTeal, 0, 0.052, 0.55);
    for (let i = 0; i < 5; i += 1) {
      addBox(group, 0.56, 0.01, 3.76, i % 2 === 0 ? tTealPaint : material("#27413D", { rough: 0.96 }), -1.72 + i * 0.86, 0.058, 0.55);
    }
    for (const side of [-1, 1]) {
      addBox(group, 4.9, 0.016, 0.1, tBrass, 0, 0.058, 0.55 + side * 1.93);
      addBox(group, 0.1, 0.016, 4.1, tBrass, side * 2.4, 0.058, 0.55);
    }
    for (let i = 0; i < 3; i += 1) {
      const d = addBox(group, 0.62, 0.014, 0.62, i === 1 ? tCream : material("#D08A4A", { rough: 0.9 }), -1.72 + i * 1.72, 0.066, 0.55);
      d.rotation.y = Math.PI / 4;
    }

    /* Uithangbord, posters en prijslijst. */
    addWallSign(
      group, 4.6, 0.58,
      { bg: "#14211F", accent: "#5CE28D", emissive: "#5CE28D" },
      [
        { text: "THE OLD TERMINAL", y: 0.38, size: 64, color: "#FFF3DC", font: "Georgia, serif" },
        { text: "INTERNET CAFE · OPEN LATE", y: 0.78, size: 25, color: "#5CE28D", font: "ui-monospace, monospace" },
      ],
      cx, 2.66, innerNorth + 0.12, 0, "#8A5A32",
    );
    addWallSign(
      group, 0.92, 1.05,
      { bg: "#B56A34", accent: "#FFF3DC", pattern: "disc" },
      [
        { text: "FLOPPY", y: 0.26, size: 44, color: "#FFF3DC" },
        { text: "DISKS", y: 0.44, size: 44, color: "#FFF3DC" },
        { text: "3 c EACH", y: 0.72, size: 26, color: "#2A211C", font: "ui-monospace, monospace" },
        { text: "NEW 3.5\" STOCK", y: 0.86, size: 16, color: "#2A211C", font: "ui-monospace, monospace" },
      ],
      -3.72, 2.12, innerNorth + 0.12, 0, "#6B4A2F",
    );
    addWallSign(
      group, 0.92, 1.05,
      { bg: "#2E5A73", accent: "#FFF3DC", pattern: "envelope" },
      [
        { text: "SEND AN", y: 0.28, size: 40, color: "#FFF3DC" },
        { text: "E-MAIL", y: 0.46, size: 40, color: "#FFF3DC" },
        { text: "IN MINUTES", y: 0.7, size: 24, color: "#FFD082", font: "ui-monospace, monospace" },
        { text: "ASK AT THE COUNTER", y: 0.85, size: 14, color: "#E3D7B8", font: "ui-monospace, monospace" },
      ],
      3.72, 2.12, innerNorth + 0.12, 0, "#6B4A2F",
    );
    addWallSign(
      group, 0.9, 1.05,
      { bg: "#3E6E68", accent: "#FFF3DC", pattern: "disc" },
      [
        { text: "STAY", y: 0.3, size: 46, color: "#FFF3DC" },
        { text: "ONLINE", y: 0.5, size: 46, color: "#FFF3DC" },
        { text: "OPEN LATE", y: 0.76, size: 24, color: "#FFD082", font: "ui-monospace, monospace" },
        { text: "TEA · MODEMS · FLOPPIES", y: 0.89, size: 13, color: "#E3D7B8", font: "ui-monospace, monospace" },
      ],
      -2.25, 2.12, southInner - 0.09, Math.PI, "#6B4A2F",
    );
    addWallSign(
      group, 0.9, 1.05,
      { bg: "#7C4A3A", accent: "#FFF3DC" },
      [
        { text: "TYPING", y: 0.28, size: 42, color: "#FFF3DC" },
        { text: "LESSONS", y: 0.46, size: 42, color: "#FFF3DC" },
        { text: "ALL AGES", y: 0.72, size: 24, color: "#FFD082", font: "ui-monospace, monospace" },
        { text: "ASK INSIDE", y: 0.86, size: 16, color: "#E3D7B8", font: "ui-monospace, monospace" },
      ],
      -3.75, 2.12, southInner - 0.09, Math.PI, "#6B4A2F",
    );
    addWallSign(
      group, 2.55, 1.08,
      { bg: "#1B2624", accent: "#FFB84C", width: 768, height: 340 },
      [
        { text: "PRICE LIST", y: 0.17, size: 46, color: "#FFD082", font: "Georgia, serif" },
        { text: "TERMINAL TIME · 15 MIN ... 2 c", y: 0.4, size: 25, color: "#E3D7B8", align: "left", x: 0.08, font: "ui-monospace, monospace" },
        { text: "TEA OR COFFEE ... 1 c", y: 0.56, size: 25, color: "#E3D7B8", align: "left", x: 0.08, font: "ui-monospace, monospace" },
        { text: "FLOPPY DISK ... 3 c", y: 0.72, size: 25, color: "#E3D7B8", align: "left", x: 0.08, font: "ui-monospace, monospace" },
        { text: "E-MAIL & PRINT ... 2 c", y: 0.88, size: 25, color: "#E3D7B8", align: "left", x: 0.08, font: "ui-monospace, monospace" },
      ],
      3.05, 2.12, southInner - 0.09, Math.PI, "#6B4A2F",
    );

    /* Twee extra terminalzuilen naast de hoofdbalie, met bureaus, CRT's en stoelen. */
    const buildStation = (sx: number, tint: string, chairMat: THREE.Material, chairYaw: number): void => {
      const sz = -3.78;
      addBox(group, 1.92, 0.08, 0.86, tWoodLight, sx, 0.94, sz);
      addBox(group, 0.12, 0.86, 0.74, tWoodDark, sx - 0.86, 0.45, sz);
      addBox(group, 0.12, 0.86, 0.74, tWoodDark, sx + 0.86, 0.45, sz);
      addBox(group, 1.68, 0.44, 0.06, tWood, sx, 0.68, sz + 0.37);
      addBox(group, 0.6, 0.7, 0.62, tTealPaint, sx + 0.48, 0.37, sz - 0.04);
      addBox(group, 0.04, 0.3, 0.4, material("#1A1C1E", { rough: 0.8 }), sx + 0.48, 0.37, sz + 0.29);
      addBox(group, 0.64, 0.1, 0.46, tWoodDark, sx, 0.99, sz - 0.08);
      addBox(group, 0.86, 0.54, 0.6, tCase, sx, 1.3, sz - 0.12);
      addBox(group, 0.7, 0.42, 0.04, material("#0F1513", { rough: 0.4 }), sx, 1.34, sz + 0.2);
      addBox(group, 0.62, 0.35, 0.02, tScreen, sx, 1.34, sz + 0.225);
      for (let i = 0; i < 5; i += 1) {
        addBox(group, 0.32 + (i % 3) * 0.08, 0.024, 0.012, tScreenLine, sx - 0.08, 1.46 - i * 0.055, sz + 0.238);
      }
      addBox(group, 0.58, 0.045, 0.2, tCream, sx, 0.995, sz + 0.22);
      for (let r = 0; r < 2; r += 1) {
        addBox(group, 0.48, 0.006, 0.14, material("#B7AB8C", { rough: 0.9 }), sx, 1.022, sz + 0.18 + r * 0.07);
      }
      addBox(group, 0.09, 0.035, 0.14, material("#C7B998", { rough: 0.7 }), sx + 0.38, 0.99, sz + 0.24);
      addBox(group, 0.34, 0.018, 0.38, tCream, sx - 0.68, 0.985, sz + 0.16);
      addBox(group, 0.2, 0.024, 0.22, material(tint, { rough: 0.7 }), sx - 0.68, 1.008, sz + 0.16);
      addCylinder(group, 0.06, 0.055, 0.12, tCream, sx - 0.42, 1.04, sz + 0.18, 10);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx + 0.48, 0.2, sz - 0.4),
        new THREE.Vector3(sx + 0.48, 0.06, sz - 0.75),
        new THREE.Vector3(sx + 0.3, 0.05, sz - 1.05),
      ]);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.02, 5, false), tCable));
      const chair = new THREE.Group();
      chair.position.set(sx + 0.05, 0, sz + 1.42);
      chair.rotation.y = chairYaw;
      group.add(chair);
      addBox(chair, 0.52, 0.09, 0.5, chairMat, 0, 0.47, 0);
      addBox(chair, 0.48, 0.48, 0.08, chairMat, 0, 0.74, 0.26);
      addBox(chair, 0.38, 0.32, 0.05, chairMat, 0, 0.76, 0.31);
      addCylinder(chair, 0.045, 0.045, 0.34, tMetal, 0, 0.26, 0, 8);
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2;
        const leg = addBox(chair, 0.36, 0.045, 0.055, tMetal, Math.cos(a) * 0.17, 0.08, Math.sin(a) * 0.17);
        leg.rotation.y = -a;
        addBox(chair, 0.06, 0.06, 0.06, tMetal, Math.cos(a) * 0.34, 0.04, Math.sin(a) * 0.34);
      }
    };
    buildStation(-3.25, "#4E8C8A", tClothTeal, 0.08);
    buildStation(3.25, "#B5533C", tClothRust, -0.1);

    /* Kabelbundels langs de plint en onder de bureaus. */
    const addCable = (pts: Array<[number, number, number]>, cableMat: THREE.Material = tCable, radius = 0.022): void => {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 26, radius, 5, false), cableMat));
    };
    addCable([
      [-3.25, 0.06, -4.28], [-1.6, 0.06, -4.29], [0, 0.06, -4.29], [1.8, 0.06, -4.29],
      [4.2, 0.06, -4.15], [4.28, 0.06, -2.2], [4.28, 0.06, -0.2], [4.35, 0.06, 1.0], [4.35, 0.06, 2.9],
    ]);
    addCable([[0.2, 0.06, -4.28], [-0.4, 0.05, -3.0], [-0.2, 0.045, -1.3], [-1.6, 0.05, 0.8], [-2.3, 0.06, 2.6]]);
    addCable([[3.25, 0.06, -4.28], [3.7, 0.06, -3.0], [3.8, 0.06, -1.2], [3.8, 0.06, 0.2]], material("#2B5A52", { rough: 0.8 }));
  } else if (building === "smithy") {
    const stoneBlock = material("#4B4E4A", { rough: 0.96 });
    const stoneBlockDark = material("#343736", { rough: 0.97 });
    const stoneBlockLight = material("#63665E", { rough: 0.94 });
    const soot = material("#131212", { rough: 1 });
    const sIron = material("#2E3035", { rough: 0.55 });
    const sEmber = material("#FF8A3C", { emissive: "#FF6A1A", emissiveIntensity: 1.6, rough: 0.5 });
    const stoneMats = [stoneBlock, stoneBlockDark, stoneBlockLight];

    /* Stenen plint langs de wanden in plaats van panelen. */
    for (let row = 0; row < 2; row += 1) {
      const y = 0.36 + row * 0.42;
      const n = 13;
      for (let i = 0; i < n; i += 1) {
        const w = (width - 0.1) / n - 0.035;
        addBox(group, w, 0.38, 0.06, stoneMats[(i + row) % 3]!, bounds.minX + 0.05 + ((width - 0.1) / n) * (i + 0.5), y, innerNorth + 0.075);
      }
      const m = 11;
      for (let i = 0; i < m; i += 1) {
        const d = (depth - 0.1) / m - 0.035;
        const pz = bounds.minZ + 0.05 + ((depth - 0.1) / m) * (i + 0.5);
        addBox(group, 0.06, 0.38, d, stoneMats[(i + row + 1) % 3]!, innerWest + 0.075, y, pz);
        addBox(group, 0.06, 0.38, d, stoneMats[(i + row + 2) % 3]!, innerEast - 0.075, y, pz);
      }
    }

    /* Stenen schouw en schoorsteen achter de smidsoven. */
    addBox(group, 2.65, wallHeight - 0.15, 0.2, stoneBlockDark, -3.7, (wallHeight - 0.15) / 2, innerNorth + 0.12);
    for (let row = 0; row < 5; row += 1) {
      const cols = row % 2 === 0 ? 5 : 4;
      for (let i = 0; i < cols; i += 1) {
        const w = 2.5 / cols - 0.04;
        addBox(group, w, 0.52, 0.07, stoneMats[(row + i) % 3]!, -3.7 - 1.25 + (2.5 / cols) * (i + 0.5) + (row % 2) * 0.12, 0.32 + row * 0.56, innerNorth + 0.24);
      }
    }
    addBox(group, 1.9, 1.15, 0.05, soot, -3.7, 2.35, innerNorth + 0.29);
    addBox(group, 0.85, 0.4, 0.07, stoneBlockLight, -3.7, 2.95, innerNorth + 0.3);
    addBox(group, 1.0, 0.12, 0.08, sIron, -3.7, 2.72, innerNorth + 0.32);

    /* Gereedschap aan de noordwand en kettingen naast de schouw. */
    for (let i = 0; i < 5; i += 1) {
      const hx = 2.55 + i * 0.4;
      addBox(group, 0.05, 0.18, 0.05, sIron, hx, 1.85, innerNorth + 0.09);
      if (i % 2 === 0) {
        addCylinder(group, 0.028, 0.03, 0.55, material("#6B4A2F", { rough: 0.8 }), hx, 1.48, innerNorth + 0.12, 6);
        addBox(group, 0.16, 0.11, 0.08, sIron, hx, 1.8, innerNorth + 0.12);
      } else {
        addBox(group, 0.05, 0.58, 0.04, sIron, hx - 0.03, 1.45, innerNorth + 0.12);
        addBox(group, 0.05, 0.58, 0.04, sIron, hx + 0.05, 1.45, innerNorth + 0.12);
        addBox(group, 0.14, 0.06, 0.06, sIron, hx + 0.01, 1.74, innerNorth + 0.12);
      }
    }
    for (let i = 0; i < 5; i += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.018, 5, 10, Math.PI * 1.35), sIron);
      ring.position.set(1.2 + i * 0.3, 2.55 - (i % 2) * 0.12, innerNorth + 0.12);
      ring.rotation.z = i * 0.6;
      group.add(ring);
    }
    const chain = addBox(group, 0.035, 1.1, 0.035, sIron, -2.25, 2.35, -2.4);
    chain.rotation.z = 0.08;
    addBox(group, 0.035, 0.8, 0.035, sIron, -2.0, 1.95, -2.4).rotation.z = -0.1;

    /* Gloeiende kolen in de hoek en een stapel ijzeren staven. */
    for (let i = 0; i < 8; i += 1) {
      const coal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12 + (i % 3) * 0.025, 0), i % 3 === 0 ? sEmber : material("#1E1C1B", { rough: 0.98 }));
      coal.position.set(3.8 + (i % 4) * 0.16, 0.1 + (i % 2) * 0.1, 3.5 + Math.floor(i / 4) * 0.18);
      group.add(coal);
    }
    for (let i = 0; i < 4; i += 1) {
      const bar = addBox(group, 1.5, 0.045, 0.045, i % 2 ? sIron : material("#555960", { rough: 0.45 }), 3.55, 0.1 + i * 0.05, 3.15 + i * 0.07);
      bar.rotation.y = 0.12;
    }
    for (let i = 0; i < 2; i += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 5, 14), sIron);
      ring.position.set(3.45, 1.95, -0.35);
      ring.rotation.y = Math.PI / 2;
      ring.rotation.x = i * 0.4;
      group.add(ring);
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

    /* Ruïne-kelder: stenen boog, lage steenblokken en mos tegen de wanden. */
    const ruinStone = material("#4A5047", { rough: 0.97 });
    const ruinStoneLight = material("#5E6659", { rough: 0.95 });
    const ruinStoneDark = material("#343A33", { rough: 0.98 });
    const moss = material("#3D5943", { rough: 1 });
    const mossLight = material("#567159", { rough: 1 });
    for (const sx of [-1.55, 1.55]) {
      for (let row = 0; row < 6; row += 1) {
        addBox(group, 0.36 + (row % 2) * 0.06, 0.48, 0.24, row % 2 ? ruinStone : ruinStoneDark, sx, 0.3 + row * 0.52, innerNorth + 0.1);
      }
    }
    for (let i = 0; i < 7; i += 1) {
      const a = Math.abs(i - 3) / 3;
      addBox(group, 0.5, 0.3, 0.26, i % 2 ? ruinStoneLight : ruinStone, -1.65 + i * 0.55, 3.0 - a * 0.18, innerNorth + 0.11);
    }
    for (let i = 0; i < 11; i += 1) {
      const w = 0.78 + (i % 3) * 0.1;
      addBox(group, w, 0.26, 0.1, i % 2 ? ruinStone : ruinStoneDark, -4.3 + i * 0.86, 0.3, innerNorth + 0.085);
      addBox(group, w, 0.2, 0.08, i % 2 ? ruinStoneLight : ruinStone, -4.3 + i * 0.86, 0.54, innerNorth + 0.085);
    }
    for (const side of [-1, 1]) {
      const wallX = side < 0 ? innerWest + 0.08 : innerEast - 0.08;
      for (let i = 0; i < 9; i += 1) {
        const pz = -3.6 + i * 0.9;
        addBox(group, 0.1, 0.28, 0.8 + (i % 2) * 0.08, (i + side) % 2 ? ruinStone : ruinStoneDark, wallX, 0.31, pz);
        addBox(group, 0.08, 0.2, 0.72, (i + side) % 2 ? ruinStoneLight : ruinStone, wallX, 0.55, pz);
      }
    }
    for (let i = 0; i < 6; i += 1) {
      const mx = -4.0 + i * 1.55;
      addBox(group, 0.7 + (i % 2) * 0.3, 0.02, 0.35, i % 2 ? moss : mossLight, mx, 0.03, -4.0 + (i % 2) * 0.3);
      addBox(group, 0.42, 0.12, 0.04, i % 2 ? mossLight : moss, mx + 0.3, 0.6 + (i % 3) * 0.25, innerNorth + 0.14);
    }
    for (const sx of [-4.4, 4.4]) {
      for (let i = 0; i < 4; i += 1) {
        addBox(group, 0.06, 0.5 - i * 0.09, 0.06, i % 2 ? moss : mossLight, sx + (i % 2) * 0.14, 2.65 - i * 0.22, innerNorth + 0.16);
      }
    }
    addBox(group, 0.06, 1.3, 0.06, moss, innerWest + 0.12, 2.0, -0.18);
    addBox(group, 0.06, 0.9, 0.06, mossLight, innerEast - 0.12, 1.95, -0.18);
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

    /* Teal kiosk-details: uithangbord en gestreepte luifel boven de vitrines. */
    const tealStripe = material("#264A46", { rough: 0.85 });
    const creamStripe = material("#D9CBA8", { rough: 0.92 });
    addWallSign(
      group, 4.4, 0.38,
      { bg: "#1F3838", accent: "#D9CBA8", emissive: "#7FD6C0", width: 768, height: 160 },
      [
        { text: "MICRO-MUSEUM & NEWSSTAND", y: 0.38, size: 48, color: "#FFF3DC", font: "Georgia, serif" },
        { text: "FOSSILS · POSTCARDS · COLD DRINKS", y: 0.74, size: 22, color: "#FFD082", font: "ui-monospace, monospace" },
      ],
      cx, 2.7, innerNorth + 0.12, 0, "#B87A3C",
    );
    for (let i = 0; i < 17; i += 1) {
      const stripX = bounds.minX + 0.45 + i * ((width - 0.9) / 16);
      addBox(group, (width - 0.9) / 16 - 0.025, 0.16, 0.14, i % 2 === 0 ? tealStripe : creamStripe, stripX, 2.43, innerNorth + 0.16);
      const scallop = addBox(group, 0.15, 0.15, 0.12, i % 2 === 0 ? tealStripe : creamStripe, stripX, 2.35, innerNorth + 0.16);
      scallop.rotation.z = Math.PI / 4;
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
      for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.emissiveMap?.dispose();
      mat.dispose();
    }
    });
    for (const light of lights) light.dispose();
    group.clear();
  };

  return { group, props: room.props, dispose };
}
