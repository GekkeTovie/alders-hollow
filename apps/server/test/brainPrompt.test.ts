import { describe, expect, it } from "vitest";
import type { DecisionContext } from "../src/contracts";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { makeConfig, makeContext, makeStore } from "./helpers/brainTestUtils";

interface PromptPayload {
  world_day: number;
  world_time: string;
  weather_feel: string;
  current_location: string;
  indoor_room_or_outdoor: string;
  nearby_props: string[];
  tik_status: string;
  needs: Record<string, number>;
  mood: number;
  energy: number;
  recent_moves: { action: string; target: string | null; why: string | null }[];
  recent_creations: { kind: string; title: string }[];
  top_memories: { ref?: string; kind: string; text: string; strength: number }[];
  causal_hints: { action: string; location: string | null; effect: string }[];
  open_threads: unknown[];
  active_obsessions: unknown[];
  available_actions: string[];
  reframe: { feeling: string; urgent_need: string | null };
  reflectie: { saturated: boolean; repetition: string | null; guidance: string | null };
  maker: { can_submit: boolean; open: number; max_open: number };
  compass: string | null;
  looked_up_details?: { ref: string; kind: string; detail: string }[];
}

const DUTCH = /\b(ik|het|een|niet|van|voor|maar|zijn|wordt|naar|ook|nog|wel|geen|mijn|jouw|zou|wil|kan|ben|bent|waren|heeft|hebben|dit|deze|die|wat|wie|hoe|waar|waarom|wanneer|weer|mij|hem|haar|ons|onze|jullie|hun|door|over|tot|kon|moet|mag|aan|uit)\b/i;

function fullContext(config: ReturnType<typeof makeConfig>): DecisionContext {
  const base = makeContext(config);
  return {
    ...base,
    companion: { ...base.companion, mode: "flipped" },
  };
}

