import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { Decision, NowResponse, RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import type {
  ApplyDecisionResult,
  DecisionContext,
  DecisionMeta,
  DecisionWorkerPort,
  LlmRuntimeStatus,
  TriggerReason,
  WorldEnginePort,
} from "../src/contracts";
import { buildServer, type BuildServerDeps, type RateLimitConfig } from "../src/api/app";
import { MakerRequestStore } from "../src/maker/MakerRequestStore";
import { attachRealtimeSocket, WsHub, type AttachedRealtimeSocket } from "../src/api/wsHub";

class FakeEngine implements WorldEnginePort {
  public now: NowResponse;
  public ticks = 1234;
  public worldDay = 3;
  public sleeping = false;
  public callbacks: Parameters<WorldEnginePort["setCallbacks"]>[0] = {};

  constructor() {
    this.now = {
      v: 1,
      at: "2026-12-16T12:00:00.000Z",
      doing: {
        action: "draw_in_atelier",
        label: "Create an alchemy sketch or drawing",
        location: "atelier",
        started_at: "2026-12-16T11:59:00.000Z",
        ends_at: "2026-12-16T12:00:30.000Z",
        progress: 0.66,
        progress_percent: 66,
      },
      thought: "De maan vraagt om een dunne lijn.",
      speech: "Inkt is ook een soort geduld.",
      speech_expires_at: "2026-12-16T12:00:25.000Z",
      feeling: { mood: 0.35, energy: 0.55, words: "rustig en oplettend" },
      needs: { rest: 0.3, curiosity: 0.2, social: 0.4, expression: 0.15, quiet: 0.25, food: 0.55, stimulation: 0.45 },
      need_meta: [
        { key: "food", label: "Food", short: "food", value: 0.55, percent: 55, threshold: 0.35, missing: false, speech: "I am hungry." },
      ],
      missing: [],
      help_actions: [],
      world: { day: 3, minute: 1110, clock: "18:30", phase: "active", weather: "heldere nacht", sleeping: false, time_scale: 1 },
      position: { x: -10, y: 0, z: -4, location: "atelier" },
      companion: {
        id: "tik",
        name: "Tik",
        color: "#C88A3B",
        mode: "roaming",
        location: "shrine",
        position: { x: 0, y: 0, z: 2 },
        target_location: "pond",
        flipped_since_minute: null,
      },
      active_offering_count: 0,
    };
  }

  setCallbacks(callbacks: Parameters<WorldEnginePort["setCallbacks"]>[0]): void {
    this.callbacks = callbacks;
  }
  start(): void {}
  stop(): void {}
  tick(): void {}
  advance(): void {}
  getNow(nowIso?: string): NowResponse {
    return { ...this.now, at: nowIso ?? this.now.at };
  }
  isSleeping(): boolean {
    return this.sleeping;
  }
  getWorldDay(): number {
    return this.worldDay;
  }
  getTicks(): number {
    return this.ticks;
  }
  getDecisionContext(_trigger: TriggerReason): DecisionContext {
    return {
      trigger: _trigger,
      world_day: this.worldDay,
      world_minute: 1110,
      clock: "18:30",
      sleeping: false,
      weather: "heldere nacht",
      location: "atelier",
      nearby: ["atelier", "roost"],
      needs: this.now.needs,
      mood: 0.35,
      energy: 0.55,
      feeling_words: "rustig",
      companion: this.now.companion,
      recent_moves: [],
      top_memories: [],
      causal_hints: [],
      active_requests: [],
      available_actions: [],
      current_compass: null,
      current_beliefs: [],
    };
  }
  applyDecision(_decision: Decision, _meta: DecisionMeta): ApplyDecisionResult {
    return { accepted: 1, rejected: [] };
  }
  applyFallback(_trigger: TriggerReason, _meta?: Partial<DecisionMeta> & { error?: string }): ApplyDecisionResult {
    return { accepted: 1, rejected: [] };
  }
}

class FakeWorker implements DecisionWorkerPort {
  public decisions: TriggerReason[] = [];
  public consolidations: number[] = [];
  public status: LlmRuntimeStatus = {
    enabled: true,
    endpoint_host: "aipi:11434",
    small_model: "qwen2.5:7b-instruct",
    big_model: "qwen2.5:7b-instruct",
    timeout_ms: 35000,
    circuit_open: false,
    last_latency_ms: 812,
    last_success_at: "2026-12-16T11:55:00.000Z",
  };
  start(): void {}
  stop(): void {}
  requestDecision(trigger: TriggerReason): void {
    this.decisions.push(trigger);
  }
  requestConsolidation(worldDay: number): void {
    this.consolidations.push(worldDay);
  }
  getLlmStatus(): LlmRuntimeStatus {
    return this.status;
  }
}

interface Harness {
  app: FastifyInstance;
  store: AppDatabase;
  engine: FakeEngine;
  worker: FakeWorker;
  hub: WsHub;
  config: AppConfig;
  tmpDir: string;
  readyRef: { value: boolean };
  makerRequests: MakerRequestStore;
}

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function setup(options: {
  isReady?: () => boolean;
  rateLimit?: Partial<RateLimitConfig>;
  maxSseClients?: number;
  now?: () => string;
  worldDay?: number;
} = {}): Promise<Harness> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-api-test-"));
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "api.db"),
      LLM_ENABLED: "true",
      LLM_SMALL_BASE_URL: "http://aipi:11434/v1",
      LLM_SMALL_MODEL: "qwen2.5:7b-instruct",
      LLM_SMALL_TIMEOUT_MS: "35000",
    },
  });
  const store = new AppDatabase(config);
  const engine = new FakeEngine();
  if (options.worldDay !== undefined) {
    engine.worldDay = options.worldDay;
    engine.now.world.day = options.worldDay;
  }
  const worker = new FakeWorker();
  const hub = new WsHub();
  const readyRef = { value: true };
  const makerRequests = new MakerRequestStore({
    filePath: path.join(tmpDir, "maker-requests.json"),
    limits: { cooldownCycles: 5, maxOpenRequests: 2 },
  });
  const deps: BuildServerDeps = {
    config,
    store,
    engine,
    worker,
    hub,
    isReady: options.isReady ?? (() => readyRef.value),
    rateLimit: options.rateLimit,
    maxSseClients: options.maxSseClients,
    now: options.now,
    makerRequests,
  };
  const app = await buildServer(deps);
  cleanups.push(async () => {
    await app.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  return { app, store, engine, worker, hub, config, tmpDir, readyRef, makerRequests };
}

function json(res: { json: () => unknown }): Record<string, any> {
  return res.json() as Record<string, any>;
}

describe("REST API /api/v1", () => {
  it("geeft health en now met cache-header en 503 tijdens herstart", async () => {
    const h = await setup();
    const health = await h.app.inject({ method: "GET", url: "/api/v1/health" });
    expect(health.statusCode).toBe(200);
    expect(json(health)).toMatchObject({ v: 1, ok: true, ready: true, service: "alders-hollow", world_day: 3 });

    const now = await h.app.inject({ method: "GET", url: "/api/v1/now" });
    expect(now.statusCode).toBe(200);
    expect(now.headers["cache-control"]).toBe("public, max-age=15");
    const body = json(now);
    expect(body.v).toBe(1);
    expect(typeof body.at).toBe("string");
    expect(body.thought).toContain("maan");
    expect(body.speech).toContain("Inkt");
    expect(body.feeling).toEqual({ mood: 0.35, energy: 0.55, words: "rustig en oplettend" });
    expect(body.needs.rest).toBe(0.3);
    expect(body.world).toMatchObject({ day: 3, clock: "18:30", sleeping: false, phase: "active" });
    expect(body.position).toMatchObject({ x: -10, z: -4, location: "atelier" });
    expect(body.doing.action).toBe("draw_in_atelier");
    expect(body.doing.progress_percent).toBe(66);
    expect(body.needs.food).toBe(0.55);
    expect(body.need_meta[0].label).toBe("Food");
    expect(body.missing).toEqual([]);
    expect(body.help_actions).toEqual([]);
    expect(body.speech_expires_at).toBe("2026-12-16T12:00:25.000Z");
    expect(body.companion.name).toBe("Tik");

    const state = await h.app.inject({ method: "GET", url: "/api/v1/state" });
    expect(state.statusCode).toBe(200);
    expect(state.headers["cache-control"]).toBe("no-store");
    expect(json(state).thought).toContain("maan");
    expect(json(state).needs.food).toBe(0.55);

    h.readyRef.value = false;
    const down = await h.app.inject({ method: "GET", url: "/api/v1/now" });
    expect(down.statusCode).toBe(503);
    expect(json(down).error.code).toBe("BRAIN_RESTARTING");
    const healthDown = await h.app.inject({ method: "GET", url: "/api/v1/health" });
    expect(healthDown.statusCode).toBe(200);
    expect(json(healthDown).ready).toBe(false);
    h.readyRef.value = true;
  });

  it("geeft feed met labels, nieuwste eerst, payload en validatie", async () => {
    const h = await setup();
    h.store.insertActionLog({
      world_day: 3,
      world_minute: 1080,
      action_type: "walk_to",
      target_location: "pond",
      decision_source: "small_model",
      reason_why: "Het water roept.",
      created_at: "2026-12-16T11:00:00.000Z",
    });
    h.store.insertActionLog({
      world_day: 3,
      world_minute: 1095,
      action_type: "draw_in_atelier",
      target_location: "atelier",
      payload_json: JSON.stringify({ outcome: { mood_delta: 0.2 } }),
      reason_why: "Iets tastbaars maken.",
      speech: "Een cirkel, dan nog een.",
      decision_source: "queued",
      created_at: "2026-12-16T11:30:00.000Z",
    });
    h.store.insertActionLog({
      world_day: 3,
      world_minute: 1100,
      action_type: "help_food",
      target_location: "kitchen_garden",
      decision_source: "queued",
      reason_why: "Eten brengen.",
      created_at: "2026-12-16T11:45:00.000Z",
    });
    const res = await h.app.inject({ method: "GET", url: "/api/v1/feed?limit=3" });
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body.count).toBe(3);
    expect(body.items[0].action_type).toBe("help_food");
    expect(body.items[0].text).toBe("Alder eats at the food corner");
    expect(body.items[1].action_type).toBe("draw_in_atelier");
    expect(body.items[1].text).toBe("Create an alchemy sketch or drawing");
    expect(body.items[1].source).toBe("queued");
    expect(body.items[1].why).toBe("Iets tastbaars maken.");
    expect(body.items[1].payload).toEqual({ outcome: { mood_delta: 0.2 } });
    expect(body.items[2].text).toBe("Travel to The Pond & Waterwheel");

    const limited = await h.app.inject({ method: "GET", url: "/api/v1/feed?limit=1" });
    expect(json(limited).count).toBe(1);
    const bad = await h.app.inject({ method: "GET", url: "/api/v1/feed?limit=0" });
    expect(bad.statusCode).toBe(400);
    expect(json(bad).error.code).toBe("VALIDATION_ERROR");
  });

  it("geeft mind, memories, who en facts met echte tellingen", async () => {
    const fixedNow = "2026-12-16T12:00:00.000Z";
    const h = await setup({ now: () => fixedNow });
    const offering = h.store.createOffering({ visitor_name: "Merlijn", message: "Kun je de maan tekenen?" });
    h.store.createWaitingRoomTask({ offering_id: offering.id, requester_name: "Merlijn", task_summary: "Tekening van de maan", status: "accepted" });
    h.store.upsertBelief({ text: "De vijver kalmeert mij.", confidence: 0.72, evidenceDelta: 3 });
    h.store.upsertCausalLearning({
      action_type: "stare_at_pond",
      location_id: "pond",
      effect_summary: "Staren bij de vijver kalmeert.",
      avg_mood_delta: 0.14,
      avg_energy_delta: -0.02,
      borne_out_count: 3,
    });
    h.store.upsertInterest({ topic: "water", stage: "hobby", momentum: 4, last_touched_day: 3, history_json: "[]" });
    h.store.insertArtifact({ kind: "compass", title: "Kompas — dag 3", content: "Waar eindigt de rand als niemand kijkt?", world_day: 3, created_at: "2026-12-16T10:00:00.000Z" });
    h.store.insertMemory({ text: "De vijver weerspiegelde de maan.", kind: "discovery", strength: 0.9, created_day: 3, created_at: fixedNow });
    const oldMemory = h.store.insertMemory({ text: "Een oude herinnering.", kind: "episodic", strength: 0.2, created_day: 1 });
    h.store.updateMemory(oldMemory.id, { archived: 1, archived_at: fixedNow });
    h.store.insertMemory({ text: "Een dunne lijn in inkt.", kind: "creation", strength: 0.7, created_day: 3, created_at: fixedNow });
    h.store.insertSheetLine({ section: "self_added", text: "Ik teken het liefst bij stilte.", evidence_nights: 6, last_confirmed_day: 3 });

    h.store.insertActionLog({ world_day: 3, world_minute: 1090, action_type: "draw_in_atelier", target_location: "atelier", decision_source: "small_model", created_at: "2026-12-16T11:30:00.000Z" });
    h.store.insertActionLog({ world_day: 3, world_minute: 1095, action_type: "stare_at_pond", target_location: "pond", decision_source: "queued", created_at: "2026-12-16T11:40:00.000Z" });
    h.store.insertActionLog({ world_day: 3, world_minute: 1100, action_type: "speak_aloud", target_location: null, decision_source: "fallback", created_at: "2026-12-16T11:45:00.000Z" });
    h.store.insertActionLog({ world_day: 2, world_minute: 1000, action_type: "read_compass", target_location: "roost", decision_source: "small_model", created_at: "2026-12-13T11:45:00.000Z" });
    h.store.insertLlmCall({ world_day: 3, tier: "small", model_name: "qwen2.5:7b-instruct", prompt_tokens: 1200, completion_tokens: 180, latency_ms: 812, ok: true, outcome: "accepted", created_at: "2026-12-16T11:30:00.000Z" });
    h.store.insertLlmCall({ world_day: 3, tier: "big", model_name: "qwen2.5:7b-instruct", prompt_tokens: 2400, completion_tokens: 420, latency_ms: 5100, ok: true, outcome: "consolidated", created_at: "2026-12-16T07:00:00.000Z" });
    h.store.insertArtifact({ kind: "drawing", title: "Maan", content: "{}", world_day: 3 });

    const mind = await h.app.inject({ method: "GET", url: "/api/v1/mind" });
    expect(mind.statusCode).toBe(200);
    const mindBody = json(mind);
    expect(mindBody.thought).toContain("maan");
    expect(mindBody.feeling_words).toBe("rustig en oplettend");
    expect(mindBody.compass).toMatchObject({ day: 3, text: "Waar eindigt de rand als niemand kijkt?" });
    expect(mindBody.beliefs[0].text).toBe("De vijver kalmeert mij.");
    expect(mindBody.waiting_room).toHaveLength(1);
    expect(mindBody.waiting_room[0].offering_message).toBe("Kun je de maan tekenen?");
    expect(mindBody.interests[0].topic).toBe("water");
    expect(mindBody.causal_learnings[0].borne_out_count).toBe(3);
    expect(mindBody.recent_offerings).toHaveLength(1);
    expect(mindBody.self_added).toHaveLength(1);
    expect(mindBody.self_added[0].evidence_nights).toBe(6);

    const memories = await h.app.inject({ method: "GET", url: "/api/v1/memories" });
    expect(memories.statusCode).toBe(200);
    expect(String(memories.headers["cache-control"])).toContain("max-age=300");
    const memoriesBody = json(memories);
    expect(memoriesBody.long).toHaveLength(2);
    expect(memoriesBody.long[0].text).toBe("De vijver weerspiegelde de maan.");
    expect(memoriesBody.long.every((m: { archived?: number }) => m.archived === 0 || m.archived === undefined)).toBe(true);
    expect(memoriesBody.archived_count).toBe(1);
    expect(memoriesBody.beliefs).toHaveLength(1);

    const who = await h.app.inject({ method: "GET", url: "/api/v1/who" });
    expect(who.statusCode).toBe(200);
    const whoBody = json(who);
    expect(whoBody.name).toBe("Alder");
    expect(whoBody.species).toBe("Alchemy Owl");
    expect(whoBody.core).toHaveLength(h.config.character.character_sheet_locked.core.length);
    const locked = h.config.character.character_sheet_locked;
    expect(whoBody.sheet_locked).toHaveLength(
      locked.core.length + locked.drives.length + locked.quirks.length + locked.fears.length,
    );
    expect(whoBody.sheet_locked.some((l: { section: string }) => l.section === "fears")).toBe(true);
    expect(whoBody.sheet_self_added).toHaveLength(1);
    expect(whoBody.sheet_self_added[0].text).toBe("Ik teken het liefst bij stilte.");

    const facts = await h.app.inject({ method: "GET", url: "/api/v1/facts" });
    expect(facts.statusCode).toBe(200);
    const fb = json(facts);
    expect(fb.model_calls_today).toBe(2);
    expect(fb.tokens_today).toEqual({ prompt: 3600, completion: 600, total: 4200 });
    expect(fb.actions_today).toBe(3);
    expect(fb.lived_days).toBeGreaterThanOrEqual(3);
    expect(fb.zero_llm_share_24h).toBeCloseTo(0.6667, 3);
    expect(fb.decision_sources_24h).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: "small_model", count: 1 }),
        expect.objectContaining({ source: "queued", count: 1 }),
        expect.objectContaining({ source: "fallback", count: 1 }),
      ]),
    );
    expect(fb.decision_sources_24h.find((s: { source: string }) => s.source === "small_model").count).toBe(1);
    expect(fb.llm).toMatchObject({
      enabled: true,
      endpoint_host: "aipi:11434",
      small_model: "qwen2.5:7b-instruct",
      timeout_ms: 35000,
      circuit_open: false,
      last_latency_ms: 812,
      fallbacks_today: 1,
    });
    expect(fb.world).toMatchObject({ ticks: 1234, memories_active: 2, artifacts_total: 2, offerings_total: 1 });
  });

  it("serveert artifacts met filter en 404/400", async () => {
    const h = await setup();
    const drawing = h.store.insertArtifact({ kind: "drawing", title: "Maan", content: '{"v":1}', world_day: 3 });
    h.store.insertArtifact({ kind: "code", title: "Floppy", content: '{"v":1}', world_day: 3 });
    const list = await h.app.inject({ method: "GET", url: "/api/v1/artifacts?kind=drawing" });
    expect(list.statusCode).toBe(200);
    expect(json(list).count).toBe(1);
    expect(json(list).items[0].id).toBe(drawing.id);
    const one = await h.app.inject({ method: "GET", url: `/api/v1/artifacts/${drawing.id}` });
    expect(one.statusCode).toBe(200);
    expect(json(one).artifact.title).toBe("Maan");
    expect((await h.app.inject({ method: "GET", url: "/api/v1/artifacts/99999" })).statusCode).toBe(404);
    expect((await h.app.inject({ method: "GET", url: "/api/v1/artifacts/abc" })).statusCode).toBe(400);
    expect((await h.app.inject({ method: "GET", url: "/api/v1/artifacts?kind=onbekend" })).statusCode).toBe(400);
    expect((await h.app.inject({ method: "GET", url: "/api/v1/artifacts?limit=500" })).statusCode).toBe(400);
    const notFound = await h.app.inject({ method: "GET", url: "/api/v1/bestaat-niet" });
    expect(notFound.statusCode).toBe(404);
    expect(json(notFound).error.code).toBe("NOT_FOUND");
  });

  it("valideert en rate-limit Shrine-offerings en triggerd de worker", async () => {
    const h = await setup();
    const events: RealtimeEvent[] = [];
    h.hub.subscribe((e) => events.push(e));

    const unknownField = await h.app.inject({
      method: "POST",
      url: "/api/v1/shrine/offerings",
      headers: { "x-forwarded-for": "10.0.0.1" },
      payload: { visitor_name: "Merlijn", message: "Hallo Alder", extra: true },
    });
    expect(unknownField.statusCode).toBe(400);
    expect(json(unknownField).error.code).toBe("VALIDATION_ERROR");
    expect(json(unknownField).error.issues[0].path).toBe("");

    const badUrl = await h.app.inject({
      method: "POST",
      url: "/api/v1/shrine/offerings",
      headers: { "x-forwarded-for": "10.0.0.2" },
      payload: { visitor_name: "Merlijn", message: "Kijk hier", attachment_url: "ftp://example.com/bestand" },
    });
    expect(badUrl.statusCode).toBe(400);

    const badJson = await h.app.inject({
      method: "POST",
      url: "/api/v1/shrine/offerings",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.3" },
      payload: "{geen json",
    });
    expect(badJson.statusCode).toBe(400);
    expect(["INVALID_JSON", "VALIDATION_ERROR"]).toContain(json(badJson).error.code);

    const ok = await h.app.inject({
      method: "POST",
      url: "/api/v1/shrine/offerings",
      headers: { "x-forwarded-for": "10.0.0.4" },
      payload: { visitor_name: "Merlijn", message: "Kun je een tekening van de maan maken?", attachment_url: "https://example.com/maan" },
    });
    expect(ok.statusCode).toBe(201);
    const body = json(ok);
    expect(body.v).toBe(1);
    expect(body.queued).toBe(true);
    expect(body.offering).toMatchObject({ visitor_name: "Merlijn", status: "pending", attachment_url: "https://example.com/maan" });
    expect(h.store.countPendingOfferings()).toBe(1);
    expect(h.worker.decisions).toEqual(["offering"]);
    expect(events.some((e) => e.type === "offering")).toBe(true);

    const list = await h.app.inject({ method: "GET", url: "/api/v1/shrine/offerings?status=pending" });
    expect(list.statusCode).toBe(200);
    expect(json(list).count).toBe(1);
    expect((await h.app.inject({ method: "GET", url: "/api/v1/shrine/offerings?status=raar" })).statusCode).toBe(400);
  });

  it("handhaaft het venster- en daglimiet met Retry-After", async () => {
    const h = await setup({ rateLimit: { windowMs: 60_000, maxPerWindow: 2, dayMs: 86_400_000, maxPerDay: 3 } });
    const headers = { "x-forwarded-for": "10.9.9.9" };
    const payload = { visitor_name: "Bezoeker", message: "Een klein briefje." };
    expect((await h.app.inject({ method: "POST", url: "/api/v1/shrine/offerings", headers, payload })).statusCode).toBe(201);
    expect((await h.app.inject({ method: "POST", url: "/api/v1/shrine/offerings", headers, payload })).statusCode).toBe(201);
    const third = await h.app.inject({ method: "POST", url: "/api/v1/shrine/offerings", headers, payload });
    expect(third.statusCode).toBe(429);
    expect(json(third).error.code).toBe("RATE_LIMITED");
    expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);

    const day = await setup({ rateLimit: { windowMs: 60_000, maxPerWindow: 10, dayMs: 86_400_000, maxPerDay: 1 } });
    const dayHeaders = { "x-forwarded-for": "10.9.9.10" };
    expect((await day.app.inject({ method: "POST", url: "/api/v1/shrine/offerings", headers: dayHeaders, payload })).statusCode).toBe(201);
    const blocked = await day.app.inject({ method: "POST", url: "/api/v1/shrine/offerings", headers: dayHeaders, payload });
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(60);
  });

  it("geeft help-acties, maakt ze aan met idempotentie, cooldown en koppelingen", async () => {
    const h = await setup();
    const events: RealtimeEvent[] = [];
    h.hub.subscribe((e) => events.push(e));
    const headers = { "x-forwarded-for": "10.4.4.4" };

    const list = await h.app.inject({ method: "GET", url: "/api/v1/help/actions" });
    expect(list.statusCode).toBe(200);
    expect(list.headers["cache-control"]).toBe("no-store");
    const listBody = json(list);
    expect(listBody.v).toBe(1);
    expect(listBody.actions).toHaveLength(6);
    expect(listBody.actions.map((a: { kind: string }) => a.kind)).toEqual(["food", "gift", "message", "task", "company", "project"]);
    expect(listBody.actions.every((a: { available: boolean }) => a.available)).toBe(true);
    expect(listBody.actions[0]).toMatchObject({
      kind: "food",
      action_id: "help_food",
      label: "Bring food",
      target_location: "kitchen_garden",
      cooldown_remaining_sec: 0,
      reason: null,
      action_label: "Alder eats at the food corner",
    });
    expect(listBody.tasks.map((t: { id: string }) => t.id)).toEqual(["water_plants", "check_lantern", "sort_archives"]);
    expect(listBody.projects[0]).toMatchObject({ id: "atelier_project", progress: 0, steps: 4 });
    expect(listBody.queue).toEqual({ active: 0, queued: 0, limit: h.config.help.queue_limit });
    expect(listBody.sleeping).toBe(false);
    expect(listBody.recent).toEqual([]);

    const invalidKind = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "onzin", payload: {}, idempotency_key: "key-invalid-1" },
    });
    expect(invalidKind.statusCode).toBe(400);
    expect(json(invalidKind).error.code).toBe("VALIDATION_ERROR");
    const shortKey = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "food", payload: {}, idempotency_key: "kort" },
    });
    expect(shortKey.statusCode).toBe(400);
    const badPayload = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "food", payload: { hack: true }, idempotency_key: "key-invalid-2" },
    });
    expect(badPayload.statusCode).toBe(400);
    expect(json(badPayload).error.code).toBe("VALIDATION_ERROR");

    const created = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "food", payload: { note: "Graag wat soep" }, idempotency_key: "food-key-0001", visitor_id: "merlijn" },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = json(created);
    expect(createdBody.created).toBe(true);
    expect(createdBody.help_action).toMatchObject({
      kind: "food",
      visitor_id: "merlijn",
      status: "queued",
      target_location: "kitchen_garden",
      payload: { note: "Graag wat soep" },
      idempotency_key: "food-key-0001",
    });
    const helpId: string = createdBody.help_action.id;
    expect(events.some((e) => e.type === "help")).toBe(true);

    const replay = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "food", payload: { note: "Graag wat soep" }, idempotency_key: "food-key-0001", visitor_id: "merlijn" },
    });
    expect(replay.statusCode).toBe(200);
    expect(json(replay).created).toBe(false);
    expect(json(replay).help_action.id).toBe(helpId);
    expect(h.store.countHelpActions(["queued"])).toBe(1);

    const cooldown = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "food", payload: {}, idempotency_key: "food-key-0002" },
    });
    expect(cooldown.statusCode).toBe(409);
    expect(json(cooldown).error.code).toBe("HELP_COOLDOWN");
    expect(json(cooldown).error.retry_after_seconds).toBeGreaterThan(0);
    expect(Number(cooldown.headers["retry-after"])).toBeGreaterThan(0);

    const afterCreate = json(await h.app.inject({ method: "GET", url: "/api/v1/help/actions" }));
    expect(afterCreate.actions.find((a: { kind: string }) => a.kind === "food")).toMatchObject({
      available: false,
      cooldown_remaining_sec: expect.any(Number),
      reason: expect.stringContaining("Nog"),
    });
    expect(afterCreate.queue).toEqual({ active: 0, queued: 1, limit: h.config.help.queue_limit });
    expect(afterCreate.recent).toHaveLength(1);

    const status = await h.app.inject({ method: "GET", url: `/api/v1/help/actions/${helpId}` });
    expect(status.statusCode).toBe(200);
    expect(json(status).help_action.id).toBe(helpId);
    expect(json(status).effects).toEqual([]);
    expect(json(status).visitor_task).toBeNull();
    expect((await h.app.inject({ method: "GET", url: "/api/v1/help/actions/help_onbekend" })).statusCode).toBe(404);
    expect((await h.app.inject({ method: "GET", url: "/api/v1/help/actions/%20" })).statusCode).toBe(400);
  });

  it("maakt bij message een offering, bij task een visitor_task en bij project een lopend project", async () => {
    const h = await setup();
    const headers = { "x-forwarded-for": "10.4.4.5" };

    const message = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "message", payload: { message: "Kijk eens naar de maan vannacht.", visitor_name: "Noor" }, idempotency_key: "msg-key-0001" },
    });
    expect(message.statusCode).toBe(201);
    const msgAction = json(message).help_action;
    expect(msgAction.target_location).toBe("shrine");
    expect(typeof msgAction.payload.offering_id).toBe("number");
    const offering = h.store.getOffering(msgAction.payload.offering_id as number)!;
    expect(offering).toMatchObject({ visitor_name: "Noor", message: "Kijk eens naar de maan vannacht.", status: "pending" });

    const task = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "task", payload: { task_id: "water_plants" }, idempotency_key: "task-key-0001" },
    });
    expect(task.statusCode).toBe(201);
    const taskAction = json(task).help_action;
    expect(taskAction.target_location).toBe("kitchen_garden");
    expect(typeof taskAction.payload.visitor_task_id).toBe("number");
    const taskStatus = json(await h.app.inject({ method: "GET", url: `/api/v1/help/actions/${taskAction.id}` }));
    expect(taskStatus.visitor_task).toMatchObject({ kind: "task", title: "Watering plants", status: "queued" });

    const project = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "project", payload: { project_id: "atelier_project" }, idempotency_key: "proj-key-0001" },
    });
    expect(project.statusCode).toBe(201);
    const projectAction = json(project).help_action;
    expect(projectAction.target_location).toBe("atelier");
    expect(typeof projectAction.payload.visitor_task_id).toBe("number");
    const projectStatus = json(await h.app.inject({ method: "GET", url: `/api/v1/help/actions/${projectAction.id}` }));
    expect(projectStatus.visitor_task).toMatchObject({ kind: "project", status: "queued", progress: 0 });
    const list = json(await h.app.inject({ method: "GET", url: "/api/v1/help/actions" }));
    expect(list.projects[0].progress).toBe(0);
  });

  it("weigert hulp boven de wachtrijlimiet en rate-limit de hulp-POST", async () => {
    const h = await setup();
    (h.config.help as { queue_limit: number }).queue_limit = 1;
    const headers = { "x-forwarded-for": "10.4.4.6" };
    const first = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "food", payload: {}, idempotency_key: "queue-key-0001" },
    });
    expect(first.statusCode).toBe(201);
    const full = await h.app.inject({
      method: "POST",
      url: "/api/v1/help/actions",
      headers,
      payload: { kind: "gift", payload: { item_nl: "Een koperen sleutel" }, idempotency_key: "queue-key-0002" },
    });
    expect(full.statusCode).toBe(409);
    expect(json(full).error.code).toBe("HELP_QUEUE_FULL");

    // De hulp-POST heeft een eigen limiter van 30/min: de 31e aanvraag krijgt 429.
    const spamHeaders = { "x-forwarded-for": "10.4.4.7" };
    let last = 0;
    let lastBody: Record<string, any> = {};
    let lastHeaders: Record<string, unknown> = {};
    for (let i = 0; i < 31; i += 1) {
      const res = await h.app.inject({
        method: "POST",
        url: "/api/v1/help/actions",
        headers: spamHeaders,
        payload: { kind: "food", payload: {}, idempotency_key: `spam-key-${String(i).padStart(4, "0")}` },
      });
      last = res.statusCode;
      lastBody = json(res);
      lastHeaders = res.headers;
    }
    expect(last).toBe(429);
    expect(lastBody.error.code).toBe("RATE_LIMITED");
    expect(Number(lastHeaders["retry-after"])).toBeGreaterThan(0);
  });

  it("geeft maker-verzoeken read-only met status, cooldown en open plekken", async () => {
    const h = await setup();
    const empty = await h.app.inject({ method: "GET", url: "/api/v1/maker/requests" });
    expect(empty.statusCode).toBe(200);
    expect(empty.headers["cache-control"]).toBe("no-store");
    expect(json(empty)).toMatchObject({
      v: 1,
      meta: { last_request_cycle: 0, cooldown_cycles: 5, max_open_requests: 2 },
      requests: [],
      pending_count: 0,
      unacknowledged_count: 0,
      can_submit: true,
      cooldown_remaining_cycles: 0,
      open_slots: 2,
    });

    const submitted = h.makerRequests.submitRequest(
      {
        type: "building",
        title: "De Glazen Kas",
        channel: "offer_altaar",
        reason_boredom: "Mijn CSS-sterren beginnen op elkaar te lijken.",
        first_experiment: "Een zaadje kweken dat alleen 's nachts bloeit.",
        world_fit: "Ten oosten van de Toren.",
      },
      2,
    );
    expect(submitted.ok).toBe(true);
    h.makerRequests.reviewRequest("req-001", { status: "granted", makerNote: "De kas staat klaar." });

    const listed = await h.app.inject({ method: "GET", url: "/api/v1/maker/requests" });
    expect(listed.statusCode).toBe(200);
    const body = json(listed);
    expect(body.requests).toHaveLength(1);
    expect(body.requests[0]).toMatchObject({ id: "req-001", title: "De Glazen Kas", status: "granted", maker_note: "De kas staat klaar." });
    expect(body.pending_count).toBe(0);
    expect(body.unacknowledged_count).toBe(1);
    // Contract 5/2: submitted on cycle 2, so cycle 3 still has four cooldown cycles left.
    expect(body.can_submit).toBe(false);
    expect(body.cooldown_remaining_cycles).toBe(4);

    const posted = await h.app.inject({ method: "POST", url: "/api/v1/maker/requests", payload: {} });
    expect(posted.statusCode).toBe(404);
  });

  it("spiegelt het bounty board en de wereldruimte in de API", async () => {
    const h = await setup();
    h.store.createMakerRequest(
      {
        request_type: "draw",
        title: "Draw the lantern bridge",
        channel: "bounty_board",
        reason_boredom: "I want to study how the lantern light falls on the old bridge.",
        first_experiment: "Draw the bridge at dusk with one lit lantern.",
        world_fit: "Pin the drawing on the Bounty Board near the shrine path.",
      },
      3,
      "2026-12-16T12:00:00.000Z",
    );
    const wants = await h.app.inject({ method: "GET", url: "/api/v1/wants" });
    expect(wants.statusCode).toBe(200);
    expect(json(wants).requests[0]).toMatchObject({ title: "Draw the lantern bridge", request_type: "draw", channel: "bounty_board" });

    const board = await h.app.inject({ method: "GET", url: "/api/v1/bounty-board" });
    expect(board.statusCode).toBe(200);
    expect(json(board).board).toMatchObject({ id: "bounty_board", location_id: "bounty_board", occupied: 1 });
    expect(json(board).board.cards[0]).toMatchObject({
      title: "Draw the lantern bridge",
      kind: "draw",
      kind_label: "Draw",
      channel: "bounty_board",
    });

    const space = await h.app.inject({ method: "GET", url: "/api/v1/world/space" });
    expect(space.statusCode).toBe(200);
    expect(json(space).space.stations.atelier_bench.capacity).toBeGreaterThan(5);
    expect(json(space).space.stations.roost_shelf.capacity).toBeGreaterThan(5);
    expect(json(space).space.world_grid.capacity).toBeGreaterThanOrEqual(24);
  });

  it("stuurt CORS-headers voor toegestane origins en niet voor vreemde origins", async () => {
    const h = await setup();
    const allowed = await h.app.inject({ method: "GET", url: "/api/v1/health", headers: { origin: "http://localhost:3000" } });
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    const other = await h.app.inject({ method: "GET", url: "/api/v1/health", headers: { origin: "http://evil.example" } });
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("Realtime WebSocket en SSE", () => {
  it("stuurt hello, events en pong over /ws/world", async () => {
    const h = await setup();
    const attached: AttachedRealtimeSocket = attachRealtimeSocket(h.app, h.hub, () => h.engine.getNow());
    cleanups.push(() => attached.close());
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (h.app.server.address() as AddressInfo).port;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/world`);
    const received: Array<Record<string, any>> = [];
    ws.on("message", (data) => {
      received.push(JSON.parse(data.toString()) as Record<string, any>);
    });
    const waitFor = async (predicate: (msg: Record<string, any>) => boolean, timeoutMs = 3000): Promise<Record<string, any>> => {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const found = received.find(predicate);
        if (found) return found;
        await new Promise<void>((resolve) => setTimeout(resolve, 15));
      }
      throw new Error(`timeout; ontvangen: ${JSON.stringify(received)}`);
    };

    const hello = await waitFor((m) => m.type === "hello");
    expect(hello.data.thought).toContain("maan");
    expect(hello.data.companion.name).toBe("Tik");

    h.hub.broadcast({ type: "state", at: "2026-12-16T12:00:01.000Z", data: { marker: 42 } });
    const state = await waitFor((m) => m.type === "state");
    expect(state.data).toEqual({ marker: 42 });

    ws.send(JSON.stringify({ type: "ping" }));
    await waitFor((m) => m.type === "pong");
    expect(attached.clientCount()).toBe(1);

    const closed = new Promise<void>((resolve) => ws.once("close", () => resolve()));
    ws.close();
    await closed;
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    expect(attached.clientCount()).toBe(0);
  });

  it("stuurt hello en hub-events over SSE /api/v1/stream", async () => {
    const h = await setup();
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (h.app.server.address() as AddressInfo).port;
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/stream`, {
      headers: { Origin: "http://localhost:3000" },
      signal: controller.signal,
    });
    expect(res.status).toBe(200);
    expect(String(res.headers.get("content-type"))).toContain("text/event-stream");
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    const reader = res.body?.getReader();
    expect(reader).toBeTruthy();
    const decoder = new TextDecoder();
    let buffer = "";
    const pump = async (needle: string): Promise<void> => {
      const started = Date.now();
      while (!buffer.includes(needle)) {
        if (Date.now() - started > 3000) throw new Error(`SSE timeout; buffer=${buffer}`);
        const chunk = await Promise.race([
          reader!.read(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("SSE read timeout")), 3000)),
        ]);
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
      }
      expect(buffer).toContain(needle);
    };
    await pump("event: hello");
    expect(buffer).toContain('"thought":"De maan vraagt om een dunne lijn."');
    h.hub.broadcast({ type: "state", at: "2026-12-16T12:00:02.000Z", data: { sse: true } });
    await pump("event: state");
    expect(buffer).toContain('"sse":true');
    controller.abort();
    await reader?.cancel().catch(() => undefined);
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  });

  it("weigert vreemde WS-origins, te veel clients en te grote frames", async () => {
    const h = await setup();
    const attached = attachRealtimeSocket(h.app, h.hub, () => h.engine.getNow(), {
      isOriginAllowed: (origin) => origin === "http://localhost:3000",
      maxClients: 1,
      maxPayloadBytes: 256,
    });
    cleanups.push(() => attached.close());
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (h.app.server.address() as AddressInfo).port;
    const url = `ws://127.0.0.1:${port}/ws/world`;
    const rejectedStatus = (origin: string): Promise<number> =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(url, { headers: { Origin: origin } });
        ws.on("unexpected-response", (_req, res) => {
          resolve(res.statusCode ?? 0);
          res.resume();
        });
        ws.on("open", () => reject(new Error(`onverwachte open voor origin ${origin}`)));
        ws.on("error", () => undefined);
      });

    expect(await rejectedStatus("http://evil.example")).toBe(403);

    const first = new WebSocket(url, { headers: { Origin: "http://localhost:3000" } });
    await new Promise<void>((resolve, reject) => {
      first.once("open", () => resolve());
      first.once("error", reject);
    });
    expect(await rejectedStatus("http://localhost:3000")).toBe(503);

    const closeCode = new Promise<number>((resolve) => first.once("close", (code) => resolve(code)));
    first.send("x".repeat(1024));
    expect(await closeCode).toBe(1009);
    first.terminate();
  });

  it("geeft 503 op SSE boven de clientlimiet en herstelt na sluiten", async () => {
    const h = await setup({ maxSseClients: 1 });
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (h.app.server.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}/api/v1/stream`;
    const controller = new AbortController();
    const first = await fetch(url, { signal: controller.signal });
    expect(first.status).toBe(200);
    const reader = first.body?.getReader();
    expect(reader).toBeTruthy();
    await reader!.read();

    const second = await fetch(url);
    expect(second.status).toBe(503);
    expect(second.headers.get("retry-after")).toBe("5");
    const body = (await second.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("TOO_MANY_STREAMS");

    controller.abort();
    await reader?.cancel().catch(() => undefined);
    await new Promise<void>((resolve) => setTimeout(resolve, 80));

    const thirdController = new AbortController();
    const third = await fetch(url, { signal: thirdController.signal });
    expect(third.status).toBe(200);
    thirdController.abort();
    await third.body?.cancel().catch(() => undefined);
  });
});
