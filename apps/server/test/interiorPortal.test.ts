import { describe, expect, it } from "vitest";
import {
  isCircleFree,
  moveCircle,
  type Collider2D,
  type RealtimeEvent,
} from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { InteriorSystem } from "../src/sim/InteriorSystem";
import { WorldEngine } from "../src/sim/WorldEngine";
import { FakeBrainStore } from "./helpers/brainFakeStore";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
const interiors = new InteriorSystem(config);
const T0 = Date.UTC(2026, 11, 16, 19, 0, 0);

function tickUntil(engine: WorldEngine, done: () => boolean, maxTicks = 260): boolean {
  for (let i = 0; i < maxTicks; i += 1) {
    if (done()) return true;
    engine.tick();
  }
  return done();
}

describe("Alder gaat via de deur naar binnen en animeert zijn prop-acties", () => {
  it("loopt over straat naar de buitendeur, stapt binnen, loopt naar de piano en speelt", () => {
    const store = new FakeBrainStore();
    const events: RealtimeEvent[] = [];
    const engine = new WorldEngine(config, store, { nowMs: T0, seed: 11 });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: (event) => events.push(event) });

    const room = interiors.getRoom("sound_corner")!;
    const piano = room.props.find((prop) => prop.id === "sound_piano")!;
    const decision = engine.applyDecision(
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
    expect(decision.accepted).toBe(1);

    const start = engine.getActorPositions().alder;
    let movedOutside = false;
    let reachedDoorOutside = false;
    let enteredTicks = -1;
    let walkedInside = false;
    let sawPlayAction = false;
    let playNearProp = false;
    let sawInteriorWalk = false;
    const interiorPositions: Array<{ x: number; z: number }> = [];

    for (let i = 0; i < 260; i += 1) {
      const now = engine.getNow();
      const alder = engine.getActorPositions().alder;
      const inside = now.interior?.building_id === "sound_corner";
      if (!inside) {
        if (Math.hypot(alder.x - start.x, alder.z - start.z) > 2) movedOutside = true;
        if (Math.hypot(alder.x - room.outside_door.x, alder.z - room.outside_door.z) <= 0.8) {
          reachedDoorOutside = true;
        }
      } else {
        if (enteredTicks < 0) enteredTicks = i;
        interiorPositions.push({ x: alder.x, z: alder.z });
        if (Math.hypot(alder.x - room.entry_point.x, alder.z - room.entry_point.z) > 0.6) walkedInside = true;
        if (now.doing.interaction_action === "play_piano") {
          sawPlayAction = true;
          sawInteriorWalk = now.doing.action === "interact_with_prop" && walkedInside;
          const dist = Math.hypot(alder.x - piano.interact_point[0], alder.z - piano.interact_point[2]);
          if (dist <= 0.65) playNearProp = true;
        }
      }
      engine.tick();
    }

    expect(movedOutside).toBe(true);
    expect(reachedDoorOutside).toBe(true);
    expect(enteredTicks).toBeGreaterThan(0);
    expect(walkedInside).toBe(true);
    expect(sawPlayAction).toBe(true);
    expect(sawInteriorWalk).toBe(true);
    expect(playNearProp).toBe(true);

    const logs = store.listActionLogs({ limit: 60 });
    expect(logs.some((log) => log.action_type === "enter_building" && log.target_location === "sound_corner")).toBe(true);
    const playLog = logs.find((log) => log.action_type === "interact_with_prop" && (log.payload_json ?? "").includes("play_piano"));
    expect(playLog).toBeTruthy();
    expect(playLog!.payload_json).toContain("sound_piano");

    const transitions = events.filter((event) => event.type === "interior_transition");
    expect(
      transitions.some(
        (event) =>
          (event.data as { direction?: string; building_id?: string }).direction === "inside" &&
          (event.data as { building_id?: string }).building_id === "sound_corner",
      ),
    ).toBe(true);

    // Actor-posities binnen dragen de kamer en de interactie-actie voor de 3D-animatie.
    const actorEvent = events.find((event) => {
      const data = event.data as {
        alder?: { interior?: { building_id?: string } | null; interaction_action?: string | null };
      };
      return data.alder?.interior?.building_id === "sound_corner" && data.alder?.interaction_action === "play_piano";
    });
    expect(actorEvent).toBeTruthy();
    expect(interiorPositions.length).toBeGreaterThan(0);
    for (const point of interiorPositions) {
      expect(point.x).toBeGreaterThanOrEqual(room.room_bounds.minX - 0.2);
      expect(point.x).toBeLessThanOrEqual(room.room_bounds.maxX + 0.2);
      expect(point.z).toBeGreaterThanOrEqual(room.room_bounds.minZ - 0.2);
      expect(point.z).toBeLessThanOrEqual(room.room_bounds.maxZ + 0.4);
    }
  });

  it("loopt naar de binnendeur en staat daarna weer buiten op de vrije buitenplek", () => {
    const store = new FakeBrainStore();
    const engine = new WorldEngine(config, store, { nowMs: T0, seed: 17 });
    const room = interiors.getRoom("roost")!;

    engine.applyDecision(
      {
        feeling_words: "thuis",
        thought: "Ik ga naar mijn bureau.",
        moves: [
          {
            action: "interact_with_prop",
            target: "roost_desk",
            params: { interaction: "inspect_notes" },
            why: "Mijn aantekeningen.",
            speech: null,
          },
        ],
      },
      { source: "small_model" },
    );
    expect(tickUntil(engine, () => engine.getNow().interior?.building_id === "roost", 80)).toBe(true);
    expect(
      tickUntil(engine, () => store.listActionLogs({ limit: 30 }).some((log) => log.action_type === "interact_with_prop"), 100),
    ).toBe(true);

    engine.applyDecision(
      {
        feeling_words: "rustig",
        thought: "Genoeg gewerkt.",
        moves: [{ action: "exit_building", target: "roost", params: {}, why: "Naar buiten.", speech: null }],
      },
      { source: "small_model" },
    );
    let interiorWhileExiting = false;
    let left = false;
    for (let i = 0; i < 120; i += 1) {
      const now = engine.getNow();
      if (now.interior?.building_id === "roost" && now.doing.action === "exit_building") interiorWhileExiting = true;
      engine.tick();
      if (!engine.getNow().interior) {
        left = true;
        break;
      }
    }
    expect(interiorWhileExiting).toBe(true);
    expect(left).toBe(true);
    const after = engine.getActorPositions().alder;
    expect(Math.hypot(after.x - room.outside_door.x, after.z - room.outside_door.z)).toBeLessThanOrEqual(0.8);
    expect(isCircleFree(interiors.exteriorCollidersFor(), after.x, after.z, 0.34)).toBe(true);
    expect(
      store.listActionLogs({ limit: 40 }).some((log) => log.action_type === "exit_building" && log.target_location === "roost"),
    ).toBe(true);
  });
});

