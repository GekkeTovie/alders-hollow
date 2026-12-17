import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Decision } from "@alders-hollow/shared";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { findProjectRoot, loadConfig, type AppConfig } from "../src/config";
import type { TriggerReason } from "../src/contracts";
import { AppDatabase } from "../src/db/Database";
import { FakeEngine, waitFor } from "./helpers/brainTestUtils";
import { delay, startMockOpenAi, type MockOpenAi } from "./helpers/mockOpenAi";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function validDecision(moves?: Decision["moves"]): string {
  const decision = {
    feeling_words: "calm and awake",
    thought: "I look toward the pond first.",
    moves: moves ?? [
      {
        action: "walk_to_room",
        target: "roost",
        params: { room_id: "roost" },
        why: "My own questions are still open.",
        speech: null,
      },
      {
        action: "sketch_atelier",
        target: "atelier",
        params: { motif: "still night" },
        why: "I want to draw the quiet.",
        speech: "The night is still.",
      },
    ],
  };
  return JSON.stringify(decision);
}

async function setupWorker(mock: MockOpenAi, extraEnv: Record<string, string> = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-fallback-test-"));
  const config: AppConfig = loadConfig({
    rootDir: findProjectRoot(process.cwd()),
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "fallback.db"),
      LLM_ENABLED: "true",
      LLM_SMALL_BASE_URL: `${mock.baseUrl}/v1`,
      LLM_SMALL_MODEL: "mock-small",
      LLM_BIG_BASE_URL: `${mock.baseUrl}/v1`,
      LLM_BIG_MODEL: "mock-big",
      LLM_SMALL_TIMEOUT_MS: "120",
      LLM_BIG_TIMEOUT_MS: "150",
      MIN_DECISION_INTERVAL_MS: "0",
      LLM_FAILURE_THRESHOLD: "10",
      LLM_CIRCUIT_COOLDOWN_MS: "1000",
      LOG_LEVEL: "silent",
      ...extraEnv,
    },
  });
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new FakeEngine(config);
  const worker = new DecisionWorker({ config, store, engine });
  worker.start();
  const cleanup = async (): Promise<void> => {
    worker.stop();
    store.close();
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };
  return { tmpDir, config, store, engine, worker, cleanup };
}

