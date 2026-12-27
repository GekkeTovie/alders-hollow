import { DRAWING_BRUSHES, type DrawingContent } from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { DrawingPlannerPort, DrawingPlanResult } from "./DrawingPlanner";
import { buildDrawingFromPlan } from "../sim/DrawingOps";

/** Minimal artifact row needed to re-plan an archived sketch. */
export interface ReplanArtifactRow {
  id: number;
  title: string;
  content: string;
  world_day: number;
  created_at: string;
}

export type ReplanStatus =
  | "replanned"
  | "fallback_labeled"
  | "already_planned"
  | "fallback_kept"
  | "invalid";

export interface ReplanOutcome {
  id: number;
  status: ReplanStatus;
  title: string;
  motif: string;
  seed: number;
  tool?: string;
  previous_planner?: string;
  planResult?: DrawingPlanResult;
  /** New JSON content when the row must be updated; undefined when unchanged. */
  content?: string;
}

export interface ReplanOptions {
  planner: DrawingPlannerPort;
  palette?: AppConfig["town"]["palette"] | null;
  nowIso?: () => string;
  batchId?: string;
  /** Retry motifs that were already labelled as fallback on an earlier run. */
  retryFailed?: boolean;
  onPlan?: (artifact: ReplanArtifactRow, result: DrawingPlanResult) => void;
}

export interface ReplanSummary {
  outcomes: ReplanOutcome[];
  replanned: number;
  fallback_labeled: number;
  fallback_kept: number;
  already_planned: number;
  invalid: number;
}

const CHOSEN_TOOLS = new Set<string>([...DRAWING_BRUSHES, "stamp"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Read the chosen tool from "Schets: motif (stamp)" or "klein, marker" detail suffixes. */
export function toolFromTitle(title: string): string | undefined {
  const match = /\(([^()]*)\)\s*$/.exec(title.trim());
  if (!match) return undefined;
  for (const part of match[1]!.split(",").map((token) => token.trim().toLowerCase())) {
    if (CHOSEN_TOOLS.has(part)) return part;
  }
  return undefined;
}

/** Recover the motif from content, or from the title when old content lacks it. */
export function motifFromArtifact(title: string, content: Record<string, unknown>): string {
  if (typeof content.motif === "string" && content.motif.trim()) return content.motif.trim();
  return title.replace(/^Schets:\s*/i, "").replace(/\s*\([^()]*\)\s*$/, "").trim();
}

function parseContent(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readSeed(content: Record<string, unknown>, fallback: number): number {
  return typeof content.seed === "number" && Number.isFinite(content.seed) ? content.seed >>> 0 : fallback;
}

function readPlanner(content: Record<string, unknown>): string | undefined {
  return typeof content.planner === "string" ? content.planner : undefined;
}

/**
 * Upgrade procedural fallback sketches with a plan from Alder's own drawing planner.
 * Successful rows become `planner: "small_model"`; the old fallback content is snapshotted
 * in `fallback_archive` and title, motif, seed, date and chosen tool stay intact.
 * A motif that gets no valid plan keeps its drawing and receives an honest fallback label.
 * A second run is a no-op for upgraded rows and for already-labelled fallback rows.
 */
export async function replanDrawingArtifacts(
  artifacts: ReplanArtifactRow[],
  options: ReplanOptions,
): Promise<ReplanSummary> {
  const nowIso = options.nowIso ?? (() => new Date().toISOString());
  const outcomes: ReplanOutcome[] = [];
  const recentMotifs: string[] = [];
  const recentStyles: string[] = [];
  for (const artifact of artifacts) {
    const parsed = parseContent(artifact.content);
    if (!parsed) continue;
    const motif = motifFromArtifact(artifact.title, parsed);
    if (motif) recentMotifs.push(motif);
    if (typeof parsed.style === "string" && parsed.style.trim()) recentStyles.push(parsed.style.trim());
  }

  for (const artifact of artifacts) {
    const parsed = parseContent(artifact.content);
    if (!parsed) {
      outcomes.push({
        id: artifact.id,
        status: "invalid",
        title: artifact.title,
        motif: artifact.title,
        seed: 0,
      });
      continue;
    }
    const motif = motifFromArtifact(artifact.title, parsed);
    const seed = readSeed(parsed, artifact.id);
    const tool = toolFromTitle(artifact.title) ?? (typeof parsed.tool === "string" ? parsed.tool : undefined);
    const previousPlanner = readPlanner(parsed);
    const base = {
      id: artifact.id,
      title: artifact.title,
      motif,
      seed,
      ...(tool ? { tool } : {}),
      previous_planner: previousPlanner,
    };

    if (previousPlanner === "small_model") {
      outcomes.push({ ...base, status: "already_planned" });
      continue;
    }
    if (previousPlanner !== undefined && previousPlanner !== "fallback") {
      // Unknown provenance: do not overwrite it.
      outcomes.push({ ...base, status: "fallback_kept" });
      continue;
    }
    if (typeof parsed.fallback_label === "string" && !options.retryFailed) {
      outcomes.push({ ...base, status: "fallback_kept" });
      continue;
    }

    const key = normalize(motif);
    let result: DrawingPlanResult;
    try {
      result = await options.planner.plan({
        motif,
        seed,
        recentMotifs: recentMotifs.filter((entry) => normalize(entry) !== key),
        recentStyles: [...recentStyles],
        preferredTool: tool,
        palette: options.palette ?? undefined,
      });
    } catch {
      result = {
        plan: null,
        outcome: "drawing_plan_failed",
        attempted: false,
        model_name: "",
        prompt_tokens: 0,
        completion_tokens: 0,
        latency_ms: 0,
      };
    }
    options.onPlan?.(artifact, result);

    if (result.plan) {
      const built = buildDrawingFromPlan(result.plan, {
        motif,
        seed,
        palette: options.palette ?? undefined,
        tool,
        planner: "small_model",
        created_at: nowIso(),
      });
      const archive: NonNullable<DrawingContent["fallback_archive"]> = {
        previous_planner: previousPlanner ?? "fallback",
        archived_at: nowIso(),
        ...(options.batchId ? { batch_id: options.batchId } : {}),
        content: parsed,
      };
      const next: DrawingContent = {
        ...built,
        motif,
        seed,
        ...(tool ? { tool } : {}),
        planner: "small_model",
        replanned_at: nowIso(),
        fallback_archive: archive,
      };
      const style = next.style?.trim();
      if (style && !recentStyles.some((entry) => normalize(entry) === normalize(style))) {
        recentStyles.unshift(style);
      }
      outcomes.push({ ...base, status: "replanned", planResult: result, content: JSON.stringify(next) });
      continue;
    }

    // Keep the procedural drawing and all of its brush info; only label it honestly.
    const labeled: Record<string, unknown> = {
      ...parsed,
      motif,
      seed,
      ...(tool ? { tool } : {}),
      planner: "fallback",
      fallback_label: "procedural fallback (no model drawing plan)",
    };
    delete labeled.replanned_at;
    outcomes.push({ ...base, status: "fallback_labeled", planResult: result, content: JSON.stringify(labeled) });
  }

  const count = (status: ReplanStatus) => outcomes.filter((outcome) => outcome.status === status).length;
  return {
    outcomes,
    replanned: count("replanned"),
    fallback_labeled: count("fallback_labeled"),
    fallback_kept: count("fallback_kept"),
    already_planned: count("already_planned"),
    invalid: count("invalid"),
  };
}
