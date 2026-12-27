-- The Ember Bank (2026-12-27): savings account, bank ledger and local orders.
-- Additive and idempotent. BankEngine also runs this schema on first use.
CREATE TABLE IF NOT EXISTS bank_account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  savings INTEGER NOT NULL DEFAULT 0,
  goal_id TEXT NOT NULL DEFAULT 'brass_spyglass',
  goal_title TEXT NOT NULL DEFAULT 'A brass spyglass for The Roost',
  goal_why TEXT NOT NULL DEFAULT '',
  goal_target INTEGER NOT NULL DEFAULT 500,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bank_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  day INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('deposit','withdraw','goal','order')),
  amount INTEGER NOT NULL DEFAULT 0,
  savings_after INTEGER NOT NULL DEFAULT 0,
  note TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_bank_ledger_created ON bank_ledger(id);
CREATE TABLE IF NOT EXISTS bank_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  day INTEGER NOT NULL,
  item_slug TEXT NOT NULL,
  item_name TEXT NULL,
  quantity INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('placed'))
);
