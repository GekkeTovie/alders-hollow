import { afterEach, describe, expect, it } from "vitest";
import { DecisionSchema, SleepConsolidationSchema } from "@alders-hollow/shared";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { LlmError } from "../src/brain/LlmClient";
import {
  chatResult,
  Deferred,
  FakeEngine,
  FakeLlm,
  makeConfig,
  makeDecision,
  makeStore,
  sleep,
  waitFor,
} from "./helpers/brainTestUtils";

const workers: DecisionWorker[] = [];
afterEach(() => {
  for (const worker of workers.splice(0)) worker.stop();
});

function makeWorker(
  options: {
    env?: Record<string, string>;
    llm?: FakeLlm;
    sleepConsolidator?: { consolidate(day: number): Promise<unknown> };
    nowMs?: () => number;
  } = {},
) {
  const config = makeConfig(options.env);
  const store = makeStore(config);
  const engine = new FakeEngine(config);
  const llm = options.llm ?? new FakeLlm(() => chatResult(JSON.stringify(makeDecision())));
  const worker = new DecisionWorker({
    config,
    store,
    engine,
    llmClient: llm,
    sleepConsolidator: options.sleepConsolidator,
    nowMs: options.nowMs ?? (() => 1_700_000_000_000),
  });
  workers.push(worker);
  return { config, store, engine, llm, worker };
}

