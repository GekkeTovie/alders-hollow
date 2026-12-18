import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { CharacterCoreWithExtensions } from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { MakerProtocolManager, escalationForRequest, makerToneForEscalation } from "../src/brain/MakerProtocolManager";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import {
  FakeEngine,
  FakeLlm,
  chatResult,
  makeConfig,
  makeContext,
  waitFor,
} from "./helpers/brainTestUtils";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const tmpDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-maker-v21-test-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const DRAFT = {
  request_type: "building" as const,
  title: "The Glasshouse",
  channel: "offering_altar" as const,
  reason_boredom: "My star patterns begin to look alike; I miss living, organic forms.",
  first_experiment: "Grow a seed that blooms only at night and draws a new symbol each time.",
  world_fit: "East of the tower, where enough moonlight falls on it.",
};

function makeDb(): { config: AppConfig; db: AppDatabase; cleanup: () => void } {
  const dir = tempDir();
  const config = loadConfig({
    rootDir: ROOT_DIR,
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "maker.db"),
      LLM_ENABLED: "false",
    },
  });
  const db = new AppDatabase(config);
  db.initLockedSheet(config.character.character_sheet_locked);
  return {
    config,
    db,
    cleanup: () => {
      try {
        db.close();
      } catch {
        // already closed
      }
    },
  };
}

class MakerFakeEngine extends FakeEngine {
  makerResponses: { requestId: string; status: "granted" | "declined"; text: string }[] = [];

  applyMakerResponse(requestId: string, status: "granted" | "declined", text: string): boolean {
    this.makerResponses.push({ requestId, status, text });
    return true;
  }
}

describe("v2.1 English character-core Maker blocks", () => {
  it("contains the curiosity_engine and maker_protocol blocks in English", () => {
    const config = loadConfig({ rootDir: ROOT_DIR, doNotLoadEnvFile: true });
    const character = config.character as CharacterCoreWithExtensions;
    expect(character.name).toBe("Alder");
    expect(character.character_sheet_locked.core.length).toBeGreaterThan(0);
    expect(character.evolution_rules.max_long_term_memories).toBe(50);

    expect(character.curiosity_engine?.anti_repetition.saturation_threshold).toBe(3);
    expect(character.curiosity_engine?.anti_repetition.rule).toContain("star-chains");
    expect(character.curiosity_engine?.interest_evolution.current_craft).toEqual([
      "drawing",
      "sound experiments",
      "code alchemy",
    ]);
    expect(character.curiosity_engine?.interest_evolution.latent_sparks).toContain("cartography and mapmaking");
    expect(character.curiosity_engine?.interest_evolution.discovery_rule).toContain("new interests");

    expect(character.maker_protocol?.address_as).toBe("the Maker");
    expect(character.maker_protocol?.cooldown_cycles).toBe(5);
    expect(character.maker_protocol?.max_open_requests).toBe(2);
    expect(character.maker_protocol?.required_fields.join(" ")).toContain("first_experiment");
  });
});

