import * as THREE from "three";
import type { ExteriorCollisionConfig, TownLayout } from "@alders-hollow/shared";
import { groundHeightAt, mistGroundAt, pointInWater } from "@alders-hollow/shared";
import type { QualityLevel } from "@/lib/quality";
import type { WeatherVisual } from "./weatherVisual";
import { FogField } from "./fogField";

export interface GroundFogRig {
  group: THREE.Group;
  update(dt: number, elapsed: number, weather: WeatherVisual): void;
  setQuality(quality: QualityLevel): void;
  dispose(): void;
}

const GRID_COLS = 96;
const GRID_ROWS = 68;
const FOG_HEIGHT = 2.3;

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

interface QualityConfig {
  layers: number;
  segX: number;
  segZ: number;
  strength: number;
}

const QUALITY_CONFIG: Record<QualityLevel, QualityConfig> = {
  low: { layers: 6, segX: 36, segZ: 26, strength: 1.16 },
  medium: { layers: 9, segX: 54, segZ: 39, strength: 1.06 },
  high: { layers: 12, segX: 74, segZ: 54, strength: 1 },
};

const VERTEX_SHADER = /* glsl */ `
uniform float uTime;
attribute float aHeight;
varying vec3 vWorld;
varying float vHeight;
varying float vDist;
void main() {
  vec3 p = position;
  float billow = sin(p.x * 0.22 + uTime * 0.5 + aHeight * 3.4) * 0.07
    + sin(p.z * 0.29 - uTime * 0.38 + aHeight * 5.1) * 0.055;
  p.y += aHeight * ${FOG_HEIGHT.toFixed(2)} + billow;
  vWorld = p;
  vHeight = aHeight;
  vDist = distance(cameraPosition, p);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uDensity;
uniform vec2 uMapMin;
uniform vec2 uMapSize;
uniform vec2 uWind;
uniform float uTime;
uniform float uStrength;
uniform vec3 uColor;
varying vec3 vWorld;
varying float vHeight;
varying float vDist;

float hash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
    mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec2 uv = (vWorld.xz - uMapMin) / uMapSize;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
  // Hogere lagen lopen iets achter op de wind: dat geeft gelaagd volume.
  vec2 shear = uWind * vHeight * 0.018;
  vec2 luv = clamp(uv - shear, vec2(0.002), vec2(0.998));
  vec4 field = texture2D(uDensity, luv);
  float dens = field.r;

  // Obstakels hebben in het dichtheidsveld dichtheid 0; de bilineaire
  // filtering laat de mist daar vanzelf soepel omheen verdwijnen.
  float n1 = noise2(vWorld.xz * 0.16 - uWind * uTime * 0.6 + vec2(vHeight * 4.0, vHeight * 2.0));
  float n2 = noise2(vWorld.xz * 0.37 - uWind * uTime * 0.95 + vec2(7.3 + vHeight * 2.0, 1.9));
  float billow = n1 * 0.65 + n2 * 0.35;
  float body = smoothstep(0.26, 0.8, billow * 0.85 + dens * 0.6);

  // Meer dichtheid onderaan, dunner naar de bovenkant van de mistlaag.
  float profile = mix(1.0, 0.18, vHeight) * (1.0 - smoothstep(0.78, 1.0, vHeight));
  float edge = smoothstep(0.0, 0.07, uv.x) * smoothstep(0.0, 0.07, 1.0 - uv.x)
    * smoothstep(0.0, 0.07, uv.y) * smoothstep(0.0, 0.07, 1.0 - uv.y);
  float alpha = uStrength * profile * edge * (0.008 + 0.034 * body) * (0.5 + dens);
  alpha *= smoothstep(0.7, 4.5, vDist);
  alpha *= 1.0 - smoothstep(110.0, 190.0, vDist);
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

function buildFogGeometry(
  town: TownLayout,
  bounds: TownLayout["bounds"],
  config: QualityConfig,
): THREE.BufferGeometry {
  const cols = config.segX + 1;
  const rows = config.segZ + 1;
  const perLayer = cols * rows;
  const total = perLayer * config.layers;
  const positions = new Float32Array(total * 3);
  const heights = new Float32Array(total);
  const indices = new Uint32Array(config.layers * config.segX * config.segZ * 6);
  let vi = 0;
  let ii = 0;
  for (let layer = 0; layer < config.layers; layer += 1) {
    const base = layer * perLayer;
    const aHeight = config.layers > 1 ? layer / (config.layers - 1) : 0;
    for (let j = 0; j < rows; j += 1) {
      const z = bounds.minZ + (j / config.segZ) * (bounds.maxZ - bounds.minZ);
      for (let i = 0; i < cols; i += 1) {
        const x = bounds.minX + (i / config.segX) * (bounds.maxX - bounds.minX);
        const y = mistGroundAt(town, x, z);
        positions[vi * 3] = x;
        positions[vi * 3 + 1] = y;
        positions[vi * 3 + 2] = z;
        heights[vi] = aHeight;
        vi += 1;
      }
    }
    for (let j = 0; j < config.segZ; j += 1) {
      for (let i = 0; i < config.segX; i += 1) {
        const a = base + j * cols + i;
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
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aHeight", new THREE.BufferAttribute(heights, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

function cellInsideCollider(collision: ExteriorCollisionConfig, x: number, z: number): boolean {
  for (const building of Object.values(collision.buildings)) {
    const f = building.footprint;
    if (x >= f.minX - 0.45 && x <= f.maxX + 0.45 && z >= f.minZ - 0.45 && z <= f.maxZ + 0.45) return true;
  }
  for (const c of collision.obstacles) {
    const height = c.height ?? 1.2;
    if (height < 1.2) continue;
    if (c.type === "circle") {
      if (c.radius >= 0.55 && Math.hypot(x - c.x, z - c.z) <= c.radius + 0.25) return true;
    } else if (
      Math.max(c.halfW, c.halfD) >= 0.8 &&
      Math.abs(x - c.x) <= c.halfW + 0.25 &&
      Math.abs(z - c.z) <= c.halfD + 0.25
    ) {
      return true;
    }
  }
  return false;
}

export function createGroundFog(
  town: TownLayout,
  collision: ExteriorCollisionConfig,
  initialQuality: QualityLevel = "high",
): GroundFogRig {
  const bounds = town.bounds;
  const cols = GRID_COLS;
  const rows = GRID_ROWS;
  const target = new Float32Array(cols * rows);
  const mask = new Uint8Array(cols * rows);
  const cellW = (bounds.maxX - bounds.minX) / (cols - 1);
  const cellH = (bounds.maxZ - bounds.minZ) / (rows - 1);
  const base = town.terrain?.base ?? 0.5;
  for (let j = 0; j < rows; j += 1) {
    const z = bounds.minZ + j * cellH;
    for (let i = 0; i < cols; i += 1) {
      const x = bounds.minX + i * cellW;
      const idx = j * cols + i;
      const blocked = cellInsideCollider(collision, x, z);
      mask[idx] = blocked ? 1 : 0;
      if (blocked) {
        target[idx] = 0;
        continue;
      }
      const ground = groundHeightAt(town, x, z);
      const lowland = Math.max(0.12, Math.min(1, 1 - (ground - base) / 5.2));
      const water = pointInWater(town, x, z, 0.2) ? 0.2 : 0;
      const patches =
        valueNoise(x * 0.055 + 3.1, z * 0.055 - 1.7) * 0.65 + valueNoise(x * 0.14, z * 0.14) * 0.35;
      const patchMask = Math.max(0, Math.min(1, (patches - 0.32) / 0.5));
      const edge = Math.min(x - bounds.minX, bounds.maxX - x, z - bounds.minZ, bounds.maxZ - z);
      const fade = Math.max(0, Math.min(1, edge / 7));
      target[idx] = Math.max(0, Math.min(1, (0.04 + 0.62 * patchMask * (0.3 + 0.7 * lowland)) * fade + water * fade));
    }
  }
  const field = new FogField({
    bounds: { minX: bounds.minX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ },
    cols,
    rows,
    initial: target,
    target,
    mask,
  });
  const pixels = new Uint8Array(cols * rows * 4);
  field.paint(pixels);
  const densityTexture = new THREE.DataTexture(pixels, cols, rows, THREE.RGBAFormat);
  densityTexture.minFilter = THREE.LinearFilter;
  densityTexture.magFilter = THREE.LinearFilter;
  densityTexture.wrapS = THREE.ClampToEdgeWrapping;
  densityTexture.wrapT = THREE.ClampToEdgeWrapping;
  densityTexture.unpackAlignment = 1;
  densityTexture.needsUpdate = true;

  const group = new THREE.Group();
  group.name = "weather-ground-fog";
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uDensity: { value: densityTexture },
      uMapMin: { value: new THREE.Vector2(bounds.minX, bounds.minZ) },
      uMapSize: { value: new THREE.Vector2(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) },
      uWind: { value: new THREE.Vector2(0.6, 0.2) },
      uTime: { value: 0 },
      uStrength: { value: 0 },
      uColor: { value: new THREE.Color("#B7C6D4") },
    },
  });

  let quality: QualityLevel = initialQuality;
  let geometry = buildFogGeometry(town, bounds, QUALITY_CONFIG[quality]);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "ground-fog-layers";
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  group.add(mesh);
  const nightColor = new THREE.Color("#8FA2B7");
  const dayColor = new THREE.Color("#CDD8E2");

  const update = (dt: number, elapsed: number, weather: WeatherVisual): void => {
    const angle = 0.62 + Math.sin(elapsed * 0.032) * 0.32;
    const speed = 0.5 + weather.wind * 2.8;
    const windX = Math.cos(angle) * speed;
    const windZ = Math.sin(angle) * speed;
    if (group.visible) {
      field.step(dt, windX, windZ);
      field.paint(pixels);
      densityTexture.needsUpdate = true;
    }
    const u = material.uniforms;
    (u.uWind!.value as THREE.Vector2).set(windX, windZ);
    u.uTime!.value = elapsed;
    u.uStrength!.value = Math.max(0, Math.min(1, weather.fog * 1.15)) * QUALITY_CONFIG[quality].strength;
    const night = Math.max(0, Math.min(1, weather.nightFactor));
    (u.uColor!.value as THREE.Color).copy(dayColor).lerp(nightColor, night);
  };

  const setQuality = (next: QualityLevel): void => {
    if (next === quality) return;
    quality = next;
    const old = geometry;
    geometry = buildFogGeometry(town, bounds, QUALITY_CONFIG[quality]);
    mesh.geometry = geometry;
    old.dispose();
  };

  const dispose = (): void => {
    geometry.dispose();
    material.dispose();
    densityTexture.dispose();
    group.clear();
  };

  return { group, update, setQuality, dispose };
}
