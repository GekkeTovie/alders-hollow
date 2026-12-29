import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { buildTrellisItemBrief, trellisMaxAttempts } from "../sim/v21/trellisStyle";
import type {
  ActiveEffect,
  AlchemyRecipe,
  CraftingStation,
  EffectModifiers,
  InventoryItem,
  InventorySource,
  ItemCatalogEntry,
  ItemCategory,
  MakerRequestV21Draft,
  MemoryPartition,
  StorageSlot,
  TrellisAssetJob,
  TrellisJobStatus,
  TrellisTargetType,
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
  BrainThreadRecord,
  HobbySkillRecord,
  InterestLibraryEntry,
  KnowledgeHit,
  KnowledgeKind,
  LlmCallInput,
  MakerRequestRecordV21,
  MakerRequestStatus,
  MemoryEvictionRecord,
  MemoryInput,
  MemoryRecordV21,
  V21Store,
  VisitorPromiseRecord,
  WishRecord,
  WorldStore,
  ZoneUnlockInput,
  ZoneUnlockRecord,
} from "../contracts";
import { findProjectRoot, type AppConfig } from "../config";
import { isLegacyDutchText } from "../sim/NeedsSystem";

type DbInput = AppConfig | { dbPath: string; rootDir?: string; schemaPath?: string } | string;

type Row = Record<string, unknown>;

function nowIso(): string {
  return new Date().toISOString();
}

