import fs from "node:fs";
import path from "node:path";
import {
  TERRAIN_MAX_STEP_DOWN,
  TERRAIN_MAX_STEP_UP,
  V21_CAMERA_EYE_HEIGHT,
  V21_STEP_OVER_HEIGHT,
  isCircleFree,
  moveCircle,
  moveCircleV21,
  surfaceHeightAt,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { loadConfig } from "../config";
import { InteriorSystem } from "../sim/InteriorSystem";
import { WorldEngine } from "../sim/WorldEngine";
import { FakeBrainStore } from "../../test/helpers/brainFakeStore";

/**
 * Bewijsscript voor de portalronde: Alder loopt over straat naar de buitendeur,
 * stapt binnen, loopt in de kamer naar de piano, speelt (met interaction_action
 * voor de animatie) en gaat weer naar buiten. Daarnaast een collision-audit van
 * alle kamers en buitenmuren. Schrijft docs/evidence/interior-portal-trace.json/.md.
 */
const T0 = Date.UTC(2026, 11, 19, 19, 0, 0);

async function main(): Promise<void> {
  const root = process.cwd();
  const outDir = process.argv[2] ?? path.join(root, "..", "..", "docs", "evidence");
  const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
  const interiors = new InteriorSystem(config);
  const store = new FakeBrainStore();
  const events: RealtimeEvent[] = [];
  const engine = new WorldEngine(config, store, { nowMs: T0, seed: 11 });
  engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: (event) => events.push(event) });

  const room = interiors.getRoom("sound_corner")!;
  const piano = room.props.find((prop) => prop.id === "sound_piano")!;

  engine.applyDecision(
    {
      feeling_words: "rustig",
      thought: "Ik speel even piano in de Sound Corner.",
      moves: [
        {
          action: "interact_with_prop",
          target: "sound_piano",
          params: { building_id: "sound_corner", interaction: "play_piano" },
          why: "De piano staat daar al te wachten.",
          speech: "Even een paar akkoorden.",
        },
      ],
    },
    { source: "small_model" },
  );

  interface Step {
    tick: number;
    phase: "outside" | "inside";
    x: number;
    z: number;
    toDoor: number;
    action: string | null;
    interaction: string | null;
    room: string | null;
    label: string;
  }
  const steps: Step[] = [];
  let reachedDoorOutside = false;
  let enteredTick = -1;
  let walkInsideStart: { x: number; z: number } | null = null;
  let playTick = -1;
  let playPos: { x: number; z: number } | null = null;

  let lastTick = 0;
  for (let i = 0; i < 420; i += 1) {
    lastTick = i;
    const now = engine.getNow();
    const alder = engine.getActorPositions().alder;
    const inside = now.interior?.building_id === "sound_corner";
    const step: Step = {
      tick: i,
      phase: inside ? "inside" : "outside",
      x: Math.round(alder.x * 1000) / 1000,
      z: Math.round(alder.z * 1000) / 1000,
      toDoor: Math.round(Math.hypot(alder.x - room.outside_door.x, alder.z - room.outside_door.z) * 1000) / 1000,
      action: now.doing.action,
      interaction: now.doing.interaction_action ?? null,
      room: alder.room_id ?? null,
      label: now.doing.label,
    };
    if (steps.length === 0 || i % 2 === 0 || step.interaction || step.phase !== steps[steps.length - 1]!.phase) {
      steps.push(step);
    }
    if (!inside && step.toDoor <= 0.8) reachedDoorOutside = true;
    if (inside) {
      if (enteredTick < 0) enteredTick = i;
      if (!walkInsideStart && step.action === "interact_with_prop") walkInsideStart = { x: step.x, z: step.z };
      if (playTick < 0 && now.doing.interaction_action === "play_piano") {
        playTick = i;
        playPos = { x: step.x, z: step.z };
      }
    }
    engine.tick();
    if (playTick >= 0 && i >= playTick + 3) break;
  }

  engine.applyDecision(
    {
      feeling_words: "voldaan",
      thought: "Genoeg gespeeld.",
      moves: [{ action: "exit_building", target: "sound_corner", params: {}, why: "Terug naar buiten.", speech: null }],
    },
    { source: "small_model" },
  );
  let leftTick = -1;
  let afterExit: { x: number; z: number } | null = null;
  for (let i = 0; i < 120; i += 1) {
    engine.tick();
    const now = engine.getNow();
    if (!now.interior) {
      const alder = engine.getActorPositions().alder;
      leftTick = lastTick + 1 + i;
      afterExit = { x: alder.x, z: alder.z };
      break;
    }
  }

  const collision = {
    rooms: [] as Array<{ building: string; wallsClosed: boolean; doorOpen: boolean; propsBlock: boolean; interactPointsFree: boolean }>,
  };
  for (const r of interiors.listRooms()) {
    const colliders = interiors.roomColliders(r.building_id);
    const b = r.room_bounds;
    const door = r.door ?? { x: r.exit_trigger.x, z: b.maxZ, width: 1.7 };
    let wallsClosed = true;
    let wallProbes = 0;
    for (const t of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const px = b.minX + 1.0 + t * (b.maxX - b.minX - 2.0);
      if (Math.abs(px - door.x) <= door.width / 2 + 0.6) continue;
      if (isCircleFree(colliders, px, b.minZ + 0.8, 0.34)) {
        const north = moveCircle(colliders, px, b.minZ + 0.8, 0, -2.5, 0.34);
        if (north.z <= b.minZ - 0.05) wallsClosed = false;
        wallProbes += 1;
      }
      if (isCircleFree(colliders, px, b.maxZ - 0.8, 0.34)) {
        const south = moveCircle(colliders, px, b.maxZ - 0.8, 0, 2.5, 0.34);
        if (south.z >= b.maxZ + 0.05) wallsClosed = false;
        wallProbes += 1;
      }
    }
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const pz = b.minZ + 0.9 + t * (b.maxZ - b.minZ - 1.8);
      if (isCircleFree(colliders, b.minX + 0.8, pz, 0.34)) {
        const west = moveCircle(colliders, b.minX + 0.8, pz, -2.5, 0, 0.34);
        if (west.x <= b.minX - 0.05) wallsClosed = false;
        wallProbes += 1;
      }
      if (isCircleFree(colliders, b.maxX - 0.8, pz, 0.34)) {
        const east = moveCircle(colliders, b.maxX - 0.8, pz, 2.5, 0, 0.34);
        if (east.x >= b.maxX + 0.05) wallsClosed = false;
        wallProbes += 1;
      }
    }
    if (wallProbes < 4) wallsClosed = false;
    const out = moveCircle(colliders, door.x, door.z - 1.0, 0, 2.2, 0.34);
    const doorOpen = out.z > b.maxZ + 0.1 && isCircleFree(colliders, door.x, door.z, 0.34);
    let propsBlock = true;
    let interactPointsFree = true;
    for (const prop of r.props) {
      if (prop.walkable) continue;
      if (isCircleFree(colliders, prop.position[0], prop.position[2], 0.34)) propsBlock = false;
      if (!isCircleFree(colliders, prop.interact_point[0], prop.interact_point[2], 0.34)) interactPointsFree = false;
    }
    collision.rooms.push({ building: r.building_id, wallsClosed, doorOpen, propsBlock, interactPointsFree });
  }
  const exteriorColliders = interiors.exteriorCollidersFor();
  const exterior = interiors.listRooms().map((r) => {
    const trigger = interiors.exteriorDoorFor(r.building_id)!;
    const world = { bounds: config.town.bounds, water: config.town.water, bridges: config.town.bridges, useTerrain: true };
    const intoDoor = moveCircle(
      exteriorColliders,
      r.outside_door.x,
      r.outside_door.z,
      trigger.x - r.outside_door.x,
      trigger.z - r.outside_door.z,
      0.34,
      world,
    );
    const sideX = trigger.x + (r.door?.width ?? 1.7) / 2 + 1.1;
    const wall = moveCircle(exteriorColliders, sideX, trigger.z + 1.6, 0, -2.2, 0.34, world);
    return {
      building: r.building_id,
      spawnFree: isCircleFree(exteriorColliders, r.outside_door.x, r.outside_door.z, 0.34),
      doorOpen: Math.hypot(intoDoor.x - trigger.x, intoDoor.z - trigger.z) < 0.25,
      wallClosed: wall.z > trigger.z + 0.25,
    };
  });

  // Nightmarket-kraampje: geen collider in de stall-footprint; speler en Alder lopen er dwars doorheen.
  const nightMarket = config.town.locations.find((location) => location.id === "night_market")!;
  const nightStall = { x: nightMarket.position.x, z: nightMarket.position.z, halfW: 2.2, halfD: 1.3 };
  const heightWorld = {
    bounds: config.town.bounds,
    water: config.town.water,
    bridges: config.town.bridges,
    terrain: config.town.terrain,
  };
  const marketWorld = {
    bounds: config.town.bounds,
    water: config.town.water,
    bridges: config.town.bridges,
    useTerrain: true,
    heightAt: (x: number, z: number) => surfaceHeightAt(heightWorld, x, z),
    maxStepUp: TERRAIN_MAX_STEP_UP,
    maxStepDown: TERRAIN_MAX_STEP_DOWN,
  };
  const marketOptions = {
    eyeHeight: V21_CAMERA_EYE_HEIGHT,
    stepOverHeight: V21_STEP_OVER_HEIGHT,
    world: marketWorld,
  };
  const playerCenterFree = isCircleFree(exteriorColliders, nightStall.x, nightStall.z, 0.34);
  const crossingDefs: Array<{ from: [number, number]; dir: [number, number] }> = [
    { from: [nightStall.x, nightStall.z - nightStall.halfD - 2.2], dir: [0, 1] },
    { from: [nightStall.x, nightStall.z + nightStall.halfD + 2.2], dir: [0, -1] },
    { from: [nightStall.x - nightStall.halfW - 2.2, nightStall.z], dir: [1, 0] },
    { from: [nightStall.x + nightStall.halfW + 2.2, nightStall.z], dir: [-1, 0] },
  ];
  const playerCrossings = crossingDefs.map((crossing) => {
    let p = { x: crossing.from[0], z: crossing.from[1] };
    const target = {
      x: nightStall.x + crossing.dir[0] * (nightStall.halfW + 0.8),
      z: nightStall.z + crossing.dir[1] * (nightStall.halfD + 0.8),
    };
    const total = Math.hypot(target.x - p.x, target.z - p.z);
    const steps = Math.ceil(total / 0.08);
    for (let i = 0; i < steps; i += 1) {
      const moved = moveCircleV21(
        exteriorColliders,
        p.x,
        p.z,
        (crossing.dir[0] * total) / steps,
        (crossing.dir[1] * total) / steps,
        0.34,
        marketOptions,
      );
      p = { x: moved.x, z: moved.z };
    }
    const distance = Math.hypot(p.x - target.x, p.z - target.z);
    return {
      from: crossing.from,
      target: { x: target.x, z: target.z },
      end: { x: Math.round(p.x * 1000) / 1000, z: Math.round(p.z * 1000) / 1000 },
      distance: Math.round(distance * 1000) / 1000,
      passable: distance < 0.06,
    };
  });
  const marketEngine = new WorldEngine(config, new FakeBrainStore(), { nowMs: T0, seed: 5 });
  marketEngine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: () => undefined });
  const marketDecision = marketEngine.applyDecision(
    {
      feeling_words: "rustig",
      thought: "Naar de nachtmarkt.",
      moves: [
        {
          action: "walk_to",
          target: "night_market",
          params: { location: "night_market" },
          why: "Even naar de markt.",
          speech: null,
        },
      ],
    },
    { source: "small_model" },
  );
  let alderReached = false;
  let alderInsideStall = false;
  let alderReachedTick = -1;
  let alderMinDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 200; i += 1) {
    marketEngine.tick();
    const alder = marketEngine.getActorPositions().alder;
    const distance = Math.hypot(alder.x - nightStall.x, alder.z - nightStall.z);
    alderMinDist = Math.min(alderMinDist, distance);
    if (Math.abs(alder.x - nightStall.x) <= nightStall.halfW && Math.abs(alder.z - nightStall.z) <= nightStall.halfD) {
      alderInsideStall = true;
    }
    if (distance <= 0.2) {
      alderReached = true;
      alderReachedTick = i;
      break;
    }
  }
  const nightMarketStall = {
    center: { x: nightStall.x, z: nightStall.z },
    footprint: { halfW: nightStall.halfW, halfD: nightStall.halfD },
    player_center_free: playerCenterFree,
    player_crossings: playerCrossings,
    alder_decision_accepted: marketDecision.accepted > 0,
    alder_reached_stall: alderReached,
    alder_reached_tick: alderReachedTick,
    alder_inside_stall: alderInsideStall,
    alder_min_distance: Math.round(alderMinDist * 1000) / 1000,
  };
  const nightMarketStallOk =
    playerCenterFree && playerCrossings.every((crossing) => crossing.passable) && alderReached && alderInsideStall;

  const logs = store.listActionLogs({ limit: 60 });
  const transitions = events
    .filter((event) => event.type === "interior_transition")
    .map((event) => ({ type: event.type, data: event.data }));

  const evidence = {
    generated_at: new Date().toISOString(),
    scenario: "Alder loopt van de Roost naar de Sound Corner, door de deur, naar de piano, speelt en gaat naar buiten",
    building: "sound_corner",
    entry_walk_outside_reached_door: reachedDoorOutside,
    entered_tick: enteredTick,
    interior_walk_start: walkInsideStart,
    interaction_action_tick: playTick,
    interaction_action: "play_piano",
    interaction_position: playPos,
    piano_interact_point: { x: piano.interact_point[0], z: piano.interact_point[2] },
    exited_tick: leftTick,
    after_exit_position: afterExit,
    outside_door: { x: room.outside_door.x, z: room.outside_door.z },
    steps,
    transitions,
    action_logs: logs
      .filter((log) => ["enter_building", "exit_building", "interact_with_prop"].includes(log.action_type))
      .map((log) => ({ action: log.action_type, target: log.target_location, payload: log.payload_json })),
    collision,
    exterior,
    night_market_stall: nightMarketStall,
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "interior-portal-trace.json"), JSON.stringify(evidence, null, 2));
  const md: string[] = [
    "# Interieur-portaal trace (bewijs)",
    "",
    `Scenario: ${evidence.scenario}`,
    "",
    `- Buitendeur bereikt voor het binnenstappen: **${reachedDoorOutside}**`,
    `- Binnen gekomen op tick: **${enteredTick}**`,
    `- Interieurwandeling gestart op: **${JSON.stringify(walkInsideStart)}**`,
    `- Piano-interactie actie \`${evidence.interaction_action}\` op tick **${playTick}** op positie **${JSON.stringify(playPos)}** (interactiepunt ${JSON.stringify(evidence.piano_interact_point)})`,
    `- Weer buiten op tick **${leftTick}** op **${JSON.stringify(afterExit)}** (buitendeur ${JSON.stringify(evidence.outside_door)})`,
    "",
    "## Actielogs",
    "",
    "| actie | doel | payload (begin) |",
    "| --- | --- | --- |",
    ...evidence.action_logs.map((log) => `| ${log.action} | ${log.target} | ${String(log.payload).slice(0, 140).replace(/\|/g, "/")} |`),
    "",
    "## Collision-audit kamers",
    "",
    "| kamer | muren dicht | deur open | props blokkeren | interactiepunten vrij |",
    "| --- | --- | --- | --- | --- |",
    ...collision.rooms.map((r) => `| ${r.building} | ${r.wallsClosed} | ${r.doorOpen} | ${r.propsBlock} | ${r.interactPointsFree} |`),
    "",
    "## Collision-audit buiten",
    "",
    "| gebouw | spawn vrij | deuropening in | zijmuur dicht |",
    "| --- | --- | --- | --- |",
    ...exterior.map((e) => `| ${e.building} | ${e.spawnFree} | ${e.doorOpen} | ${e.wallClosed} |`),
    "",
    "## Nightmarket-kraampje (passable)",
    "",
    `Kraam op (${nightStall.x}, ${nightStall.z}) met footprint ${nightStall.halfW * 2} x ${nightStall.halfD * 2} m; middelpunt vrij: **${playerCenterFree}**`,
    "",
    "| speler oversteekt vanaf | doel | eindpunt | afstand | passable |",
    "| --- | --- | --- | --- | --- |",
    ...playerCrossings.map(
      (crossing) =>
        `| ${JSON.stringify(crossing.from)} | ${JSON.stringify(crossing.target)} | ${JSON.stringify(crossing.end)} | ${crossing.distance} | ${crossing.passable} |`,
    ),
    "",
    `Alder: beslissing geaccepteerd **${nightMarketStall.alder_decision_accepted}**, kraam bereikt **${alderReached}** op tick **${alderReachedTick}**, in kraam-footprint **${alderInsideStall}**, kleinste afstand **${nightMarketStall.alder_min_distance}**`,
    "",
  ];
  fs.writeFileSync(path.join(outDir, "interior-portal-trace.md"), md.join("\n"));
  const ok = reachedDoorOutside && enteredTick >= 0 && playTick >= 0 && leftTick >= 0 && nightMarketStallOk;
  if (!ok) process.exitCode = 1;
  console.log(
    JSON.stringify(
      {
        ok,
        reachedDoorOutside,
        enteredTick,
        playTick,
        leftTick,
        collisionRoomsOk: collision.rooms.every((r) => r.wallsClosed && r.doorOpen && r.propsBlock && r.interactPointsFree),
        exteriorOk: exterior.every((e) => e.spawnFree && e.doorOpen && e.wallClosed),
        nightMarketStallOk,
      },
      null,
      2,
    ),
  );
}

void main();
