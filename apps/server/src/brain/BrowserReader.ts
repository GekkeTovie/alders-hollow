import WebSocket from "ws";
import type { FetchedPage } from "./LearningBrowserEngine";

interface CdpResponse {
  id?: number;
  method?: string;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
  sessionId?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Minimal read-only Chrome DevTools Protocol reader for Obscura.
 * It opens one page, reads title and visible text, and never clicks, types, submits
 * forms, logs in or runs page-provided scripts as commands.
 */
export async function fetchPageViaCdp(
  cdpUrl: string,
  url: string,
  options: { timeoutMs?: number; pollMs?: number } = {},
): Promise<FetchedPage> {
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 15000);
  const pollMs = Math.max(100, options.pollMs ?? 250);
  const base = cdpUrl.replace(/\/+$/, "");
  let version: { webSocketDebuggerUrl?: string };
  try {
    const response = await fetch(`${base}/json/version`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    version = (await response.json()) as { webSocketDebuggerUrl?: string };
  } catch (error) {
    throw new Error(`Obscura CDP is not reachable at ${base}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const wsUrl = version.webSocketDebuggerUrl;
  if (!wsUrl) throw new Error("Obscura did not return a browser WebSocket URL.");

  const ws = new WebSocket(wsUrl);
  const pending = new Map<number, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>();
  let nextId = 0;
  ws.on("message", (raw) => {
    let message: CdpResponse;
    try {
      message = JSON.parse(String(raw)) as CdpResponse;
    } catch {
      return;
    }
    if (typeof message.id !== "number") return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message || "CDP error"));
    else waiter.resolve(message.result ?? {});
  });
  const opened = new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", (error) => reject(error instanceof Error ? error : new Error(String(error))));
  });
  await Promise.race([
    opened,
    sleep(timeoutMs).then(() => {
      throw new Error("Timed out connecting to Obscura CDP.");
    }),
  ]);

  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> => {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} timed out.`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      const payload: Record<string, unknown> = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      ws.send(JSON.stringify(payload));
    });
  };

  let targetId: string | null = null;
  let sessionId: string | undefined;
  try {
    const created = await send("Target.createTarget", { url: "about:blank" });
    targetId = typeof created.targetId === "string" ? created.targetId : null;
    if (!targetId) throw new Error("Obscura did not create a page target.");
    const attached = await send("Target.attachToTarget", { targetId, flatten: true });
    sessionId = typeof attached.sessionId === "string" ? attached.sessionId : undefined;
    if (!sessionId) throw new Error("Could not attach to the Obscura page target.");
    await send("Page.enable", {}, sessionId);
    await send("Runtime.enable", {}, sessionId);
    await send("Page.navigate", { url }, sessionId);

    const readExpression = `JSON.stringify({
      title: document.title || "",
      url: location.href || "",
      ready: document.readyState || "",
      text: document.body && typeof document.body.innerText === "string" ? document.body.innerText : ""
    })`;
    let page: { title?: string; url?: string; ready?: string; text?: string } = {};
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await sleep(pollMs);
      try {
        const evaluated = await send("Runtime.evaluate", { expression: readExpression, returnByValue: true }, sessionId);
        const result = evaluated.result as { value?: unknown } | undefined;
        if (typeof result?.value !== "string") continue;
        page = JSON.parse(result.value) as { title?: string; url?: string; ready?: string; text?: string };
        if (page.ready === "complete" && (page.text ?? "").trim().length > 0) break;
        if (page.ready === "complete" && page.url && !page.url.startsWith("about:")) break;
      } catch {
        // Page may still be loading; try again until the deadline.
      }
    }
    if (!page.url || page.url.startsWith("about:")) throw new Error("Obscura did not navigate to the page.");
    const now = new Date().toISOString();
    return {
      url: page.url,
      title: page.title ?? "",
      text: page.text ?? "",
      fetched_at: now,
    };
  } finally {
    if (targetId) {
      try {
        await send("Target.closeTarget", { targetId });
      } catch {
        // Closing best effort.
      }
    }
    ws.close();
  }
}
