import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { QualityLevel } from "./weatherVisual";

export interface PostFX {
  render(dt: number): void;
  setSize(width: number, height: number): void;
  setQuality(quality: QualityLevel): void;
  dispose(): void;
  readonly quality: QualityLevel;
}

const VIGNETTE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0.28 },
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

const BLOOM_SETTINGS: Record<Exclude<QualityLevel, "low">, { strength: number; radius: number; threshold: number; resolutionScale: number }> = {
  high: { strength: 0.38, radius: 0.55, threshold: 0.78, resolutionScale: 1 },
  medium: { strength: 0.28, radius: 0.5, threshold: 0.8, resolutionScale: 0.5 },
};

/**
 * Lightweight post chain: RenderPass -> UnrealBloomPass -> subtle vignette
 * ShaderPass -> OutputPass. OutputPass applies the renderer's ACES tone mapping
 * and sRGB conversion, so the composer path and the direct low-quality path
 * look the same apart from the bloom/vignette.
 *
 * Low quality skips the composer entirely and renders straight to the canvas.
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

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.55, 0.78);
  const vignettePass = new ShaderPass(VIGNETTE_SHADER);
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(vignettePass);
  composer.addPass(outputPass);

  const applySize = (): void => {
    const pixelRatio = renderer.getPixelRatio();
    const safeWidth = Math.max(1, Math.floor(width));
    const safeHeight = Math.max(1, Math.floor(height));
    composer.setPixelRatio(pixelRatio);
    composer.setSize(safeWidth, safeHeight);
    if (quality === "low") return;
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
    vignettePass.uniforms.uStrength!.value = quality === "high" ? 0.28 : 0.22;
    vignettePass.uniforms.uAspect!.value = safeWidth / safeHeight;
  };

  const setQuality = (next: QualityLevel): void => {
    if (next === quality) return;
    quality = next;
    const useComposer = quality !== "low";
    bloomPass.enabled = useComposer;
    vignettePass.enabled = useComposer;
    outputPass.enabled = useComposer;
    applySize();
  };

  const setSize = (nextWidth: number, nextHeight: number): void => {
    width = nextWidth;
    height = nextHeight;
    applySize();
  };

  const render = (dt: number): void => {
    if (quality === "low") {
      renderer.render(scene, camera);
      return;
    }
    composer.render(dt);
  };

  const dispose = (): void => {
    renderPass.dispose?.();
    bloomPass.dispose();
    vignettePass.dispose();
    outputPass.dispose();
    composer.dispose();
  };

  // Initial sizing from the renderer's current canvas size.
  const size = renderer.getSize(new THREE.Vector2());
  setSize(size.x || 1, size.y || 1);
  setQuality(initialQuality);

  return {
    render,
    setSize,
    setQuality,
    dispose,
    get quality() {
      return quality;
    },
  };
}
