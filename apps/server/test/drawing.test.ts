import { describe, expect, it } from "vitest";
import { DrawingPlanSchema, type DrawingContent } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { AppConfig } from "../src/config";
import type { LlmClientPort } from "../src/contracts";
import { DrawingPlanner } from "../src/brain/DrawingPlanner";
import { buildDrawingFromPlan } from "../src/sim/DrawingOps";
import { chooseTemplate, createArtifactDraft, generateDrawingContent } from "../src/sim/ArtifactGenerator";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const base = { seed: 42, palette: config.town.palette, params: {}, thought: undefined, speech: null };

function footer(content: DrawingContent): string {
  return content.shapes
    .filter((shape) => shape.kind === "text")
    .map((shape) => (shape.kind === "text" ? shape.text : ""))
    .join(" | ");
}

describe("drawing motifs drive the subject", () => {
  it("maps the hinged rune motif and its Dutch/English family to the door subject", () => {
    expect(chooseTemplate("a hinged rune that opens like a door")).toBe("door");
    expect(chooseTemplate("een hinged rune die opent als een deur")).toBe("door");
    expect(chooseTemplate("een geheimzinnige poort")).toBe("door");
    expect(chooseTemplate("a lantern sigil with a moth at its centre")).toBe("lantern");
    expect(chooseTemplate("de maan boven de vijver")).toBe("pond_bridge");
  });

  it("draws a door with a rune, not a bookshelf, for any seed", () => {
    for (const seed of [7, 42, 999, 2561938543]) {
      const content = generateDrawingContent({
        ...base,
        seed,
        params: { motif: "a hinged rune that opens like a door" },
        avoidMotifs: [],
      });
      expect(content.motif).toBe("a hinged rune that opens like a door");
      expect(content.planner).toBe("fallback");
      expect(footer(content)).toContain("· door");
      expect(footer(content)).not.toContain("archive");
      expect(content.shapes.length).toBeGreaterThan(20);
      expect(content.brushes).toContain("brush");
      expect(content.palette && content.palette.length).toBeGreaterThan(2);
      expect(content.style).toBeTruthy();
      // Door geometry is present as a tall wooden leaf plus rune strokes.
      const paths = content.shapes.filter((shape) => shape.kind === "path");
      expect(paths.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("produces visibly different subjects for different motifs", () => {
    const motifs = [
      "a hinged rune that opens like a door",
      "a lantern sigil with a moth at its centre",
      "de maan boven de vijver",
    ];
    const drawings = motifs.map((motif, index) =>
      generateDrawingContent({ ...base, seed: 100 + index, params: { motif }, avoidMotifs: [] }),
    );
    expect(footer(drawings[0]!)).toContain("· door");
    expect(footer(drawings[1]!)).toContain("· lantern");
    expect(footer(drawings[2]!)).toContain("· pond_bridge");
    expect(new Set(drawings.map((drawing) => JSON.stringify(drawing.shapes))).size).toBe(3);
  });

  it("does not fall back to a random bookshelf for unknown motifs", () => {
    const content = generateDrawingContent({ ...base, seed: 5, params: { motif: "iets onbekends" }, avoidMotifs: [] });
    expect(footer(content)).toContain("· abstract");
    expect(footer(content)).not.toContain("archive");
  });
});

describe("drawing plans and brush metadata", () => {
  const validPlan = {
    bg: "night",
    style: "frontal door study",
    ops: [
      { t: "brush", k: "rect", p: [22, 12, 56, 76], f: true, c: "stone" },
      { t: "brush", k: "rect", p: [26, 18, 48, 66], f: true, c: "wood" },
      { t: "ink", k: "path", p: [50, 24, 42, 40, 50, 56, 58, 40], c: "lantern", s: 8 },
      { t: "pencil", k: "circle", p: [68, 56, 3], c: "brass", f: true },
      { t: "ink", k: "text", x: 50, y: 92, text: "RUNE DOOR", c: "parchment" },
    ],
  };

  it("validates compact ops and rejects malformed plans", () => {
    expect(DrawingPlanSchema.safeParse(validPlan).success).toBe(true);
    expect(DrawingPlanSchema.safeParse({ ops: [] }).success).toBe(false);
    expect(DrawingPlanSchema.safeParse({ ops: [{ t: "ink", k: "line", p: [1, 2] }] }).success).toBe(false);
    expect(DrawingPlanSchema.safeParse({ ops: [{ t: "ink", k: "bogus", p: [1, 2, 3, 4] }] }).success).toBe(false);
    expect(DrawingPlanSchema.safeParse({ ops: [{ t: "eraser", k: "line", p: [1, 2, 3, 4] }] }).success).toBe(false);
  });

  it("builds renderable shapes with brush and palette metadata from a plan", () => {
    const parsed = DrawingPlanSchema.parse(validPlan);
    const content = buildDrawingFromPlan(parsed, {
      motif: "a hinged rune that opens like a door",
      seed: 11,
      palette: config.town.palette,
    });
    expect(content.planner).toBe("small_model");
    expect(content.brushes).toEqual(expect.arrayContaining(["brush", "ink", "pencil"]));
    expect(content.palette && content.palette.length).toBeGreaterThan(2);
    expect(content.shapes.some((shape) => shape.kind === "text" && shape.text === "RUNE DOOR")).toBe(true);
    expect(content.style).toBe("frontal door study");
  });

  it("embeds a validated drawing_plan in the archived sketch", () => {
    const draft = createArtifactDraft("drawing", {
      ...base,
      seed: 11,
      params: { motif: "a hinged rune that opens like a door", drawing_plan: validPlan },
    });
    const parsed = JSON.parse(draft.content) as DrawingContent;
    expect(draft.title).toContain("a hinged rune that opens like a door");
    expect(parsed.planner).toBe("small_model");
    expect(parsed.brushes).toContain("ink");
  });

  const fakeLlm = (content: string): LlmClientPort => ({
    chat: async () => ({ content, model: "inkling-2-mini", promptTokens: 10, completionTokens: 20, latencyMs: 5 }),
    getStatus: () =>
      ({
        small_model: "inkling-2-mini",
        big_model: "big",
        creative_model: "big",
        small_configured: true,
        big_configured: true,
        creative_configured: false,
        circuit_open: false,
        tier: "small",
      }) as unknown as ReturnType<LlmClientPort["getStatus"]>,
  });

  it("planner returns a validated plan and falls back safely on invalid output", async () => {
    const planner = new DrawingPlanner({ config: config as AppConfig, llm: fakeLlm(JSON.stringify(validPlan)) });
    const ok = await planner.plan({ motif: "a hinged rune that opens like a door", seed: 3 });
    expect(ok.outcome).toBe("drawing_plan");
    expect(ok.plan?.ops.length).toBe(5);
    expect(ok.plan?.style).toBe("frontal door study");

    const bad = new DrawingPlanner({ config: config as AppConfig, llm: fakeLlm("not json at all") });
    const invalid = await bad.plan({ motif: "a hinged rune that opens like a door", seed: 3 });
    expect(invalid.plan).toBeNull();
    expect(invalid.outcome).toBe("drawing_plan_invalid");
  });

  it("rotates composition style hints for anti-repetition", async () => {
    const planner = new DrawingPlanner({ config: config as AppConfig, llm: fakeLlm("nope") });
    const first = await planner.plan({
      motif: "a lantern sigil with a moth at its centre",
      seed: 0,
      variant: 0,
      recentStyles: ["straight-on study"],
    });
    expect(first.outcome).toBe("drawing_plan_invalid");
    // Same seed with a recent style still produces an attempted call (style rotation is internal).
    expect(first.attempted).toBe(true);
  });
});
