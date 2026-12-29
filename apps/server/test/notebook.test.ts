import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  MOVED_COOLDOWN_MS,
  MOVED_FIXED_PLACES,
  MovedFixedPlaceSchema,
  MovedObserveInputSchema,
  NOTEBOOK_ID,
  formatMovedCoords,
  movedNoteText,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import { NotebookService } from "../src/sim/NotebookService";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-notebook-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "notebook.db"),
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
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 42 });
  const clock = { now: T0 };
  const props = new WorldPropsState(store, config, { nowMs: () => clock.now });
  const notebook = new NotebookService(props, { nowMs: () => clock.now });
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, notebook, clock };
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

const rest = { held_by: null, hand: null, worn_by: null } as const;

describe("Golf 7 — Alder notices moved props in his notebook", () => {
  it("validates fixed places, note text and strict observe input with Zod", () => {
    expect(MOVED_FIXED_PLACES.map((place) => [place.prop_id, place.slug, place.home_x, place.home_z])).toEqual([
      ["item:brass_cup", "brass_cup", 4.5, -27],
      ["item:paper_lantern", "paper_lantern", -4.5, -27],
      ["hat:spare", "spare_hat", 4.5, -31],
    ]);
    expect(MOVED_FIXED_PLACES.every((place) => MovedFixedPlaceSchema.safeParse(place).success)).toBe(true);
    expect(MOVED_COOLDOWN_MS).toBe(10_000);
    expect(new Set(MOVED_FIXED_PLACES.map((place) => place.prop_id)).size).toBe(3);

    expect(MovedFixedPlaceSchema.safeParse({ ...MOVED_FIXED_PLACES[0], extra: true }).success).toBe(false);
    expect(MovedFixedPlaceSchema.safeParse({ ...MOVED_FIXED_PLACES[0], home_x: Number.NaN }).success).toBe(false);
    expect(MovedObserveInputSchema.safeParse({ visitor_id: "Rook" }).success).toBe(true);
    expect(MovedObserveInputSchema.safeParse({ visitor_id: "Rook", extra: true }).success).toBe(false);
    expect(MovedObserveInputSchema.safeParse({ visitor_id: "" }).success).toBe(false);
    expect(MovedObserveInputSchema.safeParse({}).success).toBe(false);

    expect(formatMovedCoords(1.2, -29.2)).toBe("(1.2, -29.2)");
    expect(movedNoteText("moved", "Small brass cup", 1.2, -29.2, 4.5, -27)).toBe(
      "Small brass cup is no longer in its fixed place (4.5, -27). It now stands at (1.2, -29.2).",
    );
    expect(movedNoteText("returned", "Small brass cup", 4.5, -27, 4.5, -27)).toBe(
      "Small brass cup is back in its fixed place at (4.5, -27).",
    );
  });

  it("seeds the notebook and fixed places on world_props_state", () => {
    const h = setup();
    const notebookRow = h.props.get(NOTEBOOK_ID);
    expect(notebookRow?.kind).toBe("notebook");
    expect(notebookRow?.state).toMatchObject({ x: 0, z: -29.4, notes: [], tracks: {} });
    expect(h.props.get("item:brass_cup")?.state).toMatchObject({ home_x: 4.5, home_z: -27 });
    expect(h.props.get("item:paper_lantern")?.state).toMatchObject({ home_x: -4.5, home_z: -27 });
    expect(h.props.get("hat:spare")?.state).toMatchObject({ home_x: 4.5, home_z: -31 });

    const view = h.notebook.view();
    expect(view.ok).toBe(true);
    if (!view.ok) return;
    expect(view.notebook).toMatchObject({
      prop_id: NOTEBOOK_ID,
      label: "Alder's notebook",
      cooldown_ms: MOVED_COOLDOWN_MS,
      notes: [],
      counts: { moved: 0, home: 3, carried: 0, worn: 0, notes: 0, max_notes: 60 },
    });
    expect(view.notebook.places.map((place) => [place.prop_id, place.status, place.home_x, place.home_z])).toEqual([
      ["item:brass_cup", "home", 4.5, -27],
      ["item:paper_lantern", "home", -4.5, -27],
      ["hat:spare", "home", 4.5, -31],
    ]);
  });

  it("notes a moved prop once with cooldown, keeps the fixed place and notes the return", () => {
    const h = setup();
    const baseline = h.notebook.observe("Rook");
    expect(baseline.ok).toBe(true);
    if (!baseline.ok) return;
    expect(baseline.observed).toBe(3);
    expect(baseline.note).toBeNull();
    const again = h.notebook.observe("Rook");
    expect(again.ok && again.changed).toBe(false);

    expect(h.props.setMovableState("item:brass_cup", { ...rest, x: 1.2, z: -29.2 }, { actor: "Rook" }).ok).toBe(true);
    expect(h.props.get("item:brass_cup")?.state).toMatchObject({ x: 1.2, z: -29.2, home_x: 4.5, home_z: -27 });

    const first = h.notebook.observe("Rook");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.note).toMatchObject({
      kind: "moved",
      prop_id: "item:brass_cup",
      label: "Small brass cup",
      x: 1.2,
      z: -29.2,
      home_x: 4.5,
      home_z: -27,
      created_by: "Rook",
      created_at: NOW_ISO,
    });
    expect(first.note?.text).toBe(
      "Small brass cup is no longer in its fixed place (4.5, -27). It now stands at (1.2, -29.2).",
    );
    expect(first.notebook.notes).toHaveLength(1);
    expect(first.notebook.places.find((place) => place.slug === "brass_cup")).toMatchObject({
      status: "moved",
      displaced: true,
      x: 1.2,
      z: -29.2,
      home_x: 4.5,
      home_z: -27,
      last_note_kind: "moved",
      note_count: 1,
    });
    expect(h.props.get(NOTEBOOK_ID)?.state.notes).toHaveLength(1);

    // A second move inside the rest period is suppressed and stays pending; one note follows after the rest.
    h.clock.now = T0 + 3000;
    expect(h.props.setMovableState("item:brass_cup", { ...rest, x: 1.8, z: -29.4 }, { actor: "Rook" }).ok).toBe(true);
    const suppressed = h.notebook.observe("Rook");
    expect(suppressed.ok).toBe(true);
    if (!suppressed.ok) return;
    expect(suppressed.note).toBeNull();
    expect(suppressed.changed).toBe(true);
    expect(suppressed.notebook.notes).toHaveLength(1);
    expect(suppressed.notebook.places.find((place) => place.slug === "brass_cup")).toMatchObject({ x: 1.8, z: -29.4 });

    h.clock.now = T0 + 10_000;
    const pending = h.notebook.observe("Rook");
    expect(pending.ok).toBe(true);
    if (!pending.ok) return;
    expect(pending.note).toMatchObject({ kind: "moved", x: 1.8, z: -29.4 });
    expect(pending.notebook.notes).toHaveLength(2);
    expect(pending.notebook.places.find((place) => place.slug === "brass_cup")?.note_count).toBe(2);

    // Props in a hand wait until they rest again.
    h.clock.now = T0 + 22_000;
    expect(
      h.props.setMovableState("item:brass_cup", { held_by: "Rook", hand: "left", worn_by: null, x: 2, z: -29 }, {
        actor: "Rook",
      }).ok,
    ).toBe(true);
    const carried = h.notebook.observe("Rook");
    expect(carried.ok).toBe(true);
    if (!carried.ok) return;
    expect(carried.observed).toBe(2);
    expect(carried.note).toBeNull();
    expect(carried.notebook.places.find((place) => place.slug === "brass_cup")).toMatchObject({ status: "carried" });

    // Putting it back on its fixed place is noted as returned.
    h.clock.now = T0 + 23_000;
    expect(h.props.setMovableState("item:brass_cup", { ...rest, x: 4.5, z: -27 }, { actor: "Rook" }).ok).toBe(true);
    const returned = h.notebook.observe("Rook");
    expect(returned.ok).toBe(true);
    if (!returned.ok) return;
    expect(returned.note).toMatchObject({ kind: "returned", x: 4.5, z: -27 });
    expect(returned.note?.text).toBe("Small brass cup is back in its fixed place at (4.5, -27).");
    expect(returned.notebook.places.find((place) => place.slug === "brass_cup")).toMatchObject({
      status: "home",
      displaced: false,
      last_note_kind: "returned",
    });
    expect(returned.notebook.notes[0].kind).toBe("returned");
    expect(returned.notebook.notes).toHaveLength(3);
  });

  it("skips a worn hat and keeps the notebook capped at 60 notes", () => {
    const h = setup();
    h.notebook.observe("Rook");
    h.props.setMovableState("hat:spare", { held_by: null, hand: null, worn_by: "alder", x: 4.5, z: -31 }, { actor: "Alder" });
    const worn = h.notebook.observe("Rook");
    expect(worn.ok).toBe(true);
    if (!worn.ok) return;
    expect(worn.observed).toBe(2);
    expect(worn.notebook.places.find((place) => place.slug === "spare_hat")).toMatchObject({ status: "worn" });

    const many = Array.from({ length: 65 }, (_, index) => ({
      id: `note-${index}`,
      kind: "moved" as const,
      prop_id: "item:brass_cup",
      label: "Small brass cup",
      x: 1,
      z: -29,
      home_x: 4.5,
      home_z: -27,
      text: `note ${index}`,
      created_at: NOW_ISO,
      created_by: "Rook",
    }));
    expect(h.props.setNotebookState(NOTEBOOK_ID, { x: 0, z: -29.4, notes: many, tracks: {} }, { actor: "Rook" }).ok).toBe(true);
    const view = h.notebook.view();
    expect(view.ok).toBe(true);
    if (!view.ok) return;
    expect(view.notebook.notes).toHaveLength(60);
    expect(view.notebook.notes[0].id).toBe("note-64");
    expect(view.notebook.notes[59].id).toBe("note-5");
  });

  it("serves notebook routes with envelopes, broadcasts and error codes", async () => {
    const h = setup();
    const { app, events } = makeApp(h);

    const initial = await app.inject({ method: "GET", url: "/api/v1/notebook" });
    expect(initial.statusCode).toBe(200);
    expect(json(initial).notebook).toMatchObject({ prop_id: NOTEBOOK_ID, counts: { home: 3, notes: 0 } });
    expect(json(initial).notebook.places).toHaveLength(3);

    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/notebook/observe",
      payload: { visitor_id: "Rook", extra: true },
    });
    expect(invalid.statusCode).toBe(400);
    expect(json(invalid).error.code).toBe("VALIDATION_ERROR");
    const missing = await app.inject({ method: "POST", url: "/api/v1/notebook/observe", payload: {} });
    expect(missing.statusCode).toBe(400);
    expect(json(missing).error.code).toBe("VALIDATION_ERROR");

    const baseline = await app.inject({
      method: "POST",
      url: "/api/v1/notebook/observe",
      payload: { visitor_id: "Rook" },
    });
    expect(baseline.statusCode).toBe(200);
    expect(json(baseline)).toMatchObject({ observed: 3, changed: true, note: null });
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("world_props_updated");

    const quiet = await app.inject({
      method: "POST",
      url: "/api/v1/notebook/observe",
      payload: { visitor_id: "Rook" },
    });
    expect(quiet.statusCode).toBe(200);
    expect(json(quiet)).toMatchObject({ observed: 3, changed: false, note: null });
    expect(events).toHaveLength(1);

    h.props.setMovableState("item:paper_lantern", { ...rest, x: -2.2, z: -29.1 }, { actor: "Rook" });
    const moved = await app.inject({
      method: "POST",
      url: "/api/v1/notebook/observe",
      payload: { visitor_id: "Rook" },
    });
    expect(moved.statusCode).toBe(200);
    expect(json(moved).changed).toBe(true);
    expect(json(moved).note).toMatchObject({ kind: "moved", prop_id: "item:paper_lantern", x: -2.2, z: -29.1 });
    expect(json(moved).note.text).toContain("Paper lantern");
    expect(json(moved).note.text).toContain("(-2.2, -29.1)");
    expect(events).toHaveLength(2);

    const stored = await app.inject({ method: "GET", url: "/api/v1/notebook" });
    expect(stored.statusCode).toBe(200);
    expect(json(stored).notebook.notes).toHaveLength(1);
    expect(json(stored).notebook.notes[0].kind).toBe("moved");
    expect(json(stored).notebook.places.find((place: any) => place.slug === "paper_lantern").status).toBe("moved");

    // The fixed place lives on world_props_state together with the current position.
    const lanternRow = h.props.get("item:paper_lantern");
    expect(lanternRow?.state).toMatchObject({ x: -2.2, z: -29.1, home_x: -4.5, home_z: -27 });
  });
});
