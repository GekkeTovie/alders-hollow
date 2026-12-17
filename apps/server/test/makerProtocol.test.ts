import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MakerRequestsFileSchema,
  type CharacterCoreWithExtensions,
  type CuriosityEngineConfig,
} from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import {
  CuriosityEngine,
  analyzeRepetition,
  mediumOfItem,
  patternOfItem,
  type CuriositySource,
} from "../src/maker/CuriosityEngine";
import { MakerRequestStore } from "../src/maker/MakerRequestStore";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import {
  FakeEngine,
  FakeLlm,
  chatResult,
  makeConfig,
  makeContext,
  makeStore,
  waitFor,
} from "./helpers/brainTestUtils";

const ROOT_DIR = "C:/Users/TovieIT/Projects/alders-hollow";
const tmpDirs: string[] = [];

function tempFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-maker-test-"));
  tmpDirs.push(dir);
  return path.join(dir, "maker-requests.json");
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const DRAFT = {
  type: "building" as const,
  title: "De Glazen Kas",
  channel: "offer_altaar" as const,
  reason_boredom: "Mijn CSS-sterren beginnen op elkaar te lijken. Ik mis levende, organische patronen.",
  first_experiment: "Een zaadje kweken dat alleen 's nachts bloeit en elke nacht een ander symbool tekent.",
  world_fit: "Ten oosten van de Toren, zodat er genoeg maanlicht op valt.",
};

describe("character-core.json uitbreiding", () => {
  it("bevat de curiosity_engine- en maker_protocol-blokken uit de spec naast de bestaande eigenschappen", () => {
    const config = loadConfig({ rootDir: ROOT_DIR, doNotLoadEnvFile: true });
    const character = config.character as CharacterCoreWithExtensions;
    expect(character.name).toBe("Alder");
    expect(character.character_sheet_locked.core.length).toBeGreaterThan(0);
    expect(character.evolution_rules.max_long_term_memories).toBe(50);

    expect(character.curiosity_engine?.anti_repetition.saturation_threshold).toBe(3);
    expect(character.curiosity_engine?.anti_repetition.rule).toContain("sterren-chains");
    expect(character.curiosity_engine?.interest_evolution.current_craft).toEqual(["tekenen", "klank-experimenten", "code-alchemie"]);
    expect(character.curiosity_engine?.interest_evolution.latent_sparks).toContain("cartografie en kaarten maken");
    expect(character.curiosity_engine?.interest_evolution.discovery_rule).toContain("nieuwe interesses");

    expect(character.maker_protocol?.address_as).toBe("de Maker");
    expect(character.maker_protocol?.cooldown_cycles).toBe(5);
    expect(character.maker_protocol?.max_open_requests).toBe(2);
    expect(character.maker_protocol?.required_fields.join(" ")).toContain("first_experiment");
  });
});

describe("maker-requests.json schema", () => {
  it("accepteert de voorbeeldstructuur uit de spec", () => {
    const example = {
      meta: { last_request_cycle: 0, cooldown_cycles: 5, max_open_requests: 2 },
      requests: [
        {
          id: "req-001",
          timestamp: "2026-12-17T23:14:00Z",
          type: "building",
          title: "De Glazen Kas",
          channel: "offer_altaar",
          reason_boredom: "Mijn CSS-sterren beginnen op elkaar te lijken.",
          first_experiment: "Een zaadje kweken dat alleen 's nachts bloeit.",
          world_fit: "Ten oosten van de Toren.",
          status: "pending",
          maker_note: "",
          acknowledged_by_alder: false,
        },
      ],
    };
    const parsed = MakerRequestsFileSchema.safeParse(example);
    expect(parsed.success).toBe(true);
  });

  it("wijst een onbekende status of ontbrekend veld af", () => {
    const bad = MakerRequestsFileSchema.safeParse({
      meta: { last_request_cycle: 0, cooldown_cycles: 5, max_open_requests: 2 },
      requests: [{ id: "req-001", status: "misschien" }],
    });
    expect(bad.success).toBe(false);
  });
});

