import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MICRO_NPCS, MICRO_NPC_REACT_RADIUS, microNpcPosition } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";

const T0 = Date.UTC(2026, 11, 30, 10, 0, 0);
const tmpDirs: string[] = [];
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    try {
      cleanups.pop()!();
    } catch {
      // best effort
    }
  }
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeConfig(): AppConfig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-micro-npc-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "micro-npc.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
}

function setup() {
  const config = makeConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 42 });
  cleanups.push(() => store.close());
  return { store, engine };
}

describe("Micro-NPC round rule", () => {
  it("has two original critters, each with a closed round and a neutral reaction", () => {
    expect(MICRO_NPCS).toHaveLength(2);
    expect(new Set(MICRO_NPCS.map((npc) => npc.id)).size).toBe(2);
    expect(MICRO_NPCS.map((npc) => npc.name)).toEqual(["Moss", "Wick"]);
    for (const npc of MICRO_NPCS) {
      expect(npc.loop.length).toBeGreaterThanOrEqual(4);
      expect(npc.cycle_minutes).toBeGreaterThan(0);
      expect(npc.reaction.length).toBeGreaterThan(10);
      expect(npc.reaction.toLowerCase()).not.toMatch(/scout|kokosnoot|mauritius/);
      const start = microNpcPosition(npc, 0);
      const wrapped = microNpcPosition(npc, npc.cycle_minutes);
      expect(wrapped.x).toBeCloseTo(start.x, 2);
      expect(wrapped.z).toBeCloseTo(start.z, 2);
      const quarter = microNpcPosition(npc, npc.cycle_minutes / 4);
      const moved = Math.hypot(quarter.x - start.x, quarter.z - start.z);
      expect(moved).toBeGreaterThan(0.2);
    }
  });
});

describe("Micro-NPC in the engine", () => {
  it("shows both critters in /now and reacts briefly when a visitor points close", () => {
    const { engine } = setup();
    engine.setCallbacks({
      onDecisionNeeded: (trigger) => {
        engine.applyFallback(trigger);
      },
    });

    const now = engine.getNow();
    const npcs = now.micro_npcs ?? [];
    expect(npcs.map((npc) => npc.id)).toEqual(["moss", "wick"]);
    for (const npc of npcs) {
      expect(Number.isFinite(npc.x)).toBe(true);
      expect(Number.isFinite(npc.y)).toBe(true);
      expect(Number.isFinite(npc.z)).toBe(true);
      expect(npc.reaction).toBeNull();
    }
    const moss = npcs.find((npc) => npc.id === "moss")!;
    const wick = npcs.find((npc) => npc.id === "wick")!;
    expect(moss.kind).toBe("snail");
    expect(wick.kind).toBe("moth");
    expect(wick.y).toBeGreaterThan(moss.y + 1);

    // A point right next to the snail makes only the snail react.
    const nearMoss = engine.receiveVisitorPoint({ x: moss.x + 0.5, z: moss.z, visitor_id: "micro-test" });
    expect(nearMoss.ok).toBe(true);
    let after = engine.getNow().micro_npcs ?? [];
    expect(after.find((npc) => npc.id === "moss")?.reaction).toBe(MICRO_NPCS[0]!.reaction);
    expect(after.find((npc) => npc.id === "wick")?.reaction).toBeNull();

    // A far point leaves the reactions as they are.
    const far = engine.receiveVisitorPoint({ x: -52, z: -8, visitor_id: "micro-test" });
    expect(far.ok).toBe(true);
    after = engine.getNow().micro_npcs ?? [];
    expect(after.find((npc) => npc.id === "wick")?.reaction).toBeNull();

    // A point next to the moth makes the moth react as well.
    const nearWick = engine.receiveVisitorPoint({ x: wick.x + 0.4, z: wick.z, visitor_id: "micro-test" });
    expect(nearWick.ok).toBe(true);
    after = engine.getNow().micro_npcs ?? [];
    expect(after.find((npc) => npc.id === "wick")?.reaction).toBe(MICRO_NPCS[1]!.reaction);

    // Reaction radius is a short leash: a point outside it does nothing new.
    expect(MICRO_NPC_REACT_RADIUS).toBeLessThan(6);
    const outside = engine.receiveVisitorPoint({ x: moss.x + 8, z: moss.z + 8, visitor_id: "micro-test" });
    expect(outside.ok).toBe(true);

    // Reactions fade on the real clock after a few ticks.
    for (let i = 0; i < 13; i += 1) engine.tick();
    after = engine.getNow().micro_npcs ?? [];
    expect(after.find((npc) => npc.id === "moss")?.reaction).toBeNull();
    expect(after.find((npc) => npc.id === "wick")?.reaction).toBeNull();
  });
});
