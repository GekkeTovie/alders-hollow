import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { TownLayout, TownPalette } from "@alders-hollow/shared";
import { isNodeOpen } from "@alders-hollow/shared";
import townLayout from "../../server/config/town-layout.json";
import {
  applyBayerDither,
  bayer4At,
  createDitherMaterial,
  createDitherStandardMaterial,
  setDitherQuality,
  updateDither,
} from "../src/scene/DitherMaterial";
import { VolumetricFogPass } from "../src/scene/weather/VolumetricFog";
import { computeSky, PROP_OFFSET_Z } from "../src/scene/WorldProps";
import { createTownWorld } from "../src/scene/TownWorld";

const town = townLayout as unknown as TownLayout;
const palette = town.palette as TownPalette;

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
    const material = createDitherStandardMaterial(
      { color: "#C88A3B", metalness: 0.5, roughness: 0.4 },
      { levels: 6, strength: 0.8, scale: 2 },
    );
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
    expect(shader.fragmentShader.indexOf("gl_FragColor.rgb = alderApplyDither")).toBeLessThan(
      shader.fragmentShader.lastIndexOf("}"),
    );
  });
});

  it("zet dithering uit op lage kwaliteit en herstelt de basissterkte daarna", () => {
    const root = new THREE.Group();
    const lambert = createDitherMaterial({ color: "#4B4D53" }, { levels: 6, strength: 0.6 });
    const standard = createDitherStandardMaterial({ color: "#C88A3B" }, { levels: 6, strength: 0.8 });
    const plain = new THREE.MeshBasicMaterial({ color: "#FFC66B" });
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lambert));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), standard));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), plain));

    setDitherQuality(root, "low");
    expect((lambert.userData as { ditherUniforms: Record<string, { value: unknown }> }).ditherUniforms.uDitherStrength?.value).toBe(0);
    expect((standard.userData as { ditherUniforms: Record<string, { value: unknown }> }).ditherUniforms.uDitherStrength?.value).toBe(0);

    setDitherQuality(root, "high");
    expect((lambert.userData as { ditherUniforms: Record<string, { value: unknown }> }).ditherUniforms.uDitherStrength?.value).toBe(0.6);
    expect((standard.userData as { ditherUniforms: Record<string, { value: unknown }> }).ditherUniforms.uDitherStrength?.value).toBe(0.8);
    expect(plain.userData.ditherUniforms).toBeUndefined();
  });

  it("quantiseert perceptueel (gamma 2.2) in de dither-shader", () => {
    const material = createDitherMaterial({ color: "#4B4D53" }, { levels: 6 });
    const shader = fakeShader();
    material.onBeforeCompile(shader as never, {} as never);
    expect(shader.fragmentShader).toContain("pow(linearColor, vec3(1.0 / 2.2))");
    expect(shader.fragmentShader).toContain("pow(clamp(quantized, 0.0, 1.0), vec3(2.2))");
    expect(shader.fragmentShader).toContain("if (strength <= 0.001) return color;");
  });

