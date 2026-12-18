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
    const lockedCount = config.character.character_sheet_locked.core.length +
      config.character.character_sheet_locked.drives.length +
      config.character.character_sheet_locked.quirks.length +
      config.character.character_sheet_locked.fears.length;
    expect(lockedCount).toBeGreaterThanOrEqual(16);
    expect(lines.length).toBe(lockedCount);
    expect(lines.filter((l) => l.locked === 1).length).toBe(lockedCount);
    expect(lines.find((l) => l.section === "core")?.text).toContain("Alder");
    db.initLockedSheet(config.character.character_sheet_locked);
    expect(db.getSheetLines().length).toBe(lockedCount);
    const inserted = db.insertSheetLine({ section: "self_added", text: "Ik vertrouw de vijver.", evidence_nights: 6, last_confirmed_day: 4 });
    expect(inserted.locked).toBe(0);
    expect(inserted.active).toBe(1);
    db.updateSheetLine(inserted.id, { evidence_nights: 7, active: 0 });
    const updated = db.getSheetLines().find((l) => l.id === inserted.id);
    expect(updated?.evidence_nights).toBe(7);
    expect(updated?.active).toBe(0);
    expect(db.getSheetLines({ activeOnly: true }).length).toBe(lockedCount);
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
      speech_expires_at: "2026-12-16T10:00:25.000Z",
      need_rest: 0.4,
      need_curiosity: 0.2,
      need_social: 0.3,
      need_expression: 0.1,
      need_quiet: 0.25,
      need_food: 0.6,
      need_stimulation: 0.55,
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
    const b = db.insertMemory({
      text: "De vijver weerspiegelde de maan.",
      kind: "discovery",
      strength: 0.9,
      created_day: 2,
      meta_json: JSON.stringify({ type: "help_completed", actor: "Merlijn" }),
    });
    expect(db.countActiveMemories()).toBe(2);
    expect(db.getMemories()[0]?.id).toBe(b.id);
    expect(db.getMemories()[0]?.meta_json).toContain("help_completed");
    expect(db.getMemories().find((m) => m.id === a.id)?.meta_json).toBeNull();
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

  it("beheert help_actions, help_effects (idempotent) en visitor_tasks", () => {
    const created = db.insertHelpAction({
      id: "help_1",
      visitor_id: "merlijn",
      kind: "food",
      created_tick: 12,
      target_location: "kitchen_garden",
      payload: { note: "Soep graag" },
      idempotency_key: "key-12345678",
      created_at: "2026-12-17T11:00:00.000Z",
    });
    expect(created).toMatchObject({
      id: "help_1",
      visitor_id: "merlijn",
      kind: "food",
      status: "queued",
      created_tick: 12,
      start_tick: null,
      end_tick: null,
      target_location: "kitchen_garden",
      payload: { note: "Soep graag" },
      applied: false,
      idempotency_key: "key-12345678",
      result_text: null,
    });
    expect(db.getHelpAction("help_1")?.payload).toEqual({ note: "Soep graag" });
    expect(db.getHelpActionByIdempotencyKey("key-12345678")?.id).toBe("help_1");
    expect(db.getHelpAction("help_onbekend")).toBeNull();

    db.insertHelpAction({
      id: "help_2",
      visitor_id: "noor",
      kind: "message",
      status: "active",
      created_tick: 13,
      target_location: "shrine",
      payload: { message: "Hallo" },
      idempotency_key: "key-87654321",
      created_at: "2026-12-17T11:01:00.000Z",
    });
    expect(db.countHelpActions(["queued", "active"])).toBe(2);
    expect(db.countHelpActions(["completed"])).toBe(0);
    expect(db.listHelpActions({ kind: "food" }).map((a) => a.id)).toEqual(["help_1"]);
    expect(db.listHelpActions({ statuses: ["active"] }).map((a) => a.id)).toEqual(["help_2"]);
    expect(db.listHelpActions({ limit: 1 })[0]?.id).toBe("help_2");
    const updated = db.updateHelpAction("help_1", {
      status: "completed",
      start_tick: 14,
      end_tick: 30,
      applied: true,
      result_text: "Dank je.",
    });
    expect(updated).toMatchObject({ status: "completed", start_tick: 14, end_tick: 30, applied: true, result_text: "Dank je." });
    expect(db.updateHelpAction("help_onbekend", { status: "completed" })).toBeNull();

    const first = db.insertHelpEffect({ help_action_id: "help_1", effect_type: "need_food", need_key: "food", delta: 0.45 });
    expect(first.inserted).toBe(true);
    expect(first.effect).toMatchObject({ help_action_id: "help_1", effect_type: "need_food", need_key: "food", delta: 0.45 });
    const duplicate = db.insertHelpEffect({ help_action_id: "help_1", effect_type: "need_food", need_key: "food", delta: 0.45 });
    expect(duplicate.inserted).toBe(false);
    expect(duplicate.effect.id).toBe(first.effect.id);
    expect(db.listHelpEffects("help_1")).toHaveLength(1);

    const task = db.createVisitorTask({
      visitor_id: "merlijn",
      kind: "task",
      title: "Planten water geven",
      payload_json: JSON.stringify({ task_id: "water_plants" }),
    });
    expect(task).toMatchObject({ visitor_id: "merlijn", kind: "task", status: "queued", progress: 0, completed_at: null });
    expect(db.getVisitorTask(task.id)?.title).toBe("Planten water geven");
    db.createVisitorTask({ visitor_id: "merlijn", kind: "project", title: "Atelierproject", progress: 0.25, status: "active" });
    expect(db.listVisitorTasks({ kind: "project" })).toHaveLength(1);
    expect(db.listVisitorTasks({ kind: "task", status: "queued" }).map((t) => t.id)).toEqual([task.id]);
    const done = db.updateVisitorTask(task.id, { status: "completed", progress: 1, completed_at: "2026-12-17T11:10:00.000Z" });
    expect(done).toMatchObject({ status: "completed", progress: 1 });
    expect(done?.completed_at).toBe("2026-12-17T11:10:00.000Z");
    expect(db.updateVisitorTask(9999, { status: "completed" })).toBeNull();
  });

  it("flipt oude needs eenmalig via needs_semantics_v2", () => {
    const state = {
      world_day: 2,
      world_minute: 700,
      is_sleeping: 0,
      current_location: "roost",
      pos_x: 0,
      pos_y: 0,
      pos_z: -12,
      current_action: null,
      action_started_at: null,
      action_ends_at: null,
      thought: "Oud.",
      speech: null,
      need_rest: 0.15,
      need_curiosity: 0.45,
      need_social: 0.3,
      need_expression: 0.35,
      need_quiet: 0.2,
      need_food: 0.5,
      need_stimulation: 0.5,
      mood: -0.2,
      energy: 0.3,
      feeling_words: "moe",
      weather_mood_modifier: 0,
      updated_at: "2026-12-16T10:00:00.000Z",
    };
    db.saveAgentState(state);
    // Doe alsof de vlag ontbreekt (bestaande DB van vóór de uitbreiding).
    db.raw.prepare("DELETE FROM kv WHERE key = ?").run("needs_semantics_v2");
    db.close();
    db = new AppDatabase(config);
    const flipped = db.getAgentState()!;
    expect(flipped.need_rest).toBeCloseTo(0.85, 8);
    expect(flipped.need_curiosity).toBeCloseTo(0.55, 8);
    expect(flipped.need_social).toBeCloseTo(0.7, 8);
    expect(flipped.need_expression).toBeCloseTo(0.65, 8);
    expect(flipped.need_quiet).toBeCloseTo(0.8, 8);
    expect(flipped.need_food).toBeCloseTo(0.5, 8);
    expect(flipped.need_stimulation).toBeCloseTo(0.5, 8);
    expect(db.getKv("needs_semantics_v2")).toBe("1");

    // Een tweede start flipt niet opnieuw.
    db.close();
    db = new AppDatabase(config);
    expect(db.getAgentState()!.need_rest).toBeCloseTo(0.85, 8);
  });
});
