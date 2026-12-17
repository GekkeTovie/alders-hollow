import * as THREE from "three";

/**
 * Bayer 4x4 ordered dithering als materiaal-shader (geen post-processing).
 * De kleurkwantisatie gebeurt per materiaal in de fragment-shader met
 * gl_FragCoord.xy, zodat elk oppervlak zijn eigen 4x4-patroon krijgt.
 */

export const BAYER_4X4: readonly number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export interface DitherOptions {
  /** Aantal kleurniveaus per kanaal (uit town-layout palette.dither_color_levels). */
  levels?: number;
  /** 0 = uit, 1 = volledige kwantisatie. */
  strength?: number;
  /** Grootte van een dithercel in framebufferpixels. */
  scale?: number;
}

const DITHER_PARS = /* glsl */ `
uniform float uDitherLevels;
uniform float uDitherStrength;
uniform float uDitherScale;

// Recursieve Bayer 2x2: [[0,2],[3,1]] / 4. Geen arrays of dynamische indexering,
// zodat dit in zowel GLSL ES 1.00 als 3.00 werkt.
float alderBayer2(vec2 a) {
  a = floor(a);
  return fract(a.x * 0.5 + a.y * a.y * 0.75);
}

// Klassieke Bayer 4x4-matrix:
//   0  8  2 10
//  12  4 14  6
//   3 11  1  9
//  15  7 13  5   (geschaald naar 0..15/16)
float alderBayer4(vec2 p) {
  vec2 a = floor(p / max(uDitherScale, 1.0));
  return alderBayer2(0.5 * a) * 0.25 + alderBayer2(a);
}

vec3 alderApplyDither(vec3 color, vec2 fragCoord) {
  float steps = max(1.0, max(2.0, uDitherLevels) - 1.0);
  float threshold = alderBayer4(fragCoord) - 0.5;
  vec3 quantized = floor(color * steps + 0.5 + threshold) / steps;
  return mix(color, clamp(quantized, 0.0, 1.0), clamp(uDitherStrength, 0.0, 1.0));
}
`;

const DITHER_APPLY = /* glsl */ `
  gl_FragColor.rgb = alderApplyDither(gl_FragColor.rgb, gl_FragCoord.xy);
`;

interface DitherUniforms {
  uDitherLevels: { value: number };
  uDitherStrength: { value: number };
  uDitherScale: { value: number };
}

type CompiledMaterial = THREE.Material & {
  userData: {
    ditherUniforms?: DitherUniforms;
    shader?: { uniforms: Record<string, { value: unknown }> };
    [key: string]: unknown;
  };
};

export function bayer4At(x: number, y: number): number {
  const bx = ((Math.floor(x) % 4) + 4) % 4;
  const by = ((Math.floor(y) % 4) + 4) % 4;
  return (BAYER_4X4[by * 4 + bx] ?? 0) / 16;
}

/** Koppel Bayer 4x4-dithering aan een MeshLambertMaterial of MeshStandardMaterial. */
export function applyBayerDither<T extends THREE.Material>(material: T, options: DitherOptions = {}): T {
  const levels = Math.max(2, Math.round(options.levels ?? 6));
  const strength = THREE.MathUtils.clamp(options.strength ?? 0.9, 0, 1);
  const scale = Math.max(1, options.scale ?? 1);
  const compiled = material as CompiledMaterial;
  const previousBeforeCompile = material.onBeforeCompile;
  const previousCacheKey = material.customProgramCacheKey;

  compiled.userData.ditherUniforms = {
    uDitherLevels: { value: levels },
    uDitherStrength: { value: strength },
    uDitherScale: { value: scale },
  };

  material.onBeforeCompile = (shader, renderer) => {
    if (typeof previousBeforeCompile === "function") {
      previousBeforeCompile.call(material, shader, renderer);
    }
    const uniforms = shader.uniforms as Record<string, { value: unknown }>;
    uniforms.uDitherLevels = { value: compiled.userData.ditherUniforms?.uDitherLevels.value ?? levels };
    uniforms.uDitherStrength = { value: compiled.userData.ditherUniforms?.uDitherStrength.value ?? strength };
    uniforms.uDitherScale = { value: compiled.userData.ditherUniforms?.uDitherScale.value ?? scale };

    if (shader.fragmentShader.includes("#include <common>")) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `#include <common>\n${DITHER_PARS}`,
      );
    } else {
      shader.fragmentShader = `${DITHER_PARS}\n${shader.fragmentShader}`;
    }

    const marker = "#include <dithering_fragment>";
    if (shader.fragmentShader.includes(marker)) {
      shader.fragmentShader = shader.fragmentShader.replace(marker, `${marker}\n${DITHER_APPLY}`);
    } else {
      // Sluit aan het einde van main() aan als de Three.js-versie de chunk anders noemt.
      const close = shader.fragmentShader.lastIndexOf("}");
      shader.fragmentShader =
        close >= 0
          ? `${shader.fragmentShader.slice(0, close)}${DITHER_APPLY}\n${shader.fragmentShader.slice(close)}`
          : `${shader.fragmentShader}\n${DITHER_APPLY}`;
    }

    compiled.userData.shader = shader as unknown as { uniforms: Record<string, { value: unknown }> };
  };

  material.customProgramCacheKey = () => {
    const base = typeof previousCacheKey === "function" ? previousCacheKey.call(material) : "";
    return `${base}|alder-bayer4x4|${levels}|${strength.toFixed(2)}|${scale}`;
  };

  material.needsUpdate = true;
  return material;
}

export function createDitherMaterial(
  params: THREE.MeshLambertMaterialParameters = {},
  options: DitherOptions = {},
): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ flatShading: true, ...params });
  return applyBayerDither(material, options);
}

export function createDitherStandardMaterial(
  params: THREE.MeshStandardMaterialParameters = {},
  options: DitherOptions = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ flatShading: true, ...params });
  return applyBayerDither(material, options);
}

/** Pas kleurniveaus/sterkte live aan op een al gecompileerd materiaal. */
export function updateDither(material: THREE.Material, options: DitherOptions): void {
  const compiled = material as CompiledMaterial;
  const target = compiled.userData.ditherUniforms;
  if (options.levels !== undefined) {
    const levels = Math.max(2, Math.round(options.levels));
    if (target) target.uDitherLevels.value = levels;
    if (compiled.userData.shader?.uniforms.uDitherLevels) compiled.userData.shader.uniforms.uDitherLevels.value = levels;
  }
  if (options.strength !== undefined) {
    const strength = THREE.MathUtils.clamp(options.strength, 0, 1);
    if (target) target.uDitherStrength.value = strength;
    if (compiled.userData.shader?.uniforms.uDitherStrength) compiled.userData.shader.uniforms.uDitherStrength.value = strength;
  }
  if (options.scale !== undefined) {
    const scale = Math.max(1, options.scale);
    if (target) target.uDitherScale.value = scale;
    if (compiled.userData.shader?.uniforms.uDitherScale) compiled.userData.shader.uniforms.uDitherScale.value = scale;
  }
}