describe("DecisionWorker met echte HTTP-LLM-client", () => {
  it("valt bij een echte time-out direct terug op deterministische fallback", async () => {
    const mock = await startMockOpenAi(async () => {
      await delay(600);
      return validDecision();
    });
    const harness = await setupWorker(mock, { LLM_SMALL_TIMEOUT_MS: "100" });
    cleanups.push(harness.cleanup);
    try {
      harness.worker.requestDecision("startup");
      await waitFor(() => harness.engine.applyFallbackCalls.length === 1, 2500, "timeout-fallback");
      await waitFor(() => !harness.worker.isBusy(), 1500, "worker klaar");

      expect(mock.requests.length).toBe(1);
      expect(harness.engine.applyDecisionCalls.length).toBe(0);
      expect(harness.engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
      expect(harness.engine.applyFallbackCalls[0]?.meta?.note ?? "").toMatch(/time-out|timeout/i);

      const calls = harness.store.listLlmCallsSince("2000-01-01T00:00:00.000Z");
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ tier: "small", model_name: "mock-small", ok: 0, outcome: "timeout" });
      expect(calls[0]!.latency_ms).toBeGreaterThanOrEqual(50);
    } finally {
      harness.worker.stop();
    }
  });

  it("herstelt met precies één repair-retry via de echte HTTP-mock", async () => {
    const mock = await startMockOpenAi(({ index }) => (index === 0 ? "Dit is geen JSON." : validDecision()));
    const harness = await setupWorker(mock, { LLM_SMALL_TIMEOUT_MS: "600" });
    cleanups.push(harness.cleanup);
    try {
      harness.worker.requestDecision("startup");
      await waitFor(() => harness.engine.applyDecisionCalls.length === 1, 2500, "herstelde beslissing");
      await waitFor(() => !harness.worker.isBusy(), 1500, "worker klaar");

      expect(mock.requests.length).toBe(2);
      const repairMessages = mock.requests[1]!.messages;
      expect(repairMessages[repairMessages.length - 1]?.content).toContain("invalid");
      expect(repairMessages[repairMessages.length - 1]?.content).toContain("English");
      expect(repairMessages[repairMessages.length - 1]?.content).toContain("valid JSON only");
      expect(repairMessages[repairMessages.length - 2]).toMatchObject({ role: "assistant", content: "Dit is geen JSON." });

      expect(harness.engine.applyFallbackCalls.length).toBe(0);
      expect(harness.engine.applyDecisionCalls[0]?.decision?.moves).toHaveLength(2);
      expect(harness.engine.applyDecisionCalls[0]?.meta).toMatchObject({
        source: "small_model",
        model_name: "mock-small",
        prompt_tokens: 123,
        completion_tokens: 45,
        trigger: "startup",
      });
      const calls = harness.store
        .listLlmCallsSince("2000-01-01T00:00:00.000Z")
        .slice()
        .sort((a, b) => a.id - b.id);
      expect(calls.map((c) => c.outcome)).toEqual(["invalid_output", "accepted"]);
      expect(calls.map((c) => c.ok)).toEqual([0, 1]);
    } finally {
      harness.worker.stop();
    }
  });

  it("valt na twee ongeldige HTTP-antwoorden terug zonder derde poging", async () => {
    const mock = await startMockOpenAi(() => "geen geldige json");
    const harness = await setupWorker(mock, { LLM_SMALL_TIMEOUT_MS: "600" });
    cleanups.push(harness.cleanup);
    try {
      harness.worker.requestDecision("startup");
      await waitFor(() => harness.engine.applyFallbackCalls.length === 1, 2500, "repair-fallback");
      await waitFor(() => !harness.worker.isBusy(), 1500, "worker klaar");

      expect(mock.requests.length).toBe(2);
      expect(harness.engine.applyDecisionCalls.length).toBe(0);
      expect(harness.engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
      expect(harness.engine.applyFallbackCalls[0]?.meta?.note).toContain("repair_failed");
      const calls = harness.store
        .listLlmCallsSince("2000-01-01T00:00:00.000Z")
        .slice()
        .sort((a, b) => a.id - b.id);
      expect(calls.map((c) => c.outcome)).toEqual(["invalid_output", "repair_failed"]);
    } finally {
      harness.worker.stop();
    }
  });

  it("houdt via echte HTTP max 1 call tegelijk en laat offering een wachtende routine verdringen", async () => {
    const mock = await startMockOpenAi(async () => {
      await delay(70);
      return validDecision();
    });
    const harness = await setupWorker(mock, { LLM_SMALL_TIMEOUT_MS: "1000" });
    cleanups.push(harness.cleanup);
    try {
      harness.worker.requestDecision("startup");
      await waitFor(() => mock.requests.length === 1, 1500, "eerste HTTP-call");

      harness.worker.requestDecision("action_complete");
      harness.worker.requestDecision("offering");
      expect(harness.worker.queueLength()).toBe(1);

      await waitFor(() => harness.engine.applyDecisionCalls.length === 2, 2500, "twee beslissingen");
      await waitFor(() => !harness.worker.isBusy(), 1500, "worker klaar");

      expect(mock.maxActive()).toBe(1);
      expect(mock.requests.length).toBe(2);
      expect(harness.engine.contexts[0]?.trigger).toBe("startup");
      expect(harness.engine.contexts[harness.engine.contexts.length - 1]?.trigger).toBe("offering");
      expect(harness.engine.applyFallbackCalls.length).toBe(0);
    } finally {
      harness.worker.stop();
    }
  });
});
