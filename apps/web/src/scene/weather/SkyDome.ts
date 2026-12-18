import * as THREE from "three";
import type { QualityLevel, WeatherVisual } from "./weatherVisual";

export interface SkyPalette {
  night_sky: string;
  dusk_sky: string;
  day_sky: string;
}

export interface SkyDomeInput {
  minute: number;
  weather: WeatherVisual;
  fogColor: THREE.Color;
  dayFactor: number;
  nightFactor: number;
  quality: QualityLevel;
  /** Optional accumulated time (seconds) for cloud drift; defaults to performance.now(). */
  time?: number;
}

export interface SkyDome {
  group: THREE.Group;
  update(input: SkyDomeInput): void;
  dispose(): void;
}

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;

void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT = /* glsl */ `
varying vec3 vDir;

uniform vec3 uNightColor;
uniform vec3 uDuskColor;
uniform vec3 uDayColor;
uniform vec3 uFogColor;
uniform vec3 uSkyTint;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uSkyTintStrength;
uniform float uDayFactor;
uniform float uNightFactor;
uniform float uStarOpacity;
uniform float uCloudCover;
uniform float uCloudTime;
uniform float uStorm;
uniform float uSunUp;
uniform float uMoonUp;
uniform float uHorizonWarm;
uniform float uQuality;
uniform float uTime;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise2(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  float day = clamp(uDayFactor, 0.0, 1.0);

  vec3 zenith = mix(uNightColor, uDayColor, smoothstep(0.1, 0.85, day));
  vec3 horizon = mix(uNightColor, uDuskColor, smoothstep(0.0, 0.35, day));
  horizon = mix(horizon, uDayColor, smoothstep(0.5, 1.0, day) * 0.62);
  vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));

  vec3 sunDir = normalize(uSunDir);
  float sunDot = max(dot(dir, sunDir), 0.0);
  float sunDisc = smoothstep(0.9988, 0.9995, sunDot);
  float sunHalo = pow(sunDot, 24.0) * 0.4 + pow(sunDot, 4.0) * 0.14;
  col += uSunColor * (sunDisc * 2.6 + sunHalo) * uSunUp;

  float sunFlat = dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z)));
  float glow = pow(max(sunFlat, 0.0), 5.0);
  glow *= smoothstep(0.5, 0.0, abs(h)) * uHorizonWarm;
  col += vec3(1.0, 0.56, 0.28) * glow * 0.62;

  vec3 moonDir = normalize(uMoonDir);
  float moonDot = max(dot(dir, moonDir), 0.0);
  float moonDisc = smoothstep(0.9990, 0.9996, moonDot);
  float moonHalo = pow(moonDot, 42.0) * 0.22;
  col += vec3(0.82, 0.88, 1.0) * (moonDisc * 1.6 + moonHalo) * uMoonUp;

  if (uQuality > 0.5 && h > 0.02 && uStarOpacity > 0.01) {
    vec2 suv = vec2(atan(dir.z, dir.x) * 57.2958, asin(clamp(dir.y, -1.0, 1.0)) * 57.2958);
    suv *= 1.25;
    vec2 cell = floor(suv);
    vec2 f = fract(suv) - 0.5;
    float rnd = hash21(cell);
    float star = smoothstep(0.12, 0.0, length(f)) * step(0.985, rnd);
    star *= 0.65 + 0.35 * sin(uTime * (0.5 + rnd * 2.0) + rnd * 30.0);
    col += vec3(0.94, 0.92, 0.85) * star * uStarOpacity;
  }

  float cloud = 0.0;
  if (uCloudCover > 0.02 && h > -0.02) {
    vec2 cuv = vec2(atan(dir.z, dir.x) / 6.2831853 * 2.0, h);
    vec2 wind = vec2(uCloudTime * (0.006 + 0.01 * uStorm), uCloudTime * 0.002);
    float n = fbm(cuv * vec2(7.0, 9.0) + wind + vec2(0.0, 0.6));
    float edge = 1.0 - uCloudCover * 0.82;
    cloud = smoothstep(edge, edge + 0.38, n) * smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(0.82, 1.0, h));
    vec3 cloudLit = mix(vec3(0.72, 0.76, 0.83), vec3(0.25, 0.27, 0.31), clamp(uStorm + 0.45 * uCloudCover, 0.0, 1.0));
    cloudLit = mix(cloudLit, uSkyTint, uSkyTintStrength * 0.6);
    col = mix(col, cloudLit, cloud * (0.4 + 0.6 * uCloudCover));
  }

  col = mix(col, uSkyTint, uSkyTintStrength * (0.35 + 0.65 * clamp(h * 1.4 + 0.25, 0.0, 1.0)));

  float horizonMix = 1.0 - smoothstep(0.0, 0.2, h);
  col = mix(col, uFogColor, clamp(horizonMix, 0.0, 1.0));
  col = mix(col, uFogColor, smoothstep(0.04, -0.06, h));

  gl_FragColor = vec4(col, 1.0);
}
`;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function qualityScalar(quality: QualityLevel): number {
  return quality === "high" ? 1 : quality === "medium" ? 0.5 : 0;
}

