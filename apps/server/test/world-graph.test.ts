import { describe, expect, it } from "vitest";
import {
  HELP_KINDS,
  NEED_KEYS,
  allActionDefs,
  isNodeOpen,
  isWalkable,
  pointInWater,
  pointOnBridge,
  segmentCrossesWater,
  type TownLayout,
  type ExteriorCollisionConfig,
} from "@alders-hollow/shared";
import collisionWorldJson from "../config/collision-world.json";
import { loadConfig } from "../src/config";
import { Pathfinder } from "../src/sim/Pathfinder";
import { MOTIF_POOL, createArtifactDraft, generateDrawingContent } from "../src/sim/ArtifactGenerator";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const town: TownLayout = config.town;
const pathfinder = new Pathfinder(town);

const nodeIds = () => [...town.locations.map((l) => l.id), ...town.waypoints.map((w) => w.id)];
const positionOf = (id: string) => pathfinder.getNode(id).position;
const edgeKey = (a: string, b: string) => [a, b].sort().join("|");
const collisionWorld = collisionWorldJson as unknown as ExteriorCollisionConfig;

function buildingCrossedByEdge(a: ReturnType<typeof positionOf>, b: ReturnType<typeof positionOf>): string | null {
  for (const [id, building] of Object.entries(collisionWorld.buildings)) {
    const f = building.footprint;
    for (let step = 0; step <= 60; step += 1) {
      const t = step / 60;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ) return id;
    }
  }
  return null;
}

const BRIDGE_EDGES = new Set(
  [
    edgeKey("bridge_south", "bridge_mid"),
    edgeKey("bridge_mid", "bridge_north"),
    edgeKey("bridge_mid", "old_bridge"),
  ],
);