describe("PromptBuilder v2.1", () => {
  it("builds an English static system prefix with the locked sheet and canonical v2.1 places/actions", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const messages = builder.buildDecisionMessages(fullContext(config));
    const system = messages[0]?.content ?? "";

    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.role).toBe("user");
    expect(system).toContain("You are Alder, a nocturnal alchemy owl");
    expect(system).toContain("Respond ONLY with one compact JSON object");
    expect(system).toContain("walk_to_room");
    expect(system).toContain("brew_potion");
    expect(system).toContain("offering_altar");
    expect(system).toContain("terminal_cafe");
    expect(system).toContain("roost");
    expect(system).toContain("lookup");
    expect(system).toContain("feeling_words");
    expect(system).toContain("thought");
    expect(system).toContain("moves");
    expect(system).toContain("maker_request");
    expect(system).toContain("speech=null");
    for (const line of config.character.character_sheet_locked.core) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.drives) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.quirks) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.fears) expect(system).toContain(line);
    expect(system).not.toMatch(DUTCH);
    expect(system.replace(/\b(16:00|09:00)\b/g, "")).not.toMatch(/\b\d{2}:\d{2}\b/);
    expect(system).not.toContain("21:14");
  });

  it("keeps the system prefix identical across dynamic contexts and contains no timestamp", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const a = builder.buildDecisionMessages(makeContext(config, { world_day: 3, clock: "21:14" }));
    const b = builder.buildDecisionMessages(makeContext(config, { world_day: 9, clock: "04:02", location: "pond" }));
    expect(a[0]?.content).toBe(b[0]?.content);
    expect(a[0]?.content).not.toContain("21:14");
    expect(a[0]?.content).not.toContain("Day 3");
  });

  it("includes adaptive self-added sheet lines without losing locked lines", () => {
    const config = makeConfig();
    const store = makeStore(config);
    store.insertSheetLine({ section: "self_added", text: "I work best when the room is still.", active: true });
    const builder = new PromptBuilder(config, store);
    const system = builder.buildDecisionMessages(makeContext(config))[0]?.content ?? "";
    expect(system).toContain("I work best when the room is still.");
    expect(system).toContain(config.character.character_sheet_locked.core[0]!);
  });

  it("sends compact English v2.1 context under the 2200-token routine budget", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const ctx = fullContext(config);
    const messages = builder.buildDecisionMessages(ctx);
    const payload = JSON.parse(messages[1]?.content ?? "{}") as PromptPayload;

    expect(builder.estimateTokens(messages)).toBeLessThan(2200);
    expect(builder.estimateTokens(messages)).toBeGreaterThanOrEqual(1500);
    expect(payload.world_day).toBe(3);
    expect(payload.world_time).toContain("21:14");
    expect(payload.current_location).toBe("roost");
    expect(payload.weather_feel).toBe("low mist");
    expect(payload.needs).toEqual({ rest: 0.3, curiosity: 0.5, social: 0.6, expression: 0.3, quiet: 0.8 });
    expect(payload.available_actions).toContain("walk_to_room");
    expect(payload.available_actions).toContain("brew_potion");
    expect(payload.available_actions).toContain("sleep_roost");
    expect(payload.reframe.feeling).toBe("calm and watchful");
    expect(payload.reframe.urgent_need).toContain("I miss visitors.");
    expect(payload.recent_moves[0]?.why).toBe("My feathers felt heavy.");
    expect(payload.top_memories[0]?.text).toBe("The water at the pond brought calm.");
    expect(payload.causal_hints[0]?.effect).toBe("Watching the pond lifts my mood.");
    expect(payload.compass).toBe("Why do I return to the water?");
    expect(JSON.stringify(payload)).not.toMatch(DUTCH);
  });

  it("sanitizes legacy Dutch dynamic values so the prompt stays English-only", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const ctx = makeContext(config, {
      feeling_words: "rustig en oplettend",
      recent_moves: [{ action_type: "rest_at_roost", target_location: "roost", why: "Mijn veren voelden zwaar.", world_day: 3, world_minute: 1200 }],
      top_memories: [{ text: "Het water bij de vijver bracht rust.", kind: "discovery", strength: 0.8 }],
      causal_hints: [
        {
          action_type: "stare_at_pond",
          location_id: "pond",
          effect_summary: "Staren bij de vijver tilt mijn stemming omhoog.",
          avg_mood_delta: 0.1,
          avg_energy_delta: 0.0,
          borne_out_count: 2,
        },
      ],
      current_compass: "Waarom keer ik terug naar het water?",
    });
    const messages = builder.buildDecisionMessages(ctx);
    const payload = JSON.parse(messages[1]?.content ?? "{}") as PromptPayload;
    expect(payload.reframe.feeling).toBe("quiet and watchful");
    expect(payload.recent_moves[0]?.why).toBeNull();
    expect(payload.top_memories[0]?.text).toBe("A remembered moment in the Hollow.");
    expect(payload.causal_hints[0]?.effect).toBe("A quiet effect noted in earlier cycles.");
    expect(payload.compass).toBeNull();
    expect(JSON.stringify(payload)).not.toMatch(DUTCH);
  });

  it("uses short memory summaries with refs and shows looked-up details only after a lookup", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const longText =
      "The moon above the pond brought me back to the old stone bridge where I once watched the stars every night and drew them.";
    const ctx = makeContext(config, {
      retrieved_memories: [{ ref: "m:12", kind: "discovery", summary: `${longText.slice(0, 130)}…`, strength: 0.8 }],
      retrieved_facts: [{ ref: "b:3", kind: "belief", summary: "Silence helps me think." }],
      looked_up_details: undefined,
    });
    const payload = JSON.parse(builder.buildDecisionMessages(ctx)[1]?.content ?? "{}") as PromptPayload;
    expect(payload.top_memories).toEqual([{ ref: "m:12", kind: "discovery", text: expect.any(String), strength: 0.8 }]);
    expect(payload.top_memories[0]!.text.length).toBeLessThanOrEqual(140);
    expect(payload.looked_up_details).toBeUndefined();

    const detail = "Full memory: ".concat("x".repeat(600));
    const withLookup = JSON.parse(
      builder.buildDecisionMessages(makeContext(config, { looked_up_details: [{ ref: "m:12", kind: "memory", detail }] }))[1]?.content ?? "{}",
    ) as PromptPayload;
    expect(withLookup.looked_up_details).toHaveLength(1);
    expect(withLookup.looked_up_details![0]).toMatchObject({ ref: "m:12", kind: "memory" });
    expect(withLookup.looked_up_details![0]!.detail.length).toBeLessThanOrEqual(260);
  });

  it("builds a compact English sleep prompt with a static prefix and only patterns of >=6", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const input = {
      day: 4,
      daybook: ["21:00 stare_at_pond @ pond — The water pulled me."],
      patterns: [
        { action_type: "stare_at_pond", count: 7, days: 4 },
        { action_type: "speak_aloud", count: 2, days: 2 },
      ],
      beliefs: [{ text: "Silence helps me think.", confidence: 0.6, evidence: 2 }],
      compass: "Why do I return to the water?",
      candidate_memories: ["The water brought calm."],
    };
    const a = builder.buildSleepMessages(input);
    const b = builder.buildSleepMessages({ ...input, day: 11, daybook: ["03:00 observe_edge @ lookout"] });
    const system = a[0]?.content ?? "";
    const user = a[1]?.content ?? "";

    expect(a[0]?.content).toBe(b[0]?.content);
    expect(system).toContain(config.character.character_sheet_locked.core[0]!);
    expect(system).toContain("sheet_proposal");
    expect(system).toContain("evidence_cycles");
    expect(system).toContain("cross_pollination");
    expect(system).toContain("Respond ONLY with one compact JSON object");
    expect(system).not.toContain("Day 4");
    expect(system).not.toContain("21:00");
    expect(system).not.toMatch(DUTCH);
    expect(user).toContain("stare_at_pond");
    expect(user).toContain('"count":7');
    expect(user).not.toContain("speak_aloud");
    expect(builder.estimateTokens(a)).toBeLessThan(2200);
  });
});
