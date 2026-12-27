import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MakerRequestDraftSchema,
  buildExteriorColliders,
  collectLanternSpots,
  isCircleFree,
  isWalkable,
  moveCircle,
  type ExteriorCollisionConfig,
} from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { InteriorSystem } from "../src/sim/InteriorSystem";
import { WorldEngine } from "../src/sim/WorldEngine";
import { FakeBrainStore } from "./helpers/brainFakeStore";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const interiors = new InteriorSystem(config);
const trellisPlacementModels = new Set(
  (JSON.parse(fs.readFileSync(`${config.rootDir}/apps/server/config/trellis-placements.json`, "utf8")) as {
    placements: Array<{ asset: string }>;
  }).placements.map((row) => `assets/trellis/${row.asset}.glb`),
);
const T0 = Date.UTC(2026, 11, 16, 19, 0, 0);
const BUILDINGS = ["roost", "atelier", "terminal", "archive", "watchtower"];
const CANONICAL_NEW_ROOMS = ["sound_corner", "museum_newsstand", "smithy", "bank"];
const ALL_ROOMS = [...BUILDINGS, ...CANONICAL_NEW_ROOMS];

function tickUntil(engine: WorldEngine, done: () => boolean, maxTicks = 90): boolean {
  for (let i = 0; i < maxTicks; i += 1) {
    if (done()) return true;
    engine.tick();
  }
  return done();
}

