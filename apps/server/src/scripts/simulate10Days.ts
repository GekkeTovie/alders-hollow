import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ArtifactKind, RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig } from "../config";
import { AppDatabase } from "../db/Database";
import { WorldEngine } from "../sim/WorldEngine";
import { DecisionWorker } from "../brain/DecisionWorker";

const ARTIFACT_KINDS: ArtifactKind[] = ["drawing", "code", "diary", "music_patch", "compass"];

async function main(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-hollow-10d-"));
  const dbPath = path.join(tmpDir, "simulation.db");
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: dbPath,
      BACKUP_DIR: path.join(tmpDir, "backups"),
      TICK_MS: "1000",
      LLM_ENABLED: "false",
      MIN_DECISION_INTERVAL_MS: "0",
      LOG_LEVEL: "silent",
    },
  });

  // Deze versnelde simulatie draait de klok 12× sneller via day_length_sec (7200 s);
  // productie gebruikt 28800 s = 3× (8 echte uren per werelddag).
  config.character.rhythm.day_length_sec = 7200;

  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  // Vaste starttijd (18:00 Amsterdamse tijd) zodat de versnelde simulatie deterministisch is
  // en niet de echte klok van vandaag volgt (die kan midden in de slaapstand staan).
  const engine = new WorldEngine(config, store, { nowMs: Date.UTC(2026, 11, 16, 17, 0, 0), tickMs: 1000 });
  const worker = new DecisionWorker({
    config,
    store,
    engine,
    onEvent: (_event: RealtimeEvent) => {
      // Geen clients tijdens de versnelde test.
    },
  });

  engine.setCallbacks({
    onDecisionNeeded: (trigger) => worker.requestDecision(trigger),
    onSleepBegan: (worldDay) => worker.requestConsolidation(worldDay),
    onEvent: () => undefined,
  });

  worker.start();

  const ticksPerDay = Math.ceil(config.character.rhythm.day_length_sec);
  const totalTicks = ticksPerDay * 10;
  const chunk = 20;

  console.log(`[simulate10Days] start: ${totalTicks} ticks (~${ticksPerDay} per dag), LLM uitgeschakeld (deterministische fallback)`);

  let elapsed = 0;
  let chunkIndex = 0;
  const startedAt = Date.now();
  while (elapsed < totalTicks) {
    const size = Math.min(chunk, totalTicks - elapsed);
    engine.advance(size, { persistEvery: size });
    elapsed += size;
    chunkIndex += 1;
    await new Promise<void>((resolve) => setImmediate(resolve));
    if (chunkIndex % 5 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  // Geef de worker en slaapconsolidatie de kans om nog openstaande taken af te ronden.
  for (let i = 0; i < 20; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }

  const state = store.getAgentState();
  const artifactsByKind: Record<string, number> = {};
  for (const kind of ARTIFACT_KINDS) artifactsByKind[kind] = store.listArtifacts({ kind, limit: 1000 }).length;
  const actionLogs = store.listActionLogs();
  const now = engine.getNow();
  const balance = now.economy?.balance ?? 0;
  const professionProgress = (now.professions ?? []).map((record) => ({
    profession: record.profession,
    level: record.level,
    xp: record.xp,
  }));
  const craftingActionTypes = [
    "smith_item",
    "repair_item",
    "equip_item",
    "spar",
    "craft_rune",
    "enchant_item",
    "disenchant_item",
    "transfer_rune",
    "sell_item",
    "buy_item",
    "brew_potion",
    "craft_at_station",
  ];

  const summary = {
    elapsed_real_ms: Date.now() - startedAt,
    ticks: engine.getTicks(),
    world_day: state?.world_day ?? engine.getWorldDay(),
    world_minute: state ? Math.round(state.world_minute) : null,
    is_sleeping: Boolean(state?.is_sleeping),
    actions_total: actionLogs.length,
    actions_by_source: actionLogs.reduce<Record<string, number>>((acc, log) => {
      acc[log.decision_source] = (acc[log.decision_source] ?? 0) + 1;
      return acc;
    }, {}),
    actions_by_type: actionLogs.reduce<Record<string, number>>((acc, log) => {
      acc[log.action_type] = (acc[log.action_type] ?? 0) + 1;
      return acc;
    }, {}),
    artifacts_by_kind: artifactsByKind,
    memories_active: store.countActiveMemories(),
    memories_archived: store.countArchivedMemories(),
    beliefs: store.getBeliefs().length,
    causal_learnings: store.getCausalLearnings().length,
    interests: store.getInterests().length,
    self_added_traits: store.getSheetLines({ activeOnly: true }).filter((l) => l.section === "self_added").length,
    llm_calls: store.countLlmCallsToday(engine.getWorldDay()).calls,
    crafting_actions: Object.fromEntries(
      craftingActionTypes.map((type) => [type, actionLogs.filter((log) => log.action_type === type).length]),
    ),
    economy_balance: balance,
    embers_per_day: Math.round((balance / 10) * 100) / 100,
    professions: professionProgress,
  };

  console.log(JSON.stringify(summary, null, 2));

  const ok =
    (artifactsByKind.diary ?? 0) >= 9 &&
    (artifactsByKind.compass ?? 0) >= 9 &&
    (artifactsByKind.drawing ?? 0) > 0 &&
    (artifactsByKind.code ?? 0) > 0 &&
    (artifactsByKind.music_patch ?? 0) > 0 &&
    summary.memories_active > 0 &&
    summary.memories_active <= config.character.evolution_rules.max_long_term_memories &&
    balance >= 0;
  console.log(
    `[simulate10Days] ${ok ? "OK" : "ONVOLDOENDE"}: verwacht >=9 dagboeken/kompassen, tekeningen, code, klank, <=50 actieve herinneringen en een niet-negatief Ember-saldo (${balance}).`,
  );

  engine.stop();
  worker.stop();
  store.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  if (!ok) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error("[simulate10Days] fout:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
