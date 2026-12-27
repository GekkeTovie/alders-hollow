import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { ArtifactRecord, NowResponse, OfferingRecord, RealtimeEvent } from "@alders-hollow/shared";
import { attachRealtimeSocket, WsHub, type AttachedRealtimeSocket } from "../src/api/wsHub";
import { buildServer } from "../src/api/app";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { WorldEngine } from "../src/sim/WorldEngine";
import { waitFor } from "./helpers/brainTestUtils";
import { delay, startMockOpenAi, type MockOpenAi, type MockOpenAiHandler, type MockOpenAiRequest } from "./helpers/mockOpenAi";

// Vaste avondklok (18:00 CET) zodat de flow-test deterministisch wakker start.
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) {
      try {
        await fn();
      } catch {
        // opruimen mag nooit een testuitslag maskeren
      }
    }
  }
});

interface FlowHarness {
  tmpDir: string;
  config: AppConfig;
  store: AppDatabase;
  engine: WorldEngine;
  worker: DecisionWorker;
  hub: WsHub;
  app: FastifyInstance;
  attached: AttachedRealtimeSocket;
  mock: MockOpenAi | null;
  baseUrl: string;
  wsEvents: RealtimeEvent[];
  sseText: () => string;
  ws?: WebSocket;
  cleanup: () => Promise<void>;
}

function mockLlmHandler({ body }: MockOpenAiRequest): string {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = messages[0]?.content ?? "";
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "{}";
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(lastUser) as Record<string, unknown>;
  } catch {
    payload = {};
  }

  if (system.includes("Daytime sleep consolidation") || system.includes("diary_entry")) {
    const day = typeof payload.day === "number" ? payload.day : 1;
    return JSON.stringify({
      diary_entry: `Day ${day}. I walked past the altar and the atelier and noticed how a note changed my direction. I write it down briefly and let the rest settle.`,
      new_memories: [{ partition: "discovery", text: "A note at the altar gave my night a direction.", strength: 0.65 }],
      belief_updates: [{ text: "A small request can steer my whole night.", confidence: 0.6, evidence_delta: 1 }],
      sheet_proposal: null,
      cross_pollination: null,
      compass_update: "What do I do with a question that does not seem meant for me?",
    });
  }

  const requests = Array.isArray(payload.active_requests)
    ? (payload.active_requests as { offering_id?: number; message?: string }[])
    : [];
  if (requests.length > 0) {
    const first = requests[0]!;
    return JSON.stringify({
      feeling_words: "restrained and attentive",
      thought: "A note waits at the altar. I read it and take up my ink.",
      moves: [
        {
          action: "reply_offering",
          target: "offering_altar",
          params: { offering_id: first.offering_id, task: "Draw the moon above the pond" },
          why: "Someone asks for a drawing; that deserves an answer.",
          speech: "I have read your note. I will draw the moon above the pond.",
        },
        {
          action: "sketch_atelier",
          target: "atelier",
          params: { motif: "the moon above the pond" },
          why: "An image says more than a long explanation.",
          speech: null,
        },
      ],
    });
  }

  return JSON.stringify({
    feeling_words: "calm and awake",
    thought: "The night is still; I watch the stars.",
    moves: [
      {
        action: "walk_to_room",
        target: "roost",
        params: { room_id: "roost" },
        why: "I stay near my nest and listen to the night.",
        speech: null,
      },
    ],
  });
}

