import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import townLayoutJson from "../../server/config/town-layout.json";
import collisionWorldJson from "../../server/config/collision-world.json";
import revampBuildingsJson from "../../server/config/trellis-buildings.json";
import roostJson from "../../server/config/interiors/roost.json";
import atelierJson from "../../server/config/interiors/atelier.json";
import terminalJson from "../../server/config/interiors/terminal.json";
import archiveJson from "../../server/config/interiors/archive.json";
import watchtowerJson from "../../server/config/interiors/watchtower.json";
import soundCornerJson from "../../server/config/interiors/sound_corner.json";
import museumNewsstandJson from "../../server/config/interiors/museum_newsstand.json";
import {
  buildExteriorColliders,
  buildRoomColliders,
  isCircleFree,
  isWalkable,
  parseInteriorRoom,
  pointInWater,
  type ExteriorCollisionConfig,
  type InteriorRoomDef,
  type TownLayout,
} from "@alders-hollow/shared";
import { matchAssetLocation, parseTrellisManifest, trellisAssetUrl } from "../src/scene/TrellisAssets";

const town = townLayoutJson as unknown as TownLayout;
const collisionWorld = collisionWorldJson as unknown as ExteriorCollisionConfig;
const TRELLIS_DIR = path.resolve(__dirname, "..", "public", "assets", "trellis");
const REVAMP_LOCATIONS = new Set(
  (revampBuildingsJson as { buildings: Array<{ location_id: string }> }).buildings.map((b) => b.location_id),
);
const manifest = JSON.parse(fs.readFileSync(path.join(TRELLIS_DIR, "manifest.json"), "utf8")) as {
  assets: Array<{ id: string; file: string; location?: string; dimensions: { x: number; y: number; z: number } }>;
};
const rooms: InteriorRoomDef[] = [
  roostJson,
  atelierJson,
  terminalJson,
  archiveJson,
  watchtowerJson,
  soundCornerJson,
  museumNewsstandJson,
].map(parseInteriorRoom);

function distanceToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-9) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Alle waypoint-segmenten uit de waypointgraph als [ax, az, bx, bz]. */
function pathSegments(t: TownLayout): Array<[number, number, number, number]> {
  const nodes = new Map<string, { x: number; z: number }>();
  for (const loc of t.locations) nodes.set(loc.id, { x: loc.position.x, z: loc.position.z });
  for (const wp of t.waypoints) nodes.set(wp.id, { x: wp.position.x, z: wp.position.z });
  const seen = new Set<string>();
  const out: Array<[number, number, number, number]> = [];
  for (const [from, tos] of Object.entries(t.waypoint_graph)) {
    for (const to of tos) {
      const key = [from, to].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const a = nodes.get(from);
      const b = nodes.get(to);
      if (a && b) out.push([a.x, a.z, b.x, b.z]);
    }
  }
  return out;
}

/** Kernradius van een decorprop voor clearance-checks. */
function decorRadius(decor: { collider?: { type: string; radius?: number; width?: number; depth?: number; padding?: number }; scale?: number }): number {
  if (!decor.collider) return 0.25;
  const scale = decor.scale ?? 1;
  const padding = decor.collider.padding ?? 0.05;
  if (decor.collider.type === "cylinder") return ((decor.collider.radius ?? 0.25) * scale) + padding;
  return Math.max((decor.collider.width ?? 0.6), (decor.collider.depth ?? 0.6)) * scale / 2 + padding;
}

/** Bestaande buiten-colliders zonder de decor-colliders zelf. */
function baseExteriorColliders() {
  const stripped: TownLayout = {
    ...town,
    locations: town.locations.map((loc) => ({ ...loc, decor: undefined })),
  };
  return buildExteriorColliders(stripped, collisionWorld).colliders;
}

/** Bestaande kamercolliders zonder decor-colliders. */
function baseRoomColliders(room: InteriorRoomDef) {
  return buildRoomColliders({ ...room, decor: undefined });
}

const DIMENSIONS = new Map(manifest.assets.map((asset) => [asset.id, asset.dimensions]));

