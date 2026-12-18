import fs from "node:fs";
import path from "node:path";
import type { TempoTraceLog } from "@alders-hollow/shared";
import { loadConfig } from "../config";
import { TempoController } from "../sim/TempoController";

interface TraceLog extends TempoTraceLog {
  payload_json?: string | null;
}

function readLogs(file: string): TraceLog[] {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as TraceLog[];
  return raw.filter((row) => typeof row.action_type === "string" && typeof row.created_at === "string");
}

function baseDuration(log: TraceLog): number {
  try {
    const payload = log.payload_json ? (JSON.parse(log.payload_json) as Record<string, unknown>) : {};
    const value = Number(payload.duration_sec);
    if (Number.isFinite(value) && value > 0) return value;
  } catch {
    // ignore
  }
  return 30;
}

function replay(logs: TraceLog[], controller: TempoController, profileName: string): { metrics: ReturnType<TempoController["summarizeTempoTrace"]>; simulated: TraceLog[] } {
  const work = logs.filter((log) => log.action_type !== "idle_micro");
  const startMs = work.length > 0 ? Date.parse(work[0]!.created_at) : Date.now();
  let state = controller.initialState(profileName);
  let nowMs = startMs;
  const simulated: TraceLog[] = [];
  let tick = 0;
  for (const log of work) {
    const plan = controller.planAction(log.action_type, baseDuration(log), { profile: profileName });
    state = controller.updateRuntime(state, plan, nowMs);
    simulated.push({
      action_type: log.action_type,
      created_at: new Date(nowMs).toISOString(),
      payload_json: JSON.stringify({ duration_sec: plan.duration_sec, category: plan.category }),
    });
    const pause = controller.pauseFor(state, plan, nowMs, tick);
    nowMs += Math.round(plan.duration_sec * 1000);
    simulated.push({
      action_type: "idle_micro",
      created_at: new Date(nowMs).toISOString(),
      payload_json: JSON.stringify({
        micro_id: pause.micro.id,
        rest: pause.isRest,
        duration_sec: pause.durationSec,
        after_action: log.action_type,
      }),
    });
    nowMs += Math.round(pause.durationSec * 1000);
    tick += 1;
  }
  return { metrics: controller.summarizeTempoTrace(simulated), simulated };
}

function main(): void {
  const root = process.cwd();
  const input = process.argv[2] ?? path.join(root, "docs", "evidence", "live-actions.json");
  const outDir = process.argv[3] ?? path.join(root, "docs", "evidence");
  const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
  const controller = new TempoController(config.pacing);
  const logs = readLogs(input);
  const baseline = controller.summarizeTempoTrace(logs);
  const variants: Record<string, ReturnType<TempoController["summarizeTempoTrace"]>> = {};
  for (const name of Object.keys(config.pacing.profiles)) {
    variants[name] = replay(logs, controller, name).metrics;
  }
  const ranked = Object.entries(variants).sort(
    (a, b) => b[1].tempo_score - a[1].tempo_score || a[1].actions_per_hour - b[1].actions_per_hour,
  );
  const chosen = ranked[0]?.[0] ?? controller.profileName();
  const result = {
    generated_at: new Date().toISOString(),
    source: input,
    logs: logs.length,
    baseline,
    variants,
    chosen_profile: chosen,
    choice_reason:
      "Hoogste tempo_score (rust + aandacht + pauzes), met lagere acties per uur; kies attentive als die wint.",
  };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "tempo-trace.json"), JSON.stringify(result, null, 2) + "\n");
  const lines = [
    "# Tempo-trace: live baseline vs. twee varianten",
    "",
    `Bron: \`${path.relative(root, input)}\` (${logs.length} actielogs).`,
    "",
    "| variant | acties | acties/uur | mediaan gat (s) | p10 gat (s) | pauzes | rust | rustshare | aandachtshare | tempo_score |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  const row = (name: string, m: typeof baseline) =>
    `| ${name} | ${m.actions} | ${m.actions_per_hour} | ${m.median_gap_sec} | ${m.p10_gap_sec} | ${m.pause_count} | ${m.rest_count} | ${m.rest_share} | ${m.attention_share} | ${m.tempo_score} |`;
  lines.push(row("live baseline", baseline));
  for (const [name, metrics] of Object.entries(variants)) lines.push(row(name, metrics));
  lines.push("", `Gekozen variant: **${chosen}**.`, "", result.choice_reason, "");
  fs.writeFileSync(path.join(outDir, "tempo-trace.md"), lines.join("\n"));
  console.log(JSON.stringify({ baseline, variants, chosen_profile: chosen }, null, 2));
}

main();
