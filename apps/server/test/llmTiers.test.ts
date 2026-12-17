import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { LlmClient, LlmError } from "../src/brain/LlmClient";
import { CharacterSheetManager } from "../src/brain/CharacterSheetManager";
import { InterestManager } from "../src/brain/InterestManager";
import { MemoryManager } from "../src/brain/MemoryManager";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { SleepConsolidator } from "../src/brain/SleepConsolidator";
import { StructuredCallError, callStructured } from "../src/brain/validation";
import { llmFallbackTiers } from "../src/config";
import {
  chatResult,
  FakeEngine,
  FakeLlm,
  makeConfig,
  makeDecision,
  makeStore,
  waitFor,
} from "./helpers/brainTestUtils";

function completion(content: string, model = "model") {
  return new Response(
    JSON.stringify({ model, choices: [{ message: { role: "assistant", content } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

const workers: DecisionWorker[] = [];
afterEach(() => {
  for (const worker of workers.splice(0)) worker.stop();
});

describe("LLM-configuratie en tiers", () => {
  it("schakelt small/big/creative via env en laat creative netjes erven", () => {
    const inherited = makeConfig({
      LLM_SMALL_BASE_URL: "http://pi.local:11434/v1",
      LLM_SMALL_MODEL: "pi-small",
      LLM_SMALL_API_KEY: "pi-key",
      LLM_BIG_BASE_URL: "",
      LLM_BIG_MODEL: "",
      LLM_CREATIVE_BASE_URL: "",
      LLM_CREATIVE_MODEL: "",
      LLM_CREATIVE_API_KEY: "",
    });
    expect(inherited.llm.creative.baseUrl).toBe("http://pi.local:11434/v1");
    expect(inherited.llm.creative.model).toBe("pi-small");
    expect(inherited.llm.creative.apiKey).toBe("pi-key");
    expect(inherited.llm.creative.configured).toBe(false);
    expect(llmFallbackTiers(inherited, "creative")).toEqual([]);

    const viaBig = makeConfig({
      LLM_SMALL_BASE_URL: "http://pi.local:11434/v1",
      LLM_SMALL_MODEL: "pi-small",
      LLM_SMALL_API_KEY: "pi-key",
      LLM_BIG_BASE_URL: "http://gpu.local:1234/v1",
      LLM_BIG_MODEL: "gpu-big",
      LLM_CREATIVE_BASE_URL: "",
      LLM_CREATIVE_MODEL: "",
      LLM_CREATIVE_API_KEY: "",
    });
    expect(viaBig.llm.creative.baseUrl).toBe("http://gpu.local:1234/v1");
    expect(viaBig.llm.creative.model).toBe("gpu-big");
    expect(viaBig.llm.creative.configured).toBe(false);
    expect(llmFallbackTiers(viaBig, "creative")).toEqual(["small"]);

    const explicit = makeConfig({
      LLM_SMALL_BASE_URL: "http://pi.local:11434/v1",
      LLM_SMALL_MODEL: "pi-small",
      LLM_SMALL_API_KEY: "pi-key",
      LLM_BIG_BASE_URL: "http://gpu.local:1234/v1",
      LLM_BIG_MODEL: "gpu-big",
      LLM_CREATIVE_BASE_URL: "https://nim.example/v1",
      LLM_CREATIVE_MODEL: "nim-creative",
      LLM_CREATIVE_API_KEY: "",
      LLM_CREATIVE_TIMEOUT_MS: "12345",
    });
    expect(explicit.llm.creative.baseUrl).toBe("https://nim.example/v1");
    expect(explicit.llm.creative.model).toBe("nim-creative");
    expect(explicit.llm.creative.timeoutMs).toBe(12345);
    expect(explicit.llm.creative.configured).toBe(true);
    // Een expliciet andere creative-host erft nooit de Pi-sleutel.
    expect(explicit.llm.creative.apiKey).toBe("");
    expect(llmFallbackTiers(explicit, "creative")).toEqual(["big", "small"]);
    expect(llmFallbackTiers(explicit, "small")).toEqual([]);
  });

  it("stuurt creative-calls naar het eigen endpoint met eigen model, sleutel en json-mode", async () => {
    const config = makeConfig({
      LLM_ENABLED: "true",
      LLM_SMALL_BASE_URL: "http://pi.local:11434/v1",
      LLM_SMALL_MODEL: "pi-small",
      LLM_BIG_BASE_URL: "http://gpu.local:1234/v1",
      LLM_BIG_MODEL: "gpu-big",
      LLM_CREATIVE_BASE_URL: "https://nim.example/v1",
      LLM_CREATIVE_MODEL: "nim-creative",
      LLM_CREATIVE_API_KEY: "nim-secret",
      LLM_CREATIVE_TIMEOUT_MS: "4321",
    });
    let url = "";
    let init: RequestInit | undefined;
    const fetchImpl = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
      url = String(input);
      init = options;
      return completion("{}", "nim-creative");
    });
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.chat({ tier: "creative", messages: [{ role: "user", content: "x" }] });

    expect(url).toBe("https://nim.example/v1/chat/completions");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer nim-secret");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body.model).toBe("nim-creative");
    expect(body.response_format).toEqual({ type: "json_object" });
    const status = client.getStatus();
    expect(status.creative_model).toBe("nim-creative");
    expect(status.creative_endpoint_host).toBe("nim.example");
    expect(status.creative_configured).toBe(true);
    expect(status.creative_timeout_ms).toBe(4321);
    expect(JSON.stringify(status)).not.toContain("nim-secret");
  });

  it("laat response_format weg als LLM_JSON_MODE=false", async () => {
    const config = makeConfig({ LLM_ENABLED: "true", LLM_JSON_MODE: "false" });
    let body: Record<string, unknown> = {};
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return completion("OK");
    });
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.chat({ tier: "small", messages: [{ role: "user", content: "x" }] });
    expect(body.response_format).toBeUndefined();
    expect(client.getStatus().creative_configured).toBe(false);
  });

  it("stuurt reasoning_effort alleen mee als LLM_REASONING_EFFORT is ingesteld", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return completion("OK");
    });
    const without = new LlmClient(makeConfig({ LLM_ENABLED: "true", LLM_REASONING_EFFORT: "" }), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await without.chat({ tier: "small", messages: [{ role: "user", content: "x" }] });
    expect(bodies[0].reasoning_effort).toBeUndefined();

    const withNone = new LlmClient(makeConfig({ LLM_ENABLED: "true", LLM_REASONING_EFFORT: "none" }), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await withNone.chat({ tier: "small", messages: [{ role: "user", content: "x" }] });
    expect(bodies[1].reasoning_effort).toBe("none");
  });

  it("houdt de circuit breaker per tier geïsoleerd: dode creative host blokkeert de Pi niet", async () => {
    const config = makeConfig({
      LLM_ENABLED: "true",
      LLM_FAILURE_THRESHOLD: "2",
      LLM_CIRCUIT_COOLDOWN_MS: "1000",
      LLM_SMALL_BASE_URL: "http://pi.local:11434/v1",
      LLM_SMALL_MODEL: "pi-small",
      LLM_BIG_BASE_URL: "http://gpu.local:1234/v1",
      LLM_BIG_MODEL: "gpu-big",
      LLM_CREATIVE_BASE_URL: "https://nim.example/v1",
      LLM_CREATIVE_MODEL: "nim-creative",
    });
    let now = 1_000_000;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes("nim.example")) throw new Error("connect ECONNREFUSED");
      return completion("ok", "pi-model");
    });
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch, nowMs: () => now });

    await expect(client.chat({ tier: "creative", messages: [{ role: "user", content: "1" }] })).rejects.toMatchObject({ kind: "network" });
    await expect(client.chat({ tier: "creative", messages: [{ role: "user", content: "2" }] })).rejects.toMatchObject({ kind: "network" });
    expect(client.getStatus().creative_circuit_open).toBe(true);
    expect(client.getStatus().circuit_open).toBe(false);
    await expect(client.chat({ tier: "creative", messages: [{ role: "user", content: "3" }] })).rejects.toMatchObject({
      kind: "circuit_open",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const ok = await client.chat({ tier: "small", messages: [{ role: "user", content: "4" }] });
    expect(ok.content).toBe("ok");
    expect(client.getStatus().circuit_open).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});