async function createFlowHarness(options: {
  withLlm: boolean;
  rateLimit?: { maxPerWindow: number; maxPerDay: number };
  llmHandler?: MockOpenAiHandler;
  llmTimeoutMs?: string;
}): Promise<FlowHarness> {
  const mock = options.withLlm ? await startMockOpenAi(options.llmHandler ?? mockLlmHandler) : null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-flow-test-"));
  const baseUrl = mock?.baseUrl ?? "http://127.0.0.1:9";
  const config = loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "flow.db"),
      TICK_MS: "1000",
      WEB_ORIGIN: "http://127.0.0.1:3000",
      LLM_ENABLED: options.withLlm ? "true" : "false",
      LLM_SMALL_BASE_URL: `${baseUrl}/v1`,
      LLM_SMALL_MODEL: "mock-small",
      LLM_BIG_BASE_URL: `${baseUrl}/v1`,
      LLM_BIG_MODEL: "mock-big",
      LLM_SMALL_TIMEOUT_MS: options.llmTimeoutMs ?? "1500",
      LLM_BIG_TIMEOUT_MS: options.llmTimeoutMs ?? "1500",
      MIN_DECISION_INTERVAL_MS: "0",
      LLM_FAILURE_THRESHOLD: "5",
      LLM_CIRCUIT_COOLDOWN_MS: "1000",
      LOG_LEVEL: "silent",
    },
  });

  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const hub = new WsHub();
  const emit = (event: RealtimeEvent): void => hub.broadcast(event);
  const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000 });
  const worker = new DecisionWorker({ config, store, engine, onEvent: emit });
  // API-tijd loopt mee vanaf T0, zodat /facts en de 24u-vensters de vaste avondklok volgen.
  const wallStart = Date.now();
  const app = await buildServer({
    config,
    store,
    engine,
    worker,
    hub,
    now: () => new Date(T0 + (Date.now() - wallStart)).toISOString(),
    isReady: () => true,
    rateLimit: options.rateLimit,
    logger: false,
  });
  const attached = attachRealtimeSocket(app, hub, () => engine.getNow());
  engine.setCallbacks({
    onDecisionNeeded: (trigger) => worker.requestDecision(trigger),
    onSleepBegan: (day) => worker.requestConsolidation(day),
    onEvent: emit,
  });
  worker.start();

  await app.listen({ port: 0, host: "127.0.0.1" });
  const port = (app.server.address() as AddressInfo).port;
  const wsEvents: RealtimeEvent[] = [];
  let sseTextValue = "";
  let ws: WebSocket | undefined;
  let sseAbort: AbortController | undefined;

  const harness: FlowHarness = {
    tmpDir,
    config,
    store,
    engine,
    worker,
    hub,
    app,
    attached,
    mock,
    baseUrl: `http://127.0.0.1:${port}`,
    wsEvents,
    sseText: () => sseTextValue,
    cleanup: async () => {
      sseAbort?.abort();
      try {
        ws?.terminate();
      } catch {
        // negeer
      }
      try {
        attached.close();
      } catch {
        // negeer
      }
      try {
        worker.stop();
      } catch {
        // negeer
      }
      try {
        engine.stop();
      } catch {
        // negeer
      }
      try {
        app.server.closeAllConnections?.();
      } catch {
        // negeer
      }
      await app.close().catch(() => undefined);
      try {
        store.close();
      } catch {
        // negeer
      }
      if (mock) await mock.close().catch(() => undefined);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
  harness.ws = ws;
  cleanups.push(harness.cleanup);

  // SSE-client die de hele test meeleest.
  const sseController = new AbortController();
  sseAbort = sseController;
  const sseRes = await fetch(`${harness.baseUrl}/api/v1/stream`, {
    signal: sseController.signal,
    headers: { Accept: "text/event-stream" },
  });
  expect(sseRes.status).toBe(200);
  const reader = sseRes.body!.getReader();
  const decoder = new TextDecoder();
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        sseTextValue += decoder.decode(value, { stream: true });
      }
    } catch {
      // afgebroken bij cleanup
    }
  })();

  return harness;
}

