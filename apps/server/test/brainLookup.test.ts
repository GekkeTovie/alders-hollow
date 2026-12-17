import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema } from "@alders-hollow/shared";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { LlmError } from "../src/brain/LlmClient";
import {
  chatResult,
  FakeEngine,
  FakeLlm,
  makeConfig,
  makeDecision,
  makeStore,
  waitFor,
} from "./helpers/brainTestUtils";

const workers: DecisionWorker[] = [];
afterEach(() => {
  for (const worker of workers.splice(0)) worker.stop();
});

function baseDecisionWithLookup(ref: string) {
  return makeDecision({
    lookup: [ref],
    moves: [
      {
        action: "visit_wish_npc",
        target: "pond",
        params: {},
        why: "The water calls.",
        speech: "Just a moment at the pond.",
      },
    ],
  });
}

function finalDecision() {
  return makeDecision({
    moves: [
      {
        action: "sketch_atelier",
        target: "atelier",
        params: { motif: "moon" },
        why: "I say it out loud.",
        speech: "The moon stays.",
      },
    ],
  });
}

describe("DecisionSchema lookup-contract", () => {
  it("accepteert een optionele lookup tot 3 refs en weigert te veel of ongeldige refs", () => {
    const base = {
      feeling_words: "rustig en nieuwsgierig",
      thought: "Ik wil iets weten.",
      moves: [{ action: "speak_aloud", target: null, params: {}, why: "Omdat het kan.", speech: "Even iets zeggen." }],
    };
    const without = DecisionSchema.parse(base);
    expect(without.lookup).toBeUndefined();
    expect(DecisionSchema.parse({ ...base, lookup: ["m:12"] }).lookup).toEqual(["m:12"]);
    expect(DecisionSchema.parse({ ...base, lookup: ["m:1", "b:2", "c:stare_at_pond@pond"] }).lookup).toHaveLength(3);
    expect(DecisionSchema.safeParse({ ...base, lookup: ["m:1", "m:2", "m:3", "m:4"] }).success).toBe(false);
    expect(DecisionSchema.safeParse({ ...base, lookup: ["m"] }).success).toBe(false);
    expect(DecisionSchema.safeParse({ ...base, lookup: "m:12" }).success).toBe(false);
    expect(DecisionSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });
});

describe("DecisionWorker samenvatting-eerst met lookup", () => {
  it("vraagt details op met lookup en doet precies één extra ronde met alleen de opgevraagde details", async () => {
    const config = makeConfig();
    const store = makeStore(config);
    const longText =
      "The moon above the pond asked for a drawing of light. I watched for a long time and counted the ripples on the water. " +
      "Then I sketched the old bridge and the lanterns across the way in my head.";
    const relevant = store.insertMemory({ text: longText, kind: "discovery", strength: 0.9, created_day: 2 });
    for (let i = 0; i < 9; i += 1) {
      store.insertMemory({ text: `A granite block number ${i} lay at the edge of the path.`, kind: "episodic", strength: 0.4, created_day: 1 });
    }
    const ref = `m:${relevant.id}`;
    const engine = new FakeEngine(config);
    let firstPayload: Record<string, unknown> | null = null;
    let secondPayload: Record<string, unknown> | null = null;
    const llm = new FakeLlm((request, index) => {
      const payload = JSON.parse(request.messages[1]!.content) as Record<string, unknown>;
      if (index === 0) {
        firstPayload = payload;
        return chatResult(JSON.stringify(baseDecisionWithLookup(ref)));
      }
      secondPayload = payload;
      return chatResult(JSON.stringify(finalDecision()));
    });
    const worker = new DecisionWorker({ config, store, engine, llmClient: llm, nowMs: () => 1_700_000_000_000 });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length + engine.applyFallbackCalls.length >= 1, 3000, "beslissing");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0, 2000, "worker klaar");

    expect(llm.calls).toHaveLength(2);
    // First round: only short summaries with refs, no details yet.
    const memories = firstPayload!.top_memories as { ref?: string; text: string; kind: string }[];
    expect(Array.isArray(memories)).toBe(true);
    expect(memories.length).toBeLessThanOrEqual(4);
    const mine = memories.find((m) => m.ref === ref);
    expect(mine).toBeDefined();
    expect(mine!.text.length).toBeLessThanOrEqual(140);
    expect(firstPayload!.looked_up_details).toBeUndefined();

    // Second round: only the requested full details.
    const details = secondPayload!.looked_up_details as { ref: string; detail: string }[];
    expect(details).toHaveLength(1);
    expect(details[0]!.ref).toBe(ref);
    expect(details[0]!.detail).toContain("The moon above the pond");
    expect(details[0]!.detail.length).toBeGreaterThan(140);
    expect((secondPayload!.top_memories as unknown[]).length).toBeLessThanOrEqual(4);

    expect(engine.applyDecisionCalls).toHaveLength(1);
    expect(engine.applyDecisionCalls[0]?.decision?.moves[0]?.action).toBe("draw_in_atelier");
    expect(engine.applyFallbackCalls).toHaveLength(0);
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["lookup_requested", "accepted"]);
  });

  it("doet één LLM-call als lookup ontbreekt of leeg is", async () => {
    const config = makeConfig();
    const store = makeStore(config);
    const engine = new FakeEngine(config);
    const llm = new FakeLlm(() => chatResult(JSON.stringify(finalDecision())));
    const worker = new DecisionWorker({ config, store, engine, llmClient: llm, nowMs: () => 1_700_000_000_000 });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length >= 1, 3000, "beslissing");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0);
    expect(llm.calls).toHaveLength(1);
    const payload = JSON.parse(llm.calls[0]!.messages[1]!.content) as Record<string, unknown>;
    expect(payload.looked_up_details).toBeUndefined();
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["accepted"]);
  });

  it("valt bij onbekende refs terug op één call zonder extra ronde", async () => {
    const config = makeConfig();
    const store = makeStore(config);
    const engine = new FakeEngine(config);
    const llm = new FakeLlm(() => chatResult(JSON.stringify(makeDecision({ lookup: ["m:999999", "x:onzin"] }))));
    const worker = new DecisionWorker({ config, store, engine, llmClient: llm, nowMs: () => 1_700_000_000_000 });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length >= 1, 3000, "beslissing");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0);
    expect(llm.calls).toHaveLength(1);
    expect(engine.applyDecisionCalls).toHaveLength(1);
    expect(engine.applyFallbackCalls).toHaveLength(0);
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["accepted"]);
  });

  it("past de eerste geldige beslissing toe als de tweede (lookup)ronde mislukt", async () => {
    const config = makeConfig();
    const store = makeStore(config);
    const memory = store.insertMemory({ text: "The moon above the pond asked for a drawing.", kind: "discovery", strength: 0.8, created_day: 2 });
    const ref = `m:${memory.id}`;
    const engine = new FakeEngine(config);
    const llm = new FakeLlm((_request, index) => {
      if (index === 0) return chatResult(JSON.stringify(baseDecisionWithLookup(ref)));
      throw new LlmError("LLM time-out na 500 ms", "timeout", { latencyMs: 500 });
    });
    const worker = new DecisionWorker({ config, store, engine, llmClient: llm, nowMs: () => 1_700_000_000_000 });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length + engine.applyFallbackCalls.length >= 1, 3000, "beslissing");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0);
    expect(llm.calls).toHaveLength(2);
    expect(engine.applyDecisionCalls).toHaveLength(1);
    expect(engine.applyDecisionCalls[0]?.decision?.moves[0]?.action).toBe("stare_at_pond");
    expect(engine.applyFallbackCalls).toHaveLength(0);
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["lookup_requested", "timeout"]);
  });

  it("negeert een nieuwe lookup in de tweede ronde en doet nooit een derde LLM-call", async () => {
    const config = makeConfig();
    const store = makeStore(config);
    const memory = store.insertMemory({ text: "The moon above the pond asked for a drawing.", kind: "discovery", strength: 0.8, created_day: 2 });
    const ref = `m:${memory.id}`;
    const engine = new FakeEngine(config);
    const second = finalDecision();
    second.lookup = [ref];
    const llm = new FakeLlm((_request, index) => {
      if (index === 0) return chatResult(JSON.stringify(baseDecisionWithLookup(ref)));
      if (index === 1) return chatResult(JSON.stringify(second));
      throw new Error("derde LLM-call mag niet gebeuren");
    });
    const worker = new DecisionWorker({ config, store, engine, llmClient: llm, nowMs: () => 1_700_000_000_000 });
    workers.push(worker);
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length >= 1, 3000, "beslissing");
    await waitFor(() => !worker.isBusy() && worker.queueLength() === 0);
    expect(llm.calls).toHaveLength(2);
    expect(engine.applyDecisionCalls).toHaveLength(1);
    expect(engine.applyDecisionCalls[0]?.decision?.moves[0]?.action).toBe("draw_in_atelier");
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["lookup_requested", "accepted"]);
  });
});
