import * as THREE from "three";
import type { QualityLevel, WeatherVisual } from "./weatherVisual";

export interface WeatherEffects {
  group: THREE.Group;
  update(
    dt: number,
    elapsed: number,
    cameraPosition: THREE.Vector3,
    alderPosition: THREE.Vector3,
    weather: WeatherVisual,
    quality: QualityLevel,
  ): void;
  dispose(): void;
}

const RAIN_MAX = 900;
const SPLASH_MAX = 48;
const DUST_MAX = 100;
const BREATH_MAX = 12;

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

const POINT_VERTEX = /* glsl */ `
attribute float aPhase;
attribute float aSeed;
uniform float uTime;
uniform vec3 uCamera;
uniform vec3 uAlder;
uniform float uPixelRatio;
varying float vAlpha;

void main() {
#ifdef SPLASH
  float cycle = fract(uTime * (1.5 + aSeed * 0.9) + aPhase);
  vec3 p = vec3(position.x + uCamera.x, 0.07, position.z + uCamera.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = mix(3.0, 17.0, cycle) * uPixelRatio * (1.0 + 0.35 * aSeed);
  vAlpha = (1.0 - cycle) * smoothstep(0.0, 0.08, cycle);
#endif
#ifdef DUST
  float drift = uTime * (0.25 + aSeed * 0.35);
  vec3 p = vec3(
    position.x + uCamera.x + sin(drift + aPhase * 6.2831) * 1.3,
    position.y + sin(uTime * 0.6 + aPhase * 11.0) * 0.55,
    position.z + uCamera.z + cos(drift * 0.8 + aPhase * 4.7) * 1.3
  );
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (2.4 + aSeed * 3.4) * uPixelRatio;
  vAlpha = 0.45 + 0.55 * sin(uTime * 0.9 + aSeed * 23.0);
#endif
#ifdef BREATH
  float cycle = fract(uTime * 0.42 + aPhase);
  float lift = cycle * 0.8;
  vec3 p = vec3(
    uAlder.x + position.x + sin(cycle * 5.2 + aSeed * 6.28) * 0.1 + lift * 0.12,
    uAlder.y + 1.95 + lift,
    uAlder.z + position.z + 0.24 + lift * 0.28
  );
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = mix(7.0, 30.0, cycle) * uPixelRatio;
  vAlpha = sin(clamp(cycle, 0.0, 1.0) * 3.14159) * smoothstep(0.0, 0.08, cycle);
#endif
}
`;

const SPLASH_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;

void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float ring = smoothstep(0.5, 0.42, d) * smoothstep(0.22, 0.34, d);
  float alpha = ring * vAlpha * uOpacity;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

const SOFT_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;

void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float alpha = smoothstep(0.5, 0.0, d) * clamp(vAlpha, 0.0, 1.0) * uOpacity;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

function activeCount(quality: QualityLevel, low: number, medium: number, high: number): number {
  return quality === "high" ? high : quality === "medium" ? medium : low;
}

/**
 * All procedural weather particles: rain lines, ground splashes, floating
 * dust/evening motes and cold breath puffs. Buffers are allocated once; the
 * frame update only writes into existing typed arrays.
 */