describe("MakerRequestStore", () => {
  it("dient verzoeken in met oplopende id en houdt max_open_requests en cooldown_cycles bij", () => {
    const filePath = tempFile();
    const store = new MakerRequestStore({
      filePath,
      limits: { cooldownCycles: 5, maxOpenRequests: 2 },
      nowMs: () => Date.parse("2026-12-17T23:14:00Z"),
    });

    expect(store.status(1)).toMatchObject({
      pending_count: 0,
      unacknowledged_count: 0,
      can_submit: true,
      cooldown_remaining_cycles: 0,
      open_slots: 2,
    });

    const first = store.submitRequest(DRAFT, 10);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.request).toMatchObject({
      id: "req-001",
      timestamp: "2026-12-17T23:14:00.000Z",
      type: "building",
      title: "De Glazen Kas",
      channel: "offer_altaar",
      status: "pending",
      maker_note: "",
      acknowledged_by_alder: false,
    });
    expect(first.file.meta.last_request_cycle).toBe(10);

    // Tweede open verzoek mag nog (max 2), maar door de cooldown niet in dezelfde cyclus.
    const blockedByCooldown = store.submitRequest({ ...DRAFT, title: "De Klokkenmakerij" }, 11);
    expect(blockedByCooldown).toMatchObject({ ok: false, reason: "cooldown", cooldown_remaining_cycles: 4 });

    const onDisk = JSON.parse(fs.readFileSync(filePath, "utf8")) as { meta: { last_request_cycle: number }; requests: unknown[] };
    expect(onDisk.requests).toHaveLength(1);
    expect(onDisk.meta.last_request_cycle).toBe(10);
  });

  it("weigert een derde open verzoek ook na de cooldown en telt open slots", () => {
    const filePath = tempFile();
    const store = new MakerRequestStore({ filePath, limits: { cooldownCycles: 5, maxOpenRequests: 2 } });
    expect(store.submitRequest(DRAFT, 10).ok).toBe(true);
    // Zelfde cyclus geblokkeerd door cooldown; zet last_request_cycle terug naar 0 om alleen max_open te testen.
    const file = JSON.parse(fs.readFileSync(filePath, "utf8"));
    file.meta.last_request_cycle = 0;
    file.requests.push({
      ...file.requests[0],
      id: "req-002",
      title: "De Sterrenwacht",
    });
    fs.writeFileSync(filePath, JSON.stringify(file));
    expect(store.status(10)).toMatchObject({ pending_count: 2, open_slots: 0, can_submit: false });
    const third = store.submitRequest({ ...DRAFT, title: "De Drukkerij" }, 10);
    expect(third).toMatchObject({ ok: false, reason: "max_open_requests", pending_count: 2, max_open_requests: 2 });
  });

  it("valideert verplichte velden", () => {
    const store = new MakerRequestStore({ filePath: tempFile() });
    const invalid = store.submitRequest({ type: "tool", title: "X" }, 1);
    expect(invalid.ok).toBe(false);
    if (invalid.ok) return;
    expect(invalid.reason).toBe("validation");
    if (invalid.reason !== "validation") return;
    expect(invalid.issues.map((i) => i.path)).toEqual(expect.arrayContaining(["title", "reason_boredom", "first_experiment", "world_fit"]));
    expect(store.listRequests()).toEqual([]);
  });

  it("verwerkt granted/declined antwoorden, acknowledge en nieuwe cooldown", () => {
    const filePath = tempFile();
    const store = new MakerRequestStore({ filePath, limits: { cooldownCycles: 5, maxOpenRequests: 2 } });
    store.submitRequest(DRAFT, 10);
    const file = JSON.parse(fs.readFileSync(filePath, "utf8"));
    file.meta.last_request_cycle = 0;
    fs.writeFileSync(filePath, JSON.stringify(file));
    expect(store.submitRequest({ ...DRAFT, title: "De Sterrenwacht" }, 10).ok).toBe(true);

    // Pending verzoek kan niet worden geacknowledgeed.
    expect(store.acknowledgeRequest("req-001")).toMatchObject({ ok: false, reason: "not_resolved" });

    const granted = store.reviewRequest("req-001", { status: "granted", makerNote: "De kas staat. Probeer maar." });
    expect(granted).toMatchObject({ ok: true, request: { status: "granted", maker_note: "De kas staat. Probeer maar.", acknowledged_by_alder: false } });
    expect(store.unacknowledgedResponses().map((r) => r.id)).toEqual(["req-001"]);

    const ack = store.acknowledgeRequest("req-001");
    expect(ack).toMatchObject({ ok: true, changed: true, request: { acknowledged_by_alder: true } });
    expect(store.acknowledgeRequest("req-001")).toMatchObject({ ok: true, changed: false });
    expect(store.unacknowledgedResponses()).toEqual([]);

    const declined = store.reviewRequest("req-002", { status: "declined", makerNote: "Nog geen middelen. Gebruik eerst de terminal." });
    expect(declined).toMatchObject({ ok: true, request: { status: "declined", acknowledged_by_alder: false } });
    expect(store.unacknowledgedResponses().map((r) => r.id)).toEqual(["req-002"]);
    expect(store.acknowledgeRequest("req-002")).toMatchObject({ ok: true, changed: true });
    expect(store.reviewRequest("req-002", { status: "pending" as "granted", makerNote: "x" })).toMatchObject({ ok: false, reason: "invalid_status" });
    expect(store.reviewRequest("req-999", { status: "granted", makerNote: "x" })).toMatchObject({ ok: false, reason: "not_found" });

    // Na twee afgehandelde verzoeken zijn er weer open plekken, maar de cooldown loopt nog.
    expect(store.status(11)).toMatchObject({ pending_count: 0, can_submit: false, cooldown_remaining_cycles: 4 });
    const third = store.submitRequest({ ...DRAFT, title: "De Drukkerij" }, 11);
    expect(third).toMatchObject({ ok: false, reason: "cooldown", cooldown_remaining_cycles: 4 });
    // De cooldown loopt vanaf de laatste indiening in het bestand (cyclus 10).
    expect(store.status(15)).toMatchObject({ can_submit: true, cooldown_remaining_cycles: 0 });
    expect(store.submitRequest({ ...DRAFT, title: "De Drukkerij" }, 15).ok).toBe(true);
  });

  it("geeft een duidelijke fout bij kapotte JSON en herstelt de standaard-meta als het bestand ontbreekt", () => {
    const filePath = tempFile();
    const store = new MakerRequestStore({ filePath });
    expect(store.readFile()).toEqual({
      meta: { last_request_cycle: 0, cooldown_cycles: 5, max_open_requests: 2 },
      requests: [],
    });
    fs.writeFileSync(filePath, "{nope");
    expect(() => store.readFile()).toThrow(/geen geldige JSON/);
    fs.writeFileSync(filePath, JSON.stringify({ meta: {}, requests: [] }));
    expect(() => store.readFile()).toThrow(/voldoet niet aan het schema/);
  });
});

