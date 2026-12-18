import { describe, expect, it } from "vitest";
import { DecisionSchema } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { AvailableAction, DecisionContext } from "../src/contracts";
import { Autopilot } from "../src/sim/Autopilot";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { englishWeather } from "../src/brain/rhythm";
import { makeConfig, makeContext, makeStore } from "./helpers/brainTestUtils";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

function weatherActions(): AvailableAction[] {
  return [
    { action: "rest_at_roost", label: "Rest", target: "roost", duration_sec: 120, kind: "location" },
    { action: "read_compass", label: "Read compass", target: "roost", duration_sec: 45, kind: "location" },
    { action: "draw_in_atelier", label: "Draw", target: "atelier", duration_sec: 90, kind: "location" },
    { action: "write_mini_code", label: "Code", target: "terminal", duration_sec: 100, kind: "location" },
    { action: "patch_synth", label: "Synth", target: "sound_corner", duration_sec: 80, kind: "location" },
    { action: "stare_at_pond", label: "Pond", target: "pond", duration_sec: 70, kind: "location" },
    { action: "watch_water", label: "Water", target: "pond", duration_sec: 60, kind: "location" },
    { action: "explore_grove", label: "Grove", target: "dark_grove", duration_sec: 60, kind: "location" },
    { action: "observe_sky", label: "Sky", target: "lookout", duration_sec: 55, kind: "location" },
  ];
}

function context(overrides: Partial<DecisionContext> = {}): DecisionContext {
  const base: DecisionContext = {
    trigger: "idle",
    world_day: 2,
    world_minute: 20 * 60,
    clock: "20:00",
    sleeping: false,
    weather: "clear",
    location: "roost",
    nearby: ["roost", "atelier", "terminal", "shrine"],
    needs: { rest: 0.75, curiosity: 0.7, social: 0.8, expression: 0.8, quiet: 0.45, food: 0.8, stimulation: 0.8 },
    mood: 0.1,
    energy: 0.6,
    feeling_words: "Wakker en bedachtzaam",
    companion: {
      id: "tik",
      name: "Tik",
      color: "#C88A3B",
      mode: "roaming",
      location: "shrine",
      position: { x: 0, y: 0, z: 2 },
      target_location: null,
      flipped_since_minute: null,
    },
    recent_moves: [],
    top_memories: [],
    causal_hints: [],
    active_requests: [],
    available_actions: weatherActions(),
    current_compass: null,
    current_beliefs: [],
    ...overrides,
  };
  return base;
}

function withWeather(ctx: DecisionContext, fields: { weather_kind?: string; temperature_c?: number }): DecisionContext {
  return { ...ctx, ...fields } as DecisionContext;
}

describe("Autopilot weather influence", () => {
  it("prefers The Roost or indoors and mentions the weather when it rains", () => {
    const autopilot = new Autopilot(config);
    const clearCtx = withWeather(context(), { weather_kind: "clear", temperature_c: 14 });
    const rainCtx = withWeather(context({ weather: "rain" }), { weather_kind: "rain", temperature_c: 6 });

    const clear = autopilot.chooseDecision(clearCtx)!;
    const rain = autopilot.chooseDecision(rainCtx)!;

    expect(DecisionSchema.safeParse(clear).success).toBe(true);
    expect(DecisionSchema.safeParse(rain).success).toBe(true);
    expect(clear.moves[0]!.action).toBe("stare_at_pond");
    expect(["rest_at_roost", "read_compass", "draw_in_atelier", "write_mini_code", "patch_synth"]).toContain(
      rain.moves[0]!.action,
    );
    expect(rain.thought.toLowerCase()).toMatch(/regen/);
    expect(rain.moves[0]!.why.toLowerCase()).toMatch(/regent|binnen/);
    expect(rain.thought.split(/\s+/).length).toBeLessThanOrEqual(25);
    expect(clear.thought.toLowerCase()).not.toMatch(/regen|koud|mist|onweer/);
    expect(autopilot.chooseDecision(rainCtx)).toEqual(rain);
  });

  it("prefers indoors and mentions the cold when the temperature is low", () => {
    const autopilot = new Autopilot(config);
    const coldCtx = withWeather(context({ weather: "overcast" }), {
      weather_kind: "overcast",
      temperature_c: 3,
    });
    const cold = autopilot.chooseDecision(coldCtx)!;

    expect(DecisionSchema.safeParse(cold).success).toBe(true);
    expect(["rest_at_roost", "read_compass", "draw_in_atelier", "write_mini_code", "patch_synth"]).toContain(
      cold.moves[0]!.action,
    );
    expect(cold.thought.toLowerCase()).toMatch(/koud/);
    expect(cold.moves[0]!.why.toLowerCase()).toMatch(/koud|binnen/);
    expect(autopilot.chooseDecision(coldCtx)).toEqual(cold);
  });

  it("keeps the clear-weather fallback deterministic without weather bias", () => {
    const autopilot = new Autopilot(config);
    const clearCtx = withWeather(context({ weather: "clear" }), { weather_kind: "clear", temperature_c: 16 });
    const first = autopilot.chooseDecision(clearCtx);
    const second = autopilot.chooseDecision(clearCtx);
    expect(first).toEqual(second);
    expect(first!.moves[0]!.action).toBe("stare_at_pond");
  });
});

describe("Weather prompt guidance", () => {
  it("maps the new English weather labels to English weather feelings", () => {
    expect(englishWeather("clear")).toBe("clear night");
    expect(englishWeather("partly cloudy")).toBe("thin clouds");
    expect(englishWeather("overcast")).toBe("grey overcast");
    expect(englishWeather("mist")).toBe("low mist");
    expect(englishWeather("drizzle")).toBe("fine drizzle");
    expect(englishWeather("rain")).toBe("steady rain");
    expect(englishWeather("thunderstorm")).toBe("thunder and rain");
  });

  it("adds rain/cold guidance only when the weather calls for it", () => {
    const promptConfig = makeConfig();
    const store = makeStore(promptConfig);
    const builder = new PromptBuilder(promptConfig, store);

    const rainMessages = builder.buildDecisionMessages(makeContext(promptConfig, { weather: "rain" }));
    const rainPayload = JSON.parse(rainMessages[1]?.content ?? "{}") as {
      weather_feel: string;
      weather_guidance?: string;
    };
    expect(rainPayload.weather_feel).toBe("steady rain");
    expect(rainPayload.weather_guidance).toContain("prefer indoors or The Roost");
    expect(builder.estimateTokens(rainMessages)).toBeLessThan(2200);

    const clearMessages = builder.buildDecisionMessages(makeContext(promptConfig, { weather: "clear" }));
    const clearPayload = JSON.parse(clearMessages[1]?.content ?? "{}") as {
      weather_feel: string;
      weather_guidance?: string;
    };
    expect(clearPayload.weather_feel).toBe("clear night");
    expect(clearPayload.weather_guidance).toBeUndefined();
  });
});
