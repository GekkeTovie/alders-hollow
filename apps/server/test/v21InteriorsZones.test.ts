import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseInteriorRoom } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InteriorSystem } from "../src/sim/InteriorSystem";
import { CharacterSheetManager } from "../src/brain/CharacterSheetManager";
import { InterestManager } from "../src/brain/InterestManager";
import { LlmError } from "../src/brain/LlmClient";
import { MemoryManager } from "../src/brain/MemoryManager";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { SleepConsolidator } from "../src/brain/SleepConsolidator";
import { ZoneUnlockManager } from "../src/brain/ZoneUnlockManager";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { FakeBrainStore } from "./helpers/brainFakeStore";
import { FakeEngine, FakeLlm, makeConfig, makeStore } from "./helpers/brainTestUtils";

const dirs: string[] = [];
const dbs: AppDatabase[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try {
      db.close();
    } catch {
      // already closed
    }
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function makeDbConfig(): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-v21-zones-"));
  dirs.push(dir);
  return loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "test.db"),
      LLM_ENABLED: "false",
    },
  });
}

describe("v2.1 canonical interior configs", () => {
  const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
  const interiors = new InteriorSystem(config);

  it("resolves canonical aliases and legacy ids to the same configured interior, keeping museum_newsstand distinct", () => {
    expect(interiors.resolveRoom("pendulum_chamber")?.building_id).toBe("watchtower");
    expect(interiors.resolveRoom("watchtower")?.building_id).toBe("watchtower");
    expect(interiors.resolveRoom("terminal_cafe")?.building_id).toBe("terminal");
    expect(interiors.resolveRoom("ruins_archive")?.building_id).toBe("archive");
    expect(interiors.resolveRoom("museum_newsstand")?.building_id).toBe("museum_newsstand");
    expect(interiors.resolveRoom("museum_newsstand")?.building_id).not.toBe(interiors.resolveRoom("pendulum_chamber")?.building_id);
  });

  it("loads every interior file from the batch with reachable entry, exit and prop points", () => {
    const dir = path.join(config.rootDir, "apps", "server", "config", "interiors");
    const files = fs.readdirSync(dir).filter((name) => name.endsWith(".json"));
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const file of files) {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as Record<string, unknown>;
      if (raw.has_interior === false) continue;
      const room = parseInteriorRoom(raw);
      expect(interiors.getRoom(room.building_id), `${file} loaded`).not.toBeNull();
      expect(interiors.resolveRoom(room.building_id)?.building_id).toBe(room.building_id);
      expect(interiors.isReachable(room.building_id, room.entry_point.x, room.entry_point.z), `${room.building_id} entry`).toBe(true);
      expect(interiors.isReachable(room.building_id, room.exit_trigger.x, room.exit_trigger.z), `${room.building_id} exit`).toBe(true);
      for (const prop of room.props) {
        expect(prop.interactions.length, `${room.building_id}:${prop.id} interactions`).toBeGreaterThanOrEqual(1);
        expect(
          interiors.isReachable(room.building_id, prop.interact_point[0], prop.interact_point[2]),
          `${room.building_id}:${prop.id} interact_point`,
        ).toBe(true);
      }
    }
  });

  for (const id of ["sound_corner", "museum_newsstand"]) {
    it(`${id} parses, has canonical ids and reachable props`, () => {
      const file = path.join(config.rootDir, "apps", "server", "config", "interiors", `${id}.json`);
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
      const room = parseInteriorRoom(raw);
      expect(room.building_id).toBe(id);
      expect(room.location_id).toBe(id);
      expect(room.has_interior).toBe(true);
      expect(room.props.length).toBeGreaterThanOrEqual(5);

      const loaded = interiors.getRoom(id);
      expect(loaded, `${id} loaded in InteriorSystem`).not.toBeNull();
      expect(interiors.isReachable(id, room.entry_point.x, room.entry_point.z)).toBe(true);
      expect(interiors.isReachable(id, room.exit_trigger.x, room.exit_trigger.z)).toBe(true);

      for (const prop of room.props) {
        expect(prop.model).toBe(`assets/models/interiors/${id}/${prop.id}.glb`);
        expect(prop.interactions.length).toBeGreaterThanOrEqual(1);
        const ix = prop.interact_point[0];
        const iz = prop.interact_point[2];
        expect(interiors.isReachable(id, ix, iz), `${id}:${prop.id} interact_point`).toBe(true);
        const route = interiors.roomPath(room, { x: room.entry_point.x, z: room.entry_point.z }, { x: ix, z: iz });
        expect(route.length, `${id}:${prop.id} path`).toBeGreaterThanOrEqual(2);
      }
    });
  }
});

