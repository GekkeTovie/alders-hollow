import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { HelpActionRecord, RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { HelpService } from "../src/help/HelpService";
import { WorldEngine } from "../src/sim/WorldEngine";
import type { HelpReactionRequest } from "../src/contracts";
import { makeConfig, makeStore } from "./helpers/brainTestUtils";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0); // 18:00 CET
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    try {
      cleanups.pop()!();
    } catch {
      // opruimen mag de uitslag niet maskeren
    }
  }
});

function serviceHarness() {
  const config = makeConfig();
  const store = makeStore(config);
  let now = T0;
  const service = new HelpService(config, store, () => now);
  return {
    config,
    store,
    service,
    setNow: (ms: number) => {
      now = ms;
    },
  };
}

const CTX = { alderLocation: "roost", sleeping: false, tick: 0 };

describe("HelpService", () => {
  it("valideert payloads per hulpsoort", () => {
    const { config, service } = serviceHarness();
    const food = service.createAction({ kind: "food", payload: { hack: true }, idempotency_key: "validatie-0001" }, CTX);
    expect(food).toMatchObject({ ok: false, status: 400, code: "VALIDATION_ERROR" });
    const gift = service.createAction({ kind: "gift", payload: {}, idempotency_key: "validatie-0002" }, CTX);
    expect(gift).toMatchObject({ ok: false, status: 400, code: "VALIDATION_ERROR" });
    const message = service.createAction({ kind: "message", payload: { message: "   " }, idempotency_key: "validatie-0003" }, CTX);
    expect(message).toMatchObject({ ok: false, status: 400, code: "VALIDATION_ERROR" });
    const tooLong = service.createAction(
      { kind: "message", payload: { message: "x".repeat(config.help.max_message_length + 1) }, idempotency_key: "validatie-0004" },
      CTX,
    );
    expect(tooLong).toMatchObject({ ok: false, status: 400, code: "VALIDATION_ERROR" });
    const task = service.createAction({ kind: "task", payload: { task_id: "bestaat_niet" }, idempotency_key: "validatie-0005" }, CTX);
    expect(task).toMatchObject({ ok: false, status: 400, code: "VALIDATION_ERROR" });
    const project = service.createAction({ kind: "project", payload: { project_id: "bestaat_niet" }, idempotency_key: "validatie-0006" }, CTX);
    expect(project).toMatchObject({ ok: false, status: 400, code: "VALIDATION_ERROR" });
    expect(config.help.actions.food.kind).toBe("food");
  });

  it("maakt hulpacties aan, herhaalt idempotent en handhaaft cooldown en wachtrijlimiet", () => {
    const { config, store, service, setNow } = serviceHarness();
    const first = service.createAction(
      { kind: "food", payload: { note: "Graag soep" }, idempotency_key: "eten-sleutel-01", visitor_id: "merlijn" },
      CTX,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("verwachtte ok");
    expect(first.created).toBe(true);
    expect(first.action).toMatchObject({
      kind: "food",
      visitor_id: "merlijn",
      status: "queued",
      target_location: "kitchen_garden",
      payload: { note: "Graag soep" },
      idempotency_key: "eten-sleutel-01",
      applied: false,
    });
    expect(first.action.id.startsWith("help_")).toBe(true);

    const replay = service.createAction(
      { kind: "food", payload: { note: "Graag soep" }, idempotency_key: "eten-sleutel-01", visitor_id: "merlijn" },
      { ...CTX, alderLocation: "atelier" },
    );
    expect(replay).toMatchObject({ ok: true, created: false });
    if (replay.ok) expect(replay.action.id).toBe(first.action.id);
    expect(store.countHelpActions(["queued"])).toBe(1);

    // Cooldown van 90 seconden op eten.
    setNow(T0 + 30_000);
    const blocked = service.createAction({ kind: "food", payload: {}, idempotency_key: "eten-sleutel-02" }, CTX);
    expect(blocked).toMatchObject({ ok: false, status: 409, code: "HELP_COOLDOWN", retryAfterSeconds: 60 });

    const availableDuring = service.listAvailable({ sleeping: false, missing: [] });
    expect(availableDuring.actions).toHaveLength(6);
    const foodOption = availableDuring.actions.find((a) => a.kind === "food")!;
    expect(foodOption.available).toBe(false);
    expect(foodOption.cooldown_remaining_sec).toBe(60);
    expect(foodOption.reason).toContain("Nog 60 s");
    expect(availableDuring.queue).toEqual({ active: 0, queued: 1, limit: config.help.queue_limit });
    expect(availableDuring.recent).toHaveLength(1);

    // Na de cooldown mag eten opnieuw; de wachtrijlimiet blokkeert daarna een andere soort.
    setNow(T0 + 90_000);
    const second = service.createAction({ kind: "food", payload: {}, idempotency_key: "eten-sleutel-02" }, CTX);
    expect(second).toMatchObject({ ok: true, created: true });
    expect(store.countHelpActions(["queued"])).toBe(2);

    const smallQueue = serviceHarness();
    (smallQueue.config.help as { queue_limit: number }).queue_limit = 1;
    expect(smallQueue.service.createAction({ kind: "food", payload: {}, idempotency_key: "rij-sleutel-01" }, CTX)).toMatchObject({ ok: true });
    const full = smallQueue.service.createAction(
      { kind: "gift", payload: { item_nl: "Een koperen sleutel" }, idempotency_key: "rij-sleutel-02" },
      CTX,
    );
    expect(full).toMatchObject({ ok: false, status: 409, code: "HELP_QUEUE_FULL" });
    const fullList = smallQueue.service.listAvailable({ sleeping: true, missing: [] });
    expect(fullList.actions.every((a) => a.available === false)).toBe(true);
    expect(fullList.sleeping).toBe(true);
    // Gift heeft geen cooldown; de blokkade komt daar puur door de volle wachtrij.
    expect(fullList.actions.find((a) => a.kind === "gift")!.reason).toContain("wachtrij is vol");
  });

  it("maakt offering, visitor_task en project aan en lost doelen op", () => {
    const { config, store, service, setNow } = serviceHarness();

    const message = service.createAction(
      { kind: "message", payload: { message: "Kijk vannacht naar de maan.", visitor_name: "Noor" }, idempotency_key: "bericht-sleutel-01" },
      { ...CTX, alderLocation: "pond" },
    );
    expect(message.ok).toBe(true);
    if (!message.ok) throw new Error("verwachtte ok");
    expect(message.action.target_location).toBe("shrine");
    const offeringId = message.action.payload.offering_id;
    expect(typeof offeringId).toBe("number");
    expect(store.getOffering(offeringId as number)).toMatchObject({
      visitor_name: "Noor",
      message: "Kijk vannacht naar de maan.",
      status: "pending",
    });

    const task = service.createAction(
      { kind: "task", payload: { task_id: "water_plants" }, idempotency_key: "taak-sleutel-01" },
      { ...CTX, alderLocation: "roost" },
    );
    expect(task.ok).toBe(true);
    if (!task.ok) throw new Error("verwachtte ok");
    expect(task.action.target_location).toBe("kitchen_garden");
    const taskId = task.action.payload.visitor_task_id;
    expect(typeof taskId).toBe("number");
    expect(store.getVisitorTask(taskId as number)).toMatchObject({
      kind: "task",
      title: "Watering plants",
      status: "queued",
      progress: 0,
    });
    const taskStatus = service.getStatus(task.action.id)!;
    expect(taskStatus.visitor_task?.id).toBe(taskId);
    expect(taskStatus.effects).toEqual([]);

    const company = service.createAction({ kind: "company", payload: {}, idempotency_key: "gezel-sleutel-01" }, { ...CTX, alderLocation: "archive" });
    expect(company.ok).toBe(true);
    if (company.ok) expect(company.action.target_location).toBe("archive");

    setNow(T0 + 1000);
    const project1 = service.createAction(
      { kind: "project", payload: { project_id: "atelier_project" }, idempotency_key: "project-sleutel-01" },
      CTX,
    );
    expect(project1.ok).toBe(true);
    if (!project1.ok) throw new Error("verwachtte ok");
    expect(project1.action.target_location).toBe("atelier");
    const projectTaskId = project1.action.payload.visitor_task_id;
    expect(typeof projectTaskId).toBe("number");
    expect(store.getVisitorTask(projectTaskId as number)).toMatchObject({ kind: "project", status: "queued", progress: 0 });

    // Een tweede projectbijdrage hergebruikt dezelfde lopende visitor_task.
    setNow(T0 + 200_000);
    const project2 = service.createAction(
      { kind: "project", payload: { project_id: "atelier_project" }, idempotency_key: "project-sleutel-02" },
      CTX,
    );
    expect(project2.ok).toBe(true);
    if (project2.ok) expect(project2.action.payload.visitor_task_id).toBe(projectTaskId);
    expect(store.listVisitorTasks({ kind: "project" })).toHaveLength(1);

    const list = service.listAvailable({ sleeping: false, missing: [] });
    expect(list.tasks.map((t) => t.id)).toEqual(["water_plants", "check_lantern", "sort_archives"]);
    expect(list.projects).toEqual([
      { id: "atelier_project", label: config.help.projects[0]!.label_nl, location: "atelier", progress: 0, steps: 4 },
    ]);
    expect(list.actions.find((a) => a.kind === "message")!.target_location).toBe("shrine");
    expect(list.actions.find((a) => a.kind === "task")!.target_location).toBe("$task");
    expect(service.getStatus("help_onbekend")).toBeNull();
  });
});

interface EngineHarness {
  tmpDir: string;
  config: AppConfig;
  store: AppDatabase;
  engine: WorldEngine;
  service: HelpService;
  events: RealtimeEvent[];
  helpCompleted: HelpReactionRequest[];
}

function makeEngineHarness(options: { nowMs?: number; tickMs?: number } = {}): EngineHarness {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-help-test-"));
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "help.db"),
      LLM_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new WorldEngine(config, store, {
    nowMs: options.nowMs ?? T0,
    tickMs: options.tickMs ?? 1000,
    seed: 42,
  });
  const events: RealtimeEvent[] = [];
  const helpCompleted: HelpReactionRequest[] = [];
  engine.setCallbacks({
    onDecisionNeeded: () => undefined,
    onSleepBegan: () => undefined,
    onEvent: (event) => events.push(event),
    onHelpCompleted: (input) => helpCompleted.push(input),
  });
  const service = new HelpService(config, store, () => options.nowMs ?? T0);
  cleanups.push(() => {
    try {
      engine.stop();
    } catch {
      // negeer
    }
    try {
      store.close();
    } catch {
      // negeer
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  return { tmpDir, config, store, engine, service, events, helpCompleted };
}

function tickUntil(engine: WorldEngine, predicate: () => boolean, label: string, maxTicks = 600): void {
  for (let i = 0; i < maxTicks; i += 1) {
    if (predicate()) return;
    engine.tick();
  }
  if (!predicate()) throw new Error(`Time-out na ${maxTicks} ticks bij wachten op ${label}`);
}

function insertRawHelp(
  store: AppDatabase,
  overrides: Partial<HelpActionRecord> & { id: string; kind: HelpActionRecord["kind"] },
): HelpActionRecord {
  return store.insertHelpAction({
    id: overrides.id,
    visitor_id: overrides.visitor_id ?? "merlijn",
    kind: overrides.kind,
    status: overrides.status ?? "queued",
    created_tick: overrides.created_tick ?? 0,
    target_location: overrides.target_location ?? "roost",
    payload: overrides.payload ?? {},
    idempotency_key: overrides.idempotency_key ?? `key-${overrides.id}`,
    created_at: overrides.created_at ?? new Date(T0).toISOString(),
  });
}

describe("WorldEngine hulpacties", () => {
  it("laat Alder naar de voedselhoek lopen, rondt de hulp af met effecten, herinnering, reactie en callback", () => {
    const h = makeEngineHarness();
    const before = h.engine.getNow();
    expect(before.position.location).toBe("roost");

    const created = h.service.createAction(
      { kind: "food", payload: { note: "Graag soep" }, idempotency_key: "engine-food-01", visitor_id: "merlijn" },
      { alderLocation: "roost", sleeping: false, tick: 0 },
    );
    if (!created.ok) throw new Error(created.message);
    const helpId = created.action.id;

    h.engine.tick();
    expect(h.store.getHelpAction(helpId)!.status).toBe("queued");
    tickUntil(h.engine, () => h.store.getHelpAction(helpId)!.status === "completed", "afgeronde food-hulp");

    const done = h.store.getHelpAction(helpId)!;
    expect(done).toMatchObject({ status: "completed", applied: true, kind: "food", target_location: "kitchen_garden", visitor_id: "merlijn" });
    expect(done.start_tick).not.toBeNull();
    expect(done.end_tick).not.toBeNull();
    expect(h.config.help.actions.food.reaction_nl).toContain(done.result_text);
    expect(h.engine.getNow().position.location).toBe("kitchen_garden");
    expect(h.engine.getNow().doing.action).toBeNull();

    const now = h.engine.getNow();
    expect(now.needs.food).toBeGreaterThan(0.95);
    expect(now.needs.social).toBeGreaterThan(0.7);
    expect(now.speech).toBe(done.result_text);
    expect(now.speech_expires_at).not.toBeNull();
    expect(now.help_actions).toEqual([]);

    const effects = h.store.listHelpEffects(helpId);
    expect(effects).toHaveLength(2);
    expect(effects.map((e) => [e.effect_type, e.need_key, e.delta])).toEqual(
      expect.arrayContaining([
        ["need_food", "food", 0.45],
        ["need_social", "social", 0.05],
      ]),
    );

    const memory = h.store.getMemories().find((m) => m.meta_json?.includes("help_completed"))!;
    expect(memory).toBeDefined();
    expect(memory.kind).toBe("social");
    expect(memory.text).toContain("merlijn");
    const meta = JSON.parse(memory.meta_json!) as {
      type: string;
      actor: string;
      help_action_id: string;
      kind: string;
      effects: Record<string, number>;
      location: string;
    };
    expect(meta).toMatchObject({
      type: "help_completed",
      actor: "merlijn",
      help_action_id: helpId,
      kind: "food",
      effects: { food: 0.45, social: 0.05 },
      location: "kitchen_garden",
    });

    const log = h.store.listActionLogs({ limit: 5 }).find((l) => l.action_type === "help_food")!;
    expect(log).toBeDefined();
    expect(log).toMatchObject({
      target_location: "kitchen_garden",
      decision_source: "queued",
      speech: done.result_text,
      world_day: 1,
    });
    const payload = JSON.parse(log.payload_json!) as Record<string, unknown>;
    expect(payload).toMatchObject({
      help_action_id: helpId,
      help_kind: "food",
      help_actor: "merlijn",
      help_effects: { food: 0.45, social: 0.05 },
      memory_id: memory.id,
    });

    const helpEvent = h.events.find((e) => e.type === "help")!;
    expect(helpEvent).toBeDefined();
    expect((helpEvent.data as { help_action: HelpActionRecord }).help_action.id).toBe(helpId);
    const speechEvent = h.events.find((e) => e.type === "speech" && (e.data as { text?: string }).text === done.result_text)!;
    expect(speechEvent).toBeDefined();
    expect((speechEvent.data as { expires_at?: string }).expires_at).toBeTruthy();
    expect(h.engine.getNow().speech_expires_at).toBe((speechEvent.data as { expires_at?: string }).expires_at);

    expect(h.helpCompleted).toHaveLength(1);
    expect(h.helpCompleted[0]).toMatchObject({
      help_action_id: helpId,
      kind: "food",
      actor: "merlijn",
      effect_summary: h.config.help.actions.food.effect_summary_nl,
      fallback_text: done.result_text,
      note: "Graag soep",
    });

    // Het brein mag de terugvaltekst vervangen zolang die nog zichtbaar is.
    expect(h.engine.applyHelpReaction(helpId, "Dank voor de soep.")).toBe(true);
    expect(h.engine.getNow().speech).toBe("Dank voor de soep.");
    expect(h.store.getHelpAction(helpId)!.result_text).toBe("Dank voor de soep.");
    expect(h.engine.applyHelpReaction("help_onbekend", "Iets.")).toBe(false);

    // Na de TTL is de uitspraak verlopen en mag er geen oude tekst meer worden gezet.
    h.engine.advance(26);
    expect(h.engine.getNow().speech).toBeNull();
    expect(h.engine.getNow().speech_expires_at).toBeNull();
    expect(h.engine.applyHelpReaction(helpId, "Te laat.")).toBe(false);
  });

  it("past een hulpactie met applied=true niet nogmaals toe (geen dubbele effecten of herinneringen)", () => {
    const h = makeEngineHarness();
    const created = h.service.createAction({ kind: "food", payload: {}, idempotency_key: "applied-food-01" }, { alderLocation: "roost", sleeping: false, tick: 0 });
    if (!created.ok) throw new Error(created.message);
    h.store.updateHelpAction(created.action.id, { applied: true, result_text: "Al gegeten." });
    tickUntil(h.engine, () => h.store.getHelpAction(created.action.id)!.status === "completed", "afgeronde hulp");
    expect(h.store.listHelpEffects(created.action.id)).toEqual([]);
    expect(h.store.getMemories()).toEqual([]);
    expect(h.engine.getNow().needs.food).toBeLessThan(0.71);
    expect(h.store.getHelpAction(created.action.id)!.result_text).toBe("Al gegeten.");
    expect(h.engine.getNow().speech).toBe("Al gegeten.");
  });

  it("rondt een taak-hulp af en zet de visitor_task op completed", () => {
    const h = makeEngineHarness();
    const created = h.service.createAction(
      { kind: "task", payload: { task_id: "water_plants" }, idempotency_key: "engine-task-01" },
      { alderLocation: "roost", sleeping: false, tick: 0 },
    );
    if (!created.ok) throw new Error(created.message);
    const visitorTaskId = Number(created.action.payload.visitor_task_id);
    tickUntil(h.engine, () => h.store.getHelpAction(created.action.id)!.status === "completed", "afgeronde taakhulp");
    const task = h.store.getVisitorTask(visitorTaskId)!;
    expect(task).toMatchObject({ kind: "task", status: "completed", progress: 1 });
    expect(task.completed_at).not.toBeNull();
    expect(h.store.listHelpEffects(created.action.id)).toHaveLength(2);
    const log = h.store.listActionLogs({ limit: 50 }).find((l) => l.action_type === "help_task")!;
    expect(log.target_location).toBe("kitchen_garden");
    const memory = h.store.getMemories().find((m) => m.meta_json?.includes("help_completed"))!;
    expect(memory.text).toContain("watering the vegetable garden plants");
  });

  it("maakt bij een message-hulp de offering bewaard met het antwoord van Alder", () => {
    const h = makeEngineHarness();
    const created = h.service.createAction(
      { kind: "message", payload: { message: "Ik denk aan je.", visitor_name: "Noor" }, idempotency_key: "engine-msg-01" },
      { alderLocation: "roost", sleeping: false, tick: 0 },
    );
    if (!created.ok) throw new Error(created.message);
    const offeringId = Number(created.action.payload.offering_id);
    expect(h.store.getOffering(offeringId)).toMatchObject({ status: "pending", visitor_name: "Noor" });
    tickUntil(h.engine, () => h.store.getHelpAction(created.action.id)!.status === "completed", "afgeronde berichthulp");
    const done = h.store.getHelpAction(created.action.id)!;
    const offering = h.store.getOffering(offeringId)!;
    expect(offering.status).toBe("kept");
    expect(offering.agent_reply).toBe(done.result_text);
    expect(offering.reviewed_at).not.toBeNull();
    expect(h.engine.getNow().position.location).toBe("shrine");
    expect(h.engine.getNow().active_offering_count).toBe(0);
    expect(h.helpCompleted[0]).toMatchObject({ kind: "message", actor: "merlijn", note: "Ik denk aan je." });
    const memory = h.store.getMemories().find((m) => m.meta_json?.includes("help_completed"))!;
    expect(memory.text).toBe("merlijn left me a message.");
  });

  it("houdt de social-partitie op zijn limiet wanneer hulpacties direct herinneringen schrijven", () => {
    const h = makeEngineHarness();
    for (let i = 0; i < 12; i += 1) {
      h.store.insertMemory({ text: `Legacy social memory ${i}.`, kind: "social", strength: 0.95, created_day: 1 });
    }
    expect(h.store.getMemoryPartitionCounts().social).toBe(12);
    const created = h.service.createAction({ kind: "food", payload: {}, idempotency_key: "engine-cap-01" }, { alderLocation: "roost", sleeping: false, tick: 0 });
    if (!created.ok) throw new Error(created.message);
    tickUntil(h.engine, () => h.store.getHelpAction(created.action.id)!.status === "completed", "afgeronde hulp met volle partitie");
    const myMemories = h.store.getMemories();
    expect(h.store.getMemoryPartitionCounts().social).toBe(10);
    expect(myMemories.filter((m) => m.kind === "social")).toHaveLength(10);
    expect(h.store.countArchivedMemories()).toBe(2);
    expect(h.store.listMemoryEvictions(10)).toHaveLength(2);
  });

  it("laat het atelierproject in stappen van 0,25 oplopen tot het na vier bijdragen klaar is", () => {
    const h = makeEngineHarness();
    const created = h.service.createAction(
      { kind: "project", payload: { project_id: "atelier_project" }, idempotency_key: "engine-proj-01" },
      { alderLocation: "roost", sleeping: false, tick: 0 },
    );
    if (!created.ok) throw new Error(created.message);
    const taskId = Number(created.action.payload.visitor_task_id);
    for (let i = 2; i <= 4; i += 1) {
      insertRawHelp(h.store, {
        id: `help_project_${i}`,
        kind: "project",
        target_location: "atelier",
        payload: { project_id: "atelier_project", visitor_task_id: taskId },
        created_at: new Date(T0 + i * 1000).toISOString(),
        idempotency_key: `engine-proj-0${i}`,
      });
    }
    const projectLogs = () => h.store.listActionLogs({ limit: 100 }).filter((l) => l.action_type === "help_project");
    tickUntil(h.engine, () => projectLogs().length === 1, "eerste projectstap", 400);
    expect(h.store.getVisitorTask(taskId)).toMatchObject({ status: "queued", progress: 0.25 });
    tickUntil(h.engine, () => projectLogs().length === 4, "vier projectstappen", 1200);
    const task = h.store.getVisitorTask(taskId)!;
    expect(task).toMatchObject({ kind: "project", status: "completed", progress: 1 });
    expect(task.completed_at).not.toBeNull();
    const memories = h.store.getMemories().filter((m) => m.meta_json?.includes('"kind":"project"'));
    expect(memories).toHaveLength(4);
    expect(projectLogs().every((l) => l.target_location === "atelier")).toBe(true);
  });

  it("houdt hulp tijdens slaap in de wachtrij en start pas na 16:00 (Europe/Amsterdam)", () => {
    // 09:00 CET = 08:00 UTC; tickMs 60s zodat 6 uur in 360 ticks past.
    const h = makeEngineHarness({ nowMs: Date.UTC(2026, 11, 17, 8, 0, 0), tickMs: 60_000 });
    expect(h.engine.isSleeping()).toBe(true);
    expect(h.engine.getNow().world.clock).toBe("09:00");
    const action = insertRawHelp(h.store, {
      id: "help_sleep_food",
      kind: "food",
      target_location: "kitchen_garden",
      created_at: new Date(Date.UTC(2026, 11, 17, 8, 0, 0)).toISOString(),
    });
    for (let i = 0; i < 10; i += 1) h.engine.tick();
    expect(h.store.getHelpAction(action.id)!.status).toBe("queued");
    expect(h.engine.getNow().help_actions.map((a) => a.id)).toContain(action.id);

    let guard = 0;
    while (h.engine.isSleeping() && guard < 700) {
      h.engine.tick();
      guard += 1;
    }
    expect(h.engine.isSleeping()).toBe(false);
    expect(h.engine.getNow().world.clock).toBe("16:00");
    expect(h.store.getHelpAction(action.id)!.status).toBe("active");
    expect(["walk_to", "help_food"]).toContain(h.engine.getNow().doing.action);
  });

  it("voert meerdere wachtende hulpacties op volgorde van binnenkomst uit", () => {
    const h = makeEngineHarness();
    const first = insertRawHelp(h.store, { id: "help_queue_1", kind: "food", target_location: "kitchen_garden", created_at: new Date(T0).toISOString() });
    const second = insertRawHelp(h.store, { id: "help_queue_2", kind: "company", target_location: "$alder", created_at: new Date(T0 + 1000).toISOString() });
    const completed: string[] = [];
    h.engine.setCallbacks({
      onDecisionNeeded: () => undefined,
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "action_completed") {
          const data = event.data as { help_action_id?: string | null };
          if (data.help_action_id) completed.push(data.help_action_id);
        }
      },
    });
    tickUntil(
      h.engine,
      () => h.store.getHelpAction(first.id)!.status === "completed" && h.store.getHelpAction(second.id)!.status === "completed",
      "beide hulpen",
      600,
    );
    expect(completed).toEqual([first.id, second.id]);
    expect(h.store.getHelpAction(first.id)!.status).toBe("completed");
    expect(h.store.getHelpAction(second.id)!.status).toBe("completed");
    expect(h.engine.getNow().help_actions).toEqual([]);
  });

  it("bewaart een bezoekersgift als perkament en laat Alder de runen bestuderen", () => {
    const h = makeEngineHarness();
    const created = h.service.createAction(
      {
        kind: "gift",
        payload: { item_nl: "Een vel perkament", note: "Om runen op te oefenen" },
        idempotency_key: "engine-gift-01",
        visitor_id: "merlijn",
      },
      { alderLocation: "roost", sleeping: false, tick: 0 },
    );
    if (!created.ok) throw new Error(created.message);
    tickUntil(h.engine, () => h.store.getHelpAction(created.action.id)!.status === "completed", "afgeronde gift-hulp");

    const raw = (h.store as unknown as { raw: import("better-sqlite3").Database }).raw;
    const row = raw
      .prepare("SELECT item_slug, source, quantity, storage_slot FROM inventory_items WHERE item_slug = 'parchment_paper'")
      .get() as { item_slug: string; source: string; quantity: number; storage_slot: string } | undefined;
    expect(row).toMatchObject({
      item_slug: "parchment_paper",
      source: "visitor_gift",
      quantity: 1,
      storage_slot: "satchel",
    });
    const giftEvent = h.events.find(
      (e) => e.type === "inventory_updated" && (e.data as { source?: string }).source === "visitor_gift",
    );
    expect(giftEvent?.data).toMatchObject({ item_slug: "parchment_paper", quantity: 1, source: "visitor_gift" });

    const beforeNeeds = h.engine.getNow().needs;
    const used = h.engine.applyDecision(
      {
        feeling_words: "curious",
        thought: "I want to study the runes.",
        moves: [
          {
            action: "use_item",
            target: null,
            speech: null,
            params: { item_slug: "parchment_paper" },
            why: "Study the runes on the parchment.",
          },
        ],
      },
      { source: "fallback", trigger: "action_complete" },
    );
    expect(used.accepted).toBe(1);
    tickUntil(
      h.engine,
      () => h.store.listActionLogs({ limit: 20 }).some((l) => l.action_type === "use_item"),
      "perkament gebruikt",
      100,
    );
    const log = h.store.listActionLogs({ limit: 20 }).find((l) => l.action_type === "use_item")!;
    expect(log.speech).not.toBe("Alder studies the runes and glyphs on the Parchment Paper.");
    expect(log.speech?.toLowerCase()).toMatch(/parchment|rune|glyph|ink/);
    const payload = JSON.parse(log.payload_json ?? "{}") as { artifact_id?: number; glyph_motif?: string; used_item_slug?: string };
    expect(payload.used_item_slug).toBe("parchment_paper");
    expect(payload.glyph_motif).toBeTruthy();
    const artifact = h.store.listArtifacts({ limit: 5 }).find((item) => item.id === payload.artifact_id);
    expect(artifact?.title).toMatch(/^Rune sheet: /);
    const afterNeeds = h.engine.getNow().needs;
    expect(afterNeeds.curiosity).toBeGreaterThan(beforeNeeds.curiosity);
    expect(afterNeeds.expression).toBeGreaterThan(beforeNeeds.expression);
  });
});
