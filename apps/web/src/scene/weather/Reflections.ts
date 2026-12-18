import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import type { QualityLevel } from "./weatherVisual";

export interface ReflectionsInput {
  wetness: number;
  elapsed: number;
  quality: QualityLevel;
  minute: number;
  nightFactor: number;
}

export interface Reflections {
  group: THREE.Group;
  update(input: ReflectionsInput): void;
  setQuality(quality: QualityLevel): void;
  dispose(): void;
}

export interface WaterZone {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

const DEFAULT_WATER_ZONES: readonly WaterZone[] = [{ x: -5.4, z: 15.7, rx: 3.6, rz: 1.9 }];
const BASE_COLOR = new THREE.Color("#6F7F8C");

function textureSizeFor(quality: QualityLevel): number {
  return quality === "high" ? 512 : quality === "medium" ? 256 : 0;
}

/**
 * Cheap planar mirror for the pond. High uses a 512px reflection target,
 * medium 256px and low turns reflections off entirely to keep mobile cheap.
 */
export function createReflections(waterZones?: readonly WaterZone[]): Reflections {
  const zones = waterZones && waterZones.length > 0 ? waterZones : DEFAULT_WATER_ZONES;
  const group = new THREE.Group();
  group.name = "weather-reflections";

  let quality: QualityLevel = "high";
  let builtSize = -1;
  let meshes: Reflector[] = [];
  const tinted = new THREE.Color();
  const nightTint = new THREE.Color("#B9C8D6");

  const disposeMeshes = (): void => {
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(material)) {
        for (const item of material) item.dispose();
      } else {
        material.dispose();
      }
      mesh.dispose();
    }
    meshes = [];
    builtSize = -1;
  };

  const build = (): void => {
    const size = textureSizeFor(quality);
    if (size === builtSize) return;
    disposeMeshes();
    builtSize = size;
    if (size === 0) {
      group.visible = false;
      return;
    }
    group.visible = true;
    for (const zone of zones) {
      const geometry = new THREE.CircleGeometry(1, 48);
      const reflector = new Reflector(geometry, {
        clipBias: 0.003,
        textureWidth: size,
        textureHeight: size,
        color: BASE_COLOR.getHex(),
        multisample: 0,
      });
      reflector.name = "pond-reflector";
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.set(zone.x, 0.095, zone.z);
      reflector.scale.set(zone.rx * 0.96, zone.rz * 0.96, 1);
      reflector.renderOrder = 1;
      const material = reflector.material as THREE.ShaderMaterial;
      material.depthWrite = false;
      material.uniforms.color!.value = BASE_COLOR.clone();
      group.add(reflector);
      meshes.push(reflector);
    }
  };

  const update = (input: ReflectionsInput): void => {
    if (input.quality !== quality) {
      quality = input.quality;
      build();
    }
    if (meshes.length === 0) return;
    const wetness = THREE.MathUtils.clamp(input.wetness, 0, 1);
    const night = THREE.MathUtils.clamp(input.nightFactor, 0, 1);
    // Darker in the night, a touch brighter and more mirror-like when wet.
    const brightness = (0.58 + 0.42 * (1 - night)) * (0.9 + 0.18 * wetness);
    tinted.copy(BASE_COLOR).lerp(nightTint, night * 0.25).multiplyScalar(brightness);
    const shimmer = 1 + 0.025 * Math.sin(input.elapsed * 1.3);
    tinted.multiplyScalar(shimmer);
    for (const mesh of meshes) {
      const material = mesh.material as THREE.ShaderMaterial;
      material.uniforms.color!.value.copy(tinted);
    }
  };

  const setQuality = (next: QualityLevel): void => {
    if (next === quality) return;
    quality = next;
    build();
  };

  const dispose = (): void => {
    disposeMeshes();
    group.clear();
  };

  build();

  return { group, update, setQuality, dispose };
}
