-- Fase 2 (2026-12-18): additieve ambachten- en economietabellen.
-- Bestaande tabellen krijgen hun kolommen via ensureColumn in Database.ts.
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
