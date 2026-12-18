import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { EnglishDecisionV21Schema } from "../src/brain/validation";
import type { KnowledgeHit, KnowledgeKind } from "../src/contracts";
import { DecisionSchema, type CharacterCoreWithExtensions } from "@alders-hollow/shared";
import { chatResult, FakeEngine, FakeLlm, makeContext, makeStore, waitFor } from "./helpers/brainTestUtils";

const configDir = fs.existsSync(path.resolve(process.cwd(), "config", "interest-library.json"))
  ? path.resolve(process.cwd(), "config")
  : path.resolve(process.cwd(), "apps", "server", "config");
const ROOT_DIR = path.resolve(configDir, "..", "..", "..");

function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    rootDir: ROOT_DIR,
    doNotLoadEnvFile: true,
    env: {
      LLM_ENABLED: "false",
      LLM_SMALL_BASE_URL: "http://127.0.0.1:11434/v1",
      LLM_SMALL_MODEL: "test-small",
      LLM_SMALL_TIMEOUT_MS: "500",
      LLM_BIG_MODEL: "test-big",
      LLM_BIG_TIMEOUT_MS: "500",
      MIN_DECISION_INTERVAL_MS: "0",
      LLM_FAILURE_THRESHOLD: "2",
      LLM_CIRCUIT_COOLDOWN_MS: "1000",
      ...overrides,
    },
  });
}

const workers: DecisionWorker[] = [];
afterEach(() => {
  for (const worker of workers.splice(0)) worker.stop();
});

function v21Decision(overrides: Record<string, unknown> = {}): unknown {
  return {
    feeling_words: "quietly curious",
    thought: "The night offers something worth following.",
    moves: [
      {
        action: "speak_aloud",
        target: null,
        params: {},
        why: "I want to name what pulls me.",
        speech: "Something new is taking shape.",
      },
    ],
    ...overrides,
  };
}

describe("interest library prompt wiring", () => {
  it("includes compact summaries only, active interest rules and stays under the 2200-token budget", () => {
    const config = testConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const ctx = makeContext(config, {
      interiors: config.town.locations
        .filter((loc) => ["archive", "atelier", "roost", "terminal"].includes(loc.id))
        .map((loc) => ({
          building_id: loc.id === "terminal" ? "terminal" : loc.id,
          location_id: loc.id,
          name_nl: loc.name_nl,
          props: [
            {
              id: `${loc.id}_prop`,
              name_nl: `${loc.name_nl} prop`,
              interactions: [{ action: "browse_shelf", label: "Browse", duration_sec: 30 }],
            },
          ],
        })),
    });
    const messages = builder.buildDecisionMessages(ctx);
    const system = messages[0]?.content ?? "";
    const payload = JSON.parse(messages[1]?.content ?? "{}") as {
      interest_library?: { id: string; summary: string }[];
      active_obsessions?: unknown[];
      reflectie?: { saturated?: boolean };
    };

    expect(builder.estimateTokens(messages)).toBeLessThan(2200);
    expect(system).toContain("## Interests");
    expect(system).toContain("interest_library");
    expect(system).toContain("interest_choice");
    expect(system).toContain("i:<id>");
    expect(system).toContain("i:interest_id");
    const extended = config.character as unknown as CharacterCoreWithExtensions;
    expect(system).toContain(extended.curiosity_engine!.anti_repetition.rule);
    expect(system).toContain("If saturated");
    expect(system).toContain(config.character.character_sheet_locked.quirks[0]!);

    // Summaries only in the first prompt; long details stay behind lookup i:<id>.
    const library = payload.interest_library ?? [];
    expect(library.length).toBeGreaterThan(0);
    expect(library.length).toBeLessThanOrEqual(6);
    for (const item of library) {
      expect(typeof item.id).toBe("string");
      expect(item.summary.length).toBeLessThanOrEqual(70);
      const entry = config.interestLibrary.find((e) => e.id === item.id);
      expect(entry).toBeDefined();
      expect(item.summary).toBe(entry!.summary);
    }
    const libraryText = JSON.stringify(library);
    for (const entry of config.interestLibrary.slice(0, 8)) {
      expect(libraryText).not.toContain(entry.detail);
    }
    expect(JSON.stringify(payload)).not.toContain('"detail"');
  });

  it("suggests different compact library candidates across world days", () => {
    const config = testConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const idsFor = (day: number): string[] => {
      const payload = JSON.parse(
        builder.buildDecisionMessages(makeContext(config, { world_day: day }))[1]?.content ?? "{}",
      ) as { interest_library?: { id: string }[] };
      return (payload.interest_library ?? []).map((item) => item.id);
    };
    expect(idsFor(1).join(",")).not.toBe(idsFor(2).join(","));
  });
});

