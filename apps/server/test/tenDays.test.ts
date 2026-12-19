import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findProjectRoot, loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { WorldEngine } from "../src/sim/WorldEngine";
import { EconomyEngine } from "../src/sim/EconomyEngine";

async function waitUntil(predicate: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Time-out bij wachten op ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const GATHER_ACTION_IDS = [
  "gather_herbs",
  "gather_wood",
  "gather_ore",
  "gather_pond_materials",
  "collect_scrap",
  "collect_dew",
  "collect_leaf",
  "scavenge_yard",
];

describe("10 in-world dagen (versnelde integratietest)", () => {
  it(
    "draait 10 slaapcycli met dagboek, kompas, groeiend brein en begrensd geheugen",
    async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-hollow-10d-test-"));
      const config = loadConfig({
        rootDir: findProjectRoot(process.cwd()),
        doNotLoadEnvFile: true,
        env: {
          ...process.env,
          DATA_DIR: tmpDir,
          DB_PATH: path.join(tmpDir, "ten-days.db"),
          BACKUP_DIR: path.join(tmpDir, "backups"),
          TICK_MS: "1000",
          LLM_ENABLED: "false",
          LLM_SMALL_TIMEOUT_MS: "100",
          LLM_BIG_TIMEOUT_MS: "100",
          MIN_DECISION_INTERVAL_MS: "0",
          LOG_LEVEL: "silent",
        },
      });

      // Versnel de testklok via day_length_sec (7200 s = 12×) zodat 10 dagen in enkele seconden lopen.
      // Productie draait op 28800 s = 3× (8 echte uren per werelddag); sim.time.test.ts bewaakt die waarden.
      config.character.rhythm.day_length_sec = 7200;

      const store = new AppDatabase(config);
      store.initLockedSheet(config.character.character_sheet_locked);

      // Begin met 44 zwakke herinneringen, zodat de 50-regel en evictie echt getest worden.
      for (let i = 0; i < 44; i += 1) {
        store.insertMemory({
          text: `Oude zwakke herinnering ${i + 1} aan de vroege avonden.`,
          kind: "episodic",
          strength: 0.12,
          created_day: 1,
        });
      }

      // Vaste avondklok (18:00 CET op 16-12-2026) zodat de test deterministisch wakker start.
      const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
      const engine = new WorldEngine(config, store, { nowMs: T0, tickMs: 1000 });
      const worker = new DecisionWorker({ config, store, engine });
      const sleepDays: number[] = [];
      engine.setCallbacks({
        onDecisionNeeded: (trigger) => worker.requestDecision(trigger),
        onSleepBegan: (worldDay) => {
          sleepDays.push(worldDay);
          worker.requestConsolidation(worldDay);
        },
        onEvent: () => undefined,
      });

      const ticksPerDay = Math.ceil(config.character.rhythm.day_length_sec);
      const totalTicks = ticksPerDay * 10;
      const chunk = 20;

      worker.start();
      try {
        let elapsed = 0;
        let chunkIndex = 0;
        while (elapsed < totalTicks) {
          const size = Math.min(chunk, totalTicks - elapsed);
          // persistEvery 0: alleen in geheugen tijdens de versnelde loop; engine.stop() bewaart de eindstand.
          engine.advance(size, { persistEvery: 0 });
          elapsed += size;
          chunkIndex += 1;
          await new Promise<void>((resolve) => setImmediate(resolve));
          if (chunkIndex % 10 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
        await waitUntil(() => !worker.isBusy() && worker.queueLength() === 0, 5000, "laatste consolidatie/beslissing");
        engine.stop();
        worker.stop();

        const state = store.getAgentState();
        expect(engine.getTicks()).toBeGreaterThanOrEqual(totalTicks);
        expect(engine.getWorldDay()).toBeGreaterThanOrEqual(11);
        expect(state?.world_day).toBe(engine.getWorldDay());
        expect(state?.is_sleeping).toBe(0);

        // Slaapcycli: elke nacht precies een keer. De klok telt om 00:00 over naar de volgende dag,
        // dus de nacht van 18:00 (dag 1) t/m 08:00 wordt geconsolideerd als dag 2; enzovoort t/m dag 11.
        expect(sleepDays.slice(0, 10)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        expect(new Set(sleepDays).size).toBe(sleepDays.length);

        const diaries = store.listArtifacts({ kind: "diary", limit: 100 });
        const compasses = store.listArtifacts({ kind: "compass", limit: 100 });
        expect(diaries.length).toBeGreaterThanOrEqual(10);
        expect(compasses.length).toBeGreaterThanOrEqual(10);
        expect(new Set(diaries.map((d) => d.world_day)).size).toBeGreaterThanOrEqual(10);
        expect(diaries.some((d) => d.title === "Diary — Day 11")).toBe(true);
        expect(diaries.find((d) => d.world_day === 11)?.content).toContain("Day 11");
        expect(compasses.find((c) => c.world_day === 11)?.content.trim().endsWith("?")).toBe(true);

        // Memory: never more than 50 active, partition limits respected, weak old memories archived.
        const maxMemories = config.character.evolution_rules.max_long_term_memories;
        expect(store.countActiveMemories()).toBeLessThanOrEqual(maxMemories);
        expect(store.countArchivedMemories()).toBeGreaterThan(0);
        expect(store.getMemories().every((m) => !m.archived)).toBe(true);
        expect(store.getMemories().filter((m) => (m as { partition?: string }).partition === "episodic").length).toBeLessThanOrEqual(15);

        // Zelf-evoluerend brein: overtuigingen, causaliteit, interesses en 6/30-regel.
        const beliefs = store.getBeliefs();
        expect(beliefs.length).toBeGreaterThanOrEqual(2);
        expect(beliefs.some((b) => b.evidence >= 6)).toBe(true);
        const causal = store.getCausalLearnings();
        expect(causal.length).toBeGreaterThanOrEqual(2);
        expect(causal.some((c) => c.borne_out_count >= 2)).toBe(true);
        const interests = store.getInterests();
        // De grotere wereld (meer locaties en langere wandelingen) spreidt de aandacht:
        // minder topics halen de herhalingsdrempel binnen 10 dagen. Minimaal twee echte interesses.
        expect(interests.length).toBeGreaterThanOrEqual(2);
        expect(interests.some((i) => i.stage === "hobby" || i.stage === "mastery")).toBe(true);

        const selfAdded = store.getSheetLines({ activeOnly: true }).filter((l) => l.section === "self_added" && l.locked === 0);
        expect(selfAdded.length).toBeGreaterThanOrEqual(1);
        expect(selfAdded.every((l) => l.evidence_nights >= config.character.evolution_rules.min_evidence_cycles_to_add_trait)).toBe(true);
        expect(selfAdded.length).toBeLessThanOrEqual(config.character.evolution_rules.max_self_added_traits);

        // Creatieve artifacts uit alle drie de bronnen.
        expect(store.listArtifacts({ kind: "drawing", limit: 1000 }).length).toBeGreaterThan(0);
        expect(store.listArtifacts({ kind: "code", limit: 1000 }).length).toBeGreaterThan(0);
        expect(store.listArtifacts({ kind: "music_patch", limit: 1000 }).length).toBeGreaterThan(0);

        // Autonomie en nul-LLM-aandeel.
        const logs = store.listActionLogs();
        expect(logs.length).toBeGreaterThan(500);
        const workLogs = logs.filter((l) => l.action_type !== "idle_micro");
        const queued = workLogs.filter((l) => l.decision_source === "queued").length;
        expect(queued / workLogs.length).toBeGreaterThan(0.55);
        expect(logs.some((l) => l.decision_source === "fallback")).toBe(true);
        expect(store.countLlmCallsToday(engine.getWorldDay()).calls).toBe(0);
        expect(logs.some((l) => l.action_type === "reply_to_offering")).toBe(false);

        // Fase 6: Alder oogst, ambacht en handelt zelfstandig, zonder herhalingslus.
        const actionCounts = new Map<string, number>();
        for (const log of logs) actionCounts.set(log.action_type, (actionCounts.get(log.action_type) ?? 0) + 1);
        const topActionId = [...actionCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
        expect(actionCounts.get("smith_item") ?? 0).toBeGreaterThan(0);
        expect((actionCounts.get("brew_potion") ?? 0) + (actionCounts.get("craft_at_station") ?? 0)).toBeGreaterThan(0);
        expect(actionCounts.get("sell_item") ?? 0).toBeGreaterThan(0);
        const gatherActions = Array.from(GATHER_ACTION_IDS).filter((id) => (actionCounts.get(id) ?? 0) > 0);
        expect(gatherActions.length).toBeGreaterThanOrEqual(3);
        expect(actionCounts.size).toBeGreaterThanOrEqual(8);
        // Anti-herhalingslus: geen enkele actie domineert meer dan de helft van de log.
        expect((actionCounts.get(topActionId) ?? 0) / logs.length).toBeLessThan(0.5);

        // Economie: ledger klopt met saldo, saldo niet negatief, netto binnen de doelband 15-35 per dag,
        // en Echo koopt per werelddag hooguit 6 items.
        const economy = new EconomyEngine(store, undefined, {
          recipes: config.crafting.recipes,
          runes: config.runes.recipes,
        });
        expect(economy.invariantOk()).toBe(true);
        const balance = economy.balance();
        expect(balance).toBeGreaterThanOrEqual(0);
        const embersPerDay = balance / 10;
        expect(embersPerDay).toBeGreaterThanOrEqual(15);
        expect(embersPerDay).toBeLessThanOrEqual(35);
        const allLedger = economy.ledger(1_000_000);
        const sellsPerDay = new Map<number, number>();
        for (const entry of allLedger) {
          if (String(entry.kind).startsWith("sell")) sellsPerDay.set(entry.day, (sellsPerDay.get(entry.day) ?? 0) + 1);
        }
        for (const count of sellsPerDay.values()) expect(count).toBeLessThanOrEqual(6);

        // Uitkomsten zijn vastgelegd voor het causale model.
        const withOutcome = logs.filter((l) => {
          if (!l.payload_json) return false;
          try {
            const payload = JSON.parse(l.payload_json) as { outcome?: { mood_after?: number } };
            return typeof payload.outcome?.mood_after === "number";
          } catch {
            return false;
          }
        });
        expect(withOutcome.length).toBeGreaterThan(300);
      } finally {
        try {
          worker.stop();
        } catch {
          // negeer
        }
        try {
          engine.stop();
        } catch {
          // negeer
        }
        store.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    },
    360_000,
  );
});