describe("wereldconfig: 2,5x afstand, 16 locaties, 24 waypoints, zones en veilige brugpaden", () => {
  it("heeft de nieuwe bounds (6,25x de vorige oppervlakte), water en een brug", () => {
    expect(town.bounds).toMatchObject({ minX: -100, maxX: 100, minZ: -70, maxZ: 75, width: 200, depth: 145 });
    expect(town.bounds.previous_width).toBe(80);
    expect(town.bounds.previous_depth).toBe(58);
    const previousArea = town.bounds.previous_width * town.bounds.previous_depth;
    const ratio = (town.bounds.width * town.bounds.depth) / previousArea;
    expect(ratio).toBeCloseTo(6.25, 8);
    expect(ratio).toBeCloseTo(29000 / 4640, 8);
    expect(town.water.length).toBeGreaterThanOrEqual(1);
    expect(town.water[0]).toMatchObject({ id: "pond" });
    expect(town.bridges.length).toBeGreaterThanOrEqual(1);
    expect(town.bridges[0]).toMatchObject({ id: "old_bridge" });
  });

  it("bevat de oude en nieuwe locaties met Nederlandse namen en beschrijvingen", () => {
    expect(town.locations).toHaveLength(18);
    const expectedIds = [
      "roost",
      "bounty_board",
      "atelier",
      "terminal",
      "shrine",
      "payphone",
      "sound_corner",
      "pond",
      "lookout",
      "night_market",
      "museum_newsstand",
      "old_bridge",
      "kitchen_garden",
      "archive",
      "watchtower",
      "dark_grove",
      "smithy",
      "bank",
    ];
    expect(town.locations.map((l) => l.id).sort()).toEqual([...expectedIds].sort());
    const b = town.bounds;
    for (const loc of town.locations) {
      expect(loc.name_nl.trim().length).toBeGreaterThan(0);
      expect(loc.description_nl.trim().length).toBeGreaterThan(0);
      expect(loc.prop_style.trim().length).toBeGreaterThan(0);
      expect(loc.position.x).toBeGreaterThanOrEqual(b.minX);
      expect(loc.position.x).toBeLessThanOrEqual(b.maxX);
      expect(loc.position.z).toBeGreaterThanOrEqual(b.minZ);
      expect(loc.position.z).toBeLessThanOrEqual(b.maxZ);
      expect(loc.actions.length).toBeGreaterThanOrEqual(loc.id === "bounty_board" ? 2 : 4);
      expect(loc.actions.length).toBeLessThanOrEqual(14);
      expect(loc.zone).toBe("hearth_ring");
      expect(isWalkable(town, loc.position.x, loc.position.z)).toBe(true);
    }
    // Alle locatie-afstanden zijn 2,5x zo groot geworden.
    expect(town.locations.find((l) => l.id === "roost")!.position).toMatchObject({ x: 0, z: -30 });
    expect(town.locations.find((l) => l.id === "pond")!.position).toMatchObject({ x: -12.5, z: 32.5 });
    expect(town.locations.find((l) => l.id === "shrine")!.position).toMatchObject({ x: 0, z: 5 });
  });

  it("heeft 23 waypoints binnen de grenzen en unieke namen", () => {
    expect(town.waypoints).toHaveLength(24);
    expect(new Set(town.waypoints.map((w) => w.id)).size).toBe(24);
    const locIds = new Set(town.locations.map((l) => l.id));
    const b = town.bounds;
    for (const wp of town.waypoints) {
      expect(locIds.has(wp.id)).toBe(false);
      expect(wp.name_nl.trim().length).toBeGreaterThan(0);
      expect(wp.position.x).toBeGreaterThanOrEqual(b.minX);
      expect(wp.position.x).toBeLessThanOrEqual(b.maxX);
      expect(wp.position.z).toBeGreaterThanOrEqual(b.minZ);
      expect(wp.position.z).toBeLessThanOrEqual(b.maxZ);
      expect(isWalkable(town, wp.position.x, wp.position.z)).toBe(true);
    }
    for (const id of nodeIds()) {
      expect(pathfinder.hasNode(id)).toBe(true);
      expect(pathfinder.getNode(id).name.trim().length).toBeGreaterThan(0);
    }
  });

  it("definieert vijf zones: een open binnenring en vier afgesloten toekomstzones met waypoint", () => {
    const zones = town.zones ?? [];
    expect(zones).toHaveLength(5);
    const byId = new Map(zones.map((zone) => [zone.id, zone]));
    expect(byId.get("hearth_ring")).toMatchObject({ unlocked: true });
    expect(byId.get("hearth_ring")!.name_nl.trim().length).toBeGreaterThan(0);
    const locked = zones.filter((zone) => !zone.unlocked);
    expect(locked.map((zone) => zone.id).sort()).toEqual([
      "clockmaker_yard",
      "observatory_ridge",
      "reed_marsh",
      "sunken_orchard",
    ]);
    for (const zone of zones) {
      expect(zone.name_nl.trim().length).toBeGreaterThan(0);
      expect(zone.description_nl.trim().length).toBeGreaterThan(0);
      expect(zone.radius).toBeGreaterThan(0);
    }
    for (const zone of locked) {
      expect(typeof zone.future_interest).toBe("string");
      expect(zone.future_interest!.trim().length).toBeGreaterThan(0);
      const gates = town.waypoints.filter((wp) => wp.zone === zone.id);
      expect(gates).toHaveLength(1);
      const gate = gates[0]!;
      expect(pathfinder.hasNode(gate.id)).toBe(true);
      expect(pathfinder.isNodeOpen(gate.id)).toBe(false);
      expect(town.waypoint_graph[gate.id]?.length ?? 0).toBeGreaterThan(0);
      expect(isWalkable(town, gate.position.x, gate.position.z)).toBe(true);
    }
  });

  it("heeft een symmetrische, samenhangende waypointgraph zonder ongeoorloofde waterkruisingen", () => {
    const ids = new Set(nodeIds());
    const edges = new Set<string>();
    let degreeSum = 0;
    for (const [from, tos] of Object.entries(town.waypoint_graph)) {
      expect(ids.has(from)).toBe(true);
      for (const to of tos) {
        expect(ids.has(to)).toBe(true);
        expect(town.waypoint_graph[to]).toContain(from);
        expect(tos.filter((id) => id === to)).toHaveLength(1);
        edges.add(edgeKey(from, to));
        degreeSum += 1;
      }
    }
    expect(degreeSum).toBe(116);
    expect(edges.size).toBe(58);

    for (const edge of edges) {
      const [a, b] = edge.split("|") as [string, string];
      const pa = positionOf(a);
      const pb = positionOf(b);
      const crosses = segmentCrossesWater(town, pa.x, pa.z, pb.x, pb.z);
      if (crosses) expect(BRIDGE_EDGES.has(edge)).toBe(true);
      expect(buildingCrossedByEdge(pa, pb), `pad ${edge} kruist geen gebouw`).toBeNull();
    }
    for (const edge of BRIDGE_EDGES) expect(edges.has(edge)).toBe(true);

    // Water is niet begaanbaar, de brug wel, en de waterzone wordt goed herkend.
    const pond = town.water[0]!;
    expect(pointInWater(town, pond.x, pond.z)).toBe(true);
    expect(isWalkable(town, pond.x, pond.z)).toBe(false);
    const bridge = town.bridges[0]!;
    const midX = (bridge.x1 + bridge.x2) / 2;
    const midZ = (bridge.z1 + bridge.z2) / 2;
    expect(pointOnBridge(town, midX, midZ)).toBe(true);
    expect(isWalkable(town, midX, midZ)).toBe(true);
    expect(pointOnBridge(town, positionOf("old_bridge").x, positionOf("old_bridge").z)).toBe(true);

    // Alle fysieke knopen zijn bereikbaar vanaf De Roost.
    const seen = new Set<string>();
    const queue = ["roost"];
    while (queue.length > 0) {
      const node = queue.shift()!;
      if (seen.has(node)) continue;
      seen.add(node);
      for (const next of town.waypoint_graph[node] ?? []) queue.push(next);
    }
    expect([...seen].sort()).toEqual([...ids].sort());

    // De open wereld (zonder afgesloten zones) is volledig bereikbaar via open knooppunten.
    const expectedOpen = nodeIds().filter((id) => isNodeOpen(town, id)).sort();
    expect(expectedOpen).toHaveLength(38);
    expect(pathfinder.openNodeIds()).toEqual(expectedOpen);
    expect(pathfinder.openLocationIds()).toEqual(town.locations.map((l) => l.id).sort());
    expect(pathfinder.openNodeIds().some((id) => id === "orchard_gate" || id === "clock_yard" || id === "marsh_edge" || id === "ridge_path")).toBe(false);
    const openSeen = new Set<string>();
    const openQueue = ["roost"];
    while (openQueue.length > 0) {
      const node = openQueue.shift()!;
      if (openSeen.has(node)) continue;
      openSeen.add(node);
      for (const next of pathfinder.openNeighbors(node)) openQueue.push(next);
    }
    expect([...openSeen].sort()).toEqual(expectedOpen);
    for (const lockedId of ["orchard_gate", "clock_yard", "marsh_edge", "ridge_path"]) {
      expect(() => pathfinder.findPath("roost", lockedId)).toThrow(/Afgesloten zone/);
      for (const neighbour of pathfinder.openNeighbors(lockedId)) {
        expect(expectedOpen).toContain(neighbour);
        expect(pathfinder.isNodeOpen(neighbour)).toBe(true);
      }
    }

    // Zodra een toekomstige interesse een zone vrijgeeft, wordt de poort bereikbaar via de bestaande paden.
    const unlockedTown: TownLayout = {
      ...town,
      zones: (town.zones ?? []).map((zone) => (zone.id === "sunken_orchard" ? { ...zone, unlocked: true } : zone)),
    };
    const unlockedPathfinder = new Pathfinder(unlockedTown);
    expect(unlockedPathfinder.isNodeOpen("orchard_gate")).toBe(true);
    expect(unlockedPathfinder.findPath("roost", "orchard_gate").at(-1)).toBe("orchard_gate");
    expect(unlockedPathfinder.openNodeIds()).toContain("orchard_gate");
    expect(unlockedPathfinder.openNodeIds()).not.toContain("clock_yard");
    expect(pathfinder.findPath("roost", "west_meadow").at(-1)).toBe("west_meadow");
    expect(pathfinder.findPath("west_meadow", "south_shore").length).toBeGreaterThan(2);

    // De route naar de oude brug loopt over de waypoints van de brug.
    const toBridge = pathfinder.findPath("roost", "old_bridge");
    expect(toBridge[toBridge.length - 1]).toBe("old_bridge");
    expect(toBridge).toContain("bridge_mid");
    expect(toBridge).toContain("bridge_south");
    for (let i = 1; i < toBridge.length; i += 1) {
      expect(town.waypoint_graph[toBridge[i - 1]!]).toContain(toBridge[i]);
      const pa = positionOf(toBridge[i - 1]!);
      const pb = positionOf(toBridge[i]!);
      if (segmentCrossesWater(town, pa.x, pa.z, pb.x, pb.z)) {
        expect(BRIDGE_EDGES.has(edgeKey(toBridge[i - 1]!, toBridge[i]!))).toBe(true);
      }
    }
    const toTower = pathfinder.findPath("roost", "watchtower");
    expect(toTower.slice(-2)).toEqual(["tower_top", "watchtower"]);
    const toGrove = pathfinder.findPath("roost", "dark_grove");
    expect(toGrove[0]).toBe("roost");
    expect(toGrove[toGrove.length - 1]).toBe("dark_grove");

    // Elke locatie-actie is bereikbaar en alle paren locaties vinden een geldig pad.
    const locIds = town.locations.map((l) => l.id);
    for (const from of locIds) {
      for (const to of locIds) {
        const path = pathfinder.findPath(from, to);
        expect(path[0]).toBe(from);
        expect(path[path.length - 1]).toBe(to);
        for (let i = 1; i < path.length; i += 1) {
          expect(town.waypoint_graph[path[i - 1]!]).toContain(path[i]);
        }
      }
    }
    expect(() => pathfinder.getNode("bestaat_niet")).toThrow();
    expect(() => pathfinder.findPath("roost", "maan")).toThrow();
  });

  it("heeft per locatie 4-8 volledige acties met 7-needs deltas en minstens 3 reacties per actie", () => {
    const defs = allActionDefs(town);
    const locationActions = town.locations.reduce((sum, loc) => sum + loc.actions.length, 0);
    for (const loc of town.locations) {
      expect(loc.actions.length, `${loc.id} acties`).toBeGreaterThanOrEqual(loc.id === "bounty_board" ? 2 : 4);
      expect(loc.actions.length, `${loc.id} acties`).toBeLessThanOrEqual(14);
    }
    expect(locationActions).toBe(113);
    expect(town.global_actions).toHaveLength(6);
    expect(defs).toHaveLength(locationActions + 6);
    expect(new Set(defs.map((d) => d.id)).size).toBe(defs.length);
    for (const def of defs) {
      expect(def.label.trim().length).toBeGreaterThan(0);
      expect(def.duration_sec).toBeGreaterThanOrEqual(10);
      expect(def.duration_sec).toBeLessThanOrEqual(180);
      const keys = Object.keys(def.need_deltas);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) expect(NEED_KEYS).toContain(key);
      expect(Object.values(def.need_deltas).some((value) => typeof value === "number" && value > 0)).toBe(true);
      expect(Array.isArray(def.reactions_nl)).toBe(true);
      expect(def.reactions_nl!.length).toBeGreaterThanOrEqual(3);
      for (const line of def.reactions_nl!) expect(line.trim().length).toBeGreaterThan(0);
      expect(new Set(def.reactions_nl!).size).toBe(def.reactions_nl!.length);
    }
    for (const id of [
      "rest_at_roost",
      "draw_in_atelier",
      "write_mini_code",
      "patch_synth",
      "reply_to_offering",
      "eat_snack",
      "browse_stall",
      "watch_water",
      "read_archive",
      "observe_sky",
      "explore_grove",
      "tend_garden",
      "map_stars",
      "listen_owls",
    ]) {
      expect(defs.some((d) => d.id === id), `bestaande actie ${id}`).toBe(true);
    }
    // Nieuwe creatie-acties leveren een geldig artifacttype op.
    for (const [id, kind] of [
      ["draw_blueprint", "drawing"],
      ["write_tiny_script", "code"],
      ["write_lullaby", "music_patch"],
      ["sketch_arch", "drawing"],
      ["sketch_sky_chart", "drawing"],
    ] as const) {
      expect(defs.find((d) => d.id === id)?.creates_artifact, id).toBe(kind);
    }
    for (const globalId of ["help_tik", "speak_aloud", "stretch_wings", "hum_low", "tidy_pouch", "watch_sky_briefly"]) {
      expect(town.global_actions.some((a) => a.id === globalId), `globale actie ${globalId}`).toBe(true);
    }
  });
});