describe("Shrine-flow en live API", () => {
  it(
    "POST briefje -> prioriteitsbeslissing -> antwoord, Waiting Room en tekening, met live WS/SSE",
    async () => {
      const harness = await createFlowHarness({ withLlm: true });
      const { baseUrl, store, engine, worker, mock } = harness;
      expect(mock).not.toBeNull();

      const wsEvents: RealtimeEvent[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${new URL(baseUrl).port}/ws/world`);
      harness.ws = ws;
      ws.on("message", (raw) => {
        try {
          wsEvents.push(JSON.parse(raw.toString()) as RealtimeEvent);
        } catch {
          // negeer ongeldig frame
        }
      });
      await waitFor(() => wsEvents.some((e) => e.type === "hello"), 2000, "WebSocket hello");
      await waitFor(() => harness.sseText().includes("event: hello"), 2000, "SSE hello");

      // Live read-only endpoints met cacheheaders.
      const nowRes = await fetch(`${baseUrl}/api/v1/now`);
      expect(nowRes.status).toBe(200);
      expect(nowRes.headers.get("cache-control") ?? "").toContain("max-age=15");
      const nowBody = (await nowRes.json()) as NowResponse;
      expect(nowBody.v).toBe(1);
      expect(typeof nowBody.at).toBe("string");
      expect(nowBody.world.day).toBe(1);
      expect(nowBody.world.sleeping).toBe(false);
      expect(nowBody.needs.rest).toBeCloseTo(harness.config.needs.needs.rest.initial, 2);
      expect(nowBody.needs.food).toBeCloseTo(harness.config.needs.needs.food.initial, 2);
      expect(nowBody.need_meta).toHaveLength(7);

      const memoriesRes = await fetch(`${baseUrl}/api/v1/memories`);
      expect(memoriesRes.status).toBe(200);
      expect(memoriesRes.headers.get("cache-control") ?? "").toContain("max-age=300");
      const memoriesBody = (await memoriesRes.json()) as { v: number; beliefs: unknown[]; long: unknown[]; archived_count: number };
      expect(memoriesBody.v).toBe(1);
      expect(memoriesBody.archived_count).toBe(0);

      const whoRes = await fetch(`${baseUrl}/api/v1/who`);
      const who = (await whoRes.json()) as { name: string; core: string[]; sheet_locked: unknown[]; sheet_self_added: unknown[] };
      expect(whoRes.status).toBe(200);
      expect(who.name).toBe("Alder");
      expect(who.core.length).toBe(harness.config.character.character_sheet_locked.core.length);
      expect(who.sheet_locked.length).toBeGreaterThanOrEqual(13);
      expect(who.sheet_self_added).toHaveLength(0);

      const health = (await (await fetch(`${baseUrl}/api/v1/health`)).json()) as { ok: boolean; ready: boolean; v: number };
      expect(health).toMatchObject({ ok: true, ready: true, v: 1 });

      // 1Hz tick -> state via WebSocket en SSE.
      engine.tick();
      await waitFor(
        () => wsEvents.some((e) => e.type === "state") && harness.sseText().includes("event: state"),
        2000,
        "state-push",
      );

      // Briefje plaatsen.
      const postRes = await fetch(`${baseUrl}/api/v1/shrine/offerings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          visitor_name: "Merlijn",
          message: "Kun je een tekening van de maan boven de vijver maken?",
        }),
      });
      expect(postRes.status).toBe(201);
      const created = (await postRes.json()) as { v: 1; at: string; offering: OfferingRecord; queued: boolean };
      expect(created.v).toBe(1);
      expect(created.queued).toBe(true);
      expect(created.offering.status).toBe("pending");
      const offeringId = created.offering.id;

      await waitFor(() => mock!.requests.length >= 1, 2500, "LLM-beslissing voor briefje");
      await waitFor(() => !worker.isBusy(), 2500, "verwerking prioriteitsbeslissing");

      let offering: OfferingRecord | null = null;
      let drawing: ArtifactRecord | undefined;
      for (let i = 0; i < 400; i += 1) {
        engine.tick();
        if (i % 2 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
        offering = store.getOffering(offeringId);
        drawing = store.listArtifacts({ kind: "drawing", limit: 5 })[0];
        if (offering?.status === "kept" && drawing) break;
      }

      expect(offering?.status).toBe("kept");
      expect(offering?.agent_reply).toContain("note");
      expect(offering?.reviewed_at).toBeTruthy();
      expect(drawing).toBeDefined();
      const drawingContent = JSON.parse(drawing!.content) as {
        type: string;
        motif: string;
        shapes: unknown[];
        planner?: string;
        provenance?: { author?: string; planner?: string };
      };
      expect(drawingContent.type).toBe("drawing");
      expect(drawingContent.motif).toContain("moon");
      expect(drawingContent.shapes.length).toBeGreaterThan(8);
      expect(drawingContent.provenance?.author).toBe("Alder");
      expect(drawingContent.provenance?.planner).toBe("pad_rules");

      const tasks = await (await fetch(`${baseUrl}/api/v1/shrine/offerings?status=kept`)).json();
      expect(tasks.items.some((o: OfferingRecord) => o.id === offeringId)).toBe(true);

      const mindRes = await fetch(`${baseUrl}/api/v1/mind`);
      const mind = (await mindRes.json()) as {
        waiting_room: { offering_id: number; requester_name: string; status: string; offering_message?: string }[];
        recent_offerings: OfferingRecord[];
        thought: string;
      };
      expect(mindRes.status).toBe(200);
      const waitingTask = mind.waiting_room.find((t) => t.offering_id === offeringId);
      expect(waitingTask).toBeDefined();
      expect(waitingTask).toMatchObject({ requester_name: "Merlijn", status: "accepted" });
      expect(waitingTask?.offering_message).toContain("tekening");
      expect(mind.recent_offerings.some((o) => o.id === offeringId && o.status === "kept")).toBe(true);
      expect(mind.thought.length).toBeGreaterThan(0);

      const artifactsBody = (await (await fetch(`${baseUrl}/api/v1/artifacts?kind=drawing&limit=10`)).json()) as {
        v: number;
        items: ArtifactRecord[];
        count: number;
      };
      expect(artifactsBody.v).toBe(1);
      expect(artifactsBody.items.some((a) => a.id === drawing!.id)).toBe(true);
      const artifactOne = await fetch(`${baseUrl}/api/v1/artifacts/${drawing!.id}`);
      expect(artifactOne.status).toBe(200);

      // Feed bewijst meerstapsbeslissing: eerste actie small_model, tweede queued.
      const feed = (await (await fetch(`${baseUrl}/api/v1/feed?limit=50`)).json()) as {
        items: { action_type: string; source: string; why: string | null; text: string }[];
      };
      const replyItem = feed.items.find((i) => i.action_type === "reply_to_offering");
      const drawItem = feed.items.find((i) => i.action_type === "draw_in_atelier");
      expect(replyItem).toBeDefined();
      expect(replyItem?.source).toBe("small_model");
      expect(replyItem?.why).toContain("answer");
      expect(drawItem).toBeDefined();
      expect(drawItem?.source).toBe("queued");
      expect(feed.items.some((i) => i.action_type === "walk_to")).toBe(true);

      const facts = (await (await fetch(`${baseUrl}/api/v1/facts`)).json()) as {
        model_calls_today: number;
        tokens_today: { prompt: number; completion: number; total: number };
        decision_sources_24h: { source: string; count: number }[];
        zero_llm_share_24h: number;
        llm: { endpoint_host: string; last_success_at: string | null; last_latency_ms: number | null; small_model: string };
        world: { artifacts_total: number; offerings_total: number; ticks: number };
      };
      expect(facts.model_calls_today).toBeGreaterThanOrEqual(1);
      expect(facts.tokens_today.prompt).toBeGreaterThanOrEqual(123);
      expect(facts.tokens_today.completion).toBeGreaterThanOrEqual(45);
      expect(facts.decision_sources_24h.some((s) => s.source === "small_model" && s.count >= 1)).toBe(true);
      expect(facts.decision_sources_24h.some((s) => s.source === "queued" && s.count >= 1)).toBe(true);
      expect(facts.zero_llm_share_24h).toBeGreaterThan(0);
      expect(facts.llm.endpoint_host).toContain("127.0.0.1");
      expect(facts.llm.last_success_at).toBeTruthy();
      expect(facts.llm.small_model).toBe("mock-small");
      expect(facts.world.offerings_total).toBe(1);
      expect(facts.world.artifacts_total).toBeGreaterThanOrEqual(1);

      await waitFor(
        () =>
          wsEvents.some((e) => e.type === "artifact") &&
          wsEvents.some((e) => e.type === "offering") &&
          harness.sseText().includes("event: artifact"),
        2500,
        "offering/artifact events",
      );
      for (const type of ["hello", "state", "offering", "decision", "action_started", "action_completed", "artifact"]) {
        expect(wsEvents.some((e) => e.type === type)).toBe(true);
      }
      expect(harness.sseText()).toContain("event: offering");
      expect(harness.sseText()).toContain("event: state");

      // Geen dubbele LLM-calls voor de tweede queued actie.
      const drawLlmCalls = mock!.requests.filter((r) => {
        const last = [...r.messages].reverse().find((m) => m.role === "user")?.content ?? "";
        return last.includes("active_requests") && last.includes(`"offering_id":${offeringId}`) || (last.includes("active_requests") && last.includes(`"offering_id": ${offeringId}`));
      });
      expect(drawLlmCalls.length).toBe(1);
    },
    45_000,
  );

  it("blijft tijdens een trage LLM-call op 1Hz tikken en snel API antwoorden", async () => {
    const harness = await createFlowHarness({
      withLlm: true,
      llmTimeoutMs: "5000",
      llmHandler: async (request) => {
        await delay(2600);
        return mockLlmHandler(request);
      },
    });
    const { engine, worker, mock, baseUrl } = harness;

    // Echte 1Hz-interval-timer starten; de startup-beslissing hangt 2,6 s in de trage LLM-call.
    engine.start();
    try {
      await waitFor(() => mock!.requests.length >= 1, 1500, "trage LLM-call gestart");
      expect(worker.isBusy()).toBe(true);

      const ticksBefore = engine.getTicks();
      const started = Date.now();
      const nowRes = await fetch(`${baseUrl}/api/v1/now`);
      expect(nowRes.status).toBe(200);
      expect(Date.now() - started).toBeLessThan(500);

      // Binnen ~1,8 s moet er minstens één 1Hz-tick zijn gedraaid terwijl de LLM-call nog loopt.
      await waitFor(() => engine.getTicks() >= ticksBefore + 1, 1900, "1Hz-tick tijdens trage LLM-call");
      expect(worker.isBusy()).toBe(true);
      expect(mock!.requests.length).toBe(1);

      await waitFor(() => !worker.isBusy(), 8000, "trage LLM-call afgerond");
      expect(harness.store.listLlmCallsSince("2000-01-01T00:00:00.000Z").length).toBe(1);
    } finally {
      engine.stop();
      worker.stop();
    }
  }, 25_000);

  it("valideert Shrine-inzendingen en handhaaft de rate limit (5/min) op een live poort", async () => {
    const harness = await createFlowHarness({
      withLlm: false,
      rateLimit: { maxPerWindow: 5, maxPerDay: 10 },
    });
    const { baseUrl, store } = harness;

    const post = (body: unknown) =>
      fetch(`${baseUrl}/api/v1/shrine/offerings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    const missing = await post({ visitor_name: "Noor", message: "" });
    expect(missing.status).toBe(400);
    const missingBody = (await missing.json()) as { v: number; error: { code: string; issues?: unknown[] } };
    expect(missingBody.error.code).toBe("VALIDATION_ERROR");
    expect(missingBody.error.issues?.length).toBeGreaterThan(0);

    const badUrl = await post({
      visitor_name: "Noor",
      message: "Kijk eens naar deze link.",
      attachment_url: "javascript:alert(1)",
    });
    expect(badUrl.status).toBe(400);
    expect(((await badUrl.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");

    const unknownField = await post({ visitor_name: "Noor", message: "Hallo Alder.", extra: true });
    expect(unknownField.status).toBe(400);

    // Drie ongeldige pogingen hierboven tellen mee voor de limiter (5/min); twee geldige pasjes blijven over.
    const first = await post({ visitor_name: "Noor", message: "Kun je naar de vijver kijken?" });
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { offering: OfferingRecord; queued: boolean };
    expect(firstBody.offering.status).toBe("pending");
    expect(firstBody.queued).toBe(true);

    const second = await post({
      visitor_name: "Iemand",
      message: "Blijf vooral nieuwsgierig.",
      attachment_url: "https://example.com/note",
    });
    expect(second.status).toBe(201);

    const limited = await post({ visitor_name: "Noor", message: "Nog een briefje." });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    const limitedBody = (await limited.json()) as { error: { code: string; retry_after_seconds: number } };
    expect(limitedBody.error.code).toBe("RATE_LIMITED");
    expect(limitedBody.error.retry_after_seconds).toBeGreaterThan(0);

    expect(store.countOfferings()).toBe(2);
    expect(store.countPendingOfferings()).toBe(2);

    const notFound = await fetch(`${baseUrl}/api/v1/artifacts/99999`);
    expect(notFound.status).toBe(404);
    expect(((await notFound.json()) as { error: { code: string } }).error.code).toBe("NOT_FOUND");
    const badId = await fetch(`${baseUrl}/api/v1/artifacts/geen-id`);
    expect(badId.status).toBe(400);

    const notFoundRoute = await fetch(`${baseUrl}/api/v1/bestaat-niet`);
    expect(notFoundRoute.status).toBe(404);

    const listed = (await (await fetch(`${baseUrl}/api/v1/shrine/offerings?status=pending`)).json()) as {
      items: OfferingRecord[];
      count: number;
    };
    expect(listed.count).toBe(2);
    expect(listed.items.every((o) => o.status === "pending")).toBe(true);
  });
});
