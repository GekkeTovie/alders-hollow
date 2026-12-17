import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import type {
  ActionLogRecord,
  ArtifactKind,
  ArtifactRecord,
  BeliefRecord,
  CausalLearningRecord,
  CharacterCore,
  CharacterSheetLine,
  CompanionState,
  HelpActionRecord,
  HelpEffectRecord,
  HelpKind,
  HelpStatus,
  InterestRecord,
  InterestStage,
  LlmCallRecord,
  MemoryRecord,
  NeedKey,
  OfferingRecord,
  OfferingStatus,
  PersistedAgentState,
  VisitorTaskRecord,
  WaitingRoomStatus,
  WaitingRoomTaskRecord,
} from "@alders-hollow/shared";
import type {
  ActionLogInput,
  ActionLogQuery,
  KnowledgeHit,
  KnowledgeKind,
  LlmCallInput,
  MemoryInput,
  WorldStore,
} from "../contracts";
import { findProjectRoot, type AppConfig } from "../config";

type DbInput = AppConfig | { dbPath: string; rootDir?: string; schemaPath?: string } | string;

type Row = Record<string, unknown>;

function nowIso(): string {
  return new Date().toISOString();
}

function findSchemaPath(rootDir: string, explicit?: string): string {
  const candidates = [
    explicit,
    path.join(rootDir, "apps", "server", "src", "db", "schema.sql"),
    path.join(process.cwd(), "src", "db", "schema.sql"),
    path.join(process.cwd(), "apps", "server", "src", "db", "schema.sql"),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "schema.sql"),
  ].filter((p): p is string => Boolean(p));
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`schema.sql niet gevonden (gezocht in: ${candidates.join(", ")})`);
}

function buildUpdate(patch: Record<string, unknown>): { sql: string; values: unknown[] } | null {
  const keys = Object.keys(patch).filter((k) => patch[k] !== undefined);
  if (keys.length === 0) return null;
  return {
    sql: keys.map((k) => `${k} = ?`).join(", "),
    values: keys.map((k) => patch[k]),
  };
}

function asActionLog(row: Row): ActionLogRecord {
  return {
    id: Number(row.id),
    world_day: Number(row.world_day),
    world_minute: Number(row.world_minute),
    action_type: String(row.action_type),
    target_location: (row.target_location as string | null) ?? null,
    payload_json: (row.payload_json as string | null) ?? null,
    reason_why: (row.reason_why as string | null) ?? null,
    speech: (row.speech as string | null) ?? null,
    decision_source: row.decision_source as ActionLogRecord["decision_source"],
    model_name: (row.model_name as string | null) ?? null,
    prompt_tokens: row.prompt_tokens === null || row.prompt_tokens === undefined ? null : Number(row.prompt_tokens),
    completion_tokens: row.completion_tokens === null || row.completion_tokens === undefined ? null : Number(row.completion_tokens),
    latency_ms: row.latency_ms === null || row.latency_ms === undefined ? null : Number(row.latency_ms),
    created_at: String(row.created_at),
  };
}

/** Terugval als het migratiebestand niet naast schema.sql staat (bijv. in een gebouwde bundel). */
const HELP_MIGRATION_SQL_FALLBACK = `
CREATE TABLE IF NOT EXISTS help_actions (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('food','gift','message','task','company','project')),
  status TEXT NOT NULL CHECK (status IN ('queued','active','completed','expired','cancelled')),
  created_tick INTEGER NOT NULL DEFAULT 0,
  start_tick INTEGER,
  end_tick INTEGER,
  target_location TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  idempotency_key TEXT NOT NULL UNIQUE,
  applied INTEGER NOT NULL DEFAULT 0,
  result_text TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_help_actions_status ON help_actions(status, created_at);
CREATE TABLE IF NOT EXISTS help_effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  help_action_id TEXT NOT NULL REFERENCES help_actions(id) ON DELETE CASCADE,
  effect_type TEXT NOT NULL,
  need_key TEXT,
  delta REAL,
  applied_at TEXT NOT NULL,
  UNIQUE(help_action_id, effect_type)
);
CREATE TABLE IF NOT EXISTS visitor_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('task','project','message')),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','active','completed','cancelled')),
  progress REAL NOT NULL DEFAULT 0,
  payload_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_visitor_tasks_kind_status ON visitor_tasks(kind, status, id);
`;

const NEEDS_SEMANTICS_KV_KEY = "needs_semantics_v2";
const KNOWLEDGE_FTS_KV_KEY = "knowledge_fts_version";
const KNOWLEDGE_FTS_VERSION = "1";
const KNOWLEDGE_KINDS: KnowledgeKind[] = ["memory", "sheet", "belief", "causal"];

/** Terugval als het migratiebestand niet naast schema.sql staat (bijv. in een gebouwde bundel). */
const RETRIEVAL_MIGRATION_SQL_FALLBACK = `
CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
  kind UNINDEXED,
  ref_id UNINDEXED,
  title,
  summary,
  detail,
  tokenize='unicode61 remove_diacritics 2'
);
`;

