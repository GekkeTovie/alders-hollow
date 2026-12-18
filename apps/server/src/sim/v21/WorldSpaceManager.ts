import type { StationSpaceInfo, WorldSpaceConfig, WorldSpaceState, TownBounds } from "@alders-hollow/shared";
import type { WorldStore } from "../../contracts";
import { asRow, asRows, num, rawDb, type SqlDb } from "./db";

export type DisplaySlot = "roost_shelf" | "atelier_bench" | "world_placed";

export interface PlacementAllocation {
  ok: boolean;
  slot: DisplaySlot;
  position: { x: number; y: number; z: number } | null;
  cell: { col: number; row: number } | null;
  expanded: boolean;
  expansions: number;
  reason?: "unknown_slot" | "station_full" | "world_full";
}

const EXPANSIONS_KV_KEY = "world_space_expansions";

function parsePos(raw: unknown): { x: number; z: number } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as { x?: unknown; z?: unknown };
    const x = Number(parsed.x);
    const z = Number(parsed.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    return { x, z };
  } catch {
    return null;
  }
}

/**
 * Manages display-station capacity and world-ground footprint packing.
 * Each station holds well above five items; the world grid adds rows (and
 * grows the town bounds) when the display ground is really full.
 */
export class WorldSpaceManager {
  private readonly db: SqlDb | null;
  private readonly baseBounds: TownBounds | null;
  private expansionsCache: number | null = null;

  constructor(
    private readonly config: WorldSpaceConfig,
    private readonly store: WorldStore,
    private readonly bounds: TownBounds | null = null,
  ) {
    this.db = rawDb(store);
    this.baseBounds = bounds ? { ...bounds } : null;
  }

