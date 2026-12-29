import { describe, expect, it } from "vitest";
import type { ResidentWantsResponse, WorldPropRecord } from "@alders-hollow/shared";
import {
  buildPropMarkers,
  buildZoneOverlays,
  describePropState,
  propKindLabel,
  type LayoutLite,
} from "../src/lib/mapAtlas";
import { buildResidentWantsView, needPercent, sortResidentWants } from "../src/lib/residentWantsView";
import { bountyRewardEmbers, formatBountyReward } from "../src/lib/bountyBoard";

const BOUNDS = { minX: -100, maxX: 100, minZ: -70, maxZ: 75 };

const layout: LayoutLite = {
  bounds: BOUNDS,
  locations: [
    { id: "pond", name_nl: "The Pond", position: { x: -13.5, z: 39.25 }, zone: "hearth_ring" },
    { id: "archive", name_nl: "The Ruins", position: { x: 25, z: 25 }, zone: "sunken_orchard" },
  ],
  zones: [
    { id: "hearth_ring", name_nl: "The Hearth Ring", unlocked: true, center: { x: 0, z: 2.5 }, radius: 65 },
    { id: "sunken_orchard", name_nl: "The Sunken Orchard", unlocked: false, center: { x: -80, z: -50 }, radius: 22.5 },
  ],
};

const props: WorldPropRecord[] = [
  {
    id: "pond_water",
    kind: "water",
    zone_id: "hearth_ring",
    building_id: null,
    location_id: "pond",
    label: "Pond water",
    state: { level: 0.5 },
    locked: false,
    updated_at: "2026-12-28T10:00:00.000Z",
    updated_by: "alder",
  },
  {
    id: "archive_cabinet",
    kind: "cabinet",
    zone_id: "sunken_orchard",
    building_id: "archive",
    location_id: "archive",
    label: "Archive cabinet",
    state: { open: true, stored_items: [{ slug: "glass_shard", quantity: 2 }] },
    locked: true,
    updated_at: "2026-12-28T10:00:00.000Z",
    updated_by: "seed",
  },
];

describe("golf 2 — map props and zone overlays", () => {
  it("describes real world_props_state values without inventing state", () => {
    expect(propKindLabel("water")).toBe("Pond water");
    expect(describePropState(props[0]!)).toBe("50% water");
    expect(describePropState(props[1]!)).toBe("Open · 1 entry · 2 items");
    expect(describePropState({ kind: "shard", state: { count: 7 } })).toBe("7 shards");
    expect(describePropState({ kind: "door", state: { open: false } })).toBe("Closed");
  });

  it("projects live props at their real place and keeps locked zone state", () => {
    const markers = buildPropMarkers(layout, [], props);
    expect(markers).toHaveLength(2);
    const water = markers.find((marker) => marker.id === "pond_water")!;
    expect(water.left).toBeCloseTo(43.25, 1);
    expect(water.detail).toBe("50% water");
    expect(water.zoneName).toBe("The Hearth Ring");
    expect(water.locked).toBe(false);
    const cabinet = markers.find((marker) => marker.id === "archive_cabinet")!;
    expect(cabinet.left).toBeCloseTo(62.5, 1);
    expect(cabinet.locked).toBe(true);
    expect(cabinet.zoneName).toBe("The Sunken Orchard");
    expect(cabinet.detail).toContain("Open");
  });

  it("builds zone overlays with unlocked and locked flags", () => {
    const zones = buildZoneOverlays(layout);
    expect(zones).toHaveLength(2);
    const hearth = zones.find((zone) => zone.id === "hearth_ring")!;
    expect(hearth.unlocked).toBe(true);
    expect(hearth.width).toBeGreaterThan(50);
    const orchard = zones.find((zone) => zone.id === "sunken_orchard")!;
    expect(orchard.unlocked).toBe(false);
    expect(orchard.left).toBeCloseTo(10, 1);
    expect(orchard.top).toBeCloseTo(13.8, 1);
    expect(buildZoneOverlays({ bounds: BOUNDS, locations: [] })).toEqual([]);
  });

  it("describes and positions golf 3 movable props from world_props_state", () => {
    expect(propKindLabel("item")).toBe("Movable item");
    expect(propKindLabel("hat")).toBe("Hat");
    expect(propKindLabel("letter_board")).toBe("Letter board");
    expect(describePropState({ kind: "letter_board", state: { letters: [{ id: "a" }, { id: "b" }] } })).toBe("2 letters");
    expect(propKindLabel("workbench")).toBe("Workbench");
    expect(describePropState({ kind: "workbench", state: { prototypes: [{ id: "p1" }, { id: "p2" }] } })).toBe(
      "2 prototypes",
    );
    expect(describePropState({ kind: "hat", state: { x: 4.5, z: -31, held_by: null, hand: null, worn_by: "alder" } })).toBe(
      "worn by Alder · 4.5, -31.0",
    );
    expect(describePropState({ kind: "item", state: { x: 1, z: 2, held_by: "Rook", hand: "left" } })).toBe(
      "carried by Rook (left hand) · 1.0, 2.0",
    );
    const hat: WorldPropRecord = {
      id: "hat:spare",
      kind: "hat",
      zone_id: "hearth_ring",
      building_id: null,
      location_id: "roost",
      label: "Spare brimmed hat",
      state: { x: 4.5, z: -31, held_by: null, hand: null, worn_by: null },
      locked: false,
      updated_at: "2026-12-29T10:00:00.000Z",
      updated_by: "seed",
    };
    const markers = buildPropMarkers(layout, [], [hat]);
    expect(markers).toHaveLength(1);
    expect(markers[0]!.kindLabel).toBe("Hat");
    expect(markers[0]!.left).toBeCloseTo(52.25, 1);
    expect(markers[0]!.detail).toBe("4.5, -31.0");
  });
});

