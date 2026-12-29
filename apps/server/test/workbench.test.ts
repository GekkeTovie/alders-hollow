import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  WORKBENCH_ID,
  WORKBENCH_PARTS,
  WORKBENCH_PROTOTYPE_HISTORY_MAX,
  WORKBENCH_RECIPES,
  WorkbenchCombineInputSchema,
  WorkbenchPartSchema,
  WorkbenchRecipeSchema,
  findWorkbenchRecipe,
  recipePartsKey,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { registerV21Routes, type V21RouteDeps } from "../src/api/v21Routes";
import { WorldEngine } from "../src/sim/WorldEngine";
import { WorldPropsState } from "../src/sim/WorldPropsState";
import { WorkbenchService } from "../src/sim/WorkbenchService";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-workbench-"));
  tmpDirs.push(dir);
  const publicWebDir = path.join(dir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  return loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "workbench.db"),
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
  const workbench = new WorkbenchService(props, { nowMs: () => clock.now });
  cleanups.push(() => store.close());
  return { config, store, inventory, repository, engine, props, workbench, clock };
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

describe("Golf 5 — workbench on world_props_state", () => {
  it("validates the fixed part and recipe whitelists with Zod", () => {
    expect(WORKBENCH_PARTS.map((part) => part.id)).toEqual(["brass_cup", "paper_lantern", "spare_hat"]);
    expect(WORKBENCH_RECIPES.map((recipe) => recipe.id)).toEqual(["lantern_cup", "lantern_hat"]);
    expect(WORKBENCH_PARTS.every((part) => WorkbenchPartSchema.safeParse(part).success)).toBe(true);
    expect(WORKBENCH_RECIPES.every((recipe) => WorkbenchRecipeSchema.safeParse(recipe).success)).toBe(true);

    expect(WorkbenchPartSchema.safeParse({ id: "banana", prop_id: "item:x", label: "Banana" }).success).toBe(false);
    expect(
      WorkbenchPartSchema.safeParse({ id: "brass_cup", prop_id: "item:brass_cup", label: "Cup", extra: true }).success,
    ).toBe(false);
    expect(
      WorkbenchRecipeSchema.safeParse({
        id: "bad_recipe",
        parts: ["brass_cup", "banana"],
        output_id: "bad_output",
        output_label: "Bad",
        description: "Uses a part outside the whitelist.",
      }).success,
    ).toBe(false);
    expect(
      WorkbenchRecipeSchema.safeParse({
        id: "same_parts",
        parts: ["brass_cup", "brass_cup"],
        output_id: "same_output",
        output_label: "Same",
        description: "Uses the same part twice.",
      }).success,
    ).toBe(false);
    expect(
      WorkbenchRecipeSchema.safeParse({
        id: "Bad Id",
        parts: ["brass_cup", "paper_lantern"],
        output_id: "bad_output",
        output_label: "Bad",
        description: "Invalid id.",
      }).success,
    ).toBe(false);

    expect(recipePartsKey(["paper_lantern", "brass_cup"])).toBe("brass_cup+paper_lantern");
    expect(findWorkbenchRecipe(["paper_lantern", "brass_cup"])?.id).toBe("lantern_cup");
    expect(findWorkbenchRecipe(["spare_hat", "paper_lantern"])?.id).toBe("lantern_hat");
    expect(findWorkbenchRecipe(["brass_cup", "spare_hat"])).toBeNull();

    expect(
      WorkbenchCombineInputSchema.safeParse({ visitor_id: "Rook", parts: ["paper_lantern", "brass_cup"] }).success,
    ).toBe(true);
    expect(
      WorkbenchCombineInputSchema.safeParse({ visitor_id: "Rook", parts: ["brass_cup", "banana"] }).success,
    ).toBe(false);
    expect(
      WorkbenchCombineInputSchema.safeParse({ visitor_id: "Rook", parts: ["brass_cup", "brass_cup"] }).success,
    ).toBe(false);
    expect(WorkbenchCombineInputSchema.safeParse({ visitor_id: "Rook", parts: ["brass_cup"] }).success).toBe(false);
    expect(
      WorkbenchCombineInputSchema.safeParse({
        visitor_id: "Rook",
        parts: ["brass_cup", "paper_lantern", "spare_hat", "brass_cup"],
      }).success,
    ).toBe(false);
    expect(
      WorkbenchCombineInputSchema.safeParse({
        visitor_id: "Rook",
        parts: ["brass_cup", "paper_lantern"],
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      WorkbenchCombineInputSchema.safeParse({ visitor_id: "", parts: ["brass_cup", "paper_lantern"] }).success,
    ).toBe(false);
  });

  it("shows whitelisted parts with their live world state and empty prototype history", () => {
    const h = setup();
    const result = h.workbench.view();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.workbench).toMatchObject({
      prop_id: WORKBENCH_ID,
      label: "Roost workbench",
      x: 7.2,
      z: -28.8,
      success_count: 0,
      failed_count: 0,
      prototype_limit: WORKBENCH_PROTOTYPE_HISTORY_MAX,
    });
    expect(result.workbench.parts.map((part) => [part.id, part.state, part.available])).toEqual([
      ["brass_cup", "free", true],
      ["paper_lantern", "free", true],
      ["spare_hat", "free", true],
    ]);
    expect(result.workbench.recipes).toHaveLength(2);
    expect(result.workbench.prototypes).toEqual([]);
    expect(h.props.get(WORKBENCH_ID)?.state).toMatchObject({ x: 7.2, z: -28.8, prototypes: [] });

    h.props.setMovableState(
      "item:brass_cup",
      { x: 4.5, z: -27, held_by: "Visitor-1", hand: "left", worn_by: null },
      { actor: "Visitor-1", now: NOW_ISO },
    );
    h.props.setMovableState(
      "hat:spare",
      { x: 4.5, z: -31, held_by: null, hand: null, worn_by: "alder" },
      { actor: "Visitor-2", now: NOW_ISO },
    );
    const after = h.workbench.view();
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.workbench.parts.map((part) => [part.id, part.state, part.available])).toEqual([
      ["brass_cup", "held", false],
      ["paper_lantern", "free", true],
      ["spare_hat", "worn", false],
    ]);
  });

  it("combines a matching recipe and stores the prototype with its used parts", () => {
    const h = setup();
    const result = h.workbench.combine("Rook", ["paper_lantern", "brass_cup"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result).toMatchObject({
      accepted: true,
      code: "OK",
      prototype: {
        outcome: "success",
        recipe_id: "lantern_cup",
        output_id: "lantern_cup",
        output_label: "Lantern cup",
        code: "OK",
        created_by: "Rook",
        created_at: NOW_ISO,
      },
    });
    expect(result.prototype.parts.map((part) => part.id)).toEqual(["paper_lantern", "brass_cup"]);
    expect(result.prototype.parts.map((part) => part.prop_id)).toEqual(["item:paper_lantern", "item:brass_cup"]);
    expect(result.workbench.success_count).toBe(1);
    expect(result.workbench.failed_count).toBe(0);
    expect(result.workbench.prototypes).toHaveLength(1);

    const stored = h.props.get(WORKBENCH_ID);
    expect(stored?.kind).toBe("workbench");
    expect(stored?.updated_by).toBe("Rook");
    expect(stored?.state.prototypes).toEqual([result.prototype]);
    expect(h.props.get("item:brass_cup")?.state).toMatchObject({
      x: 4.5,
      z: -27,
      held_by: null,
      hand: null,
      worn_by: null,
    });
    expect(h.props.get("item:paper_lantern")?.state).toMatchObject({ held_by: null, worn_by: null });

    const second = h.workbench.combine("Rook", ["spare_hat", "paper_lantern"]);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.prototype).toMatchObject({ outcome: "success", recipe_id: "lantern_hat", output_label: "Lantern hat" });
    const storedAfter = h.props.get(WORKBENCH_ID);
    expect((storedAfter?.state.prototypes as unknown[]).length).toBe(2);
  });

  it("keeps a failed prototype with the used parts as evidence for an unknown combination", () => {
    const h = setup();
    const result = h.workbench.combine("Rook", ["brass_cup", "spare_hat"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result).toMatchObject({
      accepted: false,
      code: "WORKBENCH_NO_RECIPE",
      prototype: {
        outcome: "failed",
        recipe_id: null,
        output_id: null,
        output_label: "Failed prototype",
        code: "WORKBENCH_NO_RECIPE",
        created_by: "Rook",
      },
    });
    expect(result.prototype.message).toContain("No recipe matches");
    expect(result.prototype.parts.map((part) => part.id)).toEqual(["brass_cup", "spare_hat"]);
    expect(result.prototype.parts.map((part) => part.label)).toEqual(["Small brass cup", "Spare brimmed hat"]);
    expect(result.workbench.failed_count).toBe(1);
    expect(result.workbench.success_count).toBe(0);

    const stored = h.props.get(WORKBENCH_ID);
    expect(stored?.state.prototypes).toEqual([result.prototype]);
    expect(stored?.updated_by).toBe("Rook");
    const view = h.workbench.view();
    expect(view.ok).toBe(true);
    if (!view.ok) return;
    expect(view.workbench.prototypes).toHaveLength(1);
    expect(view.workbench.prototypes[0]).toMatchObject({ outcome: "failed", code: "WORKBENCH_NO_RECIPE" });
  });

  it("refuses parts that are held, worn or missing and keeps the history bounded", () => {
    const h = setup();
    h.props.setMovableState(
      "item:brass_cup",
      { x: 4.5, z: -27, held_by: "Visitor-1", hand: "left", worn_by: null },
      { actor: "Visitor-1", now: NOW_ISO },
    );
    const held = h.workbench.combine("Rook", ["brass_cup", "paper_lantern"]);
    expect(held).toMatchObject({ ok: false, error: "part_unavailable" });
    if (!held.ok) expect(held.message).toContain("Small brass cup is being carried");

    h.props.setMovableState(
      "item:brass_cup",
      { x: 4.5, z: -27, held_by: null, hand: null, worn_by: null },
      { actor: "Visitor-1", now: NOW_ISO },
    );
    h.props.setMovableState(
      "hat:spare",
      { x: 4.5, z: -31, held_by: null, hand: null, worn_by: "alder" },
      { actor: "Visitor-2", now: NOW_ISO },
    );
    const worn = h.workbench.combine("Rook", ["spare_hat", "paper_lantern"]);
    expect(worn).toMatchObject({ ok: false, error: "part_unavailable" });
    if (!worn.ok) expect(worn.message).toContain("Spare brimmed hat is resting on Alder");
    expect(h.props.get(WORKBENCH_ID)?.state.prototypes).toEqual([]);

    h.props.setMovableState(
      "hat:spare",
      { x: 4.5, z: -31, held_by: null, hand: null, worn_by: null },
      { actor: "Visitor-2", now: NOW_ISO },
    );
    for (let index = 0; index <= WORKBENCH_PROTOTYPE_HISTORY_MAX; index += 1) {
      expect(h.workbench.combine("Rook", ["brass_cup", "spare_hat"])).toMatchObject({ ok: true, accepted: false });
    }
    const stored = h.props.get(WORKBENCH_ID);
    expect((stored?.state.prototypes as unknown[]).length).toBe(WORKBENCH_PROTOTYPE_HISTORY_MAX);
    const view = h.workbench.view();
    expect(view.ok).toBe(true);
    if (view.ok) expect(view.workbench.failed_count).toBe(WORKBENCH_PROTOTYPE_HISTORY_MAX);
  });

  it("serves GET and POST with accepted, failed prototype and validation responses", async () => {
    const h = setup();
    const { app, events } = makeApp(h);

    const initial = await app.inject({ method: "GET", url: "/api/v1/workbench" });
    expect(initial.statusCode).toBe(200);
    expect(json(initial).workbench).toMatchObject({
      prop_id: WORKBENCH_ID,
      success_count: 0,
      failed_count: 0,
    });
    expect(json(initial).workbench.parts).toHaveLength(3);
    expect(json(initial).workbench.recipes).toHaveLength(2);

    const success = await app.inject({
      method: "POST",
      url: "/api/v1/workbench/combine",
      payload: { visitor_id: "Rook", parts: ["brass_cup", "paper_lantern"] },
    });
    expect(success.statusCode).toBe(201);
    expect(json(success)).toMatchObject({
      accepted: true,
      code: "OK",
      prototype: { outcome: "success", recipe_id: "lantern_cup", output_label: "Lantern cup" },
      workbench: { success_count: 1, failed_count: 0 },
    });
    expect(events.some((event) => event.type === "world_props_updated")).toBe(true);

    const failed = await app.inject({
      method: "POST",
      url: "/api/v1/workbench/combine",
      payload: { visitor_id: "Rook", parts: ["brass_cup", "spare_hat"] },
    });
    expect(failed.statusCode).toBe(200);
    expect(json(failed)).toMatchObject({
      accepted: false,
      code: "WORKBENCH_NO_RECIPE",
      prototype: { outcome: "failed", code: "WORKBENCH_NO_RECIPE" },
      workbench: { success_count: 1, failed_count: 1 },
    });
    expect(json(failed).prototype.parts.map((part: { id: string }) => part.id)).toEqual(["brass_cup", "spare_hat"]);

    const unknown = await app.inject({
      method: "POST",
      url: "/api/v1/workbench/combine",
      payload: { visitor_id: "Rook", parts: ["brass_cup", "banana"] },
    });
    expect(unknown.statusCode).toBe(400);
    expect(json(unknown).error.code).toBe("UNKNOWN_WORKBENCH_PART");

    for (const payload of [
      { visitor_id: "Rook", parts: ["brass_cup", "brass_cup"] },
      { visitor_id: "Rook", parts: ["brass_cup"] },
      { visitor_id: "Rook", parts: ["brass_cup", "paper_lantern"], extra: true },
      { visitor_id: "", parts: ["brass_cup", "paper_lantern"] },
    ]) {
      const invalid = await app.inject({ method: "POST", url: "/api/v1/workbench/combine", payload });
      expect(invalid.statusCode).toBe(400);
      expect(json(invalid).error.code).toBe("VALIDATION_ERROR");
    }

    h.props.setMovableState(
      "item:brass_cup",
      { x: 4.5, z: -27, held_by: "Visitor-1", hand: "left", worn_by: null },
      { actor: "Visitor-1", now: NOW_ISO },
    );
    const unavailable = await app.inject({
      method: "POST",
      url: "/api/v1/workbench/combine",
      payload: { visitor_id: "Rook", parts: ["brass_cup", "paper_lantern"] },
    });
    expect(unavailable.statusCode).toBe(409);
    expect(json(unavailable).error.code).toBe("WORKBENCH_PART_UNAVAILABLE");

    const stored = h.props.get(WORKBENCH_ID);
    expect((stored?.state.prototypes as unknown[]).length).toBe(2);
    const finalView = await app.inject({ method: "GET", url: "/api/v1/workbench" });
    expect(json(finalView).workbench).toMatchObject({ success_count: 1, failed_count: 1 });
    expect(json(finalView).workbench.prototypes.map((prototype: { outcome: string }) => prototype.outcome)).toEqual([
      "success",
      "failed",
    ]);
  });
});
