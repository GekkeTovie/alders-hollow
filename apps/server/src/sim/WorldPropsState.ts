import fs from "node:fs";
import path from "node:path";
import type { WorldPropKind, WorldPropPatch, WorldPropRecord, WorldPropStoredItem } from "@alders-hollow/shared";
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
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS world_props_state (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL CHECK (kind IN ('door','cabinet','shard','water','storage')),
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
      `);
    } catch {
      // schema fallback; table creation is best effort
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
