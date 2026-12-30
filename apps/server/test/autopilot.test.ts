import { describe, expect, it } from "vitest";
import {
  DecisionSchema,
  type CodeContent,
  type DrawingContent,
  type MusicPatchContent,
} from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { AvailableAction, DecisionContext } from "../src/contracts";
import { Autopilot } from "../src/sim/Autopilot";
import {
  createArtifactDraft,
  generateCodeContent,
  generateDrawingContent,
  generateMusicPatchContent,
} from "../src/sim/ArtifactGenerator";
import { SeededRng } from "../src/sim/rng";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

function baseActions(): AvailableAction[] {
  return [
    { action: "rest_at_roost", label: "Rusten", target: "roost", duration_sec: 120, kind: "location" },
    { action: "read_compass", label: "Kompas lezen", target: "roost", duration_sec: 45, kind: "location" },
    { action: "draw_in_atelier", label: "Tekenen", target: "atelier", duration_sec: 90, kind: "location" },
    { action: "run_floppy", label: "Floppy", target: "terminal", duration_sec: 60, kind: "location" },
    { action: "write_mini_code", label: "Code", target: "terminal", duration_sec: 100, kind: "location" },
    { action: "inspect_shrine", label: "Altaar bekijken", target: "shrine", duration_sec: 45, kind: "location" },
    { action: "use_payphone", label: "Telefoon", target: "payphone", duration_sec: 55, kind: "location" },
    { action: "play_piano", label: "Piano", target: "sound_corner", duration_sec: 75, kind: "location" },
    { action: "patch_synth", label: "Synth", target: "sound_corner", duration_sec: 80, kind: "location" },
    { action: "stare_at_pond", label: "Vijver", target: "pond", duration_sec: 70, kind: "location" },
    { action: "observe_edge", label: "Rand", target: "lookout", duration_sec: 65, kind: "location" },
    { action: "speak_aloud", label: "Spreek", target: null, duration_sec: 15, kind: "global" },
    { action: "walk_to", label: "Reis", target: "shrine", kind: "walk" },
  ];
}

function context(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return {
    trigger: "idle",
    world_day: 1,
    world_minute: 1100,
    clock: "18:20",
    sleeping: false,
    weather: "stil",
    location: "roost",
    nearby: ["roost", "atelier", "terminal", "shrine"],
    needs: { rest: 0.6, curiosity: 0.5, social: 0.45, expression: 0.5, quiet: 0.55, food: 0.6, stimulation: 0.55 },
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
    available_actions: baseActions(),
    current_compass: null,
    current_beliefs: [],
    ...overrides,
  };
}

