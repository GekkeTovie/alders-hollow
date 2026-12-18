import * as THREE from "three";
import type { QualityLevel, WeatherVisual } from "./weatherVisual";

export interface LightShaftsInput {
  minute: number;
  weather: WeatherVisual;
  cameraPosition: THREE.Vector3;
  quality: QualityLevel;
  nightFactor: number;
}

export interface LightShafts {
  group: THREE.Group;
  update(input: LightShaftsInput): void;
  dispose(): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const SHAFT_OFFSETS: readonly [number, number][] = [
  [-5, 1],
  [3, -3],
  [6, 2],
  [-2, 4],
];

/**
 * Cheap additive light shafts for low sun (sunrise/sunset). No ray-marching:
 * a few large open cones angled along the sun direction fade with cloud cover,
 * rain and quality level.
 */
export function createLightShafts(): LightShafts {
  const group = new THREE.Group();
  group.name = "weather-light-shafts";

  const geometry = new THREE.ConeGeometry(4.2, 30, 6, 1, true);
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#FFD7A0"),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  const shafts: THREE.Mesh[] = SHAFT_OFFSETS.map((_, index) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `light-shaft:${index}`;
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });

  const sunDir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const position = new THREE.Vector3();

  const update = (input: LightShaftsInput): void => {
    const { minute, weather, cameraPosition, quality } = input;
    const m = Number.isFinite(minute) ? ((minute % 1440) + 1440) % 1440 : 720;
    const angle = ((m - 360) / 720) * Math.PI;
    const elevation = Math.sin(angle);
    const lowSun = Math.max(0, 1 - Math.abs(elevation) / 0.36);
    const intensity = lowSun * (1 - weather.cloudCover * 0.82) * (1 - weather.rain * 0.7);
    const maxShafts = quality === "low" ? 0 : quality === "medium" ? 2 : shafts.length;
    const visible = maxShafts > 0 && elevation > -0.12 && intensity > 0.03;

    material.opacity = visible ? 0.055 * intensity * (quality === "medium" ? 0.65 : 1) : 0;
    if (!visible) {
      for (const shaft of shafts) shaft.visible = false;
      return;
    }

    sunDir.set(-Math.cos(angle) * 0.78, elevation, -0.32 - 0.28 * Math.cos(angle)).normalize();
    right.crossVectors(sunDir, UP);
    if (right.lengthSq() < 0.0001) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(right, sunDir).normalize();
    quaternion.setFromUnitVectors(UP, sunDir);

    for (let i = 0; i < shafts.length; i += 1) {
      const shaft = shafts[i]!;
      const show = i < maxShafts;
      shaft.visible = show;
      if (!show) continue;
      const offset = SHAFT_OFFSETS[i]!;
      position
        .copy(cameraPosition)
        .addScaledVector(sunDir, 26)
        .addScaledVector(right, offset[0])
        .addScaledVector(up, offset[1]);
      shaft.position.copy(position);
      shaft.quaternion.copy(quaternion);
    }
  };

  const dispose = (): void => {
    geometry.dispose();
    material.dispose();
    group.clear();
  };

  return { group, update, dispose };
}