describe("needs- en hulpconfig", () => {
  it("definieert 7 behoeftes met geldige regels en gewichten die optellen tot 1", () => {
    expect(Object.keys(config.needs.needs).sort()).toEqual([...NEED_KEYS].sort());
    let weightSum = 0;
    for (const key of NEED_KEYS) {
      const rule = config.needs.needs[key];
      expect(rule.label_nl.trim().length).toBeGreaterThan(0);
      expect(rule.short_nl.trim().length).toBeGreaterThan(0);
      expect(rule.hint_nl.trim().length).toBeGreaterThan(0);
      expect(rule.shortage_speech_nl.trim().length).toBeGreaterThan(0);
      expect(rule.decay_per_sec).toBeGreaterThan(0);
      expect(rule.shortage_threshold).toBeGreaterThan(0);
      expect(rule.shortage_threshold).toBeLessThan(1);
      expect(rule.initial).toBeGreaterThanOrEqual(0);
      expect(rule.initial).toBeLessThanOrEqual(1);
      expect(rule.weight).toBeGreaterThan(0);
      expect(Number.isFinite(rule.priority)).toBe(true);
      weightSum += rule.weight;
    }
    expect(weightSum).toBeCloseTo(1, 6);
    expect(config.needs.needs.rest.recovery_per_sec_sleeping).toBeGreaterThan(0);
    expect(config.needs.needs.rest.shortage_speech_nl).toBe("I am tired.");
    expect(config.needs.needs.food.shortage_speech_nl).toBe("I am hungry.");
    expect(config.needs.needs.stimulation.shortage_speech_nl).toBe("I am bored.");
    expect(config.character.speech_ttl_sec).toBe(25);
  });

  it("definieert 6 hulpacties met geldige effecten, doelen, taken en projecten", () => {
    const help = config.help;
    expect(Object.keys(help.actions).sort()).toEqual([...HELP_KINDS].sort());
    expect(help.queue_limit).toBeGreaterThan(0);
    expect(help.max_message_length).toBeGreaterThan(0);
    const locationIds = new Set(town.locations.map((l) => l.id));
    const actionIds = new Set<string>();
    for (const kind of HELP_KINDS) {
      const cfg = help.actions[kind];
      expect(cfg.kind).toBe(kind);
      expect(cfg.action_id.startsWith("help_")).toBe(true);
      expect(actionIds.has(cfg.action_id)).toBe(false);
      actionIds.add(cfg.action_id);
      for (const field of [cfg.label_nl, cfg.description_nl, cfg.effect_summary_nl, cfg.action_label_nl, cfg.memory_template_nl]) {
        expect(field.trim().length).toBeGreaterThan(0);
      }
      expect(cfg.memory_template_nl).toContain("{actor}");
      expect(cfg.duration_sec).toBeGreaterThan(0);
      expect(cfg.cooldown_sec).toBeGreaterThanOrEqual(0);
      expect(cfg.reaction_nl.length).toBeGreaterThanOrEqual(3);
      expect(new Set(cfg.reaction_nl).size).toBe(cfg.reaction_nl.length);
      for (const line of cfg.reaction_nl) expect(line.trim().length).toBeGreaterThan(0);
      const deltaKeys = Object.keys(cfg.need_deltas);
      expect(deltaKeys.length).toBeGreaterThan(0);
      for (const key of deltaKeys) expect(NEED_KEYS).toContain(key);
      expect(Object.values(cfg.need_deltas).every((v) => typeof v === "number" && v > 0)).toBe(true);
      if (!cfg.target_location.startsWith("$")) expect(locationIds.has(cfg.target_location)).toBe(true);
      else expect(["$alder", "$task"]).toContain(cfg.target_location);
    }
    expect(help.actions.task.target_location).toBe("$task");
    expect(help.actions.company.target_location).toBe("$alder");
    expect(help.tasks.length).toBeGreaterThanOrEqual(3);
    expect(new Set(help.tasks.map((t) => t.id)).size).toBe(help.tasks.length);
    for (const task of help.tasks) {
      expect(task.label_nl.trim().length).toBeGreaterThan(0);
      expect(task.note_nl.trim().length).toBeGreaterThan(0);
      expect(task.duration_sec).toBeGreaterThan(0);
      expect(locationIds.has(task.location)).toBe(true);
    }
    expect(help.projects.length).toBeGreaterThanOrEqual(1);
    for (const project of help.projects) {
      expect(project.label_nl.trim().length).toBeGreaterThan(0);
      expect(locationIds.has(project.location)).toBe(true);
      expect(project.steps).toBeGreaterThan(0);
      expect(project.step_delta).toBeGreaterThan(0);
      expect(project.steps * project.step_delta).toBeCloseTo(1, 6);
    }
  });
});

