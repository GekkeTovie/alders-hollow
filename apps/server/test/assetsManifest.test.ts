import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TrellisManifestEntrySchema } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { buildWorldLayout } from "../src/sim/v21/WorldLayout";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const trellisDir = path.join(root, "apps/web/public/assets/trellis");
const publicDir = path.join(root, "apps/web/public");
const manifest = JSON.parse(fs.readFileSync(path.join(trellisDir, "manifest.json"), "utf8")) as {
  version: number;
  assets: Array<{
    id: string;
    name?: string;
    file: string;
    location?: string;
    prop_style?: string;
    preview?: string;
    dimensions: { x: number; y: number; z: number };
    triangles: number;
  }>;
};
const buildingInteriors = JSON.parse(
  fs.readFileSync(path.join(root, "apps/server/config/building-interiors.json"), "utf8"),
) as {
  buildings: Record<
    string,
    {
      interior_config: string;
      building_asset: {
        id: string;
        file: string;
        triangles: number | null;
        dimensions_m: { x: number; y: number; z: number };
        live_in_manifest: boolean;
      };
      props: Array<{ id: string; model: string }>;
    }
  >;
  landmarks: Record<
    string,
    {
      location_id: string;
      file: string;
      dimensions_m: { width: number; height: number; depth: number };
      measured_glb: { triangles: number; dimensions_m: [number, number, number] };
      live_in_manifest: boolean;
      triangles_manifest: number;
    }
  >;
};
const town = JSON.parse(fs.readFileSync(path.join(root, "apps/server/config/town-layout.json"), "utf8")) as {
  locations: Array<{ id: string; prop_style: string }>;
};

interface GlbMeasure {
  triangles: number;
  size: [number, number, number];
}

/** Leest de JSON-chunk van een GLB en meet driehoeken en bounding-box (alle TRELLIS-GLB's hebben één node zonder transform). */
function measureGlb(file: string): GlbMeasure {
  const buf = fs.readFileSync(file);
  expect(buf.readUInt32LE(0), `${path.basename(file)} GLB magic`).toBe(0x46546c67);
  expect(buf.readUInt32LE(4), `${path.basename(file)} GLB versie`).toBe(2);
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString("utf8")) as {
    nodes?: Array<{ matrix?: unknown; translation?: unknown; rotation?: unknown; scale?: unknown }>;
    meshes?: Array<{ primitives?: Array<{ attributes: { POSITION: number }; indices?: number }> }>;
    accessors: Array<{ count: number; min?: number[]; max?: number[] }>;
  };
  for (const node of json.nodes ?? []) {
    expect(node.matrix ?? node.translation ?? node.rotation ?? node.scale, `${path.basename(file)} node-transform`).toBeUndefined();
  }
  let triangles = 0;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const positions = json.accessors[primitive.attributes.POSITION]!;
      const count = primitive.indices !== undefined ? json.accessors[primitive.indices]!.count : positions.count;
      triangles += count / 3;
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis]!, positions.min![axis]!);
        max[axis] = Math.max(max[axis]!, positions.max![axis]!);
      }
    }
  }
  return {
    triangles: Math.round(triangles),
    size: [max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!],
  };
}

function safeRelative(file: string): boolean {
  return file.length > 0 && !file.startsWith("/") && !file.includes("\\") && !file.split("/").includes("..");
}