/** Terugval als het v2.1-migratiebestand niet naast schema.sql staat (bijv. in een gebouwde bundel). */
const V21_MIGRATION_SQL_FALLBACK = `
CREATE TABLE IF NOT EXISTS memory_recalls_daily (
  memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  world_day INTEGER NOT NULL,
  recall_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (memory_id, world_day)
);
CREATE INDEX IF NOT EXISTS idx_memory_recalls_daily_day ON memory_recalls_daily(world_day);
CREATE TABLE IF NOT EXISTS memory_evictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  evicted_memory_id INTEGER NOT NULL,
  partition TEXT NOT NULL CHECK (partition IN ('episodic','social','creation','discovery','maker_interaction')),
  evicted_text TEXT NOT NULL,
  final_score REAL NOT NULL,
  replaced_by_memory_id INTEGER,
  world_day INTEGER NOT NULL,
  evicted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memory_evictions_partition ON memory_evictions(partition, world_day);
CREATE TABLE IF NOT EXISTS hobby_skills (
  topic TEXT PRIMARY KEY,
  skill_tier INTEGER NOT NULL DEFAULT 1 CHECK (skill_tier BETWEEN 1 AND 5),
  xp REAL NOT NULL DEFAULT 0,
  taste_notes TEXT NOT NULL DEFAULT '',
  last_self_critique TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS brain_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('intention','question','visitor_request','maker_request')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','active','completed','rejected','faded')),
  priority INTEGER NOT NULL DEFAULT 0,
  created_day INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_brain_threads_status ON brain_threads(status, priority DESC, id DESC);
CREATE TABLE IF NOT EXISTS visitor_promises (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offering_id INTEGER REFERENCES shrine_offerings(id) ON DELETE SET NULL,
  visitor_name TEXT NOT NULL,
  promise_text TEXT NOT NULL,
  recalled_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fulfilled','faded')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_visitor_promises_status ON visitor_promises(status, offering_id);
CREATE TABLE IF NOT EXISTS maker_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_type TEXT NOT NULL CHECK (request_type IN ('tool','building','api_ingredient','trellis_prop')),
  title TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'offering_altar' CHECK (channel IN ('offering_altar','phone_booth')),
  reason_boredom TEXT NOT NULL,
  first_experiment TEXT NOT NULL,
  world_fit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','granted','declined')),
  maker_note TEXT NOT NULL DEFAULT '',
  escalation_level INTEGER NOT NULL DEFAULT 0,
  created_day INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_maker_requests_status ON maker_requests(status, created_at);
CREATE TABLE IF NOT EXISTS wishes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  npc_event_id TEXT NOT NULL,
  wish_text TEXT NOT NULL,
  fixation_topic TEXT NOT NULL,
  fulfilled_object_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','granted','expired')),
  created_day INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wishes_event_status ON wishes(npc_event_id, status);
CREATE TABLE IF NOT EXISTS inventory_consumables (
  item_key TEXT PRIMARY KEY,
  quantity REAL NOT NULL DEFAULT 0,
  max_quantity REAL NOT NULL DEFAULT 10,
  scavenge_location TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS vending_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_key TEXT NOT NULL,
  buyer_type TEXT NOT NULL CHECK (buyer_type IN ('alder','visitor')),
  buyer_name TEXT,
  stuck INTEGER NOT NULL DEFAULT 0,
  shaken_count INTEGER NOT NULL DEFAULT 0,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vending_events_created ON vending_events(created_at, id);
CREATE TABLE IF NOT EXISTS bounties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  prompt_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fulfilled','closed')),
  created_day INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bounties_status ON bounties(status, id);
CREATE TABLE IF NOT EXISTS bounty_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bounty_id INTEGER NOT NULL REFERENCES bounties(id) ON DELETE CASCADE,
  visitor_name TEXT NOT NULL,
  image_url TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','rejected')),
  alder_reaction TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bounty_submissions_bounty ON bounty_submissions(bounty_id, moderation_status, id);
CREATE TABLE IF NOT EXISTS companion_gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_name TEXT NOT NULL,
  found_location TEXT NOT NULL,
  gifted_at TEXT NOT NULL,
  alder_reaction TEXT
);
CREATE INDEX IF NOT EXISTS idx_companion_gifts_gifted ON companion_gifts(gifted_at, id);
CREATE TABLE IF NOT EXISTS item_catalog (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('ingredient','food_drink','potion_concoction','crafted_item','trinket_gift')),
  description TEXT NOT NULL DEFAULT '',
  alchemy_tags_json TEXT NOT NULL DEFAULT '[]',
  effects_json TEXT NOT NULL DEFAULT '{}',
  is_custom_invented INTEGER NOT NULL DEFAULT 0,
  invented_by TEXT,
  trellis_prompt TEXT,
  model_glb_url TEXT,
  photo_url TEXT,
  asset_status TEXT NOT NULL DEFAULT 'placeholder' CHECK (asset_status IN ('placeholder','queued','processing','ready','failed')),
  created_day INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_item_catalog_category ON item_catalog(category);
CREATE INDEX IF NOT EXISTS idx_item_catalog_asset_status ON item_catalog(asset_status);
CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_slug TEXT NOT NULL REFERENCES item_catalog(slug),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  storage_slot TEXT NOT NULL DEFAULT 'satchel' CHECK (storage_slot IN ('satchel','roost_shelf','atelier_bench','world_placed')),
  placed_pos_json TEXT,
  source TEXT NOT NULL CHECK (source IN ('scavenged','brewed','crafted','visitor_gift','tik_gift','vending','wish')),
  source_note TEXT,
  acquired_day INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inventory_items_slot ON inventory_items(storage_slot, item_slug);
CREATE INDEX IF NOT EXISTS idx_inventory_items_slug ON inventory_items(item_slug);
CREATE TABLE IF NOT EXISTS alchemy_recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ingredients_json TEXT NOT NULL,
  station TEXT NOT NULL CHECK (station IN ('atelier','sound_corner','terminal_cafe','roost')),
  result_item_slug TEXT NOT NULL REFERENCES item_catalog(slug),
  discovery_note TEXT NOT NULL DEFAULT '',
  times_crafted INTEGER NOT NULL DEFAULT 1,
  discovered_day INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alchemy_recipes_station ON alchemy_recipes(station, discovered_day);
CREATE INDEX IF NOT EXISTS idx_alchemy_recipes_result ON alchemy_recipes(result_item_slug);
CREATE TABLE IF NOT EXISTS active_effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  effect_key TEXT NOT NULL,
  source_item_slug TEXT REFERENCES item_catalog(slug),
  label TEXT NOT NULL,
  modifiers_json TEXT NOT NULL DEFAULT '{}',
  visual_fx TEXT,
  started_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_active_effects_expires ON active_effects(expires_at);
CREATE TABLE IF NOT EXISTS trellis_asset_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL CHECK (target_type IN ('item','prop','building')),
  target_slug TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','claimed','processing','completed','failed')),
  claimed_by TEXT,
  glb_path TEXT,
  photo_path TEXT,
  error_msg TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_trellis_asset_jobs_target ON trellis_asset_jobs(target_type, target_slug);
CREATE INDEX IF NOT EXISTS idx_trellis_asset_jobs_status ON trellis_asset_jobs(status, id);
`;

const KNOWLEDGE_STOPWORDS = new Set([
  "de", "het", "een", "en", "van", "in", "op", "te", "is", "dat", "die", "ik", "je", "hij", "zij", "wij", "met",
  "voor", "niet", "aan", "er", "om", "als", "maar", "of", "ook", "dan", "nog", "wel", "geen", "naar", "uit", "bij",
  "door", "over", "tot", "zo", "kan", "kon", "moet", "mag", "wil", "word", "wordt", "zijn", "heeft", "hebben", "had",
  "was", "waren", "ben", "bent", "dit", "deze", "wat", "wie", "hoe", "waar", "waarom", "wanneer", "weer",
  "mij", "mijn", "jou", "jouw", "zich", "hem", "haar", "ons", "onze", "jullie", "hun", "al", "na",
]);

function summarizeKnowledge(text: string, max = 180): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Maakt een veilige FTS5-MATCH-query van vrije tekst (geen syntaxinjectie). */
function buildFtsMatch(query: string): string {
  const rawTokens = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !KNOWLEDGE_STOPWORDS.has(token));
  const unique: string[] = [];
  for (const token of rawTokens) {
    if (!unique.includes(token)) unique.push(token);
    if (unique.length >= 12) break;
  }
  return unique.map((token) => `"${token.replace(/"/g, "")}"`).join(" OR ");
}

/**
 * SQLite-opslag (WAL) die WorldStore volledig implementeert.
 * Kan met een AppConfig of met een los db-pad worden gemaakt.
 */
export class AppDatabase implements WorldStore {
  public readonly raw: Database.Database;
  public readonly dbPath: string;
  public readonly rootDir: string;

  constructor(input: DbInput) {
    const isConfig = typeof input === "object" && input !== null && "character" in input && "town" in input;
    const dbPath = typeof input === "string" ? input : input.dbPath;
    const rootDir =
      typeof input === "string"
        ? findProjectRoot()
        : input.rootDir ?? (isConfig ? (input as AppConfig).rootDir : findProjectRoot());
    const explicitSchema = typeof input === "object" && input !== null && "schemaPath" in input ? input.schemaPath : undefined;

    this.dbPath = dbPath;
    this.rootDir = rootDir;

    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    this.raw = new Database(dbPath);
    this.raw.pragma("journal_mode = WAL");
    this.raw.pragma("synchronous = NORMAL");
    this.raw.pragma("foreign_keys = ON");
    this.raw.pragma("busy_timeout = 5000");

    const schemaPath = findSchemaPath(rootDir, explicitSchema);
    this.raw.exec(fs.readFileSync(schemaPath, "utf8"));
    this.applyMigrations(schemaPath);

    if (isConfig) {
      const config = input as AppConfig;
      this.initLockedSheet(config.character.character_sheet_locked);
    }
    this.ensureKnowledgeIndex();
  }

  /* -------------------------------- Migraties -------------------------------- */

