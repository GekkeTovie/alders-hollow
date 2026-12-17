import { describe, expect, it, vi } from "vitest";
import townLayout from "../../server/config/town-layout.json";
import type { TownLayout } from "@alders-hollow/shared";
import { loadTrellisAssets, matchAssetLocation, parseTrellisManifest } from "../src/scene/TrellisAssets";

const town = townLayout as unknown as TownLayout;

describe("TRELLIS-manifest", () => {
  it("leest geldige GLB-entries uit een manifest", () => {
    const entries = parseTrellisManifest({
      version: 1,
      assets: [
        {
          id: "night_market_stall",
          file: "night_market_stall.glb",
          location: "night_market",
          position: { x: 1, y: 0, z: -2 },
          rotation_y: 0.5,
          scale: 1.2,
        },
        {
          id: "garden",
          url: "sub/garden.glb",
          prop_style: "vegetable_garden_beds_basket",
          scale: { x: 1, y: 2, z: 1 },
        },
      ],
    });
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      id: "night_market_stall",
      file: "night_market_stall.glb",
      url: "/assets/trellis/night_market_stall.glb",
      location: "night_market",
      position: { x: 1, y: 0, z: -2 },
      rotation_y: 0.5,
      scale: 1.2,
    });
    expect(entries[1]).toMatchObject({
      id: "garden",
      url: "/assets/trellis/sub/garden.glb",
      prop_style: "vegetable_garden_beds_basket",
      scale: { x: 1, y: 2, z: 1 },
    });
  });

  it("accepteert ook een kale array en gebruikt name als id-terugval", () => {
    const entries = parseTrellisManifest([{ name: "brug", file: "brug.glb" }]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: "brug", file: "brug.glb", url: "/assets/trellis/brug.glb" });
  });

  it("weigert ongeldige manifests en gevaarlijke paden", () => {
    expect(parseTrellisManifest(null)).toEqual([]);
    expect(parseTrellisManifest("x")).toEqual([]);
    expect(parseTrellisManifest({ version: 1, assets: "nee" })).toEqual([]);
    expect(parseTrellisManifest({ assets: [null, 42, "tekst"] })).toEqual([]);
    expect(parseTrellisManifest({ assets: [{ id: "a" }] })).toEqual([]);
    expect(parseTrellisManifest({ assets: [{ file: "a.glb" }] })).toEqual([]);
    expect(parseTrellisManifest({ assets: [{ id: "a", file: "a.gltf" }] })).toEqual([]);
    expect(parseTrellisManifest({ assets: [{ id: "a", file: "../a.glb" }] })).toEqual([]);
    expect(parseTrellisManifest({ assets: [{ id: "a", file: "sub/../a.glb" }] })).toEqual([]);
    expect(parseTrellisManifest({ assets: [{ id: "a", file: "/etc/a.glb" }] })).toEqual([
      { id: "a", file: "etc/a.glb", url: "/assets/trellis/etc/a.glb" },
    ]);
  });

  it("normaliseert backslashes, verwijdert dubbele bestanden en begrenst previews", () => {
    const entries = parseTrellisManifest({
      assets: [
        { id: "a", file: "sub\\model.glb", preview: "../preview.png" },
        { id: "b", file: "sub/model.glb" },
        { id: "c", file: "ander.glb", preview: "previews/ander.png" },
      ],
    });
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ id: "a", file: "sub/model.glb", url: "/assets/trellis/sub/model.glb" });
    expect(entries[0]).not.toHaveProperty("preview");
    expect(entries[1]).toMatchObject({ id: "c", preview: "previews/ander.png" });
  });

  it("koppelt entries aan een locatie via location, prop_style of id", () => {
    const loc = town.locations[0]!;
    expect(matchAssetLocation(town, parseTrellisManifest({ assets: [{ id: "x", file: "x.glb", location: loc.id }] })[0]!)).toBe(loc.id);
    expect(
      matchAssetLocation(town, parseTrellisManifest({ assets: [{ id: "x", file: "x.glb", prop_style: loc.prop_style }] })[0]!),
    ).toBe(loc.id);
    expect(matchAssetLocation(town, parseTrellisManifest({ assets: [{ id: loc.id, file: "x.glb" }] })[0]!)).toBe(loc.id);
    expect(matchAssetLocation(town, { id: "onbekend", file: "x.glb", url: "/assets/trellis/x.glb", location: "bestaat_niet" })).toBeNull();
  });

  it("laadt stil zonder venster of bij een ontbrekend manifest", async () => {
    expect(await loadTrellisAssets(town, () => undefined)).toEqual({ available: false, loaded: 0, failed: 0 });

    const fetch404 = vi.fn(async () => ({ ok: false, json: async () => ({}) }) as unknown as Response);
    const notFound = await loadTrellisAssets(town, () => undefined, { fetchImpl: fetch404 as unknown as typeof fetch });
    expect(notFound).toEqual({ available: false, loaded: 0, failed: 0 });
    expect(fetch404).toHaveBeenCalledTimes(1);

    const fetchThrows = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(
      await loadTrellisAssets(town, () => undefined, { fetchImpl: fetchThrows as unknown as typeof fetch }),
    ).toEqual({ available: false, loaded: 0, failed: 0 });
  });

  it("meldt een geldig manifest zonder passende locaties als beschikbaar zonder fouten", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: 1, assets: [{ id: "los", file: "los.glb", location: "bestaat_niet" }] }),
    }) as unknown as Response);
    const result = await loadTrellisAssets(town, () => undefined, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ available: true, loaded: 0, failed: 0 });
  });
});
