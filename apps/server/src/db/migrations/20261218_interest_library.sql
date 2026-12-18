-- Additive, idempotent: compact discoverable interest library for Alder.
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
