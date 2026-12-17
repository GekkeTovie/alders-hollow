import http from "node:http";
import type { AddressInfo } from "node:net";

export interface MockOpenAiRequest {
  body: {
    model?: string;
    messages?: { role: string; content: string }[];
    max_tokens?: number;
    temperature?: number;
  };
  messages: { role: string; content: string }[];
  index: number;
}

export interface MockOpenAi {
  baseUrl: string;
  requests: MockOpenAiRequest[];
  maxActive: () => number;
  close: () => Promise<void>;
}

export type MockOpenAiHandler = (request: MockOpenAiRequest) => Promise<string> | string;

/** Kleine lokale OpenAI-compatibele server voor integratietests (geen netwerk naar buiten). */
export async function startMockOpenAi(handler: MockOpenAiHandler): Promise<MockOpenAi> {
  const requests: MockOpenAiRequest[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let active = 0;
  let peak = 0;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on("end", () => {
      void (async () => {
        let body: MockOpenAiRequest["body"] = {};
        try {
          const raw = Buffer.concat(chunks).toString("utf8");
          body = raw ? (JSON.parse(raw) as MockOpenAiRequest["body"]) : {};
        } catch {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "ongeldige json" }));
          return;
        }
        const messages = Array.isArray(body.messages) ? body.messages : [];
        const index = requests.length;
        const record: MockOpenAiRequest = { body, messages, index };
        requests.push(record);
        active += 1;
        peak = Math.max(peak, active);
        try {
          const content = await handler(record);
          if (res.writableEnded || res.destroyed) return;
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: `chatcmpl-mock-${index}`,
              object: "chat.completion",
              created: Math.floor(Date.now() / 1000),
              model: body.model || "mock-small",
              choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
              usage: { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 },
            }),
          );
        } catch (error) {
          if (!res.writableEnded && !res.destroyed) {
            res.writeHead(500, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: error instanceof Error ? error.message : "mock-fout" }));
          }
        } finally {
          active -= 1;
        }
      })();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    maxActive: () => peak,
    close: async () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
