import { describe, expect, it } from "vitest";
import Fastify from "fastify";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import type { WorldStore } from "../src/contracts";
import { buildPadPlan, choosePadTool } from "../src/brain/PadPlanner";
import { buildAlderPadSample, buildPrintSvg, checkPrintReady, renderPrintPng } from "../src/sim/DrawingExport";
import { registerDrawingRoutes } from "../src/api/drawingRoutes";
import { createArtifactDraft } from "../src/sim/ArtifactGenerator";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { makeConfig, makeStore, makeContext, makeDecision, FakeEngine } from "./helpers/brainTestUtils";
import type { DecisionV21 } from "@alders-hollow/shared";

function chunkAt(png: Buffer, type: string): Buffer | null {
  const needle = Buffer.from(type, "ascii");
  const at = png.indexOf(needle);
  if (at < 4) return null;
  const length = png.readUInt32BE(at - 4);
  return png.subarray(at + 4, at + 4 + length);
}

function inflatePng(png: Buffer): { width: number; height: number; rgba: Uint8ClampedArray } {
  const ihdr = chunkAt(png, "IHDR")!;
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const data = chunkAt(png, "IDAT")!;
  const raw = zlib.inflateSync(data);
  const stride = width * 4;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    expect(raw[y * (stride + 1)]).toBe(0);
    rgba.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), y * stride);
  }
  return { width, height, rgba };
}

describe("Alder's pad rules and provenance", () => {
  it("makes a valid, motif-aware plan with a chosen tool for many motifs", () => {
    for (const motif of [
      "a hinged rune that opens like a door",
      "a lantern sigil with a moth at its centre",
      "de maan boven de vijver",
      "Alder onder zijn puntmuts",
      "een onbekende sterrenkaart",
    ]) {
      const plan = buildPadPlan({ motif, seed: 77 });
      expect(plan.ops.length).toBeGreaterThanOrEqual(5);
      expect(plan.ops.length).toBeLessThanOrEqual(18);
      expect(plan.ops.some((op) => op.t !== "eraser" && op.k !== "text")).toBe(true);
    }
    const stampPlan = buildPadPlan({ motif: "a hinged rune that opens like a door", seed: 7, preferredTool: "stamp" });
    expect(stampPlan.ops.some((op) => op.k === "stamp" && op.sym === "door")).toBe(true);
    expect(choosePadTool("a hinged rune that opens like a door", 1, "marker")).toBe("marker");
    expect(choosePadTool("a hinged rune that opens like a door", 2)).toMatch(/^(stamp|ink|marker|brush)$/);
  });

  it("varies composition with seed and style history", () => {
    const a = buildPadPlan({ motif: "de maan boven de vijver", seed: 1 });
    const b = buildPadPlan({ motif: "de maan boven de vijver", seed: 2 });
    expect(JSON.stringify(a.ops)).not.toBe(JSON.stringify(b.ops));
    const c = buildPadPlan({ motif: "de maan boven de vijver", seed: 1, recentStyles: ["straight-on study"] });
    expect(c.style).toBeTruthy();
  });

  it("builds a pad-rules drawing with saved strokes and full provenance", () => {
    const { plan, drawing } = buildAlderPadSample({ motif: "a hinged rune that opens like a door", seed: 42, nowIso: "2026-12-27T10:00:00.000Z" });
    expect(plan.ops.length).toBeGreaterThan(4);
    expect(drawing.planner).toBe("pad_rules");
    expect(drawing.shapes.length).toBeGreaterThan(5);
    expect(drawing.provenance).toMatchObject({
      version: 1,
      author: "Alder",
      seed: 42,
      motif: "a hinged rune that opens like a door",
      tool: "stamp",
      created_at: "2026-12-27T10:00:00.000Z",
      planner: "pad_rules",
    });
    expect(drawing.provenance?.tools).toContain("stamp");
    expect(drawing.provenance?.tools).toContain("ink");
    expect(drawing.provenance?.strokes).toBeGreaterThan(4);
    expect(drawing.provenance?.palette.length).toBeGreaterThan(1);
  });

  it("uses pad rules when the small model is offline instead of the procedural template", async () => {
    const config = makeConfig({ LLM_ENABLED: "false" });
    const store = makeStore(config);
    const engine = new FakeEngine(config);
    const worker = new DecisionWorker({ config, store, engine, nowMs: () => Date.parse("2026-12-27T11:00:00.000Z") });
    const decision = makeDecision({
      moves: [{ action: "draw_in_atelier", target: "atelier", params: {}, why: "A door with a rune.", speech: null }],
    }) as unknown as DecisionV21;
    const context = makeContext(config, { world_day: 25 });
    const nowIso = "2026-12-27T11:00:00.000Z";
    await (worker as unknown as { prepareDrawingMoves(d: DecisionV21, n: string, c: typeof context): Promise<void> }).prepareDrawingMoves(
      decision,
      nowIso,
      context,
    );
    const move = decision.moves[0]!;
    expect(move.params?.drawing_planner).toBe("pad_rules");
    expect(move.params?.drawing_plan).toBeTruthy();
    expect(move.params?.tool).toBeTruthy();
    expect(move.params?.provenance_at).toBe(nowIso);

    const draft = createArtifactDraft("drawing", {
      seed: 42,
      palette: config.town.palette,
      params: move.params as Record<string, unknown>,
      thought: "A door with a rune.",
      speech: null,
      avoidMotifs: [],
    });
    const content = JSON.parse(draft.content);
    expect(content.planner).toBe("pad_rules");
    expect(content.provenance).toMatchObject({ author: "Alder", seed: 42, created_at: nowIso, planner: "pad_rules" });
    expect(content.shapes.length).toBeGreaterThan(5);
  });
});

