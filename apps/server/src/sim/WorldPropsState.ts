import fs from "node:fs";
import path from "node:path";
import {
  CARE_ID,
  CARE_SEED_POSITION,
  POCKET_INITIAL_FEED,
  TROUGH_CAPACITY,
  TROUGH_ID,
  TROUGH_INITIAL_FEED,
  TROUGH_SEED_POSITION,
  WATER_BUTT_ID,
  WATER_BUTT_SEED_POSITION,
  WATER_DITCH_ID,
  WATER_DITCH_SEED_POSITION,
  MOVED_FIXED_PLACES,
  NEST_GIFTS,
  NEST_ID,
  NEST_POTS,
  NEST_SEED_POSITION,
  YARD_POTS,
  NOTEBOOK_ID,
  NOTEBOOK_POSITION,
  WORKBENCH_ID,
  WORKBENCH_PARTS,
  WORKBENCH_PROTOTYPE_HISTORY_MAX,
  WORKBENCH_SEED_POSITION,
  type CareStoredState,
  type TroughStoredState,
  type HandName,
  type MovedNote,
  type NotebookTrack,
  type WorkbenchPart,
  type WorkbenchPrototype,
  type WorldPropKind,
  type WorldPropPatch,
  type WorldPropRecord,
  type WorldPropStoredItem,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { WorldStore } from "../contracts";
import { asRow, asRows, rawDb, str, type Row, type SqlDb } from "./v21/db";

export type WorldPropUpdateResult =
  | { ok: true; prop: WorldPropRecord }
  | { ok: false; error: "unavailable" | "not_found" | "locked_zone" | "invalid_state"; message: string };

interface SeedProp {
  id: string;
  kind: WorldPropKind;
  zone_id: string | null;
  building_id: string | null;
  location_id: string | null;
  label: string;
  state: Record<string, unknown>;
}

interface InteriorFileShape {
  building_id?: unknown;
  location_id?: unknown;
  outside_door?: { x?: unknown; z?: unknown };
  props?: Array<{ id?: unknown; name?: unknown; name_nl?: unknown }>;
}

const SLUG_RE = /^[a-z0-9_]{2,48}$/;
const MOVABLE_KINDS: WorldPropKind[] = ["item", "hat"];
const LETTER_BOARD_SEED = { x: 0.6, z: -27.4 };
const LETTER_TEXT_MAX = 140;
export const LETTER_BOARD_ID = "letter_board:roost";

export interface LetterBoardStoredLetter {
  id: string;
  visitor_id: string;
  text: string;
  created_at: string;
  priority: number;
}

export interface LetterBoardStoredReadLetter extends LetterBoardStoredLetter {
  read_at: string;
  read_by: string;
}

export interface WorkbenchStoredState {
  x: number;
  z: number;
  prototypes: WorkbenchPrototype[];
}

export interface NestStoredState {
  x: number;
  z: number;
  favorite: {
    gift_id: string;
    slug: string;
    label: string;
    pick_count: number;
    line: string;
    obsession: string;
    chosen_at: string;
  } | null;
}

export interface GiftStoredState {
  status: "waiting" | "approved" | "tossed";
  slug: string;
  label: string;
  blurb: string;
  x: number;
  z: number;
  approved_x: number;
  approved_z: number;
  inspected: boolean;
  inspected_by: string | null;
  inspected_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  pick_count: number;
  message: string | null;
}

export interface PotStoredState {
  status: "intact" | "broken" | "cleaned";
  slug: string;
  label: string;
  x: number;
  z: number;
  shard_count: number;
  placed_by: string | null;
  placed_at: string | null;
  cleaned_by: string | null;
  cleaned_at: string | null;
  message: string | null;
  /** Yard pots only: who broke the pot, how and when (world minute for Alder's later sweep). */
  broken_by?: string | null;
  broken_at?: string | null;
  broken_action?: "push" | "throw" | "place" | null;
  broken_world_minute?: number | null;
}

export interface NotebookStoredState {
  x: number;
  z: number;
  notes: MovedNote[];
  tracks: Record<string, NotebookTrack>;
}

export interface LetterBoardStoredState {
  x: number;
  z: number;
  letters: LetterBoardStoredLetter[];
  read_letters?: LetterBoardStoredReadLetter[];
  recent: Record<string, number[]>;
}
const PLACE_MARGIN = 0.5;
const PLACE_MIN_SPACING = 1.0;

export interface MovableState {
  x: number;
  z: number;
  held_by: string | null;
  hand: HandName | null;
  worn_by: "alder" | null;
}

export type PlacementResult =
  | { ok: true; zoneId: string | null }
  | { ok: false; error: "invalid_place" | "locked_zone"; message: string };

function isMovableKind(kind: WorldPropKind): boolean {
  return MOVABLE_KINDS.includes(kind);
}

function cleanSlug(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function cleanItems(value: unknown): WorldPropStoredItem[] | null {
  if (!Array.isArray(value)) return null;
  const merged = new Map<string, number>();
  for (const entry of value.slice(0, 40)) {
    if (!entry || typeof entry !== "object") return null;
    const item = entry as Record<string, unknown>;
    const slug = cleanSlug(item.slug);
    const quantity = Math.floor(Number(item.quantity ?? 0));
    if (!SLUG_RE.test(slug)) return null;
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 99) return null;
    merged.set(slug, Math.min(99, (merged.get(slug) ?? 0) + quantity));
  }
  return [...merged.entries()]
    .slice(0, 24)
    .map(([slug, quantity]) => ({ slug, quantity }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Single source of truth for physical prop state (doors, cabinets, shards, pond water level and
 * stored items). Server routes and WorldEngine read/write this table; the 3D scene reads the API.
 * Every update is zone-gated: props inside a still-locked zone reject with locked_zone.
 */
export class WorldPropsState {
  private readonly store: WorldStore;
  private readonly config: AppConfig;
  private readonly nowMs: () => number;
  private seeded = false;

  constructor(store: WorldStore, config: AppConfig, opts: { nowMs?: () => number } = {}) {
    this.store = store;
    this.config = config;
    this.nowMs = opts.nowMs ?? (() => Date.now());
    this.ensureSchema();
    this.syncSeed();
  }

  private db(): SqlDb | null {
    return rawDb(this.store);
  }

  private nowIso(): string {
    const ms = this.nowMs();
    return new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString();
  }

  private ensureSchema(): void {
    const db = this.db();
    if (!db) return;
    const createSql = `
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
    `;
    try {
      db.exec(createSql);
      const schemaRow = asRow(
        db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'world_props_state'").get(),
      );
      const schemaSql = str(schemaRow?.sql);
      if (
        schemaSql &&
        (!schemaSql.includes("'item'") ||
          !schemaSql.includes("'hat'") ||
          !schemaSql.includes("'letter_board'") ||
          !schemaSql.includes("'workbench'") ||
          !schemaSql.includes("'nest'") ||
          !schemaSql.includes("'gift'") ||
          !schemaSql.includes("'pot'") ||
          !schemaSql.includes("'notebook'") ||
          !schemaSql.includes("'care'") ||
          !schemaSql.includes("'trough'"))
      ) {
        // Existing tables have a CHECK without the newer prop kinds; rebuild in place.
        db.exec(`
          BEGIN;
          ALTER TABLE world_props_state RENAME TO world_props_state_golf2;
          ${createSql}
          INSERT INTO world_props_state (id, kind, zone_id, building_id, location_id, label, state_json, updated_at, updated_by)
          SELECT id, kind, zone_id, building_id, location_id, label, state_json, updated_at, updated_by FROM world_props_state_golf2;
          DROP TABLE world_props_state_golf2;
          COMMIT;
        `);
      }
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_world_props_kind ON world_props_state(kind);
        CREATE INDEX IF NOT EXISTS idx_world_props_zone ON world_props_state(zone_id);
      `);
    } catch {
      // schema fallback; table creation is best effort
      try {
        db.exec("ROLLBACK;");
      } catch {
        // ignore rollback failure
      }
    }
  }

  /** Zone that contains a point: the smallest matching zone wins so locked corners override the hearth. */
  zoneForPoint(x: number, z: number): string | null {
    const zones = this.config.town.zones ?? [];
    let best: { id: string; radius: number } | null = null;
    for (const zone of zones) {
      const center = zone.center;
      if (!center || !Number.isFinite(zone.radius) || zone.radius <= 0) continue;
      const distance = Math.hypot(x - center.x, z - center.z);
      if (distance <= zone.radius && (!best || zone.radius < best.radius)) {
        best = { id: zone.id, radius: zone.radius };
      }
    }
    return best?.id ?? null;
  }

  private locationPoint(locationId: string | null): { x: number; z: number } | null {
    if (!locationId) return null;
    const location = this.config.town.locations.find((entry) => entry.id === locationId);
    if (!location) return null;
    return { x: location.position.x, z: location.position.z };
  }

  private seedProps(): SeedProp[] {
    const seeds: SeedProp[] = [];
    const interiorsDir = path.join(this.config.rootDir, "apps", "server", "config", "interiors");
    const seenBuildings = new Set<string>();
    try {
      if (fs.existsSync(interiorsDir)) {
        const files = fs
          .readdirSync(interiorsDir)
          .filter((name) => name.endsWith(".json"))
          .sort();
        for (const file of files) {
          let raw: InteriorFileShape;
          try {
            raw = JSON.parse(fs.readFileSync(path.join(interiorsDir, file), "utf8")) as InteriorFileShape;
          } catch {
            continue;
          }
          const buildingId = str(raw.building_id).trim();
          if (!buildingId || seenBuildings.has(buildingId)) continue;
          seenBuildings.add(buildingId);
          const doorPoint =
            raw.outside_door && Number.isFinite(Number(raw.outside_door.x)) && Number.isFinite(Number(raw.outside_door.z))
              ? { x: Number(raw.outside_door.x), z: Number(raw.outside_door.z) }
              : this.locationPoint(str(raw.location_id).trim() || buildingId);
          const zoneId = doorPoint ? this.zoneForPoint(doorPoint.x, doorPoint.z) : null;
          seeds.push({
            id: `door:${buildingId}`,
            kind: "door",
            zone_id: zoneId,
            building_id: buildingId,
            location_id: str(raw.location_id).trim() || buildingId,
            label: `${buildingId} door`,
            state: { open: false },
          });
          for (const prop of raw.props ?? []) {
            const propId = str(prop?.id).trim();
            if (!propId) continue;
            const label = str(prop?.name).trim() || str(prop?.name_nl).trim() || propId;
            if (!/cabinet/i.test(`${propId} ${label}`)) continue;
            seeds.push({
              id: `cabinet:${buildingId}:${propId}`,
              kind: "cabinet",
              zone_id: zoneId,
              building_id: buildingId,
              location_id: str(raw.location_id).trim() || buildingId,
              label,
              state: { open: false, stored_items: [] },
            });
          }
        }
      }
    } catch {
      // seed from config is best effort
    }

    // Locked future zones each have a gate door so zone gating applies to physical props too.
    for (const zone of this.config.town.zones ?? []) {
      if (zone.unlocked === true) continue;
      seeds.push({
        id: `door:gate:${zone.id}`,
        kind: "door",
        zone_id: zone.id,
        building_id: null,
        location_id: null,
        label: `${zone.name_nl ?? zone.id} gate`,
        state: { open: false },
      });
    }

    const shardPoint = this.locationPoint("old_bridge");
    seeds.push({
      id: "shards:glass",
      kind: "shard",
      zone_id: shardPoint ? this.zoneForPoint(shardPoint.x, shardPoint.z) : null,
      building_id: null,
      location_id: "old_bridge",
      label: "Glass shards by the old bridge",
      state: { count: 0 },
    });

    const waterPoint = this.locationPoint("pond");
    const baseWater = Number((this.config.town as unknown as { terrain?: { waterLevel?: unknown } }).terrain?.waterLevel);
    seeds.push({
      id: "water:pond",
      kind: "water",
      zone_id: waterPoint ? this.zoneForPoint(waterPoint.x, waterPoint.z) : null,
      building_id: null,
      location_id: "pond",
      label: "Pond water level",
      state: { level: round3(Number.isFinite(baseWater) ? baseWater : 0.28) },
    });

    const cratePoint = this.locationPoint("archive");
    seeds.push({
      id: "storage:archive:crate",
      kind: "storage",
      zone_id: cratePoint ? this.zoneForPoint(cratePoint.x, cratePoint.z) : null,
      building_id: "archive",
      location_id: "archive",
      label: "Archive cellar crate",
      state: { items: [] },
    });

    // Golf 3: movable props near the Roost that visitors can pick up, carry and place.
    const movableSeeds: Array<{ id: string; kind: "item" | "hat"; label: string; x: number; z: number }> = [
      { id: "item:brass_cup", kind: "item", label: "Small brass cup", x: 4.5, z: -27 },
      { id: "item:paper_lantern", kind: "item", label: "Paper lantern", x: -4.5, z: -27 },
      { id: "hat:spare", kind: "hat", label: "Spare brimmed hat", x: 4.5, z: -31 },
    ];
    for (const seed of movableSeeds) {
      const fixed = MOVED_FIXED_PLACES.find((entry) => entry.prop_id === seed.id);
      seeds.push({
        id: seed.id,
        kind: seed.kind,
        zone_id: this.zoneForPoint(seed.x, seed.z),
        building_id: null,
        location_id: "roost",
        label: seed.label,
        state: {
          x: seed.x,
          z: seed.z,
          held_by: null,
          hand: null,
          worn_by: null,
          home_x: fixed?.home_x ?? seed.x,
          home_z: fixed?.home_z ?? seed.z,
        },
      });
    }

    // Golf 3 letter board at the Roost: one queue of short visitor letters on world_props_state.
    seeds.push({
      id: LETTER_BOARD_ID,
      kind: "letter_board",
      zone_id: this.zoneForPoint(LETTER_BOARD_SEED.x, LETTER_BOARD_SEED.z),
      building_id: null,
      location_id: "roost",
      label: "Roost letter board",
      state: { x: LETTER_BOARD_SEED.x, z: LETTER_BOARD_SEED.z, letters: [], recent: {} },
    });

    // Golf 5 workbench at the Roost: fixed bench with prototypes kept as evidence.
    seeds.push({
      id: WORKBENCH_ID,
      kind: "workbench",
      zone_id: this.zoneForPoint(WORKBENCH_SEED_POSITION.x, WORKBENCH_SEED_POSITION.z),
      building_id: null,
      location_id: "roost",
      label: "Roost workbench",
      state: { x: WORKBENCH_SEED_POSITION.x, z: WORKBENCH_SEED_POSITION.z, prototypes: [] },
    });

    // Golf 6 nest at the Roost: one nest prop with gifts, pots and Alder's favorite.
    seeds.push({
      id: NEST_ID,
      kind: "nest",
      zone_id: this.zoneForPoint(NEST_SEED_POSITION.x, NEST_SEED_POSITION.z),
      building_id: null,
      location_id: "roost",
      label: "Roost nest",
      state: { x: NEST_SEED_POSITION.x, z: NEST_SEED_POSITION.z, favorite: null },
    });
    for (const gift of NEST_GIFTS) {
      seeds.push({
        id: gift.id,
        kind: "gift",
        zone_id: this.zoneForPoint(gift.waiting.x, gift.waiting.z),
        building_id: null,
        location_id: "roost",
        label: gift.label,
        state: {
          status: "waiting",
          slug: gift.slug,
          label: gift.label,
          blurb: gift.blurb,
          x: gift.waiting.x,
          z: gift.waiting.z,
          approved_x: gift.approved.x,
          approved_z: gift.approved.z,
          inspected: false,
          inspected_by: null,
          inspected_at: null,
          decided_by: null,
          decided_at: null,
          pick_count: 0,
          message: null,
        },
      });
    }
    for (const pot of NEST_POTS) {
      seeds.push({
        id: pot.id,
        kind: "pot",
        zone_id: this.zoneForPoint(pot.x, pot.z),
        building_id: null,
        location_id: "roost",
        label: pot.label,
        state: {
          status: "intact",
          slug: pot.slug,
          label: pot.label,
          x: pot.x,
          z: pot.z,
          shard_count: 0,
          placed_by: null,
          placed_at: null,
          cleaned_by: null,
          cleaned_at: null,
          message: null,
        },
      });
    }
    // Breakable yard pots on the Offering Altar plaza and by the Kitchen Garden.
    for (const pot of YARD_POTS) {
      seeds.push({
        id: pot.id,
        kind: "pot",
        zone_id: this.zoneForPoint(pot.x, pot.z),
        building_id: null,
        location_id: pot.location_id,
        label: pot.label,
        state: {
          status: "intact",
          slug: pot.slug,
          label: pot.label,
          x: pot.x,
          z: pot.z,
          shard_count: 0,
          placed_by: null,
          placed_at: null,
          cleaned_by: null,
          cleaned_at: null,
          message: null,
          broken_by: null,
          broken_at: null,
          broken_action: null,
          broken_world_minute: null,
        },
      });
    }

    // Golf 7 notebook at the Roost: one note per moved/returned prop with cooldown tracking.
    seeds.push({
      id: NOTEBOOK_ID,
      kind: "notebook",
      zone_id: this.zoneForPoint(NOTEBOOK_POSITION.x, NOTEBOOK_POSITION.z),
      building_id: null,
      location_id: "roost",
      label: "Alder's notebook",
      state: { x: NOTEBOOK_POSITION.x, z: NOTEBOOK_POSITION.z, notes: [], tracks: {} },
    });

    // Golf 8 care: thirst/hunger, water butt, ditch and feed trough on world_props_state.
    const careNow = this.nowIso();
    seeds.push({
      id: CARE_ID,
      kind: "care",
      zone_id: this.zoneForPoint(CARE_SEED_POSITION.x, CARE_SEED_POSITION.z),
      building_id: null,
      location_id: "roost",
      label: "Alder's thirst and hunger",
      state: {
        thirst: 0.12,
        hunger: 0.15,
        last_tick_at: careNow,
        last_drink_at: null,
        last_eat_at: null,
      },
    });
    seeds.push({
      id: WATER_BUTT_ID,
      kind: "water",
      zone_id: this.zoneForPoint(WATER_BUTT_SEED_POSITION.x, WATER_BUTT_SEED_POSITION.z),
      building_id: null,
      location_id: "roost",
      label: "Roost water butt",
      state: { x: WATER_BUTT_SEED_POSITION.x, z: WATER_BUTT_SEED_POSITION.z, level: 1 },
    });
    seeds.push({
      id: WATER_DITCH_ID,
      kind: "water",
      zone_id: this.zoneForPoint(WATER_DITCH_SEED_POSITION.x, WATER_DITCH_SEED_POSITION.z),
      building_id: null,
      location_id: "kitchen_garden",
      label: "Kitchen garden ditch",
      state: { x: WATER_DITCH_SEED_POSITION.x, z: WATER_DITCH_SEED_POSITION.z, level: 1 },
    });
    seeds.push({
      id: TROUGH_ID,
      kind: "trough",
      zone_id: this.zoneForPoint(TROUGH_SEED_POSITION.x, TROUGH_SEED_POSITION.z),
      building_id: null,
      location_id: "roost",
      label: "Roost feed trough",
      state: {
        x: TROUGH_SEED_POSITION.x,
        z: TROUGH_SEED_POSITION.z,
        feed: TROUGH_INITIAL_FEED,
        capacity: TROUGH_CAPACITY,
        pocket_feed: POCKET_INITIAL_FEED,
        last_filled_at: null,
        last_emptied_at: null,
      },
    });

    return seeds;
  }

  /** Insert missing seed rows once; existing rows are never overwritten. */
  syncSeed(): number {
    if (this.seeded) return 0;
    const db = this.db();
    if (!db) return 0;
    let inserted = 0;
    const now = this.nowIso();
    try {
      for (const seed of this.seedProps()) {
        const result = db
          .prepare(
            `INSERT OR IGNORE INTO world_props_state
             (id, kind, zone_id, building_id, location_id, label, state_json, updated_at, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'seed')`,
          )
          .run(
            seed.id,
            seed.kind,
            seed.zone_id,
            seed.building_id,
            seed.location_id,
            seed.label,
            JSON.stringify(seed.state),
            now,
          );
        const changes = Number((result as { changes?: unknown }).changes ?? 0);
        if (changes > 0) inserted += 1;
      }
      // Backfill the fixed place on movable rows that predate Golf 7 without touching their position.
      for (const place of MOVED_FIXED_PLACES) {
        const row = this.get(place.prop_id);
        if (!row) continue;
        const state = row.state ?? {};
        if (Number(state.home_x) === place.home_x && Number(state.home_z) === place.home_z) continue;
        db.prepare("UPDATE world_props_state SET state_json = ? WHERE id = ?").run(
          JSON.stringify({ ...state, home_x: place.home_x, home_z: place.home_z }),
          place.prop_id,
        );
      }
      this.seeded = true;
    } catch {
      // keep the manager usable even when seeding fails
    }
    return inserted;
  }

  private zoneLocked(zoneId: string | null): boolean {
    if (!zoneId) return false;
    const zone = (this.config.town.zones ?? []).find((entry) => entry.id === zoneId);
    return Boolean(zone && zone.unlocked !== true);
  }

  /** Read the normalised movable state of an item or hat prop (null for fixed props). */
  movableState(prop: WorldPropRecord): MovableState | null {
    if (!isMovableKind(prop.kind)) return null;
    const state = prop.state ?? {};
    const x = Number(state.x);
    const z = Number(state.z);
    const heldBy = typeof state.held_by === "string" && state.held_by.trim() ? state.held_by.trim() : null;
    const hand = state.hand === "left" || state.hand === "right" ? state.hand : null;
    const wornBy = state.worn_by === "alder" ? "alder" : null;
    return { x: Number.isFinite(x) ? x : 0, z: Number.isFinite(z) ? z : 0, held_by: heldBy, hand, worn_by: wornBy };
  }

  /** Check whether a moving prop may rest at this point: bounds, open zone, water and spacing. */
  validatePlacement(x: number, z: number, opts: { ignorePropId?: string } = {}): PlacementResult {
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return { ok: false, error: "invalid_place", message: "The place needs finite coordinates." };
    }
    const bounds = this.config.town.bounds;
    if (
      x < bounds.minX + PLACE_MARGIN ||
      x > bounds.maxX - PLACE_MARGIN ||
      z < bounds.minZ + PLACE_MARGIN ||
      z > bounds.maxZ - PLACE_MARGIN
    ) {
      return { ok: false, error: "invalid_place", message: "That place is outside the Hollow." };
    }
    const zoneId = this.zoneForPoint(x, z);
    if (!zoneId) return { ok: false, error: "invalid_place", message: "Place it inside an open zone." };
    if (this.zoneLocked(zoneId)) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const water = (this.config.town as unknown as {
      water?: Array<{ x?: unknown; z?: unknown; rx?: unknown; rz?: unknown }>;
    }).water ?? [];
    for (const pond of water) {
      const px = Number(pond.x);
      const pz = Number(pond.z);
      const rx = Number(pond.rx);
      const rz = Number(pond.rz);
      if (![px, pz, rx, rz].every(Number.isFinite) || rx <= 0 || rz <= 0) continue;
      const nx = (x - px) / (rx + 0.3);
      const nz = (z - pz) / (rz + 0.3);
      if (nx * nx + nz * nz <= 1) {
        return { ok: false, error: "invalid_place", message: "You cannot place that in the water." };
      }
    }
    for (const prop of this.list()) {
      if (prop.id === opts.ignorePropId || !isMovableKind(prop.kind)) continue;
      const state = this.movableState(prop);
      if (!state || state.held_by || state.worn_by) continue;
      if (Math.hypot(x - state.x, z - state.z) < PLACE_MIN_SPACING) {
        return { ok: false, error: "invalid_place", message: "Something already rests there." };
      }
    }
    return { ok: true, zoneId };
  }

  /** Update a movable item/hat state without exposing these fields on the public prop patch. */
  setMovableState(
    id: string,
    next: MovableState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (!isMovableKind(current.kind)) {
      return { ok: false, error: "invalid_state", message: "Only movable items and hats can be carried." };
    }
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) {
      return { ok: false, error: "invalid_state", message: "The place needs finite coordinates." };
    }
    const heldBy = next.held_by === null ? null : String(next.held_by).trim();
    if (heldBy !== null && (heldBy.length < 1 || heldBy.length > 40)) {
      return { ok: false, error: "invalid_state", message: "held_by must be a short visitor id or null." };
    }
    const hand = next.hand === "left" || next.hand === "right" ? next.hand : null;
    const wornBy = next.worn_by === "alder" ? "alder" : null;
    if (next.hand !== null && hand === null) {
      return { ok: false, error: "invalid_state", message: "hand must be left, right or null." };
    }
    if (next.worn_by !== null && wornBy === null) {
      return { ok: false, error: "invalid_state", message: "worn_by must be alder or null." };
    }
    if (heldBy !== null && (hand === null || wornBy !== null)) {
      return { ok: false, error: "invalid_state", message: "A held prop needs one free hand and cannot be worn." };
    }
    if (heldBy === null && hand !== null) {
      return { ok: false, error: "invalid_state", message: "A prop without a holder cannot occupy a hand." };
    }
    const existingState = current.state ?? {};
    const fixed = MOVED_FIXED_PLACES.find((entry) => entry.prop_id === cleanId);
    const homeXRaw = Number(existingState.home_x);
    const homeZRaw = Number(existingState.home_z);
    const homeX = Number.isFinite(homeXRaw) ? homeXRaw : fixed?.home_x ?? round3(next.x);
    const homeZ = Number.isFinite(homeZRaw) ? homeZRaw : fixed?.home_z ?? round3(next.z);
    const state = {
      x: round3(next.x),
      z: round3(next.z),
      held_by: heldBy,
      hand,
      worn_by: wornBy,
      home_x: homeX,
      home_z: homeZ,
    };
    const zoneId = this.zoneForPoint(state.x, state.z);
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare(
        "UPDATE world_props_state SET state_json = ?, zone_id = ?, updated_at = ?, updated_by = ? WHERE id = ?",
      ).run(JSON.stringify(state), zoneId, now, actor, cleanId);
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  /** Store the workbench prototypes on world_props_state. */
  setWorkbenchState(
    id: string,
    next: WorkbenchStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "workbench") {
      return { ok: false, error: "invalid_state", message: "Only a workbench stores prototypes." };
    }
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) {
      return { ok: false, error: "invalid_state", message: "The workbench needs finite coordinates." };
    }
    const partMap = new Map(WORKBENCH_PARTS.map((part) => [part.id, part]));
    const prototypes: WorkbenchPrototype[] = [];
    for (const entry of Array.isArray(next.prototypes) ? next.prototypes.slice(-WORKBENCH_PROTOTYPE_HISTORY_MAX) : []) {
      if (!entry || typeof entry !== "object") continue;
      const id = String(entry.id ?? "").trim().slice(0, 64);
      const outcome = entry.outcome === "success" || entry.outcome === "failed" ? entry.outcome : null;
      const outputLabel = String(entry.output_label ?? "").trim().slice(0, 80);
      const message = String(entry.message ?? "").trim().slice(0, 240);
      const createdAt = String(entry.created_at ?? "").trim().slice(0, 40);
      const createdBy = String(entry.created_by ?? "").trim().slice(0, 40) || "visitor";
      const code = entry.code === "WORKBENCH_NO_RECIPE" ? "WORKBENCH_NO_RECIPE" : entry.code === "OK" ? "OK" : null;
      const recipeId = entry.recipe_id === null || entry.recipe_id === undefined ? null : String(entry.recipe_id).trim().slice(0, 48) || null;
      const outputId = entry.output_id === null || entry.output_id === undefined ? null : String(entry.output_id).trim().slice(0, 48) || null;
      const parts: WorkbenchPart[] = [];
      for (const rawPart of Array.isArray(entry.parts) ? entry.parts.slice(0, 3) : []) {
        const partId = typeof rawPart === "string" ? rawPart : String((rawPart as { id?: unknown })?.id ?? "");
        const part = partMap.get(partId as WorkbenchPart["id"]);
        if (part && !parts.some((existing) => existing.id === part.id)) parts.push({ ...part });
      }
      if (!id || !outcome || !outputLabel || !message || !createdAt || !code || parts.length < 2) continue;
      prototypes.push({
        id,
        outcome,
        recipe_id: recipeId,
        output_id: outputId,
        output_label: outputLabel,
        parts,
        code,
        message,
        created_at: createdAt,
        created_by: createdBy,
      });
    }
    const state: WorkbenchStoredState = {
      x: round3(next.x),
      z: round3(next.z),
      prototypes,
    };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare(
        "UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?",
      ).run(JSON.stringify(state), now, actor, cleanId);
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  private cleanOptionalText(value: unknown, max: number): string | null {
    if (value === null || value === undefined) return null;
    const text = String(value).trim().slice(0, max);
    return text || null;
  }

  /** Store the nest prop with Alder's favorite item and obsession. */
  setNestState(
    id: string,
    next: NestStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "nest") return { ok: false, error: "invalid_state", message: "Only a nest stores the favorite." };
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) {
      return { ok: false, error: "invalid_state", message: "The nest needs finite coordinates." };
    }
    const rawFavorite = next.favorite;
    const favorite = rawFavorite
      ? {
          gift_id: String(rawFavorite.gift_id ?? "").trim().slice(0, 48),
          slug: String(rawFavorite.slug ?? "").trim().slice(0, 32),
          label: String(rawFavorite.label ?? "").trim().slice(0, 60),
          pick_count: Math.max(1, Math.min(999, Math.floor(Number(rawFavorite.pick_count) || 1))),
          line: String(rawFavorite.line ?? "").trim().slice(0, 160),
          obsession: String(rawFavorite.obsession ?? "").trim().slice(0, 200),
          chosen_at: String(rawFavorite.chosen_at ?? "").trim().slice(0, 40),
        }
      : null;
    const state: NestStoredState = { x: round3(next.x), z: round3(next.z), favorite };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare("UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        JSON.stringify(state),
        now,
        actor,
        cleanId,
      );
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  /** Store one nest gift's inspect/decision/favorite state. */
  setGiftState(
    id: string,
    next: GiftStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "gift") return { ok: false, error: "invalid_state", message: "Only a nest gift stores gift state." };
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const def = NEST_GIFTS.find((entry) => entry.id === cleanId);
    if (!def) return { ok: false, error: "invalid_state", message: "That gift is not on the nest whitelist." };
    const status = next.status === "approved" || next.status === "tossed" ? next.status : "waiting";
    if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) {
      return { ok: false, error: "invalid_state", message: "The gift needs finite coordinates." };
    }
    const state: GiftStoredState = {
      status,
      slug: def.slug,
      label: def.label,
      blurb: def.blurb,
      x: status === "approved" ? def.approved.x : round3(next.x),
      z: status === "approved" ? def.approved.z : round3(next.z),
      approved_x: def.approved.x,
      approved_z: def.approved.z,
      inspected: next.inspected === true,
      inspected_by: this.cleanOptionalText(next.inspected_by, 40),
      inspected_at: this.cleanOptionalText(next.inspected_at, 40),
      decided_by: this.cleanOptionalText(next.decided_by, 40),
      decided_at: this.cleanOptionalText(next.decided_at, 40),
      pick_count: Math.max(0, Math.min(999, Math.floor(Number(next.pick_count) || 0))),
      message: this.cleanOptionalText(next.message, 240),
    };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare("UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        JSON.stringify(state),
        now,
        actor,
        cleanId,
      );
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  /** Store one nest pot's intact/broken/cleaned state and shard count. */
  setPotState(
    id: string,
    next: PotStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "pot") return { ok: false, error: "invalid_state", message: "Only a nest pot stores pot state." };
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const def = [...NEST_POTS, ...YARD_POTS].find((entry) => entry.id === cleanId);
    if (!def) return { ok: false, error: "invalid_state", message: "That pot is not on the pot whitelist." };
    const status = next.status === "broken" || next.status === "cleaned" ? next.status : "intact";
    if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) {
      return { ok: false, error: "invalid_state", message: "The pot needs finite coordinates." };
    }
    const state: PotStoredState = {
      status,
      slug: def.slug,
      label: def.label,
      x: round3(next.x),
      z: round3(next.z),
      shard_count: status === "broken" ? Math.max(0, Math.min(5, Math.floor(Number(next.shard_count) || 0))) : 0,
      placed_by: this.cleanOptionalText(next.placed_by, 40),
      placed_at: this.cleanOptionalText(next.placed_at, 40),
      cleaned_by: this.cleanOptionalText(next.cleaned_by, 40),
      cleaned_at: this.cleanOptionalText(next.cleaned_at, 40),
      message: this.cleanOptionalText(next.message, 240),
      broken_by: this.cleanOptionalText(next.broken_by, 40),
      broken_at: this.cleanOptionalText(next.broken_at, 40),
      broken_action:
        next.broken_action === "push" || next.broken_action === "throw" || next.broken_action === "place"
          ? next.broken_action
          : null,
      broken_world_minute:
        typeof next.broken_world_minute === "number" && Number.isFinite(next.broken_world_minute)
          ? Math.floor(next.broken_world_minute)
          : null,
    };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare("UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        JSON.stringify(state),
        now,
        actor,
        cleanId,
      );
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  /** Store Alder's notebook notes and tracked prop positions on world_props_state. */
  setNotebookState(
    id: string,
    next: NotebookStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "notebook") return { ok: false, error: "invalid_state", message: "Only a notebook stores notes." };
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) {
      return { ok: false, error: "invalid_state", message: "The notebook needs finite coordinates." };
    }
    const notes: MovedNote[] = [];
    for (const entry of Array.isArray(next.notes) ? next.notes.slice(-60) : []) {
      if (!entry || typeof entry !== "object") continue;
      const kind = entry.kind === "moved" || entry.kind === "returned" ? entry.kind : null;
      const idValue = String(entry.id ?? "").trim().slice(0, 64);
      const propId = String(entry.prop_id ?? "").trim().slice(0, 48);
      const label = String(entry.label ?? "").trim().slice(0, 60);
      const text = String(entry.text ?? "").trim().slice(0, 240);
      const createdAt = String(entry.created_at ?? "").trim().slice(0, 40);
      const createdBy = String(entry.created_by ?? "").trim().slice(0, 40) || "visitor";
      const x = Number(entry.x);
      const z = Number(entry.z);
      const homeX = Number(entry.home_x);
      const homeZ = Number(entry.home_z);
      if (!idValue || !kind || !propId || !label || !text || !createdAt) continue;
      if (![x, z, homeX, homeZ].every(Number.isFinite)) continue;
      notes.push({
        id: idValue,
        kind,
        prop_id: propId,
        label,
        x: round3(x),
        z: round3(z),
        home_x: round3(homeX),
        home_z: round3(homeZ),
        text,
        created_at: createdAt,
        created_by: createdBy,
      });
    }
    const tracks: Record<string, NotebookTrack> = {};
    const rawTracks = next.tracks && typeof next.tracks === "object" ? next.tracks : {};
    for (const place of MOVED_FIXED_PLACES) {
      const entry = rawTracks[place.prop_id];
      if (!entry || typeof entry !== "object") continue;
      const x = Number(entry.x);
      const z = Number(entry.z);
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      const lastNotedMs = Number(entry.last_noted_ms);
      tracks[place.prop_id] = {
        x: round3(x),
        z: round3(z),
        displaced: entry.displaced === true,
        last_note_kind: entry.last_note_kind === "moved" || entry.last_note_kind === "returned" ? entry.last_note_kind : null,
        last_noted_at:
          entry.last_noted_at === null || entry.last_noted_at === undefined
            ? null
            : String(entry.last_noted_at).trim().slice(0, 40) || null,
        last_noted_ms: Number.isFinite(lastNotedMs) && lastNotedMs > 0 ? Math.floor(lastNotedMs) : 0,
        note_count: Math.max(0, Math.min(9999, Math.floor(Number(entry.note_count) || 0))),
        pending_kind: entry.pending_kind === "moved" || entry.pending_kind === "returned" ? entry.pending_kind : null,
      };
    }
    const state: NotebookStoredState = { x: round3(next.x), z: round3(next.z), notes, tracks };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare("UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        JSON.stringify(state),
        now,
        actor,
        cleanId,
      );
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  /** Store Alder's thirst/hunger state on world_props_state. */
  setCareState(
    id: string,
    next: CareStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "care") return { ok: false, error: "invalid_state", message: "Only a care prop stores thirst and hunger." };
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    if (!Number.isFinite(next.thirst) || !Number.isFinite(next.hunger)) {
      return { ok: false, error: "invalid_state", message: "Thirst and hunger need finite values." };
    }
    const state: CareStoredState = {
      thirst: round3(Math.min(1, Math.max(0, next.thirst))),
      hunger: round3(Math.min(1, Math.max(0, next.hunger))),
      last_tick_at: String(next.last_tick_at ?? "").trim().slice(0, 40) || this.nowIso(),
      last_drink_at: this.cleanOptionalText(next.last_drink_at, 40),
      last_eat_at: this.cleanOptionalText(next.last_eat_at, 40),
    };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare("UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        JSON.stringify(state),
        now,
        actor,
        cleanId,
      );
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  /** Store the feed trough's feed, capacity and pocket feed on world_props_state. */
  setTroughState(
    id: string,
    next: TroughStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "trough") return { ok: false, error: "invalid_state", message: "Only a trough stores feed." };
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const capacity = Math.max(1, Math.min(TROUGH_CAPACITY, Math.floor(Number(next.capacity) || TROUGH_CAPACITY)));
    if (![next.feed, next.pocket_feed].every(Number.isFinite)) {
      return { ok: false, error: "invalid_state", message: "Feed counts need finite values." };
    }
    const state: TroughStoredState = {
      feed: Math.max(0, Math.min(capacity, Math.floor(next.feed))),
      capacity,
      pocket_feed: Math.max(0, Math.min(99, Math.floor(next.pocket_feed))),
      last_filled_at: this.cleanOptionalText(next.last_filled_at, 40),
      last_emptied_at: this.cleanOptionalText(next.last_emptied_at, 40),
    };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare("UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        JSON.stringify(state),
        now,
        actor,
        cleanId,
      );
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  /** Store the letter board queue and per-visitor rate history on world_props_state. */
  setLetterBoardState(
    id: string,
    next: LetterBoardStoredState,
    opts: { actor: string; now?: string },
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.kind !== "letter_board") {
      return { ok: false, error: "invalid_state", message: "Only a letter board stores letters." };
    }
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) {
      return { ok: false, error: "invalid_state", message: "The board needs finite coordinates." };
    }
    const cleanPriority = (value: unknown): number => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.max(0, Math.min(2, Math.round(parsed))) : 0;
    };
    const letters: LetterBoardStoredState["letters"] = [];
    for (const entry of Array.isArray(next.letters) ? next.letters.slice(0, 40) : []) {
      if (!entry || typeof entry !== "object") continue;
      const letterId = String(entry.id ?? "").trim().slice(0, 64);
      const visitorId = String(entry.visitor_id ?? "").trim().slice(0, 40);
      const text = String(entry.text ?? "").trim().slice(0, LETTER_TEXT_MAX);
      const createdAt = String(entry.created_at ?? "").trim().slice(0, 40);
      if (!letterId || !visitorId || !text || !createdAt) continue;
      letters.push({ id: letterId, visitor_id: visitorId, text, created_at: createdAt, priority: cleanPriority(entry.priority) });
    }
    const readLetters: LetterBoardStoredReadLetter[] = [];
    for (const entry of Array.isArray(next.read_letters) ? next.read_letters.slice(-50) : []) {
      if (!entry || typeof entry !== "object") continue;
      const letterId = String(entry.id ?? "").trim().slice(0, 64);
      const visitorId = String(entry.visitor_id ?? "").trim().slice(0, 40);
      const text = String(entry.text ?? "").trim().slice(0, LETTER_TEXT_MAX);
      const createdAt = String(entry.created_at ?? "").trim().slice(0, 40);
      const readAt = String(entry.read_at ?? "").trim().slice(0, 40);
      const readBy = String(entry.read_by ?? "").trim().slice(0, 40) || "alder";
      if (!letterId || !visitorId || !text || !createdAt || !readAt) continue;
      readLetters.push({
        id: letterId,
        visitor_id: visitorId,
        text,
        created_at: createdAt,
        priority: cleanPriority(entry.priority),
        read_at: readAt,
        read_by: readBy,
      });
    }
    const recent: Record<string, number[]> = {};
    const rawRecent = next.recent && typeof next.recent === "object" ? next.recent : {};
    for (const [key, value] of Object.entries(rawRecent).slice(0, 500)) {
      const cleanKey = String(key).trim().toLowerCase().slice(0, 40);
      if (!cleanKey || !Array.isArray(value)) continue;
      const stamps = value
        .map((stamp) => Number(stamp))
        .filter((stamp) => Number.isFinite(stamp))
        .slice(-20);
      if (stamps.length > 0) recent[cleanKey] = stamps;
    }
    const state: LetterBoardStoredState = {
      x: round3(next.x),
      z: round3(next.z),
      letters,
      read_letters: readLetters,
      recent,
    };
    const now = opts.now ?? this.nowIso();
    const actor = String(opts.actor ?? "visitor").trim().slice(0, 40) || "visitor";
    try {
      db.prepare(
        "UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?",
      ).run(JSON.stringify(state), now, actor, cleanId);
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }

  private mapRow(row: Row): WorldPropRecord {
    let state: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(str(row.state_json, "{}")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) state = parsed as Record<string, unknown>;
    } catch {
      state = {};
    }
    const zoneId = row.zone_id === null || row.zone_id === undefined ? null : str(row.zone_id);
    return {
      id: str(row.id),
      kind: str(row.kind, "door") as WorldPropKind,
      zone_id: zoneId,
      building_id: row.building_id === null || row.building_id === undefined ? null : str(row.building_id),
      location_id: row.location_id === null || row.location_id === undefined ? null : str(row.location_id),
      label: str(row.label),
      state,
      locked: this.zoneLocked(zoneId),
      updated_at: str(row.updated_at),
      updated_by: str(row.updated_by, "seed"),
    };
  }

  list(): WorldPropRecord[] {
    const db = this.db();
    if (!db) return [];
    try {
      return asRows(db.prepare("SELECT * FROM world_props_state ORDER BY kind ASC, id ASC").all()).map((row) =>
        this.mapRow(row),
      );
    } catch {
      return [];
    }
  }

  get(id: string): WorldPropRecord | null {
    const db = this.db();
    if (!db) return null;
    try {
      const row = asRow(db.prepare("SELECT * FROM world_props_state WHERE id = ?").get(id));
      return row ? this.mapRow(row) : null;
    } catch {
      return null;
    }
  }

  private normalizeState(
    kind: WorldPropKind,
    current: Record<string, unknown>,
    patch: WorldPropPatch,
  ): { ok: true; state: Record<string, unknown> } | { ok: false; message: string } {
    const keys = Object.keys(patch).filter((key) => key !== "visitor_id");
    if (keys.length === 0) return { ok: false, message: "At least one state field is required." };
    const next: Record<string, unknown> = { ...current };
    const allowed: Record<WorldPropKind, string[]> = {
      door: ["open"],
      cabinet: ["open", "stored_items"],
      shard: ["count"],
      water: ["level"],
      storage: ["items"],
      item: [],
      hat: [],
      letter_board: [],
      workbench: [],
      nest: [],
      gift: [],
      pot: [],
      notebook: [],
      care: [],
      trough: [],
    };
    for (const key of keys) {
      if (!allowed[kind].includes(key)) {
        return { ok: false, message: `Field ${key} cannot be changed on a ${kind} prop.` };
      }
    }
    if ("open" in patch) {
      if (typeof patch.open !== "boolean") return { ok: false, message: "open must be a boolean." };
      next.open = patch.open;
    }
    if ("stored_items" in patch) {
      const items = cleanItems(patch.stored_items);
      if (!items) return { ok: false, message: "stored_items must be a list of item slugs and quantities." };
      next.stored_items = items;
    }
    if ("items" in patch) {
      const items = cleanItems(patch.items);
      if (!items) return { ok: false, message: "items must be a list of item slugs and quantities." };
      next.items = items;
    }
    if ("count" in patch) {
      const count = Number(patch.count);
      if (!Number.isInteger(count) || count < 0 || count > 500) {
        return { ok: false, message: "count must be a whole number between 0 and 500." };
      }
      next.count = count;
    }
    if ("level" in patch) {
      const level = Number(patch.level);
      if (!Number.isFinite(level) || level < 0 || level > 1) {
        return { ok: false, message: "level must be between 0 and 1." };
      }
      next.level = round3(level);
    }
    return { ok: true, state: next };
  }

  update(
    id: string,
    patch: WorldPropPatch,
    opts: { actor?: string; now?: string } = {},
  ): WorldPropUpdateResult {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "World prop state is not available." };
    const cleanId = String(id ?? "").trim();
    const current = this.get(cleanId);
    if (!current) return { ok: false, error: "not_found", message: "Unknown world prop." };
    if (current.locked) return { ok: false, error: "locked_zone", message: "That place is still closed." };
    const normalized = this.normalizeState(current.kind, current.state, patch);
    if (!normalized.ok) return { ok: false, error: "invalid_state", message: normalized.message };
    const now = opts.now ?? this.nowIso();
    const actor =
      String(opts.actor ?? patch.visitor_id ?? "visitor")
        .trim()
        .slice(0, 40) || "visitor";
    try {
      db.prepare("UPDATE world_props_state SET state_json = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(
        JSON.stringify(normalized.state),
        now,
        actor,
        cleanId,
      );
      const updated = this.get(cleanId);
      if (!updated) return { ok: false, error: "unavailable", message: "World prop state could not be read." };
      return { ok: true, prop: updated };
    } catch {
      return { ok: false, error: "unavailable", message: "World prop state could not be stored." };
    }
  }
}
