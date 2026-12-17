import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { TownPalette } from "@alders-hollow/shared";
import townLayout from "../../server/config/town-layout.json";
import {
  applyBayerDither,
  bayer4At,
  createDitherMaterial,
  createDitherStandardMaterial,
  updateDither,
} from "../src/scene/DitherMaterial";
import { computeSky, PROP_OFFSET_Z } from "../src/scene/WorldProps";

const palette = townLayout.palette as TownPalette;

function fakeShader() {
  return {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: "",
    fragmentShader: [
      "void main() {",
      "  #include <common>",
      "  vec4 diffuseColor = vec4(1.0);",
      "  gl_FragColor = diffuseColor;",
      "  #include <dithering_fragment>",
      "}",
    ].join("\n"),
  };
}

describe("Bayer 4x4 materiaal-dithering", () => {
  it("gebruikt de klassieke 4x4 matrix", () => {
    expect(bayer4At(0, 0)).toBe(0);
    expect(bayer4At(1, 0)).toBe(8 / 16);
    expect(bayer4At(2, 0)).toBe(2 / 16);
    expect(bayer4At(3, 0)).toBe(10 / 16);
    expect(bayer4At(0, 1)).toBe(12 / 16);
    expect(bayer4At(3, 1)).toBe(6 / 16);
    expect(bayer4At(0, 2)).toBe(3 / 16);
    expect(bayer4At(3, 3)).toBe(5 / 16);
    expect(bayer4At(4, 4)).toBe(0);
  });

  it("componeert de Bayer-shader in onBeforeCompile met gl_FragCoord en 6 niveaus", () => {
    const material = createDitherMaterial({ color: "#4B4D53" }, { levels: 6 });
    expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
    const shader = fakeShader();
    material.onBeforeCompile(shader as never, {} as never);

    expect(shader.fragmentShader).toContain("uDitherLevels");
    expect(shader.fragmentShader).toContain("alderBayer4");
    expect(shader.fragmentShader).toContain("alderApplyDither");
    expect(shader.fragmentShader).toContain("gl_FragCoord.xy");
    expect(shader.uniforms.uDitherLevels?.value).toBe(6);
    expect(shader.uniforms.uDitherStrength?.value).toBe(0.9);

    const afterCommon = shader.fragmentShader.indexOf("float alderBayer2");
    const common = shader.fragmentShader.indexOf("#include <common>");
    const ditherCall = shader.fragmentShader.indexOf("gl_FragColor.rgb = alderApplyDither");
    const ditherChunk = shader.fragmentShader.indexOf("#include <dithering_fragment>");
    expect(afterCommon).toBeGreaterThan(common);
    expect(ditherCall).toBeGreaterThan(ditherChunk);

    const key = material.customProgramCacheKey();
    expect(key).toContain("alder-bayer4x4");
    expect(key).toContain("|6|0.90|1");
  });

  it("werkt ook op MeshStandardMaterial en laat uniformen live bijwerken", () => {
    const material = createDitherStandardMaterial({ color: "#C88A3B", metalness: 0.5, roughness: 0.4 }, { levels: 6, strength: 0.8, scale: 2 });
    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    const shader = fakeShader();
    material.onBeforeCompile(shader as never, {} as never);
    expect(shader.uniforms.uDitherScale?.value).toBe(2);

    updateDither(material, { levels: 4, strength: 0.5, scale: 3 });
    const stored = (material.userData as { ditherUniforms: Record<string, { value: unknown }> }).ditherUniforms;
    expect(stored.uDitherLevels?.value).toBe(4);
    expect(stored.uDitherStrength?.value).toBe(0.5);
    expect(stored.uDitherScale?.value).toBe(3);
    expect(shader.uniforms.uDitherLevels?.value).toBe(4);
    expect(shader.uniforms.uDitherStrength?.value).toBe(0.5);
    expect(shader.uniforms.uDitherScale?.value).toBe(3);
  });

  it("blijft idempotent bij tweede apply en ondersteunt een shader zonder common-marker", () => {
    const material = new THREE.MeshLambertMaterial({ color: "#333333" });
    applyBayerDither(material, { levels: 6 });
    applyBayerDither(material, { levels: 5 });
    const shader = { uniforms: {}, vertexShader: "", fragmentShader: "void main() { gl_FragColor = vec4(0.5); }" };
    material.onBeforeCompile(shader as never, {} as never);
    expect(shader.fragmentShader).toContain("alderApplyDither");
    expect(shader.fragmentShader.indexOf("gl_FragColor.rgb = alderApplyDither")).toBeLessThan(shader.fragmentShader.lastIndexOf("}"));
  });
});

describe("dag/nacht-hemel", () => {
  it("gaat van nacht via schemering naar dag en terug", () => {
    const night = computeSky(palette, 0);
    expect(night.skyColor.getHexString()).toBe(palette.night_sky.slice(1).toLowerCase());
    expect(night.nightFactor).toBe(1);
    expect(night.dayFactor).toBe(0);

    const dusk = computeSky(palette, 420);
    expect(dusk.nightFactor).toBeGreaterThan(0.2);
    expect(dusk.nightFactor).toBeLessThan(0.95);
    expect(dusk.lanternFactor).toBeGreaterThan(0.22);

    const day = computeSky(palette, 700);
    expect(day.skyColor.getHexString()).toBe(palette.day_sky.slice(1).toLowerCase());
    expect(day.dayFactor).toBe(1);
    expect(day.starOpacity).toBeLessThan(0.1);
    expect(day.fogDensity).toBeLessThan(night.fogDensity);

    const evening = computeSky(palette, 1080);
    expect(evening.nightFactor).toBeGreaterThan(0.4);
    expect(evening.skyColor.getHexString()).not.toBe(palette.day_sky.slice(1).toLowerCase());

    const wrap = computeSky(palette, 1440);
    expect(wrap.skyColor.getHexString()).toBe(palette.night_sky.slice(1).toLowerCase());
  });
});

describe("locaties en loop-plekken", () => {
  it("verschuift alle acht props naar achteren zodat Alder vóór de prop staat", () => {
    const styles = townLayout.locations.map((loc) => loc.prop_style);
    expect(styles).toHaveLength(8);
    for (const style of styles) {
      expect(PROP_OFFSET_Z[style], `offset voor ${style}`).toBeTypeOf("number");
      expect(PROP_OFFSET_Z[style]!).toBeLessThanOrEqual(-1.5);
      expect(PROP_OFFSET_Z[style]!).toBeGreaterThanOrEqual(-5);
    }
    expect(new Set(styles).size).toBe(8);
  });

  it("houdt alle waypoint-coördinaten uniek en binnen het eiland", () => {
    const ids = new Set(townLayout.locations.map((loc) => loc.id));
    const graph = townLayout.waypoint_graph as Record<string, string[]>;
    expect(ids.size).toBe(8);
    for (const loc of townLayout.locations) {
      expect(Math.hypot(loc.position.x, loc.position.z - 1.2)).toBeLessThan(16.5);
      expect(graph[loc.id]?.length ?? 0).toBeGreaterThan(0);
      for (const neighbour of graph[loc.id] ?? []) {
        expect(ids.has(neighbour)).toBe(true);
      }
    }
  });
});