describe("CuriosityEngine", () => {
  const config: CuriosityEngineConfig = {
    anti_repetition: {
      rule: "Voer nooit twee keer achter elkaar een vergelijkbaar project uit.",
      saturation_threshold: 3,
      boredom_response: "Benoem je verveling droog en analytisch.",
    },
    interest_evolution: {
      current_craft: ["tekenen"],
      latent_sparks: ["cartografie en kaarten maken", "mechanica en uurwerken"],
      discovery_rule: "Nieuwe interesses mogen.",
    },
  };

  const starCode = (title: string) =>
    JSON.stringify({
      v: 1,
      type: "code",
      title,
      description: "Een sterren-chain van CSS-punten.",
      html: "<div class='stars'></div><style>.stars{box-shadow:0 0 2px #fff}.star{background:radial-gradient(#fff,transparent)}</style>",
    });

  it("herkent herhaalde sterren-chains en herhaalde media in de laatste drie creaties", () => {
    const report = analyzeRepetition(
      [
        { kind: "code", title: "Sterrenhemel I", content: starCode("Sterrenhemel I") },
        { kind: "code", title: "Sterrenhemel II", content: starCode("Sterrenhemel II") },
        { kind: "drawing", title: "Schets: de oude brug", content: JSON.stringify({ motif: "de oude brug" }) },
      ],
      config,
    );
    expect(report.window).toBe(3);
    expect(report.checked).toBe(3);
    expect(report.saturated).toBe(true);
    expect(report.repeated_pattern).toBe("code:sterren-chain");
    expect(report.repeated_medium).toBe("code-brouwsel");
    expect(report.guidance).toContain("Benoem je verveling");
    expect(report.latent_sparks).toEqual(["cartografie en kaarten maken", "mechanica en uurwerken"]);
  });

  it("herkent hetzelfde motief en hetzelfde muziekje", () => {
    const sameMotif = analyzeRepetition(
      [
        { kind: "drawing", title: "Schets: maan", content: JSON.stringify({ motif: "Maan" }) },
        { kind: "drawing", title: "Schets: de maan", content: JSON.stringify({ motif: "de maan" }) },
      ],
      config,
    );
    expect(sameMotif.saturated).toBe(true);
    expect(sameMotif.repeated_pattern).toBe("tekening:maan");

    const sameTune = analyzeRepetition(
      [
        { kind: "music_patch", title: "Klankpatch: nacht I", content: JSON.stringify({ root: "D", scale: "minor", wave: "sine", bpm: 62 }) },
        { kind: "music_patch", title: "Klankpatch: nacht II", content: JSON.stringify({ root: "d", scale: "minor", wave: "sine", bpm: 65 }) },
      ],
      config,
    );
    expect(sameTune.saturated).toBe(true);
    expect(sameTune.repeated_pattern).toBe("klank:d-minor-sine-60");
  });

  it("geeft geen verzadiging bij drie verschillende media zonder herhaald patroon", () => {
    const report = analyzeRepetition(
      [
        { kind: "drawing", title: "Schets: de vijver", content: JSON.stringify({ motif: "de vijver" }) },
        { kind: "code", title: "Klokhuis", content: JSON.stringify({ title: "Klokhuis", description: "een uurwerk met tandwielen", html: "<canvas></canvas>" }) },
        { kind: "music_patch", title: "Klankpatch: mist", content: JSON.stringify({ root: "A", scale: "dorian", wave: "triangle", bpm: 84 }) },
      ],
      config,
    );
    expect(report.saturated).toBe(false);
    expect(report.repeated_medium).toBeNull();
    expect(report.repeated_pattern).toBeNull();
    expect(report.guidance).toBeNull();
  });

  it("classificeert media en patronen ook zonder geldige JSON", () => {
    expect(mediumOfItem({ kind: "draw_in_atelier", title: "iets" })).toBe("tekening");
    expect(mediumOfItem({ kind: "diary", title: "dagboek" })).toBeNull();
    expect(patternOfItem({ kind: "drawing", title: "Schets: de toren", content: "geen json" })).toBe("tekening:toren");
    expect(patternOfItem({ kind: "code", title: "Code: floppy", content: "geen json" })).toBe("code:floppy");
  });

  it("verzamelt recente creaties uit de store en vult aan uit het log", () => {
    const source: CuriositySource = {
      listArtifacts: () => [
        { kind: "code", title: "Sterrenhemel", content: starCode("Sterrenhemel") },
        { kind: "diary", title: "Dagboek 3", content: "tekst" },
      ],
      listActionLogs: () => [
        { action_type: "write_mini_code", payload_json: JSON.stringify({ idea: "sterren" }), created_at: "2026-12-17T22:00:00Z" },
        { action_type: "draw_in_atelier", payload_json: JSON.stringify({ motif: "maan" }), created_at: "2026-12-17T21:00:00Z" },
        { action_type: "speak_aloud", payload_json: null, created_at: "2026-12-17T20:00:00Z" },
      ],
    };
    const engine = new CuriosityEngine(config);
    const items = engine.recentItems(source);
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.kind)).toEqual(["code", "write_mini_code", "draw_in_atelier"]);
    const report = engine.inspect(source);
    expect(report.saturated).toBe(true);
    expect(report.repeated_medium).toBe("code-brouwsel");
    expect(engine.guidance(report)).toContain("Herhaling gezien");
  });
});

