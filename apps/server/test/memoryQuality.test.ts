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

  it("houdt alle vijf partities binnen hun budget en de 50-slot grens na opschonen", () => {
    const seeds: Array<{ partition: "episodic" | "social" | "creation" | "discovery" | "maker_interaction"; kind: "episodic" | "social" | "creation" | "discovery"; count: number }> = [
      { partition: "episodic", kind: "episodic", count: 18 },
      { partition: "social", kind: "social", count: 12 },
      { partition: "creation", kind: "creation", count: 11 },
      { partition: "discovery", kind: "discovery", count: 13 },
      { partition: "maker_interaction", kind: "discovery", count: 7 },
    ];
    for (const seed of seeds) {
      for (let i = 0; i < seed.count; i += 1) {
        db.insertMemory({
          text: `${seed.partition} memory number ${i} from the old world.`,
          kind: seed.kind,
          partition: seed.partition,
          strength: 0.4 + (i % 5) * 0.05,
          created_day: 2,
        });
      }
    }
    expect(db.getMemories().length).toBe(61);
    const manager = new MemoryManager(db, 50);
    expect(manager.reconcileLimits(8)).toBe(11);
    const counts = manager.partitionCounts();
    expect(counts.episodic).toBe(15);
    expect(counts.social).toBe(10);
    expect(counts.creation).toBe(10);
    expect(counts.discovery).toBe(10);
    expect(counts.maker_interaction).toBe(5);
    expect(db.getMemories().length).toBe(50);
    expect(db.getMemories({ includeArchived: true }).length).toBe(61);
    expect(db.listMemoryEvictions(20)).toHaveLength(11);
  });

  it("houdt recalled gelijk aan het recall-dagboek bij recall en na een herstart", () => {
    const memory = db.insertMemory({
      text: "The pond was quiet tonight.",
      kind: "discovery",
      strength: 0.6,
      created_day: 3,
    });
    const stamp = new Date().toISOString();
    const manager = new MemoryManager(db, 50, { nowMs: () => Date.parse(stamp) });
    manager.recall([memory.id], stamp, 4);
    manager.recall([memory.id], stamp, 4);
    manager.recall([memory.id], stamp, 5);
    const ledger = (id: number): number =>
      Number(
        (db.raw.prepare("SELECT COALESCE(SUM(recall_count), 0) AS total FROM memory_recalls_daily WHERE memory_id = ?").get(id) as { total: number })
          .total,
      );
    expect(ledger(memory.id)).toBe(3);
    expect(db.getMemories().find((m) => m.id === memory.id)!.recalled).toBe(ledger(memory.id));
    db.raw.prepare("UPDATE memories SET recalled = 77 WHERE id = ?").run(memory.id);
    db.close();
    db = new AppDatabase(config);
    expect(db.getMemories().find((m) => m.id === memory.id)!.recalled).toBe(ledger(memory.id));
  });

  it("laat na migratie geen actieve Nederlandse herinnering of overtuiging achter", () => {
    db.insertMemory({
      text: "Rusten / Slapen in De Roost bij De Roost (Toren) bleef me bij.",
      kind: "episodic",
      strength: 0.6,
      created_day: 3,
    });
    db.insertMemory({
      text: "Een onbekende Nederlandse droom over de vijver.",
      kind: "episodic",
      strength: 0.6,
      created_day: 4,
    });
    db.upsertBelief({ text: "Als ik iets maak, wordt mijn hoofd stiller.", confidence: 0.5, evidenceDelta: 1 });
    db.close();
    db = new AppDatabase(config);
    const active = db.getMemories();
    expect(active.every((m) => !/\b(ik|het|een|niet|van|mijn|wordt|bleef|droom)\b/i.test(m.text))).toBe(true);
    expect(active.map((m) => m.text)).toContain("Rest / Sleep in the Roost at The Roost stayed with me.");
    const beliefs = db.getBeliefs();
    expect(beliefs.every((b) => !/\b(ik|het|een|niet|van|mijn|wordt)\b/i.test(b.text))).toBe(true);
    expect(beliefs.map((b) => b.text)).toContain("When I make something, my head grows quieter.");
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
