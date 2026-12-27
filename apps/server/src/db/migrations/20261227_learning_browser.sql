-- Alder's browser learning loop (2026-12-27).
-- Requests are approved by a human first; a separate worker reads only allowed pages via Obscura.
CREATE TABLE IF NOT EXISTS learning_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  source_url TEXT NOT NULL,
  domain TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL DEFAULT 'alder' CHECK (requested_by IN ('alder','visitor')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','learned','failed')),
  error TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  learned_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_learning_requests_status ON learning_requests(status, created_at);

CREATE TABLE IF NOT EXISTS learning_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER REFERENCES learning_requests(id) ON DELETE SET NULL,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  domain TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  facts_json TEXT NOT NULL DEFAULT '[]',
  words_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_learning_notes_created ON learning_notes(created_at);

CREATE TABLE IF NOT EXISTS learning_words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note_id INTEGER REFERENCES learning_notes(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  meaning TEXT NOT NULL,
  example TEXT NOT NULL,
  source_url TEXT NOT NULL,
  topic TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  UNIQUE(word, source_url)
);
CREATE INDEX IF NOT EXISTS idx_learning_words_created ON learning_words(created_at);
