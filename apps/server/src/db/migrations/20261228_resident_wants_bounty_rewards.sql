-- Golf 2: resident wants/plans and fair bounty rewards (additive, idempotent).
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