describe("TRELLIS-decorplacements in de wereld en kamers", () => {
  it("plaatst elk manifest-asset (35 vaste + D2 building_*/landmark_*-assets) minstens op één plek en elk GLB bestaat", () => {
    const placed = new Set<string>();
    // Bestaande P0-koppelingen via location/prop_style (6 stuks).
    for (const entry of parseTrellisManifest(manifest)) {
      const locationId = matchAssetLocation(town, entry);
      if (locationId && town.locations.some((loc) => loc.id === locationId)) placed.add(entry.id);
    }
    for (const loc of town.locations) for (const decor of loc.decor ?? []) placed.add(decor.asset);
    for (const room of rooms) for (const decor of room.decor ?? []) placed.add(decor.asset);

    const allIds = manifest.assets.map((asset) => asset.id);
    const revampIds = manifest.assets
      .filter((asset) => /^(building_|landmark_)/.test(asset.id))
      .map((asset) => asset.id);
    // 35 vaste assets (6 locatie-assets + 29 extra props) plus de D2-gebouwen en landmarks.
    expect(allIds).toHaveLength(35 + revampIds.length);
    for (const id of allIds) {
      expect(placed.has(id), `asset ${id} is geplaatst`).toBe(true);
      expect(fs.existsSync(path.join(TRELLIS_DIR, `${id}.glb`)), `${id}.glb bestaat`).toBe(true);
      expect(trellisAssetUrl(id)).toBe(`/assets/trellis/${id}.glb`);
    }
    // Elke decorplek verwijst naar een echt manifest-bestand.
    const assetsInUse = [
      ...town.locations.flatMap((loc) => (loc.decor ?? []).map((decor) => decor.asset)),
      ...rooms.flatMap((room) => (room.decor ?? []).map((decor) => decor.asset)),
    ];
    for (const asset of assetsInUse) expect(allIds, `onbekende asset ${asset}`).toContain(asset);
    // De 29 extra props (zonder location) zijn allemaal geplaatst.
    const p0 = new Set(
      manifest.assets
        .filter((a) => Boolean(a.location) && !/^(building_|landmark_)/.test(a.id))
        .map((a) => a.id),
    );
    expect(p0.size).toBe(6);
    const extras = allIds.filter((id) => !p0.has(id) && !revampIds.includes(id));
    expect(extras).toHaveLength(29);
    for (const id of extras) expect(placed.has(id), `extra prop ${id}`).toBe(true);
    // Elk D2-gebouw/landmark hoort bij een revamp-locatie waar de TownWorld-hook hem plaatst.
    for (const id of revampIds) {
      const asset = manifest.assets.find((a) => a.id === id);
      expect(asset?.location && REVAMP_LOCATIONS.has(asset.location), `${id} hoort bij een revamp-locatie`).toBe(true);
      expect(placed.has(id), `${id} is geplaatst`).toBe(true);
    }
  });

  it("houdt kamers-decor binnen de kamer, op de grond, vrij van deuren en bestaande colliders", () => {
    for (const room of rooms) {
      const base = baseRoomColliders(room);
      const bounds = room.room_bounds;
      const door = room.door ?? { x: room.exit_trigger.x, z: bounds.maxZ, width: 1.7 };
      const ids = new Set<string>();
      for (const decor of room.decor ?? []) {
        expect(ids.has(decor.id), `dubbele decor-id ${room.building_id}:${decor.id}`).toBe(false);
        ids.add(decor.id);
        const [x, y, z] = decor.position;
        const r = decorRadius(decor);
        expect(y, `${room.building_id}:${decor.id} staat op de grond`).toBe(0);
        expect(x - r, `${room.building_id}:${decor.id} links binnen`).toBeGreaterThanOrEqual(bounds.minX + 0.25);
        expect(x + r, `${room.building_id}:${decor.id} rechts binnen`).toBeLessThanOrEqual(bounds.maxX - 0.25);
        expect(z - r, `${room.building_id}:${decor.id} noord binnen`).toBeGreaterThanOrEqual(bounds.minZ + 0.25);
        expect(z + r, `${room.building_id}:${decor.id} zuid binnen`).toBeLessThanOrEqual(bounds.maxZ - 0.25);
        // Niet in de deuropening of deurzone.
        const inDoorStrip = Math.abs(x - door.x) < door.width / 2 + 0.4;
        expect(inDoorStrip && z > bounds.maxZ - 1.4, `${room.building_id}:${decor.id} vrij van deur`).toBe(false);
        // Geen enkele bestaande wand- of propcollider raakt de decorplek.
        expect(isCircleFree(base, x, z, r), `${room.building_id}:${decor.id} vrij van bestaande colliders`).toBe(true);
        // Decor met collider levert ook echt een blokkerende collider op.
        if (decor.collider) {
          const roomColliders = buildRoomColliders(room);
          const built = roomColliders.find((c) => c.id === `decor:${room.building_id}:${decor.id}`);
          expect(built, `${room.building_id}:${decor.id} collider aanwezig`).toBeDefined();
          expect(built?.walkable ?? false).toBe(false);
        }
      }
    }
  });

  it("houdt buiten-decor binnen de wereld, buiten water/gebouwen, paden, deuren en bestaande colliders", () => {
    const base = baseExteriorColliders();
    const segments = pathSegments(town);
    const stripped: TownLayout = { ...town, locations: town.locations.map((loc) => ({ ...loc, decor: undefined })) };
    const doorTriggers = buildExteriorColliders(stripped, collisionWorld).triggers;
    for (const loc of town.locations) {
      for (const decor of loc.decor ?? []) {
        const x = loc.position.x + decor.position[0];
        const z = loc.position.z + decor.position[2];
        const r = decorRadius(decor);
        const label = `${loc.id}:${decor.id}`;
        expect(decor.position[1], `${label} staat op de grond`).toBe(0);
        expect(x, `${label} binnen west`).toBeGreaterThan(town.bounds.minX + 1);
        expect(x, `${label} binnen oost`).toBeLessThan(town.bounds.maxX - 1);
        expect(z, `${label} binnen noord`).toBeGreaterThan(town.bounds.minZ + 1);
        expect(z, `${label} binnen zuid`).toBeLessThan(town.bounds.maxZ - 1);
        expect(isWalkable(town, x, z), `${label} loopbaar terrein`).toBe(true);
        expect(pointInWater(town, x, z, 0.1), `${label} niet in water`).toBe(false);
        // Niet in of tegen een deur/portaal.
        for (const trigger of doorTriggers) {
          expect(Math.hypot(x - trigger.x, z - trigger.z), `${label} vrij van deur ${trigger.id}`).toBeGreaterThan(trigger.radius + r + 0.4);
        }
        // Niet op een bestaand collision-blok.
        expect(isCircleFree(base, x, z, r), `${label} vrij van bestaande colliders`).toBe(true);
        // Niet op de looppaden (pad is ~1,15 m breed).
        for (const [ax, az, bx, bz] of segments) {
          expect(distanceToSegment(x, z, ax, az, bx, bz), `${label} vrij van pad`).toBeGreaterThan(r + 0.65);
        }
        // Collider klopt met de bestaande collisionopbouw.
        if (decor.collider) {
          const colliders = buildExteriorColliders(town, collisionWorld).colliders;
          const built = colliders.find((c) => c.id === `decor:${loc.id}:${decor.id}`);
          expect(built, `${label} collider aanwezig`).toBeDefined();
          expect(built?.walkable ?? false).toBe(false);
        }
      }
    }
  });

  it("blokkeert alleen meubels en obstakels; kleine props hebben geen collider", () => {
    const small = new Set([
      "brush_pot",
      "paper_roll",
      "extra_candles",
      "offering_bowl",
      "headphone_hook",
      "floppy_box",
      "keyboard",
      "cable_reel",
      "loose_synth",
      "milk_can",
      "toolbox",
      "bread_basket",
      "water_bucket",
      "herb_pots",
      "reed_clump",
      "mushroom_cluster",
      "ivy",
    ]);
    const blocking = new Set([
      "stone_side_table",
      "lectern",
      "music_stand",
      "apple_crate",
      "crate",
      "barrel",
      "stone_bench",
      "small_tree",
      "bush",
      "lamp_post",
      "wooden_signpost",
      "clothesline",
    ]);
    const all = [
      ...town.locations.flatMap((loc) => loc.decor ?? []),
      ...rooms.flatMap((room) => room.decor ?? []),
    ];
    for (const decor of all) {
      const dims = DIMENSIONS.get(decor.asset);
      expect(dims, `dimensies voor ${decor.asset}`).toBeDefined();
      if (small.has(decor.asset)) expect(decor.collider, `${decor.asset} heeft geen collider`).toBeUndefined();
      if (blocking.has(decor.asset)) expect(decor.collider, `${decor.asset} heeft een collider`).toBeDefined();
      // Een collider hoort nooit bij een prop die kleiner is dan 0,5 m in elke richting én lager dan 0,5 m.
      if (dims && Math.max(dims.x, dims.z) <= 0.5 && dims.y <= 0.5) {
        expect(decor.collider, `${decor.asset} is klein en heeft geen collider`).toBeUndefined();
      }
    }
    // Bestaande colliders blijven staan: geen decor vervangt een vast obstakel.
    const colliders = buildExteriorColliders(town, collisionWorld).colliders;
    expect(colliders.some((c) => c.id === "shrine:altar")).toBe(true);
    expect(colliders.some((c) => c.id === "garden:basket")).toBe(true);
    for (const room of rooms) {
      const roomColliders = buildRoomColliders(room);
      expect(roomColliders.some((c) => c.id.startsWith("prop:") || c.id.startsWith("wall:"))).toBe(true);
    }
  });
});
