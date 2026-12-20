import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyTrellisPlacements, parseInteriorRoom, parseTrellisPlacements } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { InteriorSystem } from "../src/sim/InteriorSystem";
import { buildWorldLayout } from "../src/sim/v21/WorldLayout";
import { WorldEngine } from "../src/sim/WorldEngine";
import { FakeBrainStore } from "./helpers/brainFakeStore";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const interiors = new InteriorSystem(config);
const T0 = Date.UTC(2026, 11, 20, 19, 0, 0);

const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "apps/web/public/assets/trellis/manifest.json"), "utf8"),
) as { assets: Array<{ id: string; file: string; location?: string }> };
const placements = parseTrellisPlacements(
  JSON.parse(fs.readFileSync(path.join(root, "apps/server/config/trellis-placements.json"), "utf8")),
);
const town = config.town;

/** Manifest assets without a location (all non-building/non-landmark props). */
const unlocated = manifest.assets.filter((asset) => !asset.location && !/^(building_|landmark_)/.test(asset.id));

function decorAssets(): Set<string> {
  const out = new Set<string>();
  for (const loc of town.locations) for (const decor of loc.decor ?? []) out.add(decor.asset);
  for (const room of interiors.listRooms()) for (const decor of room.decor ?? []) out.add(decor.asset);
  return out;
}

function tickUntil(engine: WorldEngine, done: () => boolean, maxTicks = 90): boolean {
  for (let i = 0; i < maxTicks; i += 1) {
    if (done()) return true;
    engine.tick();
  }
  return done();
}

