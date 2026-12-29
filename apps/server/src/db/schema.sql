-- Alder's Hollow - SQLite schema (WAL)
-- Tijden: ISO-8601 UTC strings. world_minute is een reeel getal in [0, 1440).

CREATE TABLE IF NOT EXISTS agent_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  world_day INTEGER NOT NULL DEFAULT 1,
  world_minute REAL NOT NULL DEFAULT 1080,
  is_sleeping INTEGER NOT NULL DEFAULT 0,
  current_location TEXT NOT NULL DEFAULT 'roost',
  pos_x REAL NOT NULL DEFAULT 0,
  pos_y REAL NOT NULL DEFAULT 0,
  pos_z REAL NOT NULL DEFAULT -12,
  current_action TEXT,
  action_started_at TEXT,
  action_ends_at TEXT,
  thought TEXT NOT NULL DEFAULT '',
  speech TEXT,
  speech_expires_at TEXT,
  need_rest REAL NOT NULL DEFAULT 0.85,
  need_curiosity REAL NOT NULL DEFAULT 0.55,
  need_social REAL NOT NULL DEFAULT 0.70,
  need_expression REAL NOT NULL DEFAULT 0.65,
  need_quiet REAL NOT NULL DEFAULT 0.80,
  need_food REAL NOT NULL DEFAULT 0.70,
  need_stimulation REAL NOT NULL DEFAULT 0.55,
  mood REAL NOT NULL DEFAULT 0,
  energy REAL NOT NULL DEFAULT 0,
  feeling_words TEXT NOT NULL DEFAULT '',
  weather_mood_modifier REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS character_sheet_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section TEXT NOT NULL CHECK (section IN ('core','drives','quirks','fears','self_added')),
  text TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  evidence_nights INTEGER NOT NULL DEFAULT 0,
  last_confirmed_day INTEGER,
  created_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_sheet_section_active ON character_sheet_lines(section, active);

CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('episodic','social','creation','discovery')),
  strength REAL NOT NULL DEFAULT 0.5,
  recalled INTEGER NOT NULL DEFAULT 0,
  created_day INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_recalled_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  meta_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_memories_active ON memories(archived, created_day);

CREATE TABLE IF NOT EXISTS beliefs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.5,
  evidence INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_beliefs_text_nocase ON beliefs(text COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS causal_learnings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_type TEXT NOT NULL,
  location_id TEXT NOT NULL,
  effect_summary TEXT NOT NULL,
  avg_mood_delta REAL NOT NULL DEFAULT 0,
  avg_energy_delta REAL NOT NULL DEFAULT 0,
  borne_out_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE(action_type, location_id)
);

CREATE TABLE IF NOT EXISTS interests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL UNIQUE,
  stage TEXT NOT NULL DEFAULT 'interest' CHECK (stage IN ('interest','hobby','mastery','faded')),
  momentum REAL NOT NULL DEFAULT 0,
  last_touched_day INTEGER NOT NULL DEFAULT 1,
  history_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS action_log (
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
CREATE INDEX IF NOT EXISTS idx_action_log_day ON action_log(world_day, id);
CREATE INDEX IF NOT EXISTS idx_action_log_created ON action_log(created_at);

CREATE TABLE IF NOT EXISTS shrine_offerings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_name TEXT NOT NULL,
  message TEXT NOT NULL,
  attachment_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','kept','rejected')),
  agent_reply TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_offerings_status ON shrine_offerings(status, id);

CREATE TABLE IF NOT EXISTS waiting_room_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offering_id INTEGER REFERENCES shrine_offerings(id) ON DELETE SET NULL,
  requester_name TEXT NOT NULL,
  task_summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered','accepted','completed','faded')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS artifacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('drawing','code','diary','music_patch','compass')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  world_day INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_artifacts_kind ON artifacts(kind, id);

CREATE TABLE IF NOT EXISTS llm_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  world_day INTEGER NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('small','big')),
  model_name TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT 'error',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_llm_calls_day ON llm_calls(world_day);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS companion_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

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

-- Compacte FTS5-zoekindex voor contextbesparing (samenvattingen eerst, details op verzoek).
CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
  kind UNINDEXED,
  ref_id UNINDEXED,
  title,
  summary,
  detail,
  tokenize='unicode61 remove_diacritics 2'
);
