import { describe, expect, it } from "vitest";
import type { DrawingContent, DrawingPlan } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { AppConfig } from "../src/config";
import type { LlmClientPort } from "../src/contracts";
import { DrawingPlanner, type DrawingPlannerPort, type DrawingPlanRequest, type DrawingPlanResult } from "../src/brain/DrawingPlanner";
import {
  motifFromArtifact,
  replanDrawingArtifacts,
  toolFromTitle,
  type ReplanArtifactRow,
} from "../src/brain/DrawingReplanner";
import { generateDrawingContent } from "../src/sim/ArtifactGenerator";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

const stampPlan: DrawingPlan = {
  bg: "night",
  style: "frontal moon study",
  ops: [
    { t: "brush", k: "rect", p: [0, 0, 100, 100], f: true, c: "night" },
    { t: "ink", k: "stamp", p: [50, 34, 22], sym: "moon", c: "lantern", o: 0.95 },
    { t: "marker", k: "line", p: [16, 74, 84, 74], c: "parchment", s: 6 },
    { t: "ink", k: "circle", p: [50, 34, 26], c: "copper", s: 4 },
    { t: "pencil", k: "line", p: [20, 62, 80, 62], c: "ink", s: 3 },
  ],
};

function fallbackRow(id: number, title: string, motif: string, seed: number): ReplanArtifactRow {
  const content = generateDrawingContent({
    seed,
    palette: config.town.palette,
    params: { motif },
    thought: undefined,
    speech: null,
    avoidMotifs: [],
  });
  const parsed = { ...content, planner: "fallback" as const };
  return {
    id,
    title,
    content: JSON.stringify(parsed),
    world_day: 11,
    created_at: `2026-12-20T0${id % 10}:00:00.000Z`,
  };
}

function fakePlanner(
  respond: (request: DrawingPlanRequest, index: number) => DrawingPlanResult,
  requests: DrawingPlanRequest[] = [],
): DrawingPlannerPort {
  return {
    plan: async (request) => {
      requests.push(request);
      return respond(request, requests.length - 1);
    },
  };
}

function planResult(plan: DrawingPlan | null, outcome: DrawingPlanResult["outcome"] = "drawing_plan"): DrawingPlanResult {
  return {
    plan,
    outcome,
    attempted: true,
    model_name: "inkling-2-mini",
    prompt_tokens: 1340,
    completion_tokens: 420,
    latency_ms: 1200,
  };
}