describe("volumetrische hoogtemist", () => {
  it("marcheert door de dieptetextuur met hoogteverval en zet de uniformen", () => {
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 520);
    const pass = new VolumetricFogPass(camera);
    const color = new THREE.Color("#9BA8B8");
    pass.setAtmosphere({ density: 0.05, falloff: 3.2, baseHeight: 0.2, color, time: 4, steps: 40, maxDistance: 150, strength: 1 });
    const u = pass.uniforms;
    expect(u.uDensity?.value).toBe(0.05);
    expect(u.uFalloff?.value).toBe(3.2);
    expect(u.uSteps?.value).toBe(24);
    expect((u.uFogColor?.value as THREE.Color).getHexString()).toBe(color.getHexString());
    expect(u.tDepth).toBeDefined();
    expect(pass.material.fragmentShader).toContain("texture2D(tDepth, vUv)");
    expect(pass.material.fragmentShader).toContain("exp(-h * invFalloff)");
    expect(pass.material.fragmentShader).toContain("uMaxDistance");
    pass.dispose();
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

describe("locaties, waypoints en wereldopbouw", () => {
  it("verschuift alle props naar achteren zodat Alder vóór de prop staat", () => {
    const styles = town.locations.map((loc) => loc.prop_style);
    expect(styles).toHaveLength(17);
    expect(new Set(styles).size).toBe(17);
    for (const style of styles) {
      expect(PROP_OFFSET_Z[style], `offset voor ${style}`).toBeTypeOf("number");
      expect(PROP_OFFSET_Z[style]!).toBeLessThanOrEqual(0.5);
      expect(PROP_OFFSET_Z[style]!).toBeGreaterThanOrEqual(-5.85);
    }
  });

  it("houdt alle locaties en waypoints uniek, verbonden en binnen de grenzen", () => {
    const ids = new Set(town.locations.map((loc) => loc.id));
    for (const wp of town.waypoints) ids.add(wp.id);
    expect(town.locations).toHaveLength(17);
    expect(town.waypoints).toHaveLength(24);
    expect(ids.size).toBe(41);

    const graph = town.waypoint_graph as Record<string, string[]>;
    const bounds = town.bounds;
    expect(bounds.width).toBe(200);
    expect(bounds.depth).toBe(145);
    expect((bounds.width * bounds.depth) / (80 * 58)).toBeCloseTo(6.25, 8);
    for (const node of [...town.locations, ...town.waypoints]) {
      const { x, z } = node.position;
      expect(x).toBeGreaterThanOrEqual(bounds.minX);
      expect(x).toBeLessThanOrEqual(bounds.maxX);
      expect(z).toBeGreaterThanOrEqual(bounds.minZ);
      expect(z).toBeLessThanOrEqual(bounds.maxZ);
      expect(graph[node.id]?.length ?? 0).toBeGreaterThan(0);
      for (const neighbour of graph[node.id] ?? []) expect(ids.has(neighbour)).toBe(true);
    }
    expect(town.water).toHaveLength(1);
    expect(town.bridges).toHaveLength(1);

    // Vijf zones: de open hearth_ring en vier afgesloten toekomstzones met eigen poort.
    expect(town.zones).toHaveLength(5);
    const lockedZones = town.zones!.filter((zone) => zone.unlocked === false);
    expect(lockedZones).toHaveLength(4);
    for (const zone of lockedZones) {
      expect(zone.future_interest).toBeTruthy();
      const gateWaypoints = town.waypoints.filter((wp) => wp.zone === zone.id);
      expect(gateWaypoints.length, `poortwaypoint voor ${zone.id}`).toBeGreaterThan(0);
      for (const gate of gateWaypoints) expect(isNodeOpen(town, gate.id)).toBe(false);
    }
    expect(isNodeOpen(town, "roost")).toBe(true);
    expect(isNodeOpen(town, "west_meadow")).toBe(true);
    expect(isNodeOpen(town, "orchard_gate")).toBe(false);
    const unlocked = { ...town, zones: town.zones!.map((zone) => ({ ...zone, unlocked: true })) };
    expect(isNodeOpen(unlocked, "orchard_gate")).toBe(true);
  });

  it("bouwt alle zeventien locaties als prop-groepen in de 3D-wereld", () => {
    const world = createTownWorld(town);
    expect(world.propGroups.size).toBe(17);
    for (const loc of town.locations) {
      const group = world.propGroups.get(loc.id);
      expect(group, `prop-groep voor ${loc.id}`).toBeDefined();
      expect(group!.children.length).toBeGreaterThan(0);
    }
    expect(world.hitTargets.length).toBeGreaterThanOrEqual(17);
    expect(world.group.children.length).toBeGreaterThan(20);
    expect(world.update(0.016, 1, 1080)).toBeUndefined();
    expect(world.setHover("shrine")).toBeUndefined();
    world.dispose();
  });

  it("kan een TRELLIS-model aan een locatie koppelen", () => {
    const world = createTownWorld(town);
    const before = world.group.children.length;
    const attached = world.attachModel("shrine", new THREE.Group());
    expect(attached).toBe(true);
    expect(world.group.children.length).toBe(before + 1);
    expect(world.attachModel("bestaat_niet", new THREE.Group())).toBe(false);
    world.dispose();
  });
});