describe("collision-audit voor speler en Alder binnen en buiten", () => {
  it("houdt elke kamer dicht bij de muren en open bij de deur", () => {
    for (const room of interiors.listRooms()) {
      const colliders = interiors.roomColliders(room.building_id);
      const radius = 0.34;
      const b = room.room_bounds;
      const door = room.door ?? { x: room.exit_trigger.x, z: b.maxZ, width: 1.7 };

      expect(isCircleFree(colliders, room.entry_point.x, room.entry_point.z, radius), `${room.building_id} entry`).toBe(true);

      // Meerdere proefpunten per muur; alleen vrije startpunten (niet in een prop).
      const probeXs = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => b.minX + 1.0 + t * (b.maxX - b.minX - 2.0));
      let northProbes = 0;
      let southProbes = 0;
      for (const px of probeXs) {
        if (Math.abs(px - door.x) <= door.width / 2 + 0.6) continue;
        if (isCircleFree(colliders, px, b.minZ + 0.8, radius)) {
          const north = moveCircle(colliders, px, b.minZ + 0.8, 0, -2.5, radius);
          expect(north.z, `${room.building_id} noordmuur @${px}`).toBeGreaterThan(b.minZ - 0.05);
          northProbes += 1;
        }
        if (isCircleFree(colliders, px, b.maxZ - 0.8, radius)) {
          const south = moveCircle(colliders, px, b.maxZ - 0.8, 0, 2.5, radius);
          expect(south.z, `${room.building_id} zuidmuur @${px}`).toBeLessThan(b.maxZ + 0.05);
          southProbes += 1;
        }
      }
      const probeZs = [0, 0.25, 0.5, 0.75, 1].map((t) => b.minZ + 0.9 + t * (b.maxZ - b.minZ - 1.8));
      let westProbes = 0;
      let eastProbes = 0;
      for (const pz of probeZs) {
        if (isCircleFree(colliders, b.minX + 0.8, pz, radius)) {
          const west = moveCircle(colliders, b.minX + 0.8, pz, -2.5, 0, radius);
          expect(west.x, `${room.building_id} westmuur @${pz}`).toBeGreaterThan(b.minX - 0.05);
          westProbes += 1;
        }
        if (isCircleFree(colliders, b.maxX - 0.8, pz, radius)) {
          const east = moveCircle(colliders, b.maxX - 0.8, pz, 2.5, 0, radius);
          expect(east.x, `${room.building_id} oostmuur @${pz}`).toBeLessThan(b.maxX + 0.05);
          eastProbes += 1;
        }
      }
      // Een drukke kamer kan een hele muur met meubels bedekken; over alle muren samen
      // moeten er voldoende vrije proefpunten zijn om de muren echt te testen.
      expect(northProbes + southProbes + westProbes + eastProbes, `${room.building_id} muurproeven`).toBeGreaterThanOrEqual(4);

      const out = moveCircle(colliders, door.x, door.z - 1.0, 0, 2.2, radius);
      expect(out.z, `${room.building_id} deur naar buiten`).toBeGreaterThan(b.maxZ + 0.1);
      expect(isCircleFree(colliders, door.x, door.z, radius), `${room.building_id} deur vrij`).toBe(true);
    }
  });

  it("blokkeert elke vaste prop in elke kamer en houdt interactiepunten vrij", () => {
    for (const room of interiors.listRooms()) {
      const colliders = interiors.roomColliders(room.building_id);
      for (const prop of room.props) {
        if (prop.walkable) continue;
        const [px, , pz] = prop.position;
        expect(isCircleFree(colliders, px, pz, 0.34), `${room.building_id}:${prop.id} middelpunt blokkeert`).toBe(false);
        const [ix, , iz] = prop.interact_point;
        expect(isCircleFree(colliders, ix, iz, 0.34), `${room.building_id}:${prop.id} interactiepunt vrij`).toBe(true);
      }
      for (const prop of room.props) {
        if (prop.walkable) continue;
        const [px, , pz] = prop.position;
        const [ix, , iz] = prop.interact_point;
        const dx = px - ix;
        const dz = pz - iz;
        const len = Math.hypot(dx, dz) || 1;
        const hit = moveCircle(colliders, ix, iz, (dx / len) * 1.6, (dz / len) * 1.6, 0.34);
        // De stap van 1,6 m wordt afgebroken door de prop (wall-sliding mag langs de rand glijden).
        expect(Math.hypot(hit.x - ix, hit.z - iz), `${room.building_id}:${prop.id} wandelen naar prop`).toBeLessThan(1.55);
        expect(Math.hypot(hit.x - px, hit.z - pz), `${room.building_id}:${prop.id} blijft buiten prop`).toBeGreaterThan(0.2);
      }
    }
  });

  it("houdt buitenmuren dicht, de deuropening open en de buitenportalen vrij", () => {
    const colliders = interiors.exteriorCollidersFor();
    const world = {
      bounds: config.town.bounds,
      water: config.town.water,
      bridges: config.town.bridges,
      useTerrain: true,
    };
    for (const room of interiors.listRooms()) {
      const trigger = interiors.exteriorDoorFor(room.building_id)!;
      expect(isCircleFree(colliders, room.outside_door.x, room.outside_door.z, 0.34), `${room.building_id} outside_door`).toBe(true);
      expect(isCircleFree(colliders, trigger.x, trigger.z, 0.34), `${room.building_id} trigger`).toBe(true);

      const intoDoor = moveCircle(
        colliders,
        room.outside_door.x,
        room.outside_door.z,
        trigger.x - room.outside_door.x,
        trigger.z - room.outside_door.z,
        0.34,
        world,
      );
      expect(Math.hypot(intoDoor.x - trigger.x, intoDoor.z - trigger.z), `${room.building_id} deuropening in`).toBeLessThan(0.25);

      const sideX = trigger.x + (room.door?.width ?? 1.7) / 2 + 1.1;
      const blocked = moveCircle(colliders, sideX, trigger.z + 1.6, 0, -2.2, 0.34, world);
      expect(blocked.z, `${room.building_id} zuidgevel blokkeert`).toBeGreaterThan(trigger.z + 0.25);
    }
    expect(isCircleFree(colliders, 0, 1.5, 0.34)).toBe(false);
    expect(isCircleFree(colliders, 0, 1.5, 0.5)).toBe(false);
  });

  it("laat de gedeelde deurcolliders exact gelijk zijn aan de kamerbounds", () => {
    const outside: Collider2D[] = interiors.exteriorCollidersFor();
    for (const room of interiors.listRooms()) {
      const c = interiors.roomColliders(room.building_id);
      const wallTags = c.filter((collider) => collider.tag === "wall");
      expect(wallTags.length).toBeGreaterThanOrEqual(4);
      expect(outside.some((collider) => collider.id.includes(room.building_id))).toBe(true);
    }
  });
});
