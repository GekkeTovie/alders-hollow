import type { FastifyInstance, FastifyReply } from "fastify";
import type { WorldStore } from "../contracts";
import {
  DEFAULT_PRINT_AREA,
  buildPrintSvg,
  checkPrintReady,
  renderPrintPng,
  type PrintArea,
} from "../sim/DrawingExport";

export interface DrawingRouteDeps {
  store: WorldStore;
  fail: (
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>,
  ) => FastifyReply;
  envelope?: <T extends Record<string, unknown>>(payload: T) => { v: 1; at: string } & T;
}

function parseArtifactId(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
}

function parseDrawing(content: string): { ok: true; data: Record<string, unknown> } | { ok: false; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { ok: false, message: "This artifact is not valid drawing JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, message: "This artifact is not a drawing." };
  }
  const record = parsed as Record<string, unknown>;
  if (record.type !== "drawing" || !Array.isArray(record.shapes)) {
    return { ok: false, message: "This artifact is not a drawing." };
  }
  return { ok: true, data: record };
}

function printAreaFromEnv(): PrintArea {
  const width = Number(process.env.PRINT_AREA_IN || DEFAULT_PRINT_AREA.width_in);
  const height = Number(process.env.PRINT_AREA_IN || DEFAULT_PRINT_AREA.height_in);
  const dpi = Number(process.env.PRINT_DPI || DEFAULT_PRINT_AREA.dpi);
  const margin = Number(process.env.PRINT_SAFE_MARGIN_IN || DEFAULT_PRINT_AREA.safe_margin_in);
  if (![width, height, dpi, margin].every((v) => Number.isFinite(v) && v > 0)) return DEFAULT_PRINT_AREA;
  if (margin >= Math.min(width, height) / 2) return DEFAULT_PRINT_AREA;
  return { width_in: width, height_in: height, dpi, safe_margin_in: margin };
}

/**
 * Print-ready export of Alder's drawings: SVG master, transparent PNG at 300 DPI
 * and a print-readiness report for apparel. Mount with registerDrawingRoutes(app, deps).
 */
export function registerDrawingRoutes(app: FastifyInstance, deps: DrawingRouteDeps): void {
  const { store, fail } = deps;
  const area = printAreaFromEnv();
  const envelope = deps.envelope ?? ((payload: Record<string, unknown>) => ({ v: 1 as const, at: new Date().toISOString(), ...payload }));

  const loadDrawing = (rawId: unknown, reply: FastifyReply) => {
    const id = parseArtifactId(rawId);
    if (id === null) {
      fail(reply, 400, "VALIDATION_ERROR", "id must be a positive integer.");
      return null;
    }
    const artifact = store.getArtifact(id);
    if (!artifact) {
      fail(reply, 404, "NOT_FOUND", "Artifact not found.");
      return null;
    }
    if (artifact.kind !== "drawing") {
      fail(reply, 400, "NOT_A_DRAWING", "Only drawing artifacts can be exported as prints.");
      return null;
    }
    const parsed = parseDrawing(artifact.content);
    if (!parsed.ok) {
      fail(reply, 422, "INVALID_DRAWING", parsed.message);
      return null;
    }
    return { id, artifact, content: parsed.data as unknown as Parameters<typeof buildPrintSvg>[0] };
  };

  app.get("/api/v1/artifacts/:id/export.svg", async (request, reply) => {
    const params = request.params as { id?: string };
    const loaded = loadDrawing(params.id, reply);
    if (!loaded) return reply;
    const svg = buildPrintSvg(loaded.content, area);
    reply.header("Content-Type", "image/svg+xml; charset=utf-8");
    reply.header("Content-Disposition", `inline; filename="alder-print-${loaded.id}.svg"`);
    reply.header("Cache-Control", "no-store");
    return reply.send(svg);
  });

  app.get("/api/v1/artifacts/:id/export.png", async (request, reply) => {
    const params = request.params as { id?: string };
    const loaded = loadDrawing(params.id, reply);
    if (!loaded) return reply;
    const png = renderPrintPng(loaded.content, { area });
    reply.header("Content-Type", "image/png");
    reply.header("Content-Disposition", `inline; filename="alder-print-${loaded.id}.png"`);
    reply.header("Cache-Control", "no-store");
    return reply.send(png);
  });

  app.get("/api/v1/artifacts/:id/print-check", async (request, reply) => {
    const params = request.params as { id?: string };
    const loaded = loadDrawing(params.id, reply);
    if (!loaded) return reply;
    const report = checkPrintReady(loaded.content, area);
    reply.header("Cache-Control", "no-store");
    return envelope({
      artifact_id: loaded.id,
      title: loaded.artifact.title,
      author: loaded.content.provenance?.author ?? "Alder",
      print_check: report,
      downloads: {
        svg: `/api/v1/artifacts/${loaded.id}/export.svg`,
        png: `/api/v1/artifacts/${loaded.id}/export.png`,
      },
    });
  });
}