describe("interieurdefinities", () => {
  it("laadt de acht kamers met interieur en geldige schema's", () => {
    const rooms = interiors.listRooms();
    expect(rooms.map((room) => room.building_id).sort()).toEqual([...ALL_ROOMS].sort());
    for (const room of rooms) {
      expect(room.has_interior).toBe(true);
      expect(room.props.length).toBeGreaterThanOrEqual(5);
      expect(room.exit_trigger.radius).toBeGreaterThan(0.4);
      expect(room.entry_point.y).toBe(0);
      for (const prop of room.props) {
        const model = prop.model;
        expect(
          model === `assets/models/interiors/${room.building_id}/${prop.id}.glb` || trellisPlacementModels.has(model),
          `${room.building_id}:${prop.id} model ${model}`,
        ).toBe(true);
        expect(fs.existsSync(path.join(config.rootDir, "apps/web/public", model)), `${prop.id} GLB bestaat`).toBe(true);
        expect(prop.position[1]).toBeGreaterThanOrEqual(0);
        if (prop.position[1] > 0 && !prop.collider) expect(prop.walkable).toBe(true);
        expect(prop.interactions.length).toBeGreaterThanOrEqual(1);
        expect(prop.interactions[0]!.reactions_nl?.length ?? 0).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("koppelt buitenfootprint, deuropening en trigger exact aan room_bounds", () => {
    const raw = JSON.parse(
      fs.readFileSync(`${config.rootDir}/apps/server/config/collision-world.json`, "utf8"),
    ) as ExteriorCollisionConfig;
    for (const room of interiors.listRooms()) {
      const building = raw.buildings[room.building_id]!;
      const location = config.town.locations.find((loc) => loc.id === room.location_id)!;
      const bounds = room.room_bounds;
      expect(building.footprint.maxX - building.footprint.minX).toBeCloseTo(bounds.maxX - bounds.minX, 8);
      expect(building.footprint.maxZ - building.footprint.minZ).toBeCloseTo(bounds.maxZ - bounds.minZ, 8);
      expect((building.footprint.minX + building.footprint.maxX) / 2).toBeCloseTo(location.position.x, 8);
      expect(building.footprint.maxZ).toBeCloseTo(location.position.z - 1.35, 8);
      expect(building.footprint.minZ).toBeCloseTo(location.position.z - 1.35 - (bounds.maxZ - bounds.minZ), 8);
      expect(building.door?.x).toBeCloseTo(location.position.x, 8);
      expect(building.door?.z).toBeCloseTo(building.footprint.maxZ, 8);
      expect(building.door?.width).toBe(room.door?.width);
      expect(building.door?.height).toBe(room.door?.height);
      expect(room.outside_door.x).toBeCloseTo(building.door!.x, 8);
      expect(room.outside_door.z).toBeCloseTo(building.door!.z + 0.95, 8);
      expect(room.entry_point.x).toBe(room.door!.x);
      expect(room.entry_point.z).toBeLessThan(room.door!.z);
      expect(room.entry_point.z).toBeGreaterThan(room.door!.z - 1.5);
      const outsideTrigger = interiors.exteriorDoorFor(room.building_id)!;
      expect(outsideTrigger.x).toBeCloseTo(building.door!.x, 8);
      expect(outsideTrigger.z).toBeCloseTo(building.door!.z, 8);
      expect(outsideTrigger.radius).toBeCloseTo(room.exit_trigger.radius, 8);
    }
  });

  it("houdt entreepunten, deuren en alle prop-interactiepunten bereikbaar voor Alder", () => {
    for (const room of interiors.listRooms()) {
      expect(
        interiors.isReachable(room.building_id, room.entry_point.x, room.entry_point.z),
        `${room.building_id} entry`,
      ).toBe(true);
      expect(
        interiors.isReachable(room.building_id, room.exit_trigger.x, room.exit_trigger.z),
        `${room.building_id} exit`,
      ).toBe(true);
      for (const prop of room.props) {
        const ix = prop.interact_point[0];
        const iz = prop.interact_point[2];
        expect(
          interiors.isReachable(room.building_id, ix, iz),
          `${room.building_id}:${prop.id} interact_point (${ix}, ${iz})`,
        ).toBe(true);
        const path = interiors.roomPath(room, { x: room.entry_point.x, z: room.entry_point.z }, { x: ix, z: iz });
        expect(path.length, `${room.building_id}:${prop.id} pad`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("laat de speler via de deuropening naar binnen en buiten, maar niet door de muur", () => {
    for (const room of interiors.listRooms()) {
      const colliders = interiors.roomColliders(room.building_id);
      const radius = 0.34;
      const door = room.door ?? { x: room.exit_trigger.x, z: room.room_bounds.maxZ, width: 1.7 };
      const through = moveCircle(colliders, door.x, door.z - 0.9, 0, 2.0, radius);
      expect(through.z, `${room.building_id} deurgat`).toBeGreaterThan(room.room_bounds.maxZ + 0.2);
      const wallX = door.x + door.width / 2 + 0.8;
      const blocked = moveCircle(colliders, wallX, room.room_bounds.maxZ - 0.9, 0, 2.0, radius);
      expect(blocked.z, `${room.building_id} muur`).toBeLessThan(room.room_bounds.maxZ - 0.4);
      expect(isCircleFree(colliders, room.entry_point.x, room.entry_point.z, radius)).toBe(true);
    }
  });

  it("blokkeert de speler op props en laat hem erlangs glijden", () => {
    const room = interiors.getRoom("roost")!;
    const colliders = interiors.roomColliders("roost");
    const desk = room.props.find((prop) => prop.id === "roost_desk")!;
    const startZ = desk.position[2] + 1.4;
    const hit = moveCircle(colliders, desk.position[0], startZ, 0, -3.0, 0.34);
    // De cirkel komt niet in de tafel terecht: hij stopt ervoor of glijdt opzij.
    expect(hit.z).toBeGreaterThan(desk.position[2] + 0.4 + 0.34 - 0.05);
    expect(hit.x !== desk.position[0] || hit.z < startZ).toBe(true);
  });
});

describe("wereldwijde buitenwereld-collision", () => {
  it("geeft elk interieurgebouw een vrije deuropening en blokkeert de muren", () => {
    for (const room of interiors.listRooms()) {
      const door = interiors.exteriorDoorFor(room.building_id);
      expect(door, `deurtrigger ${room.building_id}`).not.toBeNull();
      expect(door!.inside).toBe(false);
      const colliders = interiors.exteriorCollidersFor();
      expect(isCircleFree(colliders, door!.x, door!.z, 0.3), `${room.building_id} deur vrij`).toBe(true);
      expect(
        isCircleFree(colliders, room.outside_door.x, room.outside_door.z, 0.34),
        `${room.building_id} buiten_door`,
      ).toBe(true);
      const approach = moveCircle(
        colliders,
        room.outside_door.x,
        room.outside_door.z,
        door!.x - room.outside_door.x,
        door!.z - room.outside_door.z,
        0.34,
        {
          bounds: config.town.bounds,
          water: config.town.water,
          bridges: config.town.bridges,
          useTerrain: true,
        },
      );
      expect(
        Math.hypot(approach.x - door!.x, approach.z - door!.z),
        `${room.building_id} nadert deur`,
      ).toBeLessThan(door!.radius);
    }
  });

  it("blokkeert open buitenlocaties en bevat alle lantaarns en obstakels", () => {
    const colliders = interiors.exteriorCollidersFor();
    const debug = interiors.debugData();
    const lanterns = debug.exterior.colliders.filter((c) => c.tag === "lantern");
    expect(lanterns.length).toBe(collectLanternSpots(config.town).length);
    expect(isCircleFree(colliders, 0, 1.5, 0.34)).toBe(false);
    expect(isCircleFree(colliders, 27.5, 15, 0.34)).toBe(false);
    expect(isCircleFree(colliders, -29.6, 13.5, 0.34)).toBe(false);
    expect(isCircleFree(colliders, -40.5, -15.05, 0.34)).toBe(false);
    expect(isCircleFree(colliders, 37.25, -16.05, 0.34)).toBe(false);
  });

  it("laat water dicht en de brug open in het gedeelde bewegingssysteem", () => {
    const colliders = interiors.exteriorCollidersFor();
    const world = {
      bounds: config.town.bounds,
      water: config.town.water,
      bridges: config.town.bridges,
      useTerrain: true,
    };
    const pond = config.town.water[0]!;
    const wetStartX = pond.x - pond.rx * 0.8;
    const wetStartZ = pond.z - pond.rz - 1.5;
    const wet = moveCircle(colliders, wetStartX, wetStartZ, 0, 4, 0.34, world);
    expect(isWalkable(config.town, wet.x, wet.z)).toBe(true);
    expect(wet.z).toBeLessThan(wetStartZ + 4);
    const bridge = config.town.bridges[0]!;
    // Alleen terreinregels (de bruglantaarns staan als colliders op de brug en
    // worden door de NavGrid omzeild; hier gaat het om water vs. brugvlak).
    const onBridge = moveCircle(
      [],
      bridge.x1,
      bridge.z1,
      bridge.x2 - bridge.x1,
      bridge.z2 - bridge.z1,
      0.34,
      world,
    );
    expect(Math.hypot(onBridge.x - bridge.x2, onBridge.z - bridge.z2)).toBeLessThan(0.6);
  });

  it("bouwt dezelfde buitenwereld-collision uit de gedeelde config", () => {
    const raw = JSON.parse(
      fs.readFileSync(`${config.rootDir}/apps/server/config/collision-world.json`, "utf8"),
    ) as ExteriorCollisionConfig;
    const built = buildExteriorColliders(config.town, raw);
    expect(built.triggers.filter((t) => !t.inside).length).toBeGreaterThanOrEqual(5);
    expect(built.colliders.length).toBe(interiors.exteriorCollidersFor().length);
  });

  it("geeft debugdata voor buiten en alle kamers", () => {
    const debug = interiors.debugData();
    expect(debug.exterior.colliders.length).toBeGreaterThan(20);
    expect(Object.keys(debug.rooms).sort()).toEqual([...ALL_ROOMS].sort());
    for (const room of Object.values(debug.rooms)) {
      expect(room.colliders.length).toBeGreaterThan(4);
      expect(room.exit?.inside).toBe(true);
    }
  });
});

describe("Alder in en om gebouwen", () => {
  it("loopt naar binnen, interageert met een prop en gaat weer naar buiten", () => {
    const store = new FakeBrainStore();
    const engine = new WorldEngine(config, store, { nowMs: T0, seed: 11 });
    expect(engine.getNow().interior ?? null).toBeNull();
    const outsideActions = engine.getAvailableActions();
    expect(outsideActions.some((a) => a.action === "enter_building" && a.target === "roost")).toBe(true);

    const applied = engine.applyDecision(
      {
        feeling_words: "kalm en nieuwsgierig",
        thought: "Ik kijk even naar mijn schrijftafel.",
        moves: [
          {
            action: "interact_with_prop",
            target: "roost_desk",
            params: { interaction: "inspect_notes" },
            why: "Mijn aantekeningen liggen er nog.",
            speech: "Even zien wat ik gisteren schreef.",
          },
        ],
      },
      { source: "small_model" },
    );
    expect(applied.accepted).toBe(1);

    const entered = tickUntil(engine, () => engine.getNow().interior?.building_id === "roost", 40);
    expect(entered).toBe(true);
    const insideActions = engine.getAvailableActions();
    expect(insideActions.some((a) => a.action === "interact_with_prop" && a.target === "roost_desk")).toBe(true);
    expect(insideActions.some((a) => a.action === "exit_building" && a.target === "roost")).toBe(true);
    const context = engine.getDecisionContext("action_complete");
    expect(context.interiors?.length).toBe(9);
    expect(context.interior?.building_id).toBe("roost");

    const done = tickUntil(
      engine,
      () => store.listActionLogs({ limit: 10 }).some((log) => log.action_type === "interact_with_prop"),
      40,
    );
    expect(done).toBe(true);
    const log = store.listActionLogs({ limit: 10 }).find((entry) => entry.action_type === "interact_with_prop")!;
    expect(log.payload_json).toContain("roost_desk");
    expect(engine.getNow().interior?.building_id).toBe("roost");

    const exitDecision = engine.applyDecision(
      {
        feeling_words: "rustig",
        thought: "Genoeg voor nu.",
        moves: [
          {
            action: "exit_building",
            target: "roost",
            params: {},
            why: "Ik wil weer naar buiten.",
            speech: "Ik ga naar buiten.",
          },
        ],
      },
      { source: "small_model" },
    );
    expect(exitDecision.accepted).toBe(1);
    const exited = tickUntil(engine, () => (engine.getNow().interior ?? null) === null, 30);
    const afterExit = engine.getNow();
    expect(
      exited,
      JSON.stringify({ doing: afterExit.doing, position: afterExit.position, interior: afterExit.interior ?? null }),
    ).toBe(true);
    expect(afterExit.position.z).toBeCloseTo(interiors.getRoom("roost")!.outside_door.z, 2);
  });

  it("accepteert interior_prop als Maker-verzoektype", () => {
    const draft = MakerRequestDraftSchema.parse({
      type: "interior_prop",
      title: "Koperen telescoopstandaard",
      channel: "offer_altaar",
      reason_boredom: "De telescoop staat los op de vloer.",
      first_experiment: "Ik richt hem op de zevende ster.",
      world_fit: "In de Uitkijktoren bij watchtower_telescope.",
    });
    expect(draft.type).toBe("interior_prop");
    expect(interiors.getRoom("watchtower")!.props.some((prop) => prop.id === "watchtower_telescope")).toBe(true);
  });

  it("valt terug op de autopilot met geldige binnen-acties", () => {
    const store = new FakeBrainStore();
    const engine = new WorldEngine(config, store, { nowMs: T0, seed: 23 });
    engine.applyFallback("startup");
    for (let i = 0; i < 30; i += 1) engine.tick();
    expect(typeof engine.getNow().thought).toBe("string");
  });
});

describe("koppelbestand building-interiors.json", () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const link = JSON.parse(fs.readFileSync(path.join(root, "apps/server/config/building-interiors.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "apps/web/public/assets/trellis/manifest.json"), "utf8"));
  const LANDMARKS = ["landmark_shrine", "landmark_night_market", "landmark_payphone", "landmark_old_bridge"];

  it("beschrijft alle zeven gebouwen met deur, vloer, verdiepingen, stijl en alle props", () => {
    expect(Object.keys(link.buildings).sort()).toEqual([...ALL_ROOMS].sort());
    for (const room of interiors.listRooms()) {
      const b = link.buildings[room.building_id];
      expect(b.interior_config).toBe(`apps/server/config/interiors/${room.building_id}.json`);
      expect(b.floor.y_m).toBe(0);
      expect(b.floor.ceiling_height_m).toBeGreaterThan(1.8);
      expect(b.storeys.interior_levels).toBe(1);
      expect(b.storeys.interior_floors).toHaveLength(1);
      expect(b.door.width_m).toBeGreaterThan(0.8);
      expect(b.door.height_m).toBeGreaterThan(1.8);
      expect(b.exterior.width_m).toBeGreaterThan(3);
      const assetEntry = manifest.assets.find((x: { id: string }) => x.id === b.building_asset.id);
      const assetFile = path.join(root, "apps/web/public", b.building_asset.file);
      expect(b.building_asset.live_in_manifest, `${room.building_id} live_in_manifest klopt met manifest en schijf`).toBe(
        Boolean(assetEntry) && fs.existsSync(assetFile),
      );
      if (room.building_id === "bank") {
        // The bank uses the procedural exterior builder, not a TRELLIS building GLB.
        expect(assetEntry).toBeUndefined();
        expect(b.building_asset.live_in_manifest).toBe(false);
      } else {
        expect(assetEntry, `${room.building_id} staat in het webmanifest`).toBeTruthy();
        expect(b.building_asset.triangles, `${room.building_id} triangles gelijk aan manifest`).toBe(assetEntry.triangles);
        expect(b.building_asset.dimensions_m.x, `${room.building_id} breedte gelijk aan manifest`).toBeCloseTo(assetEntry.dimensions.x, 2);
        expect(b.building_asset.dimensions_m.y, `${room.building_id} hoogte gelijk aan manifest`).toBeCloseTo(assetEntry.dimensions.y, 2);
        expect(b.building_asset.dimensions_m.z, `${room.building_id} diepte gelijk aan manifest`).toBeCloseTo(assetEntry.dimensions.z, 2);
        expect(b.exterior.width_m, `${room.building_id} exterior breedte gelijk aan model`).toBeCloseTo(b.building_asset.dimensions_m.x, 2);
        expect(b.exterior.height_m, `${room.building_id} exterior hoogte gelijk aan model`).toBeCloseTo(b.building_asset.dimensions_m.y, 2);
        expect(b.exterior.depth_m, `${room.building_id} exterior diepte gelijk aan model`).toBeCloseTo(b.building_asset.dimensions_m.z, 2);
      }
      expect(b.style.materials.length).toBeGreaterThan(5);
      expect(b.style.measured_texture_palette.length).toBeGreaterThan(0);
      expect(b.counts.props_total).toBe(b.props.length);
      expect(b.counts.glb_present).toBe(b.props.length);
      expect(b.counts.fits_room).toBe(b.props.length);
      expect(b.counts.reviewed_ok + b.counts.replaced + b.counts.new).toBe(b.props.length);
      const cfg = JSON.parse(fs.readFileSync(path.join(root, b.interior_config), "utf8"));
      for (const prop of b.props) {
        const cfgProp = cfg.props.find((x: { id: string }) => x.id === prop.id);
        expect(cfgProp, `${room.building_id}:${prop.id} staat in de kamerconfig`).toBeTruthy();
        expect(prop.model).toBe(cfgProp.model);
        expect(prop.model.startsWith(`assets/models/interiors/${room.building_id}/`)).toBe(true);
        expect(fs.existsSync(path.join(root, "apps/web/public", prop.model))).toBe(true);
        const m = prop.measured_glb;
        expect(m, `${prop.id} heeft een gemeten GLB`).toBeTruthy();
        expect(m.triangles).toBeGreaterThan(0);
        expect(Math.abs(m.dimensions_m[0] - prop.dimensions_m.width)).toBeLessThanOrEqual(0.05);
        expect(Math.abs(m.dimensions_m[1] - prop.dimensions_m.height)).toBeLessThanOrEqual(0.05);
        expect(Math.abs(m.dimensions_m[2] - prop.dimensions_m.depth)).toBeLessThanOrEqual(0.05);
        expect(prop.fit.inside_room && prop.fit.wall_clear && prop.fit.door_clear).toBe(true);
        expect(["reviewed_ok", "replaced", "new"]).toContain(prop.status);
      }
    }
  });

  it("houdt de audit, de landmarks en het manifest consistent", () => {
    expect(link.audit.existing_interiors).toHaveLength(9);
    for (const a of link.audit.existing_interiors) {
      expect(["pass", "replaced"]).toContain(a.verdict);
      expect(a.checks.dimensions_match_collider).toBe(true);
      expect(a.checks.fits_room && a.checks.door_clear && a.checks.height_under_ceiling && a.checks.floor_y_zero).toBe(true);
      expect(typeof a.checks.style_review).toBe("string");
    }
    expect(link.audit.placement_fixes.length).toBeGreaterThanOrEqual(3);
    const ids = manifest.assets.map((x: { id: string }) => x.id);
    expect(ids.length).toBeGreaterThanOrEqual(42);
    expect(new Set(ids).size).toBe(ids.length);
    for (const slug of LANDMARKS) {
      expect(link.landmarks[slug]?.live_in_manifest, `${slug} staat in manifest`).toBe(true);
      expect(ids).toContain(slug);
      const glb = path.join(root, "apps/web/public", link.landmarks[slug].file);
      expect(fs.existsSync(glb), `${slug} GLB bestaat`).toBe(true);
      expect(link.landmarks[slug].measured_glb.triangles).toBeGreaterThan(0);
    }
  });
});
