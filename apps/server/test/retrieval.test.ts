import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config";
import { ContextRetriever } from "../src/brain/ContextRetriever";
import { AppDatabase } from "../src/db/Database";
import type { WorldStore } from "../src/contracts";
import { makeContext } from "./helpers/brainTestUtils";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("kennis-index (FTS5) en ContextRetriever", () => {
  let tmpDir: string;
  let config: AppConfig;
  let db: AppDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-retrieval-test-"));
    config = loadConfig({
      rootDir: ROOT_DIR,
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

  function seedMemories(): { relevantIds: number[]; irrelevantIds: number[] } {
    const relevantIds: number[] = [];
    const irrelevantIds: number[] = [];
    relevantIds.push(
      db.insertMemory({
        text: "De nachtmarkt staat vol koperen lampen en geurige kruiden tussen de kramen.",
        kind: "discovery",
        strength: 0.8,
        created_day: 2,
      }).id,
    );
    relevantIds.push(
      db.insertMemory({
        text: "Bij de nachtmarkt hoorde ik een oud lied over de maan en de vijver.",
        kind: "social",
        strength: 0.7,
        created_day: 3,
      }).id,
    );
    for (let i = 0; i < 18; i += 1) {
      irrelevantIds.push(
        db.insertMemory({
          text: `Granietblok nummer ${i} lag stil aan de rand van het pad.`,
          kind: "episodic",
          strength: 0.3 + (i % 5) * 0.05,
          created_day: 1,
        }).id,
      );
    }
    return { relevantIds, irrelevantIds };
  }

  it("indexeert herinneringen, karakterblad, overtuigingen en causale lessen en doorzoekt ze met FTS5", () => {
    const { relevantIds, irrelevantIds } = seedMemories();
    db.insertSheetLine({ section: "self_added", text: "Ik voel me thuis bij koperen lampen.", active: true });
    const belief = db.upsertBelief({ text: "Koperen lampen kalmeren me.", confidence: 0.7, evidenceDelta: 2 });
    db.upsertCausalLearning({
      action_type: "browse_stall",
      location_id: "night_market",
      effect_summary: "Koperen lampen bij de nachtmarkt geven prikkels en rust.",
      avg_mood_delta: 0.1,
      avg_energy_delta: 0.05,
      borne_out_count: 3,
    });

    const hit = db.searchKnowledge("nachtmarkt koperen lampen", { kinds: ["memory"], limit: 5 });
    expect(hit.length).toBeGreaterThan(0);
    expect(hit.length).toBeLessThanOrEqual(5);
    expect(hit.every((h) => h.kind === "memory")).toBe(true);
    expect(relevantIds).toContain(Number(hit[0]!.ref_id));
    expect(hit[0]!.score).toBeGreaterThan(0);
    for (let i = 1; i < hit.length; i += 1) expect(hit[i - 1]!.score).toBeGreaterThanOrEqual(hit[i]!.score);
    expect(hit.some((h) => irrelevantIds.includes(Number(h.ref_id)) && /Granietblok/.test(h.summary))).toBe(false);

    const factHits = db.searchKnowledge("koperen lampen", { kinds: ["sheet", "belief", "causal"], limit: 10 });
    expect(factHits.some((h) => h.kind === "belief" && h.ref_id === String(belief.id))).toBe(true);
    expect(factHits.some((h) => h.kind === "causal" && h.ref_id === "browse_stall@night_market")).toBe(true);
    expect(factHits.some((h) => h.kind === "sheet" && /koperen lampen/i.test(h.detail))).toBe(true);
    const causalDetail = db.getKnowledgeDetail("causal", "browse_stall@night_market");
    expect(causalDetail?.title).toBe("browse_stall");
    expect(causalDetail?.detail).toContain("Koperen lampen");
    expect(causalDetail?.detail).toContain("bevestigd 3");
  });

  it("sanitiseert zoekqueries veilig en negeert stopwoorden en korte tokens", () => {
    seedMemories();
    expect(db.searchKnowledge("de het een van ik mijn", { limit: 5 })).toEqual([]);
    expect(db.searchKnowledge("a b c", { limit: 5 })).toEqual([]);
    expect(db.searchKnowledge("", { limit: 5 })).toEqual([]);
    expect(() => db.searchKnowledge('" OR ( * NEAR/ ^ : "', { limit: 5 })).not.toThrow();
    expect(db.searchKnowledge('" OR ( * NEAR/ ^ : "', { limit: 5 })).toEqual([]);
    const normal = db.searchKnowledge("nachtmarkt!!! (lampen) OR", { kinds: ["memory"], limit: 10 });
    expect(normal.length).toBeGreaterThan(0);
  });

  it("houdt de index in sync bij archiveren en updaten van rijen", () => {
    const { relevantIds } = seedMemories();
    const target = relevantIds[0]!;
    expect(db.searchKnowledge("nachtmarkt lampen", { kinds: ["memory"], limit: 5 }).some((h) => Number(h.ref_id) === target)).toBe(true);
    db.updateMemory(target, { archived: 1, archived_at: new Date().toISOString() });
    expect(db.searchKnowledge("nachtmarkt lampen", { kinds: ["memory"], limit: 5 }).some((h) => Number(h.ref_id) === target)).toBe(false);
    expect(db.getKnowledgeDetail("memory", String(target))).toBeNull();

    const line = db.insertSheetLine({ section: "self_added", text: "Ik hou van vuurvliegjes bij het water.", active: true });
    expect(db.searchKnowledge("vuurvliegjes", { kinds: ["sheet"], limit: 5 }).some((h) => h.ref_id === String(line.id))).toBe(true);
    db.updateSheetLine(line.id, { active: 0 });
    expect(db.searchKnowledge("vuurvliegjes", { kinds: ["sheet"], limit: 5 }).some((h) => h.ref_id === String(line.id))).toBe(false);

    const belief = db.upsertBelief({ text: "Regen maakt de paden schoon.", confidence: 0.6, evidenceDelta: 1 });
    db.upsertBelief({ text: "Regen maakt de paden schoon.", confidence: 0.8, evidenceDelta: 1 });
    const beliefHits = db.searchKnowledge("regen paden", { kinds: ["belief"], limit: 5 });
    expect(beliefHits.filter((h) => h.ref_id === String(belief.id))).toHaveLength(1);
  });

  it("houdt de opslag compact, herbouwt idempotent en backfillt na het ontbreken van de FTS-tabel", () => {
    seedMemories();
    db.rebuildKnowledgeIndex();
    const countAfterFirst = Number((db.raw.prepare("SELECT COUNT(*) AS c FROM knowledge_fts").get() as { c: number }).c);
    db.rebuildKnowledgeIndex();
    const countAfterSecond = Number((db.raw.prepare("SELECT COUNT(*) AS c FROM knowledge_fts").get() as { c: number }).c);
    expect(countAfterSecond).toBe(countAfterFirst);
    const source = db.raw
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM memories WHERE archived = 0) +
           (SELECT COUNT(*) FROM character_sheet_lines WHERE active = 1) +
           (SELECT COUNT(*) FROM beliefs) +
           (SELECT COUNT(*) FROM causal_learnings) +
           (SELECT COUNT(*) FROM interest_library) AS c`,
      )
      .get() as { c: number };
    expect(countAfterFirst).toBe(Number(source.c));
    // Geen aparte server of enorme opslag: de index is niet groter dan de bronrijen (ook met de basisbibliotheek ruim onder 160 rijen).
    expect(countAfterFirst).toBeLessThan(160);
    expect(db.searchKnowledge("granietblok", { kinds: ["memory"], limit: 3 }).length).toBe(3);

    // Simuleer een bestaande database waarin de FTS-tabel ontbreekt; heropenen bouwt hem opnieuw op.
    db.raw.exec("DROP TABLE knowledge_fts");
    db.close();
    db = new AppDatabase(config);
    const hits = db.searchKnowledge("nachtmarkt lampen", { kinds: ["memory"], limit: 5 });
    expect(hits.length).toBeGreaterThan(0);
    const rebuilt = Number((db.raw.prepare("SELECT COUNT(*) AS c FROM knowledge_fts").get() as { c: number }).c);
    expect(rebuilt).toBeGreaterThanOrEqual(15);
  });

  it("levert per beslissing alleen korte relevante samenvattingen en markeert herinneringen als recalled", () => {
    const { relevantIds, irrelevantIds } = seedMemories();
    const selfLine = db.insertSheetLine({ section: "self_added", text: "Ik teken het liefst koperen lampen en nachtkramen.", active: true });
    const belief = db.upsertBelief({ text: "Koperen lampen kalmeren me.", confidence: 0.7, evidenceDelta: 1 });
    db.upsertCausalLearning({
      action_type: "browse_stall",
      location_id: "night_market",
      effect_summary: "De nachtmarkt met koperen lampen geeft prikkels.",
      avg_mood_delta: 0.1,
      avg_energy_delta: 0.05,
      borne_out_count: 2,
    });
    const before = new Map(db.getMemories({ limit: 250 }).map((m) => [m.id, m.recalled]));
    const retriever = new ContextRetriever(config, db);
    const ctx = makeContext(config, {
      location: "night_market",
      nearby: ["market_junction", "night_market"],
      recent_moves: [],
      active_requests: [],
      feeling_words: "rustig en oplettend",
    });
    const query = retriever.buildQuery(ctx);
    expect(query).toContain("Night Market");
    expect(query.length).toBeLessThanOrEqual(600);

    const result = retriever.retrieve(ctx, { memoryLimit: 4, factLimit: 5 });
    expect(result.memories.length).toBeGreaterThan(0);
    expect(result.memories.length).toBeLessThanOrEqual(4);
    expect(result.facts.length).toBeLessThanOrEqual(5);
    for (const memory of result.memories) {
      expect(memory.ref).toMatch(/^m:\d+$/);
      expect(memory.summary.length).toBeLessThanOrEqual(140);
      expect(typeof memory.strength).toBe("number");
    }
    expect(result.memories.some((m) => relevantIds.includes(Number(m.ref.slice(2))))).toBe(true);
    expect(result.memories.some((m) => m.ref === `m:${irrelevantIds[0]}`)).toBe(false);
    // Herinneringen zijn als recalled gemarkeerd.
    const recalledId = Number(result.memories[0]!.ref.slice(2));
    const updated = db.getMemories({ limit: 250 }).find((m) => m.id === recalledId)!;
    expect(updated.recalled).toBe((before.get(recalledId) ?? 0) + 1);
    expect(updated.last_recalled_at).not.toBeNull();

    // Feiten: korte samenvattingen, unieke refs, geen gelockte kernregels (die staan al in het karakterblad).
    const lockedIds = new Set(db.getSheetLines().filter((line) => line.locked === 1).map((line) => line.id));
    expect(new Set(result.facts.map((f) => f.ref)).size).toBe(result.facts.length);
    for (const fact of result.facts) {
      expect(fact.summary.length).toBeLessThanOrEqual(140);
      expect(["sheet", "belief", "causal"]).toContain(fact.kind);
      if (fact.kind === "sheet") expect(lockedIds.has(Number(fact.ref.slice(2)))).toBe(false);
    }
    expect(result.facts.some((f) => f.ref === `b:${belief.id}` || f.ref === `s:${selfLine.id}` || f.ref === "c:browse_stall@night_market")).toBe(true);
  });

  it("geeft volledige details alleen voor de opgevraagde refs (max 3, max 400 tekens) en slaat onbekende refs over", () => {
    const longText = "De maan boven de vijver bracht me terug naar de oude stenen brug. ".concat("Ik telde de stenen en hoorde het water. ".repeat(12));
    const longMemory = db.insertMemory({ text: longText, kind: "discovery", strength: 0.9, created_day: 2 });
    const shortMemory = db.insertMemory({ text: "Korte herinnering aan de nachtmarkt.", kind: "social", strength: 0.6, created_day: 3 });
    const thirdMemory = db.insertMemory({ text: "Derde herinnering.", kind: "episodic", strength: 0.5, created_day: 3 });
    const fourthMemory = db.insertMemory({ text: "Vierde herinnering.", kind: "episodic", strength: 0.5, created_day: 3 });
    const belief = db.upsertBelief({ text: "Stilte helpt me denken.", confidence: 0.7, evidenceDelta: 1 });
    const sheet = db.insertSheetLine({ section: "self_added", text: "Ik let op kleine details.", active: true });
    const retriever = new ContextRetriever(config, db);

    const one = retriever.expand([`m:${longMemory.id}`]);
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ ref: `m:${longMemory.id}`, kind: "memory" });
    expect(one[0]!.detail.length).toBeLessThanOrEqual(400);
    expect(one[0]!.detail.length).toBeGreaterThan(140);
    expect(one[0]!.detail.startsWith("De maan boven de vijver")).toBe(true);
    expect(one[0]!.detail.endsWith("…")).toBe(true);

    expect(retriever.expand([`m:${shortMemory.id}`, `b:${belief.id}`, `s:${sheet.id}`])).toHaveLength(3);
    const withUnknown = retriever.expand(["m:999999", "x:3", `m:${shortMemory.id}`, `b:${belief.id}`]);
    expect(withUnknown.map((d) => d.ref)).toEqual([`m:${shortMemory.id}`, `b:${belief.id}`]);
    const capped = retriever.expand([`m:${shortMemory.id}`, `m:${thirdMemory.id}`, `m:${fourthMemory.id}`, `m:${longMemory.id}`]);
    expect(capped).toHaveLength(3);
    expect(capped.map((d) => d.ref)).not.toContain(`m:${longMemory.id}`);

    db.updateMemory(shortMemory.id, { archived: 1, archived_at: new Date().toISOString() });
    expect(retriever.expand([`m:${shortMemory.id}`])).toEqual([]);
  });

  it("houdt de standaardretrieval op maximaal 4 korte herinneringen en 5 korte feiten", () => {
    for (let i = 0; i < 12; i += 1) {
      db.insertMemory({
        text: `Night market lantern memory ${i} with a long tail of words about the stalls and the rain.`,
        kind: "social",
        strength: 0.6,
        created_day: 4,
      });
    }
    for (let i = 0; i < 8; i += 1) {
      db.upsertBelief({ text: `Night market belief ${i} about warm lanterns and quiet rain.`, confidence: 0.5 + i * 0.01, evidenceDelta: 1 });
    }
    const retriever = new ContextRetriever(config, db);
    const ctx = makeContext(config, {
      location: "night_market",
      nearby: ["market_junction", "night_market"],
      recent_moves: [],
      active_requests: [],
      world_day: 5,
    });
    const result = retriever.retrieve(ctx);
    expect(result.memories.length).toBeGreaterThan(0);
    expect(result.memories.length).toBeLessThanOrEqual(4);
    expect(result.facts.length).toBeGreaterThan(0);
    expect(result.facts.length).toBeLessThanOrEqual(5);
    for (const memory of result.memories) expect(memory.summary.length).toBeLessThanOrEqual(140);
    for (const fact of result.facts) expect(fact.summary.length).toBeLessThanOrEqual(140);
  });

  it("werkt met een terugval zonder FTS-methoden op de store", () => {
    const { relevantIds } = seedMemories();
    db.insertSheetLine({ section: "self_added", text: "Ik voel me thuis bij koperen lampen.", active: true });
    db.upsertBelief({ text: "Koperen lampen kalmeren me.", confidence: 0.8, evidenceDelta: 1 });
    const fallbackStore = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "searchKnowledge" || prop === "getKnowledgeDetail") return undefined;
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as WorldStore;
    const retriever = new ContextRetriever(config, fallbackStore);
    const ctx = makeContext(config, {
      location: "night_market",
      nearby: ["market_junction"],
      recent_moves: [],
      active_requests: [],
    });
    const result = retriever.retrieve(ctx, { memoryLimit: 4, factLimit: 5 });
    expect(result.memories.length).toBeGreaterThan(0);
    expect(result.memories.length).toBeLessThanOrEqual(4);
    expect(result.memories.some((m) => relevantIds.includes(Number(m.ref.slice(2))))).toBe(true);
    expect(result.facts.length).toBeGreaterThan(0);
    expect(result.facts.length).toBeLessThanOrEqual(5);
    for (const fact of result.facts) expect(fact.summary.length).toBeLessThanOrEqual(140);
    const expanded = retriever.expand([`m:${relevantIds[0]}`]);
    expect(expanded).toHaveLength(1);
    expect(expanded[0]!.detail).toContain("nachtmarkt");
  });
});
