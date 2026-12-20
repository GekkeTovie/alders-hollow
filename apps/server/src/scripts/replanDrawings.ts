import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { loadConfig } from "../config";
import { LlmClient } from "../brain/LlmClient";
import { DrawingPlanner } from "../brain/DrawingPlanner";
import { replanDrawingArtifacts, type ReplanArtifactRow } from "../brain/DrawingReplanner";

/**
 * Idempotent re-planner for procedural fallback drawings.
 *
 * Usage (from repo root):
 *   pnpm --filter @alders-hollow/server exec tsx src/scripts/replanDrawings.ts --db data/alders-hollow.db --dry-run
 *   pnpm --filter @alders-hollow/server exec tsx src/scripts/replanDrawings.ts --db data/alders-hollow.db --out docs/evidence/replan.json
 *
 * Options:
 *   --db <path>          SQLite database (default: config DB_PATH)
 *   --dry-run            Plan and report only; do not write the database
 *   --ids 304,305        Only these artifact ids
 *   --retry-failed       Retry motifs that already carry a fallback label
 *   --base-url <url>     Override LLM_SMALL_BASE_URL
 *   --model <name>       Override LLM_SMALL_MODEL
 *   --out <file>         Write a JSON report
 */

interface CliOptions {
  db?: string;
  dryRun: boolean;
  ids: Set<number> | null;
  retryFailed: boolean;
  baseUrl?: string;
  model?: string;
  out?: string;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { dryRun: false, ids: null, retryFailed: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const next = () => argv[++i];
    if (arg === "--db") options.db = next();
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--retry-failed") options.retryFailed = true;
    else if (arg === "--base-url") options.baseUrl = next();
    else if (arg === "--model") options.model = next();
    else if (arg === "--out") options.out = next();
    else if (arg === "--ids") {
      const value = next() ?? "";
      options.ids = new Set(
        value
          .split(",")
          .map((part) => Number(part.trim()))
          .filter((id) => Number.isFinite(id) && id > 0),
      );
    }
  }
  return options;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
  const env: NodeJS.ProcessEnv = { ...process.env, LLM_ENABLED: "true" };
  if (options.db) env.DB_PATH = path.resolve(options.db);
  if (options.baseUrl) env.LLM_SMALL_BASE_URL = options.baseUrl;
  if (options.model) env.LLM_SMALL_MODEL = options.model;
  if (!env.LLM_SMALL_TIMEOUT_MS) env.LLM_SMALL_TIMEOUT_MS = "90000";
  const config = loadConfig({ rootDir, env });
  const dbPath = config.dbPath;
  if (!fs.existsSync(dbPath)) throw new Error(`Database not found: ${dbPath}`);

  const db = new Database(dbPath, { readonly: options.dryRun, fileMustExist: true });
  const rows = db
    .prepare("SELECT id, title, content, world_day, created_at FROM artifacts WHERE kind = 'drawing' ORDER BY id ASC")
    .all() as ReplanArtifactRow[];
  const selected = options.ids ? rows.filter((row) => options.ids!.has(row.id)) : rows;

  const llm = new LlmClient(config);
  const planner = new DrawingPlanner({ config, llm });
  const started = new Date().toISOString();
  const plans: Array<Record<string, unknown>> = [];
  const summary = await replanDrawingArtifacts(selected, {
    planner,
    palette: config.town.palette,
    batchId: `replan-${started.slice(0, 10)}`,
    retryFailed: options.retryFailed,
    onPlan: (artifact, result) => {
      plans.push({
        artifact_id: artifact.id,
        motif: artifact.title,
        outcome: result.outcome,
        model_name: result.model_name,
        prompt_tokens: result.prompt_tokens,
        completion_tokens: result.completion_tokens,
        latency_ms: result.latency_ms,
        style: result.plan?.style ?? null,
        ops: result.plan?.ops.length ?? 0,
      });
      console.log(
        `[plan] #${artifact.id} ${result.outcome} ${result.plan ? `ops=${result.plan.ops.length} style="${result.plan.style ?? ""}"` : ""} (${result.prompt_tokens}/${result.completion_tokens} tok, ${result.latency_ms} ms)`,
      );
    },
  });

  const updates = summary.outcomes.filter((outcome) => outcome.content !== undefined);
  if (!options.dryRun && updates.length > 0) {
    const update = db.prepare("UPDATE artifacts SET content = ? WHERE id = ?");
    const tx = db.transaction(() => {
      for (const outcome of updates) update.run(outcome.content, outcome.id);
    });
    tx();
  }
  db.close();

  for (const outcome of summary.outcomes) {
    console.log(
      `[${outcome.status}] #${outcome.id} "${outcome.title}" motif="${outcome.motif}" seed=${outcome.seed}${outcome.tool ? ` tool=${outcome.tool}` : ""}${options.dryRun && outcome.content ? " (dry-run: not written)" : ""}`,
    );
  }
  console.log(
    `SUMMARY ${options.dryRun ? "(dry-run) " : ""}replanned=${summary.replanned} fallback_labeled=${summary.fallback_labeled} fallback_kept=${summary.fallback_kept} already_planned=${summary.already_planned} invalid=${summary.invalid} written=${options.dryRun ? 0 : updates.length}`,
  );

  if (options.out) {
    const outPath = path.resolve(options.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          started_at: started,
          finished_at: new Date().toISOString(),
          db: dbPath,
          dry_run: options.dryRun,
          counts: {
            replanned: summary.replanned,
            fallback_labeled: summary.fallback_labeled,
            fallback_kept: summary.fallback_kept,
            already_planned: summary.already_planned,
            invalid: summary.invalid,
            written: options.dryRun ? 0 : updates.length,
          },
          plans,
          outcomes: summary.outcomes.map((outcome) => ({
            id: outcome.id,
            status: outcome.status,
            title: outcome.title,
            motif: outcome.motif,
            seed: outcome.seed,
            tool: outcome.tool ?? null,
            previous_planner: outcome.previous_planner ?? null,
            outcome: outcome.planResult?.outcome ?? null,
          })),
        },
        null,
        2,
      ),
    );
    console.log(`Report written: ${outPath}`);
  }
}

main().catch((error) => {
  console.error("replanDrawings failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
