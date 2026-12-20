import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config";
import { ContextRetriever } from "../src/brain/ContextRetriever";
import { InterestManager } from "../src/brain/InterestManager";
import { AppDatabase } from "../src/db/Database";

const configDir = fs.existsSync(path.resolve(process.cwd(), "config", "base-library.json"))
  ? path.resolve(process.cwd(), "config")
  : path.resolve(process.cwd(), "apps", "server", "config");
const ROOT_DIR = path.resolve(configDir, "..", "..", "..");

describe("base library in SQLite, FTS lookup and interest momentum", () => {
  let tmpDir: string;
  let config: AppConfig;
  let db: AppDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-base-library-test-"));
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
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("seeds the base library with facts and returns them only on lookup", () => {
    const entry = db.getInterestLibraryEntry("honeybees");
    expect(entry).not.toBeNull();
    expect((entry?.facts ?? []).length).toBeGreaterThanOrEqual(5);
    expect(entry?.reads).toBe(0);

    const hit = db.getKnowledgeDetail("interest", "honeybees");
    expect(hit?.detail).toContain("Facts:");
    expect(hit?.detail).toContain("Honeybees live in colonies");

    const retriever = new ContextRetriever(config, db);
    const details = retriever.expand(["i:honeybees"]);
    expect(details).toHaveLength(1);
    expect(details[0]?.detail).toContain("queen");
    expect(db.getInterestLibraryEntry("honeybees")?.reads).toBe(1);
    expect(retriever.expand(["i:honeybees"])).toHaveLength(1);
    expect(db.getInterestLibraryEntry("honeybees")?.reads).toBe(2);
  });

  it("builds momentum for a library topic when its objects are observed", () => {
    const manager = new InterestManager(db, { library: config.interestLibrary });
    expect(manager.observe("Wax and honeybees near the garden hive.", 10)).toContain("honeybees");
    const interest = db.getInterests().find((row) => row.topic === "honeybees");
    expect(interest).toBeDefined();
    expect(interest?.momentum).toBeGreaterThanOrEqual(0.3);
    // Same observation on the same day does not stack momentum again.
    const before = interest?.momentum ?? 0;
    manager.observe("Wax and honeybees near the garden hive.", 10);
    const after = db.getInterests().find((row) => row.topic === "honeybees")?.momentum ?? 0;
    expect(after).toBe(before);
  });
});