describe("interest_choice decision schema", () => {
  it("accepts a library id or new English interest and rejects Dutch or oversized values", () => {
    const parsed = EnglishDecisionV21Schema.safeParse(v21Decision({ interest_choice: "mycology" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.interest_choice).toBe("mycology");
    expect(EnglishDecisionV21Schema.safeParse(v21Decision({ interest_choice: "moth migration routes" })).success).toBe(true);
    expect(EnglishDecisionV21Schema.safeParse(v21Decision({ interest_choice: null })).success).toBe(true);
    expect(EnglishDecisionV21Schema.safeParse(v21Decision()).success).toBe(true);

    expect(EnglishDecisionV21Schema.safeParse(v21Decision({ interest_choice: "mijn nachtvlinders" })).success).toBe(false);
    expect(EnglishDecisionV21Schema.safeParse(v21Decision({ interest_choice: "x" })).success).toBe(false);
    expect(EnglishDecisionV21Schema.safeParse(v21Decision({ interest_choice: "a".repeat(61) })).success).toBe(false);

    // Legacy DecisionSchema keeps accepting the field if it is carried through.
    const legacy = DecisionSchema.safeParse({
      feeling_words: "calm and curious",
      thought: "I follow a new thread.",
      moves: [{ action: "speak_aloud", target: null, params: {}, why: "Because.", speech: null }],
      interest_choice: "mycology",
    });
    expect(legacy.success).toBe(true);
  });
});

describe("DecisionWorker interest_choice handling", () => {
  it("records a chosen library interest and one study_interest log after an accepted decision", async () => {
    const config = testConfig({ LLM_ENABLED: "true", LLM_SMALL_MODEL: "mock-small" });
    const store = makeStore(config);
    const engine = new FakeEngine(config);
    let firstPayload: Record<string, unknown> | null = null;
    const llm = new FakeLlm((request) => {
      firstPayload = JSON.parse(request.messages[1]!.content) as Record<string, unknown>;
      return chatResult(JSON.stringify(v21Decision({ interest_choice: "mycology" })));
    });
    const worker = new DecisionWorker({
      config,
      store,
      engine,
      llmClient: llm,
      sleepConsolidator: { consolidate: async () => ({}) },
      nowMs: () => 1_700_000_000_000,
    });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length >= 1, 3000, "decision");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0, 2000, "worker done");

    expect((firstPayload!.interest_library as unknown[]).length).toBeGreaterThan(0);
    const interest = store.getInterests().find((i) => i.topic === "mycology");
    expect(interest).toBeDefined();
    expect(interest!.momentum).toBeGreaterThan(0);
    const entry = config.interestLibrary.find((e) => e.id === "mycology")!;
    expect(entry.locations.length).toBeGreaterThan(0);

    const logs = store.listActionLogs({ limit: 10 }).filter((log) => log.action_type === "study_interest");
    expect(logs).toHaveLength(1);
    expect(logs[0]!.reason_why).toContain("mycology");
    expect(entry.locations).toContain(logs[0]!.target_location);
    expect(JSON.parse(logs[0]!.payload_json ?? "{}")).toMatchObject({
      interest_id: "mycology",
      topic: "mycology",
      source: "library",
    });
    expect(engine.applyFallbackCalls).toHaveLength(0);
  });

  it("records a free-form custom interest without crashing on unknown ids", async () => {
    const config = testConfig({ LLM_ENABLED: "true", LLM_SMALL_MODEL: "mock-small" });
    const store = makeStore(config);
    const engine = new FakeEngine(config);
    const llm = new FakeLlm(() =>
      chatResult(JSON.stringify(v21Decision({ interest_choice: "  Fingerprint   alchemy " }))),
    );
    const worker = new DecisionWorker({
      config,
      store,
      engine,
      llmClient: llm,
      sleepConsolidator: { consolidate: async () => ({}) },
      nowMs: () => 1_700_000_000_000,
    });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length >= 1, 3000, "decision");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0, 2000, "worker done");

    const interest = store.getInterests().find((i) => i.topic === "fingerprint alchemy");
    expect(interest).toBeDefined();
    const log = store.listActionLogs({ limit: 10 }).find((l) => l.action_type === "study_interest");
    expect(log).toBeDefined();
    expect(JSON.parse(log!.payload_json ?? "{}")).toMatchObject({
      interest_id: null,
      topic: "fingerprint alchemy",
      source: "custom",
    });
  });

  it("serves library detail on demand through lookup i:<id> in one extra round", async () => {
    const config = testConfig({ LLM_ENABLED: "true", LLM_SMALL_MODEL: "mock-small" });
    const store = makeStore(config);
    const entry = config.interestLibrary.find((e) => e.id === "mycology")!;
    (store as unknown as {
      getKnowledgeDetail: (kind: KnowledgeKind, refId: string) => KnowledgeHit | null;
    }).getKnowledgeDetail = (kind, refId) =>
      kind === "interest" && refId === "mycology"
        ? { kind: "interest", ref_id: entry.id, title: entry.topic, summary: entry.summary, detail: entry.detail, score: 0 }
        : null;
    const engine = new FakeEngine(config);
    let secondPayload: Record<string, unknown> | null = null;
    let firstPayload: Record<string, unknown> | null = null;
    const llm = new FakeLlm((request, index) => {
      const payload = JSON.parse(request.messages[1]!.content) as Record<string, unknown>;
      if (index === 0) {
        firstPayload = payload;
        return chatResult(JSON.stringify(v21Decision({ lookup: ["i:mycology"] })));
      }
      secondPayload = payload;
      return chatResult(JSON.stringify(v21Decision({ interest_choice: "mycology" })));
    });
    const worker = new DecisionWorker({
      config,
      store,
      engine,
      llmClient: llm,
      sleepConsolidator: { consolidate: async () => ({}) },
      nowMs: () => 1_700_000_000_000,
    });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length >= 1, 3000, "decision");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0, 2000, "worker done");

    expect(llm.calls).toHaveLength(2);
    expect(firstPayload!.looked_up_details).toBeUndefined();
    expect(JSON.stringify(firstPayload!.interest_library)).not.toContain(entry.detail);
    const details = secondPayload!.looked_up_details as { ref: string; kind: string; detail: string }[];
    expect(details).toHaveLength(1);
    expect(details[0]!.ref).toBe("i:mycology");
    expect(details[0]!.kind).toBe("interest");
    expect(details[0]!.detail).toContain("Fungi");
    expect(store.getInterests().some((i) => i.topic === "mycology")).toBe(true);
  });
});