describe("print-ready SVG and PNG export", () => {
  const sample = buildAlderPadSample({ motif: "a lantern sigil with a moth at its centre", seed: 0x51f15e, nowIso: "2026-12-27T10:00:00.000Z" }).drawing;

  it("produces a transparent physical SVG with a safe margin and no background rect", () => {
    const svg = buildPrintSvg(sample);
    expect(svg).toContain('width="6in"');
    expect(svg).toContain('height="6in"');
    expect(svg).toContain('viewBox="0 0 6 6"');
    expect(svg).toContain("translate(0.5 0.5) scale(0.007813)");
    expect(svg).not.toMatch(/<rect x="0" y="0" width="640" height="640"/);
    expect(svg).toContain("Transparent background");
    expect(svg).toContain("Alder");
    expect(svg).toContain("Print-ready artwork by Alder");
  });

  it("renders a transparent RGBA PNG with 300 DPI pHYs metadata", () => {
    const png = renderPrintPng(sample, { pixelSize: 240 });
    expect(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    const ihdr = chunkAt(png, "IHDR")!;
    expect(ihdr.readUInt32BE(0)).toBe(240);
    expect(ihdr.readUInt32BE(4)).toBe(240);
    expect(ihdr[8]).toBe(8);
    expect(ihdr[9]).toBe(6);
    const phys = chunkAt(png, "pHYs")!;
    expect(phys.readUInt32BE(0)).toBe(11811);
    expect(phys.readUInt32BE(4)).toBe(11811);
    expect(phys[8]).toBe(1);
    const { rgba } = inflatePng(png);
    expect(rgba[3]).toBe(0);
    expect(rgba[(239 * 240 + 239) * 4 + 3]).toBe(0);
    let opaque = 0;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 200) opaque += 1;
    expect(opaque).toBeGreaterThan(100);
  });

  it("checks stroke thickness, light/dark contrast, palette and safe margin", () => {
    const check = checkPrintReady(sample);
    expect(check.dpi).toBe(300);
    expect(check.print_size_in).toEqual({ width: 6, height: 6 });
    expect(check.pixels).toEqual({ width: 1800, height: 1800 });
    expect(check.checks.transparent_background.ok).toBe(true);
    expect(check.checks.min_stroke_mm.value).toBeGreaterThanOrEqual(0.5);
    expect(check.checks.light_contrast.max_ratio).toBeGreaterThan(3);
    expect(check.checks.dark_contrast.max_ratio).toBeGreaterThan(3);
    expect(check.checks.palette_count.value).toBeLessThanOrEqual(8);
    expect(check.issues).toEqual([]);
    expect(check.ok).toBe(true);

    const bad = {
      ...sample,
      shapes: [
        ...sample.shapes,
        { kind: "line" as const, x1: 2, y1: 2, x2: 60, y2: 2, stroke: "#FFFFFF", strokeWidth: 0.5, opacity: 1, brush: "pencil" as const },
      ],
    };
    const badCheck = checkPrintReady(bad);
    expect(badCheck.ok).toBe(false);
    expect(badCheck.checks.safe_margin.ok).toBe(false);
    expect(badCheck.issues.some((issue) => issue.includes("safe margin"))).toBe(true);
  });

  it("serves SVG, PNG and print-check routes and rejects bad ids/artifacts", async () => {
    const config = loadConfig({ env: { LLM_ENABLED: "false", DATA_DIR: path.join(os.tmpdir(), `alder-export-${Date.now()}`) }, doNotLoadEnvFile: true });
    const db = new AppDatabase(config);
    db.initLockedSheet(config.character.character_sheet_locked);
    const artifact = db.insertArtifact({
      kind: "drawing",
      title: "Schets: lantern",
      content: JSON.stringify(sample),
      world_day: 25,
      created_at: "2026-12-27T10:00:00.000Z",
    });
    const diary = db.insertArtifact({ kind: "diary", title: "Diary", content: "text", world_day: 25, created_at: "2026-12-27T10:00:00.000Z" });
    const app = Fastify();
    registerDrawingRoutes(app, {
      store: db as unknown as WorldStore,
      fail: (reply, status, code, message) => reply.code(status).send({ error: { code, message } }),
    });
    try {
      const svg = await app.inject({ method: "GET", url: `/api/v1/artifacts/${artifact.id}/export.svg` });
      expect(svg.statusCode).toBe(200);
      expect(svg.headers["content-type"]).toContain("image/svg+xml");
      expect(svg.body).toContain("<svg");
      expect(svg.body).toContain("Print-ready artwork by Alder");

      const png = await app.inject({ method: "GET", url: `/api/v1/artifacts/${artifact.id}/export.png` });
      expect(png.statusCode).toBe(200);
      expect(png.headers["content-type"]).toBe("image/png");
      expect(png.rawPayload.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);

      const check = await app.inject({ method: "GET", url: `/api/v1/artifacts/${artifact.id}/print-check` });
      expect(check.statusCode).toBe(200);
      const body = check.json();
      expect(body.artifact_id).toBe(artifact.id);
      expect(body.author).toBe("Alder");
      expect(body.print_check.dpi).toBe(300);
      expect(body.downloads.png).toBe(`/api/v1/artifacts/${artifact.id}/export.png`);

      expect((await app.inject({ method: "GET", url: "/api/v1/artifacts/999999/export.svg" })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: "/api/v1/artifacts/abc/export.svg" })).statusCode).toBe(400);
      expect((await app.inject({ method: "GET", url: `/api/v1/artifacts/${diary.id}/export.svg` })).statusCode).toBe(400);
    } finally {
      await app.close();
      db.close();
    }
  });
});
