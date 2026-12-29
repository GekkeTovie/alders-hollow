import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { RealtimeEvent } from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import {
  LETTER_BOARD_CAPACITY,
  LETTER_BOARD_RATE_WINDOW_MS,
  LetterBoardService,
} from "../src/sim/LetterBoardService";

const T0 = Date.UTC(2026, 11, 29, 10, 0, 0);
const NOW_ISO = "2026-12-29T10:00:00.000Z";
const tmpDirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    try {
      await cleanups.pop()?.();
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-letter-board-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "letters.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
      TRELLIS_WORKER_TOKEN: "test-worker-token",
    },
  });
}

function setup() {
  const config = makeConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const inventory = new InventoryEngine(store, {
    publicWebDir: config.publicWebDir,
    limits: config.craftingLimits,
    now: () => NOW_ISO,
    recipes: config.crafting.recipes,
    runes: config.runes.recipes,
  });
  inventory.ensureSeedCatalog(1, NOW_ISO);
  const repository = new V21Repository(store);
  const engine = new WorldEngine(config, store, { nowMs: Date.UTC(2026, 11, 29, 20, 0, 0), tickMs: 1000, seed: 42 });
  const clock = { now: T0 };
  const props = new WorldPropsState(store, config, { nowMs: () => clock.now });
  const board = new LetterBoardService(props, { nowMs: () => clock.now });
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, board, clock };
}

function makeApp(h: ReturnType<typeof setup>): { app: FastifyInstance; events: RealtimeEvent[] } {
  const events: RealtimeEvent[] = [];
  const app = Fastify({ logger: false });
  registerV21Routes(app, {
    config: h.config,
    store: h.store,
    engine: h.engine,
    hub: { broadcast: (event: RealtimeEvent) => events.push(event) } as unknown as V21RouteDeps["hub"],
    inventory: h.inventory,
    repository: h.repository,
    envelope: (payload) => ({ v: 1 as const, at: NOW_ISO, ...payload }),
    fail: (reply, status, code, message, extra) => reply.code(status).send({ error: { code, message, ...extra } }),
    nowIso: () => NOW_ISO,
    limiter: { check: () => ({ allowed: true, retryAfterSec: 0 }) },
    nowMs: () => h.clock.now,
  });
  cleanups.push(() => app.close());
  return { app, events };
}

function json(response: { body: string }): any {
  return JSON.parse(response.body);
}