describe("golf 2 — resident wants view and bounty reward formatting", () => {
  const baseWant = {
    resident_id: "tik",
    resident_name: "Tik",
    kind: "companion" as const,
    need_key: "curiosity" as const,
    zone_id: "hearth_ring",
    location_id: "pond",
    action_id: "observe_ripples",
    plan: [
      {
        index: 0,
        action_id: "observe_ripples",
        location_id: "pond",
        label: "Observe ripples",
        duration_sec: 24,
        need_deltas: { curiosity: 0.18 },
      },
    ],
    progress_sec: 0,
    current_step: 0,
    created_day: 2,
    created_at: "2026-12-28T10:00:00.000Z",
    updated_at: "2026-12-28T10:00:00.000Z",
    resolved_at: null,
    reason: "",
    reaction: "",
    speech: "",
  };
  const data: ResidentWantsResponse = {
    v: 1,
    at: "2026-12-28T10:00:00.000Z",
    residents: [
      { id: "alder", name: "Alder", kind: "alder", role: "Keeper", needs: { rest: 0.8 }, active_want_id: 2, last_reaction: "" },
      { id: "tik", name: "Tik", kind: "companion", role: "Companion", needs: { curiosity: 0.5 }, active_want_id: 1, last_reaction: "Done." },
    ],
    wants: [
      { ...baseWant, id: 1, title: "Watch ripples", status: "active" },
      { ...baseWant, id: 2, resident_id: "alder", resident_name: "Alder", kind: "alder", title: "Quiet plan", status: "fulfilled", reaction: "Steadier." },
      { ...baseWant, id: 3, title: "Locked plan", status: "blocked", reason: "zone_locked" },
    ],
    active_count: 1,
    fulfilled_count: 1,
  };

  it("sorts active plans first and maps active wants to each resident", () => {
    const view = buildResidentWantsView(data)!;
    expect(view.activeCount).toBe(1);
    expect(view.fulfilledCount).toBe(1);
    expect(view.recent.map((want) => want.id)).toEqual([1, 3, 2]);
    const alder = view.cards.find((card) => card.resident.id === "alder")!;
    expect(alder.activeWant?.id).toBe(2);
    const tik = view.cards.find((card) => card.resident.id === "tik")!;
    expect(tik.activeWant?.id).toBe(1);
    expect(sortResidentWants(data.wants).map((want) => want.id)).toEqual([1, 3, 2]);
    expect(needPercent(0.556)).toBe(56);
    expect(needPercent(undefined)).toBeNull();
    expect(buildResidentWantsView(null)).toBeNull();
  });

  it("formats bounty rewards and falls back safely for legacy rows", () => {
    expect(bountyRewardEmbers({ reward_embers: 18 })).toBe(18);
    expect(bountyRewardEmbers({})).toBe(0);
    expect(formatBountyReward({ reward_embers: 24 })).toBe("24 Embers");
    expect(formatBountyReward({})).toBe("No Ember reward");
  });
});
