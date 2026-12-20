import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, type RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { DecisionMeta } from "../src/contracts";
import { AppDatabase } from "../src/db/Database";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { buildBountyBoardCards, buildBountyBoardPayload, buildWantsBoardMeta } from "../src/sim/v21/BountyBoard";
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

  it("returns every request card plus the shared ledger on GET /api/v1/bounty-board", async () => {
    const { config, db } = makeDb();
    try {
      const insert = db.raw.prepare(
        "INSERT INTO maker_requests (request_type, title, channel, reason_boredom, first_experiment, world_fit, status, maker_note, escalation_level, created_day, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      );
      insert.run("tool", "Clockwork glyph tool", "offering_altar", "Stale drawing", "Small clockwork", "Craft", "granted", "Added to the atelier", 0, 4, "2026-12-17T22:00:00.000Z", "2026-12-18T11:00:00.000Z");
      insert.run("something_else", "Interior rain-reading corner", "bounty_board", "Rain", "Read the shelf", "Archives", "pending", "", 0, 7, "2026-12-19T05:11:49.000Z", null);
      insert.run("draw", "Paper boat regatta", "bounty_board", "Curious", "Sketch boats", "Pond", "declined", "Too close to the old sketch", 0, 5, "2026-12-18T09:00:00.000Z", "2026-12-18T12:00:00.000Z");

      const repository = new V21Repository(db);
      const engineStub = { getWorldDay: () => 9 };
      const app = Fastify({ logger: false });
      const deps = {
        config,
        store: db,
        engine: engineStub,
        hub: {},
        inventory: {},
        repository,
        envelope: <T extends Record<string, unknown>>(payload: T) => ({ v: 1 as const, at: "2026-12-19T12:00:00.000Z", ...payload }),
        fail: () => undefined,
        nowIso: () => "2026-12-19T12:00:00.000Z",
        limiter: { check: () => ({ allowed: true, retryAfterSec: 0 }) },
        nowMs: () => T0,
      } as unknown as V21RouteDeps;
      registerV21Routes(app, deps);
      await app.ready();
      const res = await app.inject({ method: "GET", url: "/api/v1/bounty-board" });
      expect(res.statusCode).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      const body = res.json() as {
        board: { occupied: number; cards: Array<Record<string, unknown>> };
        requests: Array<Record<string, unknown>>;
        meta: Record<string, unknown>;
      };

      expect(body.board.occupied).toBe(3);
      expect(body.requests).toHaveLength(3);
      expect(body.requests.map((item) => item.status).sort()).toEqual(["declined", "granted", "pending"]);
      expect(body.requests[0]).toMatchObject({ title: "Interior rain-reading corner", kind: "something_else", kind_label: "Something else" });
      expect(body.requests[1]).toMatchObject({ title: "Paper boat regatta", kind: "draw", kind_label: "Draw" });

      // The board cards are the same cards as the endpoint requests, only ordered for the prop.
      for (const boardCard of body.board.cards) {
        const match = body.requests.find((item) => item.id === boardCard.id);
        expect(match).toBeDefined();
        const { position_on_board: _boardPos, ...boardFields } = boardCard;
        const { position_on_board: _requestPos, ...requestFields } = match!;
        expect(boardFields).toEqual(requestFields);
      }

      const expectedMeta = buildWantsBoardMeta(config, repository.listMakerRequests(), 9, repository.lastWantDay());
      expect(body.meta).toEqual(expectedMeta);
      expect(body.meta.pending_count).toBe(1);
      expect(body.meta.max_open_requests).toBe(expectedMeta.max_open_requests);
      expect(body.meta.open_slots).toBe(expectedMeta.max_open_requests - 1);
      // Contract 5/2: the latest want came on day 7, so day 9 is still inside the five-cycle cooldown.
      expect(body.meta.can_submit).toBe(expectedMeta.can_submit);
      expect(body.meta.cooldown_cycles).toBe(expectedMeta.cooldown_cycles);
      expect(body.meta.cooldown_cycles).toBe(5);
      expect(body.meta.max_open_requests).toBe(2);

      // The legacy wants endpoint still answers from the same ledger helper.
      const wants = await app.inject({ method: "GET", url: "/api/v1/wants" });
      expect(wants.statusCode).toBe(200);
      const wantsBody = wants.json() as { requests: Array<Record<string, unknown>>; meta: Record<string, unknown>; pending_count: number; open_slots: number; can_submit: boolean };
      expect(wantsBody.requests).toHaveLength(3);
      expect(wantsBody.meta).toEqual({
        last_request_cycle: expectedMeta.last_request_cycle,
        cooldown_cycles: expectedMeta.cooldown_cycles,
        max_open_requests: expectedMeta.max_open_requests,
      });
      expect(wantsBody.pending_count).toBe(expectedMeta.pending_count);
      expect(wantsBody.open_slots).toBe(expectedMeta.open_slots);
      expect(wantsBody.can_submit).toBe(expectedMeta.can_submit);

      // The shared mapper also keeps requests that fall outside the board capacity.
      const many = Array.from({ length: config.worldSpace.bounty_board.capacity + 2 }, (_, index) => ({
        ...repository.listMakerRequests()[0],
        id: index + 1,
      }));
      const allCards = buildBountyBoardCards(many);
      expect(allCards).toHaveLength(config.worldSpace.bounty_board.capacity + 2);
      const board = buildBountyBoardPayload(config, many);
      expect(board.board.cards).toHaveLength(config.worldSpace.bounty_board.capacity);
      await app.close();
    } finally {
      db.close();
    }
  });
});
