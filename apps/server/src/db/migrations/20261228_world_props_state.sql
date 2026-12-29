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
