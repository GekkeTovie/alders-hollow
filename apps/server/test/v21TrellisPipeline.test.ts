import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { WorldEngine } from "../src/sim/WorldEngine";
import { InventoryEngine } from "../src/sim/v21/InventoryEngine";
import { buildServer } from "../src/api/app";
import { attachRealtimeSocket, WsHub } from "../src/api/wsHub";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

const TOKEN = "test-trellis-pipeline-token";
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const WORKER_SCRIPT = path.join(REPO_ROOT, "scripts", "trellis", "item-forge-worker.py");
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 CET, awake

async function setup() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-trellis-pipeline-"));
  const publicWebDir = path.join(tmpDir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "pipeline.db"),
      BACKUP_DIR: path.join(tmpDir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      TRELLIS_WORKER_TOKEN: TOKEN,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000, seed: 21 });
  const hub = new WsHub();
  const emit = (event: RealtimeEvent): void => hub.broadcast(event);
  const worker = new DecisionWorker({ config, store, engine, onEvent: emit });
  const app = await buildServer({
    config,
    store,
    engine,
    worker,
    hub,
    rateLimit: { maxPerWindow: 100, maxPerDay: 1000 },
    now: () => new Date(T0 + engine.getTicks() * 1000).toISOString(),
  });
  engine.setCallbacks({
    onDecisionNeeded: () => undefined,
    onSleepBegan: () => undefined,
    onEvent: emit,
  });
  const attached = attachRealtimeSocket(app, hub, () => engine.getNow());
  await app.listen({ port: 0, host: "127.0.0.1" });
  const port = (app.server.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/world`);
  const received: RealtimeEvent[] = [];
  ws.on("message", (data) => {
    try {
      received.push(JSON.parse(data.toString()) as RealtimeEvent);
    } catch {
      // ignore bad frames
    }
  });
  cleanups.push(async () => {
    ws.close();
    attached.close();
    await app.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  const waitFor = async (
    predicate: (event: RealtimeEvent) => boolean,
    timeoutMs = 6000,
  ): Promise<RealtimeEvent> => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const found = received.find(predicate);
      if (found) return found;
      await new Promise<void>((resolve) => setTimeout(resolve, 15));
    }
    throw new Error(`timeout waiting for WS event; received: ${received.map((e) => e.type).join(",")}`);
  };
  await waitFor((event) => event.type === "hello");
  return { app, store, engine, hub, config, port, publicWebDir, ws, received, waitFor, tmpDir };
}

function json(res: { json: () => unknown }): Record<string, any> {
  return res.json() as Record<string, any>;
}

async function runWorker(args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn("python", [WORKER_SCRIPT, ...args], { cwd: REPO_ROOT });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), 30000);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ status: code, stdout, stderr });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ status: 1, stdout, stderr: `${stderr}${error.message}` });
    });
  });
}

const auth = { authorization: `Bearer ${TOKEN}` };

describe("v2.1 TRELLIS item pipeline: auto-enqueue, style brief, worker mock, retries", () => {
  it("queues visitor gift items with a styled brief and dedupes repeated gifts", async () => {
    const h = await setup();
    const gift = await h.app.inject({
      method: "POST",
      url: "/api/v1/vending/gift",
      payload: { visitor_name: "Merlijn", item_slug: "parchment_paper", note: "Runen en glyfen." },
    });
    expect(gift.statusCode).toBe(201);
    expect(json(gift).catalog_item.asset_status).toBe("queued");

    const raw = (h.store as unknown as { raw: import("better-sqlite3").Database }).raw;
    const rows = raw
      .prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .all("parchment_paper") as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("queued");

    const claim = await h.app.inject({
      method: "GET",
      url: "/api/v1/trellis/jobs/next?worker_id=test-pc",
      headers: auth,
    });
    expect(claim.statusCode).toBe(200);
    const job = json(claim).job;
    expect(job.target_slug).toBe("parchment_paper");
    expect(job.attempts).toBe(1);
    expect(job.max_attempts).toBe(3);
    expect(job.brief).toMatchObject({
      slug: "parchment_paper",
      name: "Parchment Paper",
      category: "ingredient",
      seed: 12345,
    });
    expect(job.brief.description.length).toBeGreaterThan(10);
    expect(job.brief.materials.length).toBeGreaterThanOrEqual(1);
    expect(job.brief.materials.join(" ").toLowerCase()).toMatch(/parchment|paper|ink/);
    expect(job.brief.size).toMatchObject({ max_dim_m: 0.24, triangle_budget: 2200, texture_size: 512 });
    expect(job.brief.style.style_id).toBe("alders-hollow-handpainted-v1");
    expect(Object.values(job.brief.style.palette)).toEqual(
      expect.arrayContaining(["#0E131F", "#0E0B08", "#FFB84C", "#C1762F", "#38BDF8", "#A78BFA"]),
    );
    expect(job.brief.prompt).toContain("Parchment Paper");
    expect(job.brief.prompt).toContain("#FFB84C");
    expect(job.brief.negative_prompt).toContain("watermark");
    expect(job.prompt).toBe(job.brief.prompt);

    // Second gift for the same slug: no extra job and the attempt count does not reset.
    const again = await h.app.inject({
      method: "POST",
      url: "/api/v1/vending/gift",
      payload: { visitor_name: "Merlijn", item_slug: "parchment_paper" },
    });
    expect(again.statusCode).toBe(201);
    const all = raw
      .prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .all("parchment_paper") as Array<Record<string, unknown>>;
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("claimed");
  });

  it("auto-enqueues an emergent brewed item and forges it end-to-end with the mock worker", async () => {
    const h = await setup();
    const direct = new InventoryEngine(h.store, { publicWebDir: h.publicWebDir });
    expect(
      direct.addItem({
        slug: "night_dew",
        quantity: 1,
        storage_slot: "satchel",
        source: "scavenged",
        day: 1,
        nowIso: new Date(T0).toISOString(),
      }),
    ).not.toBeNull();
    expect(
      direct.addItem({
        slug: "glow_powder",
        quantity: 1,
        storage_slot: "satchel",
        source: "scavenged",
        day: 1,
        nowIso: new Date(T0).toISOString(),
      }),
    ).not.toBeNull();

    const accepted = h.engine.applyDecision(
      {
        feeling_words: "focused",
        thought: "Night dew and glow powder might settle together.",
        moves: [
          {
            action: "brew_potion",
            target: null,
            speech: null,
            params: { ingredients: ["night_dew", "glow_powder"], station: "atelier" },
            why: "Brew a new mixture.",
          },
        ],
      },
      { source: "fallback", trigger: "action_complete" },
    );
    expect(accepted.accepted).toBe(1);
    const raw = (h.store as unknown as { raw: import("better-sqlite3").Database }).raw;
    let recipes: Array<{ result_item_slug: string }> = [];
    for (let i = 0; i < 100 && recipes.length === 0; i += 1) {
      h.engine.advance(10);
      recipes = raw.prepare("SELECT * FROM alchemy_recipes").all() as typeof recipes;
    }
    expect(recipes).toHaveLength(1);
    const potionSlug = recipes[0].result_item_slug;
    // Other seed items (night_dew, glow_powder) also queued from acquisition; find the potion job.
    const potionJob = raw
      .prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .get(potionSlug) as Record<string, unknown> | undefined;
    expect(potionJob).toBeDefined();
    expect(potionJob?.status).toBe("queued");
    const brief = JSON.parse(String(potionJob?.brief_json)) as Record<string, any>;
    expect(brief.slug).toBe(potionSlug);
    expect(brief.category).toBe("potion_concoction");
    expect(brief.prompt).toContain("matte glass bottle");

    // Let the mock worker process the queued jobs one by one (night_dew, glow_powder, potion).
    for (let i = 0; i < 4; i += 1) {
      const run = await runWorker([
        "--api-base",
        `http://127.0.0.1:${h.port}`,
        "--token",
        TOKEN,
        "--worker-id",
        "home-pc-mock",
        "--mock",
        "--once",
      ]);
      expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    }

    const ready = raw
      .prepare("SELECT status, glb_path, error_msg FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .get(potionSlug) as Record<string, unknown>;
    expect(ready.status).toBe("completed");
    expect(ready.glb_path).toBe(`/models/items/${potionSlug}.glb`);
    const glbPath = path.join(h.publicWebDir, "models", "items", `${potionSlug}.glb`);
    expect(fs.existsSync(glbPath)).toBe(true);
    expect(fs.readFileSync(glbPath).subarray(0, 4).toString("ascii")).toBe("glTF");
    const photoPathPng = path.join(h.publicWebDir, "images", "items", `${potionSlug}.png`);
    const photoPathWebp = path.join(h.publicWebDir, "images", "items", `${potionSlug}.webp`);
    expect(fs.existsSync(photoPathPng) || fs.existsSync(photoPathWebp)).toBe(true);

    const inventory = json(await h.app.inject({ method: "GET", url: "/api/v1/inventory" }));
    const catalogItem = inventory.catalog.find((item: { slug: string }) => item.slug === potionSlug);
    expect(catalogItem.asset_status).toBe("ready");
    expect(catalogItem.model_glb_url).toBe(`/models/items/${potionSlug}.glb`);

    const event = await h.waitFor(
      (e) => e.type === "item_asset_ready" && (e.data as { item_slug: string }).item_slug === potionSlug,
    );
    expect((event.data as { asset_status: string }).asset_status).toBe("ready");
    expect((event.data as { model_glb_url: string }).model_glb_url).toBe(`/models/items/${potionSlug}.glb`);

    // Dedupe: acquiring the ready item again does not reopen or duplicate its job.
    const reacquired = direct.addItem({
      slug: potionSlug,
      quantity: 1,
      storage_slot: "satchel",
      source: "brewed",
      day: 1,
      nowIso: new Date(T0 + 60_000).toISOString(),
    });
    expect(reacquired).not.toBeNull();
    const jobsAfter = raw
      .prepare("SELECT COUNT(*) AS c FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .get(potionSlug) as { c: number };
    expect(jobsAfter.c).toBe(1);
    const statusAfter = raw
      .prepare("SELECT status FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .get(potionSlug) as { status: string };
    expect(statusAfter.status).toBe("completed");
  });

  it("reports failures through the mock worker, retries up to max_attempts and shows failed jobs", async () => {
    const h = await setup();
    const gift = await h.app.inject({
      method: "POST",
      url: "/api/v1/vending/gift",
      payload: { visitor_name: "Merlijn", item_slug: "parchment_paper" },
    });
    expect(gift.statusCode).toBe(201);

    const workerArgs = [
      "--api-base",
      `http://127.0.0.1:${h.port}`,
      "--token",
      TOKEN,
      "--worker-id",
      "home-pc-mock",
      "--mock",
      "--mock-fail",
      "simulated GPU busy error",
      "--once",
    ];
    // Attempt 1 fails -> requeued, error stays visible.
    const first = await runWorker(workerArgs);
    expect(first.status, `${first.stdout}\n${first.stderr}`).toBe(0);
    let jobs = json(
      await h.app.inject({ method: "GET", url: "/api/v1/trellis/jobs?status=queued", headers: auth }),
    );
    let job = jobs.jobs.find((j: { target_slug: string }) => j.target_slug === "parchment_paper");
    expect(job).toBeTruthy();
    expect(job.attempts).toBe(1);
    expect(job.error_msg).toContain("simulated GPU busy error");

    // No auth for the job list.
    const unauth = await h.app.inject({ method: "GET", url: "/api/v1/trellis/jobs" });
    expect(unauth.statusCode).toBe(401);

    // Attempts 2 and 3 fail -> final failed status and visible error.
    expect((await runWorker(workerArgs)).status).toBe(0);
    expect((await runWorker(workerArgs)).status).toBe(0);
    const failed = json(
      await h.app.inject({ method: "GET", url: "/api/v1/trellis/jobs?status=failed", headers: auth }),
    );
    job = failed.jobs.find((j: { target_slug: string }) => j.target_slug === "parchment_paper");
    expect(job).toBeTruthy();
    expect(job.attempts).toBe(3);
    expect(job.error_msg).toContain("simulated GPU busy error");
    expect(failed.counts.failed).toBeGreaterThanOrEqual(1);
    const inv = json(await h.app.inject({ method: "GET", url: "/api/v1/inventory" }));
    const item = inv.catalog.find((i: { slug: string }) => i.slug === "parchment_paper");
    expect(item.asset_status).toBe("failed");

    // A new acquisition of the failed item requeues it with attempts reset; the next mock run succeeds.
    const again = await h.app.inject({
      method: "POST",
      url: "/api/v1/vending/gift",
      payload: { visitor_name: "Merlijn", item_slug: "parchment_paper" },
    });
    expect(again.statusCode).toBe(201);
    const requeued = json(
      await h.app.inject({ method: "GET", url: "/api/v1/trellis/jobs?status=queued", headers: auth }),
    );
    const back = requeued.jobs.find((j: { target_slug: string }) => j.target_slug === "parchment_paper");
    expect(back).toBeTruthy();
    expect(back.attempts).toBe(0);
    const ok = await runWorker([
      "--api-base",
      `http://127.0.0.1:${h.port}`,
      "--token",
      TOKEN,
      "--worker-id",
      "home-pc-mock",
      "--mock",
      "--once",
    ]);
    expect(ok.status, `${ok.stdout}\n${ok.stderr}`).toBe(0);
    const invReady = json(await h.app.inject({ method: "GET", url: "/api/v1/inventory" }));
    const readyItem = invReady.catalog.find((i: { slug: string }) => i.slug === "parchment_paper");
    expect(readyItem.asset_status).toBe("ready");
    const event = await h.waitFor(
      (e) =>
        e.type === "item_asset_ready" &&
        (e.data as { item_slug: string }).item_slug === "parchment_paper" &&
        (e.data as { asset_status: string }).asset_status === "ready",
    );
    expect((event.data as { asset_status: string }).asset_status).toBe("ready");
  });

  it("keeps a long worker error within the server error_msg limit so the job is requeued", async () => {
    const h = await setup();
    const gift = await h.app.inject({
      method: "POST",
      url: "/api/v1/vending/gift",
      payload: { visitor_name: "Merlijn", item_slug: "parchment_paper" },
    });
    expect(gift.statusCode).toBe(201);
    const longError = `RuntimeError: forge failed ${'x'.repeat(900)}`;
    const run = await runWorker([
      "--api-base",
      `http://127.0.0.1:${h.port}`,
      "--token",
      TOKEN,
      "--worker-id",
      "home-pc-mock",
      "--mock",
      "--mock-fail",
      longError,
      "--once",
    ]);
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stderr).not.toContain("could not report failure");
    const queued = json(
      await h.app.inject({ method: "GET", url: "/api/v1/trellis/jobs?status=queued", headers: auth }),
    );
    const job = queued.jobs.find((j: { target_slug: string }) => j.target_slug === "parchment_paper");
    expect(job).toBeTruthy();
    expect(job.attempts).toBe(1);
    expect(job.error_msg.length).toBeLessThanOrEqual(500);
    expect(job.error_msg).toContain("forge failed");
  });
});