describe("MakerProtocolManager (SQLite v2.1)", () => {
  it("submits requests, enforces cooldown/max-open limits, resolves answers and opens a brain thread", () => {
    const { db, cleanup } = makeDb();
    try {
      const manager = new MakerProtocolManager(db, { cooldownCycles: 5, maxOpenRequests: 2 });
      expect(manager.status(1)).toMatchObject({
        pending_count: 0,
        can_submit: true,
        cooldown_remaining_cycles: 0,
        open_slots: 2,
      });

      const first = manager.submit(DRAFT, 10);
      expect(first.ok).toBe(true);
      expect(first.request).toMatchObject({
        title: "The Glasshouse",
        request_type: "building",
        channel: "offering_altar",
        status: "pending",
        escalation_level: 0,
      });
      expect(db.listBrainThreads({ status: ["open"], limit: 10 }).some((t) => t.title === "The Glasshouse")).toBe(true);

      const blocked = manager.submit({ ...DRAFT, title: "The Clockmaker's Shop" }, 11);
      expect(blocked).toMatchObject({ ok: false, reason: "cooldown" });

      expect(manager.status(14).cooldown_remaining_cycles).toBe(1);
      expect(manager.status(15).can_submit).toBe(true);
      expect(manager.submit({ ...DRAFT, title: "The Clockmaker's Shop" }, 15).ok).toBe(true);

      const resolved = manager.resolve(first.request!.id, "granted", "The glasshouse stands ready.");
      expect(resolved).toMatchObject({ status: "granted", maker_note: "The glasshouse stands ready." });
      expect(manager.list({ status: "granted" }).map((r) => r.title)).toEqual(["The Glasshouse"]);
      const thread = db.listBrainThreads({ status: ["completed", "open"], limit: 20 }).find((t) => t.title === "The Glasshouse");
      expect(thread?.status).toBe("completed");
    } finally {
      cleanup();
    }
  });

  it("escalates pending requests dryly over time instead of whining", () => {
    const base = { status: "pending" as const, created_day: 2, escalation_level: 0 };
    expect(escalationForRequest(base, 2)).toBe(0);
    expect(escalationForRequest(base, 3)).toBe(1);
    expect(escalationForRequest(base, 5)).toBe(2);
    expect(escalationForRequest(base, 8)).toBe(3);
    expect(makerToneForEscalation(3)).toContain("impatient");
    const { db, cleanup } = makeDb();
    try {
      const manager = new MakerProtocolManager(db);
      const created = manager.submit(DRAFT, 2).request!;
      expect(manager.refreshEscalations(8)).toBe(1);
      const pending = manager.pending(8).find((r) => r.id === created.id);
      expect(pending?.escalation_level).toBe(3);
      expect(makerToneForEscalation(pending?.escalation_level ?? 0)).toContain("impatient");
    } finally {
      cleanup();
    }
  });
});

