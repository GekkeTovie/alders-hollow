import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { MemoryManager } from "../src/brain/MemoryManager";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("memory quality migration", () => {
  let tmpDir: string;
  let config: AppConfig;
  let db: AppDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-memory-quality-"));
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

  it("vertaalt legacy Nederlandse memories en beliefs en maakt recalled gelijk aan het recall-dagboek", () => {
    const dutch = db.insertMemory({
      text: "Merlijn bracht me eten bij de voedselhoek. Ik heb gegeten.",
      kind: "social",
      strength: 0.7,
      created_day: 4,
    });
    const other = db.insertMemory({
      text: "I kept returning to walk to this week.",
      kind: "discovery",
      strength: 0.5,
      created_day: 7,
    });
    db.upsertBelief({ text: "Bezoekersbriefjes veranderen wat ik op een dag doe.", confidence: 0.55, evidenceDelta: 2 });
    db.upsertBelief({ text: "When I make something, my head grows quieter.", confidence: 0.5, evidenceDelta: 2 });
    db.upsertBelief({ text: "Als ik iets maak, wordt mijn hoofd stiller.", confidence: 0.5, evidenceDelta: 2 });
    db.recordMemoryRecall(dutch.id, 4, 3);
    db.recordMemoryRecall(dutch.id, 5, 2);
    db.raw.prepare("UPDATE memories SET recalled = ? WHERE id = ?").run(500, dutch.id);
    db.raw.prepare("UPDATE memories SET recalled = ? WHERE id = ?").run(9, other.id);

    db.close();
    db = new AppDatabase(config);

    const memories = db.getMemories({ includeArchived: true });
    const repaired = memories.find((m) => m.id === dutch.id)!;
    expect(repaired.text).toBe("Merlijn brought me food at the food corner. I ate.");
    expect(repaired.recalled).toBe(5);
    expect(memories.find((m) => m.id === other.id)!.recalled).toBe(0);
    expect(db.getBeliefs().map((b) => b.text)).toContain("Visitor notes change what I do in a day.");
    const quietBeliefs = db.getBeliefs().filter((b) => b.text === "When I make something, my head grows quieter.");
    expect(quietBeliefs).toHaveLength(1);
    expect(quietBeliefs[0]!.evidence).toBe(4);
    expect(db.searchKnowledge("Merlijn brought me food", { kinds: ["memory"], limit: 5 }).some((hit) => Number(hit.ref_id) === dutch.id)).toBe(true);
  });

  it("archiveert een onbekende Nederlandse actieve herinnering zonder de tekst te verliezen", () => {
    const unknown = db.insertMemory({
      text: "Een nieuwe Nederlandse herinnering die niet in de vertaaltabel staat.",
      kind: "episodic",
      strength: 0.6,
      created_day: 5,
    });

    db.close();
    db = new AppDatabase(config);

    const rows = db.getMemories({ includeArchived: true });
    const row = rows.find((m) => m.id === unknown.id)!;
    expect(row.archived).toBe(1);
    expect(row.text).toContain("Nederlandse herinnering");
    expect(db.getMemories().some((m) => m.id === unknown.id)).toBe(false);
    expect(db.listMemoryEvictions(10).some((e) => e.evicted_memory_id === unknown.id)).toBe(true);
  });

  it("begrenst een overvolle partitie na directe inserts tot het budget en bewaart de rest gearchiveerd", () => {
    for (let i = 0; i < 15; i += 1) {
      db.insertMemory({
        text: `Legacy social memory number ${i}.`,
        kind: "social",
        strength: 0.5 + (i % 5) * 0.05,
        created_day: 2,
      });
    }
    const manager = new MemoryManager(db, 50);
    expect(manager.partitionCounts().social).toBe(15);
    expect(manager.reconcileLimits(8)).toBe(5);
    expect(manager.partitionCounts().social).toBe(10);
    expect(db.getMemories({ includeArchived: true }).filter((m) => m.kind === "social")).toHaveLength(15);
    expect(db.listMemoryEvictions(10)).toHaveLength(5);
  });
});
