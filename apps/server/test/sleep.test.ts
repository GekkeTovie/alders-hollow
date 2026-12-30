import { describe, expect, it } from "vitest";
import type { RealtimeEvent } from "@alders-hollow/shared";
import { CharacterSheetManager } from "../src/brain/CharacterSheetManager";
import { InterestManager } from "../src/brain/InterestManager";
import { LlmError } from "../src/brain/LlmClient";
import { MemoryManager } from "../src/brain/MemoryManager";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { parseOutcome, SleepConsolidator } from "../src/brain/SleepConsolidator";
import type { ActionLogInput } from "../src/contracts";
import { FakeBrainStore } from "./helpers/brainFakeStore";
import { chatResult, FakeLlm, makeConfig, makeStore, type FakeLlmHandler } from "./helpers/brainTestUtils";

const FIXED_NOW = 1_700_000_000_000;

function addOutcomeLog(
  store: FakeBrainStore,
  partial: Partial<ActionLogInput> & {
    action_type: string;
    world_day: number;
    world_minute: number;
    moodDelta: number;
    energyDelta: number;
  },
) {
  const moodBefore = 0.1;
  const energyBefore = 0.3;
  return store.insertActionLog({
    world_day: partial.world_day,
    world_minute: partial.world_minute,
    action_type: partial.action_type,
    target_location: partial.target_location ?? null,
    payload_json: JSON.stringify({
      outcome: {
        mood_before: moodBefore,
        mood_after: moodBefore + partial.moodDelta,
        energy_before: energyBefore,
        energy_after: energyBefore + partial.energyDelta,
      },
    }),
    reason_why: partial.reason_why ?? null,
    speech: partial.speech ?? null,
    decision_source: partial.decision_source ?? "fallback",
    model_name: partial.model_name ?? null,
    created_at: partial.created_at ?? new Date(FIXED_NOW).toISOString(),
  });
}

function makeHarness(handler: FakeLlmHandler) {
  const config = makeConfig({ LLM_ENABLED: "true", LLM_BIG_MODEL: "test-big" });
  const store = makeStore(config);
  const llm = new FakeLlm(handler);
  const events: RealtimeEvent[] = [];
  const consolidator = new SleepConsolidator({
    config,
    store,
    llm,
    promptBuilder: new PromptBuilder(config, store),
    memoryManager: new MemoryManager(store, config.character.evolution_rules.max_long_term_memories, { nowMs: () => FIXED_NOW }),
    sheetManager: new CharacterSheetManager(store, config.character.evolution_rules, { nowMs: () => FIXED_NOW }),
    interestManager: new InterestManager(store),
    nowMs: () => FIXED_NOW,
    onEvent: (event) => events.push(event),
  });
  return { config, store, llm, events, consolidator };
}

const VALID_SLEEP = {
  diary_entry:
    "Day 3. I sat by the pond for a long time and thought about the notes at the altar. Tomorrow I will look around quietly again.",
  new_memories: [{ partition: "discovery", text: "The water at the pond brought calm.", strength: 0.8 }],
  belief_updates: [{ text: "Silence by water helps me think.", confidence: 0.7, evidence_delta: 2 }],
  sheet_proposal: { text: "I seek quiet by water when things get busy.", evidence_cycles: 6 },
  cross_pollination: {
    title: "Luminous metronome",
    hypothesis: "Clockwork and sound could share a steady, glowing pulse.",
    first_experiment: "Wire a small light to the metronome beat.",
    source_interests: ["clockwork", "sound"],
  },
  compass_update: "Why do I return to the water? What do I really hope to hear there?",
};

describe("parseOutcome", () => {
  it("leest zowel geneste before/after-velden als directe delta's", () => {
    const nested = parseOutcome(
      JSON.stringify({ outcome: { mood_before: 0.1, mood_after: 0.3, energy_before: 0.2, energy_after: 0.1 } }),
    );
    expect(nested.valid).toBe(true);
    expect(nested.moodDelta).toBeCloseTo(0.2, 8);
    expect(nested.energyDelta).toBeCloseTo(-0.1, 8);

    const direct = parseOutcome(JSON.stringify({ mood_delta: 0.2, energy_delta: -0.1 }));
    expect(direct.valid).toBe(true);
    expect(direct.moodDelta).toBeCloseTo(0.2, 8);
    expect(direct.energyDelta).toBeCloseTo(-0.1, 8);

    expect(parseOutcome(null).valid).toBe(false);
    expect(parseOutcome("{kapot").valid).toBe(false);
    expect(parseOutcome(JSON.stringify({ something: 1 })).valid).toBe(false);
  });
});