describe("PromptBuilder and DecisionWorker: anti-repetition and Maker Protocol", () => {
  const starHtml = JSON.stringify({
    v: 1,
    type: "code",
    title: "Star Sky",
    description: "A chain of CSS star points.",
    html: "<style>.star{background:radial-gradient(#fff,transparent);box-shadow:0 0 2px #fff}</style>",
  });

  it("includes repetition guidance, saturation and live Maker status in the English prompt", () => {
    const { config, db, cleanup } = makeDb();
    try {
      const manager = new MakerProtocolManager(db);
      expect(manager.submit(DRAFT, 2).ok).toBe(true);
      db.insertArtifact({ kind: "code", title: "Star Sky I", content: starHtml, world_day: 3 });
      db.insertArtifact({ kind: "code", title: "Star Sky II", content: starHtml, world_day: 3 });
      db.insertArtifact({ kind: "code", title: "Star Sky III", content: starHtml, world_day: 3 });

      const builder = new PromptBuilder(config, db);
      const ctx = { ...makeContext(config), world_day: 3 };
      const messages = builder.buildDecisionMessages(ctx);
      const system = messages[0]?.content ?? "";
      expect(system).toContain("## Craft, repetition & Maker");
      expect(system).toContain("star-chains");
      expect(system).toContain("the Maker");
      expect(system).toContain("maker_request");
      expect(system).not.toMatch(/\b(ik|het|een|niet|van|voor|maar)\b/i);

      const payload = JSON.parse(messages[1]?.content ?? "{}") as {
        reflectie: { saturated: boolean; repetition: string | null; latent_sparks: string[]; last_three: { kind: string }[] };
        maker: {
          open: number;
          can_submit: boolean;
          cooldown_remaining_cycles: number;
          pending_requests: { id: string; title: string; tone: string }[];
        };
      };
      expect(payload.reflectie.saturated).toBe(true);
      expect(payload.reflectie.repetition).toContain("same medium (code)");
      expect(payload.reflectie.latent_sparks).toContain("cartography and mapmaking");
      expect(payload.reflectie.last_three.length).toBeGreaterThan(0);
      expect(payload.maker.open).toBe(1);
      expect(payload.maker.can_submit).toBe(false);
      // Cooldown is 5 echte dagen = 15 werelddagcycli bij een 8-urige werelddag; 1 cyclus verbruikt.
      expect(payload.maker.cooldown_remaining_cycles).toBe(14);
      expect(payload.maker.pending_requests[0]).toMatchObject({ title: "The Glasshouse" });
    } finally {
      cleanup();
    }
  });

  it("processes granted/declined answers at the start of the cycle in English and acknowledges them", async () => {
    const { db, cleanup } = makeDb();
    try {
      const manager = new MakerProtocolManager(db);
      const request = manager.submit(DRAFT, 1).request!;
      manager.resolve(request.id, "granted", "The glasshouse stands ready.");
      const config = makeConfig({ LLM_ENABLED: "true", LLM_SMALL_MODEL: "mock-small" });
      const engine = new MakerFakeEngine(config);
      const llm = new FakeLlm(() => chatResult(JSON.stringify({
        feeling_words: "dry and calm",
        thought: "The glasshouse is waiting.",
        moves: [{ action: "walk_to_room", target: "roost", params: { room_id: "roost" }, why: "I will begin.", speech: null }],
      })));
      const worker = new DecisionWorker({
        config,
        store: db,
        engine,
        llmClient: llm,
        sleepConsolidator: { consolidate: async () => ({}) },
      });
      worker.start();
      worker.requestDecision("startup");
      await waitFor(() => engine.applyDecisionCalls.length === 1 && engine.makerResponses.length === 1, 2500, "maker-ack");
      await waitFor(() => !worker.isBusy());

      expect(engine.makerResponses).toHaveLength(1);
      expect(engine.makerResponses[0]).toMatchObject({ requestId: String(request.id), status: "granted" });
      expect(engine.makerResponses[0]?.text).toContain("The Maker granted");
      expect(engine.makerResponses[0]?.text).toContain("The glasshouse stands ready.");
      expect(JSON.parse(db.getKv("maker_ack_ids") ?? "[]")).toContain(request.id);
      const payload = JSON.parse(llm.calls[0]?.messages[1]?.content ?? "{}") as {
        maker: { recent_answers: { id: string; status: string; maker_note: string; tone: string }[] };
      };
      expect(payload.maker.recent_answers[0]).toMatchObject({
        id: request.id,
        status: "granted",
        maker_note: "The glasshouse stands ready.",
      });
      worker.stop();
    } finally {
      cleanup();
    }
  });

  it("submits a maker_request from the decision and enforces cooldown afterwards", async () => {
    const { config, db, cleanup } = makeDb();
    try {
      const engine = new MakerFakeEngine(config);
      const decision = {
        feeling_words: "dry and calm",
        thought: "I will ask the Maker for a glasshouse.",
        moves: [
          { action: "submit_maker_request", target: "offering_altar", params: DRAFT, why: "I want something new.", speech: null },
        ],
        maker_request: DRAFT,
      };
      const llm = new FakeLlm(() => chatResult(JSON.stringify(decision)));
      const worker = new DecisionWorker({
        config,
        store: db,
        engine,
        llmClient: llm,
        sleepConsolidator: { consolidate: async () => ({}) },
      });
      worker.start();
      worker.requestDecision("startup");
      await waitFor(() => db.listMakerRequests().length === 1 && engine.applyDecisionCalls.length === 1, 2500, "maker-submit");
      await waitFor(() => !worker.isBusy());
      const saved = db.listMakerRequests();
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        title: "The Glasshouse",
        status: "pending",
        channel: "offering_altar",
        created_day: 3,
      });
      worker.stop();

      // A second decision on the same day cannot bypass the 5-cycle cooldown.
      const engine2 = new MakerFakeEngine(config);
      const llm2 = new FakeLlm(() => chatResult(JSON.stringify({
        ...decision,
        maker_request: { ...DRAFT, title: "The Observatory" },
      })));
      const worker2 = new DecisionWorker({
        config,
        store: db,
        engine: engine2,
        llmClient: llm2,
        sleepConsolidator: { consolidate: async () => ({}) },
      });
      worker2.start();
      worker2.requestDecision("startup");
      await waitFor(() => engine2.applyDecisionCalls.length === 1, 2500, "second-decision");
      expect(db.listMakerRequests()).toHaveLength(1);
      expect(db.listMakerRequests()[0]?.title).toBe("The Glasshouse");
      worker2.stop();
    } finally {
      cleanup();
    }
  });
});