export function createWeatherEffects(_glowTexture?: THREE.Texture | null): WeatherEffects {
  const group = new THREE.Group();
  group.name = "weather-effects";
  const rng = mulberry32(0x5eaf00d);

  /* --------------------------------- Rain --------------------------------- */
  const rainPositions = new Float32Array(RAIN_MAX * 2 * 3);
  const rainBaseX = new Float32Array(RAIN_MAX);
  const rainBaseZ = new Float32Array(RAIN_MAX);
  const rainY = new Float32Array(RAIN_MAX);
  const rainSpeed = new Float32Array(RAIN_MAX);
  const rainLength = new Float32Array(RAIN_MAX);
  for (let i = 0; i < RAIN_MAX; i += 1) {
    rainBaseX[i] = (rng() - 0.5) * 46;
    rainBaseZ[i] = (rng() - 0.5) * 46;
    rainY[i] = rng() * 26;
    rainSpeed[i] = 19 + rng() * 11;
    rainLength[i] = 0.5 + rng() * 0.7;
  }
  const rainGeometry = new THREE.BufferGeometry();
  const rainAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeometry.setAttribute("position", rainAttr);
  const rainMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color("#B9D2F2"),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: true,
  });
  const rainMesh = new THREE.LineSegments(rainGeometry, rainMaterial);
  rainMesh.name = "weather-rain";
  rainMesh.frustumCulled = false;
  rainMesh.renderOrder = 3;
  rainMesh.visible = false;
  group.add(rainMesh);

  /* -------------------------------- Splashes ------------------------------- */
  const splashPositions = new Float32Array(SPLASH_MAX * 3);
  const splashPhase = new Float32Array(SPLASH_MAX);
  const splashSeed = new Float32Array(SPLASH_MAX);
  for (let i = 0; i < SPLASH_MAX; i += 1) {
    splashPositions[i * 3] = (rng() - 0.5) * 34;
    splashPositions[i * 3 + 1] = 0.07;
    splashPositions[i * 3 + 2] = (rng() - 0.5) * 34;
    splashPhase[i] = rng();
    splashSeed[i] = rng();
  }
  const splashGeometry = new THREE.BufferGeometry();
  splashGeometry.setAttribute("position", new THREE.BufferAttribute(splashPositions, 3));
  splashGeometry.setAttribute("aPhase", new THREE.BufferAttribute(splashPhase, 1));
  splashGeometry.setAttribute("aSeed", new THREE.BufferAttribute(splashSeed, 1));
  const splashUniforms = {
    uTime: { value: 0 },
    uCamera: { value: new THREE.Vector3() },
    uAlder: { value: new THREE.Vector3() },
    uPixelRatio: { value: 1 },
    uColor: { value: new THREE.Color("#CFE2FA") },
    uOpacity: { value: 0 },
  };
  const splashMaterial = new THREE.ShaderMaterial({
    uniforms: splashUniforms,
    vertexShader: POINT_VERTEX,
    fragmentShader: SPLASH_FRAGMENT,
    defines: { SPLASH: 1 },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const splashPoints = new THREE.Points(splashGeometry, splashMaterial);
  splashPoints.name = "weather-splashes";
  splashPoints.frustumCulled = false;
  splashPoints.renderOrder = 3;
  splashPoints.visible = false;
  group.add(splashPoints);

  /* ---------------------------------- Dust --------------------------------- */
  const dustPositions = new Float32Array(DUST_MAX * 3);
  const dustPhase = new Float32Array(DUST_MAX);
  const dustSeed = new Float32Array(DUST_MAX);
  for (let i = 0; i < DUST_MAX; i += 1) {
    dustPositions[i * 3] = (rng() - 0.5) * 26;
    dustPositions[i * 3 + 1] = 0.7 + rng() * 4.6;
    dustPositions[i * 3 + 2] = (rng() - 0.5) * 26;
    dustPhase[i] = rng();
    dustSeed[i] = rng();
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
  dustGeometry.setAttribute("aPhase", new THREE.BufferAttribute(dustPhase, 1));
  dustGeometry.setAttribute("aSeed", new THREE.BufferAttribute(dustSeed, 1));
  const dustUniforms = {
    uTime: { value: 0 },
    uCamera: { value: new THREE.Vector3() },
    uAlder: { value: new THREE.Vector3() },
    uPixelRatio: { value: 1 },
    uColor: { value: new THREE.Color("#FFE6B8") },
    uOpacity: { value: 0 },
  };
  const dustMaterial = new THREE.ShaderMaterial({
    uniforms: dustUniforms,
    vertexShader: POINT_VERTEX,
    fragmentShader: SOFT_FRAGMENT,
    defines: { DUST: 1 },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const dustPoints = new THREE.Points(dustGeometry, dustMaterial);
  dustPoints.name = "weather-dust";
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 2;
  dustPoints.visible = false;
  group.add(dustPoints);

  /* --------------------------------- Breath -------------------------------- */
  const breathPositions = new Float32Array(BREATH_MAX * 3);
  const breathPhase = new Float32Array(BREATH_MAX);
  const breathSeed = new Float32Array(BREATH_MAX);
  for (let i = 0; i < BREATH_MAX; i += 1) {
    breathPositions[i * 3] = (rng() - 0.5) * 0.16;
    breathPositions[i * 3 + 1] = 0;
    breathPositions[i * 3 + 2] = (rng() - 0.5) * 0.12;
    breathPhase[i] = i / BREATH_MAX + rng() * 0.06;
    breathSeed[i] = rng();
  }
  const breathGeometry = new THREE.BufferGeometry();
  breathGeometry.setAttribute("position", new THREE.BufferAttribute(breathPositions, 3));
  breathGeometry.setAttribute("aPhase", new THREE.BufferAttribute(breathPhase, 1));
  breathGeometry.setAttribute("aSeed", new THREE.BufferAttribute(breathSeed, 1));
  const breathUniforms = {
    uTime: { value: 0 },
    uCamera: { value: new THREE.Vector3() },
    uAlder: { value: new THREE.Vector3() },
    uPixelRatio: { value: 1 },
    uColor: { value: new THREE.Color("#F2F6FF") },
    uOpacity: { value: 0 },
  };
  const breathMaterial = new THREE.ShaderMaterial({
    uniforms: breathUniforms,
    vertexShader: POINT_VERTEX,
    fragmentShader: SOFT_FRAGMENT,
    defines: { BREATH: 1 },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const breathPoints = new THREE.Points(breathGeometry, breathMaterial);
  breathPoints.name = "weather-breath";
  breathPoints.frustumCulled = false;
  breathPoints.renderOrder = 4;
  breathPoints.visible = false;
  group.add(breathPoints);

  const rainAttrRef = rainGeometry.getAttribute("position") as THREE.BufferAttribute;

  const update = (
    dt: number,
    elapsed: number,
    cameraPosition: THREE.Vector3,
    alderPosition: THREE.Vector3,
    weather: WeatherVisual,
    quality: QualityLevel,
  ): void => {
    const pixelRatio =
      typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, quality === "high" ? 2 : 1.5) : 1;

    /* Rain */
    const rainCount = activeCount(quality, 180, 450, RAIN_MAX);
    const rainVisible = weather.rain > 0.02;
    rainMesh.visible = rainVisible;
    if (rainVisible) {
      const wind = weather.wind;
      const fallFactor = 0.75 + weather.rain * 0.5;
      rainMaterial.opacity = Math.min(0.62, 0.16 + weather.rain * 0.42);
      rainGeometry.setDrawRange(0, rainCount * 2);
      for (let i = 0; i < rainCount; i += 1) {
        let y = rainY[i]! - rainSpeed[i]! * dt * fallFactor;
        if (y < -0.5) y += 26;
        rainY[i] = y;
        const x = cameraPosition.x + rainBaseX[i]! + y * 0.06 * wind;
        const z = cameraPosition.z + rainBaseZ[i]! + y * 0.02 * wind;
        const len = rainLength[i]!;
        const o = i * 6;
        rainPositions[o] = x;
        rainPositions[o + 1] = y;
        rainPositions[o + 2] = z;
        rainPositions[o + 3] = x - 0.18 * wind * len;
        rainPositions[o + 4] = y - len;
        rainPositions[o + 5] = z + 0.06 * wind * len;
      }
      rainAttrRef.needsUpdate = true;
    }

    /* Splashes */
    const splashCount = activeCount(quality, 12, 28, SPLASH_MAX);
    const splashVisible = weather.rain > 0.08;
    splashPoints.visible = splashVisible;
    if (splashVisible) {
      splashGeometry.setDrawRange(0, splashCount);
      splashUniforms.uTime.value = elapsed;
      splashUniforms.uCamera.value.copy(cameraPosition);
      splashUniforms.uPixelRatio.value = pixelRatio * (quality === "low" ? 0.75 : 1);
      splashUniforms.uOpacity.value = Math.min(0.8, weather.rain * 0.8);
    }

    /* Dust and evening motes */
    const dustCount = activeCount(quality, 30, 60, DUST_MAX);
    const dustOpacity =
      (0.07 + 0.3 * weather.dayFactor + 0.14 * weather.nightFactor) *
      (1 - weather.rain * 0.75) *
      (1 - weather.cloudCover * 0.3);
    const dustVisible = dustOpacity > 0.02;
    dustPoints.visible = dustVisible;
    if (dustVisible) {
      dustGeometry.setDrawRange(0, dustCount);
      dustUniforms.uTime.value = elapsed;
      dustUniforms.uCamera.value.copy(cameraPosition);
      dustUniforms.uPixelRatio.value = pixelRatio;
      dustUniforms.uOpacity.value = dustOpacity;
    }

    /* Breath puffs in cold air */
    const breathCount = activeCount(quality, 6, 10, BREATH_MAX);
    const breathVisible = weather.cold > 0.25;
    breathPoints.visible = breathVisible;
    if (breathVisible) {
      breathGeometry.setDrawRange(0, breathCount);
      breathUniforms.uTime.value = elapsed;
      breathUniforms.uAlder.value.copy(alderPosition);
      breathUniforms.uPixelRatio.value = pixelRatio;
      breathUniforms.uOpacity.value = Math.min(0.5, weather.cold * 0.5);
    }
  };

  const dispose = (): void => {
    rainGeometry.dispose();
    rainMaterial.dispose();
    splashGeometry.dispose();
    splashMaterial.dispose();
    dustGeometry.dispose();
    dustMaterial.dispose();
    breathGeometry.dispose();
    breathMaterial.dispose();
    group.clear();
  };

  return { group, update, dispose };
}