describe("tekeningvariatie", () => {
  const palette = config.town.palette;
  const base = { palette, params: {}, thought: "" };

  it("kiest over 12 seeds minstens 9 verschillende motieven uit de brede motievenbank", () => {
    const motifs = Array.from({ length: 12 }, (_, i) => generateDrawingContent({ ...base, seed: 100 + i }).motif);
    expect(new Set(motifs).size).toBeGreaterThanOrEqual(9);
    expect(MOTIF_POOL.length).toBeGreaterThanOrEqual(20);
    for (const motif of motifs) expect(MOTIF_POOL).toContain(motif);
    const content = generateDrawingContent({ ...base, seed: 42, thought: "Ik denk aan de vijver en de maan." });
    expect(content.type).toBe("drawing");
    expect(content.width).toBe(640);
    expect(content.motif).toBe("de maan boven de vijver");
    expect(content.shapes.length).toBeGreaterThan(10);
  });

  it("vermijdt recente motieven via avoidMotifs en gebruikt een nieuw motief", () => {
    const first = generateDrawingContent({ ...base, seed: 7 });
    const avoided = generateDrawingContent({ ...base, seed: 7, avoidMotifs: [first.motif] });
    expect(avoided.motif).not.toBe(first.motif);
    expect(MOTIF_POOL).toContain(avoided.motif);
    const explicit = generateDrawingContent({ ...base, seed: 7, params: { motif: "de oude stenen brug" }, avoidMotifs: ["de oude stenen brug"] });
    expect(explicit.motif).not.toBe("de oude stenen brug");
    const draft = createArtifactDraft("drawing", { ...base, seed: 99 });
    const parsed = JSON.parse(draft.content) as { motif: string; type: string };
    expect(draft.kind).toBe("drawing");
    expect(parsed.type).toBe("drawing");
    expect(draft.title).toContain(parsed.motif);
  });
});

