-- Alder's Hollow uitbreiding 2026-12-17: hulpacties, effecten en bezoekerstaken.
-- Idempotent: veilig om bij elke start opnieuw uit te voeren.
-- Kolomtoevoegingen op bestaande databases (needs, speech_expires_at, meta_json)
-- gebeuren in Database.ts via PRAGMA table_info, omdat SQLite geen
-- ADD COLUMN IF NOT EXISTS kent.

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