describe("SleepConsolidator", () => {
  it("verwerkt een geldige big-model-consolidatie: dagboek, kompas, herinnering, overtuiging, causaliteit, interesse en 6/30-regel", async () => {
    const { store, llm, events, consolidator } = makeHarness(() =>
      chatResult(JSON.stringify(VALID_SLEEP), {
        model: "test-big",
        promptTokens: 510,
        completionTokens: 180,
        latencyMs: 1200,
      }),
    );

    addOutcomeLog(store, { world_day: 1, world_minute: 21 * 60, action_type: "stare_at_pond", target_location: "pond", moodDelta: 0.15, energyDelta: 0.02 });
    addOutcomeLog(store, { world_day: 2, world_minute: 21 * 60, action_type: "stare_at_pond", target_location: "pond", moodDelta: 0.2, energyDelta: 0.03 });
    addOutcomeLog(store, {
      world_day: 3,
      world_minute: 20 * 60,
      action_type: "stare_at_pond",
      target_location: "pond",
      moodDelta: 0.18,
      energyDelta: 0.04,
      reason_why: "Het water was stil.",
    });
    addOutcomeLog(store, {
      world_day: 3,
      world_minute: 21 * 60,
      action_type: "stare_at_pond",
      target_location: "pond",
      moodDelta: 0.22,
      energyDelta: 0.06,
    });
    addOutcomeLog(store, {
      world_day: 3,
      world_minute: 22 * 60,
      action_type: "reply_to_offering",
      target_location: "shrine",
      moodDelta: 0.05,
      energyDelta: -0.02,
      speech: "Ik heb je briefje gelezen.",
    });

    const result = await consolidator.consolidate(3);
    expect(result.source).toBe("big_model");
    expect(result.memoriesAdded).toBe(1);
    expect(result.beliefsUpdated).toBe(1);
    expect(result.causalUpdated).toBe(1);
    expect(result.sheetOutcome).toBe("added");
    expect(result.pruned).toBe(0);
    expect(result.crossPollination).toBe("Luminous metronome");

    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]?.tier).toBe("big");
    expect(llm.calls[0]?.maxTokens).toBeGreaterThanOrEqual(200);
    expect(llm.calls[0]?.maxTokens).toBeLessThanOrEqual(350);
    expect(llm.calls[0]?.messages[0]?.content).toContain("sheet_proposal");
    expect(llm.calls[0]?.messages[0]?.content).toContain("cross_pollination");

    const diary = store.getLatestArtifact("diary");
    const compass = store.getLatestArtifact("compass");
    expect(diary).toMatchObject({ kind: "diary", title: "Diary — Day 3", world_day: 3 });
    expect(result.dream).toMatch(/^I dreamed /);
    expect(diary?.content).toBe(`${VALID_SLEEP.diary_entry}\n\nDream:\n${result.dream}`);
    expect(compass).toMatchObject({ kind: "compass", title: "Compass — Day 3", content: VALID_SLEEP.compass_update });
    expect(events.filter((e) => e.type === "artifact")).toHaveLength(2);

    const memories = store.getMemories();
    expect(memories).toHaveLength(1);
    expect(memories[0]).toMatchObject({ text: VALID_SLEEP.new_memories[0]!.text, kind: "discovery", strength: 0.8, created_day: 3 });

    const beliefs = store.getBeliefs();
    expect(beliefs).toHaveLength(1);
    expect(beliefs[0]).toMatchObject({ text: VALID_SLEEP.belief_updates[0]!.text, confidence: 0.7, evidence: 2 });

    const causal = store.getCausalLearnings();
    const pond = causal.find((c) => c.action_type === "stare_at_pond" && c.location_id === "pond");
    expect(pond).toBeDefined();
    // Zeven-daags venster, afgerond op 3 decimalen: (0.15+0.20+0.18+0.22)/4 = 0.188 en (0.02+0.03+0.04+0.06)/4 = 0.0375 -> 0.037.
    expect(pond!.avg_mood_delta).toBeCloseTo(0.188, 3);
    expect(pond!.avg_energy_delta).toBeCloseTo(0.037, 3);
    expect(pond!.borne_out_count).toBe(1);
    expect(pond!.effect_summary).toContain("lifts");

    const pondInterest = store.getInterests().find((i) => i.topic === "pond");
    expect(pondInterest).toBeDefined();
    expect(pondInterest!.last_touched_day).toBe(3);
    expect(["interest", "hobby"]).toContain(pondInterest!.stage);
    expect(store.getInterests().some((i) => i.topic === "visitor notes")).toBe(true);

    const selfAdded = store.getSheetLines({ activeOnly: true }).filter((l) => l.section === "self_added");
    expect(selfAdded).toHaveLength(1);
    expect(selfAdded[0]).toMatchObject({ text: VALID_SLEEP.sheet_proposal.text, evidence_nights: 6, last_confirmed_day: 3, active: 1 });

    expect(store.llmCalls).toHaveLength(1);
    expect(store.llmCalls[0]).toMatchObject({
      tier: "big",
      model_name: "test-big",
      prompt_tokens: 510,
      completion_tokens: 180,
      latency_ms: 1200,
      ok: 1,
      outcome: "consolidated",
      world_day: 3,
    });
  });

  it("valt bij een time-out terug op deterministische consolidatie en logt de mislukte big-call", async () => {
    const { store, events, consolidator } = makeHarness(() => {
      throw new LlmError("LLM time-out na 500 ms", "timeout", { latencyMs: 500 });
    });
    addOutcomeLog(store, { world_day: 3, world_minute: 20 * 60, action_type: "stare_at_pond", target_location: "pond", moodDelta: 0.2, energyDelta: 0.05 });
    addOutcomeLog(store, { world_day: 3, world_minute: 21 * 60, action_type: "stare_at_pond", target_location: "pond", moodDelta: 0.16, energyDelta: 0.03 });

    const result = await consolidator.consolidate(3);
    expect(result.source).toBe("fallback");
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0]?.outcome).toBe("timeout");

    const diary = store.getLatestArtifact("diary");
    const compass = store.getLatestArtifact("compass");
    expect(diary?.content).toContain("Day 3");
    expect(diary?.content.length).toBeGreaterThanOrEqual(20);
    expect(compass?.content.endsWith("?")).toBe(true);
    expect(store.getMemories().length).toBeGreaterThanOrEqual(1);
    expect(events.filter((e) => e.type === "artifact")).toHaveLength(2);
    expect(store.llmCalls).toHaveLength(1);
    expect(store.llmCalls[0]).toMatchObject({ tier: "big", ok: 0, outcome: "timeout" });
    expect(result.memoriesAdded).toBeGreaterThanOrEqual(1);
  });

  it("doet één repair-retry bij ongeldige slaap-JSON en accepteert het herstel", async () => {
    const { store, llm, consolidator } = makeHarness((_request, index) => {
      if (index === 0) return chatResult("geen geldige json");
      return chatResult(JSON.stringify(VALID_SLEEP), { model: "test-big" });
    });
    addOutcomeLog(store, { world_day: 3, world_minute: 20 * 60, action_type: "run_floppy", target_location: "terminal", moodDelta: 0.04, energyDelta: 0.01 });

    const result = await consolidator.consolidate(3);
    expect(result.source).toBe("big_model");
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1]?.messages[llm.calls[1]!.messages.length - 1]?.content).toContain("invalid");
    expect(store.llmCalls.map((c) => c.outcome)).toEqual(["invalid_output", "consolidated"]);
    expect(store.llmCalls.map((c) => c.ok)).toEqual([0, 1]);
  });

  it("schrijft een deterministische droom in het dagboek op basis van de echte dag en leernotitie", async () => {
    const first = makeHarness(() => {
      throw new LlmError("LLM staat uit", "disabled");
    });
    addOutcomeLog(first.store, { world_day: 5, world_minute: 20 * 60, action_type: "draw_in_atelier", target_location: "atelier", moodDelta: 0.1, energyDelta: 0.02 });
    const firstResult = await first.consolidator.consolidate(5);
    expect(firstResult.dream).toMatch(/^I dreamed /);
    expect(firstResult.dream.endsWith(".")).toBe(true);
    expect(firstResult.dream.length).toBeLessThanOrEqual(240);
    expect(firstResult.diary).toContain(`Dream:\n${firstResult.dream}`);

    const second = makeHarness(() => {
      throw new LlmError("LLM staat uit", "disabled");
    });
    addOutcomeLog(second.store, { world_day: 5, world_minute: 20 * 60, action_type: "draw_in_atelier", target_location: "atelier", moodDelta: 0.1, energyDelta: 0.02 });
    const secondResult = await second.consolidator.consolidate(5);
    expect(secondResult.dream).toBe(firstResult.dream);

    const quiet = makeHarness(() => {
      throw new LlmError("LLM staat uit", "disabled");
    });
    const quietResult = await quiet.consolidator.consolidate(5);
    expect(quietResult.dream).toBe("I dreamed of the dark between the stars over the Hollow and heard nothing but quiet.");
    expect(quiet.store.getLatestArtifact("diary")?.content).toContain(quietResult.dream);
  });

  it("logt geen llm_call als de LLM uit staat, maar maakt wel dagboek en kompas", async () => {
    const { store, consolidator } = makeHarness(() => {
      throw new LlmError("LLM staat uit", "disabled");
    });
    addOutcomeLog(store, { world_day: 3, world_minute: 20 * 60, action_type: "play_piano", target_location: "sound_corner", moodDelta: 0.1, energyDelta: 0.02 });
    const result = await consolidator.consolidate(3);
    expect(result.source).toBe("fallback");
    expect(store.llmCalls).toHaveLength(0);
    expect(store.getLatestArtifact("diary")).not.toBeNull();
    expect(store.getLatestArtifact("compass")).not.toBeNull();
  });

  it("voegt via fallback een gewoonte toe na 6 dagen hetzelfde patroon en prunet die na 30 dagen zonder bevestiging", async () => {
    const { store, consolidator } = makeHarness(() => {
      throw new LlmError("LLM staat uit", "disabled");
    });
    for (let day = 4; day <= 9; day += 1) {
      addOutcomeLog(store, {
        world_day: day,
        world_minute: 21 * 60,
        action_type: "draw_in_atelier",
        target_location: "atelier",
        moodDelta: 0.12,
        energyDelta: -0.02,
        reason_why: "Ik wilde een symbool tekenen.",
      });
    }

    const day10 = await consolidator.consolidate(10);
    expect(day10.source).toBe("fallback");
    expect(day10.sheetOutcome).toBe("added");
    let selfAdded = store.getSheetLines({ activeOnly: true }).filter((l) => l.section === "self_added");
    expect(selfAdded).toHaveLength(1);
    expect(selfAdded[0]?.text).toContain("habit");
    expect(selfAdded[0]?.evidence_nights).toBe(6);
    expect(selfAdded[0]?.last_confirmed_day).toBe(10);
    expect(store.getLatestArtifact("diary")?.title).toBe("Diary — Day 10");

    const day40 = await consolidator.consolidate(40);
    expect(day40.pruned).toBe(1);
    selfAdded = store.getSheetLines({ activeOnly: true }).filter((l) => l.section === "self_added");
    expect(selfAdded).toHaveLength(0);
  });

  it("telt causaliteit alleen mee bij consistente en voldoende waarnemingen", async () => {
    const { store, consolidator } = makeHarness(() => chatResult(JSON.stringify({ ...VALID_SLEEP, sheet_proposal: null })));
    addOutcomeLog(store, { world_day: 3, world_minute: 20 * 60, action_type: "use_payphone", target_location: "payphone", moodDelta: 0.2, energyDelta: 0.02 });
    addOutcomeLog(store, { world_day: 3, world_minute: 21 * 60, action_type: "use_payphone", target_location: "payphone", moodDelta: -0.2, energyDelta: -0.02 });
    addOutcomeLog(store, { world_day: 3, world_minute: 22 * 60, action_type: "observe_edge", target_location: "lookout", moodDelta: 0.1, energyDelta: 0.0 });
    const result = await consolidator.consolidate(3);
    expect(result.causalUpdated).toBe(0);
    expect(store.getCausalLearnings()).toHaveLength(0);
  });

  it("begrenst het aantal nieuwe herinneringen tot de 50-regel via MemoryManager", async () => {
    const { config, store, consolidator } = makeHarness(() =>
      chatResult(
        JSON.stringify({
          ...VALID_SLEEP,
          sheet_proposal: null,
          new_memories: [
            { partition: "episodic", text: "New memory A about the pond.", strength: 0.8 },
            { partition: "episodic", text: "New memory B about the moon.", strength: 0.7 },
          ],
        }),
      ),
    );
    const manager = new MemoryManager(store, config.character.evolution_rules.max_long_term_memories, { nowMs: () => FIXED_NOW });
    for (let i = 0; i < 49; i += 1) {
      manager.add({ text: `Bestaande herinnering ${i}.`, kind: "episodic", strength: 0.6, created_day: 1 });
    }
    addOutcomeLog(store, { world_day: 3, world_minute: 20 * 60, action_type: "run_floppy", target_location: "terminal", moodDelta: 0.04, energyDelta: 0.01 });
    await consolidator.consolidate(3);
    expect(store.countActiveMemories()).toBeLessThanOrEqual(config.character.evolution_rules.max_long_term_memories);
    const episodic = store.getMemories().filter((m) => m.kind === "episodic");
    expect(episodic.length).toBeLessThanOrEqual(15);
    expect(store.countArchivedMemories()).toBeGreaterThanOrEqual(1);
  });
});