describe("Autopilot", () => {
  it("kiest deterministisch 1-3 geldige acties uit available_actions", () => {
    const autopilot = new Autopilot(config);
    const ctx = context();
    const decision = autopilot.chooseDecision(ctx);
    expect(decision).not.toBeNull();
    const parsed = DecisionSchema.parse(decision);
    expect(parsed.moves.length).toBeGreaterThanOrEqual(1);
    expect(parsed.moves.length).toBeLessThanOrEqual(3);
    const allowed = new Set(ctx.available_actions.map((a) => a.action));
    for (const move of parsed.moves) expect(allowed.has(move.action)).toBe(true);
    for (const move of parsed.moves) expect(move.action).not.toBe("walk_to");
    expect(parsed.feeling_words).toBe(ctx.feeling_words);
    expect(parsed.thought.split(/\s+/).length).toBeLessThanOrEqual(25);
    expect(autopilot.chooseDecision(ctx)).toEqual(decision);
  });

  it("kiest bij een nieuwsgierigheidstekort onderzoekende acties", () => {
    const ctx = context({
      needs: { rest: 0.8, curiosity: 0.1, social: 0.8, expression: 0.8, quiet: 0.8, food: 0.8, stimulation: 0.8 },
    });
    const decision = new Autopilot(config).chooseDecision(ctx)!;
    expect(["run_floppy", "observe_edge", "read_compass", "read_archive", "browse_stall", "explore_grove"]).toContain(
      decision.moves[0]!.action,
    );
  });

  it("kiest bij een voedingstekort of prikkeltekort de bijbehorende actie", () => {
    const hungry = new Autopilot(config).chooseDecision(
      context({
        available_actions: [
          ...baseActions(),
          { action: "eat_snack", label: "Eet een snack", target: "kitchen_garden", duration_sec: 20, kind: "location" },
        ],
        needs: { rest: 0.8, curiosity: 0.8, social: 0.8, expression: 0.8, quiet: 0.8, food: 0.1, stimulation: 0.8 },
      }),
    )!;
    expect(hungry.moves[0]!.action).toBe("eat_snack");
    expect(hungry.moves[0]!.speech).toBe("I am hungry.");

    const bored = new Autopilot(config).chooseDecision(
      context({
        available_actions: [
          ...baseActions(),
          { action: "browse_stall", label: "Snuffel aan de kraam", target: "night_market", duration_sec: 45, kind: "location" },
        ],
        needs: { rest: 0.8, curiosity: 0.6, social: 0.8, expression: 0.8, quiet: 0.8, food: 0.8, stimulation: 0.1 },
      }),
    )!;
    expect(["browse_stall", "play_piano", "patch_synth", "draw_in_atelier"]).toContain(bored.moves[0]!.action);
    expect(bored.moves[0]!.speech).toBe("I am bored.");
  });

  it("geeft elke move een korte, niet-lege uitspraak", () => {
    const decision = new Autopilot(config).chooseDecision(context())!;
    for (const move of decision.moves) {
      expect(typeof move.speech).toBe("string");
      expect(move.speech!.trim().length).toBeGreaterThan(0);
      expect(move.speech!.split(/\s+/).length).toBeLessThanOrEqual(18);
    }
  });

  it("laat een open briefje voorgaan en vult offering_id in", () => {
    const actions: AvailableAction[] = [
      ...baseActions(),
      { action: "reply_to_offering", label: "Antwoorden", target: "shrine", duration_sec: 60, requires: "pending_offering", kind: "location" },
    ];
    const ctx = context({
      available_actions: actions,
      active_requests: [{ id: 42, offering_id: 42, visitor_name: "Merlijn", message: "Kun je een tekening van de maan maken?" }],
    });
    const decision = new Autopilot(config).chooseDecision(ctx)!;
    expect(decision.moves[0]!.action).toBe("reply_to_offering");
    expect(decision.moves[0]!.params).toMatchObject({ offering_id: 42 });
    expect(decision.moves[0]!.target).toBe("shrine");
    expect(decision.moves[0]!.speech).toContain("Merlijn");
    expect(decision.moves[0]!.params).toMatchObject({ task: expect.stringContaining("maan") });
    expect(decision.moves.some((m) => m.action === "draw_in_atelier")).toBe(true);
  });

  it("kiest help_tik wanneer Tik omgerold is", () => {
    const flipped = { ...context().companion, mode: "flipped" as const, flipped_since_minute: 1100 };
    const actions: AvailableAction[] = [
      ...baseActions().filter((a) => a.action !== "walk_to"),
      { action: "help_tik", label: "Help Tik", target: "shrine", duration_sec: 20, requires: "companion_flipped", kind: "global" },
    ];
    const decision = new Autopilot(config).chooseDecision(context({ companion: flipped, available_actions: actions }))!;
    const actionsChosen = decision.moves.map((m) => m.action);
    expect(actionsChosen).toContain("help_tik");
    expect(actionsChosen.length).toBeLessThanOrEqual(3);
  });

  it("geeft null tijdens slapen of zonder beschikbare acties", () => {
    const autopilot = new Autopilot(config);
    expect(autopilot.chooseDecision(context({ sleeping: true, available_actions: [] }))).toBeNull();
    expect(autopilot.chooseDecision(context({ available_actions: [] }))).toBeNull();
  });

  it("vermijdt recente herhaling waar mogelijk", () => {
    const recent = [
      { action_type: "run_floppy", target_location: "terminal", why: "x", world_day: 1, world_minute: 1090 },
      { action_type: "observe_edge", target_location: "lookout", why: "x", world_day: 1, world_minute: 1094 },
      { action_type: "read_compass", target_location: "roost", why: "x", world_day: 1, world_minute: 1098 },
    ];
    const repeated = [
      ...recent,
      { action_type: "run_floppy", target_location: "terminal", why: "x", world_day: 1, world_minute: 1080 },
      { action_type: "read_compass", target_location: "roost", why: "x", world_day: 1, world_minute: 1088 },
    ];
    const ctx = context({
      needs: { rest: 0.8, curiosity: 0.1, social: 0.8, expression: 0.8, quiet: 0.8, food: 0.8, stimulation: 0.8 },
      recent_moves: repeated,
    });
    const decision = new Autopilot(config).chooseDecision(ctx)!;
    expect(repeated.map((r) => r.action_type)).not.toContain(decision.moves[0]!.action);
  });

  it("kiest verse motieven die nog niet in recente creaties zitten", () => {
    const recentTitles = [
      "Schets: de maan boven de vijver",
      "Schets: de oude stenen brug",
      "Schets: de nachtmarkt met lantaarns",
      "Schets: de moestuin na regen",
      "Schets: de donkere bosjespoort",
    ];
    const ctx = context({
      needs: { rest: 0.8, curiosity: 0.8, social: 0.8, expression: 0.1, quiet: 0.8, food: 0.8, stimulation: 0.8 },
      available_actions: baseActions().filter((a) => a.action === "draw_in_atelier" || a.action === "read_compass"),
      recent_creations: recentTitles.map((title) => ({ kind: "drawing" as const, title })),
    });
    const decision = new Autopilot(config).chooseDecision(ctx)!;
    const draw = decision.moves.find((m) => m.action === "draw_in_atelier")!;
    expect(draw).toBeDefined();
    expect(typeof draw.params.motif).toBe("string");
    expect(recentTitles.some((t) => t.toLowerCase().includes(String(draw.params.motif).toLowerCase()))).toBe(false);
  });
});

