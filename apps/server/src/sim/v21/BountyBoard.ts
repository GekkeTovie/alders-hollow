import {
  WANT_KIND_META,
  wantKindOf,
  type BountyBoardCard,
  type BountyBoardPayload,
  type WantRecord,
} from "@alders-hollow/shared";
import type { AppConfig } from "../../config";

/** Mirror the SQLite Maker requests onto the in-world Bounty Board prop. */
export function buildBountyBoardPayload(config: AppConfig, requests: WantRecord[]): BountyBoardPayload {
  const boardCfg = config.worldSpace.bounty_board;
  const loc =
    config.town.locations.find((location) => location.id === boardCfg.location_id) ??
    config.town.locations.find((location) => location.id === "bounty_board");
  const capacity = Math.max(1, Math.floor(boardCfg.capacity));
  const sorted = [...requests]
    .sort((a, b) => {
      const rank = (r: WantRecord): number => (r.status === "pending" ? 0 : 1);
      return rank(a) - rank(b) || b.id - a.id;
    })
    .slice(0, capacity)
    .reverse();
  const cards: BountyBoardCard[] = sorted.map((request, index) => {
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
  });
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
