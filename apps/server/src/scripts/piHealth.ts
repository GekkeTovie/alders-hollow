import { endpointHost, loadConfig } from "../config";

interface ProbeResult {
  ok: boolean;
  status?: number;
  latencyMs: number;
  bodyText?: string;
  json?: unknown;
  error?: string;
}

function sanitizeError(error: unknown, secret: string): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (current instanceof Error) {
      parts.push(current.message);
      const cause = (current as Error & { cause?: unknown }).cause;
      if (cause && typeof cause === "object" && "code" in cause) {
        parts.push(String((cause as { code?: unknown }).code));
      }
      current = cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  let text = parts.filter(Boolean).join(": ") || "onbekende fout";
  if (secret) text = text.split(secret).join("***");
  return text;
}

function redactUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.username = "";
    u.password = "";
    u.search = "";
    u.hash = "";
    return u.toString().replace(/\/+$/, "");
  } catch {
    return raw;
  }
}

async function probe(url: string, init: RequestInit, timeoutMs: number, secret: string): Promise<ProbeResult> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const bodyText = await res.text();
    const latencyMs = Math.round(performance.now() - started);
    let json: unknown;
    try {
      json = JSON.parse(bodyText);
    } catch {
      json = undefined;
    }
    return { ok: res.ok, status: res.status, latencyMs, bodyText, json };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      latencyMs,
      error: aborted ? `time-out na ${timeoutMs} ms` : sanitizeError(error, secret),
    };
  } finally {
    clearTimeout(timer);
  }
}

function modelList(json: unknown): string[] {
  if (typeof json !== "object" || json === null) return [];
  const data = (json as { data?: unknown; models?: unknown }).data ?? (json as { models?: unknown }).models;
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => {
      if (typeof item === "string") return item;
      if (typeof item === "object" && item !== null) {
        const obj = item as { id?: unknown; name?: unknown };
        return typeof obj.id === "string" ? obj.id : typeof obj.name === "string" ? obj.name : null;
      }
      return null;
    })
    .filter((x): x is string => Boolean(x));
}

async function main(): Promise<void> {
  const config = loadConfig();
  const creative = process.argv.includes("--creative");
  const big = process.argv.includes("--big");
  const endpoint = creative ? config.llm.creative : big ? config.llm.big : config.llm.small;
  const tier = creative ? "creative" : big ? "big" : "small";
  const secret = endpoint.apiKey;
  const timeoutMs = Number(process.env.PI_HEALTH_TIMEOUT_MS) > 0 ? Number(process.env.PI_HEALTH_TIMEOUT_MS) : endpoint.timeoutMs;
  const headers: Record<string, string> = { Accept: "application/json", "Content-Type": "application/json" };
  if (secret) headers.Authorization = `Bearer ${secret}`;

  console.log("== Alder's Hollow - LLM healthcheck ==");
  console.log(`tier: ${tier}`);
  console.log(`endpoint: ${endpointHost(endpoint.baseUrl)} (${redactUrl(endpoint.baseUrl)})`);
  console.log(`model: ${endpoint.model}`);
  console.log(`time-out: ${timeoutMs} ms`);

  const models = await probe(`${endpoint.baseUrl}/models`, { method: "GET", headers }, Math.min(timeoutMs, 15_000), secret);
  if (models.ok) {
    const names = modelList(models.json);
    console.log(`GET /models: OK (${models.latencyMs} ms)${names.length > 0 ? ` - ${names.length} model(len): ${names.join(", ")}` : ""}`);
  } else {
    console.log(`GET /models: FAIL (${models.latencyMs} ms) - ${models.error ?? `HTTP ${models.status}: ${(models.bodyText ?? "").slice(0, 180)}`}`);
  }

  try {
    const origin = new URL(endpoint.baseUrl).origin;
    const tags = await probe(`${origin}/api/tags`, { method: "GET", headers: { Accept: "application/json" } }, Math.min(timeoutMs, 5000), secret);
    if (tags.ok) {
      const names = modelList(tags.json);
      console.log(`Ollama /api/tags: OK (${tags.latencyMs} ms) - ${names.length > 0 ? names.join(", ") : "geen modellen gevonden"}`);
    } else {
      console.log(`Ollama /api/tags: niet beschikbaar (${tags.error ?? `HTTP ${tags.status}`})`);
    }
  } catch {
    // geen Ollama-origin (bijv. externe OpenAI-compatibele API)
  }

  const chat = await probe(
    `${endpoint.baseUrl}/chat/completions`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: endpoint.model,
        messages: [
          { role: "system", content: "Je bent een korte healthcheck. Antwoord alleen met het gevraagde woord." },
          { role: "user", content: "Antwoord met exact: OK" },
        ],
        max_tokens: 8,
        temperature: 0,
        stream: false,
      }),
    },
    timeoutMs,
    secret,
  );

  let content = "";
  let promptTokens: number | null = null;
  let completionTokens: number | null = null;
  if (chat.ok && typeof chat.json === "object" && chat.json !== null) {
    const obj = chat.json as {
      choices?: Array<{ message?: { content?: unknown } }>;
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
    };
    const value = obj.choices?.[0]?.message?.content;
    if (typeof value === "string") content = value.trim();
    if (typeof obj.usage?.prompt_tokens === "number") promptTokens = obj.usage.prompt_tokens;
    if (typeof obj.usage?.completion_tokens === "number") completionTokens = obj.usage.completion_tokens;
  }

  if (chat.ok) {
    console.log(
      `chat completion: OK (${chat.latencyMs} ms) - antwoord="${content.slice(0, 60)}"` +
        (promptTokens !== null || completionTokens !== null ? ` tokens=${promptTokens ?? "?"}/${completionTokens ?? "?"}` : ""),
    );
    console.log("resultaat: OK");
  } else {
    console.log(`chat completion: FAIL (${chat.latencyMs} ms) - ${chat.error ?? `HTTP ${chat.status}: ${(chat.bodyText ?? "").slice(0, 220)}`}`);
    console.log("resultaat: FAIL - de simulatie gebruikt deterministische fallback tot het endpoint bereikbaar is.");
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error("healthcheck mislukt:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
