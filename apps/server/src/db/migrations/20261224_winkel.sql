-- Alder's Winkel (2026-12-24): one-of-one verkoop van tekeningen voor Embers.
-- Additief en idempotent: alleen een nieuwe tabel en index.
CREATE TABLE IF NOT EXISTS winkel_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artifact_id INTEGER NOT NULL UNIQUE REFERENCES artifacts(id) ON DELETE CASCADE,
  buyer_name TEXT NOT NULL,
  price INTEGER NOT NULL,
  world_day INTEGER NOT NULL,
  sold_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_winkel_sales_sold_at ON winkel_sales(sold_at);
