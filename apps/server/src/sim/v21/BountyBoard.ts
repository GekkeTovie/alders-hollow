import {
  WANT_KIND_META,
  wantKindOf,
  type BountyBoardCard,
  type BountyBoardPayload,
  type WantRecord,
  type WantsBoardMeta,
} from "@alders-hollow/shared";
import type { AppConfig } from "../../config";

function toBoardCard(request: WantRecord, index: number): BountyBoardCard {
  const kind = wantKindOf(request.request_type);
  const meta = WANT_KIND_META[kind];
  return {
    ...request,
    kind,
    kind_label: meta.label,
    form_label: meta.form_label,
    icon: meta.icon,
    color: meta.color,
    position_on_board: index,
  };
}

/** Pending requests first, then newest first: the order the board draws from. */
function sortForBoard(requests: WantRecord[]): WantRecord[] {
  return [...requests].sort((a, b) => {
    const rank = (r: WantRecord): number => (r.status === "pending" ? 0 : 1);
    return rank(a) - rank(b) || b.id - a.id;
  });
}

/** Every request as a board card, without the board capacity cut. Shared with /wants. */
export function buildBountyBoardCards(requests: WantRecord[]): BountyBoardCard[] {
  return sortForBoard(requests).map((request, index) => toBoardCard(request, index));
}

/** Mirror the SQLite Maker requests onto the in-world Bounty Board prop. */
export function buildBountyBoardPayload(config: AppConfig, requests: WantRecord[]): BountyBoardPayload {
  const boardCfg = config.worldSpace.bounty_board;
  const loc =
    config.town.locations.find((location) => location.id === boardCfg.location_id) ??
    config.town.locations.find((location) => location.id === "bounty_board");
  const capacity = Math.max(1, Math.floor(boardCfg.capacity));
  const cards: BountyBoardCard[] = sortForBoard(requests)
    .slice(0, capacity)
    .reverse()
    .map((request, index) => toBoardCard(request, index));
  return {
    board: {
      id: "bounty_board",
      name: loc?.name_nl ?? "Bounty Board",
      location_id: loc?.id ?? "bounty_board",
      prop_style: loc?.prop_style ?? "bounty_board_with_pinned_cards",
      position: loc ? { x: loc.position.x, y: loc.position.y, z: loc.position.z } : { x: -14, y: 0, z: 8 },
      capacity,
      occupied: cards.length,
      cards,
    },
  };
}

/** Ledger numbers shared by /api/v1/wants and /api/v1/bounty-board. */
export function buildWantsBoardMeta(
  config: AppConfig,
  requests: WantRecord[],
  worldDay: number,
  lastRequestCycle: number,
): WantsBoardMeta {
  const requestExt = config.character as unknown as {
    maker_protocol?: { cooldown_cycles?: number; max_open_requests?: number };
  };
  const cooldown = Math.max(0, Math.floor(requestExt.maker_protocol?.cooldown_cycles ?? 5));
  const maxOpen = Math.max(1, Math.floor(requestExt.maker_protocol?.max_open_requests ?? 2));
  const pending = requests.filter((r) => r.status === "pending").length;
  const openSlots = Math.max(0, maxOpen - pending);
  const canSubmit = openSlots > 0 && (lastRequestCycle === 0 || worldDay - lastRequestCycle >= cooldown);
  return {
    last_request_cycle: lastRequestCycle,
    cooldown_cycles: cooldown,
    max_open_requests: maxOpen,
    pending_count: pending,
    open_slots: openSlots,
    can_submit: canSubmit,
  };
}