function parseJson<T>(text: unknown, fallback: T): T {
  if (typeof text !== "string" || !text.trim()) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

const MEMORY_PARTITIONS_ALL: MemoryPartition[] = ["episodic", "social", "creation", "discovery", "maker_interaction"];
const MEMORY_PARTITION_LIMITS_LOCAL: Record<MemoryPartition, number> = {
  episodic: 15,
  social: 10,
  creation: 10,
  discovery: 10,
  maker_interaction: 5,
};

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
const KNOWLEDGE_FTS_VERSION = "3";

/** One-time repair of legacy Dutch memory data; ids, strength, day and recall history stay intact. */
const LEGACY_MEMORY_TRANSLATIONS: readonly (readonly [string, string])[] = [
  [
    "Rusten / Slapen in De Roost bij De Roost (Toren) deed me goed.",
    "Rest / Sleep in the Roost at The Roost did me good.",
  ],
  [
    "Rusten / Slapen in De Roost bij De Roost (Toren) bleef me bij.",
    "Rest / Sleep in the Roost at The Roost stayed with me.",
  ],
  ["Ik bleef deze week vaak terugkomen bij walk to.", "I kept returning to walk to this week."],
  [
    "Merlijn bracht me eten bij de voedselhoek. Ik heb gegeten.",
    "Merlijn brought me food at the food corner. I ate.",
  ],
  [
    "merlijn bracht me eten bij de voedselhoek. Ik heb gegeten.",
    "merlijn brought me food at the food corner. I ate.",
  ],
  [
    "merlijn gaf me iets om mee te spelen: Perkament Papier. Het houdt me bezig.",
    "merlijn gave me something to play with: parchment paper. It keeps me busy.",
  ],
  [
    "merlijn bleef even bij me zitten. De stilte voelde minder leeg.",
    "merlijn sat with me for a moment. The silence felt less empty.",
  ],
  [
    "Your world maintainer liet een boodschap achter: Ik ben bezig met ervoor zorgen dat jij jezelf volledig kan uitleven binnenkort",
    "Your world maintainer left a message: I am working on making sure you can express yourself fully soon.",
  ],
  [
    "Your world maintainer liet een boodschap achter: Als jij een nieuwe plek zou willen hier in deze wereld van jou wat zou je dan het liefst willen zien?",
    "Your world maintainer left a message: If you could wish for a new place here in your world, what would you like to see most?",
  ],
];
const LEGACY_BELIEF_TRANSLATIONS: readonly (readonly [string, string])[] = [
  ["Bezoekersbriefjes veranderen wat ik op een dag doe.", "Visitor notes change what I do in a day."],
  ["Als ik iets maak, wordt mijn hoofd stiller.", "When I make something, my head grows quieter."],
];
const LEGACY_CAUSAL_TRANSLATIONS: readonly (readonly [string, string])[] = [
  [
    "Antwoorden op een bezoekersbriefje bij Het Offer-Altaar (Shrine): tilt mijn stemming omhoog (+0.065), verandert mijn energie nauwelijks (+0).",
    "Answering a visitor note at The Offering Altar (Shrine): lifts Alder's mood (+0.065), barely changes Alder's energy (+0).",
  ],
];
const KNOWLEDGE_KINDS: KnowledgeKind[] = ["memory", "sheet", "belief", "causal", "interest"];

/** FTS detail for one interest entry: intro plus the short base-library facts. */
function entrySearchDetail(entry: { detail: string; facts?: string[] }): string {
  const facts = (entry.facts ?? []).filter((fact) => typeof fact === "string" && fact.trim().length > 0);
  return facts.length > 0 ? `${entry.detail} Facts: ${facts.join(" ")}` : entry.detail;
}

/** Terugval als het migratiebestand niet naast schema.sql staat (bijv. in de gebouwde bundel). */
const INTEREST_LIBRARY_SQL_FALLBACK = `
CREATE TABLE IF NOT EXISTS interest_library (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT NOT NULL,
  locations_json TEXT NOT NULL DEFAULT '[]',
  actions_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  spark TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_interest_library_topic ON interest_library(topic COLLATE NOCASE);
`;

/** Terugval als het migratiebestand niet naast schema.sql staat (bijv. in een gebouwde bundel). */
/** Terugval voor de wereld-propstaatmigratie (2026-12-28). */
const WORLD_PROPS_SQL_FALLBACK = `
CREATE TABLE IF NOT EXISTS world_props_state (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('door','cabinet','shard','water','storage','item','hat','letter_board','workbench','nest','gift','pot','notebook','care','trough')),
  zone_id TEXT,
  building_id TEXT,
  location_id TEXT,
  label TEXT NOT NULL DEFAULT '',
  state_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'seed'
);
CREATE INDEX IF NOT EXISTS idx_world_props_kind ON world_props_state(kind);
CREATE INDEX IF NOT EXISTS idx_world_props_zone ON world_props_state(zone_id);
`;

/** Terugval voor de resident wants en bounty rewards migratie (2026-12-28). */
const RESIDENT_WANTS_SQL_FALLBACK = `
CREATE TABLE IF NOT EXISTS resident_wants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resident_id TEXT NOT NULL,
  resident_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('alder','companion','merchant')),
  need_key TEXT NOT NULL,
  title TEXT NOT NULL,
  zone_id TEXT,
  location_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','fulfilled','blocked','expired')),
  plan_json TEXT NOT NULL DEFAULT '[]',
  current_step INTEGER NOT NULL DEFAULT 0,
  progress_sec REAL NOT NULL DEFAULT 0,
  created_day INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  reason TEXT NOT NULL DEFAULT '',
  reaction TEXT NOT NULL DEFAULT '',
  speech TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_resident_wants_resident ON resident_wants(resident_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_resident_wants_status ON resident_wants(status, updated_at DESC);
CREATE TABLE IF NOT EXISTS bounty_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bounty_id INTEGER NOT NULL UNIQUE REFERENCES bounties(id) ON DELETE CASCADE,
  submission_id INTEGER NOT NULL REFERENCES bounty_submissions(id) ON DELETE CASCADE,
  visitor_name TEXT NOT NULL,
  amount_embers INTEGER NOT NULL,
  paid_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bounty_rewards_paid ON bounty_rewards(paid_at DESC);
`;

/** Terugval voor de winkel-/beursmigratie (2026-12-24). */
const WINKEL_SQL_FALLBACK = `
CREATE TABLE IF NOT EXISTS winkel_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artifact_id INTEGER NOT NULL UNIQUE REFERENCES artifacts(id) ON DELETE CASCADE,
  buyer_name TEXT NOT NULL,
  price INTEGER NOT NULL,
  world_day INTEGER NOT NULL,
  sold_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_winkel_sales_sold_at ON winkel_sales(sold_at);
`;

/** Terugval voor de ambachten-/economiemigratie (Fase 2). */
const CRAFTING_ECONOMY_SQL_FALLBACK = `
CREATE TABLE IF NOT EXISTS professions (
  profession TEXT PRIMARY KEY,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  updated_day INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS economy_account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  balance INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS economy_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  day INTEGER NOT NULL,
  kind TEXT NOT NULL,
  item_slug TEXT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  counterparty TEXT NOT NULL DEFAULT 'echo',
  note TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_economy_ledger_day ON economy_ledger(day);
CREATE TABLE IF NOT EXISTS craft_recipes (
  slug TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  output_slug TEXT NOT NULL,
  inputs_json TEXT NOT NULL,
  station TEXT NOT NULL,
  min_level INTEGER NOT NULL DEFAULT 1,
  duration_sec INTEGER NOT NULL,
  fuel_slug TEXT NULL,
  blueprint_cost INTEGER NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS daily_yields (
  day INTEGER NOT NULL,
  source TEXT NOT NULL,
  item_slug TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source, item_slug)
);
`;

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
CREATE TABLE IF NOT EXISTS zone_unlocks (
  zone_id TEXT PRIMARY KEY,
  gate_id TEXT NOT NULL,
  zone_name TEXT NOT NULL,
  world_day INTEGER NOT NULL,
  trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('interest','tik_progress')),
  trigger_detail TEXT NOT NULL DEFAULT '',
  topic TEXT,
  momentum REAL NOT NULL DEFAULT 0,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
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
  request_type TEXT NOT NULL CHECK (request_type IN ('photo','make','draw','something_else','tool','building','api_ingredient','trellis_prop')),
  title TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'bounty_board' CHECK (channel IN ('bounty_board','offering_altar','phone_booth')),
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
  brief_json TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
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
  "the", "and", "for", "with", "that", "this", "from", "into", "were", "are", "has", "have", "but", "not",
  "you", "your", "they", "them", "then", "than", "when", "where", "what", "which", "who", "how", "why",
  "or", "near", "all", "any", "can", "could", "would", "should", "will", "just", "about", "under", "again",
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

/** Small starter set of bounties; marked is_example so Alder's own prompts stand apart. */
export const EXAMPLE_BOUNTIES: ReadonlyArray<{ title: string; prompt_text: string; created_day: number; reward_embers: number }> = [
  {
    title: "Rain on the pond",
    prompt_text:
      "Draw the rain meeting the pond at dusk: ripples on the dark water, lantern light on the reeds, and the waterwheel turning behind it.",
    created_day: 1,
    reward_embers: 18,
  },
  {
    title: "A small clockwork thing",
    prompt_text:
      "Make a little clockwork object from scrap you found in the Hollow. Something that turns, clicks or keeps a small secret.",
    created_day: 1,
    reward_embers: 24,
  },
  {
    title: "The lantern you would follow home",
    prompt_text:
      "Photograph the lantern you would follow home on a dark night, and tell Alder why that one and not another.",
    created_day: 1,
    reward_embers: 15,
  },
];

/**
 * SQLite-opslag (WAL) die WorldStore volledig implementeert.
 * Kan met een AppConfig of met een los db-pad worden gemaakt.
 */
export class AppDatabase implements WorldStore, V21Store {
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

    // Seed the starter bounty prompts in the running app only; tests and scripts that create a
    // fresh database explicitly call seedExampleBounties() when they want the sample rows.
    if (process.env.VITEST !== "true" && process.env.NODE_ENV !== "test") {
      this.seedExampleBounties();
    }

    if (isConfig) {
      const config = input as AppConfig;
      this.initLockedSheet(config.character.character_sheet_locked);
      const sheetVersion = (config.character as { sheet_version?: number }).sheet_version;
      if (Number.isFinite(sheetVersion)) this.setKv("character_sheet_version", String(Math.floor(sheetVersion as number)));
      if (Array.isArray(config.interestLibrary)) this.seedInterestLibrary(config.interestLibrary);
    }
    this.ensureKnowledgeIndex();
  }

  /* -------------------------------- Migraties -------------------------------- */

  /**
   * Three starter bounties so the visitor board is never an unexplained blank. Idempotent by
   * title: safe on every boot and after Alder has added his own prompts. Never creates entries.
   */
  seedExampleBounties(): number {
    const seed = this.raw.transaction(() => {
      const exists = this.raw.prepare("SELECT 1 AS found FROM bounties WHERE title = ? LIMIT 1");
      const insert = this.raw.prepare(
        `INSERT INTO bounties (title, prompt_text, status, created_day, is_example, reward_embers)
         VALUES (?, ?, 'open', ?, 1, ?)`,
      );
      let inserted = 0;
      for (const row of EXAMPLE_BOUNTIES) {
        if (exists.get(row.title)) continue;
        insert.run(row.title, row.prompt_text, row.created_day, row.reward_embers);
        inserted += 1;
      }
      return inserted;
    });
    return Number(seed());
  }

  /**
   * Widen the action_log decision_source CHECK once for want_plan (golf 2). SQLite cannot alter a
   * CHECK constraint in place, so rebuild the table only when the old constraint is still present.
   */
  private migrateActionLogDecisionSource(): void {
    const row = this.raw
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'action_log'")
      .get() as { sql?: string } | undefined;
    const sql = String(row?.sql ?? "");
    if (!sql || sql.includes("'want_plan'")) return;
    const tx = this.raw.transaction(() => {
      this.raw.exec(`
        ALTER TABLE action_log RENAME TO action_log_legacy_want_plan;
        CREATE TABLE action_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          world_day INTEGER NOT NULL,
          world_minute REAL NOT NULL,
          action_type TEXT NOT NULL,
          target_location TEXT,
          payload_json TEXT,
          reason_why TEXT,
          speech TEXT,
          decision_source TEXT NOT NULL CHECK (decision_source IN ('small_model','big_model','queued','autopilot','fallback','want_plan')),
          model_name TEXT,
          prompt_tokens INTEGER,
          completion_tokens INTEGER,
          latency_ms INTEGER,
          created_at TEXT NOT NULL
        );
        INSERT INTO action_log (id, world_day, world_minute, action_type, target_location, payload_json, reason_why, speech, decision_source, model_name, prompt_tokens, completion_tokens, latency_ms, created_at)
          SELECT id, world_day, world_minute, action_type, target_location, payload_json, reason_why, speech, decision_source, model_name, prompt_tokens, completion_tokens, latency_ms, created_at
          FROM action_log_legacy_want_plan;
        DROP TABLE action_log_legacy_want_plan;
        CREATE INDEX IF NOT EXISTS idx_action_log_day ON action_log(world_day, id);
        CREATE INDEX IF NOT EXISTS idx_action_log_created ON action_log(created_at);
      `);
    });
    tx();
  }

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
    this.ensureColumn("trellis_asset_jobs", "brief_json", "TEXT");
    this.ensureColumn("trellis_asset_jobs", "attempts", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("trellis_asset_jobs", "max_attempts", "INTEGER NOT NULL DEFAULT 3");

    // Additive, idempotent: compact interest library table (2026-12-18).
    const interestMigrationPath = path.join(path.dirname(schemaPath), "migrations", "20261218_interest_library.sql");
    let interestSql = INTEREST_LIBRARY_SQL_FALLBACK;
    if (fs.existsSync(interestMigrationPath)) interestSql = fs.readFileSync(interestMigrationPath, "utf8");
    this.raw.exec(interestSql);
    // Base-library facts and a usage counter per interest entry (additive, idempotent).
    this.ensureColumn("interest_library", "facts_json", "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn("interest_library", "reads", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("interest_library", "last_read_at", "TEXT");

    // Fase 2: additieve ambachten- en economietabellen plus kolommen op bestaande tabellen.
    const craftingMigrationPath = path.join(path.dirname(schemaPath), "migrations", "20261218_crafting_economy.sql");
    let craftingSql = CRAFTING_ECONOMY_SQL_FALLBACK;
    if (fs.existsSync(craftingMigrationPath)) craftingSql = fs.readFileSync(craftingMigrationPath, "utf8");
    this.raw.exec(craftingSql);

    // Alder's Winkel (2026-12-24): additieve verkooptabel voor one-of-one prenten.
    const winkelMigrationPath = path.join(path.dirname(schemaPath), "migrations", "20261224_winkel.sql");
    let winkelSql = WINKEL_SQL_FALLBACK;
    if (fs.existsSync(winkelMigrationPath)) winkelSql = fs.readFileSync(winkelMigrationPath, "utf8");
    this.raw.exec(winkelSql);
    // World prop state (2026-12-28): one table for doors, cabinets, shards, pond level and stored items.
    const worldPropsMigrationPath = path.join(path.dirname(schemaPath), "migrations", "20261228_world_props_state.sql");
    let worldPropsSql = WORLD_PROPS_SQL_FALLBACK;
    if (fs.existsSync(worldPropsMigrationPath)) worldPropsSql = fs.readFileSync(worldPropsMigrationPath, "utf8");
    this.raw.exec(worldPropsSql);
    // Golf 2 (2026-12-28): resident wants/plans, bounty rewards and review fields (additive).
    const residentMigrationPath = path.join(path.dirname(schemaPath), "migrations", "20261228_resident_wants_bounty_rewards.sql");
    let residentSql = RESIDENT_WANTS_SQL_FALLBACK;
    if (fs.existsSync(residentMigrationPath)) residentSql = fs.readFileSync(residentMigrationPath, "utf8");
    this.raw.exec(residentSql);
    this.ensureColumn("bounties", "is_example", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("bounties", "reward_embers", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("bounty_submissions", "review_note", "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn("bounty_submissions", "reviewed_at", "TEXT");
    this.ensureColumn("bounty_submissions", "visitor_name", "TEXT NOT NULL DEFAULT ''");
    // Backfill rewards for the three starter prompts on existing databases (idempotent).
    for (const row of EXAMPLE_BOUNTIES) {
      this.raw
        .prepare("UPDATE bounties SET reward_embers = ? WHERE title = ? AND is_example = 1 AND reward_embers = 0")
        .run(row.reward_embers, row.title);
    }
    this.migrateActionLogDecisionSource();
    this.ensureColumn("item_catalog", "item_kind", "TEXT NOT NULL DEFAULT 'misc'");
    this.ensureColumn("item_catalog", "stats_json", "TEXT");
    this.ensureColumn("item_catalog", "enchant_slots", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("item_catalog", "base_value", "INTEGER NOT NULL DEFAULT 1");
    this.ensureColumn("item_catalog", "rarity", "TEXT NOT NULL DEFAULT 'common'");
    this.ensureColumn("inventory_items", "quality", "TEXT NOT NULL DEFAULT 'common'");
    this.ensureColumn("inventory_items", "durability", "INTEGER");
    this.ensureColumn("inventory_items", "enchantments_json", "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn("inventory_items", "equipped_slot", "TEXT");
    this.ensureColumn("alchemy_recipes", "discovered_day", "INTEGER");
    this.ensureColumn("alchemy_recipes", "times_crafted", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("alchemy_recipes", "last_crafted_day", "INTEGER");
    this.ensureColumn("alchemy_recipes", "is_favorite", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("alchemy_recipes", "recipe_kind", "TEXT NOT NULL DEFAULT 'brew'");
    this.raw.exec(`
      UPDATE item_catalog SET item_kind = CASE category
        WHEN 'ingredient' THEN 'material'
        WHEN 'food_drink' THEN 'material'
        WHEN 'potion_concoction' THEN 'potion'
        ELSE 'misc' END
      WHERE item_kind = 'misc' AND category IN ('ingredient','food_drink','potion_concoction');
      INSERT OR IGNORE INTO economy_account (id, balance, updated_at) VALUES (1, 0, '1970-01-01T00:00:00.000Z');
    `);
    // Widen maker_requests CHECK constraints for board kinds/channel (SQLite needs a table rebuild once).
    this.migrateMakerRequestsContract();

    // Additive: mark the starter bounty prompts so Alder's own prompts stay distinguishable.
    this.ensureColumn("bounties", "is_example", "INTEGER NOT NULL DEFAULT 0");

    // Vul alleen de nieuwe partition-kolom voor bestaande herinneringen; raak oude kolommen niet aan.
    this.raw.exec(`
      UPDATE memories SET partition = kind
      WHERE partition IS NULL AND kind IN ('episodic','social','creation','discovery');
      CREATE INDEX IF NOT EXISTS idx_memories_partition ON memories(partition);
      CREATE INDEX IF NOT EXISTS idx_artifacts_wall_slot ON artifacts(wall_slot);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_artifacts_wall_slot_unique ON artifacts(wall_slot) WHERE wall_slot IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_offerings_sorter ON shrine_offerings(sorter_status, status);
    `);

    this.repairMemoryQuality();
  }

  /**
   * Meaning-preserving cleanup for pre-English memory rows:
   * - translate known Dutch memories, beliefs and causal summaries;
   * - archive any other Dutch active memory (history stays in the archive);
   * - make recalled equal the daily recall ledger so counters match the strips.
   */
  private repairMemoryQuality(): void {
    let changed = 0;
    const tx = this.raw.transaction(() => {
      const updateMemoryText = this.raw.prepare("UPDATE memories SET text = ? WHERE text = ?");
      for (const [from, to] of LEGACY_MEMORY_TRANSLATIONS) {
        changed += Number(updateMemoryText.run(to, from).changes ?? 0);
      }
      const updateBeliefText = this.raw.prepare("UPDATE beliefs SET text = ? WHERE text = ?");
      const findBelief = this.raw.prepare("SELECT id, confidence, evidence FROM beliefs WHERE text = ? COLLATE NOCASE LIMIT 1");
      const deleteBelief = this.raw.prepare("DELETE FROM beliefs WHERE id = ?");
      const mergeBelief = this.raw.prepare("UPDATE beliefs SET confidence = ?, evidence = ? WHERE id = ?");
      for (const [from, to] of LEGACY_BELIEF_TRANSLATIONS) {
        const sources = this.raw.prepare("SELECT id, confidence, evidence FROM beliefs WHERE text = ?").all(from) as Row[];
        if (sources.length === 0) continue;
        const existing = findBelief.get(to) as Row | undefined;
        if (existing) {
          const evidence = Math.max(0, Number(existing.evidence ?? 0)) + sources.reduce((sum, row) => sum + Math.max(0, Number(row.evidence ?? 0)), 0);
          const confidence = Math.max(Number(existing.confidence ?? 0), ...sources.map((row) => Number(row.confidence ?? 0)));
          mergeBelief.run(confidence, evidence, Number(existing.id));
          for (const row of sources) {
            deleteBelief.run(Number(row.id));
            changed += 1;
          }
        } else {
          changed += Number(updateBeliefText.run(to, from).changes ?? 0);
        }
      }
      const updateCausalText = this.raw.prepare("UPDATE causal_learnings SET effect_summary = ? WHERE effect_summary = ?");
      for (const [from, to] of LEGACY_CAUSAL_TRANSLATIONS) {
        changed += Number(updateCausalText.run(to, from).changes ?? 0);
      }
      // Translation can make a belief equal to an existing English belief; merge evidence once.
      const beliefRows = this.raw.prepare("SELECT id, text, confidence, evidence FROM beliefs ORDER BY id ASC").all() as Row[];
      const beliefGroups = new Map<string, Row[]>();
      for (const row of beliefRows) {
        const key = String(row.text ?? "").trim().toLowerCase();
        const group = beliefGroups.get(key) ?? [];
        group.push(row);
        beliefGroups.set(key, group);
      }
      for (const group of beliefGroups.values()) {
        if (group.length < 2) continue;
        const sorted = [...group].sort(
          (a, b) => Number(b.evidence ?? 0) - Number(a.evidence ?? 0) || Number(b.confidence ?? 0) - Number(a.confidence ?? 0) || Number(a.id) - Number(b.id),
        );
        const keeper = sorted[0]!;
        const evidence = group.reduce((sum, row) => sum + Math.max(0, Number(row.evidence ?? 0)), 0);
        const confidence = Math.max(...group.map((row) => Number(row.confidence ?? 0)));
        this.raw.prepare("UPDATE beliefs SET evidence = ?, confidence = ? WHERE id = ?").run(evidence, confidence, Number(keeper.id));
        for (const row of sorted.slice(1)) {
          this.raw.prepare("DELETE FROM beliefs WHERE id = ?").run(Number(row.id));
          changed += 1;
        }
      }
      const active = this.raw
        .prepare("SELECT id, text, kind, COALESCE(partition, kind) AS partition, created_day FROM memories WHERE archived = 0")
        .all() as Row[];
      for (const row of active) {
        if (!isLegacyDutchText(String(row.text ?? ""))) continue;
        const now = nowIso();
        const memoryId = Number(row.id);
        this.raw.prepare("UPDATE memories SET archived = 1, archived_at = ? WHERE id = ?").run(now, memoryId);
        this.raw
          .prepare(
            `INSERT INTO memory_evictions (evicted_memory_id, partition, evicted_text, final_score, replaced_by_memory_id, world_day, evicted_at)
             VALUES (?, ?, ?, 0, NULL, ?, ?)`,
          )
          .run(memoryId, String(row.partition ?? "episodic"), String(row.text ?? ""), Math.max(1, Number(row.created_day ?? 1)), now);
        changed += 1;
      }
      const recallChanged = this.raw
        .prepare(
          `UPDATE memories
           SET recalled = COALESCE((SELECT SUM(r.recall_count) FROM memory_recalls_daily r WHERE r.memory_id = memories.id), 0)
           WHERE recalled <> COALESCE((SELECT SUM(r.recall_count) FROM memory_recalls_daily r WHERE r.memory_id = memories.id), 0)`,
        )
        .run().changes;
      changed += Number(recallChanged ?? 0);
    });
    tx();
    if (changed > 0) this.rebuildKnowledgeIndex();
  }

  private migrateMakerRequestsContract(): void {
    try {
      const row = this.raw
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'maker_requests'")
        .get() as Row | undefined;
      const sql = String(row?.sql ?? "");
      if (!sql) return;
      if (sql.includes("'photo'") && sql.includes("'bounty_board'")) return;
      this.raw.exec("BEGIN IMMEDIATE");
      try {
        this.raw.exec(`
          ALTER TABLE maker_requests RENAME TO maker_requests_legacy;
          CREATE TABLE maker_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            request_type TEXT NOT NULL CHECK (request_type IN ('photo','make','draw','something_else','tool','building','api_ingredient','trellis_prop')),
            title TEXT NOT NULL,
            channel TEXT NOT NULL DEFAULT 'bounty_board' CHECK (channel IN ('bounty_board','offering_altar','phone_booth')),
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
          INSERT INTO maker_requests (id, request_type, title, channel, reason_boredom, first_experiment, world_fit, status, maker_note, escalation_level, created_day, created_at, resolved_at)
          SELECT id, request_type, title, channel, reason_boredom, first_experiment, world_fit, status, maker_note, escalation_level, created_day, created_at, resolved_at FROM maker_requests_legacy;
          DROP TABLE maker_requests_legacy;
          CREATE INDEX IF NOT EXISTS idx_maker_requests_status ON maker_requests(status, created_at);
        `);
        this.raw.exec("COMMIT");
      } catch (error) {
        try {
          this.raw.exec("ROLLBACK");
        } catch {
          // rollback best effort
        }
        throw error;
      }
    } catch {
      // A failed rebuild must not block startup; fresh schema already has the widened checks.
    }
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
             (SELECT COUNT(*) FROM causal_learnings) +
             (SELECT COUNT(*) FROM interest_library) AS c`,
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
      const library = this.raw.prepare("SELECT * FROM interest_library ORDER BY id ASC").all() as Row[];
      for (const row of library) {
        const entry = this.mapInterestLibrary(row);
        insert.run("interest", entry.id, entry.topic, summarizeKnowledge(entry.summary), entrySearchDetail(entry));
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

  /**
   * Syncs locked seed traits from config to the database. Locked lines are read-only
   * config mirrors: new lines are inserted, previously removed lines are deactivated,
   * and self-added adaptive traits are never touched. Idempotent and version-safe.
   */
  initLockedSheet(sheet: CharacterCore["character_sheet_locked"], createdAt: string = nowIso()): void {
    const insert = this.raw.prepare(
      `INSERT INTO character_sheet_lines (section, text, locked, evidence_nights, last_confirmed_day, created_at, active)
       VALUES (?, ?, 1, 0, NULL, ?, 1)`,
    );
    const sections: Array<[CharacterSheetLine["section"], string[]]> = [
      ["core", sheet.core],
      ["drives", sheet.drives],
      ["quirks", sheet.quirks],
      ["fears", sheet.fears],
    ];
    const desired = new Set<string>();
    for (const [section, lines] of sections) {
      for (const text of lines) desired.add(`${section}\u0000${text}`);
    }
    const tx = this.raw.transaction(() => {
      const existing = this.raw.prepare("SELECT * FROM character_sheet_lines WHERE locked = 1").all() as Row[];
      const byKey = new Map<string, Row[]>();
      for (const row of existing) {
        const key = `${String(row.section)}\u0000${String(row.text)}`;
        const list = byKey.get(key) ?? [];
        list.push(row);
        byKey.set(key, list);
      }
      for (const [section, lines] of sections) {
        for (const text of lines) {
          const key = `${section}\u0000${text}`;
          const matches = byKey.get(key) ?? [];
          const activeMatch = matches.find((row) => Number(row.active) === 1);
          const inactiveMatch = matches.find((row) => Number(row.active) !== 1);
          if (activeMatch) {
            // Keep one active row; deactivate any duplicates.
            for (const row of matches) {
              if (row !== activeMatch && Number(row.active) === 1) {
                this.raw.prepare("UPDATE character_sheet_lines SET active = 0 WHERE id = ?").run(Number(row.id));
              }
            }
            continue;
          }
          if (inactiveMatch) {
            this.raw.prepare("UPDATE character_sheet_lines SET active = 1 WHERE id = ?").run(Number(inactiveMatch.id));
            const line = this.mapSheetLine({ ...inactiveMatch, active: 1 });
            this.indexSheetRow(line);
            continue;
          }
          insert.run(section, text, createdAt);
        }
      }
      // Deactivate locked lines that are no longer in config (keep self_added untouched).
      for (const row of existing) {
        const key = `${String(row.section)}\u0000${String(row.text)}`;
        if (!desired.has(key) && Number(row.active) === 1) {
          this.raw.prepare("UPDATE character_sheet_lines SET active = 0 WHERE id = ?").run(Number(row.id));
          this.removeKnowledge("sheet", String(row.id));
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
      evidence_nights: Math.max(Number(r.evidence_nights ?? 0), Number(r.evidence_cycles ?? 0)),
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
    evidence_cycles?: number;
    last_confirmed_day?: number | null;
    active?: boolean;
    created_at?: string;
  }): CharacterSheetLine {
    const cycles = input.evidence_cycles ?? input.evidence_nights ?? 0;
    const nights = input.evidence_nights ?? cycles;
    const info = this.raw
      .prepare(
        `INSERT INTO character_sheet_lines (section, text, locked, evidence_nights, evidence_cycles, last_confirmed_day, created_at, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.section,
        input.text.trim(),
        input.locked ? 1 : 0,
        nights,
        cycles,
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
    patch: Partial<Pick<CharacterSheetLine, "evidence_nights" | "last_confirmed_day" | "active" | "text">> & { evidence_cycles?: number },
  ): void {
    const p = patch as Record<string, unknown>;
    if (p.evidence_cycles !== undefined && p.evidence_nights === undefined) p.evidence_nights = p.evidence_cycles;
    if (p.evidence_nights !== undefined && p.evidence_cycles === undefined) p.evidence_cycles = p.evidence_nights;
    const allowed = ["evidence_nights", "evidence_cycles", "last_confirmed_day", "active", "text"];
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

  private mapMemory(r: Row): MemoryRecordV21 {
    const kind = r.kind as MemoryRecord["kind"];
    const partition = MEMORY_PARTITIONS_ALL.includes(r.partition as MemoryPartition)
      ? (r.partition as MemoryPartition)
      : (kind as unknown as MemoryPartition);
    return {
      id: Number(r.id),
      text: String(r.text),
      kind,
      partition,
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
        `INSERT INTO memories (text, kind, strength, recalled, created_day, created_at, last_recalled_at, archived, archived_at, meta_json, partition)
         VALUES (?, ?, ?, 0, ?, ?, NULL, 0, NULL, ?, ?)`,
      )
      .run(
        input.text.trim(),
        input.kind,
        Math.min(1, Math.max(0, input.strength)),
        input.created_day,
        input.created_at ?? nowIso(),
        input.meta_json ?? null,
        input.partition ?? input.kind,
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

  /* ----------------------------- Interest library ----------------------------- */

  private mapInterestLibrary(row: Row): InterestLibraryEntry {
    return {
      id: String(row.id),
      topic: String(row.topic),
      summary: String(row.summary),
      detail: String(row.detail),
      locations: parseJson<string[]>(row.locations_json, []),
      actions: parseJson<string[]>(row.actions_json, []),
      tags: parseJson<string[]>(row.tags_json, []),
      spark: String(row.spark ?? ""),
      facts: parseJson<string[]>(row.facts_json, []),
      reads: Number(row.reads ?? 0),
      last_read_at: row.last_read_at === null || row.last_read_at === undefined ? null : String(row.last_read_at),
    };
  }

  /** Count one real use of a library entry (lookup detail or interest choice). */
  noteInterestLibraryRead(id: string): number {
    const clean = String(id ?? "").trim().toLowerCase();
    if (!clean) return 0;
    try {
      this.raw
        .prepare("UPDATE interest_library SET reads = reads + 1, last_read_at = ? WHERE id = ? COLLATE NOCASE")
        .run(nowIso(), clean);
      const row = this.raw
        .prepare("SELECT reads FROM interest_library WHERE id = ? COLLATE NOCASE LIMIT 1")
        .get(clean) as Row | undefined;
      return Number(row?.reads ?? 0);
    } catch {
      return 0;
    }
  }

  /** Upsert one interest library entry and keep its FTS row in sync (details on lookup i:<id>). */
  upsertInterestLibraryEntry(entry: InterestLibraryEntry, updatedAt: string = nowIso()): InterestLibraryEntry {
    this.raw
      .prepare(
        `INSERT INTO interest_library (id, topic, summary, detail, locations_json, actions_json, tags_json, spark, facts_json, version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET
           topic = excluded.topic,
           summary = excluded.summary,
           detail = excluded.detail,
           locations_json = excluded.locations_json,
           actions_json = excluded.actions_json,
           tags_json = excluded.tags_json,
           spark = excluded.spark,
           facts_json = excluded.facts_json,
           version = excluded.version,
           updated_at = excluded.updated_at`,
      )
      .run(
        entry.id,
        entry.topic,
        entry.summary,
        entry.detail,
        JSON.stringify(entry.locations ?? []),
        JSON.stringify(entry.actions ?? []),
        JSON.stringify(entry.tags ?? []),
        entry.spark ?? "",
        JSON.stringify(entry.facts ?? []),
        updatedAt,
      );
    const row = this.raw.prepare("SELECT * FROM interest_library WHERE id = ?").get(entry.id) as Row;
    const stored = this.mapInterestLibrary(row);
    try {
      this.indexKnowledge("interest", stored.id, stored.topic, stored.summary, entrySearchDetail(stored));
    } catch {
      // indexfout mag de bibliotheek niet blokkeren
    }
    return stored;
  }

  /** Seed the compact library from config (idempotent). */
  seedInterestLibrary(entries: InterestLibraryEntry[]): void {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const now = nowIso();
    const tx = this.raw.transaction(() => {
      for (const entry of entries) {
        if (!entry || !entry.id || !entry.topic || !entry.summary || !entry.detail) continue;
        this.upsertInterestLibraryEntry(entry, now);
      }
    });
    tx();
  }

  listInterestLibrary(): InterestLibraryEntry[] {
    return (this.raw.prepare("SELECT * FROM interest_library ORDER BY id ASC").all() as Row[]).map((row) =>
      this.mapInterestLibrary(row),
    );
  }

  getInterestLibraryEntry(id: string): InterestLibraryEntry | null {
    const clean = String(id ?? "").trim().toLowerCase();
    if (!clean) return null;
    const row = this.raw
      .prepare("SELECT * FROM interest_library WHERE id = ? COLLATE NOCASE OR topic = ? COLLATE NOCASE LIMIT 1")
      .get(clean, clean) as Row | undefined;
    return row ? this.mapInterestLibrary(row) : null;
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
      ...(row.wall_slot !== null && row.wall_slot !== undefined ? { wall_slot: Number(row.wall_slot) } : {}),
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

  /* ------------------------------- v2.1 storage ------------------------------- */

  private mapEviction(row: Row): MemoryEvictionRecord {
    return {
      id: Number(row.id),
      evicted_memory_id: Number(row.evicted_memory_id),
      partition: row.partition as MemoryPartition,
      evicted_text: String(row.evicted_text),
      final_score: Number(row.final_score),
      replaced_by_memory_id: row.replaced_by_memory_id === null || row.replaced_by_memory_id === undefined ? null : Number(row.replaced_by_memory_id),
      world_day: Number(row.world_day),
      evicted_at: String(row.evicted_at),
    };
  }

  getMemoryPartition(partition: MemoryPartition): MemoryRecordV21[] {
    const rows = this.raw
      .prepare(
        `SELECT * FROM memories
         WHERE archived = 0 AND (partition = ? OR (partition IS NULL AND kind = ?))
         ORDER BY strength DESC, id DESC`,
      )
      .all(partition, partition) as Row[];
    return rows.map((r) => this.mapMemory(r));
  }

  getMemoryPartitionCounts(): Record<MemoryPartition, number> {
    const counts = Object.fromEntries(MEMORY_PARTITIONS_ALL.map((p) => [p, 0])) as Record<MemoryPartition, number>;
    const rows = this.raw
      .prepare("SELECT COALESCE(partition, kind) AS p, COUNT(*) AS c FROM memories WHERE archived = 0 GROUP BY COALESCE(partition, kind)")
      .all() as Row[];
    for (const row of rows) {
      const key = String(row.p) as MemoryPartition;
      if (MEMORY_PARTITIONS_ALL.includes(key)) counts[key] = Number(row.c);
    }
    return counts;
  }

  recordMemoryRecall(memoryId: number, worldDay: number, count = 1): void {
    const day = Math.max(1, Math.trunc(worldDay));
    const amount = Math.max(1, Math.trunc(count));
    this.raw
      .prepare(
        `INSERT INTO memory_recalls_daily (memory_id, world_day, recall_count)
         VALUES (?, ?, ?)
         ON CONFLICT(memory_id, world_day) DO UPDATE SET recall_count = recall_count + excluded.recall_count`,
      )
      .run(memoryId, day, amount);
  }

  getMemoryRecallStrip(memoryId: number, endDay: number, days = 30): number[] {
    const span = Math.max(1, Math.trunc(days));
    const end = Math.max(1, Math.trunc(endDay));
    const start = end - span + 1;
    const rows = this.raw
      .prepare("SELECT world_day, recall_count FROM memory_recalls_daily WHERE memory_id = ? AND world_day BETWEEN ? AND ?")
      .all(memoryId, start, end) as Row[];
    const strip = new Array<number>(span).fill(0);
    for (const row of rows) {
      const index = Number(row.world_day) - start;
      if (index >= 0 && index < span) strip[index] = Number(row.recall_count);
    }
    return strip;
  }

  getLastMemoryRecallDay(memoryId: number): number | null {
    const row = this.raw.prepare("SELECT MAX(world_day) AS d FROM memory_recalls_daily WHERE memory_id = ?").get(memoryId) as Row | undefined;
    return row && row.d !== null && row.d !== undefined ? Number(row.d) : null;
  }

  insertMemoryEviction(input: {
    evicted_memory_id: number;
    partition: MemoryPartition;
    evicted_text: string;
    final_score: number;
    replaced_by_memory_id?: number | null;
    world_day: number;
    evicted_at?: string;
  }): MemoryEvictionRecord {
    const info = this.raw
      .prepare(
        `INSERT INTO memory_evictions (evicted_memory_id, partition, evicted_text, final_score, replaced_by_memory_id, world_day, evicted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.evicted_memory_id,
        input.partition,
        input.evicted_text,
        input.final_score,
        input.replaced_by_memory_id ?? null,
        input.world_day,
        input.evicted_at ?? nowIso(),
      );
    const row = this.raw.prepare("SELECT * FROM memory_evictions WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapEviction(row);
  }

  listMemoryEvictions(limit = 50): MemoryEvictionRecord[] {
    const rows = this.raw
      .prepare("SELECT * FROM memory_evictions ORDER BY id DESC LIMIT ?")
      .all(Math.max(0, limit)) as Row[];
    return rows.map((r) => this.mapEviction(r));
  }

  private mapHobbySkill(row: Row): HobbySkillRecord {
    return {
      topic: String(row.topic),
      skill_tier: Number(row.skill_tier),
      xp: Number(row.xp),
      taste_notes: String(row.taste_notes ?? ""),
      last_self_critique: (row.last_self_critique as string | null) ?? null,
      updated_at: String(row.updated_at),
    };
  }

  getHobbySkills(): HobbySkillRecord[] {
    const rows = this.raw.prepare("SELECT * FROM hobby_skills ORDER BY xp DESC, topic ASC").all() as Row[];
    return rows.map((r) => this.mapHobbySkill(r));
  }

  getHobbySkill(topic: string): HobbySkillRecord | null {
    const row = this.raw.prepare("SELECT * FROM hobby_skills WHERE topic = ?").get(topic.trim().toLowerCase()) as Row | undefined;
    return row ? this.mapHobbySkill(row) : null;
  }

  upsertHobbySkill(input: {
    topic: string;
    skill_tier?: number;
    xp?: number;
    taste_notes?: string;
    last_self_critique?: string | null;
    updated_at?: string;
  }): HobbySkillRecord {
    const topic = input.topic.trim().toLowerCase();
    const existing = this.getHobbySkill(topic);
    const xp = Math.max(0, input.xp ?? existing?.xp ?? 0);
    const derivedTier = xp >= 200 ? 5 : xp >= 100 ? 4 : xp >= 50 ? 3 : xp >= 20 ? 2 : 1;
    const tier = Math.min(5, Math.max(1, Math.round(input.skill_tier ?? existing?.skill_tier ?? derivedTier)));
    const taste = input.taste_notes ?? existing?.taste_notes ?? "";
    const critique = input.last_self_critique !== undefined ? input.last_self_critique : existing?.last_self_critique ?? null;
    const updatedAt = input.updated_at ?? nowIso();
    this.raw
      .prepare(
        `INSERT INTO hobby_skills (topic, skill_tier, xp, taste_notes, last_self_critique, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(topic) DO UPDATE SET
           skill_tier = excluded.skill_tier, xp = excluded.xp, taste_notes = excluded.taste_notes,
           last_self_critique = excluded.last_self_critique, updated_at = excluded.updated_at`,
      )
      .run(topic, tier, xp, taste, critique, updatedAt);
    return this.getHobbySkill(topic) as HobbySkillRecord;
  }

  private mapThread(row: Row): BrainThreadRecord {
    return {
      id: Number(row.id),
      kind: row.kind as BrainThreadRecord["kind"],
      title: String(row.title),
      summary: String(row.summary ?? ""),
      status: row.status as BrainThreadRecord["status"],
      priority: Number(row.priority ?? 0),
      created_day: Number(row.created_day),
      updated_at: String(row.updated_at),
    };
  }

  listBrainThreads(opts: { status?: BrainThreadRecord["status"] | BrainThreadRecord["status"][]; limit?: number } = {}): BrainThreadRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (opts.status) {
      const statuses = Array.isArray(opts.status) ? opts.status : [opts.status];
      if (statuses.length > 0) {
        clauses.push(`status IN (${statuses.map(() => "?").join(", ")})`);
        params.push(...statuses);
      }
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = opts.limit === undefined ? 50 : Math.max(0, opts.limit);
    const rows = this.raw
      .prepare(`SELECT * FROM brain_threads ${where} ORDER BY priority DESC, id DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map((r) => this.mapThread(r));
  }

  insertBrainThread(input: {
    kind: BrainThreadRecord["kind"];
    title: string;
    summary?: string;
    status?: BrainThreadRecord["status"];
    priority?: number;
    created_day: number;
    updated_at?: string;
  }): BrainThreadRecord {
    const now = input.updated_at ?? nowIso();
    const info = this.raw
      .prepare(
        `INSERT INTO brain_threads (kind, title, summary, status, priority, created_day, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.kind,
        input.title.trim(),
        (input.summary ?? "").trim(),
        input.status ?? "open",
        Math.trunc(input.priority ?? 0),
        input.created_day,
        now,
      );
    const row = this.raw.prepare("SELECT * FROM brain_threads WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapThread(row);
  }

  updateBrainThread(id: number, patch: Partial<Pick<BrainThreadRecord, "title" | "summary" | "status" | "priority">>): BrainThreadRecord | null {
    const clean: Record<string, unknown> = {};
    for (const key of ["title", "summary", "status", "priority"] as const) {
      if (patch[key] !== undefined) clean[key] = patch[key];
    }
    clean.updated_at = nowIso();
    const update = buildUpdate(clean);
    if (update) this.raw.prepare(`UPDATE brain_threads SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    const row = this.raw.prepare("SELECT * FROM brain_threads WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapThread(row) : null;
  }

  private mapZoneUnlock(row: Row): ZoneUnlockRecord {
    return {
      zone_id: String(row.zone_id),
      gate_id: String(row.gate_id),
      zone_name: String(row.zone_name),
      world_day: Number(row.world_day),
      trigger_kind: row.trigger_kind as ZoneUnlockRecord["trigger_kind"],
      trigger_detail: String(row.trigger_detail ?? ""),
      topic: row.topic === null || row.topic === undefined ? null : String(row.topic),
      momentum: Number(row.momentum ?? 0),
      message: String(row.message),
      created_at: String(row.created_at),
    };
  }

  listZoneUnlocks(): ZoneUnlockRecord[] {
    const rows = this.raw.prepare("SELECT * FROM zone_unlocks ORDER BY created_at ASC, zone_id ASC").all() as Row[];
    return rows.map((row) => this.mapZoneUnlock(row));
  }

  getZoneUnlock(zoneId: string): ZoneUnlockRecord | null {
    const row = this.raw.prepare("SELECT * FROM zone_unlocks WHERE zone_id = ?").get(zoneId) as Row | undefined;
    return row ? this.mapZoneUnlock(row) : null;
  }

  insertZoneUnlock(input: ZoneUnlockInput): ZoneUnlockRecord {
    this.raw
      .prepare(
        `INSERT OR IGNORE INTO zone_unlocks (
           zone_id, gate_id, zone_name, world_day, trigger_kind, trigger_detail, topic, momentum, message, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.zone_id,
        input.gate_id,
        input.zone_name,
        input.world_day,
        input.trigger_kind,
        input.trigger_detail,
        input.topic ?? null,
        input.momentum,
        input.message,
        input.created_at ?? nowIso(),
      );
    return this.getZoneUnlock(input.zone_id) as ZoneUnlockRecord;
  }

  private mapPromise(row: Row): VisitorPromiseRecord {
    return {
      id: Number(row.id),
      offering_id: row.offering_id === null || row.offering_id === undefined ? null : Number(row.offering_id),
      visitor_name: String(row.visitor_name),
      promise_text: String(row.promise_text),
      recalled_count: Number(row.recalled_count ?? 0),
      status: row.status as VisitorPromiseRecord["status"],
      created_at: String(row.created_at),
    };
  }

  listVisitorPromises(opts: { status?: VisitorPromiseRecord["status"]; limit?: number } = {}): VisitorPromiseRecord[] {
    const where = opts.status ? "WHERE status = ?" : "";
    const params: unknown[] = opts.status ? [opts.status] : [];
    const limit = opts.limit === undefined ? 50 : Math.max(0, opts.limit);
    const rows = this.raw
      .prepare(`SELECT * FROM visitor_promises ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map((r) => this.mapPromise(r));
  }

  insertVisitorPromise(input: {
    offering_id?: number | null;
    visitor_name: string;
    promise_text: string;
    status?: VisitorPromiseRecord["status"];
    created_at?: string;
  }): VisitorPromiseRecord {
    const info = this.raw
      .prepare(
        `INSERT INTO visitor_promises (offering_id, visitor_name, promise_text, recalled_count, status, created_at)
         VALUES (?, ?, ?, 0, ?, ?)`,
      )
      .run(
        input.offering_id ?? null,
        input.visitor_name.trim(),
        input.promise_text.trim(),
        input.status ?? "open",
        input.created_at ?? nowIso(),
      );
    const row = this.raw.prepare("SELECT * FROM visitor_promises WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapPromise(row);
  }

  updateVisitorPromise(id: number, patch: Partial<Pick<VisitorPromiseRecord, "status" | "promise_text" | "recalled_count">>): VisitorPromiseRecord | null {
    const clean: Record<string, unknown> = {};
    for (const key of ["status", "promise_text", "recalled_count"] as const) {
      if (patch[key] !== undefined) clean[key] = patch[key];
    }
    const update = buildUpdate(clean);
    if (update) this.raw.prepare(`UPDATE visitor_promises SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    const row = this.raw.prepare("SELECT * FROM visitor_promises WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapPromise(row) : null;
  }

  incrementPromiseRecalled(id: number): VisitorPromiseRecord | null {
    this.raw.prepare("UPDATE visitor_promises SET recalled_count = recalled_count + 1 WHERE id = ?").run(id);
    const row = this.raw.prepare("SELECT * FROM visitor_promises WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapPromise(row) : null;
  }

  private mapMakerRequest(row: Row): MakerRequestRecordV21 {
    return {
      id: Number(row.id),
      request_type: row.request_type as MakerRequestRecordV21["request_type"],
      title: String(row.title),
      channel: row.channel as MakerRequestRecordV21["channel"],
      reason_boredom: String(row.reason_boredom),
      first_experiment: String(row.first_experiment),
      world_fit: String(row.world_fit),
      status: row.status as MakerRequestRecordV21["status"],
      maker_note: String(row.maker_note ?? ""),
      escalation_level: Number(row.escalation_level ?? 0),
      created_day: Number(row.created_day),
      created_at: String(row.created_at),
      resolved_at: (row.resolved_at as string | null) ?? null,
    };
  }

  listMakerRequests(opts: { status?: MakerRequestRecordV21["status"]; limit?: number } = {}): MakerRequestRecordV21[] {
    const where = opts.status ? "WHERE status = ?" : "";
    const params: unknown[] = opts.status ? [opts.status] : [];
    const limit = opts.limit === undefined ? 50 : Math.max(0, opts.limit);
    const rows = this.raw
      .prepare(`SELECT * FROM maker_requests ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params, limit) as Row[];
    return rows.map((r) => this.mapMakerRequest(r));
  }

  createMakerRequest(draft: MakerRequestV21Draft, createdDay: number, createdAt?: string): MakerRequestRecordV21 {
    const info = this.raw
      .prepare(
        `INSERT INTO maker_requests (request_type, title, channel, reason_boredom, first_experiment, world_fit, status, maker_note, escalation_level, created_day, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', '', 0, ?, ?, NULL)`,
      )
      .run(
        draft.request_type,
        draft.title.trim(),
        draft.channel ?? "bounty_board",
        draft.reason_boredom.trim(),
        draft.first_experiment.trim(),
        draft.world_fit.trim(),
        createdDay,
        createdAt ?? nowIso(),
      );
    const row = this.raw.prepare("SELECT * FROM maker_requests WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapMakerRequest(row);
  }

  updateMakerRequest(
    id: number,
    patch: Partial<Pick<MakerRequestRecordV21, "status" | "maker_note" | "escalation_level" | "resolved_at">>,
  ): MakerRequestRecordV21 | null {
    const clean: Record<string, unknown> = {};
    for (const key of ["status", "maker_note", "escalation_level", "resolved_at"] as const) {
      if (patch[key] !== undefined) clean[key] = patch[key];
    }
    if ((patch.status === "granted" || patch.status === "declined") && patch.resolved_at === undefined) {
      clean.resolved_at = nowIso();
    }
    const update = buildUpdate(clean);
    if (update) this.raw.prepare(`UPDATE maker_requests SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    const row = this.raw.prepare("SELECT * FROM maker_requests WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapMakerRequest(row) : null;
  }

  getMakerRequestStatus(cycle: number, limits: { cooldownCycles: number; maxOpenRequests: number }): MakerRequestStatus {
    const all = this.listMakerRequests({ limit: 500 });
    const pending = all.filter((r) => r.status === "pending").length;
    const lastCycle = all.reduce((max, r) => Math.max(max, r.created_day), 0);
    const cooldown = Math.max(0, Math.trunc(limits.cooldownCycles));
    const maxOpen = Math.max(1, Math.trunc(limits.maxOpenRequests));
    const elapsed = lastCycle > 0 ? Math.max(0, cycle - lastCycle) : cooldown;
    const cooldownRemaining = lastCycle > 0 ? Math.max(0, cooldown - elapsed) : 0;
    return {
      meta: { last_request_cycle: lastCycle, cooldown_cycles: cooldown, max_open_requests: maxOpen },
      pending_count: pending,
      open_slots: Math.max(0, maxOpen - pending),
      can_submit: pending < maxOpen && cooldownRemaining === 0,
      cooldown_remaining_cycles: cooldownRemaining,
    };
  }

  private mapWish(row: Row): WishRecord {
    return {
      id: Number(row.id),
      npc_event_id: String(row.npc_event_id),
      wish_text: String(row.wish_text),
      fixation_topic: String(row.fixation_topic),
      fulfilled_object_id: (row.fulfilled_object_id as string | null) ?? null,
      status: row.status as WishRecord["status"],
      created_day: Number(row.created_day),
    };
  }

  listWishes(opts: { status?: WishRecord["status"]; limit?: number } = {}): WishRecord[] {
    const where = opts.status ? "WHERE status = ?" : "";
    const params: unknown[] = opts.status ? [opts.status] : [];
    const limit = opts.limit === undefined ? 50 : Math.max(0, opts.limit);
    const rows = this.raw.prepare(`SELECT * FROM wishes ${where} ORDER BY id DESC LIMIT ?`).all(...params, limit) as Row[];
    return rows.map((r) => this.mapWish(r));
  }

  insertWish(input: { npc_event_id: string; wish_text: string; fixation_topic: string; status?: WishRecord["status"]; created_day: number }): WishRecord {
    const info = this.raw
      .prepare(
        `INSERT INTO wishes (npc_event_id, wish_text, fixation_topic, fulfilled_object_id, status, created_day)
         VALUES (?, ?, ?, NULL, ?, ?)`,
      )
      .run(input.npc_event_id.trim(), input.wish_text.trim(), input.fixation_topic.trim(), input.status ?? "pending", input.created_day);
    const row = this.raw.prepare("SELECT * FROM wishes WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapWish(row);
  }

  updateWish(id: number, patch: Partial<Pick<WishRecord, "status" | "fulfilled_object_id">>): WishRecord | null {
    const clean: Record<string, unknown> = {};
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.fulfilled_object_id !== undefined) clean.fulfilled_object_id = patch.fulfilled_object_id;
    const update = buildUpdate(clean);
    if (update) this.raw.prepare(`UPDATE wishes SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    const row = this.raw.prepare("SELECT * FROM wishes WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapWish(row) : null;
  }

  updateOfferingSorter(id: number, score: number, status: "passed" | "filtered_noise"): void {
    this.raw.prepare("UPDATE shrine_offerings SET sorter_score = ?, sorter_status = ? WHERE id = ?").run(score, status, id);
  }

  private mapCatalogRow(row: Row): ItemCatalogEntry {
    return {
      slug: String(row.slug),
      name: String(row.name),
      category: row.category as ItemCategory,
      description: String(row.description ?? ""),
      alchemy_tags: parseJson<string[]>(row.alchemy_tags_json, []),
      effects: parseJson<EffectModifiers>(row.effects_json, {}),
      is_custom_invented: Number(row.is_custom_invented ?? 0) === 1,
      invented_by: (row.invented_by as string | null) ?? null,
      trellis_prompt: (row.trellis_prompt as string | null) ?? null,
      model_glb_url: (row.model_glb_url as string | null) ?? null,
      photo_url: (row.photo_url as string | null) ?? null,
      asset_status: (row.asset_status as ItemCatalogEntry["asset_status"]) ?? "placeholder",
      created_day: Number(row.created_day),
      created_at: String(row.created_at),
    };
  }

  getItemCatalogEntry(slug: string): ItemCatalogEntry | null {
    const row = this.raw.prepare("SELECT * FROM item_catalog WHERE slug = ?").get(slug) as Row | undefined;
    return row ? this.mapCatalogRow(row) : null;
  }

  listItemCatalog(opts: { category?: ItemCategory; limit?: number } = {}): ItemCatalogEntry[] {
    const where = opts.category ? "WHERE category = ?" : "";
    const params: unknown[] = opts.category ? [opts.category] : [];
    const limit = opts.limit === undefined ? -1 : Math.max(0, opts.limit);
    const rows = this.raw.prepare(`SELECT * FROM item_catalog ${where} ORDER BY name ASC, slug ASC LIMIT ?`).all(...params, limit) as Row[];
    return rows.map((r) => this.mapCatalogRow(r));
  }

  upsertItemCatalog(input: {
    slug: string;
    name: string;
    category: ItemCategory;
    description: string;
    alchemy_tags: string[];
    effects: EffectModifiers;
    is_custom_invented?: boolean;
    invented_by?: string | null;
    trellis_prompt?: string | null;
    model_glb_url?: string | null;
    photo_url?: string | null;
    asset_status?: ItemCatalogEntry["asset_status"];
    created_day: number;
    created_at?: string;
  }): ItemCatalogEntry {
    const existing = this.getItemCatalogEntry(input.slug);
    const createdAt = existing?.created_at ?? input.created_at ?? nowIso();
    const createdDay = existing?.created_day ?? input.created_day;
    this.raw
      .prepare(
        `INSERT INTO item_catalog (
           slug, name, category, description, alchemy_tags_json, effects_json, is_custom_invented, invented_by,
           trellis_prompt, model_glb_url, photo_url, asset_status, created_day, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           name = excluded.name, category = excluded.category, description = excluded.description,
           alchemy_tags_json = excluded.alchemy_tags_json, effects_json = excluded.effects_json,
           is_custom_invented = excluded.is_custom_invented, invented_by = excluded.invented_by,
           trellis_prompt = excluded.trellis_prompt,
           model_glb_url = COALESCE(excluded.model_glb_url, item_catalog.model_glb_url),
           photo_url = COALESCE(excluded.photo_url, item_catalog.photo_url),
           asset_status = excluded.asset_status`,
      )
      .run(
        input.slug,
        input.name.trim(),
        input.category,
        input.description.trim(),
        JSON.stringify(input.alchemy_tags ?? []),
        JSON.stringify(input.effects ?? {}),
        input.is_custom_invented === undefined ? existing?.is_custom_invented ? 1 : 0 : input.is_custom_invented ? 1 : 0,
        input.invented_by !== undefined ? input.invented_by : existing?.invented_by ?? null,
        input.trellis_prompt !== undefined ? input.trellis_prompt : existing?.trellis_prompt ?? null,
        input.model_glb_url !== undefined ? input.model_glb_url : existing?.model_glb_url ?? null,
        input.photo_url !== undefined ? input.photo_url : existing?.photo_url ?? null,
        input.asset_status ?? existing?.asset_status ?? "placeholder",
        createdDay,
        createdAt,
      );
    return this.getItemCatalogEntry(input.slug) as ItemCatalogEntry;
  }

  updateItemAsset(slug: string, patch: Partial<Pick<ItemCatalogEntry, "asset_status" | "model_glb_url" | "photo_url">>): ItemCatalogEntry | null {
    const clean: Record<string, unknown> = {};
    for (const key of ["asset_status", "model_glb_url", "photo_url"] as const) {
      if (patch[key] !== undefined) clean[key] = patch[key];
    }
    const update = buildUpdate(clean);
    if (update) this.raw.prepare(`UPDATE item_catalog SET ${update.sql} WHERE slug = ?`).run(...update.values, slug);
    return this.getItemCatalogEntry(slug);
  }

  private mapInventoryRow(row: Row, item: ItemCatalogEntry): InventoryItem {
    return {
      id: Number(row.id),
      item_slug: String(row.item_slug),
      quantity: Number(row.quantity),
      storage_slot: row.storage_slot as StorageSlot,
      placed_pos: parseJson<InventoryItem["placed_pos"]>(row.placed_pos_json, null),
      source: row.source as InventorySource,
      source_note: (row.source_note as string | null) ?? null,
      acquired_day: Number(row.acquired_day),
      updated_at: String(row.updated_at),
      item,
    };
  }

  listInventory(opts: { slot?: StorageSlot } = {}): InventoryItem[] {
    const where = opts.slot ? "WHERE i.storage_slot = ?" : "";
    const params: unknown[] = opts.slot ? [opts.slot] : [];
    const rows = this.raw
      .prepare(`SELECT i.* FROM inventory_items i ${where} ORDER BY i.storage_slot ASC, i.id ASC`)
      .all(...params) as Row[];
    const result: InventoryItem[] = [];
    const cache = new Map<string, ItemCatalogEntry>();
    for (const row of rows) {
      const slug = String(row.item_slug);
      let item = cache.get(slug);
      if (!item) {
        const found = this.getItemCatalogEntry(slug);
        if (!found) continue;
        item = found;
        cache.set(slug, item);
      }
      result.push(this.mapInventoryRow(row, item));
    }
    return result;
  }

  private joinedInventoryById(id: number): InventoryItem | null {
    const row = this.raw.prepare("SELECT * FROM inventory_items WHERE id = ?").get(id) as Row | undefined;
    if (!row) return null;
    const item = this.getItemCatalogEntry(String(row.item_slug));
    return item ? this.mapInventoryRow(row, item) : null;
  }

  addInventoryItem(input: {
    item_slug: string;
    quantity?: number;
    storage_slot?: StorageSlot;
    placed_pos?: { x: number; y: number; z: number } | null;
    source: InventorySource;
    source_note?: string | null;
    acquired_day: number;
  }): InventoryItem {
    const item = this.getItemCatalogEntry(input.item_slug);
    if (!item) throw new Error(`Unknown item catalog slug: ${input.item_slug}`);
    const qty = Math.max(1, Math.trunc(input.quantity ?? 1));
    const slot = input.storage_slot ?? "satchel";
    const now = nowIso();
    const existing = this.raw
      .prepare("SELECT * FROM inventory_items WHERE item_slug = ? AND storage_slot = ? LIMIT 1")
      .get(input.item_slug, slot) as Row | undefined;
    let rowId: number;
    if (existing) {
      const nextQty = Number(existing.quantity) + qty;
      this.raw
        .prepare("UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE id = ?")
        .run(nextQty, now, Number(existing.id));
      rowId = Number(existing.id);
    } else {
      const info = this.raw
        .prepare(
          `INSERT INTO inventory_items (item_slug, quantity, storage_slot, placed_pos_json, source, source_note, acquired_day, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.item_slug,
          qty,
          slot,
          input.placed_pos ? JSON.stringify(input.placed_pos) : null,
          input.source,
          input.source_note ?? null,
          input.acquired_day,
          now,
        );
      rowId = Number(info.lastInsertRowid);
    }
    this.ensureTrellisItemJob(input.item_slug);
    return this.joinedInventoryById(rowId) as InventoryItem;
  }

  consumeInventoryItem(itemSlug: string, quantity = 1, slot?: StorageSlot): boolean {
    const qty = Math.max(1, Math.trunc(quantity));
    const row = this.raw
      .prepare(
        slot
          ? "SELECT * FROM inventory_items WHERE item_slug = ? AND storage_slot = ? AND quantity > 0 ORDER BY id ASC LIMIT 1"
          : "SELECT * FROM inventory_items WHERE item_slug = ? AND quantity > 0 ORDER BY CASE storage_slot WHEN 'satchel' THEN 0 ELSE 1 END, id ASC LIMIT 1",
      )
      .get(...(slot ? [itemSlug, slot] : [itemSlug])) as Row | undefined;
    if (!row || Number(row.quantity) < qty) return false;
    const remaining = Number(row.quantity) - qty;
    if (remaining <= 0) this.raw.prepare("DELETE FROM inventory_items WHERE id = ?").run(Number(row.id));
    else this.raw.prepare("UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE id = ?").run(remaining, nowIso(), Number(row.id));
    return true;
  }

  moveInventoryItem(
    itemSlug: string,
    toSlot: StorageSlot,
    placedPos?: { x: number; y: number; z: number } | null,
    quantity?: number,
  ): InventoryItem | null {
    if (toSlot === "satchel") return null;
    const source = this.raw
      .prepare("SELECT * FROM inventory_items WHERE item_slug = ? AND storage_slot = 'satchel' AND quantity > 0 ORDER BY id ASC LIMIT 1")
      .get(itemSlug) as Row | undefined;
    if (!source) return null;
    const available = Number(source.quantity);
    const qty = Math.min(available, Math.max(1, Math.trunc(quantity ?? available)));
    const now = nowIso();
    if (qty >= available) this.raw.prepare("DELETE FROM inventory_items WHERE id = ?").run(Number(source.id));
    else this.raw.prepare("UPDATE inventory_items SET quantity = quantity - ?, updated_at = ? WHERE id = ?").run(qty, now, Number(source.id));
    const target = this.raw
      .prepare("SELECT * FROM inventory_items WHERE item_slug = ? AND storage_slot = ? LIMIT 1")
      .get(itemSlug, toSlot) as Row | undefined;
    let rowId: number;
    if (target) {
      this.raw
        .prepare("UPDATE inventory_items SET quantity = quantity + ?, placed_pos_json = COALESCE(?, placed_pos_json), updated_at = ? WHERE id = ?")
        .run(qty, placedPos ? JSON.stringify(placedPos) : null, now, Number(target.id));
      rowId = Number(target.id);
    } else {
      const info = this.raw
        .prepare(
          `INSERT INTO inventory_items (item_slug, quantity, storage_slot, placed_pos_json, source, source_note, acquired_day, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(itemSlug, qty, toSlot, placedPos ? JSON.stringify(placedPos) : null, String(source.source), (source.source_note as string | null) ?? null, Number(source.acquired_day), now);
      rowId = Number(info.lastInsertRowid);
    }
    return this.joinedInventoryById(rowId);
  }

  private mapTrellisJob(row: Row): TrellisAssetJob {
    let brief: TrellisAssetJob["brief"] = null;
    if (typeof row.brief_json === "string" && row.brief_json.trim()) {
      try {
        const parsed = JSON.parse(row.brief_json) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && typeof (parsed as { slug?: unknown }).slug === "string") {
          brief = parsed as TrellisAssetJob["brief"];
        }
      } catch {
        brief = null;
      }
    }
    return {
      id: Number(row.id),
      target_type: row.target_type as TrellisTargetType,
      target_slug: String(row.target_slug),
      prompt: String(row.prompt ?? ""),
      brief,
      status: row.status as TrellisJobStatus,
      attempts: Math.max(0, Number(row.attempts ?? 0) || 0),
      max_attempts: Math.max(1, Number(row.max_attempts ?? 3) || 3),
      claimed_by: (row.claimed_by as string | null) ?? null,
      glb_path: (row.glb_path as string | null) ?? null,
      photo_path: (row.photo_path as string | null) ?? null,
      error_msg: (row.error_msg as string | null) ?? null,
      created_at: String(row.created_at),
      completed_at: (row.completed_at as string | null) ?? null,
    };
  }

  ensureTrellisItemJob(itemSlug: string): TrellisAssetJob | null {
    const item = this.getItemCatalogEntry(itemSlug);
    if (!item) return null;
    const existing = this.raw
      .prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .get(itemSlug) as Row | undefined;
    if (item.asset_status === "ready") return existing ? this.mapTrellisJob(existing) : null;
    if (!existing) {
      const brief = buildTrellisItemBrief(item);
      this.raw
        .prepare(
          `INSERT OR IGNORE INTO trellis_asset_jobs
            (target_type, target_slug, prompt, brief_json, status, attempts, max_attempts, created_at)
           VALUES ('item', ?, ?, ?, 'queued', 0, ?, ?)`,
        )
        .run(itemSlug, brief.prompt, JSON.stringify(brief), trellisMaxAttempts(), nowIso());
    }
    if (item.asset_status === "placeholder") this.updateItemAsset(itemSlug, { asset_status: "queued" });
    const row = this.raw
      .prepare("SELECT * FROM trellis_asset_jobs WHERE target_type = 'item' AND target_slug = ?")
      .get(itemSlug) as Row | undefined;
    return row ? this.mapTrellisJob(row) : null;
  }

  private mapRecipeRow(row: Row): AlchemyRecipe {
    const resultSlug = String(row.result_item_slug);
    const result = this.getItemCatalogEntry(resultSlug);
    if (!result) throw new Error(`Recipe ${row.id} refers to unknown item ${resultSlug}`);
    return {
      id: Number(row.id),
      ingredients: parseJson<string[]>(row.ingredients_json, []),
      station: row.station as CraftingStation,
      result_item_slug: resultSlug,
      discovery_note: String(row.discovery_note ?? ""),
      times_crafted: Number(row.times_crafted ?? 1),
      discovered_day: Number(row.discovered_day),
      result_item: result,
    };
  }

  listAlchemyRecipes(): AlchemyRecipe[] {
    const rows = this.raw.prepare("SELECT * FROM alchemy_recipes ORDER BY discovered_day DESC, id DESC").all() as Row[];
    const recipes: AlchemyRecipe[] = [];
    for (const row of rows) {
      try {
        recipes.push(this.mapRecipeRow(row));
      } catch {
        // catalog row may be missing in hand-edited data; skip it
      }
    }
    return recipes;
  }

  findAlchemyRecipe(ingredients: string[], station: CraftingStation): AlchemyRecipe | null {
    const wanted = [...new Set(ingredients.map((i) => i.trim()).filter(Boolean))].sort().join("|");
    const rows = this.raw.prepare("SELECT * FROM alchemy_recipes WHERE station = ? ORDER BY id ASC").all(station) as Row[];
    for (const row of rows) {
      const stored = parseJson<string[]>(row.ingredients_json, []);
      const key = [...new Set(stored)].sort().join("|");
      if (key === wanted) {
        try {
          return this.mapRecipeRow(row);
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  upsertAlchemyRecipe(input: {
    ingredients: string[];
    station: CraftingStation;
    result_item_slug: string;
    discovery_note?: string;
    discovered_day: number;
    increment?: boolean;
  }): AlchemyRecipe {
    const ingredients = [...new Set(input.ingredients.map((i) => i.trim()).filter(Boolean))].sort();
    const existing = this.findAlchemyRecipe(ingredients, input.station);
    if (existing) {
      if (input.increment) {
        this.raw.prepare("UPDATE alchemy_recipes SET times_crafted = times_crafted + 1 WHERE id = ?").run(existing.id);
      }
      const row = this.raw.prepare("SELECT * FROM alchemy_recipes WHERE id = ?").get(existing.id) as Row;
      return this.mapRecipeRow(row);
    }
    const info = this.raw
      .prepare(
        `INSERT INTO alchemy_recipes (ingredients_json, station, result_item_slug, discovery_note, times_crafted, discovered_day)
         VALUES (?, ?, ?, ?, 1, ?)`,
      )
      .run(JSON.stringify(ingredients), input.station, input.result_item_slug, (input.discovery_note ?? "").trim(), input.discovered_day);
    const row = this.raw.prepare("SELECT * FROM alchemy_recipes WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapRecipeRow(row);
  }

  private mapActiveEffect(row: Row): ActiveEffect {
    return {
      id: Number(row.id),
      effect_key: String(row.effect_key),
      source_item_slug: (row.source_item_slug as string | null) ?? null,
      label: String(row.label),
      modifiers: parseJson<EffectModifiers>(row.modifiers_json, {}),
      visual_fx: (row.visual_fx as string | null) ?? null,
      started_at: String(row.started_at),
      expires_at: String(row.expires_at),
    };
  }

  listActiveEffects(nowIsoValue?: string): ActiveEffect[] {
    const now = nowIsoValue ?? nowIso();
    const rows = this.raw
      .prepare("SELECT * FROM active_effects WHERE expires_at > ? ORDER BY id DESC")
      .all(now) as Row[];
    return rows.map((r) => this.mapActiveEffect(r));
  }

  insertActiveEffect(input: {
    effect_key: string;
    source_item_slug?: string | null;
    label: string;
    modifiers: EffectModifiers;
    visual_fx?: string | null;
    started_at: string;
    expires_at: string;
  }): ActiveEffect {
    const info = this.raw
      .prepare(
        `INSERT INTO active_effects (effect_key, source_item_slug, label, modifiers_json, visual_fx, started_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.effect_key,
        input.source_item_slug ?? null,
        input.label,
        JSON.stringify(input.modifiers ?? {}),
        input.visual_fx ?? null,
        input.started_at,
        input.expires_at,
      );
    const row = this.raw.prepare("SELECT * FROM active_effects WHERE id = ?").get(Number(info.lastInsertRowid)) as Row;
    return this.mapActiveEffect(row);
  }

  removeActiveEffect(id: number): void {
    this.raw.prepare("DELETE FROM active_effects WHERE id = ?").run(id);
  }

  expireActiveEffects(nowIsoValue?: string): number {
    const now = nowIsoValue ?? nowIso();
    const info = this.raw.prepare("DELETE FROM active_effects WHERE expires_at <= ?").run(now);
    return info.changes;
  }

  listTrellisJobs(opts: { status?: TrellisJobStatus; target_type?: TrellisTargetType; limit?: number } = {}): TrellisAssetJob[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (opts.status) {
      clauses.push("status = ?");
      params.push(opts.status);
    }
    if (opts.target_type) {
      clauses.push("target_type = ?");
      params.push(opts.target_type);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = opts.limit === undefined ? 100 : Math.max(0, opts.limit);
    const rows = this.raw.prepare(`SELECT * FROM trellis_asset_jobs ${where} ORDER BY id DESC LIMIT ?`).all(...params, limit) as Row[];
    return rows.map((r) => this.mapTrellisJob(r));
  }

  getTrellisJob(id: number): TrellisAssetJob | null {
    const row = this.raw.prepare("SELECT * FROM trellis_asset_jobs WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapTrellisJob(row) : null;
  }

  claimNextTrellisJob(workerId: string): TrellisAssetJob | null {
    const tx = this.raw.transaction(() => {
      const row = this.raw.prepare("SELECT * FROM trellis_asset_jobs WHERE status = 'queued' ORDER BY id ASC LIMIT 1").get() as Row | undefined;
      if (!row) return null;
      this.raw
        .prepare("UPDATE trellis_asset_jobs SET status = 'claimed', claimed_by = ? WHERE id = ? AND status = 'queued'")
        .run(workerId, Number(row.id));
      if (row.target_type === "item") this.updateItemAsset(String(row.target_slug), { asset_status: "processing" });
      const updated = this.raw.prepare("SELECT * FROM trellis_asset_jobs WHERE id = ?").get(Number(row.id)) as Row;
      return this.mapTrellisJob(updated);
    });
    return tx();
  }

  completeTrellisJob(
    id: number,
    patch: Partial<Pick<TrellisAssetJob, "status" | "glb_path" | "photo_path" | "error_msg" | "completed_at">>,
  ): TrellisAssetJob | null {
    const clean: Record<string, unknown> = {};
    for (const key of ["status", "glb_path", "photo_path", "error_msg", "completed_at"] as const) {
      if (patch[key] !== undefined) clean[key] = patch[key];
    }
    if (patch.status === "completed" && patch.completed_at === undefined) clean.completed_at = nowIso();
    const update = buildUpdate(clean);
    if (update) this.raw.prepare(`UPDATE trellis_asset_jobs SET ${update.sql} WHERE id = ?`).run(...update.values, id);
    const job = this.getTrellisJob(id);
    if (job && job.target_type === "item" && patch.status) {
      if (patch.status === "completed") {
        const item = this.getItemCatalogEntry(job.target_slug);
        this.updateItemAsset(job.target_slug, {
          asset_status: "ready",
          model_glb_url: patch.glb_path ?? item?.model_glb_url ?? `/models/items/${job.target_slug}.glb`,
          photo_url: patch.photo_path ?? item?.photo_url ?? `/images/items/${job.target_slug}.webp`,
        });
      } else if (patch.status === "failed") {
        this.updateItemAsset(job.target_slug, { asset_status: "failed" });
      }
    }
    return job;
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
