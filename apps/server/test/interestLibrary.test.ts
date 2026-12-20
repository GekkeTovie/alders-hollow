import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CANONICAL_LOCATION_IDS } from "@alders-hollow/shared";
import { loadConfig, loadInterestLibrary, type AppConfig } from "../src/config";
import { ContextRetriever } from "../src/brain/ContextRetriever";
import { InterestManager } from "../src/brain/InterestManager";
import { AppDatabase } from "../src/db/Database";
import { FakeBrainStore } from "./helpers/brainFakeStore";

const configDir = fs.existsSync(path.resolve(process.cwd(), "config", "interest-library.json"))
  ? path.resolve(process.cwd(), "config")
  : path.resolve(process.cwd(), "apps", "server", "config");
const ROOT_DIR = path.resolve(configDir, "..", "..", "..");

describe("interest library config", () => {
  it("is compact, English, extensible and references valid places and actions", () => {
    const readFile = (fileName: string) =>
      JSON.parse(fs.readFileSync(path.join(configDir, fileName), "utf8")) as {
        version: number;
        entries: Array<{
          id: string;
          topic: string;
          summary: string;
          detail: string;
          locations: string[];
          actions: string[];
          tags: string[];
          spark: string;
        }>;
      };
    const files = [readFile("interest-library.json"), readFile("base-library.json")];
    const raw = files[0]!;
    const mergedEntries = files.flatMap((file) => file.entries);
    const town = JSON.parse(fs.readFileSync(path.join(configDir, "town-layout.json"), "utf8")) as {
      locations: Array<{ actions: Array<{ id: string }> }>;
      global_actions: Array<{ id: string }>;
    };
    const validActions = new Set([
      ...town.locations.flatMap((loc) => loc.actions.map((action) => action.id)),
      ...town.global_actions.map((action) => action.id),
    ]);
    const collectActions = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const item of node) collectActions(item);
        return;
      }
      if (!node || typeof node !== "object") return;
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key === "actions" && Array.isArray(value)) {
          for (const item of value) validActions.add(typeof item === "string" ? item : String((item as { id?: string })?.id ?? ""));
        }
        collectActions(value);
      }
    };
    collectActions(JSON.parse(fs.readFileSync(path.join(configDir, "building-interiors.json"), "utf8")));
    expect(raw.version).toBe(1);
    expect(raw.entries.length).toBeGreaterThanOrEqual(28);
    expect(raw.entries.length).toBeLessThanOrEqual(40);
    expect(new Set(raw.entries.map((e) => e.id)).size).toBe(raw.entries.length);
    expect(new Set(raw.entries.map((e) => e.topic)).size).toBe(raw.entries.length);
    expect(new Set(mergedEntries.map((e) => e.id)).size).toBe(mergedEntries.length);
    expect(new Set(mergedEntries.map((e) => e.topic)).size).toBe(mergedEntries.length);
    for (const entry of mergedEntries) {
      expect(entry.id).toMatch(/^[a-z0-9_]+$/);
      expect(entry.summary.length).toBeGreaterThan(10);
      expect(entry.summary.length).toBeLessThanOrEqual(70);
      expect(entry.detail.length).toBeGreaterThanOrEqual(140);
      expect(entry.detail.length).toBeLessThanOrEqual(260);
      expect(entry.spark.length).toBeGreaterThan(10);
      expect(entry.tags.length).toBeGreaterThanOrEqual(3);
      expect(entry.tags.length).toBeLessThanOrEqual(5);
      for (const loc of entry.locations) expect(CANONICAL_LOCATION_IDS).toContain(loc);
      for (const action of entry.actions) expect(validActions.has(action), `${entry.id}: ${action}`).toBe(true);
      // English-only library (no Dutch diacritics or obvious Dutch function words).
      expect(/\b(het|een|niet|van|voor|maar|zijn|wordt|naar|ook|nog|wel|geen|mijn|jouw)\b/i.test(`${entry.summary} ${entry.detail}`)).toBe(false);
    }
    const loaded = loadInterestLibrary(ROOT_DIR);
    expect(loaded.length).toBe(mergedEntries.length);
  });
});

