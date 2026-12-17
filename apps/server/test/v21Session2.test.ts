import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

const TOKEN = "test-trellis-token";
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 CET, awake

async function setup() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-v21-s2-"));
  const publicWebDir = path.join(tmpDir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "v21.db"),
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
      // negeer ongeldige frames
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
    timeoutMs = 4000,
  ): Promise<RealtimeEvent> => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const found = received.find(predicate);
      if (found) return found;
      await new Promise<void>((resolve) => setTimeout(resolve, 15));
    }
    throw new Error(`timeout op WS-event; ontvangen: ${received.map((e) => e.type).join(",")}`);
  };
  await waitFor((event) => event.type === "hello");
  return { app, store, engine, hub, config, port, publicWebDir, ws, received, waitFor, tmpDir };
}

function json(res: { json: () => unknown }): Record<string, any> {
  return res.json() as Record<string, any>;
}

describe("v2.1 sessie 2: inventory, alchemie, TRELLIS en REST/WS-contracten", () => {
  it("levert brain/mri, wants, bounties, layout en offering-like volgens contract", async () => {
    const h = await setup();
    const raw = (h.store as unknown as { raw: import("better-sqlite3").Database }).raw;

    // Brain MRI
    h.store.insertMemory({
      text: "The night air smelled of wet moss and copper.",
      kind: "episodic",
      strength: 0.6,
      created_day: 1,
    });
    const mri = await h.app.inject({ method: "GET", url: "/api/v1/brain/mri" });
    expect(mri.statusCode).toBe(200);
    expect(mri.headers["cache-control"]).toBe("no-store");
    const mriBody = json(mri);
    expect(mriBody.v).toBe(1);
    expect(typeof mriBody.at).toBe("string");
    expect(mriBody.ring_stage).toBeGreaterThanOrEqual(1);
    expect(mriBody.memory_partitions).toHaveLength(5);
    expect(mriBody.memory_partitions.map((p: { partition: string }) => p.partition)).toEqual([
      "episodic",
      "social",
      "creation",
      "discovery",
      "maker_interaction",
    ]);
    expect(mriBody.memory_partitions[0].memories[0].recall_strip).toHaveLength(30);
    expect(Array.isArray(mriBody.character_sheet.locked)).toBe(true);
    expect(Array.isArray(mriBody.active_nodes)).toBe(true);
    expect(Array.isArray(mriBody.edges)).toBe(true);
    expect(mriBody.callout).toBeTruthy();

    // Wants + admin update
    raw
      .prepare(
        `INSERT INTO maker_requests (request_type, title, channel, reason_boredom, first_experiment, world_fit, status, maker_note, escalation_level, created_day, created_at)
         VALUES ('tool', 'Glass pipette set', 'offering_altar', 'Measuring by eye is slow.', 'Try a narrow glass tube.', 'Fits the atelier bench.', 'pending', '', 0, 1, ?)`,
      )
      .run(new Date(T0).toISOString());
    const wants = await h.app.inject({ method: "GET", url: "/api/v1/wants" });
    expect(wants.statusCode).toBe(200);
    const wantsBody = json(wants);
    expect(wantsBody.v).toBe(1);
    expect(wantsBody.requests).toHaveLength(1);
    expect(wantsBody.pending_count).toBe(1);
    expect(typeof wantsBody.can_submit).toBe("boolean");
    const wantId = wantsBody.requests[0].id;
    const badWant = await h.app.inject({
      method: "POST",
      url: `/api/v1/admin/wants/${wantId}`,
      payload: { status: "maybe" },
    });
    expect(badWant.statusCode).toBe(400);
    const granted = await h.app.inject({
      method: "POST",
      url: `/api/v1/admin/wants/${wantId}`,
      payload: { status: "granted", maker_note: "Approved for the bench." },
    });
    expect(granted.statusCode).toBe(200);
    expect(json(granted).request.status).toBe("granted");
    const missingWant = await h.app.inject({
      method: "POST",
      url: "/api/v1/admin/wants/99999",
      payload: { status: "declined" },
    });
    expect(missingWant.statusCode).toBe(404);

    // Bounties
    raw
      .prepare("INSERT INTO bounties (title, prompt_text, status, created_day) VALUES (?, ?, 'open', 1)")
      .run("Moonlit mushroom sketch", "Draw a mushroom that glows softly.");
    raw
      .prepare("INSERT INTO bounties (title, prompt_text, status, created_day) VALUES (?, ?, 'closed', 1)")
      .run("Old bounty", "Closed.");
    const bounties = await h.app.inject({ method: "GET", url: "/api/v1/bounties" });
    expect(bounties.statusCode).toBe(200);
    const bountiesBody = json(bounties);
    expect(bountiesBody.count).toBe(2);
    const openId = bountiesBody.items.find((b: { status: string }) => b.status === "open").id;
    const closedId = bountiesBody.items.find((b: { status: string }) => b.status === "closed").id;
    const submit = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${openId}/submit`,
      payload: {
        visitor_name: "Merlijn",
        image_url: "https://example.com/mushroom.png",
        caption: "Softly glowing cap.",
      },
    });
    expect(submit.statusCode).toBe(201);
    expect(json(submit).submission).toMatchObject({
      bounty_id: openId,
      visitor_name: "Merlijn",
      moderation_status: "pending",
    });
    const badSubmit = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${openId}/submit`,
      payload: {
        visitor_name: "Merlijn",
        image_url: "javascript:alert(1)",
        extra: "nope",
      },
    });
    expect(badSubmit.statusCode).toBe(400);
    const closedSubmit = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${closedId}/submit`,
      payload: { visitor_name: "Merlijn", image_url: "https://example.com/x.png" },
    });
    expect(closedSubmit.statusCode).toBe(409);

    // World layout
    const layout = await h.app.inject({ method: "GET", url: "/api/v1/world/layout" });
    expect(layout.statusCode).toBe(200);
    const layoutBody = json(layout);
    expect(layoutBody.layout.locations.length).toBeGreaterThanOrEqual(14);
    expect(layoutBody.interiors.length).toBeGreaterThanOrEqual(5);
    expect(Array.isArray(layoutBody.trellis_manifest)).toBe(true);
    expect(layoutBody.colliders.exterior_config).toBeTruthy();
    expect(Array.isArray(layoutBody.colliders.nav_nodes)).toBe(true);
    expect(Array.isArray(layoutBody.colliders.portals)).toBe(true);

    // Offering like (additive)
    const offering = await h.app.inject({
      method: "POST",
      url: "/api/v1/shrine/offerings",
      payload: { visitor_name: "Merlijn", message: "A quiet note for Alder." },
    });
    expect(offering.statusCode).toBe(201);
    const offeringId = json(offering).offering.id;
    const like = await h.app.inject({ method: "POST", url: `/api/v1/shrine/offerings/${offeringId}/like` });
    expect(like.statusCode).toBe(200);
    expect(json(like).like_count).toBeGreaterThanOrEqual(1);
  });

  it("draait gift, inventory, brouwen, effect, TRELLIS-upload en WS-events end-to-end", async () => {
    const h = await setup();
    const raw = (h.store as unknown as { raw: import("better-sqlite3").Database }).raw;

    // Vending gift via REST
    const badGift = await h.app.inject({
      method: "POST",
      url: "/api/v1/vending/gift",
      payload: { visitor_name: "Merlijn", item_slug: "../../etc" },
    });
    expect(badGift.statusCode).toBe(400);
    const gift = await h.app.inject({
      method: "POST",
      url: "/api/v1/vending/gift",
      payload: { visitor_name: "Merlijn", item_slug: "night_dew", note: "For a night brew." },
    });
    expect(gift.statusCode).toBe(201);
    expect(gift.headers["cache-control"]).toBe("no-store");
    const giftBody = json(gift);
    expect(giftBody.granted).toBe(true);
    expect(giftBody.guaranteed_drop).toBe(true);
    expect(giftBody.catalog_item.slug).toBe("night_dew");
    expect(giftBody.inventory_item.source).toBe("visitor_gift");
    expect(giftBody.vending_event_id).toBeGreaterThan(0);
    const giftEvent = await h.waitFor((e) => e.type === "inventory_updated");
    expect((giftEvent.data as { source: string }).source).toBe("visitor_gift");
    await h.waitFor((e) => e.type === "action_toast");

    const inv = await h.app.inject({ method: "GET", url: "/api/v1/inventory" });
    expect(inv.statusCode).toBe(200);
    const invBody = json(inv);
    expect(invBody.v).toBe(1);
    expect(invBody.catalog.length).toBeGreaterThanOrEqual(18);
    expect(invBody.satchel.some((row: { item_slug: string }) => row.item_slug === "night_dew")).toBe(true);
    expect(invBody.known_recipes_count).toBe(0);

    // Tweede ingrediënt voor de alchemie
    const direct = new InventoryEngine(h.store, { publicWebDir: h.publicWebDir });
    const addedSunroot = direct.addItem({
      slug: "glow_powder",
      quantity: 1,
      storage_slot: "satchel",
      source: "scavenged",
      day: 1,
      nowIso: new Date(T0).toISOString(),
    });
    expect(addedSunroot).not.toBeNull();

    // Ongeldige brew wordt geweigerd
    const rejected = h.engine.applyDecision(
      {
        feeling_words: "curious",
        thought: "One petal is not enough.",
        moves: [{ action: "brew_potion", target: null, speech: null, params: { ingredients: ["night_dew"] }, why: "Try a small brew." }],
      },
      { source: "fallback", trigger: "action_complete" },
    );
    expect(rejected.accepted).toBe(0);
    expect(rejected.rejected[0]?.reason).toMatch(/2-3 item slugs/);

    // Geldige brew: lopen naar atelier, brouwen, effecten en TRELLIS-job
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
    let recipes: Array<{ result_item_slug: string; station: string; ingredients_json: string }> = [];
    for (let i = 0; i < 100 && recipes.length === 0; i += 1) {
      h.engine.advance(10);
      recipes = raw.prepare("SELECT * FROM alchemy_recipes").all() as typeof recipes;
    }
    expect(recipes).toHaveLength(1);
    expect(recipes[0].station).toBe("atelier");
    const potionSlug = recipes[0].result_item_slug as string;
    expect(potionSlug.startsWith("potion_")).toBe(true);
    const brewToast = await h.waitFor(
      (e) => e.type === "action_toast" && (e.data as { action?: string }).action === "brew_potion",
    );
    expect((brewToast.data as { source: string }).source).toBe("fallback");

    // Automatische TRELLIS-job voor de gebrouwen potion
    const jobRow = raw
      .prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .get(potionSlug) as { id: number; status: string; prompt: string } | undefined;
    expect(jobRow).toBeDefined();
    expect(jobRow?.status).toBe("queued");
    expect(jobRow?.prompt.length).toBeGreaterThan(10);

    // Effect: consumeer de potion en controleer active_effects + WS-event
    const beforeNeeds = h.engine.getNow().needs;
    const eat = h.engine.applyDecision(
      {
        feeling_words: "curious",
        thought: "A sip will show what this mixture does.",
        moves: [{ action: "eat_drink_item", target: null, speech: null, params: { item_slug: potionSlug }, why: "Taste the new brew." }],
      },
      { source: "fallback", trigger: "action_complete" },
    );
    expect(eat.accepted).toBe(1);
    let effects: Array<{ effect_key: string; source_item_slug: string; visual_fx: string | null }> = [];
    for (let i = 0; i < 30 && effects.length === 0; i += 1) {
      h.engine.advance(10);
      effects = raw.prepare("SELECT * FROM active_effects").all() as typeof effects;
    }
    expect(effects.length).toBeGreaterThanOrEqual(1);
    expect(effects[0].source_item_slug).toBe(potionSlug);
    expect(effects[0].visual_fx).toBeTruthy();
    await h.waitFor((e) => e.type === "effect_started");
    const invAfter = json(await h.app.inject({ method: "GET", url: "/api/v1/inventory" }));
    expect(invAfter.active_effects.length).toBeGreaterThanOrEqual(1);
    expect(invAfter.known_recipes_count).toBe(1);
    expect(invAfter.recipes[0].result_item_slug).toBe(potionSlug);
    expect(invAfter.satchel.some((row: { item_slug: string }) => row.item_slug === "night_dew")).toBe(false);
    // De sim verwerkt effecten tijdens ticks (behoeftes blijven geldig).
    expect(Number.isFinite(h.engine.getNow().needs.curiosity)).toBe(true);
    void beforeNeeds;

    // TRELLIS: auth, claim, validatie, upload
    const noAuth = await h.app.inject({ method: "GET", url: "/api/v1/trellis/jobs/next" });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.headers["www-authenticate"]).toBe("Bearer");
    const wrongAuth = await h.app.inject({
      method: "GET",
      url: "/api/v1/trellis/jobs/next",
      headers: { authorization: "Bearer wrong-token" },
    });
    expect(wrongAuth.statusCode).toBe(401);
    const badQuery = await h.app.inject({
      method: "GET",
      url: "/api/v1/trellis/jobs/next?unknown=1",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(badQuery.statusCode).toBe(400);
    const claim = await h.app.inject({
      method: "GET",
      url: "/api/v1/trellis/jobs/next?worker_id=home-gpu",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(claim.statusCode).toBe(200);
    const claimedJob = json(claim).job;
    expect(claimedJob).toBeTruthy();
    expect(["claimed", "processing"]).toContain(claimedJob.status);
    expect(claimedJob.claimed_by).toBe("home-gpu");
    expect(claimedJob.prompt.length).toBeGreaterThan(10);

    const wrongWorker = await h.app.inject({
      method: "POST",
      url: `/api/v1/trellis/jobs/${claimedJob.id}/complete`,
      headers: { authorization: `Bearer ${TOKEN}` },
      payload: {
        worker_id: "other-gpu",
        status: "completed",
        glb_base64: Buffer.from("glTF-test").toString("base64"),
        photo_base64: Buffer.from("webp-test").toString("base64"),
        photo_mime: "image/webp",
      },
    });
    expect(wrongWorker.statusCode).toBe(409);
    const badAsset = await h.app.inject({
      method: "POST",
      url: `/api/v1/trellis/jobs/${claimedJob.id}/complete`,
      headers: { authorization: `Bearer ${TOKEN}` },
      payload: {
        worker_id: "home-gpu",
        status: "completed",
        glb_base64: "!!!not-base64!!!",
        photo_base64: Buffer.from("webp-test").toString("base64"),
        photo_mime: "image/webp",
      },
    });
    expect(badAsset.statusCode).toBe(400);
    expect(json(badAsset).error.code).toBe("INVALID_ASSET");
    const complete = await h.app.inject({
      method: "POST",
      url: `/api/v1/trellis/jobs/${claimedJob.id}/complete`,
      headers: { authorization: `Bearer ${TOKEN}` },
      payload: {
        worker_id: "home-gpu",
        status: "completed",
        glb_base64: Buffer.from("glTF-test-bytes").toString("base64"),
        photo_base64: Buffer.from("RIFF-test-webp").toString("base64"),
        photo_mime: "image/webp",
      },
    });
    expect(complete.statusCode).toBe(200);
    const completeBody = json(complete);
    expect(completeBody.job.status).toBe("completed");
    expect(completeBody.job.glb_path).toBe(`/models/items/${claimedJob.target_slug}.glb`);
    expect(completeBody.catalog_item.asset_status).toBe("ready");
    expect(
      fs.existsSync(path.join(h.publicWebDir, "models", "items", `${claimedJob.target_slug}.glb`)),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(h.publicWebDir, "images", "items", `${claimedJob.target_slug}.webp`)),
    ).toBe(true);
    const assetEvent = await h.waitFor((e) => e.type === "item_asset_ready");
    expect((assetEvent.data as { item_slug: string }).item_slug).toBe(claimedJob.target_slug);

    // Sim-events op /ws/world: world_tick, brain_mri_tick en companion_gift
    h.engine.advance(8);
    await h.waitFor((e) => e.type === "world_tick");
    await h.waitFor((e) => e.type === "brain_mri_tick");
    const worldTick = (await h.waitFor((e) => e.type === "world_tick")).data as {
      alder: { location_id: string; sleeping: boolean };
      time: { world_day: number; phase: string };
    };
    expect(worldTick.time.world_day).toBeGreaterThanOrEqual(1);
    expect(worldTick.alder.sleeping).toBe(false);
    h.engine.forceCompanionGift();
    const companionGift = await h.waitFor((e) => e.type === "companion_gift");
    expect((companionGift.data as { item_slug: string }).item_slug.length).toBeGreaterThan(2);
  });
});