describe("LLM-contracten (Zod)", () => {
  it("accepteert een geldige beslissing en vult optionele velden met defaults", () => {
    const parsed = DecisionSchema.parse({
      feeling_words: "rustig en oplettend",
      thought: "Ik kijk eerst naar het water.",
      moves: [{ action: "stare_at_pond", target: "pond", why: "Het water trekt me." }],
    });
    expect(parsed.moves[0]?.params).toEqual({});
    expect(parsed.moves[0]?.speech).toBeNull();
  });

  it("weigert te lange gevoelens, te lange gedachten, te veel moves en onbekende velden", () => {
    const base = makeDecision();
    expect(DecisionSchema.safeParse({ ...base, feeling_words: Array(13).fill("woord").join(" ") }).success).toBe(false);
    expect(DecisionSchema.safeParse({ ...base, thought: Array(26).fill("woord").join(" ") }).success).toBe(false);
    expect(
      DecisionSchema.safeParse({
        ...base,
        moves: Array(4).fill(base.moves[0]),
      }).success,
    ).toBe(false);
    expect(DecisionSchema.safeParse({ ...base, moves: [] }).success).toBe(false);
    expect(DecisionSchema.safeParse({ ...base, extra: true }).success).toBe(false);
    expect(
      DecisionSchema.safeParse({ ...base, moves: [{ action: "stare_at_pond", target: "pond", params: {} }] }).success,
    ).toBe(false);
  });

  it("valideert het slaapconsolidatiecontract streng", () => {
    const valid = {
      diary_entry: "Dag 3. Ik zat bij het water en dacht aan de briefjes van bezoekers.",
      new_memories: [{ text: "Het water bracht rust.", kind: "discovery", strength: 0.8 }],
      belief_updates: [{ text: "Stilte helpt me denken.", confidence: 0.7 }],
      sheet_proposal: null,
      compass_update: "Waarom keer ik terug naar het water?",
    };
    const parsed = SleepConsolidationSchema.parse(valid);
    expect(parsed.belief_updates[0]?.evidence_delta).toBe(1);
    expect(SleepConsolidationSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
    expect(
      SleepConsolidationSchema.safeParse({ ...valid, sheet_proposal: { text: "Ik zoek rust bij water.", evidence_cycles: 5 } })
        .success,
    ).toBe(false);
    expect(SleepConsolidationSchema.safeParse({ ...valid, new_memories: Array(4).fill(valid.new_memories[0]) }).success).toBe(
      false,
    );
    expect(SleepConsolidationSchema.safeParse({ ...valid, diary_entry: "te kort" }).success).toBe(false);
  });
});

describe("DecisionWorker", () => {
  it("valideert een beslissing en accepteert meerdere moves uit één LLM-call", async () => {
    const decision = makeDecision({
      moves: [
        { action: "visit_wish_npc", target: "pond", params: {}, why: "The water is calm.", speech: null },
        { action: "walk_to_room", target: "roost", params: { room_id: "roost" }, why: "Then I will read my notes.", speech: null },
        { action: "sketch_atelier", target: "atelier", params: { motif: "water" }, why: "I will draw the pond.", speech: "The water knows." },
      ],
    });
    const llm = new FakeLlm(() => chatResult(JSON.stringify(decision), { promptTokens: 500, completionTokens: 90, latencyMs: 1234 }));
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "applyDecision");
    await waitFor(() => !worker.isBusy());

    expect(llm.calls.length).toBe(1);
    expect(llm.calls[0]?.tier).toBe("small");
    expect(engine.applyDecisionCalls[0]?.decision?.moves.length).toBe(3);
    expect(engine.applyDecisionCalls[0]?.meta).toMatchObject({
      source: "small_model",
      model_name: "test-small",
      prompt_tokens: 500,
      completion_tokens: 90,
      latency_ms: 1234,
      trigger: "startup",
    });
    expect(engine.applyFallbackCalls.length).toBe(0);
    expect(store.llmCalls.length).toBe(1);
    expect(store.llmCalls[0]).toMatchObject({ tier: "small", ok: 1, outcome: "accepted", prompt_tokens: 500, completion_tokens: 90 });
  });

  it("doet maximaal één repair-retry bij ongeldige JSON en accepteert het herstelde antwoord", async () => {
    const llm = new FakeLlm((_req, index) => {
      if (index === 0) return chatResult("Dit is geen JSON.");
      return chatResult(JSON.stringify(makeDecision()));
    });
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "herstelde beslissing");
    await waitFor(() => !worker.isBusy());

    expect(llm.calls.length).toBe(2);
    const repairMessages = llm.calls[1]?.messages ?? [];
    expect(repairMessages[repairMessages.length - 1]?.content).toContain("invalid");
    expect(repairMessages[repairMessages.length - 1]?.content).toContain("valid JSON only");
    expect(repairMessages[repairMessages.length - 1]?.content).toContain("English");
    expect(repairMessages[repairMessages.length - 2]).toMatchObject({ role: "assistant", content: "Dit is geen JSON." });
    expect(engine.applyDecisionCalls.length).toBe(1);
    expect(engine.applyFallbackCalls.length).toBe(0);
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["invalid_output", "accepted"]);
    expect(store.llmCalls.map((c) => c.ok)).toEqual([0, 1]);
  });

  it("valt na twee ongeldige antwoorden terug op deterministische fallback", async () => {
    const llm = new FakeLlm((_req, index) => chatResult(index === 0 ? "geen json" : JSON.stringify({ moves: [] })));
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyFallbackCalls.length === 1, 2000, "fallback");
    await waitFor(() => !worker.isBusy());

    expect(llm.calls.length).toBe(2);
    expect(engine.applyDecisionCalls.length).toBe(0);
    expect(engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
    expect(engine.applyFallbackCalls[0]?.meta?.note).toContain("repair_failed");
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["invalid_output", "repair_failed"]);
  });

  it("valt bij een time-out direct terug zonder repair-retry", async () => {
    const llm = new FakeLlm(() => {
      throw new LlmError("LLM time-out na 500 ms", "timeout", { latencyMs: 500 });
    });
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyFallbackCalls.length === 1, 2000, "timeout-fallback");
    await waitFor(() => !worker.isBusy());

    expect(llm.calls.length).toBe(1);
    expect(engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
    expect(engine.applyFallbackCalls[0]?.meta?.note).toContain("timeout");
    expect(store.llmCalls.length).toBe(1);
    expect(store.llmCalls[0]).toMatchObject({ ok: 0, outcome: "timeout", tier: "small" });
  });

  it("logt geen llm_call als de LLM uit staat of de circuit breaker open is", async () => {
    const llm = new FakeLlm(() => {
      throw new LlmError("LLM staat uit", "disabled");
    });
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyFallbackCalls.length === 1, 2000, "disabled-fallback");
    await waitFor(() => !worker.isBusy());
    expect(engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
    expect(store.llmCalls.length).toBe(0);
  });

  it("valt terug als de engine alle voorgestelde acties afkeurt", async () => {
    const { engine, store, worker } = makeWorker();
    engine.decisionResult = () => ({ accepted: 0, rejected: [{ action: "stare_at_pond", reason: "ongeldig" }] });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyFallbackCalls.length === 1, 2000, "engine-fallback");
    await waitFor(() => !worker.isBusy());
    expect(engine.applyDecisionCalls.length).toBe(1);
    expect(engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
    expect(store.llmCalls[0]?.outcome).toBe("no_valid_moves");
  });

  it("vervangt een onbekende actie niet door een vaste plekactie maar laat de autopiloot het vangnet zijn", async () => {
    const llm = new FakeLlm(() =>
      chatResult(
        JSON.stringify({
          feeling_words: "calm and sure",
          thought: "I try something new.",
          moves: [{ action: "walk_to_prop", target: null, params: {}, why: "A new idea.", speech: null }],
        }),
      ),
    );
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyFallbackCalls.length === 1, 2000, "autopilot-fallback");
    await waitFor(() => !worker.isBusy());
    expect(engine.applyDecisionCalls.length).toBe(1);
    expect(engine.applyDecisionCalls[0]?.decision?.moves).toEqual([]);
    expect(engine.applyFallbackCalls[0]?.meta?.source).toBe("fallback");
    expect(store.llmCalls[0]?.outcome).toBe("no_valid_moves");
  });

  it("houdt LLM-calls single-concurrency en laat offering een wachtende routine verdringen", async () => {
    const gate = new Deferred<void>();
    const llm = new FakeLlm(async (_req, index) => {
      if (index === 0) await gate.promise;
      return chatResult(JSON.stringify(makeDecision()));
    });
    const { engine, worker } = makeWorker({ llm });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => llm.calls.length === 1, 2000, "eerste call");

    worker.requestDecision("action_complete");
    worker.requestDecision("offering");
    expect(engine.contexts.length).toBe(1);
    expect(worker.queueLength()).toBe(1);

    gate.resolve();
    await waitFor(() => engine.applyDecisionCalls.length === 2, 2000, "twee beslissingen");
    await waitFor(() => !worker.isBusy());

    expect(llm.maxActive).toBe(1);
    expect(llm.calls.length).toBe(2);
    expect(engine.contexts[0]?.trigger).toBe("startup");
    expect(engine.contexts[engine.contexts.length - 1]?.trigger).toBe("offering");
  });

  it("throttlet routinebeslissingen met MIN_DECISION_INTERVAL_MS", async () => {
    const llm = new FakeLlm(() => chatResult(JSON.stringify(makeDecision())));
    let clock = 1_700_000_000_000;
    const { engine, worker } = makeWorker({ llm, env: { MIN_DECISION_INTERVAL_MS: "5000" }, nowMs: () => clock });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "eerste routine");
    await waitFor(() => !worker.isBusy());

    worker.requestDecision("action_complete");
    await sleep(25);
    expect(llm.calls.length).toBe(1);
    clock += 10_000;
    worker.requestDecision("action_complete");
    await waitFor(() => llm.calls.length === 2, 1000, "tweede routine na throttle");
    await waitFor(() => !worker.isBusy());
  });

  it("laat een offering niet wachten op de routine-throttle", async () => {
    const llm = new FakeLlm(() => chatResult(JSON.stringify(makeDecision())));
    const { engine, worker } = makeWorker({ llm, env: { MIN_DECISION_INTERVAL_MS: "500" } });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "eerste routine");
    await waitFor(() => !worker.isBusy());

    const started = Date.now();
    worker.requestDecision("offering");
    await waitFor(() => engine.applyDecisionCalls.length === 2, 250, "offering zonder throttle");
    expect(Date.now() - started).toBeLessThan(250);
    expect(engine.applyDecisionCalls[1]?.trigger).toBe("offering");
  });

  it("slaat een beslissing over terwijl Alder slaapt", async () => {
    const llm = new FakeLlm(() => chatResult(JSON.stringify(makeDecision())));
    const { engine, worker } = makeWorker({ llm });
    engine.contextOverrides = { sleeping: true };
    worker.start();
    worker.requestDecision("startup");
    await sleep(30);
    expect(llm.calls.length).toBe(0);
    expect(engine.applyDecisionCalls.length).toBe(0);
    expect(engine.applyFallbackCalls.length).toBe(0);
  });

  it("voert consolidatie en beslissingen nooit gelijktijdig uit en dedupliceert per dag", async () => {
    const gate = new Deferred<void>();
    const consolidateCalls: number[] = [];
    const llm = new FakeLlm(() => chatResult(JSON.stringify(makeDecision())));
    const { engine, worker } = makeWorker({
      llm,
      sleepConsolidator: {
        consolidate: async (day: number) => {
          consolidateCalls.push(day);
          await gate.promise;
        },
      },
    });
    worker.start();
    worker.requestConsolidation(5);
    worker.requestConsolidation(5);
    worker.requestConsolidation(6);
    await waitFor(() => consolidateCalls.length === 1, 2000, "start consolidatie");
    expect(worker.isBusy()).toBe(true);

    worker.requestDecision("offering");
    await sleep(20);
    expect(llm.calls.length).toBe(0);
    expect(consolidateCalls).toEqual([5]);

    gate.resolve();
    await waitFor(() => engine.applyDecisionCalls.length === 1, 2000, "beslissing na consolidatie");
    await waitFor(() => consolidateCalls.length === 2, 2000, "tweede consolidatie");
    await waitFor(() => !worker.isBusy());
    expect(consolidateCalls).toEqual([5, 6]);
    expect(llm.calls.length).toBe(1);
    expect(llm.maxActive).toBe(1);
  });

  it("formuleert een Engelse hulp-reactie in één kleine LLM-call en geeft die door aan de engine", async () => {
    const llm = new FakeLlm(() => chatResult('  "Thank you for the bread.\nI will eat it slowly."  ', { model: "test-small", promptTokens: 120, completionTokens: 12, latencyMs: 33 }));
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestHelpReaction({
      help_action_id: "help_1",
      kind: "food",
      actor: "merlijn",
      effect_summary: "Food +45%, Social +5%",
      fallback_text: "You brought me bread. I will eat it slowly.",
      note: "Some soup, please",
    });
    await waitFor(() => engine.helpReactions.length === 1, 2000, "hulp-reactie");
    await waitFor(() => !worker.isBusy());

    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]?.tier).toBe("small");
    expect(llm.calls[0]?.maxTokens).toBe(200);
    expect(llm.calls[0]?.messages[0]?.content).toContain("Alder");
    expect(llm.calls[0]?.messages[0]?.content).toContain("one sentence");
    expect(llm.calls[0]?.messages[0]?.content).toContain("Never Dutch");
    expect(llm.calls[0]?.messages[1]?.content).toContain("Some soup, please");
    expect(engine.helpReactions[0]).toEqual({ helpActionId: "help_1", text: "Thank you for the bread." });
    expect(store.llmCalls).toHaveLength(1);
    expect(store.llmCalls[0]).toMatchObject({ tier: "small", model_name: "test-small", ok: 1, outcome: "help_reaction", prompt_tokens: 120, completion_tokens: 12 });
    expect(engine.applyFallbackCalls).toHaveLength(0);
  });

  it("weigert een Nederlandse hulp-reactie zodat Alder Engels blijft", async () => {
    const llm = new FakeLlm(() => chatResult("Dank voor je brood. Ik eet het langzaam.", { model: "test-small" }));
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestHelpReaction({
      help_action_id: "help_nl",
      kind: "food",
      actor: "merlijn",
      effect_summary: "Food +45%",
      fallback_text: "You brought me bread. I will eat it slowly.",
      note: null,
    });
    await waitFor(() => store.llmCalls.length === 1, 2000, "afgewezen hulp-reactie");
    await waitFor(() => !worker.isBusy());
    expect(engine.helpReactions).toEqual([]);
    expect(store.llmCalls[0]).toMatchObject({ ok: 0, outcome: "help_reaction_rejected" });
  });

  it("valt bij een mislukte hulp-reactie stil terug op de terugvaltekst en logt de fout", async () => {
    const llm = new FakeLlm(() => {
      throw new LlmError("LLM niet bereikbaar", "network");
    });
    const { engine, store, worker } = makeWorker({ llm });
    worker.start();
    worker.requestHelpReaction({
      help_action_id: "help_2",
      kind: "gift",
      actor: "noor",
      effect_summary: "Stimulation +40%",
      fallback_text: "What a strange thing.",
      note: null,
    });
    await waitFor(() => store.llmCalls.length === 1, 2000, "mislukte hulp-reactie");
    await waitFor(() => !worker.isBusy());
    expect(engine.helpReactions).toEqual([]);
    expect(engine.applyFallbackCalls).toEqual([]);
    expect(store.llmCalls[0]).toMatchObject({ tier: "small", ok: 0, outcome: "help_reaction_failed" });
  });

  it("slaat consolidatie over als er al een dagboekartefact voor die dag bestaat", async () => {
    const consolidateCalls: number[] = [];
    const { store, worker } = makeWorker({
      sleepConsolidator: {
        consolidate: async (day: number) => {
          consolidateCalls.push(day);
        },
      },
    });
    store.insertArtifact({ kind: "diary", title: "Diary — Day 9", content: "Already done.", world_day: 9 });
    worker.start();
    worker.requestConsolidation(9);
    await sleep(30);
    expect(consolidateCalls).toEqual([]);
    expect(worker.isBusy()).toBe(false);
  });
});