describe("drawing re-planner: own plan vs honest fallback", () => {
  const row = fallbackRow(304, "Schets: moon (stamp)", "moon", 123456);

  it("reads the chosen tool from the title and the motif from content", () => {
    expect(toolFromTitle("Schets: moon (stamp)")).toBe("stamp");
    expect(toolFromTitle("Schets: owl (klein, marker)")).toBe("marker");
    expect(toolFromTitle("Schets: het koperen kompas (stamp)")).toBe("stamp");
    expect(toolFromTitle("Schets: zonder gereedschap")).toBeUndefined();
    expect(motifFromArtifact("Schets: moon (stamp)", { motif: "moon" })).toBe("moon");
    expect(motifFromArtifact("Schets: moon (stamp)", {})).toBe("moon");
  });

  it("upgrades a fallback drawing with Alder's own plan and preserves the archive", async () => {
    const requests: DrawingPlanRequest[] = [];
    const summary = await replanDrawingArtifacts([row], {
      planner: fakePlanner(() => planResult(stampPlan), requests),
      palette: config.town.palette,
      nowIso: () => "2026-12-20T12:00:00.000Z",
      batchId: "replan-20261220",
    });
    expect(summary.replanned).toBe(1);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ motif: "moon", seed: 123456, preferredTool: "stamp" });

    const outcome = summary.outcomes[0]!;
    expect(outcome.status).toBe("replanned");
    expect(outcome.title).toBe(row.title);
    expect(outcome.content).toBeDefined();
    const next = JSON.parse(outcome.content!) as DrawingContent & Record<string, unknown>;
    expect(next.planner).toBe("small_model");
    expect(next.motif).toBe("moon");
    expect(next.seed).toBe(123456);
    expect(next.tool).toBe("stamp");
    expect(next.replanned_at).toBe("2026-12-20T12:00:00.000Z");
    expect(next.brushes).toEqual(expect.arrayContaining(["ink", "marker"]));
    expect(next.shapes.some((shape) => shape.kind === "text" && shape.text === "MOON")).toBe(true);

    const original = JSON.parse(row.content) as DrawingContent;
    const archive = next.fallback_archive as unknown as { previous_planner: string; content: DrawingContent; batch_id: string };
    expect(archive.previous_planner).toBe("fallback");
    expect(archive.batch_id).toBe("replan-20261220");
    expect(archive.content.motif).toBe(original.motif);
    expect(archive.content.seed).toBe(original.seed);
    expect(archive.content.shapes).toEqual(original.shapes);
    expect(archive.content.brushes).toEqual(original.brushes);
  });

  it("labels a motif honestly as fallback when no plan is produced and keeps its drawing", async () => {
    let calls = 0;
    const planner = fakePlanner(() => {
      calls += 1;
      return planResult(null, "drawing_plan_invalid");
    });
    const summary = await replanDrawingArtifacts([row], {
      planner,
      palette: config.town.palette,
      nowIso: () => "2026-12-20T12:00:00.000Z",
    });
    expect(summary.fallback_labeled).toBe(1);
    const original = JSON.parse(row.content) as DrawingContent;
    const outcome = summary.outcomes[0]!;
    const next = JSON.parse(outcome.content!) as DrawingContent;
    expect(next.planner).toBe("fallback");
    expect(next.fallback_label).toBe("procedural fallback (no model drawing plan)");
    expect(next.shapes).toEqual(original.shapes);
    expect(next.brushes).toEqual(original.brushes);
    expect(next.seed).toBe(original.seed);
    expect(next.replanned_at).toBeUndefined();

    // Second run is a no-op for an already labelled fallback row.
    const updated = { ...row, content: outcome.content! };
    const second = await replanDrawingArtifacts([updated], { planner, palette: config.town.palette });
    expect(second.fallback_kept).toBe(1);
    expect(second.outcomes[0]!.content).toBeUndefined();
    expect(calls).toBe(1);
  });

  it("is idempotent: a second run skips rows that already have a model plan", async () => {
    const requests: DrawingPlanRequest[] = [];
    const planner = fakePlanner(() => planResult(stampPlan), requests);
    const first = await replanDrawingArtifacts([row], { planner, palette: config.town.palette });
    const updated = { ...row, content: first.outcomes[0]!.content! };
    const second = await replanDrawingArtifacts([updated], { planner, palette: config.town.palette });
    expect(second.already_planned).toBe(1);
    expect(second.replanned).toBe(0);
    expect(second.outcomes[0]!.content).toBeUndefined();
    expect(requests).toHaveLength(1);
  });

  it("passes recent motifs and styles so the batch does not repeat compositions", async () => {
    const rows = [
      fallbackRow(306, "Schets: moon (stamp)", "moon", 1),
      fallbackRow(311, "Schets: owl (marker)", "owl", 2),
    ];
    const requests: DrawingPlanRequest[] = [];
    const planner = fakePlanner((_request, index) => {
      const plan = index === 0
        ? { ...stampPlan, style: "first style" }
        : { ...stampPlan, style: "second style", ops: stampPlan.ops.map((op) => (op.t === "marker" ? { ...op, t: "stipple" as const } : op)) };
      return planResult(plan);
    }, requests);
    const summary = await replanDrawingArtifacts(rows, { planner, palette: config.town.palette });
    expect(summary.replanned).toBe(2);
    expect(requests[1]!.recentMotifs).toContain("moon");
    expect(requests[1]!.recentMotifs).not.toContain("owl");
    expect(requests[1]!.recentStyles).toContain("first style");
    expect(requests[1]!.preferredTool).toBe("marker");
    const marked = JSON.parse(summary.outcomes[1]!.content!) as DrawingContent;
    expect(marked.brushes).toContain("stipple");
    expect(marked.tool).toBe("marker");
  });

  it("keeps malformed content untouched instead of overwriting it", async () => {
    const bad: ReplanArtifactRow = { ...row, id: 999, content: "{not json" };
    const planner = fakePlanner(() => planResult(stampPlan));
    const summary = await replanDrawingArtifacts([bad], { planner, palette: config.town.palette });
    expect(summary.invalid).toBe(1);
    expect(summary.outcomes[0]!.content).toBeUndefined();
  });
});

describe("DrawingPlanner preferred tool hint", () => {
  it("sends preferred_tool in the user payload when a tool was chosen", async () => {
    const payloads: string[] = [];
    const llm: LlmClientPort = {
      chat: async (request) => {
        payloads.push(request.messages[request.messages.length - 1]!.content);
        return { content: JSON.stringify(stampPlan), model: "inkling-2-mini", promptTokens: 10, completionTokens: 20, latencyMs: 5 };
      },
      getStatus: () =>
        ({
          enabled: true,
          endpoint_host: "127.0.0.1",
          small_model: "inkling-2-mini",
          big_model: "",
          timeout_ms: 60000,
          circuit_open: false,
          last_latency_ms: null,
          last_success_at: null,
        }) as ReturnType<LlmClientPort["getStatus"]>,
    };
    const planner = new DrawingPlanner({ config: config as AppConfig, llm });
    const result = await planner.plan({ motif: "moon", seed: 5, preferredTool: "stamp" });
    expect(result.outcome).toBe("drawing_plan");
    expect(JSON.parse(payloads[0]!)).toMatchObject({ motif: "moon", preferred_tool: "stamp" });
  });
});
