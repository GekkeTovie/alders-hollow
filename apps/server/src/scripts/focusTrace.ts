import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, type AppConfig } from "../config";
import { AppDatabase } from "../db/Database";
import { WorldEngine } from "../sim/WorldEngine";
import type { Decision } from "@alders-hollow/shared";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);

// Legacy trace config: the focus block is no longer part of PacingConfig, so read it defensively.
interface FocusDomainLike {
  label: string;
  actions?: string[];
}
interface FocusLike {
  default_minutes?: number;
  min_minutes?: number;
  max_minutes?: number;
  interrupt_needs: Record<string, number>;
  interrupt_labels: Record<string, string>;
  domains: Record<string, FocusDomainLike>;
}
function focusConfigOf(config: AppConfig): FocusLike | undefined {
  return (config.pacing as unknown as { focus?: FocusLike }).focus;
}

interface SessionReport {
  id: string;
  title: string;
  domain: string;
  planned_minutes: number;
  requested_minutes: number;
  started_at: string;
  ended_at: string;
  actual_sec: number;
  ended_reason: string;
  interrupted_by: string | null;
  interrupted_label: string | null;
  actions_completed: number;
  action_logs_during_focus: number;
  pauses_during_focus: number;
  distinct_actions: string[];
  music_or_alchemy_only: boolean;
  median_gap_sec: number;
  actions_per_hour: number;
  goal: string;
  first_actions: string[];
  last_actions: string[];
  pauses_after_focus: number;
  needs_at_interrupt?: Record<string, number>;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function runSession(options: {
  id: string;
  title: string;
  domain: "music" | "alchemy";
  decision: Decision;
  requestedMinutes: number;
  override?: (config: AppConfig) => void;
  maxSeconds: number;
}): SessionReport {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-focus-trace-"));
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: { ...process.env, DATA_DIR: tmpDir, DB_PATH: path.join(tmpDir, "trace.db"), LLM_ENABLED: "false" },
  });
  options.override?.(config);
  const db = new AppDatabase(config);
  try {
    const engine = new WorldEngine(config, db, { nowMs: T0, tickMs: 1000, seed: 7 });
    const outcomeBefore = engine.getLastFocusOutcome();
    engine.applyDecision(options.decision, { source: "small_model" });
    let started = false;
    for (let i = 0; i < 120; i += 1) {
      if (engine.getFocusSession()) {
        started = true;
        break;
      }
      engine.advance(1, { persistEvery: 0 });
    }
    if (!started) throw new Error(`focus did not start for ${options.id}`);
    let ended = false;
    for (let i = 0; i < options.maxSeconds; i += 1) {
      if (!engine.getFocusSession()) {
        ended = true;
        break;
      }
      engine.advance(1, { persistEvery: 0 });
    }
    if (!ended) throw new Error(`focus did not end for ${options.id}`);
    const outcome = engine.getLastFocusOutcome();
    if (!outcome || outcome === outcomeBefore) throw new Error(`no focus outcome for ${options.id}`);
    const needsAtEnd = engine.getNow().needs as unknown as Record<string, number>;

    // Na de sessie een paar minuten doorlopen om te zien dat het tempo weer pauzes geeft.
    engine.advance(240, { persistEvery: 0 });
    const logs = db.listActionLogs({ limit: 3000 });
    const during = logs
      .filter(
        (log) =>
          Date.parse(log.created_at) >= Date.parse(outcome.started_at) &&
          Date.parse(log.created_at) <= Date.parse(outcome.ended_at),
      )
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    const actionLogs = during.filter((log) => log.action_type !== "idle_micro" && log.action_type !== "walk_to");
    const pausesDuring = during.filter((log) => log.action_type === "idle_micro").length;
    const after = logs.filter(
      (log) => Date.parse(log.created_at) > Date.parse(outcome.ended_at) && log.action_type === "idle_micro",
    );
    const names = actionLogs.map((log) => {
      if (log.action_type !== "interact_with_prop") return log.action_type;
      try {
        const payload = JSON.parse(log.payload_json ?? "{}") as { interaction?: string };
        return payload.interaction ?? log.action_type;
      } catch {
        return log.action_type;
      }
    });
    const domain = focusConfigOf(config)?.domains[options.domain];
    const allowed = new Set(domain?.actions ?? []);
    const gaps: number[] = [];
    for (let i = 1; i < actionLogs.length; i += 1) {
      gaps.push((Date.parse(actionLogs[i]!.created_at) - Date.parse(actionLogs[i - 1]!.created_at)) / 1000);
    }
    const spanHours = outcome.actual_sec / 3600;
    return {
      id: options.id,
      title: options.title,
      domain: outcome.domain,
      planned_minutes: outcome.planned_minutes,
      requested_minutes: options.requestedMinutes,
      started_at: outcome.started_at,
      ended_at: outcome.ended_at,
      actual_sec: outcome.actual_sec,
      ended_reason: outcome.ended_reason,
      interrupted_by: outcome.interrupted_by,
      interrupted_label: outcome.interrupted_label,
      actions_completed: outcome.actions_completed,
      action_logs_during_focus: actionLogs.length,
      pauses_during_focus: pausesDuring,
      distinct_actions: [...new Set(names)],
      music_or_alchemy_only: names.every((name) => allowed.has(name)),
      median_gap_sec: round2(median(gaps)),
      actions_per_hour: round2(actionLogs.length / Math.max(0.0001, spanHours)),
      goal: outcome.goal,
      first_actions: names.slice(0, 3),
      last_actions: names.slice(-3),
      pauses_after_focus: after.length,
      ...(outcome.ended_reason === "interrupted" ? { needs_at_interrupt: needsAtEnd } : {}),
    };
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function main(): void {
  const root = process.cwd();
  const outDir = process.argv[2] ?? path.join(root, "docs", "evidence");
  const baseConfig = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

  const musicDecision: Decision = {
    feeling_words: "quiet and ready",
    thought: "A long block for one small motif.",
    moves: [
      {
        action: "compose_small_song",
        target: "sound_corner",
        params: { focus_minutes: 30, focus_goal: "Write a short night motif" },
        why: "Start a focused music block.",
        speech: null,
      },
    ],
  };
  const alchemyDecision: Decision = {
    feeling_words: "steady hands",
    thought: "The workbench is ready for one long study.",
    moves: [
      { action: "enter_building", target: "atelier", params: {}, why: "Go to the workbench.", speech: null },
      {
        action: "interact_with_prop",
        target: "atelier_workbench",
        params: { building_id: "atelier", interaction: "mix_flasks", focus_minutes: 30, focus_goal: "Study one luminous mixture" },
        why: "Start a focused alchemy block.",
        speech: null,
      },
    ],
  };

  const sessions: SessionReport[] = [
    runSession({
      id: "music_30_min",
      title: "Muzieksessie van 30 echte minuten",
      domain: "music",
      decision: musicDecision,
      requestedMinutes: 30,
      maxSeconds: 1900,
    }),
    runSession({
      id: "alchemy_30_min",
      title: "Alchemiesessie van 30 echte minuten",
      domain: "alchemy",
      decision: alchemyDecision,
      requestedMinutes: 30,
      maxSeconds: 2200,
    }),
    runSession({
      id: "music_urgent_hunger",
      title: "Muzieksessie onderbroken door urgente honger",
      domain: "music",
      decision: musicDecision,
      requestedMinutes: 30,
      override: (config) => {
        const focus = focusConfigOf(config);
        if (focus) focus.interrupt_needs.food = 0.66;
      },
      maxSeconds: 1900,
    }),
  ];

  const focusConfig = focusConfigOf(baseConfig);
  const result = {
    generated_at: new Date().toISOString(),
    time_scale_note:
      "De sessies rekenen in echte simtijd (1 tick = 1 seconde). De wereldklok loopt daarnaast 4.7x sneller tijdens waken; de 3x/4.7x wereldtijd blijft ongewijzigd.",
    focus_config: {
      default_minutes: focusConfig?.default_minutes ?? 30,
      min_minutes: focusConfig?.min_minutes ?? 10,
      max_minutes: focusConfig?.max_minutes ?? 60,
      interrupt_needs: focusConfig?.interrupt_needs ?? {},
      interrupt_labels: focusConfig?.interrupt_labels ?? {},
      domains: Object.fromEntries(
        Object.entries(focusConfig?.domains ?? {}).map(([id, domain]) => [id, domain.label]),
      ),
    },
    sessions,
  };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "focus-trace.json"), JSON.stringify(result, null, 2) + "\n");
  const lines = [
    "# Focus-trace: lange blokken in echte tijd",
    "",
    result.time_scale_note,
    "",
    "| sessie | domein | gevraagd | duur echt (s) | einde | onderbroken door | acties | pauzes tijdens | alleen domein | mediaan gat (s) | acties/uur | pauzes erna |",
    "|---|---|---:|---:|---|---|---:|---:|---|---:|---:|---:|",
  ];
  for (const s of sessions) {
    lines.push(
      `| ${s.title} | ${s.domain} | ${s.requested_minutes} min | ${s.actual_sec} | ${s.ended_reason} | ${
        s.interrupted_by ? `${s.interrupted_by} (${s.interrupted_label})` : "-"
      } | ${s.actions_completed} | ${s.pauses_during_focus} | ${s.music_or_alchemy_only ? "ja" : "nee"} | ${s.median_gap_sec} | ${s.actions_per_hour} | ${s.pauses_after_focus} |`,
    );
  }
  lines.push("", "## Bewijs per sessie", "");
  for (const s of sessions) {
    lines.push(`### ${s.title}`);
    lines.push(`- Doel: "${s.goal}" (${s.domain}).`);
    lines.push(`- Start: ${s.started_at}; einde: ${s.ended_at}; duur: ${s.actual_sec} s echte tijd.`);
    lines.push(`- Uitkomst: ${s.ended_reason}${s.interrupted_by ? ` door ${s.interrupted_by} (${s.interrupted_label})` : ""}.`);
    lines.push(`- Acties in de sessie: ${s.actions_completed} (${s.action_logs_during_focus} logs), pauzes tijdens: ${s.pauses_during_focus}.`);
    lines.push(`- Eerste acties: ${s.first_actions.join(", ") || "-"}; laatste: ${s.last_actions.join(", ") || "-"}.`);
    lines.push(`- Alleen acties uit het focusdomein: ${s.music_or_alchemy_only ? "ja" : "nee"}.`);
    lines.push(`- Na afloop: ${s.pauses_after_focus} normale pauze(s) in 240 s.`);
    lines.push("");
  }
  fs.writeFileSync(path.join(outDir, "focus-trace.md"), lines.join("\n"));
  console.log(JSON.stringify({ sessions }, null, 2));
}

main();