  get expansions(): number {
    if (this.expansionsCache !== null) return this.expansionsCache;
    let value = 0;
    try {
      const raw = this.store.getKv(EXPANSIONS_KV_KEY);
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) value = Math.floor(parsed);
    } catch {
      value = 0;
    }
    const max = Math.max(0, Math.floor(this.config.world_grid.max_expansions));
    value = Math.min(max, Math.max(0, value));
    this.expansionsCache = value;
    return value;
  }

  private setExpansions(value: number): void {
    const max = Math.max(0, Math.floor(this.config.world_grid.max_expansions));
    const next = Math.min(max, Math.max(0, Math.floor(value)));
    this.expansionsCache = next;
    try {
      this.store.setKv(EXPANSIONS_KV_KEY, String(next));
    } catch {
      // persistence is best effort; the live allocation still expands
    }
  }

  private gridDims(expansions = this.expansions): { cols: number; rows: number; capacity: number } {
    const grid = this.config.world_grid;
    const cols = Math.max(1, Math.floor(grid.base_cols + expansions * grid.expand_cols));
    const rows = Math.max(1, Math.floor(grid.base_rows + expansions * grid.expand_rows));
    return { cols, rows, capacity: cols * rows };
  }

  stationUsage(slot: string): number {
    if (!this.db) return 0;
    const row = asRow(
      this.db
        .prepare("SELECT COALESCE(SUM(quantity), 0) AS total FROM inventory_items WHERE quantity > 0 AND storage_slot = ?")
        .get(slot),
    );
    return Math.max(0, Math.floor(num(row?.total, 0)));
  }

  private occupiedCells(cols: number, rows: number): Set<string> {
    const occupied = new Set<string>();
    if (!this.db) return occupied;
    const grid = this.config.world_grid;
    const rowsList = asRows(
      this.db
        .prepare("SELECT placed_pos_json FROM inventory_items WHERE quantity > 0 AND storage_slot = 'world_placed'")
        .all(),
    );
    for (const row of rowsList) {
      const pos = parsePos(row.placed_pos_json);
      if (!pos) continue;
      const col = Math.round((pos.x - grid.origin.x) / Math.max(0.1, grid.cell_size));
      const r = Math.round((pos.z - grid.origin.z) / Math.max(0.1, grid.cell_size));
      if (col >= 0 && col < cols && r >= 0 && r < rows) occupied.add(`${col}:${r}`);
    }
    return occupied;
  }

  private findFreeCell(cols: number, rows: number): { col: number; row: number } | null {
    const occupied = this.occupiedCells(cols, rows);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!occupied.has(`${c}:${r}`)) return { col: c, row: r };
      }
    }
    return null;
  }

  /** True when this station has room now, or the world ground can still expand. */
  canPlace(slot: string): boolean {
    const station = this.config.stations[slot];
    if (!station) return false;
    if (slot !== "world_placed") return this.stationUsage(slot) < Math.max(1, station.capacity);
    const maxExpansions = Math.max(0, Math.floor(this.config.world_grid.max_expansions));
    const dims = this.gridDims();
    if (this.stationUsage(slot) < dims.capacity) {
      if (this.findFreeCell(dims.cols, dims.rows) !== null) return true;
    }
    if (this.expansions >= maxExpansions) return false;
    const grown = this.gridDims(this.expansions + 1);
    return this.findFreeCell(grown.cols, grown.rows) !== null;
  }

  /**
   * Reserve the next display spot. For world_placed this packs cells in the
   * grid and expands rows (plus town bounds) when the current grid is full.
   */
  allocatePlacement(slot: string): PlacementAllocation {
    const station = this.config.stations[slot];
    if (!station) {
      return {
        ok: false,
        slot: slot as DisplaySlot,
        position: null,
        cell: null,
        expanded: false,
        expansions: this.expansions,
        reason: "unknown_slot",
      };
    }
    const used = this.stationUsage(slot);
    if (slot !== "world_placed") {
      if (used >= Math.max(1, station.capacity)) {
        return {
          ok: false,
          slot: slot as DisplaySlot,
          position: null,
          cell: null,
          expanded: false,
          expansions: this.expansions,
          reason: "station_full",
        };
      }
      return {
        ok: true,
        slot: slot as DisplaySlot,
        position: null,
        cell: null,
        expanded: false,
        expansions: this.expansions,
      };
    }

    const grid = this.config.world_grid;
    const maxExpansions = Math.max(0, Math.floor(grid.max_expansions));
    let expansions = this.expansions;
    let expanded = false;
    let dims = this.gridDims(expansions);
    let cell = this.findFreeCell(dims.cols, dims.rows);
    while (!cell || used >= dims.capacity) {
      if (expansions >= maxExpansions) {
        return {
          ok: false,
          slot: "world_placed",
          position: null,
          cell: null,
          expanded,
          expansions,
          reason: "world_full",
        };
      }
      expansions += 1;
      expanded = true;
      dims = this.gridDims(expansions);
      cell = this.findFreeCell(dims.cols, dims.rows);
    }
    if (expanded) {
      this.setExpansions(expansions);
      this.growBounds(expansions);
    }
    const position = {
      x: Math.round((grid.origin.x + cell.col * grid.cell_size) * 100) / 100,
      y: 0,
      z: Math.round((grid.origin.z + cell.row * grid.cell_size) * 100) / 100,
    };
    return { ok: true, slot: "world_placed", position, cell, expanded, expansions };
  }

  private growBounds(expansions: number): void {
    if (!this.bounds || !this.baseBounds) return;
    const grow = Math.max(0, Math.floor(expansions * this.config.world_grid.expand_bounds));
    const base = this.baseBounds;
    this.bounds.width = base.width + grow;
    this.bounds.depth = base.depth + grow;
    this.bounds.previous_width = base.width;
    this.bounds.previous_depth = base.depth;
    this.bounds.maxX = Math.round((base.minX + base.width + grow) * 100) / 100;
    this.bounds.maxZ = Math.round((base.minZ + base.depth + grow) * 100) / 100;
  }

  stationInfo(slot: DisplaySlot): StationSpaceInfo {
    const station = this.config.stations[slot];
    const used = this.stationUsage(slot);
    const dims = slot === "world_placed" ? this.gridDims() : null;
    const capacity = dims ? dims.capacity : Math.max(1, station?.capacity ?? 0);
    return {
      id: slot,
      label: station?.label ?? slot,
      capacity,
      used: Math.min(used, capacity),
      free: Math.max(0, capacity - used),
      cols: dims?.cols ?? Math.max(1, station?.cols ?? 1),
      rows: dims?.rows ?? Math.max(1, station?.rows ?? 1),
    };
  }

  getState(): WorldSpaceState {
    const grid = this.config.world_grid;
    const expansions = this.expansions;
    const dims = this.gridDims(expansions);
    const usedWorld = this.stationUsage("world_placed");
    const grow = Math.max(0, Math.floor(expansions * grid.expand_bounds));
    const base = this.baseBounds;
    const baseWidth = base?.width ?? 0;
    const baseDepth = base?.depth ?? 0;
    const width = baseWidth + grow;
    const depth = baseDepth + grow;
    const minX = base?.minX ?? grid.origin.x;
    const minZ = base?.minZ ?? grid.origin.z;
    const nextCell = this.findFreeCell(dims.cols, dims.rows);
    const nextPosition = nextCell
      ? {
          x: Math.round((grid.origin.x + nextCell.col * grid.cell_size) * 100) / 100,
          z: Math.round((grid.origin.z + nextCell.row * grid.cell_size) * 100) / 100,
        }
      : {
          x: Math.round((grid.origin.x + grid.cell_size) * 100) / 100,
          z: Math.round((grid.origin.z + dims.rows * grid.cell_size) * 100) / 100,
        };
    return {
      stations: {
        roost_shelf: this.stationInfo("roost_shelf"),
        atelier_bench: this.stationInfo("atelier_bench"),
        world_placed: this.stationInfo("world_placed"),
      },
      world_grid: {
        origin: { ...grid.origin },
        cell_size: grid.cell_size,
        cols: dims.cols,
        rows: dims.rows,
        capacity: dims.capacity,
        used: Math.min(usedWorld, dims.capacity),
        expansions,
        max_expansions: Math.max(0, Math.floor(grid.max_expansions)),
        next_origin: nextPosition,
      },
      bounds: {
        minX,
        maxX: Math.round((minX + width) * 100) / 100,
        minZ,
        maxZ: Math.round((minZ + depth) * 100) / 100,
        width,
        depth,
        previous_width: baseWidth,
        previous_depth: baseDepth,
      },
      expanded: expansions > 0,
    };
  }
}

/** Stateless read helper for API routes and tests. */
export function readWorldSpaceState(
  config: WorldSpaceConfig,
  store: WorldStore,
  bounds: TownBounds | null = null,
): WorldSpaceState {
  return new WorldSpaceManager(config, store, bounds).getState();
}