describe("Golf 3 — letter board on world_props_state", () => {
  it("queues letters and rate limits each visitor per time window", () => {
    const h = setup();
    const empty = h.board.view("Rook");
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.board).toMatchObject({
      prop_id: "letter_board:roost",
      capacity: 12,
      count: 0,
      remaining: 12,
      max_length: 140,
      rate_limit: { max: 2, window_sec: 600 },
      visitor: { remaining: 2, retry_after_sec: 0 },
    });
    expect(empty.board.letters).toEqual([]);

    expect(h.board.post("Rook", "  First letter for Alder.  ")).toMatchObject({ ok: true });
    expect(h.board.post("Rook", "Second letter for Alder.")).toMatchObject({ ok: true });
    const fullQuota = h.board.view("Rook");
    expect(fullQuota.ok).toBe(true);
    if (fullQuota.ok) {
      expect(fullQuota.board.count).toBe(2);
      expect(fullQuota.board.visitor).toMatchObject({ remaining: 0 });
      expect(fullQuota.board.visitor?.retry_after_sec).toBeGreaterThan(590);
      expect(fullQuota.board.letters.map((letter) => letter.text)).toEqual([
        "First letter for Alder.",
        "Second letter for Alder.",
      ]);
    }

    const blocked = h.board.post("Rook", "Third letter should not fit.");
    expect(blocked).toMatchObject({ ok: false, error: "rate_limited" });
    if (!blocked.ok) {
      expect(blocked.retryAfterSec).toBeGreaterThan(0);
      expect(blocked.retryAfterSec).toBeLessThanOrEqual(600);
    }
    const stored = h.props.get("letter_board:roost");
    expect(stored?.kind).toBe("letter_board");
    expect((stored?.state.letters as unknown[]).length).toBe(2);
    expect((stored?.state.recent as Record<string, unknown[]>).rook).toHaveLength(2);
    expect(stored?.updated_by).toBe("Rook");

    // The limit is per visitor, not global.
    expect(h.board.post("Merlijn", "A letter from Merlijn.")).toMatchObject({ ok: true });
    const afterMerlijn = h.board.view("Rook");
    expect(afterMerlijn.ok).toBe(true);
    if (afterMerlijn.ok) {
      expect(afterMerlijn.board.count).toBe(3);
      expect(afterMerlijn.board.visitor?.remaining).toBe(0);
    }

    // After the window the same visitor may write again.
    h.clock.now += LETTER_BOARD_RATE_WINDOW_MS;
    const reopened = h.board.view("Rook");
    expect(reopened.ok).toBe(true);
    if (reopened.ok) expect(reopened.board.visitor).toMatchObject({ remaining: 2, retry_after_sec: 0 });
    expect(h.board.post("Rook", "A new day, a new letter.")).toMatchObject({ ok: true });

    expect(h.board.post("Rook", "   ")).toMatchObject({ ok: false, error: "invalid_letter" });
    expect(h.board.post("Rook", "x".repeat(141))).toMatchObject({ ok: false, error: "invalid_letter" });
    expect(h.board.post("Rook", "bad\u0007text")).toMatchObject({ ok: false, error: "invalid_letter" });
  });

  it("rejects a 13th letter when the queue is full", () => {
    const h = setup();
    for (let index = 1; index <= LETTER_BOARD_CAPACITY; index += 1) {
      expect(h.board.post(`Guest ${index}`, `Letter number ${index}.`)).toMatchObject({ ok: true });
    }
    const full = h.board.view("Guest 13");
    expect(full.ok).toBe(true);
    if (full.ok) {
      expect(full.board.count).toBe(12);
      expect(full.board.remaining).toBe(0);
      expect(full.board.visitor?.remaining).toBe(2);
    }
    expect(h.board.post("Guest 13", "One letter too many.")).toMatchObject({ ok: false, error: "board_full" });
    const stored = h.props.get("letter_board:roost");
    expect((stored?.state.letters as unknown[]).length).toBe(12);
    expect(JSON.stringify(stored?.state.letters)).not.toContain("One letter too many.");
  });

  it("serves GET and POST with validation, events and rate limit headers", async () => {
    const h = setup();
    const { app, events } = makeApp(h);

    const view = await app.inject({ method: "GET", url: "/api/v1/letter-board?visitor_id=Rook" });
    expect(view.statusCode).toBe(200);
    expect(json(view).board).toMatchObject({
      prop_id: "letter_board:roost",
      capacity: 12,
      count: 0,
      max_length: 140,
      rate_limit: { max: 2, window_sec: 600 },
      visitor: { remaining: 2, retry_after_sec: 0 },
    });

    const first = await app.inject({
      method: "POST",
      url: "/api/v1/letter-board/letters",
      payload: { visitor_id: "Rook", text: "Hello Alder." },
    });
    expect(first.statusCode).toBe(201);
    expect(json(first).letter).toMatchObject({ visitor_id: "Rook", text: "Hello Alder." });
    expect(json(first).board).toMatchObject({ count: 1, visitor: { remaining: 1 } });
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);

    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/letter-board/letters",
          payload: { visitor_id: "Rook", text: "Second note." },
        })
      ).statusCode,
    ).toBe(201);

    const limited = await app.inject({
      method: "POST",
      url: "/api/v1/letter-board/letters",
      payload: { visitor_id: "Rook", text: "Third note." },
    });
    expect(limited.statusCode).toBe(429);
    expect(json(limited).error.code).toBe("RATE_LIMITED");
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect(json(limited).error.retry_after_seconds).toBeGreaterThan(0);

    const tooLong = await app.inject({
      method: "POST",
      url: "/api/v1/letter-board/letters",
      payload: { visitor_id: "Rook", text: "x".repeat(141) },
    });
    expect(tooLong.statusCode).toBe(400);
    expect(json(tooLong).error.code).toBe("VALIDATION_ERROR");
    const unknownField = await app.inject({
      method: "POST",
      url: "/api/v1/letter-board/letters",
      payload: { visitor_id: "Rook", text: "Hi", extra: true },
    });
    expect(unknownField.statusCode).toBe(400);
    const badVisitor = await app.inject({ method: "GET", url: "/api/v1/letter-board?visitor_id=%3Cbad%3E" });
    expect(badVisitor.statusCode).toBe(400);

    const propsList = await app.inject({ method: "GET", url: "/api/v1/world/props" });
    const boardProp = json(propsList).props.find((prop: { id: string }) => prop.id === "letter_board:roost");
    expect(boardProp.kind).toBe("letter_board");
    expect(boardProp.state.letters).toHaveLength(2);
    expect(boardProp.updated_by).toBe("Rook");

    // Another visitor can still write; the first visitor is allowed again after the window.
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/letter-board/letters",
          payload: { visitor_id: "Merlijn", text: "Another visitor." },
        })
      ).statusCode,
    ).toBe(201);
    h.clock.now += LETTER_BOARD_RATE_WINDOW_MS;
    const reopened = await app.inject({ method: "GET", url: "/api/v1/letter-board?visitor_id=Rook" });
    expect(json(reopened).board.visitor).toMatchObject({ remaining: 2, retry_after_sec: 0 });
  });

  it("returns BOARD_FULL when twelve letters are waiting", async () => {
    const h = setup();
    const { app } = makeApp(h);
    for (let index = 1; index <= 12; index += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/letter-board/letters",
        payload: { visitor_id: `Guest ${index}`, text: `Letter ${index}.` },
      });
      expect(response.statusCode).toBe(201);
    }
    const full = await app.inject({
      method: "POST",
      url: "/api/v1/letter-board/letters",
      payload: { visitor_id: "Guest 13", text: "No room." },
    });
    expect(full.statusCode).toBe(409);
    expect(json(full).error.code).toBe("BOARD_FULL");
    const view = await app.inject({ method: "GET", url: "/api/v1/letter-board" });
    expect(json(view).board).toMatchObject({ count: 12, remaining: 0 });
  });

  it("reads the oldest letter with the highest priority and moves it to the read list", () => {
    const h = setup();
    const normal = h.board.post("Rook", "Old normal letter.");
    h.clock.now += 1000;
    const urgent = h.board.post("Mira", "New urgent letter.", 2);
    h.clock.now += 1000;
    const urgentNewer = h.board.post("Noa", "Newer urgent letter.", 2);
    expect(h.board.post("Rook", "Bad priority.", 3)).toMatchObject({ ok: false, error: "invalid_letter" });
    expect(normal.ok && urgent.ok && urgentNewer.ok).toBe(true);
    const normalId = normal.ok ? normal.letter.id : "";
    const urgentId = urgent.ok ? urgent.letter.id : "";
    const urgentNewerId = urgentNewer.ok ? urgentNewer.letter.id : "";
    const before = h.board.view();
    expect(before.ok).toBe(true);
    if (before.ok) {
      expect(before.board.count).toBe(3);
      expect(before.board.letters.map((letter) => letter.priority)).toEqual([0, 2, 2]);
      expect(before.board.read_count).toBe(0);
      expect(before.board.read_letters).toEqual([]);
    }

    const first = h.board.readNext({ now: "2026-12-29T10:05:00.000Z" });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.letter).toMatchObject({
        id: urgentId,
        priority: 2,
        read_by: "alder",
        read_at: "2026-12-29T10:05:00.000Z",
      });
      expect(first.board.count).toBe(2);
      expect(first.board.read_count).toBe(1);
      expect(first.board.read_letters.map((letter) => letter.id)).toEqual([urgentId]);
      expect(first.board.letters.map((letter) => letter.id)).toEqual([normalId, urgentNewerId]);
    }

    const second = h.board.readNext({ now: "2026-12-29T10:06:00.000Z" });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.letter.id).toBe(urgentNewerId);
      expect(second.board.read_count).toBe(2);
    }
    const third = h.board.readNext();
    expect(third.ok).toBe(true);
    if (third.ok) {
      expect(third.letter.id).toBe(normalId);
      expect(third.board.count).toBe(0);
      expect(third.board.read_count).toBe(3);
      expect(third.board.read_letters.map((letter) => letter.id)).toEqual([urgentId, urgentNewerId, normalId]);
    }
    expect(h.board.readNext()).toMatchObject({ ok: false, error: "board_empty" });
    const stored = h.props.get("letter_board:roost");
    expect((stored?.state.letters as unknown[]).length).toBe(0);
    expect((stored?.state.read_letters as unknown[]).length).toBe(3);
  });

  it("connects Alder's read_letter_board action to the waiting queue", () => {
    const h = setup();
    const events: RealtimeEvent[] = [];
    h.engine.setCallbacks({ onEvent: (event) => events.push(event), onDecisionNeeded: () => {} });
    const normal = h.board.post("Rook", "Normal first.");
    h.clock.now += 1000;
    const urgent = h.board.post("Mira", "Urgent second.", 2);
    const normalId = normal.ok ? normal.letter.id : "";
    const urgentId = urgent.ok ? urgent.letter.id : "";
    expect(h.engine.getAvailableActions().some((action) => action.action === "read_letter_board")).toBe(true);
    const accepted = h.engine.applyDecision(
      {
        feeling_words: "curious",
        thought: "Someone left a letter on the board.",
        moves: [
          {
            action: "read_letter_board",
            target: "roost",
            params: {},
            why: "Read the letter board.",
            speech: "Let me read the letter.",
          },
        ],
      },
      { source: "fallback", trigger: "visitor_point" },
    );
    expect(accepted).toMatchObject({ accepted: 1, rejected: [] });
    h.engine.advance(15);
    const view = h.board.view();
    expect(view.ok).toBe(true);
    if (view.ok) {
      expect(view.board.count).toBe(1);
      expect(view.board.read_count).toBe(1);
      expect(view.board.read_letters[0]).toMatchObject({ id: urgentId, priority: 2, read_by: "alder" });
      expect(view.board.letters.map((letter) => letter.id)).toEqual([normalId]);
    }
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);
    expect(
      events.some(
        (event) => event.type === "action_completed" && (event.data as { action?: string }).action === "read_letter_board",
      ),
    ).toBe(true);
  });

  it("queues Alder's read action via route and exposes read state", async () => {
    const h = setup();
    const { app } = makeApp(h);
    h.engine.setCallbacks({ onDecisionNeeded: () => {} });
    const empty = await app.inject({ method: "POST", url: "/api/v1/letter-board/read", payload: {} });
    expect(empty.statusCode).toBe(409);
    expect(json(empty).error.code).toBe("BOARD_EMPTY");
    const posted = await app.inject({
      method: "POST",
      url: "/api/v1/letter-board/letters",
      payload: { visitor_id: "Rook", text: "Read me.", priority: 2 },
    });
    expect(posted.statusCode).toBe(201);
    expect(json(posted).letter.priority).toBe(2);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/letter-board/letters",
          payload: { visitor_id: "Mira", text: "Bad priority.", priority: 3 },
        })
      ).statusCode,
    ).toBe(400);
    const asked = await app.inject({
      method: "POST",
      url: "/api/v1/letter-board/read",
      payload: { visitor_id: "Rook" },
    });
    expect(asked.statusCode).toBe(202);
    expect(json(asked)).toMatchObject({ requested: true, action: "read_letter_board" });
    expect(
      (await app.inject({ method: "POST", url: "/api/v1/letter-board/read", payload: { extra: true } })).statusCode,
    ).toBe(400);
    h.engine.advance(15);
    const view = await app.inject({ method: "GET", url: "/api/v1/letter-board" });
    expect(json(view).board).toMatchObject({ count: 0, read_count: 1 });
    expect(json(view).board.read_letters[0]).toMatchObject({ text: "Read me.", read_by: "alder", priority: 2 });
  });

  it("removes test letters only with worker auth", async () => {
    const h = setup();
    const { app, events } = makeApp(h);
    const a = h.board.post("Test A", "Test one.");
    const b = h.board.post("Test B", "Test two.");
    const c = h.board.post("Test C", "Test three.");
    expect(a.ok && b.ok && c.ok).toBe(true);
    const ids = [a.ok ? a.letter.id : "", b.ok ? b.letter.id : "", c.ok ? c.letter.id : ""];
    h.board.readNext();
    const noAuth = await app.inject({ method: "DELETE", url: "/api/v1/letter-board/letters", payload: { ids } });
    expect(noAuth.statusCode).toBe(401);
    expect(json(noAuth).error.code).toBe("UNAUTHORIZED");
    const wrong = await app.inject({
      method: "DELETE",
      url: "/api/v1/letter-board/letters",
      headers: { authorization: "Bearer wrong-token" },
      payload: { ids },
    });
    expect(wrong.statusCode).toBe(401);
    const bad = await app.inject({
      method: "DELETE",
      url: "/api/v1/letter-board/letters",
      headers: { authorization: "Bearer test-worker-token" },
      payload: { ids: [] },
    });
    expect(bad.statusCode).toBe(400);
    const removed = await app.inject({
      method: "DELETE",
      url: "/api/v1/letter-board/letters",
      headers: { authorization: "Bearer test-worker-token" },
      payload: { ids },
    });
    expect(removed.statusCode).toBe(200);
    expect(json(removed)).toMatchObject({
      removed: 3,
      removed_ids: ids,
      board: { count: 0, remaining: 12, read_count: 0, read_letters: [] },
    });
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);
    const stored = h.props.get("letter_board:roost");
    expect((stored?.state.letters as unknown[]).length).toBe(0);
    expect((stored?.state.read_letters as unknown[]).length).toBe(0);
  });
});
