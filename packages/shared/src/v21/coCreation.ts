import type { ApiEnvelope } from "../types.js";
import type { WantRecord } from "./rest.js";
import type { WantRequestKind, WantRequestType } from "./decisions.js";

/** Co-creation: Bounty Board cards, request forms and display-station space. */

export interface WantKindMeta {
  label: string;
  form_label: string;
  icon: string;
  color: string;
  hint: string;
}

export const WANT_KIND_META: Record<WantRequestKind, WantKindMeta> = {
  photo: {
    label: "Photograph",
    form_label: "Photograph request",
    icon: "camera",
    color: "#38BDF8",
    hint: "A thing you want the Maker to photograph.",
  },
  make: {
    label: "Make",
    form_label: "Make request",
    icon: "hammer",
    color: "#FFB84C",
    hint: "A thing you want the Maker to build or make.",
  },
  draw: {
    label: "Draw",
    form_label: "Drawing request",
    icon: "brush",
    color: "#A78BFA",
    hint: "A thing you want the Maker to draw.",
  },
  something_else: {
    label: "Something else",
    form_label: "Open request",
    icon: "spark",
    color: "#C1762F",
    hint: "Any other wish that does not fit the other forms.",
  },
};

export const WANT_CHANNEL_LABELS: Record<"bounty_board" | "offering_altar" | "phone_booth", string> = {
  bounty_board: "Bounty board",
  offering_altar: "Offering altar",
  phone_booth: "Phone booth",
};

export const WANT_TYPE_LABELS: Record<WantRequestType, string> = {
  photo: "Photograph",
  make: "Make",
  draw: "Draw",
  something_else: "Something else",
  tool: "Tool",
  building: "Building",
  api_ingredient: "API ingredient",
  trellis_prop: "TRELLIS prop",
};

/** Map new kinds and legacy types to the four forms used by the board and wants page. */
export function wantKindOf(type: WantRequestType): WantRequestKind {
  if (type === "photo" || type === "make" || type === "draw" || type === "something_else") return type;
  if (type === "tool" || type === "building" || type === "trellis_prop") return "make";
  return "something_else";
}

export interface BountyBoardCard extends WantRecord {
  kind: WantRequestKind;
  kind_label: string;
  form_label: string;
  icon: string;
  color: string;
  position_on_board: number;
}

export interface BountyBoardPayload {
  board: {
    id: "bounty_board";
    name: string;
    location_id: string;
    prop_style: string;
    position: { x: number; y: number; z: number };
    capacity: number;
    occupied: number;
    cards: BountyBoardCard[];
  };
}

/** Ledger shared by the Maker desk (/wants) and the Bounty Board endpoint. */
export interface WantsBoardMeta {
  last_request_cycle: number;
  cooldown_cycles: number;
  max_open_requests: number;
  pending_count: number;
  open_slots: number;
  can_submit: boolean;
}

export interface BountyBoardResponse extends ApiEnvelope, BountyBoardPayload {
  /** Every request as a board card, not cut off by the board capacity. */
  requests: BountyBoardCard[];
  /** Same ledger numbers as GET /api/v1/wants, from the same snapshot. */
  meta: WantsBoardMeta;
}

export interface StationSpaceConfig {
  label: string;
  capacity: number;
  cols: number;
  rows: number;
}

export interface WorldGridConfig {
  origin: { x: number; z: number };
  cell_size: number;
  base_cols: number;
  base_rows: number;
  expand_cols: number;
  expand_rows: number;
  expand_bounds: number;
  max_expansions: number;
}

export interface BountyBoardConfig {
  location_id: string;
  capacity: number;
}

export interface WorldSpaceConfig {
  version: number;
  stations: Record<string, StationSpaceConfig>;
  world_grid: WorldGridConfig;
  bounty_board: BountyBoardConfig;
}

export interface StationSpaceInfo {
  id: string;
  label: string;
  capacity: number;
  used: number;
  free: number;
  cols: number;
  rows: number;
}

export interface WorldSpaceState {
  stations: {
    roost_shelf: StationSpaceInfo;
    atelier_bench: StationSpaceInfo;
    world_placed: StationSpaceInfo;
  };
  world_grid: {
    origin: { x: number; z: number };
    cell_size: number;
    cols: number;
    rows: number;
    capacity: number;
    used: number;
    expansions: number;
    max_expansions: number;
    next_origin: { x: number; z: number };
  };
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    width: number;
    depth: number;
    previous_width: number;
    previous_depth: number;
  };
  expanded: boolean;
}

export interface WorldSpaceResponse extends ApiEnvelope {
  space: WorldSpaceState;
}
