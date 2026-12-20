import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { AppDatabase, EXAMPLE_BOUNTIES } from "../src/db/Database";
import { V21Repository } from "../src/sim/v21/V21Repository";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

function makeStore(): { store: AppDatabase; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-bounty-seed-"));
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, "seed.db"),
      BACKUP_DIR: path.join(dir, "backups"),
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  const store = new AppDatabase(config);
  cleanups.push(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { store, dir };
}

describe("bounty seed", () => {
  it("starts empty in an explicitly created test database and seeds exactly three sample prompts", () => {
    const { store } = makeStore();
    const repo = new V21Repository(store);

    // The test database is not seeded on construction, so existing tests keep their own state.
    expect(repo.listBounties()).toEqual([]);

    expect(EXAMPLE_BOUNTIES).toHaveLength(3);

    expect(store.seedExampleBounties()).toBe(3);
    const first = repo.listBounties();
    expect(first).toHaveLength(3);
    expect(first.map((bounty) => bounty.title).sort()).toEqual(
      EXAMPLE_BOUNTIES.map((bounty) => bounty.title).sort(),
    );
    for (const bounty of first) {
      expect(bounty.status).toBe("open");
      expect(bounty.is_example).toBe(true);
      expect(bounty.prompt_text.length).toBeGreaterThan(20);
      expect(bounty.approved_submissions).toEqual([]);
      expect(bounty.submission_count).toBe(0);
    }

    // Idempotent: a second boot/seed never duplicates or overwrites rows.
    expect(store.seedExampleBounties()).toBe(0);
    expect(repo.listBounties()).toHaveLength(3);
  });

  it("keeps Alder's own prompts beside the sample prompts", () => {
    const { store } = makeStore();
    const repo = new V21Repository(store);
    store.seedExampleBounties();

    store.raw
      .prepare("INSERT INTO bounties (title, prompt_text, status, created_day) VALUES (?, ?, 'open', ?)")
      .run("Alder's own question", "Write a small note about the weather vane.", 7);

    const all = repo.listBounties();
    expect(all).toHaveLength(4);
    const own = all.find((bounty) => bounty.title === "Alder's own question");
    expect(own).toMatchObject({ is_example: false, status: "open", created_day: 7 });
    expect(all.filter((bounty) => bounty.is_example === true)).toHaveLength(3);

    // Seeding again after Alder added a prompt leaves his row alone and adds nothing.
    expect(store.seedExampleBounties()).toBe(0);
    expect(repo.listBounties()).toHaveLength(4);
  });
});
