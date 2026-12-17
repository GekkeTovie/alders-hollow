import { describe, expect, it } from "vitest";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { makeConfig, makeContext, makeStore } from "./helpers/brainTestUtils";

describe("PromptBuilder", () => {
  it("bouwt een KV-cache-vriendelijke statische system-prefix met karakterblad en kerninstructie", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const ctx = makeContext(config);
    const messages = builder.buildDecisionMessages(ctx);
    const system = messages[0]?.content ?? "";

    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.role).toBe("user");
    expect(system).toContain(
      "Je bent Alder. Kies 1 tot 3 opeenvolgende acties uitsluitend uit available_actions. Verzin geen acties buiten de lijst. Antwoord UITSLUITEND met geldig JSON volgens het schema.",
    );
    for (const line of config.character.character_sheet_locked.core) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.drives) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.quirks) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.fears) expect(system).toContain(line);
    expect(system).toContain("feeling_words");
    expect(system).toContain("thought");
    expect(system).toContain("moves");

    const user = messages[1]?.content ?? "";
    expect(user).toContain("stare_at_pond");
    expect(user).toContain("reply_to_offering");
    expect(user).toContain("help_tik");
    expect(user).toContain("speak_aloud");
    expect(user).toContain("walk_to");
    expect(user).toContain("Kun je een tekening van de maan maken?");
    expect(user).toContain("Het water bij de vijver bracht rust.");
    expect(user).toContain("params_hint");
    expect(builder.estimateTokens(messages)).toBeLessThan(2200);
    expect(builder.estimateTokens(messages)).toBeGreaterThan(500);
  });

  it("houdt de system-prefix identiek tussen verschillende dynamische contexten en bevat geen klok/tijdstempel", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const ctxA = makeContext(config);
    const ctxB = makeContext(config, {
      world_day: 9,
      world_minute: 3 * 60 + 33,
      clock: "03:33",
      location: "pond",
      nearby: ["sound_corner", "shrine", "lookout"],
      needs: { rest: 0.9, curiosity: 0.1, social: 0.05, expression: 0.8, quiet: 0.1 },
      mood: -0.4,
      energy: -0.8,
      feeling_words: "moe en stil",
      active_requests: [],
      recent_moves: [],
    });
    const a = builder.buildDecisionMessages(ctxA);
    const b = builder.buildDecisionMessages(ctxB);

    expect(a[0]?.content).toBe(b[0]?.content);
    expect(a[1]?.content).not.toBe(b[1]?.content);
    const system = a[0]?.content ?? "";
    expect(system).not.toContain("21:14");
    expect(system).not.toContain("03:33");
    expect(system).not.toMatch(/\b202[0-9]-\d\d-\d\d\b/);
  });

  it("neemt actieve self-added regels op in de system-prefix zonder de gelockte regels te verliezen", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    store.insertSheetLine({ section: "self_added", text: "Ik tel graag kleine herhalingen.", active: true });
    const messages = builder.buildDecisionMessages(makeContext(config));
    const system = messages[0]?.content ?? "";
    expect(system).toContain("Ik tel graag kleine herhalingen.");
    expect(system).toContain("## Zelf toegevoegd");
    expect(system).toContain(config.character.character_sheet_locked.core[0]!);
  });

  it("bouwt een compacte slaapprompt met alleen patronen van >=6 en een statische prefix", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const input = {
      day: 4,
      daybook: ["21:00 stare_at_pond @ pond — Het water trok me."],
      patterns: [
        { action_type: "stare_at_pond", count: 7, days: 4 },
        { action_type: "speak_aloud", count: 2, days: 2 },
      ],
      beliefs: [{ text: "Stilte helpt me denken.", confidence: 0.6, evidence: 2 }],
      compass: "Waarom keer ik terug naar het water?",
      candidate_memories: ["Het water bracht rust."],
    };
    const a = builder.buildSleepMessages(input);
    const b = builder.buildSleepMessages({ ...input, day: 11, daybook: ["03:00 observe_edge @ lookout"] });
    const system = a[0]?.content ?? "";
    const user = a[1]?.content ?? "";

    expect(a[0]?.content).toBe(b[0]?.content);
    expect(system).toContain(config.character.character_sheet_locked.core[0]!);
    expect(system).toContain("sheet_proposal");
    expect(system).toContain("evidence_cycles");
    expect(system).toContain("Antwoord UITSLUITEND met geldig JSON volgens het schema");
    expect(system).not.toContain("dag 4");
    expect(system).not.toContain("21:00");
    expect(user).toContain("stare_at_pond");
    expect(user).toContain('"count":7');
    expect(user).not.toContain("speak_aloud");
    expect(builder.estimateTokens(a)).toBeLessThan(2200);
  });
});
