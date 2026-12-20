import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, type CharacterCoreWithExtensions } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { DecisionMeta } from "../src/contracts";
import { AppDatabase } from "../src/db/Database";
import { MakerProtocolManager } from "../src/brain/MakerProtocolManager";
import { registerV21Routes } from "../src/api/v21Routes";
import type { RealtimeHub } from "../src/api/wsHub";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { WorldEngine } from "../src/sim/WorldEngine";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
const tmpDirs: string[] = [];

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

function makeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-maker-wants-test-"));
  tmpDirs.push(dir);
  const config = loadConfig({
    rootDir: ROOT_DIR,
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "wants.db"),
      LLM_ENABLED: "false",
    },
  });
  const db = new AppDatabase(config);
  db.initLockedSheet(config.character.character_sheet_locked);
  return { config, db };
}

async function buildApi(config: ReturnType<typeof loadConfig>, db: AppDatabase) {
  const engine = new WorldEngine(config, db, { nowMs: T0, tickMs: 1000, seed: 42 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  const repository = new V21Repository(db);
  const inventory = new InventoryEngine(db, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    recipes: config.crafting?.recipes ?? [],
    runes: config.runes?.recipes ?? [],
  });
  inventory.ensureSeedCatalog(engine.getWorldDay(), new Date(T0).toISOString());
  const app = Fastify({ logger: false });
  const nowIso = () => new Date(T0).toISOString();
  const envelope = <T extends Record<string, unknown>>(payload: T) => ({ v: 1 as const, at: nowIso(), ...payload });
  const fail = (
    reply: import("fastify").FastifyReply,
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>,
  ) => reply.code(status).send({ v: 1, at: nowIso(), error: { code, message, ...(extra ?? {}) } });
  registerV21Routes(app, {
    config,
    store: db,
    engine,
    hub: { broadcast: () => undefined } as unknown as RealtimeHub,
    inventory,
    repository,
    envelope,
    fail,
    nowIso,
    limiter: { check: () => ({ allowed: true, retryAfterSec: 0 }) },
    nowMs: () => T0,
  });
  await app.ready();
  return { app, engine, repository };
}

function json(res: { json: () => unknown }): Record<string, any> {
  return res.json() as Record<string, any>;
}

describe("Maker contract, bounty board and Wants mirror", () => {
  it("keeps configuration and defaults on the 5/2 contract and workstations above 5 slots", () => {
    const config = loadConfig({ rootDir: ROOT_DIR, doNotLoadEnvFile: true });
    const character = config.character as CharacterCoreWithExtensions;
    expect(character.maker_protocol?.cooldown_cycles).toBe(5);
    expect(character.maker_protocol?.max_open_requests).toBe(2);

    const fileMeta = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "apps/server/config/maker-requests.json"), "utf8")).meta;
    expect(fileMeta).toMatchObject({ cooldown_cycles: 5, max_open_requests: 2 });

    // Both stations and the board keep ample room beyond five items.
    for (const [name, station] of Object.entries(config.worldSpace.stations)) {
      expect(station.capacity, `${name} capacity`).toBeGreaterThan(5);
    }
    expect(config.worldSpace.world_grid.base_cols * config.worldSpace.world_grid.base_rows).toBeGreaterThan(5);
    expect(config.worldSpace.bounty_board.capacity).toBeGreaterThan(5);
    expect(config.worldSpace.bounty_board.capacity).toBeGreaterThanOrEqual(character.maker_protocol!.max_open_requests);

    const { db } = makeEnv();
    try {
      // MakerProtocolManager defaults (without explicit limits) follow the same 5/2 contract.
      const manager = new MakerProtocolManager(db);
      expect(manager.status(10).meta).toMatchObject({ cooldown_cycles: 5, max_open_requests: 2 });
      expect(manager.submit(DRAFT, 10).ok).toBe(true);
      expect(manager.submit({ ...DRAFT, title: "Second board wish" }, 14)).toMatchObject({ ok: false, reason: "cooldown" });
      expect(manager.submit({ ...DRAFT, title: "Second board wish" }, 15).ok).toBe(true);
      expect(manager.submit({ ...DRAFT, title: "Third board wish" }, 20)).toMatchObject({ ok: false, reason: "max_open_requests" });
    } finally {
      db.close();
    }
  });

  it("Alder posts on the Bounty Board and Wants shows the same request and status; Maker answers via POST /api/v1/admin/wants/:id", async () => {
    const { config, db } = makeEnv();
    const { app, engine } = await buildApi(config, db);
    try {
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
      const applied = engine.applyDecision(decision, MODEL_META);
      expect(applied.accepted).toBe(1);
      engine.advance(120);

      const wants = await app.inject({ method: "GET", url: "/api/v1/wants" });
      expect(wants.statusCode).toBe(200);
      expect(wants.headers["cache-control"]).toBe("no-store");
      const wantsBody = json(wants);
      expect(wantsBody.meta).toMatchObject({ cooldown_cycles: 5, max_open_requests: 2 });
      expect(wantsBody.requests).toHaveLength(1);
      expect(wantsBody.requests[0]).toMatchObject({
        title: DRAFT.title,
        request_type: "photo",
        channel: "bounty_board",
        status: "pending",
      });
      expect(wantsBody.pending_count).toBe(1);
      expect(wantsBody.open_slots).toBe(1);
      expect(wantsBody.can_submit).toBe(false);

      const board = await app.inject({ method: "GET", url: "/api/v1/bounty-board" });
      expect(board.statusCode).toBe(200);
      const boardBody = json(board);
      expect(boardBody.board.capacity).toBeGreaterThan(5);
      expect(boardBody.board.occupied).toBe(1);
      expect(boardBody.board.cards[0]).toMatchObject({
        id: wantsBody.requests[0].id,
        title: DRAFT.title,
        channel: "bounty_board",
        status: "pending",
        kind: "photo",
      });

      const wantId = wantsBody.requests[0].id as number;
      const patch = await app.inject({
        method: "PATCH",
        url: `/api/v1/admin/wants/${wantId}`,
        payload: { status: "granted", maker_note: "Wrong method." },
      });
      expect(patch.statusCode).toBe(404);

      const answer = await app.inject({
        method: "POST",
        url: `/api/v1/admin/wants/${wantId}`,
        payload: { status: "granted", maker_note: "The fountain photograph is yours." },
      });
      expect(answer.statusCode).toBe(200);
      expect(json(answer).request).toMatchObject({
        id: wantId,
        status: "granted",
        maker_note: "The fountain photograph is yours.",
      });

      const wantsAfter = json(await app.inject({ method: "GET", url: "/api/v1/wants" }));
      const boardAfter = json(await app.inject({ method: "GET", url: "/api/v1/bounty-board" }));
      const wantAfter = wantsAfter.requests.find((request: { id: number }) => request.id === wantId);
      const cardAfter = boardAfter.board.cards.find((card: { id: number }) => card.id === wantId);
      expect(wantAfter).toMatchObject({
        title: DRAFT.title,
        status: "granted",
        maker_note: "The fountain photograph is yours.",
      });
      expect(cardAfter).toMatchObject({
        title: DRAFT.title,
        status: "granted",
        maker_note: "The fountain photograph is yours.",
      });
      expect(wantsAfter.pending_count).toBe(0);
      expect(wantsAfter.open_slots).toBe(2);
    } finally {
      await app.close();
      db.close();
    }
  });
});