describe("ArtifactGenerator", () => {
  it("maakt deterministische, geldige tekeningen", () => {
    const args = {
      seed: 1234,
      palette: config.town.palette,
      thought: "Ik denk aan de vijver en de maan.",
      params: { provenance_at: "2026-12-16T17:00:00.000Z" },
    };
    const a = generateDrawingContent(args);
    const b = generateDrawingContent(args);
    expect(a).toEqual(b);
    expect(a.type).toBe("drawing");
    expect(a.width).toBe(640);
    expect(a.motif).toContain("vijver");
    expect(a.shapes.length).toBeGreaterThan(20);
    expect(a.shapes.some((s) => s.kind === "circle")).toBe(true);
    const c = generateDrawingContent({ ...args, seed: 999 });
    expect(c.shapes).not.toEqual(a.shapes);
  });

  it("maakt een zelfstandige HTML/JS mini-creatie zonder externe scripts", () => {
    const content = generateCodeContent({ seed: 77, palette: config.town.palette, params: { idea: "sterrenkaart" }, thought: "sterren" });
    expect(content.language).toBe("html");
    expect(content.html).toContain("<!doctype html>");
    expect(content.html).toContain("<canvas");
    expect(content.html).not.toMatch(/<script[^>]+src=/i);
    expect(content.html).not.toMatch(/https?:\/\//);
    const again = generateCodeContent({ seed: 77, palette: config.town.palette, params: { idea: "sterrenkaart" }, thought: "sterren" });
    expect(again.html).toBe(content.html);
    const draft = createArtifactDraft("code", { seed: 77, palette: config.town.palette, params: { idea: "sterrenkaart" } });
    const parsed = JSON.parse(draft.content) as CodeContent;
    expect(parsed.type).toBe("code");
    expect(draft.kind).toBe("code");
    expect(draft.title).toContain("sterrenkaart");
  });

  it("maakt een compacte music_patch met noten in het bereik", () => {
    const patch = generateMusicPatchContent({ seed: 555, palette: config.town.palette, params: { idea: "Vijverwals" } });
    const parsed = JSON.parse(JSON.stringify(patch)) as MusicPatchContent;
    expect(parsed.type).toBe("music_patch");
    expect(parsed.name).toBe("Vijverwals");
    expect(parsed.bpm).toBeGreaterThanOrEqual(68);
    expect(parsed.bpm).toBeLessThanOrEqual(92);
    expect(parsed.notes.length).toBeGreaterThanOrEqual(10);
    expect(parsed.notes.length).toBeLessThanOrEqual(15);
    for (const note of parsed.notes) {
      expect(note.step).toBeGreaterThanOrEqual(0);
      expect(note.step).toBeLessThanOrEqual(31);
      expect(note.freq).toBeGreaterThan(100);
      expect(note.freq).toBeLessThan(2000);
      expect(note.velocity).toBeGreaterThan(0);
      expect(note.velocity).toBeLessThanOrEqual(1);
    }
    const draft = createArtifactDraft("drawing", { seed: 42, palette: config.town.palette, params: { motif: "testmotief" } });
    const drawing = JSON.parse(draft.content) as DrawingContent;
    expect(drawing.motif).toBe("testmotief");
    expect(draft.title).toContain("testmotief");
  });

  it("genereert verschillende creaties voor verschillende seeds", () => {
    const rngA = new SeededRng(1).next();
    const rngB = new SeededRng(2).next();
    expect(rngA).not.toBe(rngB);
    const a = generateMusicPatchContent({ seed: 1, palette: config.town.palette });
    const b = generateMusicPatchContent({ seed: 2, palette: config.town.palette });
    expect(a.notes).not.toEqual(b.notes);
  });
});