  private ensureColumn(table: string, column: string, definition: string): void {
    const columns = this.raw.prepare(`PRAGMA table_info(${table})`).all() as { name?: string }[];
    if (columns.some((c) => String(c.name ?? "").toLowerCase() === column.toLowerCase())) return;
    this.raw.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  /**
   * Upgradet bestaande databases veilig: nieuwe kolommen, nieuwe tabellen en een
   * eenmalige omkering van de vijf oude needs (0=trek werd 0=tekort, 1=vervuld).
   */
  private applyMigrations(schemaPath: string): void {
    const migrationPath = path.join(path.dirname(schemaPath), "migrations", "20261217_help_and_needs.sql");
    let sql = HELP_MIGRATION_SQL_FALLBACK;
    if (fs.existsSync(migrationPath)) sql = fs.readFileSync(migrationPath, "utf8");
    this.raw.exec(sql);

    this.ensureColumn("agent_state", "speech_expires_at", "TEXT");
    this.ensureColumn("agent_state", "need_food", "REAL NOT NULL DEFAULT 0.70");
    this.ensureColumn("agent_state", "need_stimulation", "REAL NOT NULL DEFAULT 0.55");
    this.ensureColumn("memories", "meta_json", "TEXT");

    if (!this.getKv(NEEDS_SEMANTICS_KV_KEY)) {
      const existing = this.raw.prepare("SELECT id FROM agent_state WHERE id = 1").get() as Row | undefined;
      if (existing) {
        this.raw.exec(
          `UPDATE agent_state SET
             need_rest = 1 - need_rest,
             need_curiosity = 1 - need_curiosity,
             need_social = 1 - need_social,
             need_expression = 1 - need_expression,
             need_quiet = 1 - need_quiet`,
        );
      }
      this.setKv(NEEDS_SEMANTICS_KV_KEY, "1");
    }

    const retrievalMigrationPath = path.join(path.dirname(schemaPath), "migrations", "20261217_retrieval_fts.sql");
    let retrievalSql = RETRIEVAL_MIGRATION_SQL_FALLBACK;
    if (fs.existsSync(retrievalMigrationPath)) retrievalSql = fs.readFileSync(retrievalMigrationPath, "utf8");
    this.raw.exec(retrievalSql);

    // v2.1 Phase 0: additieve migratie. Alleen nieuwe tabellen/indexen en nieuwe kolommen.
    const v21MigrationPath = path.join(path.dirname(schemaPath), "migrations", "20261217_v21_contracts.sql");
    let v21Sql = V21_MIGRATION_SQL_FALLBACK;
    if (fs.existsSync(v21MigrationPath)) v21Sql = fs.readFileSync(v21MigrationPath, "utf8");
    this.raw.exec(v21Sql);

    // Nieuwe v2.1-kolommen op bestaande live tabellen (idempotent, alleen toevoegen).
    this.ensureColumn("agent_state", "current_room", "TEXT");
    this.ensureColumn("agent_state", "boundary_curiosity", "REAL NOT NULL DEFAULT 0");
    this.ensureColumn("character_sheet_lines", "evidence_cycles", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("memories", "partition", "TEXT");
    this.ensureColumn("interests", "recall_score", "REAL NOT NULL DEFAULT 0");
    this.ensureColumn("interests", "last_obsession_trigger_day", "INTEGER");
    this.ensureColumn("shrine_offerings", "sorter_score", "REAL");
    this.ensureColumn("shrine_offerings", "sorter_status", "TEXT NOT NULL DEFAULT 'passed'");
    this.ensureColumn("shrine_offerings", "like_count", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("artifacts", "wall_slot", "INTEGER");
    this.ensureColumn("artifacts", "self_critique", "TEXT");

    // Vul alleen de nieuwe partition-kolom voor bestaande herinneringen; raak oude kolommen niet aan.
    this.raw.exec(`
      UPDATE memories SET partition = kind
      WHERE partition IS NULL AND kind IN ('episodic','social','creation','discovery');
      CREATE INDEX IF NOT EXISTS idx_memories_partition ON memories(partition);
      CREATE INDEX IF NOT EXISTS idx_artifacts_wall_slot ON artifacts(wall_slot);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_artifacts_wall_slot_unique ON artifacts(wall_slot) WHERE wall_slot IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_offerings_sorter ON shrine_offerings(sorter_status, status);
    `);
  }

  /* ----------------------------- Kennis-index (FTS5) ----------------------------- */

  private ensureKnowledgeIndex(): void {
    try {
      const version = this.getKv(KNOWLEDGE_FTS_KV_KEY);
      const sourceRow = this.raw
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM memories WHERE archived = 0) +
             (SELECT COUNT(*) FROM character_sheet_lines WHERE active = 1) +
             (SELECT COUNT(*) FROM beliefs) +
             (SELECT COUNT(*) FROM causal_learnings) AS c`,
        )
        .get() as Row;
      const indexedRow = this.raw.prepare("SELECT COUNT(*) AS c FROM knowledge_fts").get() as Row;
      if (version !== KNOWLEDGE_FTS_VERSION || Number(sourceRow.c) !== Number(indexedRow.c)) {
        this.rebuildKnowledgeIndex();
      }
      this.setKv(KNOWLEDGE_FTS_KV_KEY, KNOWLEDGE_FTS_VERSION);
    } catch {
      // De zoekindex is optioneel voor de simulatie; een fout mag het starten nooit blokkeren.
    }
  }

  /** Herbouwt de compacte FTS5-index uit herinneringen, karakterblad, overtuigingen en causale lessen. */
  rebuildKnowledgeIndex(): void {
    const insert = this.raw.prepare(
      "INSERT INTO knowledge_fts (kind, ref_id, title, summary, detail) VALUES (?, ?, ?, ?, ?)",
    );
    const tx = this.raw.transaction(() => {
      this.raw.prepare("DELETE FROM knowledge_fts").run();
      const memories = this.raw.prepare("SELECT * FROM memories WHERE archived = 0").all() as Row[];
      for (const row of memories) {
        const m = this.mapMemory(row);
        insert.run("memory", String(m.id), m.kind, summarizeKnowledge(m.text), m.text);
      }
      const sheets = this.raw.prepare("SELECT * FROM character_sheet_lines WHERE active = 1").all() as Row[];
      for (const row of sheets) {
        const line = this.mapSheetLine(row);
        insert.run("sheet", String(line.id), line.section, summarizeKnowledge(line.text), line.text);
      }
      const beliefs = this.raw.prepare("SELECT * FROM beliefs").all() as Row[];
      for (const row of beliefs) {
        const text = String(row.text);
        insert.run("belief", String(row.id), "overtuiging", summarizeKnowledge(text), text);
      }
      const causals = this.raw.prepare("SELECT * FROM causal_learnings").all() as Row[];
      for (const row of causals) {
        const record = this.mapCausal(row);
        insert.run(
          "causal",
          `${record.action_type}@${record.location_id}`,
          record.action_type,
          summarizeKnowledge(record.effect_summary),
          `effect: ${record.effect_summary} | stemming ${record.avg_mood_delta} | energie ${record.avg_energy_delta} | bevestigd ${record.borne_out_count}`,
        );
      }
    });
    tx();
    this.setKv(KNOWLEDGE_FTS_KV_KEY, KNOWLEDGE_FTS_VERSION);
  }

  indexKnowledge(kind: KnowledgeKind, refId: string, title: string, summary: string, detail: string): void {
    this.raw.prepare("DELETE FROM knowledge_fts WHERE kind = ? AND ref_id = ?").run(kind, refId);
    this.raw
      .prepare("INSERT INTO knowledge_fts (kind, ref_id, title, summary, detail) VALUES (?, ?, ?, ?, ?)")
      .run(kind, refId, title, summarizeKnowledge(summary), detail);
  }

  removeKnowledge(kind: KnowledgeKind, refId: string): void {
    this.raw.prepare("DELETE FROM knowledge_fts WHERE kind = ? AND ref_id = ?").run(kind, refId);
  }

  private hasKnowledge(kind: KnowledgeKind, refId: string): boolean {
    const row = this.raw
      .prepare("SELECT 1 AS x FROM knowledge_fts WHERE kind = ? AND ref_id = ? LIMIT 1")
      .get(kind, refId) as Row | undefined;
    return Boolean(row);
  }

  private indexMemoryRow(memory: MemoryRecord): void {
    try {
      if (memory.archived) this.removeKnowledge("memory", String(memory.id));
      else this.indexKnowledge("memory", String(memory.id), memory.kind, memory.text, memory.text);
    } catch {
      // indexfout negeert de schrijfactie niet
    }
  }

  private syncMemoryIndex(id: number): void {
    try {
      const row = this.raw.prepare("SELECT * FROM memories WHERE id = ?").get(id) as Row | undefined;
      if (!row) return;
      const memory = this.mapMemory(row);
      if (memory.archived) this.removeKnowledge("memory", String(id));
      else if (!this.hasKnowledge("memory", String(id))) {
        this.indexKnowledge("memory", String(id), memory.kind, memory.text, memory.text);
      }
    } catch {
      // negeren
    }
  }

  private indexSheetRow(line: CharacterSheetLine): void {
    try {
      if (line.active === 1) this.indexKnowledge("sheet", String(line.id), line.section, line.text, line.text);
      else this.removeKnowledge("sheet", String(line.id));
    } catch {
      // negeren
    }
  }

  private syncSheetIndex(id: number): void {
    try {
      const row = this.raw.prepare("SELECT * FROM character_sheet_lines WHERE id = ?").get(id) as Row | undefined;
      if (row) this.indexSheetRow(this.mapSheetLine(row));
    } catch {
      // negeren
    }
  }

  private indexBeliefRow(row: Row): void {
    try {
      const id = Number(row.id);
      const text = String(row.text);
      this.indexKnowledge("belief", String(id), "overtuiging", text, text);
    } catch {
      // negeren
    }
  }

  private indexCausalRow(row: Row): void {
    try {
      const record = this.mapCausal(row);
      this.indexKnowledge(
        "causal",
        `${record.action_type}@${record.location_id}`,
        record.action_type,
        record.effect_summary,
        `effect: ${record.effect_summary} | stemming ${record.avg_mood_delta} | energie ${record.avg_energy_delta} | bevestigd ${record.borne_out_count}`,
      );
    } catch {
      // negeren
    }
  }

  /** Licht zoeken in de FTS5-index; onveilige of lege queries geven rustig een lege lijst. */
  searchKnowledge(query: string, opts: { kinds?: KnowledgeKind[]; limit?: number } = {}): KnowledgeHit[] {
    const match = buildFtsMatch(String(query ?? ""));
    if (!match) return [];
    const kinds = (opts.kinds ?? []).filter((kind): kind is KnowledgeKind => KNOWLEDGE_KINDS.includes(kind));
    const rawLimit = opts.limit === undefined ? 5 : Math.trunc(opts.limit);
    const limit = Math.max(1, Math.min(20, Number.isFinite(rawLimit) ? rawLimit : 5));
    const kindSql = kinds.length > 0 ? ` AND kind IN (${kinds.map(() => "?").join(",")})` : "";
    try {
      const rows = this.raw
        .prepare(
          `SELECT kind, ref_id, title, summary, detail, bm25(knowledge_fts) AS rank
           FROM knowledge_fts
           WHERE knowledge_fts MATCH ?${kindSql}
           ORDER BY rank ASC, rowid DESC
           LIMIT ?`,
        )
        .all(match, ...kinds, limit) as Row[];
      return rows.map((row) => {
        const rank = Number(row.rank ?? 0);
        return {
          kind: String(row.kind) as KnowledgeKind,
          ref_id: String(row.ref_id),
          title: String(row.title ?? ""),
          summary: String(row.summary ?? ""),
          detail: String(row.detail ?? ""),
          score: Number.isFinite(rank) ? Math.round(-rank * 1000) / 1000 : 0,
        };
      });
    } catch {
      return [];
    }
  }

  getKnowledgeDetail(kind: KnowledgeKind, refId: string): KnowledgeHit | null {
    if (!KNOWLEDGE_KINDS.includes(kind)) return null;
    try {
      const row = this.raw
        .prepare(
          `SELECT kind, ref_id, title, summary, detail FROM knowledge_fts
           WHERE kind = ? AND ref_id = ? ORDER BY rowid DESC LIMIT 1`,
        )
        .get(kind, String(refId)) as Row | undefined;
      if (!row) return null;
      return {
        kind: String(row.kind) as KnowledgeKind,
        ref_id: String(row.ref_id),
        title: String(row.title ?? ""),
        summary: String(row.summary ?? ""),
        detail: String(row.detail ?? ""),
        score: 0,
      };
    } catch {
      return null;
    }
  }

  /* ------------------------------ Agent state ------------------------------ */

  getAgentState(): PersistedAgentState | null {
    const row = this.raw.prepare("SELECT * FROM agent_state WHERE id = 1").get() as Row | undefined;
    if (!row) return null;
    return {
      world_day: Number(row.world_day),
      world_minute: Number(row.world_minute),
      is_sleeping: Number(row.is_sleeping),
      current_location: String(row.current_location),
      pos_x: Number(row.pos_x),
      pos_y: Number(row.pos_y),
      pos_z: Number(row.pos_z),
      current_action: (row.current_action as string | null) ?? null,
      action_started_at: (row.action_started_at as string | null) ?? null,
      action_ends_at: (row.action_ends_at as string | null) ?? null,
      thought: String(row.thought ?? ""),
      speech: (row.speech as string | null) ?? null,
      speech_expires_at: (row.speech_expires_at as string | null) ?? null,
      need_rest: Number(row.need_rest),
      need_curiosity: Number(row.need_curiosity),
      need_social: Number(row.need_social),
      need_expression: Number(row.need_expression),
      need_quiet: Number(row.need_quiet),
      need_food: Number(row.need_food ?? 0.7),
      need_stimulation: Number(row.need_stimulation ?? 0.55),
      mood: Number(row.mood),
      energy: Number(row.energy),
      feeling_words: String(row.feeling_words ?? ""),
      weather_mood_modifier: Number(row.weather_mood_modifier ?? 0),
      updated_at: String(row.updated_at),
    };
  }

  saveAgentState(state: PersistedAgentState): void {
    this.raw
      .prepare(
        `INSERT INTO agent_state (
          id, world_day, world_minute, is_sleeping, current_location, pos_x, pos_y, pos_z,
          current_action, action_started_at, action_ends_at, thought, speech, speech_expires_at,
          need_rest, need_curiosity, need_social, need_expression, need_quiet, need_food, need_stimulation,
          mood, energy, feeling_words, weather_mood_modifier, updated_at
        ) VALUES (
          1, @world_day, @world_minute, @is_sleeping, @current_location, @pos_x, @pos_y, @pos_z,
          @current_action, @action_started_at, @action_ends_at, @thought, @speech, @speech_expires_at,
          @need_rest, @need_curiosity, @need_social, @need_expression, @need_quiet, @need_food, @need_stimulation,
          @mood, @energy, @feeling_words, @weather_mood_modifier, @updated_at
        )
        ON CONFLICT(id) DO UPDATE SET
          world_day = excluded.world_day,
          world_minute = excluded.world_minute,
          is_sleeping = excluded.is_sleeping,
          current_location = excluded.current_location,
          pos_x = excluded.pos_x,
          pos_y = excluded.pos_y,
          pos_z = excluded.pos_z,
          current_action = excluded.current_action,
          action_started_at = excluded.action_started_at,
          action_ends_at = excluded.action_ends_at,
          thought = excluded.thought,
          speech = excluded.speech,
          speech_expires_at = excluded.speech_expires_at,
          need_rest = excluded.need_rest,
          need_curiosity = excluded.need_curiosity,
          need_social = excluded.need_social,
          need_expression = excluded.need_expression,
          need_quiet = excluded.need_quiet,
          need_food = excluded.need_food,
          need_stimulation = excluded.need_stimulation,
          mood = excluded.mood,
          energy = excluded.energy,
          feeling_words = excluded.feeling_words,
          weather_mood_modifier = excluded.weather_mood_modifier,
          updated_at = excluded.updated_at`,
      )
      .run({ ...state, speech_expires_at: state.speech_expires_at ?? null });
  }

  /* ----------------------------- Character sheet ----------------------------- */

  initLockedSheet(sheet: CharacterCore["character_sheet_locked"], createdAt: string = nowIso()): void {
    const insert = this.raw.prepare(
      `INSERT INTO character_sheet_lines (section, text, locked, evidence_nights, last_confirmed_day, created_at, active)
       VALUES (?, ?, 1, 0, NULL, ?, 1)`,
    );
    const exists = this.raw.prepare(
      "SELECT id FROM character_sheet_lines WHERE locked = 1 AND section = ? AND text = ? LIMIT 1",
    );
    const tx = this.raw.transaction(() => {
      const sections: Array<[CharacterSheetLine["section"], string[]]> = [
        ["core", sheet.core],
        ["drives", sheet.drives],
        ["quirks", sheet.quirks],
        ["fears", sheet.fears],
      ];
      for (const [section, lines] of sections) {
        for (const text of lines) {
          if (!exists.get(section, text)) insert.run(section, text, createdAt);
        }
      }
    });
    tx();
  }

  private mapSheetLine(r: Row): CharacterSheetLine {
    return {
      id: Number(r.id),
      section: r.section as CharacterSheetLine["section"],
      text: String(r.text),
      locked: Number(r.locked),
      evidence_nights: Number(r.evidence_nights),
      last_confirmed_day: r.last_confirmed_day === null || r.last_confirmed_day === undefined ? null : Number(r.last_confirmed_day),
      created_at: String(r.created_at),
      active: Number(r.active),
    };
  }

  getSheetLines(opts: { activeOnly?: boolean } = {}): CharacterSheetLine[] {
    const where = opts.activeOnly ? "WHERE active = 1" : "";
    const rows = this.raw
      .prepare(
        `SELECT * FROM character_sheet_lines ${where}
         ORDER BY CASE section WHEN 'core' THEN 0 WHEN 'drives' THEN 1 WHEN 'quirks' THEN 2 WHEN 'fears' THEN 3 ELSE 4 END, id ASC`,
      )
      .all() as Row[];
    return rows.map((r) => this.mapSheetLine(r));
  }

  insertSheetLine(input: {
    section: CharacterSheetLine["section"];
    text: string;
    locked?: boolean;
    evidence_nights?: number;
    last_confirmed_day?: number | null;
    active?: boolean;
    created_at?: string;
  }): CharacterSheetLine {
    const info = this.raw
      .prepare(
        `INSERT INTO character_sheet_lines (section, text, locked, evidence_nights, last_confirmed_day, created_at, active)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.section,
        input.text.trim(),
        input.locked ? 1 : 0,
        input.evidence_nights ?? 0,
        input.last_confirmed_day ?? null,
        input.created_at ?? nowIso(),
        input.active === false ? 0 : 1,
      );
    const row = this.raw.prepare("SELECT * FROM character_sheet_lines WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    const line = this.mapSheetLine(row);
    this.indexSheetRow(line);
    return line;
  }

  updateSheetLine(
    id: number,
    patch: Partial<Pick<CharacterSheetLine, "evidence_nights" | "last_confirmed_day" | "active" | "text">>,
  ): void {
    const allowed = ["evidence_nights", "last_confirmed_day", "active", "text"];
    const clean: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in patch && (patch as Record<string, unknown>)[key] !== undefined) clean[key] = (patch as Record<string, unknown>)[key];
    }
    const update = buildUpdate(clean);
    if (!update) return;
    this.raw.prepare(`UPDATE character_sheet_lines SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    this.syncSheetIndex(id);
  }

  /* --------------------------------- Memories -------------------------------- */

  private mapMemory(r: Row): MemoryRecord {
    return {
      id: Number(r.id),
      text: String(r.text),
      kind: r.kind as MemoryRecord["kind"],
      strength: Number(r.strength),
      recalled: Number(r.recalled),
      created_day: Number(r.created_day),
      created_at: String(r.created_at),
      last_recalled_at: (r.last_recalled_at as string | null) ?? null,
      archived: Number(r.archived ?? 0),
      archived_at: (r.archived_at as string | null) ?? null,
      meta_json: (r.meta_json as string | null) ?? null,
    };
  }

  getMemories(opts: { includeArchived?: boolean; limit?: number } = {}): MemoryRecord[] {
    const where = opts.includeArchived ? "" : "WHERE archived = 0";
    const limit = opts.limit !== undefined ? Math.max(0, opts.limit) : -1;
    const rows = this.raw
      .prepare(`SELECT * FROM memories ${where} ORDER BY created_day DESC, strength DESC, id DESC LIMIT ?`)
      .all(limit) as Row[];
    return rows.map((r) => this.mapMemory(r));
  }

  countActiveMemories(): number {
    const row = this.raw.prepare("SELECT COUNT(*) AS c FROM memories WHERE archived = 0").get() as Row;
    return Number(row.c);
  }

  countArchivedMemories(): number {
    const row = this.raw.prepare("SELECT COUNT(*) AS c FROM memories WHERE archived = 1").get() as Row;
    return Number(row.c);
  }

  insertMemory(input: MemoryInput): MemoryRecord {
    const info = this.raw
      .prepare(
        `INSERT INTO memories (text, kind, strength, recalled, created_day, created_at, last_recalled_at, archived, archived_at, meta_json)
         VALUES (?, ?, ?, 0, ?, ?, NULL, 0, NULL, ?)`,
      )
      .run(
        input.text.trim(),
        input.kind,
        Math.min(1, Math.max(0, input.strength)),
        input.created_day,
        input.created_at ?? nowIso(),
        input.meta_json ?? null,
      );
    const row = this.raw.prepare("SELECT * FROM memories WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    const memory = this.mapMemory(row);
    this.indexMemoryRow(memory);
    return memory;
  }

  updateMemory(
    id: number,
    patch: Partial<Pick<MemoryRecord, "recalled" | "last_recalled_at" | "strength" | "archived" | "archived_at">>,
  ): void {
    const allowed = ["recalled", "last_recalled_at", "strength", "archived", "archived_at"];
    const clean: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in patch && (patch as Record<string, unknown>)[key] !== undefined) clean[key] = (patch as Record<string, unknown>)[key];
    }
    const update = buildUpdate(clean);
    if (!update) return;
    this.raw.prepare(`UPDATE memories SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    this.syncMemoryIndex(id);
  }

  /* --------------------------------- Beliefs --------------------------------- */

  getBeliefs(): BeliefRecord[] {
    return this.raw
      .prepare("SELECT * FROM beliefs ORDER BY confidence DESC, evidence DESC, id DESC")
      .all()
      .map((r) => {
        const row = r as Row;
        return {
          id: Number(row.id),
          text: String(row.text),
          confidence: Number(row.confidence),
          evidence: Number(row.evidence),
          updated_at: String(row.updated_at),
        };
      });
  }

  upsertBelief(input: { text: string; confidence: number; evidenceDelta: number; updated_at?: string }): BeliefRecord {
    const text = input.text.trim();
    const confidence = Math.min(1, Math.max(0, input.confidence));
    const delta = Math.max(0, Math.trunc(input.evidenceDelta));
    const updatedAt = input.updated_at ?? nowIso();
    const existing = this.raw.prepare("SELECT * FROM beliefs WHERE text = ? COLLATE NOCASE LIMIT 1").get(text) as Row | undefined;
    if (existing) {
      this.raw
        .prepare("UPDATE beliefs SET confidence = ?, evidence = evidence + ?, updated_at = ? WHERE id = ?")
        .run(confidence, delta, updatedAt, Number(existing.id));
      const updated = this.raw.prepare("SELECT * FROM beliefs WHERE id = ?").get(Number(existing.id)) as Row;
      this.indexBeliefRow(updated);
      return {
        id: Number(updated.id),
        text: String(updated.text),
        confidence: Number(updated.confidence),
        evidence: Number(updated.evidence),
        updated_at: String(updated.updated_at),
      };
    }
    const info = this.raw
      .prepare("INSERT INTO beliefs (text, confidence, evidence, updated_at) VALUES (?, ?, ?, ?)")
      .run(text, confidence, Math.max(1, delta), updatedAt);
    const created = this.raw.prepare("SELECT * FROM beliefs WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    this.indexBeliefRow(created);
    return {
      id: Number(created.id),
      text: String(created.text),
      confidence: Number(created.confidence),
      evidence: Number(created.evidence),
      updated_at: String(created.updated_at),
    };
  }

  /* ----------------------------- Causal learnings ---------------------------- */

  private mapCausal(row: Row): CausalLearningRecord {
    return {
      id: Number(row.id),
      action_type: String(row.action_type),
      location_id: String(row.location_id),
      effect_summary: String(row.effect_summary),
      avg_mood_delta: Number(row.avg_mood_delta),
      avg_energy_delta: Number(row.avg_energy_delta),
      borne_out_count: Number(row.borne_out_count),
      updated_at: String(row.updated_at),
    };
  }

  getCausalLearnings(): CausalLearningRecord[] {
    return this.raw
      .prepare("SELECT * FROM causal_learnings ORDER BY borne_out_count DESC, updated_at DESC, id ASC")
      .all()
      .map((r) => this.mapCausal(r as Row));
  }

  upsertCausalLearning(input: {
    action_type: string;
    location_id: string;
    effect_summary: string;
    avg_mood_delta: number;
    avg_energy_delta: number;
    borne_out_count: number;
    updated_at?: string;
  }): CausalLearningRecord {
    this.raw
      .prepare(
        `INSERT INTO causal_learnings (action_type, location_id, effect_summary, avg_mood_delta, avg_energy_delta, borne_out_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(action_type, location_id) DO UPDATE SET
           effect_summary = excluded.effect_summary,
           avg_mood_delta = excluded.avg_mood_delta,
           avg_energy_delta = excluded.avg_energy_delta,
           borne_out_count = excluded.borne_out_count,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.action_type,
        input.location_id,
        input.effect_summary,
        input.avg_mood_delta,
        input.avg_energy_delta,
        input.borne_out_count,
        input.updated_at ?? nowIso(),
      );
    const row = this.raw
      .prepare("SELECT * FROM causal_learnings WHERE action_type = ? AND location_id = ?")
      .get(input.action_type, input.location_id) as Row;
    this.indexCausalRow(row);
    return this.mapCausal(row);
  }

  /* --------------------------------- Interests -------------------------------- */

  private mapInterest(row: Row): InterestRecord {
    return {
      id: Number(row.id),
      topic: String(row.topic),
      stage: row.stage as InterestStage,
      momentum: Number(row.momentum),
      last_touched_day: Number(row.last_touched_day),
      history_json: String(row.history_json ?? "[]"),
    };
  }

  getInterests(): InterestRecord[] {
    return this.raw
      .prepare("SELECT * FROM interests ORDER BY momentum DESC, last_touched_day DESC, topic ASC")
      .all()
      .map((r) => this.mapInterest(r as Row));
  }

  upsertInterest(input: {
    topic: string;
    stage: InterestStage;
    momentum: number;
    last_touched_day: number;
    history_json: string;
  }): InterestRecord {
    this.raw
      .prepare(
        `INSERT INTO interests (topic, stage, momentum, last_touched_day, history_json)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(topic) DO UPDATE SET
           stage = excluded.stage,
           momentum = excluded.momentum,
           last_touched_day = excluded.last_touched_day,
           history_json = excluded.history_json`,
      )
      .run(input.topic, input.stage, input.momentum, input.last_touched_day, input.history_json);
    const row = this.raw.prepare("SELECT * FROM interests WHERE topic = ?").get(input.topic) as Row;
    return this.mapInterest(row);
  }

  updateInterest(
    id: number,
    patch: Partial<Pick<InterestRecord, "stage" | "momentum" | "last_touched_day" | "history_json">>,
  ): void {
    const allowed = ["stage", "momentum", "last_touched_day", "history_json"];
    const clean: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in patch && (patch as Record<string, unknown>)[key] !== undefined) clean[key] = (patch as Record<string, unknown>)[key];
    }
    const update = buildUpdate(clean);
    if (!update) return;
    this.raw.prepare(`UPDATE interests SET ${update.sql} WHERE id = ?`).run(...update.values, id);
  }

  /* -------------------------------- Action log -------------------------------- */

  insertActionLog(input: ActionLogInput): ActionLogRecord {
    const info = this.raw
      .prepare(
        `INSERT INTO action_log (
          world_day, world_minute, action_type, target_location, payload_json, reason_why, speech,
          decision_source, model_name, prompt_tokens, completion_tokens, latency_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.world_day,
        input.world_minute,
        input.action_type,
        input.target_location ?? null,
        input.payload_json ?? null,
        input.reason_why ?? null,
        input.speech ?? null,
        input.decision_source,
        input.model_name ?? null,
        input.prompt_tokens ?? null,
        input.completion_tokens ?? null,
        input.latency_ms ?? null,
        input.created_at ?? nowIso(),
      );
    const row = this.raw.prepare("SELECT * FROM action_log WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return asActionLog(row);
  }

  listActionLogs(query: ActionLogQuery = {}): ActionLogRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (query.sinceDay !== undefined) {
      clauses.push("world_day >= ?");
      params.push(query.sinceDay);
    }
    if (query.day !== undefined) {
      clauses.push("world_day = ?");
      params.push(query.day);
    }
    if (query.sinceIso !== undefined) {
      clauses.push("created_at >= ?");
      params.push(query.sinceIso);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = query.limit !== undefined ? Math.max(0, query.limit) : -1;
    const rows = this.raw
      .prepare(`SELECT * FROM action_log ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map(asActionLog);
  }

  countActionLogsToday(worldDay: number): number {
    const row = this.raw.prepare("SELECT COUNT(*) AS c FROM action_log WHERE world_day = ?").get(worldDay) as Row;
    return Number(row.c);
  }

  countDistinctWorldDays(): number {
    const row = this.raw.prepare("SELECT COUNT(DISTINCT world_day) AS c FROM action_log").get() as Row;
    return Number(row.c);
  }

  /* --------------------------------- Offerings -------------------------------- */

  private mapOffering(row: Row): OfferingRecord {
    return {
      id: Number(row.id),
      visitor_name: String(row.visitor_name),
      message: String(row.message),
      attachment_url: (row.attachment_url as string | null) ?? null,
      status: row.status as OfferingStatus,
      agent_reply: (row.agent_reply as string | null) ?? null,
      created_at: String(row.created_at),
      reviewed_at: (row.reviewed_at as string | null) ?? null,
    };
  }

  createOffering(input: { visitor_name: string; message: string; attachment_url?: string | null }): OfferingRecord {
    const info = this.raw
      .prepare(
        `INSERT INTO shrine_offerings (visitor_name, message, attachment_url, status, agent_reply, created_at, reviewed_at)
         VALUES (?, ?, ?, 'pending', NULL, ?, NULL)`,
      )
      .run(input.visitor_name.trim(), input.message.trim(), input.attachment_url ?? null, nowIso());
    const row = this.raw.prepare("SELECT * FROM shrine_offerings WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapOffering(row);
  }

  getOffering(id: number): OfferingRecord | null {
    const row = this.raw.prepare("SELECT * FROM shrine_offerings WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapOffering(row) : null;
  }

  listOfferings(opts: { status?: OfferingStatus; limit?: number } = {}): OfferingRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (opts.status) {
      clauses.push("status = ?");
      params.push(opts.status);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = opts.limit !== undefined ? Math.max(0, opts.limit) : -1;
    const rows = this.raw
      .prepare(`SELECT * FROM shrine_offerings ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map((r) => this.mapOffering(r));
  }

  updateOffering(id: number, patch: Partial<Pick<OfferingRecord, "status" | "agent_reply" | "reviewed_at">>): OfferingRecord {
    const allowed = ["status", "agent_reply", "reviewed_at"];
    const clean: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in patch && (patch as Record<string, unknown>)[key] !== undefined) clean[key] = (patch as Record<string, unknown>)[key];
    }
    const update = buildUpdate(clean);
    if (update) {
      this.raw.prepare(`UPDATE shrine_offerings SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    }
    const updated = this.getOffering(id);
    if (!updated) throw new Error(`Offering ${id} niet gevonden`);
    return updated;
  }

  countPendingOfferings(): number {
    const row = this.raw.prepare("SELECT COUNT(*) AS c FROM shrine_offerings WHERE status = 'pending'").get() as Row;
    return Number(row.c);
  }

  countOfferings(): number {
    const row = this.raw.prepare("SELECT COUNT(*) AS c FROM shrine_offerings").get() as Row;
    return Number(row.c);
  }

  /* ------------------------------ Waiting room ------------------------------- */

  private mapTask(row: Row): WaitingRoomTaskRecord {
    return {
      id: Number(row.id),
      offering_id: row.offering_id === null || row.offering_id === undefined ? null : Number(row.offering_id),
      requester_name: String(row.requester_name),
      task_summary: String(row.task_summary),
      status: row.status as WaitingRoomStatus,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  createWaitingRoomTask(input: {
    offering_id: number | null;
    requester_name: string;
    task_summary: string;
    status?: WaitingRoomStatus;
  }): WaitingRoomTaskRecord {
    const now = nowIso();
    const info = this.raw
      .prepare(
        `INSERT INTO waiting_room_tasks (offering_id, requester_name, task_summary, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(input.offering_id ?? null, input.requester_name.trim(), input.task_summary.trim(), input.status ?? "offered", now, now);
    const row = this.raw.prepare("SELECT * FROM waiting_room_tasks WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapTask(row);
  }

  listWaitingRoomTasks(limit = 50): WaitingRoomTaskRecord[] {
    const rows = this.raw
      .prepare("SELECT * FROM waiting_room_tasks ORDER BY id DESC LIMIT ?")
      .all(Math.max(0, limit)) as Row[];
    return rows.map((r) => this.mapTask(r));
  }

  updateWaitingRoomTask(id: number, patch: Partial<Pick<WaitingRoomTaskRecord, "status" | "task_summary">>): void {
    const now = nowIso();
    const sets: string[] = ["updated_at = ?"];
    const values: unknown[] = [now];
    if (patch.status !== undefined) {
      sets.push("status = ?");
      values.push(patch.status);
    }
    if (patch.task_summary !== undefined) {
      sets.push("task_summary = ?");
      values.push(patch.task_summary);
    }
    this.raw.prepare(`UPDATE waiting_room_tasks SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
  }

  /* --------------------------------- Artifacts -------------------------------- */

  private mapArtifact(row: Row): ArtifactRecord {
    return {
      id: Number(row.id),
      kind: row.kind as ArtifactKind,
      title: String(row.title),
      content: String(row.content),
      world_day: Number(row.world_day),
      created_at: String(row.created_at),
    };
  }

  insertArtifact(input: { kind: ArtifactKind; title: string; content: string; world_day: number; created_at?: string }): ArtifactRecord {
    const info = this.raw
      .prepare("INSERT INTO artifacts (kind, title, content, world_day, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(input.kind, input.title, input.content, input.world_day, input.created_at ?? nowIso());
    const row = this.raw.prepare("SELECT * FROM artifacts WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapArtifact(row);
  }

  listArtifacts(opts: { kind?: ArtifactKind; limit?: number } = {}): ArtifactRecord[] {
    const params: unknown[] = [];
    let where = "";
    if (opts.kind) {
      where = "WHERE kind = ?";
      params.push(opts.kind);
    }
    const limit = opts.limit !== undefined ? Math.max(0, opts.limit) : -1;
    const rows = this.raw
      .prepare(`SELECT * FROM artifacts ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map((r) => this.mapArtifact(r));
  }

  getArtifact(id: number): ArtifactRecord | null {
    const row = this.raw.prepare("SELECT * FROM artifacts WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapArtifact(row) : null;
  }

  getLatestArtifact(kind: ArtifactKind): ArtifactRecord | null {
    const row = this.raw.prepare("SELECT * FROM artifacts WHERE kind = ? ORDER BY id DESC LIMIT 1").get(kind) as Row | undefined;
    return row ? this.mapArtifact(row) : null;
  }

  countArtifacts(): number {
    const row = this.raw.prepare("SELECT COUNT(*) AS c FROM artifacts").get() as Row;
    return Number(row.c);
  }

  /* --------------------------------- LLM calls -------------------------------- */

  insertLlmCall(input: LlmCallInput): void {
    this.raw
      .prepare(
        `INSERT INTO llm_calls (world_day, tier, model_name, prompt_tokens, completion_tokens, latency_ms, ok, outcome, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.world_day,
        input.tier,
        input.model_name,
        Math.max(0, Math.trunc(input.prompt_tokens)),
        Math.max(0, Math.trunc(input.completion_tokens)),
        Math.max(0, Math.round(input.latency_ms)),
        input.ok ? 1 : 0,
        input.outcome,
        input.created_at ?? nowIso(),
      );
  }

  listLlmCallsSince(sinceIso: string): LlmCallRecord[] {
    const rows = this.raw
      .prepare("SELECT * FROM llm_calls WHERE created_at >= ? ORDER BY id DESC")
      .all(sinceIso) as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      world_day: Number(r.world_day),
      tier: r.tier as LlmCallRecord["tier"],
      model_name: String(r.model_name),
      prompt_tokens: Number(r.prompt_tokens),
      completion_tokens: Number(r.completion_tokens),
      latency_ms: Number(r.latency_ms),
      ok: Number(r.ok),
      outcome: String(r.outcome),
      created_at: String(r.created_at),
    }));
  }

  countLlmCallsToday(worldDay: number): { calls: number; prompt: number; completion: number } {
    const row = this.raw
      .prepare(
        `SELECT COUNT(*) AS calls, COALESCE(SUM(prompt_tokens), 0) AS prompt, COALESCE(SUM(completion_tokens), 0) AS completion
         FROM llm_calls WHERE world_day = ?`,
      )
      .get(worldDay) as Row;
    return { calls: Number(row.calls), prompt: Number(row.prompt), completion: Number(row.completion) };
  }

  countDecisionSourcesSince(sinceIso: string): { source: string; count: number }[] {
    const rows = this.raw
      .prepare(
        `SELECT decision_source AS source, COUNT(*) AS count
         FROM action_log WHERE created_at >= ?
         GROUP BY decision_source ORDER BY count DESC, source ASC`,
      )
      .all(sinceIso) as Row[];
    return rows.map((r) => ({ source: String(r.source), count: Number(r.count) }));
  }

  /* ----------------------------------- KV ----------------------------------- */

  getKv(key: string): string | null {
    const row = this.raw.prepare("SELECT value FROM kv WHERE key = ?").get(key) as Row | undefined;
    return row ? String(row.value) : null;
  }

  setKv(key: string, value: string): void {
    this.raw
      .prepare(
        `INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, value, nowIso());
  }

  /* -------------------------------- Companion -------------------------------- */

  getCompanionState(): CompanionState | null {
    const row = this.raw.prepare("SELECT state_json FROM companion_state WHERE id = 1").get() as Row | undefined;
    if (!row) return null;
    try {
      return JSON.parse(String(row.state_json)) as CompanionState;
    } catch {
      return null;
    }
  }

  saveCompanionState(state: CompanionState): void {
    this.raw
      .prepare(
        `INSERT INTO companion_state (id, state_json, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
      )
      .run(JSON.stringify(state), nowIso());
  }

  /* -------------------------------- Hulpacties -------------------------------- */

  private mapHelpAction(row: Row): HelpActionRecord {
    let payload: Record<string, unknown> = {};
    const rawPayload = row.payload_json;
    if (typeof rawPayload === "string" && rawPayload.trim()) {
      try {
        const parsed: unknown = JSON.parse(rawPayload);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          payload = parsed as Record<string, unknown>;
        }
      } catch {
        payload = {};
      }
    }
    return {
      id: String(row.id),
      visitor_id: String(row.visitor_id),
      kind: row.kind as HelpKind,
      status: row.status as HelpStatus,
      created_tick: Number(row.created_tick ?? 0),
      start_tick: row.start_tick === null || row.start_tick === undefined ? null : Number(row.start_tick),
      end_tick: row.end_tick === null || row.end_tick === undefined ? null : Number(row.end_tick),
      target_location: String(row.target_location),
      payload,
      applied: Number(row.applied ?? 0) === 1,
      idempotency_key: String(row.idempotency_key),
      result_text: (row.result_text as string | null) ?? null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  insertHelpAction(input: {
    id: string;
    visitor_id: string;
    kind: HelpKind;
    status?: HelpStatus;
    created_tick: number;
    target_location: string;
    payload: Record<string, unknown>;
    idempotency_key: string;
    created_at?: string;
  }): HelpActionRecord {
    const now = input.created_at ?? nowIso();
    this.raw
      .prepare(
        `INSERT INTO help_actions (
          id, visitor_id, kind, status, created_tick, start_tick, end_tick, target_location,
          payload_json, idempotency_key, applied, result_text, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 0, NULL, ?, ?)`,
      )
      .run(
        input.id,
        input.visitor_id,
        input.kind,
        input.status ?? "queued",
        Math.max(0, Math.trunc(input.created_tick)),
        input.target_location,
        JSON.stringify(input.payload ?? {}),
        input.idempotency_key,
        now,
        now,
      );
    const row = this.raw.prepare("SELECT * FROM help_actions WHERE id = ?").get(input.id) as Row;
    return this.mapHelpAction(row);
  }

  getHelpAction(id: string): HelpActionRecord | null {
    const row = this.raw.prepare("SELECT * FROM help_actions WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapHelpAction(row) : null;
  }

  getHelpActionByIdempotencyKey(key: string): HelpActionRecord | null {
    const row = this.raw.prepare("SELECT * FROM help_actions WHERE idempotency_key = ?").get(key) as Row | undefined;
    return row ? this.mapHelpAction(row) : null;
  }

  listHelpActions(opts: { statuses?: HelpStatus[]; kind?: HelpKind; limit?: number } = {}): HelpActionRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (opts.statuses && opts.statuses.length > 0) {
      clauses.push(`status IN (${opts.statuses.map(() => "?").join(", ")})`);
      params.push(...opts.statuses);
    }
    if (opts.kind) {
      clauses.push("kind = ?");
      params.push(opts.kind);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = opts.limit !== undefined ? Math.max(0, opts.limit) : -1;
    const rows = this.raw
      .prepare(`SELECT * FROM help_actions ${where} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map((r) => this.mapHelpAction(r));
  }

  countHelpActions(statuses: HelpStatus[]): number {
    if (statuses.length === 0) return 0;
    const row = this.raw
      .prepare(`SELECT COUNT(*) AS c FROM help_actions WHERE status IN (${statuses.map(() => "?").join(", ")})`)
      .get(...statuses) as Row;
    return Number(row.c);
  }

  updateHelpAction(
    id: string,
    patch: Partial<Pick<HelpActionRecord, "status" | "start_tick" | "end_tick" | "target_location" | "applied" | "result_text" | "payload">>,
  ): HelpActionRecord | null {
    const existing = this.getHelpAction(id);
    if (!existing) return null;
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.status !== undefined) {
      sets.push("status = ?");
      values.push(patch.status);
    }
    if (patch.start_tick !== undefined) {
      sets.push("start_tick = ?");
      values.push(patch.start_tick);
    }
    if (patch.end_tick !== undefined) {
      sets.push("end_tick = ?");
      values.push(patch.end_tick);
    }
    if (patch.target_location !== undefined) {
      sets.push("target_location = ?");
      values.push(patch.target_location);
    }
    if (patch.applied !== undefined) {
      sets.push("applied = ?");
      values.push(patch.applied ? 1 : 0);
    }
    if (patch.result_text !== undefined) {
      sets.push("result_text = ?");
      values.push(patch.result_text);
    }
    if (patch.payload !== undefined) {
      sets.push("payload_json = ?");
      values.push(JSON.stringify(patch.payload ?? {}));
    }
    sets.push("updated_at = ?");
    values.push(nowIso());
    this.raw.prepare(`UPDATE help_actions SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    return this.getHelpAction(id);
  }

  private mapHelpEffect(row: Row): HelpEffectRecord {
    return {
      id: Number(row.id),
      help_action_id: String(row.help_action_id),
      effect_type: String(row.effect_type),
      need_key: (row.need_key as NeedKey | null) ?? null,
      delta: row.delta === null || row.delta === undefined ? null : Number(row.delta),
      applied_at: String(row.applied_at),
    };
  }

  insertHelpEffect(input: {
    help_action_id: string;
    effect_type: string;
    need_key?: NeedKey | null;
    delta?: number | null;
    applied_at?: string;
  }): { inserted: boolean; effect: HelpEffectRecord } {
    const info = this.raw
      .prepare(
        `INSERT OR IGNORE INTO help_effects (help_action_id, effect_type, need_key, delta, applied_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        input.help_action_id,
        input.effect_type,
        input.need_key ?? null,
        input.delta ?? null,
        input.applied_at ?? nowIso(),
      );
    const row = this.raw
      .prepare("SELECT * FROM help_effects WHERE help_action_id = ? AND effect_type = ?")
      .get(input.help_action_id, input.effect_type) as Row;
    return { inserted: info.changes > 0, effect: this.mapHelpEffect(row) };
  }

  listHelpEffects(helpActionId: string): HelpEffectRecord[] {
    const rows = this.raw
      .prepare("SELECT * FROM help_effects WHERE help_action_id = ? ORDER BY id ASC")
      .all(helpActionId) as Row[];
    return rows.map((r) => this.mapHelpEffect(r));
  }

  /* ------------------------------ Bezoekerstaken ------------------------------ */

  private mapVisitorTask(row: Row): VisitorTaskRecord {
    return {
      id: Number(row.id),
      visitor_id: String(row.visitor_id),
      kind: row.kind as VisitorTaskRecord["kind"],
      title: String(row.title),
      status: row.status as VisitorTaskRecord["status"],
      progress: Number(row.progress ?? 0),
      payload_json: (row.payload_json as string | null) ?? null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
      completed_at: (row.completed_at as string | null) ?? null,
    };
  }

  createVisitorTask(input: {
    visitor_id: string;
    kind: "task" | "project" | "message";
    title: string;
    status?: VisitorTaskRecord["status"];
    progress?: number;
    payload_json?: string | null;
    created_at?: string;
  }): VisitorTaskRecord {
    const now = input.created_at ?? nowIso();
    const info = this.raw
      .prepare(
        `INSERT INTO visitor_tasks (visitor_id, kind, title, status, progress, payload_json, created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        input.visitor_id.trim(),
        input.kind,
        input.title.trim(),
        input.status ?? "queued",
        Math.min(1, Math.max(0, input.progress ?? 0)),
        input.payload_json ?? null,
        now,
        now,
      );
    const row = this.raw.prepare("SELECT * FROM visitor_tasks WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapVisitorTask(row);
  }

  getVisitorTask(id: number): VisitorTaskRecord | null {
    const row = this.raw.prepare("SELECT * FROM visitor_tasks WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapVisitorTask(row) : null;
  }

  listVisitorTasks(opts: { kind?: "task" | "project" | "message"; status?: VisitorTaskRecord["status"]; limit?: number } = {}): VisitorTaskRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (opts.kind) {
      clauses.push("kind = ?");
      params.push(opts.kind);
    }
    if (opts.status) {
      clauses.push("status = ?");
      params.push(opts.status);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = opts.limit !== undefined ? Math.max(0, opts.limit) : -1;
    const rows = this.raw
      .prepare(`SELECT * FROM visitor_tasks ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map((r) => this.mapVisitorTask(r));
  }

  updateVisitorTask(
    id: number,
    patch: Partial<Pick<VisitorTaskRecord, "status" | "progress" | "title" | "payload_json" | "completed_at">>,
  ): VisitorTaskRecord | null {
    const existing = this.getVisitorTask(id);
    if (!existing) return null;
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.status !== undefined) {
      sets.push("status = ?");
      values.push(patch.status);
    }
    if (patch.progress !== undefined) {
      sets.push("progress = ?");
      values.push(Math.min(1, Math.max(0, patch.progress)));
    }
    if (patch.title !== undefined) {
      sets.push("title = ?");
      values.push(patch.title);
    }
    if (patch.payload_json !== undefined) {
      sets.push("payload_json = ?");
      values.push(patch.payload_json);
    }
    if (patch.completed_at !== undefined) {
      sets.push("completed_at = ?");
      values.push(patch.completed_at);
    }
    sets.push("updated_at = ?");
    values.push(nowIso());
    this.raw.prepare(`UPDATE visitor_tasks SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    return this.getVisitorTask(id);
  }

  close(): void {
    if (this.raw.open) {
      try {
        this.raw.pragma("wal_checkpoint(TRUNCATE)");
      } catch {
        // checkpoint is best-effort
      }
      this.raw.close();
    }
  }
}
