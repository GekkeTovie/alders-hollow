import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";

describe("AppDatabase", () => {
  let tmpDir: string;
  let config: AppConfig;
  let db: AppDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-db-test-"));
    config = loadConfig({
      doNotLoadEnvFile: true,
      env: {
        ...process.env,
        DATA_DIR: tmpDir,
        DB_PATH: path.join(tmpDir, "test.db"),
        LLM_ENABLED: "false",
      },
    });
    db = new AppDatabase(config);
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // al gesloten
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("opent in WAL-modus en zaait de gelockte character sheet idempotent", () => {
    expect(db.raw.pragma("journal_mode", { simple: true })).toBe("wal");
    const lines = db.getSheetLines();
    expect(lines.length).toBe(13);
    expect(lines.filter((l) => l.locked === 1).length).toBe(13);
    expect(lines.find((l) => l.section === "core")?.text).toContain("Alder");
    db.initLockedSheet(config.character.character_sheet_locked);
    expect(db.getSheetLines().length).toBe(13);
    const inserted = db.insertSheetLine({ section: "self_added", text: "Ik vertrouw de vijver.", evidence_nights: 6, last_confirmed_day: 4 });
    expect(inserted.locked).toBe(0);
    expect(inserted.active).toBe(1);
    db.updateSheetLine(inserted.id, { evidence_nights: 7, active: 0 });
    const updated = db.getSheetLines().find((l) => l.id === inserted.id);
    expect(updated?.evidence_nights).toBe(7);
    expect(updated?.active).toBe(0);
    expect(db.getSheetLines({ activeOnly: true }).length).toBe(13);
  });

  it("bewaart en herstelt agent_state, kv en companion_state", () => {
    expect(db.getAgentState()).toBeNull();
    const state = {
      world_day: 2,
      world_minute: 610.5,
      is_sleeping: 0,
      current_location: "atelier",
      pos_x: -10,
      pos_y: 0,
      pos_z: -4,
      current_action: "draw_in_atelier",
      action_started_at: "2026-12-16T10:00:00.000Z",
      action_ends_at: "2026-12-16T10:01:30.000Z",
      thought: "De lijn moet dunner.",
      speech: "Inkt is ook een soort geduld.",
      need_rest: 0.4,
      need_curiosity: 0.2,
      need_social: 0.3,
      need_expression: 0.1,
      need_quiet: 0.25,
      mood: 0.42,
      energy: 0.2,
      feeling_words: "rustig en oplettend",
      weather_mood_modifier: 0.02,
      updated_at: "2026-12-16T10:00:00.000Z",
    };
    db.saveAgentState(state);
    expect(db.getAgentState()).toEqual(state);
    db.saveAgentState({ ...state, thought: "Bijgewerkt." });
    expect(db.getAgentState()?.thought).toBe("Bijgewerkt.");

    expect(db.getKv("bestaat")).toBeNull();
    db.setKv("bestaat", "ja");
    db.setKv("bestaat", "nog steeds");
    expect(db.getKv("bestaat")).toBe("nog steeds");

    const companion = {
      id: "tik",
      name: "Tik",
      color: "#C88A3B",
      mode: "flipped" as const,
      location: "shrine",
      position: { x: 0, y: 0, z: 2 },
      target_location: null,
      flipped_since_minute: 1100,
    };
    expect(db.getCompanionState()).toBeNull();
    db.saveCompanionState(companion);
    expect(db.getCompanionState()).toEqual(companion);
  });

  it("beheert herinneringen, archivering en tellingen", () => {
    expect(db.countActiveMemories()).toBe(0);
    const a = db.insertMemory({ text: "Eerste briefje bij het altaar.", kind: "social", strength: 0.4, created_day: 1 });
    const b = db.insertMemory({ text: "De vijver weerspiegelde de maan.", kind: "discovery", strength: 0.9, created_day: 2 });
    expect(db.countActiveMemories()).toBe(2);
    expect(db.getMemories()[0]?.id).toBe(b.id);
    expect(db.getMemories({ limit: 1 }).length).toBe(1);
    db.updateMemory(a.id, { recalled: 3, last_recalled_at: "2026-12-16T11:00:00.000Z", strength: 0.6 });
    expect(db.getMemories().find((m) => m.id === a.id)?.recalled).toBe(3);
    db.updateMemory(a.id, { archived: 1, archived_at: "2026-12-16T12:00:00.000Z" });
    expect(db.countActiveMemories()).toBe(1);
    expect(db.countArchivedMemories()).toBe(1);
    expect(db.getMemories().length).toBe(1);
    expect(db.getMemories({ includeArchived: true }).length).toBe(2);
    expect(db.getMemories({ includeArchived: true }).find((m) => m.id === a.id)?.archived).toBe(1);
  });

  it("upsert beliefs, causal learnings en interests", () => {
    const b1 = db.upsertBelief({ text: "De vijver kalmeert mij.", confidence: 0.4, evidenceDelta: 1, updated_at: "2026-12-16T10:00:00.000Z" });
    expect(b1.evidence).toBe(1);
    const b2 = db.upsertBelief({ text: "de vijver kalmeert mij.", confidence: 0.7, evidenceDelta: 2, updated_at: "2026-12-17T10:00:00.000Z" });
    expect(b2.id).toBe(b1.id);
    expect(b2.confidence).toBe(0.7);
    expect(b2.evidence).toBe(3);
    expect(db.getBeliefs().length).toBe(1);

    db.upsertCausalLearning({
      action_type: "stare_at_pond",
      location_id: "pond",
      effect_summary: "Staren bij de vijver kalmeert.",
      avg_mood_delta: 0.12,
      avg_energy_delta: -0.02,
      borne_out_count: 2,
      updated_at: "2026-12-16T10:00:00.000Z",
    });
    const c2 = db.upsertCausalLearning({
      action_type: "stare_at_pond",
      location_id: "pond",
      effect_summary: "Bijgewerkt.",
      avg_mood_delta: 0.15,
      avg_energy_delta: -0.03,
      borne_out_count: 3,
      updated_at: "2026-12-17T10:00:00.000Z",
    });
    expect(c2.borne_out_count).toBe(3);
    expect(db.getCausalLearnings().length).toBe(1);
    expect(db.getCausalLearnings()[0]?.effect_summary).toBe("Bijgewerkt.");

    const i1 = db.upsertInterest({ topic: "water", stage: "interest", momentum: 1, last_touched_day: 2, history_json: "[{\"day\":2}]" });
    const i2 = db.upsertInterest({ topic: "water", stage: "hobby", momentum: 4, last_touched_day: 4, history_json: "[{\"day\":2},{\"day\":4}]" });
    expect(i2.id).toBe(i1.id);
    expect(i2.stage).toBe("hobby");
    db.updateInterest(i2.id, { stage: "mastery", momentum: 8 });
    expect(db.getInterests()[0]?.stage).toBe("mastery");
  });

  it("filtert action_log, telt bronnen en LLM-calls", () => {
    const old = "2026-12-14T10:00:00.000Z";
    const recent = "2026-12-16T10:00:00.000Z";
    db.insertActionLog({ world_day: 1, world_minute: 1090, action_type: "walk_to", target_location: "atelier", decision_source: "small_model", reason_why: "Naar het atelier.", created_at: old });
    db.insertActionLog({ world_day: 3, world_minute: 1100, action_type: "draw_in_atelier", target_location: "atelier", payload_json: '{"outcome":{"mood_delta":0.1}}', reason_why: "Iets maken.", speech: "Inkt.", decision_source: "small_model", model_name: "qwen", prompt_tokens: 100, completion_tokens: 50, latency_ms: 800, created_at: recent });
    db.insertActionLog({ world_day: 3, world_minute: 1110, action_type: "stare_at_pond", target_location: "pond", decision_source: "queued", created_at: recent });
    db.insertActionLog({ world_day: 4, world_minute: 1120, action_type: "speak_aloud", target_location: null, decision_source: "fallback", created_at: recent });

    expect(db.listActionLogs().length).toBe(4);
    expect(db.listActionLogs({ limit: 2 }).length).toBe(2);
    expect(db.listActionLogs({ limit: 2 })[0]?.action_type).toBe("speak_aloud");
    expect(db.listActionLogs({ sinceDay: 3 }).length).toBe(3);
    expect(db.listActionLogs({ day: 3 }).length).toBe(2);
    expect(db.listActionLogs({ sinceIso: "2026-12-15T00:00:00.000Z" }).length).toBe(3);
    expect(db.countActionLogsToday(3)).toBe(2);
    expect(db.countDistinctWorldDays()).toBe(3);
    const sources = db.countDecisionSourcesSince("2026-12-15T00:00:00.000Z");
    expect(sources.find((s) => s.source === "small_model")?.count).toBe(1);
    expect(sources.find((s) => s.source === "queued")?.count).toBe(1);
    expect(sources.find((s) => s.source === "fallback")?.count).toBe(1);

    db.insertLlmCall({ world_day: 3, tier: "small", model_name: "qwen", prompt_tokens: 120, completion_tokens: 40, latency_ms: 700, ok: true, outcome: "accepted", created_at: recent });
    db.insertLlmCall({ world_day: 3, tier: "big", model_name: "qwen", prompt_tokens: 500, completion_tokens: 200, latency_ms: 3000, ok: true, outcome: "consolidated", created_at: recent });
    db.insertLlmCall({ world_day: 3, tier: "small", model_name: "qwen", prompt_tokens: 10, completion_tokens: 0, latency_ms: 35, ok: false, outcome: "timeout", created_at: recent });
    expect(db.countLlmCallsToday(3)).toEqual({ calls: 3, prompt: 630, completion: 240 });
    expect(db.listLlmCallsSince("2026-12-15T00:00:00.000Z").length).toBe(3);
    expect(db.listLlmCallsSince("2026-12-15T00:00:00.000Z")[0]?.ok).toBe(0);
  });

  it("beheert offerings, waiting room, artifacts", () => {
    const o = db.createOffering({ visitor_name: "Merlijn", message: "Kun je een tekening van de maan maken?", attachment_url: "https://example.com/a" });
    expect(o.status).toBe("pending");
    expect(db.countPendingOfferings()).toBe(1);
    expect(db.countOfferings()).toBe(1);
    expect(db.getOffering(o.id)?.visitor_name).toBe("Merlijn");
    expect(db.listOfferings({ status: "pending" }).length).toBe(1);
    expect(db.listOfferings({ status: "kept" }).length).toBe(0);
    const updated = db.updateOffering(o.id, { status: "kept", agent_reply: "Morgen, bij het ochtendgloren.", reviewed_at: "2026-12-16T12:00:00.000Z" });
    expect(updated.status).toBe("kept");
    expect(updated.agent_reply).toContain("Morgen");
    expect(db.countPendingOfferings()).toBe(0);

    const task = db.createWaitingRoomTask({ offering_id: o.id, requester_name: "Merlijn", task_summary: "Tekening van de maan", status: "accepted" });
    expect(task.status).toBe("accepted");
    expect(db.listWaitingRoomTasks().length).toBe(1);
    db.updateWaitingRoomTask(task.id, { status: "completed" });
    expect(db.listWaitingRoomTasks()[0]?.status).toBe("completed");

    const drawing = db.insertArtifact({ kind: "drawing", title: "Maan", content: '{"v":1}', world_day: 3 });
    const diary = db.insertArtifact({ kind: "diary", title: "Dagboek — dag 3", content: "Vandaag...", world_day: 3 });
    expect(db.countArtifacts()).toBe(2);
    expect(db.getArtifact(drawing.id)?.title).toBe("Maan");
    expect(db.getLatestArtifact("diary")?.id).toBe(diary.id);
    expect(db.getLatestArtifact("compass")).toBeNull();
    expect(db.listArtifacts({ kind: "drawing" }).length).toBe(1);
    expect(db.listArtifacts({ limit: 1 })[0]?.id).toBe(diary.id);
  });
});
