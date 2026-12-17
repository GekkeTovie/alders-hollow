import { describe, expect, it, vi } from "vitest";
import { LlmClient, LlmError } from "../src/brain/LlmClient";
import { makeConfig } from "./helpers/brainTestUtils";

function completion(content: string, usage = { prompt_tokens: 11, completion_tokens: 7 }, model = "llama-pi") {
  return new Response(
    JSON.stringify({ model, choices: [{ message: { role: "assistant", content } }], usage }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("LlmClient", () => {
  it("roept het OpenAI-compatibele endpoint aan met model, tokens en auth-header", async () => {
    const config = makeConfig({
      LLM_ENABLED: "true",
      LLM_SMALL_API_KEY: "geheime-sleutel",
      LLM_SMALL_MODEL: "qwen-pi",
    });
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedInit = init;
      return completion("OK");
    });
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });

    const result = await client.chat({
      tier: "small",
      messages: [{ role: "user", content: "Hallo" }],
      maxTokens: 123,
      temperature: 0.2,
    });

    expect(capturedUrl).toBe("http://127.0.0.1:11434/v1/chat/completions");
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer geheime-sleutel");
    expect(headers["content-type"]).toBe("application/json");
    const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
    expect(body.model).toBe("qwen-pi");
    expect(body.max_tokens).toBe(123);
    expect(body.temperature).toBe(0.2);
    expect(body.stream).toBe(false);
    expect(result.content).toBe("OK");
    expect(result.model).toBe("llama-pi");
    expect(result.promptTokens).toBe(11);
    expect(result.completionTokens).toBe(7);
    const status = client.getStatus();
    expect(status.enabled).toBe(true);
    expect(status.endpoint_host).toBe("127.0.0.1:11434");
    expect(status.small_model).toBe("qwen-pi");
    expect(status.last_latency_ms).not.toBeNull();
    expect(status.last_success_at).not.toBeNull();
    expect(JSON.stringify(status)).not.toContain("geheime-sleutel");
  });

  it("gebruikt het aparte big-endpoint voor zware taken", async () => {
    const config = makeConfig({
      LLM_ENABLED: "true",
      LLM_SMALL_MODEL: "klein",
      LLM_BIG_BASE_URL: "http://zwaar.local:9000/v1",
      LLM_BIG_MODEL: "groot",
    });
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      urls.push(String(url));
      return completion("{}", { prompt_tokens: 1, completion_tokens: 1 }, "groot-model");
    });
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.chat({ tier: "big", messages: [{ role: "user", content: "x" }] });
    expect(urls[0]).toBe("http://zwaar.local:9000/v1/chat/completions");
    expect(client.getStatus().big_model).toBe("groot");
  });

  it("time-out via AbortController geeft LlmError(kind=timeout)", async () => {
    const config = makeConfig({ LLM_ENABLED: "true", LLM_SMALL_TIMEOUT_MS: "30" });
    const fetchImpl = vi.fn((_: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) reject(new Error("aborted"));
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    });
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(client.chat({ tier: "small", messages: [{ role: "user", content: "traag" }] })).rejects.toMatchObject({
      name: "LlmError",
      kind: "timeout",
    });
    expect(client.getStatus().circuit_open).toBe(false);
  });

  it("opent de circuit breaker na herhaalde fouten en herstelt na de cooldown", async () => {
    const config = makeConfig({
      LLM_ENABLED: "true",
      LLM_FAILURE_THRESHOLD: "2",
      LLM_CIRCUIT_COOLDOWN_MS: "1000",
    });
    let now = 1_000_000;
    let shouldFail = true;
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      if (shouldFail) throw new Error("connect ECONNREFUSED");
      return completion("weer online");
    });
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch, nowMs: () => now });

    await expect(client.chat({ tier: "small", messages: [{ role: "user", content: "1" }] })).rejects.toMatchObject({ kind: "network" });
    expect(client.getStatus().circuit_open).toBe(false);
    await expect(client.chat({ tier: "small", messages: [{ role: "user", content: "2" }] })).rejects.toMatchObject({ kind: "network" });
    expect(client.getStatus().circuit_open).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    await expect(client.chat({ tier: "small", messages: [{ role: "user", content: "3" }] })).rejects.toMatchObject({
      kind: "circuit_open",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    now += 1001;
    shouldFail = false;
    const result = await client.chat({ tier: "small", messages: [{ role: "user", content: "4" }] });
    expect(result.content).toBe("weer online");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(client.getStatus().circuit_open).toBe(false);
  });

  it("doet geen netwerkcall als LLM_ENABLED=false", async () => {
    const config = makeConfig({ LLM_ENABLED: "false" });
    const fetchImpl = vi.fn();
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(client.chat({ tier: "small", messages: [{ role: "user", content: "x" }] })).rejects.toMatchObject({
      kind: "disabled",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("geeft bij HTTP-fouten status en veilige melding zonder sleutel", async () => {
    const config = makeConfig({ LLM_ENABLED: "true", LLM_SMALL_API_KEY: "super-geheim-123" });
    const fetchImpl = vi.fn(async () => new Response("upstream overbelast", { status: 503 }));
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });
    try {
      await client.chat({ tier: "small", messages: [{ role: "user", content: "x" }] });
      throw new Error("had moeten falen");
    } catch (error) {
      expect(error).toBeInstanceOf(LlmError);
      const llmError = error as LlmError;
      expect(llmError.kind).toBe("http");
      expect(llmError.status).toBe(503);
      expect(llmError.message).toContain("503");
      expect(llmError.message).not.toContain("super-geheim-123");
    }
  });

  it("healthCheck geeft ok en latency bij een geldige response", async () => {
    const config = makeConfig({ LLM_ENABLED: "true" });
    const fetchImpl = vi.fn(async () => completion("OK"));
    const client = new LlmClient(config, { fetchImpl: fetchImpl as unknown as typeof fetch });
    const health = await client.healthCheck(200);
    expect(health.ok).toBe(true);
    expect(health.model).toBe("llama-pi");
    expect(health.latencyMs).not.toBeNull();
  });
});
