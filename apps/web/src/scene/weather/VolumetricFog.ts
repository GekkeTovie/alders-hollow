import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

export interface VolumetricFogAtmosphere {
  /** Ground-level extinction in 1/m. Zero turns the pass off. */
  density: number;
  /** Height over which density falls off (e-folding distance in meters). */
  falloff: number;
  /** World height where the ground fog layer starts. */
  baseHeight: number;
  color: THREE.Color;
  time: number;
  /** Raymarch steps per pixel: 16 high, 12 medium, 8 low. */
  steps: number;
  maxDistance: number;
  /** 0..1 global fog strength (0 indoors or when disabled). */
  strength: number;
}

const MAX_STEPS = 24;

const FOG_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.DepthTexture | null },
    uInvProjection: { value: new THREE.Matrix4() },
    uCameraWorld: { value: new THREE.Matrix4() },
    uCameraPos: { value: new THREE.Vector3() },
    uFogColor: { value: new THREE.Color("#9BA8B8") },
    uDensity: { value: 0 },
    uFalloff: { value: 3.5 },
    uBaseHeight: { value: 0.2 },
    uTime: { value: 0 },
    uMaxDistance: { value: 150 },
    uSteps: { value: 12 },
    uStrength: { value: 0 },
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
    uniform sampler2D tDepth;
    uniform mat4 uInvProjection;
    uniform mat4 uCameraWorld;
    uniform vec3 uCameraPos;
    uniform vec3 uFogColor;
    uniform float uDensity;
    uniform float uFalloff;
    uniform float uBaseHeight;
    uniform float uTime;
    uniform float uMaxDistance;
    uniform float uSteps;
    uniform float uStrength;
    varying vec2 vUv;

    float fogHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float fogNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = fogHash(i);
      float b = fogHash(i + vec2(1.0, 0.0));
      float c = fogHash(i + vec2(0.0, 1.0));
      float d = fogHash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001 || uDensity <= 0.0001) {
        gl_FragColor = base;
        return;
      }

      // Reconstruct the world-space position of this pixel from the depth
      // buffer. This is real depth-aware fog: no mist planes or hard edges.
      float depth = texture2D(tDepth, vUv).x;
      vec4 clip = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      vec4 view = uInvProjection * clip;
      view /= view.w;
      vec3 world = (uCameraWorld * view).xyz;
      vec3 ray = world - uCameraPos;
      float dist = length(ray);
      vec3 dir = ray / max(dist, 0.0001);
      float rayLen = min(dist, uMaxDistance);

      float steps = max(1.0, uSteps);
      // A fixed sample offset keeps the fog smooth (no per-pixel grain); the
      // quadratic step distribution already concentrates detail near the camera.
      float jitter = 0.5;
      float optical = 0.0;
      float invFalloff = 1.0 / max(uFalloff, 0.25);

      for (int i = 0; i < ${MAX_STEPS}; i++) {
        if (float(i) >= steps) break;
        float fi = float(i);
        float t = (fi + jitter) / steps;
        float tNext = (fi + 1.0) / steps;
        // Quadratic step distribution: dense samples near the camera, wider
        // samples far away.
        float s = rayLen * t * t;
        float ds = max(0.0, rayLen * (tNext * tNext - t * t));
        vec3 pos = uCameraPos + dir * s;
        float h = max(0.0, pos.y - uBaseHeight);
        float heightFactor = exp(-h * invFalloff);
        // Two slowly drifting noise octaves make soft wisps instead of a
        // uniform sheet.
        float n1 = fogNoise(pos.xz * 0.075 + vec2(uTime * 0.022, uTime * 0.010));
        float n2 = fogNoise(pos.xz * 0.19 + vec2(-uTime * 0.036, uTime * 0.016) + 17.3);
        float wisp = mix(0.55, 1.45, n1 * 0.65 + n2 * 0.35);
        optical += uDensity * heightFactor * wisp * ds;
      }

      float transmittance = exp(-optical * clamp(uStrength, 0.0, 1.0));
      gl_FragColor = vec4(mix(uFogColor, base.rgb, transmittance), base.a);
    }
  `,
};

/**
 * Screen-space volumetric ground fog. It marches from the camera through the
 * depth-buffer position with exponential height falloff and drifting noise,
 * so mist/rain/storm blend softly into the distance and never show flat planes.
 */
export class VolumetricFogPass extends ShaderPass {
  private readonly camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera) {
    super(FOG_SHADER);
    this.camera = camera;
    this.uniforms.uSteps!.value = 12;
  }

  setAtmosphere(atmosphere: VolumetricFogAtmosphere): void {
    const u = this.uniforms;
    u.uDensity!.value = atmosphere.density;
    u.uFalloff!.value = atmosphere.falloff;
    u.uBaseHeight!.value = atmosphere.baseHeight;
    (u.uFogColor!.value as THREE.Color).copy(atmosphere.color);
    u.uTime!.value = atmosphere.time;
    u.uSteps!.value = Math.max(1, Math.min(MAX_STEPS, atmosphere.steps));
    u.uMaxDistance!.value = atmosphere.maxDistance;
    u.uStrength!.value = atmosphere.strength;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive?: boolean,
  ): void {
    const u = this.uniforms;
    this.camera.updateMatrixWorld();
    (u.uInvProjection!.value as THREE.Matrix4).copy(this.camera.projectionMatrixInverse);
    (u.uCameraWorld!.value as THREE.Matrix4).copy(this.camera.matrixWorld);
    (u.uCameraPos!.value as THREE.Vector3).setFromMatrixPosition(this.camera.matrixWorld);
    u.tDepth!.value = readBuffer.depthTexture ?? null;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive ?? false);
  }
}