class MakerFakeEngine extends FakeEngine {
  makerResponses: { requestId: string; status: "granted" | "declined"; text: string }[] = [];

  applyMakerResponse(requestId: string, status: "granted" | "declined", text: string): boolean {
    this.makerResponses.push({ requestId, status, text });
    return true;
  }
}

describe("PromptBuilder en DecisionWorker: Anti-Herhaling en Maker Protocol", () => {
  const starHtml = JSON.stringify({
    v: 1,
    type: "code",
    title: "Sterrenhemel",
    description: "Een sterren-chain van CSS-punten.",
    html: "<style>.star{background:radial-gradient(#fff,transparent);box-shadow:0 0 2px #fff}</style>",
  });

  it("neemt de Anti-Herhaling-regel, verzadiging en Maker-status op in de prompt", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const maker = new MakerRequestStore({ filePath: tempFile(), limits: { cooldownCycles: 5, maxOpenRequests: 2 } });
    expect(maker.submitRequest(DRAFT, 2).ok).toBe(true);
    store.insertArtifact({ kind: "code", title: "Sterrenhemel I", content: starHtml, world_day: 3 });
    store.insertArtifact({ kind: "code", title: "Sterrenhemel II", content: starHtml, world_day: 3 });

    const builder = new PromptBuilder(config, store, { makerRequests: maker });
    const ctx = makeContext(config);
    const messages = builder.buildDecisionMessages(ctx);
    const system = messages[0]?.content ?? "";
    expect(system).toContain("## Reflectie voor actie (Anti-Herhaling)");
    expect(system).toContain("sterren-chains");
    expect(system).toContain("## Maker Protocol");
    expect(system).toContain("de Maker");
    expect(system).toContain("maker_request");

    const payload = JSON.parse(messages[1]?.content ?? "{}") as {
      reflectie: { verzadigd: boolean; herhaling: string | null; latent_sparks: string[]; laatste_3: { soort: string }[] };
      maker: { open: number; mag_indienen: boolean; cooldown_rest: number; openstaande_verzoeken: { id: string; titel: string }[] };
    };
    expect(payload.reflectie.verzadigd).toBe(true);
    expect(payload.reflectie.herhaling).toBe("code:sterren-chain");
    expect(payload.reflectie.latent_sparks).toContain("cartografie en kaarten maken");
    expect(payload.reflectie.laatste_3.length).toBeGreaterThan(0);
    expect(payload.maker.open).toBe(1);
    expect(payload.maker.mag_indienen).toBe(false);
    expect(payload.maker.cooldown_rest).toBe(4);
    expect(payload.maker.openstaande_verzoeken[0]).toMatchObject({ id: "req-001", titel: "De Glazen Kas" });
  });

  it("verwerkt granted/declined antwoorden aan het begin van de cyclus en acknowledgeert ze", async () => {
    const config = makeConfig();
    const maker = new MakerRequestStore({
      filePath: tempFile(),
      limits: { cooldownCycles: 5, maxOpenRequests: 2 },
      nowMs: () => Date.parse("2026-12-17T23:00:00Z"),
    });
    expect(maker.submitRequest(DRAFT, 1).ok).toBe(true);
    expect(maker.reviewRequest("req-001", { status: "granted", makerNote: "De kas staat klaar." }).ok).toBe(true);

    const engine = new MakerFakeEngine(config);
    const llm = new FakeLlm(() =>
      chatResult(
        JSON.stringify({
          feeling_words: "droog en rustig",
          thought: "De kas wacht.",
          moves: [{ action: "stare_at_pond", target: "pond", params: {}, why: "Ik begin.", speech: "De kas wacht." }],
        }),
      ),
    );
    const worker = new DecisionWorker({
      config,
      store: makeStore(config),
      engine,
      llmClient: llm,
      makerRequests: maker,
      sleepConsolidator: { consolidate: async () => ({}) },
    });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => engine.applyDecisionCalls.length === 1 && maker.listRequests()[0]?.acknowledged_by_alder === true, 2500, "maker-ack");

    expect(engine.makerResponses).toHaveLength(1);
    expect(engine.makerResponses[0]).toMatchObject({ requestId: "req-001", status: "granted" });
    expect(engine.makerResponses[0]?.text).toContain("De Maker keurde");
    expect(engine.makerResponses[0]?.text).toContain("De kas staat klaar.");
    expect(maker.unacknowledgedResponses()).toEqual([]);
    const payload = JSON.parse(llm.calls[0]?.messages[1]?.content ?? "{}") as {
      maker: { antwoorden: { id: string; status: string; maker_note: string; gelezen: boolean }[] };
    };
    expect(payload.maker.antwoorden[0]).toMatchObject({
      id: "req-001",
      status: "granted",
      maker_note: "De kas staat klaar.",
      gelezen: true,
    });
    worker.stop();
  });

  it("dient een maker_request uit de beslissing in en respecteert de cooldown daarna", async () => {
    const config = makeConfig();
    const maker = new MakerRequestStore({ filePath: tempFile(), limits: { cooldownCycles: 5, maxOpenRequests: 2 } });
    const decision = {
      feeling_words: "droog en rustig",
      thought: "Ik vraag de Maker om een kas.",
      moves: [
        { action: "stare_at_pond", target: "pond", params: {}, why: "Ik wil iets nieuws.", speech: "Ik vraag de Maker om een kas." },
      ],
      maker_request: DRAFT,
    };
    const engine = new MakerFakeEngine(config);
    const llm = new FakeLlm(() => chatResult(JSON.stringify(decision)));
    const worker = new DecisionWorker({
      config,
      store: makeStore(config),
      engine,
      llmClient: llm,
      makerRequests: maker,
      sleepConsolidator: { consolidate: async () => ({}) },
    });
    worker.start();
    worker.requestDecision("startup");
    await waitFor(() => maker.listRequests().length === 1 && engine.applyDecisionCalls.length === 1, 2500, "maker-submit");
    expect(maker.listRequests()[0]).toMatchObject({
      id: "req-001",
      title: "De Glazen Kas",
      status: "pending",
      channel: "offer_altaar",
    });
    expect(maker.readFile().meta.last_request_cycle).toBe(3);
    worker.stop();

    // Tweede beslissing in dezelfde cyclus: de cooldown blokkeert een nieuw verzoek.
    const engine2 = new MakerFakeEngine(config);
    const llm2 = new FakeLlm(() =>
      chatResult(JSON.stringify({ ...decision, maker_request: { ...DRAFT, title: "De Sterrenwacht" } })),
    );
    const worker2 = new DecisionWorker({
      config,
      store: makeStore(config),
      engine: engine2,
      llmClient: llm2,
      makerRequests: maker,
      sleepConsolidator: { consolidate: async () => ({}) },
    });
    worker2.start();
    worker2.requestDecision("startup");
    await waitFor(() => engine2.applyDecisionCalls.length === 1, 2500, "tweede beslissing");
    expect(maker.listRequests()).toHaveLength(1);
    expect(maker.listRequests()[0]?.title).toBe("De Glazen Kas");
    worker2.stop();
  });
});