describe("v2.1 automatic zone unlocks", () => {
  it("matches the four locked world zones and their gates with clear thresholds", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new ZoneUnlockManager(config, store);
    const definitions = manager.definitions();
    expect(definitions.map((zone) => zone.zone_id).sort()).toEqual([
      "clockmaker_yard",
      "observatory_ridge",
      "reed_marsh",
      "sunken_orchard",
    ]);
    const townZones = config.town.zones ?? [];
    const locked = townZones.filter((zone) => zone.unlocked !== true);
    expect(locked.map((zone) => zone.id).sort()).toEqual(definitions.map((zone) => zone.zone_id).sort());
    for (const definition of definitions) {
      const townZone = townZones.find((zone) => zone.id === definition.zone_id)!;
      expect(townZone).toBeDefined();
      const gate = config.town.waypoints.find((waypoint) => waypoint.id === definition.gate_id) as
        | (typeof config.town.waypoints)[number] & { kind?: string; zone?: string }
        | undefined;
      expect(gate).toBeDefined();
      expect(gate!.kind).toBe("zone_gate");
      expect(gate!.zone).toBe(definition.zone_id);
      expect(definition.min_momentum).toBeGreaterThanOrEqual(3);
      expect(definition.interest_topics.length).toBeGreaterThan(0);
      expect(definition.message).toMatch(/open/i);
      expect(definition.message).toContain("Alder");
    }
  });

  it("does not unlock early, unlocks at hobby momentum, logs English once and persists", () => {
    const config = makeDbConfig();
    const db = new AppDatabase(config);
    dbs.push(db);
    const nowIso = "2026-12-17T09:00:00.000Z";
    const manager = new ZoneUnlockManager(config, db, { nowMs: () => Date.parse(nowIso) });

    db.upsertInterest({
      topic: "gardening",
      stage: "interest",
      momentum: 2,
      last_touched_day: 4,
      history_json: "[]",
    });
    expect(manager.evaluate(4)).toEqual([]);
    expect(db.listZoneUnlocks()).toEqual([]);

    db.upsertInterest({
      topic: "gardening",
      stage: "hobby",
      momentum: 3,
      last_touched_day: 5,
      history_json: "[]",
    });
    const unlocked = manager.evaluate(5);
    expect(unlocked).toHaveLength(1);
    expect(unlocked[0]).toMatchObject({
      zone_id: "sunken_orchard",
      gate_id: "orchard_gate",
      trigger_kind: "interest",
      topic: "gardening",
      momentum: 3,
      world_day: 5,
    });
    expect(unlocked[0]!.message).toMatch(/Sunken Orchard is open/);

    const stored = db.listZoneUnlocks();
    expect(stored).toHaveLength(1);
    expect(stored[0]!.zone_id).toBe("sunken_orchard");
    expect(db.getZoneUnlock("sunken_orchard")?.message).toBe(unlocked[0]!.message);

    const logs = db.listActionLogs({}).filter((log) => log.action_type === "zone_unlocked");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      target_location: "orchard_gate",
      reason_why: unlocked[0]!.message,
      decision_source: "fallback",
    });
    expect(JSON.parse(logs[0]!.payload_json ?? "{}")).toMatchObject({
      kind: "zone_unlock",
      zone_id: "sunken_orchard",
      gate_id: "orchard_gate",
      trigger_kind: "interest",
    });

    expect(manager.evaluate(6)).toEqual([]);
    expect(db.listActionLogs({}).filter((log) => log.action_type === "zone_unlocked")).toHaveLength(1);
    expect(manager.isUnlocked("sunken_orchard")).toBe(true);
  });

  it("unlocks the Clockmaker's Yard after three Tik care actions as an alternative path", () => {
    const config = makeDbConfig();
    const db = new AppDatabase(config);
    dbs.push(db);
    const manager = new ZoneUnlockManager(config, db, { nowMs: () => Date.parse("2026-12-17T09:00:00.000Z") });

    const addTikLog = (action: string) =>
      db.insertActionLog({
        world_day: 2,
        world_minute: 720,
        action_type: action,
        target_location: "clockmaker_yard",
        decision_source: "fallback",
      });
    addTikLog("help_tik");
    addTikLog("interact_tik");
    expect(manager.evaluate(2)).toEqual([]);

    addTikLog("help_tik");
    const unlocked = manager.evaluate(2);
    expect(unlocked).toHaveLength(1);
    expect(unlocked[0]).toMatchObject({
      zone_id: "clockmaker_yard",
      gate_id: "clock_yard",
      trigger_kind: "tik_progress",
      trigger_detail: "3 Tik care actions",
      topic: null,
    });
    expect(unlocked[0]!.message).toMatch(/Clockmaker's Yard is open/);
  });

  it("evaluates unlocks during sleep consolidation and stays idempotent", async () => {
    const config = makeConfig();
    const store: FakeBrainStore = makeStore(config);
    store.upsertInterest({
      topic: "astronomy",
      stage: "hobby",
      momentum: 3,
      last_touched_day: 1,
      history_json: "[]",
    });
    const llm = new FakeLlm(() => {
      throw new LlmError("offline", "timeout", { latencyMs: 1 });
    });
    const consolidator = new SleepConsolidator({
      config,
      store,
      llm,
      promptBuilder: new PromptBuilder(config, store),
      memoryManager: new MemoryManager(store, config.character.evolution_rules.max_long_term_memories),
      sheetManager: new CharacterSheetManager(store, config.character.evolution_rules),
      interestManager: new InterestManager(store),
      nowMs: () => Date.parse("2026-12-17T09:00:00.000Z"),
    });
    const result = await consolidator.consolidate(1);
    expect(result.zonesUnlocked?.map((record) => record.zone_id)).toEqual(["observatory_ridge"]);
    const logs = store.actionLogs.filter((log) => log.action_type === "zone_unlocked");
    expect(logs).toHaveLength(1);
    expect(logs[0]!.reason_why).toMatch(/Observatory Ridge is open/);

    const second = await consolidator.consolidate(1);
    expect(second.sheetOutcome).toBe("already_consolidated");
    expect(second.zonesUnlocked).toEqual([]);
    expect(store.actionLogs.filter((log) => log.action_type === "zone_unlocked")).toHaveLength(1);
  });

  it("pushes persisted unlocks to engine.unlockZone once when the worker starts", () => {
    const config = makeConfig();
    const store = makeStore(config);
    store.setKv(
      "zone_unlocks_v1",
      JSON.stringify([
        {
          zone_id: "sunken_orchard",
          gate_id: "orchard_gate",
          zone_name: "The Sunken Orchard",
          world_day: 5,
          trigger_kind: "interest",
          trigger_detail: "interest 'gardening' (hobby, momentum 3)",
          topic: "gardening",
          momentum: 3,
          message: "The Sunken Orchard is open.",
          created_at: "2026-12-17T09:00:00.000Z",
        },
      ]),
    );
    const engine = new FakeEngine(config);
    const calls: { zoneId: string; details: Record<string, unknown> }[] = [];
    (engine as unknown as { unlockZone: (zoneId: string, details: Record<string, unknown>) => boolean }).unlockZone = (
      zoneId,
      details,
    ) => {
      calls.push({ zoneId, details });
      return true;
    };
    const worker = new DecisionWorker({
      config,
      store,
      engine,
      llmClient: new FakeLlm(() => {
        throw new Error("not used");
      }),
      nowMs: () => Date.parse("2026-12-17T09:00:00.000Z"),
    });
    worker.start();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      zoneId: "sunken_orchard",
      details: {
        gate_id: "orchard_gate",
        zone_name: "The Sunken Orchard",
        message: "The Sunken Orchard is open.",
        world_day: 5,
        trigger_kind: "interest",
      },
    });
    worker.start();
    expect(calls).toHaveLength(1);
    worker.stop();
  });
});
