import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { QualityLevel } from "./weatherVisual";
import { VolumetricFogPass, type VolumetricFogAtmosphere } from "./VolumetricFog";

export interface PostFX {
  render(dt: number): void;
  setSize(width: number, height: number): void;
  setQuality(quality: QualityLevel): void;
  /** Update the depth-aware volumetric fog for this frame. */
  setAtmosphere(atmosphere: VolumetricFogAtmosphere): void;
  dispose(): void;
  readonly quality: QualityLevel;
}

const VIGNETTE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0.24 },
    uAspect: { value: 1.6 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uAspect;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 p = vUv * 2.0 - 1.0;
      p.x *= uAspect;
      float r = length(p) / 1.35;
      float vig = smoothstep(0.55, 1.3, r) * uStrength;
      base.rgb *= 1.0 - vig;
      gl_FragColor = base;
    }
  `,
};

const BLOOM_SETTINGS: Record<QualityLevel, { strength: number; radius: number; threshold: number; resolutionScale: number }> = {
  low: { strength: 0, radius: 0.4, threshold: 0.9, resolutionScale: 0.5 },
  high: { strength: 0.15, radius: 0.34, threshold: 0.9, resolutionScale: 1 },
  medium: { strength: 0.1, radius: 0.3, threshold: 0.92, resolutionScale: 0.5 },
};

/**
 * Post chain: RenderPass (with a depth texture) -> volumetric ground fog ->
 * UnrealBloomPass -> subtle vignette -> OutputPass. OutputPass applies the
 * renderer's ACES tone mapping and sRGB conversion.
 *
 * Every quality uses the composer because the depth-aware fog pass is part of
 * the look on all levels; low skips bloom/vignette and uses fewer fog steps.
 */
export function createPostFX(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialQuality: QualityLevel,
): PostFX {
  let quality: QualityLevel = initialQuality;
  let width = 1;
  let height = 1;

  const sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    depthTexture: new THREE.DepthTexture(1, 1),
  });
  sceneTarget.texture.name = "PostFX.scene";
  const composer = new EffectComposer(renderer, sceneTarget);
  const renderPass = new RenderPass(scene, camera);
  const fogPass = new VolumetricFogPass(camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.4, 0.86);
  const vignettePass = new ShaderPass(VIGNETTE_SHADER);
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(fogPass);
  composer.addPass(bloomPass);
  composer.addPass(vignettePass);
  composer.addPass(outputPass);

  const applyQualityFlags = (): void => {
    const bloom = quality !== "low";
    bloomPass.enabled = bloom;
    vignettePass.enabled = bloom;
    fogPass.uniforms.uSteps!.value = quality === "high" ? 16 : quality === "medium" ? 12 : 8;
  };

  const applySize = (): void => {
    const pixelRatio = renderer.getPixelRatio();
    const safeWidth = Math.max(1, Math.floor(width));
    const safeHeight = Math.max(1, Math.floor(height));
    composer.setPixelRatio(pixelRatio);
    composer.setSize(safeWidth, safeHeight);
    const settings = BLOOM_SETTINGS[quality];
    bloomPass.strength = settings.strength;
    bloomPass.radius = settings.radius;
    bloomPass.threshold = settings.threshold;
    const renderWidth = Math.max(1, Math.round(safeWidth * pixelRatio));
    const renderHeight = Math.max(1, Math.round(safeHeight * pixelRatio));
    // UnrealBloomPass halves its own mips, so scaling here gives a cheaper
    // bloom on medium without touching the full-resolution scene target.
    bloomPass.setSize(
      Math.max(1, Math.round(renderWidth * settings.resolutionScale)),
      Math.max(1, Math.round(renderHeight * settings.resolutionScale)),
    );
    vignettePass.uniforms.uStrength!.value = quality === "high" ? 0.24 : 0.18;
    vignettePass.uniforms.uAspect!.value = safeWidth / safeHeight;
  };

  const setQuality = (next: QualityLevel): void => {
    quality = next;
    applyQualityFlags();
    applySize();
  };

  const setSize = (nextWidth: number, nextHeight: number): void => {
    width = nextWidth;
    height = nextHeight;
    applySize();
  };

  const setAtmosphere = (atmosphere: VolumetricFogAtmosphere): void => {
    fogPass.setAtmosphere(atmosphere);
  };

  const render = (dt: number): void => {
    composer.render(dt);
  };

  const dispose = (): void => {
    renderPass.dispose?.();
    fogPass.dispose();
    bloomPass.dispose();
    vignettePass.dispose();
    outputPass.dispose();
    composer.dispose();
    sceneTarget.depthTexture?.dispose();
  };

  // Initial sizing from the renderer's current canvas size.
  const size = renderer.getSize(new THREE.Vector2());
  setSize(size.x || 1, size.y || 1);
  setQuality(initialQuality);

  return {
    render,
    setSize,
    setQuality,
    setAtmosphere,
    dispose,
    get quality() {
      return quality;
    },
  };
}