describe("TRELLIS-manifest en assets op schijf", () => {
  it("heeft unieke entries en elk GLB, preview en maat klopt", () => {
    expect(manifest.version).toBe(1);
    expect(manifest.assets.length).toBeGreaterThan(0);
    const ids = manifest.assets.map((asset) => asset.id);
    const files = manifest.assets.map((asset) => asset.file);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(files).size).toBe(files.length);
    for (const asset of manifest.assets) {
      expect(safeRelative(asset.file), `${asset.id} veilig pad`).toBe(true);
      expect(asset.file.endsWith(".glb"), `${asset.id} is GLB`).toBe(true);
      const glbPath = path.join(trellisDir, asset.file);
      expect(fs.existsSync(glbPath), `${asset.id} GLB bestaat`).toBe(true);
      const measured = measureGlb(glbPath);
      expect(measured.triangles, `${asset.id} driehoeken`).toBe(asset.triangles);
      expect(Math.abs(measured.size[0] - asset.dimensions.x), `${asset.id} breedte`).toBeLessThanOrEqual(0.06);
      expect(Math.abs(measured.size[1] - asset.dimensions.y), `${asset.id} hoogte`).toBeLessThanOrEqual(0.06);
      expect(Math.abs(measured.size[2] - asset.dimensions.z), `${asset.id} diepte`).toBeLessThanOrEqual(0.06);
      expect(asset.preview, `${asset.id} heeft preview`).toBeTruthy();
      expect(safeRelative(asset.preview!), `${asset.id} previewpad`).toBe(true);
      expect(fs.existsSync(path.join(trellisDir, asset.preview!)), `${asset.id} preview bestaat`).toBe(true);
    }
  });

  it("laat geen wees-GLB's of wees-previews achter en verwijst alleen naar bestaande locaties", () => {
    const listedFiles = new Set(manifest.assets.map((asset) => asset.file));
    const diskFiles = fs.readdirSync(trellisDir).filter((file) => file.endsWith(".glb"));
    expect(diskFiles.filter((file) => !listedFiles.has(file)), "wees-GLB zonder manifest-entry").toEqual([]);
    const listedPreviews = new Set(manifest.assets.map((asset) => path.basename(asset.preview!)));
    const diskPreviews = fs.readdirSync(path.join(trellisDir, "previews"));
    expect(diskPreviews.filter((file) => !listedPreviews.has(file)), "wees-preview zonder manifest-entry").toEqual([]);

    const locations = new Map(town.locations.map((location) => [location.id, location]));
    for (const asset of manifest.assets) {
      if (asset.location) {
        const location = locations.get(asset.location);
        expect(location, `${asset.id} verwijst naar bestaande locatie ${asset.location}`).toBeTruthy();
        if (asset.prop_style) {
          expect(asset.prop_style, `${asset.id} prop_style hoort bij ${asset.location}`).toBe(location!.prop_style);
        }
      } else if (asset.prop_style) {
        expect(
          town.locations.some((location) => location.prop_style === asset.prop_style),
          `${asset.id} prop_style bestaat in town-layout`,
        ).toBe(true);
      }
    }
  });

  it("houdt building-interiors en de interieurconfigs eerlijk over wat live in het manifest staat", () => {
    const byId = new Map(manifest.assets.map((asset) => [asset.id, asset]));
    for (const [buildingId, building] of Object.entries(buildingInteriors.buildings)) {
      const asset = building.building_asset;
      const filePath = path.join(publicDir, asset.file);
      const live = Boolean(byId.get(asset.id)) && fs.existsSync(filePath) && byId.get(asset.id)!.file === path.basename(asset.file);
      expect(asset.live_in_manifest, `${buildingId} live_in_manifest`).toBe(live);
      if (live) {
        const entry = byId.get(asset.id)!;
        expect(asset.triangles, `${buildingId} driehoeken`).toBe(entry.triangles);
        expect(asset.dimensions_m).toEqual({ x: entry.dimensions.x, y: entry.dimensions.y, z: entry.dimensions.z });
      }
      for (const prop of building.props) {
        expect(fs.existsSync(path.join(publicDir, prop.model)), `${buildingId}:${prop.id} GLB bestaat (${prop.model})`).toBe(true);
      }
    }
    for (const [slug, landmark] of Object.entries(buildingInteriors.landmarks)) {
      const entry = byId.get(slug);
      const filePath = path.join(publicDir, landmark.file);
      const live = Boolean(entry) && fs.existsSync(filePath);
      expect(landmark.live_in_manifest, `${slug} live_in_manifest`).toBe(live);
      if (live) {
        expect(entry!.triangles, `${slug} manifest-driehoeken`).toBe(landmark.triangles_manifest);
        expect(entry!.triangles).toBe(landmark.measured_glb.triangles);
        expect([entry!.dimensions.x, entry!.dimensions.y, entry!.dimensions.z]).toEqual([
          landmark.dimensions_m.width,
          landmark.dimensions_m.height,
          landmark.dimensions_m.depth,
        ]);
      }
    }
  });

  it("geeft de server-manifestkopie en /api/v1/world/layout dezelfde assets als het statische manifest", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(root, "apps/server/config/trellis-manifest.json"), "utf8")) as {
      entries: unknown[];
    };
    const entries = raw.entries.map((entry) => TrellisManifestEntrySchema.parse(entry));
    expect(entries.map((entry) => entry.id).sort()).toEqual(manifest.assets.map((asset) => asset.id).sort());
    for (const entry of entries) {
      const asset = manifest.assets.find((candidate) => candidate.id === entry.id)!;
      expect(entry.glb_path).toBe(`assets/trellis/${asset.file}`);
      expect(entry.target_type).toBe(asset.id.startsWith("building_") ? "building" : "prop");
      expect(fs.existsSync(path.join(publicDir, entry.glb_path)), `${entry.id} serverpad bestaat`).toBe(true);
    }
    const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
    const layout = buildWorldLayout(config);
    expect(layout.trellis_manifest).toHaveLength(manifest.assets.length);
    expect(layout.trellis_manifest.map((entry) => entry.id).sort()).toEqual(manifest.assets.map((asset) => asset.id).sort());
  });
});