describe("callStructured fallback en creative beslissingen", () => {
  it("valt bij een netwerkfout van creative terug op small, maar niet na een time-out", async () => {
    const schema = z.object({ ok: z.boolean() });
    const status = {
      enabled: true,
      endpoint_host: "gpu.local:1234",
      small_model: "test-small",
      big_model: "gpu-big",
      creative_model: "nim-creative",
      timeout_ms: 500,
      circuit_open: false,
      last_latency_ms: null,
      last_success_at: null,
    };

    const fallbackLlm = Object.assign(new FakeLlm((request) => {
      if (request.tier === "creative") throw new LlmError("LLM niet bereikbaar: ECONNREFUSED", "network");
      return chatResult(JSON.stringify({ ok: true }), { model: "test-small" });
    }), { status });
    const result = await callStructured(fallbackLlm, {
      tier: "creative",
      fallbackTiers: ["small"],
      messages: [{ role: "user", content: "x" }],
      schema,
      maxTokens: 20,
      temperature: 0.2,
    });
    expect(result.value).toEqual({ ok: true });
    expect(fallbackLlm.calls.map((c) => c.tier)).toEqual(["creative", "small"]);
    expect(result.attempts.map((a) => [a.tier, a.outcome, a.model_name])).toEqual([
      ["creative", "network_error", "nim-creative"],
      ["small", "valid", "test-small"],
    ]);

    const timeoutLlm = Object.assign(new FakeLlm((request) => {
      if (request.tier === "creative") throw new LlmError("LLM time-out na 500 ms", "timeout");
      return chatResult(JSON.stringify({ ok: true }));
    }), { status });
    await expect(
      callStructured(timeoutLlm, {
        tier: "creative",
        fallbackTiers: ["small"],
        messages: [{ role: "user", content: "x" }],
        schema,
        maxTokens: 20,
        temperature: 0.2,
      }),
    ).rejects.toBeInstanceOf(StructuredCallError);
    expect(timeoutLlm.calls.map((c) => c.tier)).toEqual(["creative"]);
  });

  it("kiest creative voor een maakverzoek bij de Shrine en valt bij falen terug op small of autopilot", async () => {
    const env = {
      LLM_SMALL_BASE_URL: "http://pi.local:11434/v1",
      LLM_SMALL_MODEL: "test-small",
      LLM_BIG_BASE_URL: "",
      LLM_BIG_MODEL: "",
      LLM_CREATIVE_BASE_URL: "https://nim.example/v1",
      LLM_CREATIVE_MODEL: "nim-creative",
    };
    const run = async (handler: ConstructorParameters<typeof FakeLlm>[0]) => {
      const config = makeConfig(env);
      const store = makeStore(config);
      const engine = new FakeEngine(config);
      const llm = new FakeLlm(handler);
      const worker = new DecisionWorker({ config, store, engine, llmClient: llm, nowMs: () => 1_700_000_000_000 });
      workers.push(worker);
      worker.start();
      worker.requestDecision("offering");
      await waitFor(() => engine.applyDecisionCalls.length + engine.applyFallbackCalls.length === 1, 2000, "beslissing");
      await waitFor(() => !worker.isBusy());
      return { engine, store, llm };
    };

    const creative = await run(() => chatResult(JSON.stringify(makeDecision()), { model: "nim-creative" }));
    expect(creative.llm.calls.map((c) => c.tier)).toEqual(["creative"]);
    expect(creative.engine.applyDecisionCalls[0]?.meta).toMatchObject({ source: "small_model", model_name: "nim-creative" });
    expect(creative.store.llmCalls).toHaveLength(1);
    expect(creative.store.llmCalls[0]).toMatchObject({ tier: "big", model_name: "nim-creative", outcome: "accepted", ok: 1 });

    const fallback = await run((request) => {
      if (request.tier === "creative") throw new LlmError("LLM niet bereikbaar: ECONNREFUSED", "network");
      return chatResult(JSON.stringify(makeDecision()), { model: "test-small" });
    });
    expect(fallback.llm.calls.map((c) => c.tier)).toEqual(["creative", "small"]);
    expect(fallback.engine.applyDecisionCalls[0]?.meta).toMatchObject({ source: "small_model", model_name: "test-small" });
    expect(fallback.store.llmCalls.map((c) => [c.tier, c.outcome])).toEqual([
      ["big", "network_error"],
      ["small", "accepted"],
    ]);

    const failed = await run(() => {
      throw new LlmError("LLM niet bereikbaar: ECONNREFUSED", "network", { latencyMs: 12 });
    });
    expect(failed.llm.calls.map((c) => c.tier)).toEqual(["creative", "small"]);
    expect(failed.engine.applyDecisionCalls).toHaveLength(0);
    expect(failed.engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
    expect(failed.store.llmCalls.map((c) => c.outcome)).toEqual(["network_error", "network_error"]);
  });

  it("gebruikt creative ook voor slaapconsolidatie als die tier expliciet is ingesteld", async () => {
    const config = makeConfig({
      LLM_ENABLED: "true",
      LLM_BIG_BASE_URL: "http://gpu.local:1234/v1",
      LLM_BIG_MODEL: "gpu-big",
      LLM_CREATIVE_BASE_URL: "https://nim.example/v1",
      LLM_CREATIVE_MODEL: "nim-creative",
    });
    const store = makeStore(config);
    const llm = new FakeLlm(() =>
      chatResult(
        JSON.stringify({
          diary_entry: "Day 3. I sat by the pond and thought about the notes at the altar. Tomorrow I will look around quietly again.",
          new_memories: [{ partition: "discovery", text: "The water at the pond brought calm.", strength: 0.7 }],
          belief_updates: [{ text: "Silence helps me think.", confidence: 0.6, evidence_delta: 1 }],
          sheet_proposal: null,
          compass_update: "Why do I return to the water?",
        }),
        { model: "nim-creative" },
      ),
    );
    const consolidator = new SleepConsolidator({
      config,
      store,
      llm,
      promptBuilder: new PromptBuilder(config, store),
      memoryManager: new MemoryManager(store, config.character.evolution_rules.max_long_term_memories),
      sheetManager: new CharacterSheetManager(store, config.character.evolution_rules),
      interestManager: new InterestManager(store),
    });
    const result = await consolidator.consolidate(3);
    expect(result.source).toBe("big_model");
    expect(llm.calls.map((c) => c.tier)).toEqual(["creative"]);
    expect(store.llmCalls[0]).toMatchObject({ tier: "big", model_name: "nim-creative", outcome: "consolidated", ok: 1 });
  });

  it("prompt bevat creative hints, recente creaties en interesses binnen het 2200-tokenbudget", () => {
    const config = makeConfig();
    const store = makeStore(config);
    store.insertArtifact({ kind: "drawing", title: "Sketch: the moon above the pond", content: "{}", world_day: 2 });
    store.upsertInterest({ topic: "drawing", stage: "hobby", momentum: 0.6, last_touched_day: 3, history_json: "[]" });
    const builder = new PromptBuilder(config, store);
    const messages = builder.buildDecisionMessages({
      ...new FakeEngine(config).getDecisionContext("startup"),
    });
    const system = messages[0]?.content ?? "";
    const user = messages[1]?.content ?? "";
    expect(system).toContain("maker_request");
    expect(system).toContain("Latent sparks");
    expect(user).toContain("recent_creations");
    expect(user).toContain("active_obsessions");
    expect(user).toContain("drawing");
    expect(user).toContain("cartography");
    expect(builder.estimateTokens(messages)).toBeLessThan(2200);
  });
});