describe("interest library database + FTS retrieval", () => {
  let tmpDir: string;
  let config: AppConfig;
  let db: AppDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-interest-test-"));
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
      // already closed
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("seeds the compact library and serves summaries now, details on demand via i:<id>", () => {
    const rows = db.listInterestLibrary();
    expect(rows.length).toBe(config.interestLibrary.length);
    const entry = db.getInterestLibraryEntry("mycology");
    expect(entry?.topic).toBe("mycology");
    expect(entry?.summary.length).toBeLessThanOrEqual(70);

    // Summary-first search in FTS; detail is present only when requested.
    const hits = db.searchKnowledge("mushroom spore prints", { kinds: ["interest"], limit: 3 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.kind).toBe("interest");
    expect(hits[0]!.summary.length).toBeLessThanOrEqual(180);
    const detail = db.getKnowledgeDetail("interest", "mycology");
    expect(detail?.detail).toContain("Fungi");

    const retriever = new ContextRetriever(config, db);
    const expanded = retriever.expand(["i:mycology"]);
    expect(expanded).toHaveLength(1);
    expect(expanded[0]!.ref).toBe("i:mycology");
    expect(expanded[0]!.kind).toBe("interest");
    expect(expanded[0]!.detail).toContain("Fungi");
    expect(retriever.expand(["i:unknown_entry"])).toEqual([]);

    // FTS index count matches all source rows (including the library) after a rebuild.
    db.rebuildKnowledgeIndex();
    const indexed = Number((db.raw.prepare("SELECT COUNT(*) AS c FROM knowledge_fts").get() as { c: number }).c);
    const source = Number(
      (
        db.raw
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM memories WHERE archived = 0) +
               (SELECT COUNT(*) FROM character_sheet_lines WHERE active = 1) +
               (SELECT COUNT(*) FROM beliefs) +
               (SELECT COUNT(*) FROM causal_learnings) +
               (SELECT COUNT(*) FROM interest_library) AS c`,
          )
          .get() as { c: number }
      ).c,
    );
    expect(indexed).toBe(source);
  });

  it("syncs the richer locked sheet into an existing database without touching self-added traits", () => {
    const oldLine = "You are Alder, a small alchemy owl who lives in Alder's Hollow, a quiet 3D town at the edge of the internet.";
    const selfAdded = db.insertSheetLine({
      section: "self_added",
      text: "I keep a small notebook of moss patterns.",
      locked: false,
      evidence_nights: 6,
      last_confirmed_day: 4,
      active: true,
    });
    // Simulate a pre-upgrade database: only one old locked line and a stale locked line.
    db.raw.prepare("UPDATE character_sheet_lines SET active = 0 WHERE locked = 1").run();
    db.raw
      .prepare(
        `INSERT INTO character_sheet_lines (section, text, locked, evidence_nights, last_confirmed_day, created_at, active)
         VALUES ('core', 'Old retired locked rule that is no longer in config.', 1, 0, NULL, ?, 1)`,
      )
      .run(new Date().toISOString());
    db.raw.prepare("UPDATE character_sheet_lines SET active = 1 WHERE locked = 1 AND text = ?").run(oldLine);
    db.close();

    db = new AppDatabase(config);
    const activeLocked = db.getSheetLines({ activeOnly: true }).filter((line) => line.locked === 1);
    const expected =
      config.character.character_sheet_locked.core.length +
      config.character.character_sheet_locked.drives.length +
      config.character.character_sheet_locked.quirks.length +
      config.character.character_sheet_locked.fears.length;
    expect(activeLocked).toHaveLength(expected);
    expect(activeLocked.some((line) => line.text.includes("Old retired locked rule"))).toBe(false);
    expect(activeLocked.some((line) => line.text.includes("crooked hat"))).toBe(true);
    expect(activeLocked.filter((line) => line.text === oldLine)).toHaveLength(1);
    expect(db.getSheetLines({ activeOnly: true }).some((line) => line.id === selfAdded.id && line.active === 1)).toBe(true);

    // Reopening/syncing again is idempotent.
    db.initLockedSheet(config.character.character_sheet_locked);
    expect(db.getSheetLines({ activeOnly: true }).filter((line) => line.locked === 1)).toHaveLength(expected);
    // Richer sheet is searchable through FTS too.
    expect(db.searchKnowledge("crooked hat monocle", { kinds: ["sheet"], limit: 5 }).length).toBeGreaterThan(0);
  });
});

describe("InterestManager discovery", () => {
  const library = loadInterestLibrary(ROOT_DIR);

  it("suggests compact least-touched candidates and varies order by day", () => {
    const store = new FakeBrainStore();
    const manager = new InterestManager(store, { library });
    const day1 = manager.suggest(5, 1, []);
    const day2 = manager.suggest(5, 2, []);
    expect(day1).toHaveLength(5);
    expect(day1.every((c) => c.summary.length <= 70)).toBe(true);
    expect(day1.map((c) => c.id).join(",")).not.toBe(day2.map((c) => c.id).join(","));

    // A touched topic moves out of the fresh suggestions.
    manager.discover({ id: day1[0]!.id }, 1, 0.6);
    const after = manager.suggest(5, 1, [day1[0]!.topic]);
    expect(after.some((c) => c.id === day1[0]!.id)).toBe(false);
  });

  it("discovers library interests, handles free-form custom interests and records the source", () => {
    const store = new FakeBrainStore();
    const manager = new InterestManager(store, { library });
    const discovered = manager.discover({ id: "mycology" }, 3, 0.6);
    expect(discovered?.topic).toBe("mycology");
    expect(discovered?.stage).toBe("interest");
    const history = JSON.parse(discovered!.history_json) as Array<{ source?: string }>;
    expect(history[history.length - 1]?.source).toBe("library");

    const byTopic = manager.discover({ topic: "Bridge architecture" }, 4, 0.7, "chosen");
    expect(byTopic?.topic).toBe("bridge architecture");
    const custom = manager.discover({ topic: "  Weather   atlases " }, 5, 0.5);
    expect(custom?.topic).toBe("weather atlases");
    const customHistory = JSON.parse(custom!.history_json) as Array<{ source?: string }>;
    expect(customHistory[customHistory.length - 1]?.source).toBe("custom");
    expect(manager.discover({ topic: "   " }, 5)).toBeNull();
    expect(manager.resolveChoice({ id: "nope", topic: "Night   hiking" })).toMatchObject({
      topic: "night hiking",
      source: "custom",
      entry: null,
    });
  });

  it("can be constructed with the config interest library directly", () => {
    const config = loadConfig({ rootDir: ROOT_DIR, doNotLoadEnvFile: true, env: { ...process.env, LLM_ENABLED: "false" } });
    const manager = new InterestManager(new FakeBrainStore(), { library: config.interestLibrary });
    expect(manager.getLibrary().length).toBeGreaterThanOrEqual(28);
    const entry = manager.libraryEntry("clockwork");
    expect(entry?.topic).toBe("clockwork and mechanics");
  });
});
