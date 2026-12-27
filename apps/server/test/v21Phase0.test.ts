import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BountySubmissionInputSchema,
  CANONICAL_LOCATION_IDS,
  CANONICAL_ROOM_IDS,
  DaytimeSleepConsolidationSchema,
  DecisionV21Schema,
  NOCTURNAL_SCHEDULE,
  TrellisJobCompleteInputSchema,
  V21_PALETTE_HEXES,
  V21_SYNAPSE_ENCODING,
  VendingGiftInputSchema,
} from "@alders-hollow/shared";
import { loadConfig, type AppConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";

const V21_PHYSICAL_TABLES = [
  // existing tables from the 25 v2.1 schema entries
  "agent_state",
  "character_sheet_lines",
  "memories",
  "beliefs",
  "causal_learnings",
  "interests",
  "action_log",
  "shrine_offerings",
  "artifacts",
  // new tables added by 20261217_v21_contracts.sql (entry 18 has bounties + submissions)
  "memory_recalls_daily",
  "memory_evictions",
  "hobby_skills",
  "brain_threads",
  "visitor_promises",
  "maker_requests",
  "wishes",
  "inventory_consumables",
  "vending_events",
  "bounties",
  "bounty_submissions",
  "companion_gifts",
  "item_catalog",
  "inventory_items",
  "alchemy_recipes",
  "active_effects",
  "trellis_asset_jobs",
];

const tableNames = (db: AppDatabase): string[] =>
  (db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);

const columnNames = (db: AppDatabase, table: string): string[] =>
  (db.raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((r) => r.name);

describe("v2.1 Phase 0 contracts", () => {
  it("exports the canonical English location/room IDs, palette and nocturnal schedule", () => {
    expect(CANONICAL_LOCATION_IDS).toHaveLength(16);
    expect(CANONICAL_LOCATION_IDS).toContain("mystery_monument");
    expect(CANONICAL_LOCATION_IDS).toContain("vending_contraption");
    expect(CANONICAL_ROOM_IDS).toEqual([
      "roost",
      "atelier",
      "terminal_cafe",
      "sound_corner",
      "pendulum_chamber",
      "museum_newsstand",
      "ruins_archive",
      "smithy",
      "bank",
    ]);
    expect(V21_PALETTE_HEXES).toEqual(["#0E131F", "#0E0B08", "#FFB84C", "#C1762F", "#38BDF8", "#A78BFA"]);
    expect(V21_SYNAPSE_ENCODING.engine).toMatchObject({ line_style: "solid", icon: "gear", color: "#FFB84C" });
    expect(V21_SYNAPSE_ENCODING.ai).toMatchObject({ line_style: "double", icon: "spark", color: "#38BDF8" });
    expect(V21_SYNAPSE_ENCODING.stopped).toMatchObject({ line_style: "dashed", icon: "stop", color: "#A78BFA" });
    expect(NOCTURNAL_SCHEDULE).toMatchObject({
      awake_start_minute: 16 * 60,
      awake_end_minute: 9 * 60,
      sleep_start_minute: 9 * 60,
      sleep_end_minute: 16 * 60,
      sleep_location_id: "roost",
    });
  });

  it("validates Decision v2.1 including inventory and alchemy params", () => {
    const valid: { feeling_words: string; thought: string; moves: Array<Record<string, unknown>> } = {
      feeling_words: "quietly curious",
      thought: "Two reagents on the bench are asking to meet.",
      moves: [
        { action: "walk_to_room", target: "atelier", params: { room_id: "atelier" }, why: "The workbench is waiting." },
        {
          action: "brew_potion",
          target: "atelier_workbench",
          params: { ingredients: ["night_dew", "glow_powder"], station: "atelier" },
          why: "Dew and glow might make a calm tonic.",
          speech: "Let us see what the night gives back.",
        },
      ],
    };
    expect(DecisionV21Schema.safeParse(valid).success).toBe(true);

    const badIngredients = structuredClone(valid);
    badIngredients.moves[1]!.params = { ingredients: ["night_dew"] };
    expect(DecisionV21Schema.safeParse(badIngredients).success).toBe(false);

    const missingItem = structuredClone(valid);
    missingItem.moves[1] = {
      action: "use_item",
      target: null,
      params: {},
      why: "Do not use nothing.",
      speech: null,
    };
    expect(DecisionV21Schema.safeParse(missingItem).success).toBe(false);

    const unknownAction = structuredClone(valid);
    unknownAction.moves[0]!.action = "dance_wildly";
    expect(DecisionV21Schema.safeParse(unknownAction).success).toBe(false);
  });

  it("validates Daytime Sleep Consolidation v2.1", () => {
    const valid = {
      diary_entry: "The night was long, but the bench taught me something about quiet light.",
      new_memories: [{ partition: "creation", text: "Brewed a glowing tonic from dew and powder.", strength: 0.75 }],
      belief_updates: [{ text: "Quiet work at the bench settles my mind.", confidence: 0.8, evidence_delta: 1 }],
      sheet_proposal: { text: "I work best when the room is still.", evidence_cycles: 6 },
      cross_pollination: {
        title: "Luminous metronome",
        hypothesis: "Clockwork and sound could share a steady, glowing pulse.",
        first_experiment: "Wire a small light to the metronome beat.",
        source_interests: ["clockwork", "sound"],
      },
      compass_update: "Can a ticking thing also feel calm?",
    };
    expect(DaytimeSleepConsolidationSchema.safeParse(valid).success).toBe(true);

    const tooEarlyTrait = structuredClone(valid);
    tooEarlyTrait.sheet_proposal.evidence_cycles = 5;
    expect(DaytimeSleepConsolidationSchema.safeParse(tooEarlyTrait).success).toBe(false);

    const badPartition = structuredClone(valid) as Record<string, unknown>;
    badPartition.new_memories = [{ partition: "unknown", text: "x", strength: 0.5 }];
    expect(DaytimeSleepConsolidationSchema.safeParse(badPartition).success).toBe(false);
  });

  it("validates REST input payloads and TRELLIS completion rules", () => {
    expect(VendingGiftInputSchema.safeParse({ visitor_name: "Merlijn", item_slug: "herbal_tea" }).success).toBe(true);
    expect(VendingGiftInputSchema.safeParse({ visitor_name: "Merlijn", item_slug: "Bad Slug" }).success).toBe(false);
    expect(
      BountySubmissionInputSchema.safeParse({
        visitor_name: "Merlijn",
        image_url: "https://example.com/photo.jpg",
        caption: "An old keyhole.",
      }).success,
    ).toBe(true);
    expect(
      BountySubmissionInputSchema.safeParse({ visitor_name: "Merlijn", image_url: "javascript:alert(1)" }).success,
    ).toBe(false);
    expect(
      TrellisJobCompleteInputSchema.safeParse({
        worker_id: "home-pc",
        status: "completed",
        glb_base64: "R0xCMQ==",
        photo_base64: "UklGRQ==",
        photo_mime: "image/webp",
      }).success,
    ).toBe(true);
    expect(TrellisJobCompleteInputSchema.safeParse({ worker_id: "home-pc", status: "completed" }).success).toBe(false);
    expect(
      TrellisJobCompleteInputSchema.safeParse({ worker_id: "home-pc", status: "failed", error_msg: "GPU busy" }).success,
    ).toBe(true);
  });
});

describe("v2.1 Phase 0 migration", () => {
  let tmpDir: string;
  let config: AppConfig;
  let db: AppDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-v21-test-"));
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
      // already closed
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("creates all v2.1 tables and additive columns", () => {
    const tables = tableNames(db);
    for (const table of V21_PHYSICAL_TABLES) expect(tables).toContain(table);

    expect(columnNames(db, "agent_state")).toEqual(expect.arrayContaining(["current_room", "boundary_curiosity"]));
    expect(columnNames(db, "character_sheet_lines")).toEqual(expect.arrayContaining(["evidence_cycles", "evidence_nights"]));
    expect(columnNames(db, "memories")).toEqual(expect.arrayContaining(["partition", "kind"]));
    expect(columnNames(db, "interests")).toEqual(expect.arrayContaining(["recall_score", "last_obsession_trigger_day"]));
    expect(columnNames(db, "shrine_offerings")).toEqual(
      expect.arrayContaining(["sorter_score", "sorter_status", "like_count"]),
    );
    expect(columnNames(db, "artifacts")).toEqual(expect.arrayContaining(["wall_slot", "self_critique"]));
  });

  it("is idempotent and keeps existing rows when the database is reopened", () => {
    db.raw
      .prepare("INSERT INTO agent_state (id, updated_at, current_location, need_rest, thought) VALUES (1, ?, 'roost', 0.42, 'still here')")
      .run("2026-12-17T00:00:00.000Z");
    const memory = db.insertMemory({ text: "An old memory survives the migration.", kind: "social", strength: 0.6, created_day: 2 });

    db.raw
      .prepare(
        `INSERT INTO item_catalog (slug, name, category, description, created_day, created_at)
         VALUES ('night_dew', 'Night Dew', 'ingredient', 'Cold dew from a dark leaf.', 2, ?)`,
      )
      .run("2026-12-17T00:00:00.000Z");
    db.raw
      .prepare(
        `INSERT INTO inventory_items (item_slug, quantity, storage_slot, source, acquired_day, updated_at)
         VALUES ('night_dew', 2, 'satchel', 'scavenged', 2, ?)`,
      )
      .run("2026-12-17T00:00:00.000Z");
    db.raw
      .prepare(
        `INSERT INTO trellis_asset_jobs (target_type, target_slug, prompt, created_at)
         VALUES ('item', 'night_dew', 'A tiny bottle of night dew.', ?)`,
      )
      .run("2026-12-17T00:00:00.000Z");
    expect(() =>
      db.raw
        .prepare(
          `INSERT INTO trellis_asset_jobs (target_type, target_slug, prompt, created_at)
           VALUES ('item', 'night_dew', 'Duplicate must fail.', ?)`,
        )
        .run("2026-12-17T00:00:00.000Z"),
    ).toThrow();

    db.close();
    db = new AppDatabase(config);

    const state = db.raw.prepare("SELECT updated_at, current_location, thought, boundary_curiosity FROM agent_state WHERE id = 1").get() as {
      updated_at: string;
      current_location: string;
      thought: string;
      boundary_curiosity: number;
    };
    expect(state).toEqual({
      updated_at: "2026-12-17T00:00:00.000Z",
      current_location: "roost",
      thought: "still here",
      boundary_curiosity: 0,
    });

    const partition = db.raw.prepare("SELECT partition FROM memories WHERE id = ?").get(memory.id) as { partition: string };
    expect(partition.partition).toBe("social");
    const stock = db.raw.prepare("SELECT COUNT(*) AS c FROM inventory_items").get() as { c: number };
    expect(stock.c).toBe(1);
    const tables = tableNames(db);
    for (const table of V21_PHYSICAL_TABLES) expect(tables).toContain(table);
  });
});
