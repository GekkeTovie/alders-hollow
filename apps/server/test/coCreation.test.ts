import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, type RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { DecisionMeta } from "../src/contracts";
import { AppDatabase } from "../src/db/Database";
import { buildBountyBoardPayload } from "../src/sim/v21/BountyBoard";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { WorldSpaceManager } from "../src/sim/v21/WorldSpaceManager";
import { WorldEngine } from "../src/sim/WorldEngine";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
const tmpDirs: string[] = [];

function makeDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-cocreation-test-"));
  tmpDirs.push(dir);
  const config = loadConfig({
    rootDir: ROOT_DIR,
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "co.db"),
      LLM_ENABLED: "false",
    },
  });
  const db = new AppDatabase(config);
  db.initLockedSheet(config.character.character_sheet_locked);
  return { config, db };
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const MODEL_META: DecisionMeta = {
  source: "small_model",
  model_name: "test-model",
  prompt_tokens: 10,
  completion_tokens: 10,
  latency_ms: 10,
  trigger: "startup",
};

const DRAFT = {
  request_type: "photo" as const,
  title: "Photograph the owl fountain at dawn",
  channel: "bounty_board" as const,
  reason_boredom: "My drawing table feels narrow; I want to see the town from a new angle.",
  first_experiment: "Take a photograph of the owl fountain when the lanterns still burn.",
  world_fit: "The Bounty Board by the shrine path, then the maker can pin the photo back.",
};

describe("bounty board, display capacity and world expansion", () => {
  it("Alder walks to the Bounty Board and deposits the wish only when post_bounty completes", () => {
    const { config, db } = makeDb();
    try {
      const repo = new V21Repository(db);
      const events: RealtimeEvent[] = [];
      const engine = new WorldEngine(config, db, { nowMs: T0, tickMs: 1000, seed: 42 });
      engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: (event) => events.push(event) });
      const decision = DecisionSchema.parse({
        feeling_words: "curious and orderly",
        thought: "I want a photograph of the owl fountain.",
        moves: [
          {
            action: "submit_maker_request",
            target: "bounty_board",
            params: DRAFT,
            why: "I want the Maker to photograph the owl fountain.",
            speech: null,
          },
        ],
      });
      const result = engine.applyDecision(decision, MODEL_META);
      expect(result.accepted).toBe(1);
      expect(result.rejected).toEqual([]);
      expect(engine.getNow().doing.action).toBe("walk_to");
      // Not deposited yet: the card only goes up when the board action finishes.
      expect(repo.listMakerRequests()).toHaveLength(0);

      engine.advance(120);
      const logs = db.listActionLogs({ limit: 200 });
      expect(logs.some((log) => log.action_type === "walk_to" && log.target_location === "bounty_board")).toBe(true);
      const postLog = logs.find((log) => log.action_type === "post_bounty");
      expect(postLog).toBeDefined();
      expect(postLog!.target_location).toBe("bounty_board");
      const payload = JSON.parse(postLog!.payload_json ?? "{}") as { bounty_board_request_id?: number };
      expect(payload.bounty_board_request_id).toBeGreaterThan(0);

      const requests = repo.listMakerRequests();
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        title: DRAFT.title,
        request_type: "photo",
        channel: "bounty_board",
        status: "pending",
      });
      const board = buildBountyBoardPayload(config, requests);
      expect(board.board.cards.map((card) => card.title)).toContain(DRAFT.title);
      expect(board.board.cards[0]).toMatchObject({ kind: "photo", kind_label: "Photograph", channel: "bounty_board" });
      expect(board.board.occupied).toBe(1);
      expect(events.some((event) => event.type === "bounty_board_updated")).toBe(true);
      expect(events.some((event) => event.type === "action_toast" && (event.data as { action?: string }).action === "post_bounty")).toBe(true);
    } finally {
      db.close();
    }
  });

  it("holds well over five items on the atelier workbench and tracks free station space", () => {
    const { config, db } = makeDb();
    try {
      const space = new WorldSpaceManager(config.worldSpace, db, { ...config.town.bounds });
      const inventory = new InventoryEngine(db, { limits: config.craftingLimits, space });
      const iso = new Date(T0).toISOString();
      inventory.ensureSeedCatalog(1, iso);
      for (let i = 0; i < 12; i += 1) {
        inventory.addItem({
          slug: "parchment_paper",
          quantity: 1,
          storage_slot: "satchel",
          source: "scavenged",
          day: 1,
          nowIso: iso,
        });
      }
      let placed = 0;
      for (let i = 0; i < 12; i += 1) {
        if (inventory.placeItem("parchment_paper", "atelier_bench", 1, iso)) placed += 1;
      }
      expect(placed).toBe(12);
      const snap = inventory.listInventory(iso);
      expect(snap.atelier_bench.reduce((sum, row) => sum + row.quantity, 0)).toBe(12);
      const state = space.getState();
      expect(state.stations.atelier_bench.capacity).toBeGreaterThan(5);
      expect(state.stations.atelier_bench.used).toBe(12);
      expect(state.stations.atelier_bench.free).toBe(state.stations.atelier_bench.capacity - 12);
    } finally {
      db.close();
    }
  });

  it("expands the world grid and town bounds when the display ground is full", () => {
    const { config, db } = makeDb();
    try {
      const bounds = { ...config.town.bounds };
      const space = new WorldSpaceManager(config.worldSpace, db, bounds);
      const inventory = new InventoryEngine(db, { limits: config.craftingLimits, space });
      const iso = new Date(T0).toISOString();
      inventory.ensureSeedCatalog(1, iso);
      const baseCapacity = config.worldSpace.world_grid.base_cols * config.worldSpace.world_grid.base_rows;
      const count = baseCapacity + 1;
      for (let i = 0; i < count; i += 1) {
        inventory.addItem({
          slug: "parchment_paper",
          quantity: 1,
          storage_slot: "satchel",
          source: "scavenged",
          day: 1,
          nowIso: iso,
        });
      }
      const positions: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const placed = inventory.placeItem("parchment_paper", "world_placed", 1, iso, { x: 0, y: 0, z: 0 });
        expect(placed).not.toBeNull();
        positions.push(`${placed!.placed_pos!.x},${placed!.placed_pos!.z}`);
      }
      expect(new Set(positions).size).toBe(count);
      const state = space.getState();
      expect(state.expanded).toBe(true);
      expect(state.world_grid.expansions).toBe(1);
      expect(state.world_grid.rows).toBe(config.worldSpace.world_grid.base_rows + config.worldSpace.world_grid.expand_rows);
      expect(state.world_grid.capacity).toBeGreaterThan(baseCapacity);
      expect(state.bounds.width).toBe(config.town.bounds.width + config.worldSpace.world_grid.expand_bounds);
      expect(state.bounds.depth).toBe(config.town.bounds.depth + config.worldSpace.world_grid.expand_bounds);
      expect(bounds.maxX).toBeGreaterThan(config.town.bounds.maxX);
    } finally {
      db.close();
    }
  });
});
