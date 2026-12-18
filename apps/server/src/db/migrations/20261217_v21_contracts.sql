-- Alder's Hollow v2.1 Phase 0 — additive SQLite migration (WAL).
-- Only adds new tables/indexes. Existing tables, columns and rows stay intact.
-- Missing columns on existing v2.1 tables (agent_state, character_sheet_lines,
-- memories, interests, shrine_offerings, artifacts) are added idempotently by
-- AppDatabase.ensureColumn() after this file runs.

-- 4. memory_recalls_daily
CREATE TABLE IF NOT EXISTS memory_recalls_daily (
  memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  world_day INTEGER NOT NULL,
  recall_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (memory_id, world_day)
);
CREATE INDEX IF NOT EXISTS idx_memory_recalls_daily_day ON memory_recalls_daily(world_day);

-- 5. memory_evictions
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

-- 9. hobby_skills
CREATE TABLE IF NOT EXISTS hobby_skills (
  topic TEXT PRIMARY KEY,
  skill_tier INTEGER NOT NULL DEFAULT 1 CHECK (skill_tier BETWEEN 1 AND 5),
  xp REAL NOT NULL DEFAULT 0,
  taste_notes TEXT NOT NULL DEFAULT '',
  last_self_critique TEXT,
  updated_at TEXT NOT NULL
);

-- 10. brain_threads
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

-- 13. visitor_promises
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

-- 14. maker_requests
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

-- 15. wishes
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

-- 16. inventory_consumables (legacy; superseded by item_catalog + inventory_items)
CREATE TABLE IF NOT EXISTS inventory_consumables (
  item_key TEXT PRIMARY KEY,
  quantity REAL NOT NULL DEFAULT 0,
  max_quantity REAL NOT NULL DEFAULT 10,
  scavenge_location TEXT,
  updated_at TEXT NOT NULL
);

-- 17. vending_events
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

-- 18. bounties & bounty_submissions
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

-- 19. companion_gifts
CREATE TABLE IF NOT EXISTS companion_gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_name TEXT NOT NULL,
  found_location TEXT NOT NULL,
  gifted_at TEXT NOT NULL,
  alder_reaction TEXT
);
CREATE INDEX IF NOT EXISTS idx_companion_gifts_gifted ON companion_gifts(gifted_at, id);

-- 21. item_catalog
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

-- 22. inventory_items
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

-- 23. alchemy_recipes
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

-- 24. active_effects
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

-- 25. trellis_asset_jobs (one deduplicated job per target; worker claims queued jobs)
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

-- 26. zone_unlocks (brein-gestuurde zone-ontgrendelingen)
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