export function createSkyDome(palette: SkyPalette): SkyDome {
  const group = new THREE.Group();
  group.name = "weather-sky-dome";

  const geometry = new THREE.SphereGeometry(430, 40, 20);
  const uniforms = {
    uNightColor: { value: new THREE.Color(palette.night_sky) },
    uDuskColor: { value: new THREE.Color(palette.dusk_sky) },
    uDayColor: { value: new THREE.Color(palette.day_sky) },
    uFogColor: { value: new THREE.Color(palette.night_sky) },
    uSkyTint: { value: new THREE.Color("#7C8FA6") },
    uSunColor: { value: new THREE.Color("#FFD9A0") },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uSkyTintStrength: { value: 0 },
    uDayFactor: { value: 0.5 },
    uNightFactor: { value: 0.5 },
    uStarOpacity: { value: 0 },
    uCloudCover: { value: 0.2 },
    uCloudTime: { value: 0 },
    uStorm: { value: 0 },
    uSunUp: { value: 0 },
    uMoonUp: { value: 0 },
    uHorizonWarm: { value: 0 },
    uQuality: { value: 1 },
    uTime: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "sky-dome";
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  group.add(mesh);

  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();

  const update = (input: SkyDomeInput): void => {
    const { minute, weather, fogColor, dayFactor, nightFactor, quality } = input;
    const m = Number.isFinite(minute) ? ((minute % 1440) + 1440) % 1440 : 720;
    const angle = ((m - 360) / 720) * Math.PI;
    const elevation = Math.sin(angle);

    sunDir.set(-Math.cos(angle) * 0.78, elevation, -0.32 - 0.28 * Math.cos(angle)).normalize();
    const moonAngle = angle + Math.PI;
    const moonElevation = Math.sin(moonAngle);
    moonDir.set(Math.cos(moonAngle) * 0.55, moonElevation, 0.35 + 0.25 * Math.cos(moonAngle)).normalize();

    const sunUp = smoothstep(-0.08, 0.12, elevation);
    const moonUp = smoothstep(-0.05, 0.15, moonElevation) * (0.55 + 0.45 * nightFactor);
    const lowSun = Math.max(0, 1 - Math.abs(elevation) / 0.34);
    const horizonWarm = lowSun * (1 - weather.cloudCover * 0.65) * (1 - weather.rain * 0.4);
    const time = input.time ?? performance.now() / 1000;

    uniforms.uFogColor.value.copy(fogColor);
    uniforms.uSkyTint.value.set(weather.skyTint);
    uniforms.uSunDir.value.copy(sunDir);
    uniforms.uMoonDir.value.copy(moonDir);
    uniforms.uSkyTintStrength.value = weather.skyTintStrength;
    uniforms.uDayFactor.value = dayFactor;
    uniforms.uNightFactor.value = nightFactor;
    uniforms.uStarOpacity.value = Math.min(1, nightFactor * 1.1) * weather.starFactor * (1 - weather.cloudCover * 0.45);
    uniforms.uCloudCover.value = weather.cloudCover * (quality === "low" ? 0.65 : 1);
    uniforms.uCloudTime.value = time * (0.5 + weather.wind * 2.5);
    uniforms.uStorm.value = Math.min(1, weather.cloudCover * 0.3 + weather.rain * 0.45 + weather.lightning * 0.35);
    uniforms.uSunUp.value = sunUp * (1 - weather.sunDim * 0.65);
    uniforms.uMoonUp.value = moonUp * (1 - weather.cloudCover * 0.75);
    uniforms.uHorizonWarm.value = horizonWarm;
    uniforms.uQuality.value = qualityScalar(quality);
    uniforms.uTime.value = time;
  };

  const dispose = (): void => {
    geometry.dispose();
    material.dispose();
    group.clear();
  };

  return { group, update, dispose };
}