describe("TRELLIS-plaatsingstabel in de wereld", () => {
  it("heeft een plek voor elk manifest-asset zonder locatie (pariteit)", () => {
    const placed = decorAssets();
    for (const row of placements) placed.add(row.asset);
    const missing = unlocated.filter((asset) => !placed.has(asset.id)).map((asset) => asset.id);
    expect(missing, `manifest-assets zonder wereldplek: ${missing.join(", ")}`).toEqual([]);
    expect(unlocated.length).toBeGreaterThan(0);
    // De nieuwe golf staat volledig in de tabel, niet alleen als los decor.
    for (const id of [
      "easel",
      "art_wall",
      "drawing_table",
      "canvas_stack",
      "inkwell_set",
      "harp",
      "glockenspiel",
      "kalimba",
      "handpan",
      "frame_drum",
      "ocarina",
      "bookcase",
      "reading_desk",
      "owl_library",
    ]) {
      expect(unlocated.some((a) => a.id === id), `${id} in manifest`).toBe(true);
      expect(placements.some((row) => row.asset === id), `${id} in plaatsingstabel`).toBe(true);
      expect(placed.has(id), `${id} geplaatst`).toBe(true);
    }
  });

  it("verwijst alleen naar bestaande GLB's, bestaande kamers en bestaande props bij replace", () => {
    for (const row of placements) {
      const asset = manifest.assets.find((item) => item.id === row.asset);
      expect(asset, `${row.asset} in manifest`).toBeDefined();
      expect(fs.existsSync(path.join(root, "apps/web/public/assets/trellis", asset!.file)), `${row.asset} GLB`).toBe(true);
      const baseRoom = interiors.getRoom(row.building_id);
      expect(baseRoom, `${row.asset} kamer ${row.building_id}`).not.toBeNull();
      if (row.mode === "replace") {
        expect(row.prop_id, `${row.asset} prop_id`).toBeTruthy();
        expect(baseRoom!.props.some((prop) => prop.id === row.prop_id), `${row.prop_id} bestaat`).toBe(true);
      } else {
        expect(row.prop, `${row.asset} prop-definitie`).toBeTruthy();
        expect(row.prop!.interactions.length, `${row.asset} interacties`).toBeGreaterThanOrEqual(1);
        expect(row.prop!.collider, `${row.asset} collider`).toBeDefined();
      }
    }
  });

  it("levert elke TRELLIS-prop met model, collider, interactie en bereikbaar interactiepunt in de kamer", () => {
    for (const row of placements) {
      const room = interiors.getRoom(row.building_id)!;
      const prop = room.props.find(
        (item) =>
          item.model === `assets/trellis/${row.asset}.glb` &&
          (row.mode === "replace" ? item.id === row.prop_id : item.id === row.prop?.id),
      );
      expect(prop, `${row.building_id}:${row.asset} prop aanwezig`).toBeDefined();
      expect(prop!.interactions.length, `${row.asset} interacties`).toBeGreaterThanOrEqual(1);
      expect(prop!.collider, `${row.asset} collider`).toBeDefined();
      if (prop!.position[1] > 0 && !prop!.collider) expect(prop!.walkable, `${row.asset} verhoogd zonder collider is walkable`).toBe(true);
      const [ix, , iz] = prop!.interact_point;
      expect(interiors.isReachable(row.building_id, ix, iz), `${row.asset} interactiepunt (${ix}, ${iz})`).toBe(true);
      const route = interiors.roomPath(
        room,
        { x: room.entry_point.x, z: room.entry_point.z },
        { x: ix, z: iz },
      );
      expect(route.length, `${row.asset} pad vanaf de deur`).toBeGreaterThanOrEqual(2);
      const desc = interiors.describeInteriorMove({
        action: "interact_with_prop",
        target: prop!.id,
        params: { building_id: row.building_id, interaction: prop!.interactions[0]!.action },
      });
      expect(desc.ok, `${row.asset} interactie geldig`).toBe(true);
    }
  });

  it("voegt dezelfde rijen toe in de web-merge als op de server", () => {
    const rawAtelier = JSON.parse(
      fs.readFileSync(path.join(root, "apps/server/config/interiors/atelier.json"), "utf8"),
    );
    const merged = parseInteriorRoom(applyTrellisPlacements(parseInteriorRoom(rawAtelier), placements));
    const serverRoom = interiors.getRoom("atelier")!;
    expect(merged.props.map((prop) => `${prop.id}:${prop.model}`).sort()).toEqual(
      serverRoom.props.map((prop) => `${prop.id}:${prop.model}`).sort(),
    );
    expect(serverRoom.props.find((prop) => prop.id === "atelier_drawing_table")?.model).toBe(
      "assets/trellis/drawing_table.glb",
    );
    expect(serverRoom.props.find((prop) => prop.id === "atelier_easel")?.model).toBe(
      "assets/trellis/easel.glb",
    );
  });

  it("biedt de nieuwe interacties aan Alder aan zodra hij in de kamer is", () => {
    for (const probe of [
      { building: "atelier", prop: "atelier_easel", interaction: "sketch_at_easel" },
      { building: "sound_corner", prop: "sound_corner_harp", interaction: "play_harp" },
      { building: "archive", prop: "archive_bookcase", interaction: "browse_bookcase" },
    ]) {
      const store = new FakeBrainStore();
      const engine = new WorldEngine(config, store, { nowMs: T0, seed: 3 });
      const context = engine.getDecisionContext("action_complete");
      const roomContext = context.interiors?.find((room) => room.building_id === probe.building);
      expect(
        roomContext?.props.some(
          (prop) =>
            prop.id === probe.prop && prop.interactions.some((item) => item.action === probe.interaction),
        ),
        `${probe.building}:${probe.prop} in decisioncontext`,
      ).toBe(true);
      const applied = engine.applyDecision(
        {
          feeling_words: "kalm",
          thought: "Ik probeer de nieuwe plek.",
          moves: [
            {
              action: "interact_with_prop",
              target: probe.prop,
              params: { building_id: probe.building, interaction: probe.interaction },
              why: "Nieuwe plek.",
              speech: null,
            },
          ],
        },
        { source: "small_model" },
      );
      expect(applied.accepted, `${probe.prop} geaccepteerd`).toBe(1);
      const entered = tickUntil(engine, () => engine.getNow().interior?.building_id === probe.building, 60);
      expect(entered, `${probe.building} binnengegaan`).toBe(true);
      const actions = engine.getAvailableActions();
      expect(
        actions.some(
          (action) =>
            action.action === "interact_with_prop" &&
            action.target === probe.prop &&
            action.params?.interaction === probe.interaction,
        ),
        `${probe.prop} in available_actions`,
      ).toBe(true);
    }
  });

  it("publiceert de gemergede TRELLIS-props en interacties in /api/v1/world/layout", () => {
    const layout = buildWorldLayout(config);
    const allProps = layout.interiors.flatMap((room) => room.props);
    const decor = new Set<string>();
    for (const room of layout.interiors) for (const item of room.decor ?? []) decor.add(item.asset);
    for (const loc of layout.layout.locations) for (const item of loc.decor ?? []) decor.add(item.asset);
    for (const asset of unlocated) {
      expect(
        allProps.some((prop) => prop.model === `assets/trellis/${asset.id}.glb`) || decor.has(asset.id),
        `${asset.id} staat in world/layout`,
      ).toBe(true);
    }
  });
});
