import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { MusicPatchContent, RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import type { DecisionMeta } from "../src/contracts";
import { AppDatabase } from "../src/db/Database";
import { generateMusicPatchContent, isCompanionDuetPartner, normalizeInstrument } from "../src/sim/ArtifactGenerator";
import { CompanionNpc } from "../src/sim/CompanionNpc";
import { MusicReservations } from "../src/sim/MusicReservations";
import { SeededRng } from "../src/sim/rng";
import { WorldEngine } from "../src/sim/WorldEngine";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);
const tmpDirs: string[] = [];

function makeDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-duet-test-"));
  tmpDirs.push(dir);
  const config = loadConfig({
    rootDir: ROOT_DIR,
    doNotLoadEnvFile: true,
    env: { ...process.env, DATA_DIR: dir, DB_PATH: path.join(dir, "duet.db"), LLM_ENABLED: "false" },
  });
  const db = new AppDatabase(config);
  db.initLockedSheet(config.character.character_sheet_locked);
  return { config, db };
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const MODEL_META: DecisionMeta = {
  source: "small_model",
  model_name: "test-model",
  prompt_tokens: 10,
  completion_tokens: 10,
  latency_ms: 10,
  trigger: "startup",
};

describe("duet layer in music patches", () => {
  const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
  const patch = (params: Record<string, unknown>, seed = 1234): MusicPatchContent =>
    generateMusicPatchContent({ seed, palette: config.town.palette, params });

  it("supports the harp and companion aliases", () => {
    expect(normalizeInstrument("Harp")).toBe("harp");
    expect(normalizeInstrument("lyre")).toBe("harp");
    expect(isCompanionDuetPartner("Tik")).toBe(true);
    expect(isCompanionDuetPartner("beetle")).toBe(true);
    expect(isCompanionDuetPartner("handpan")).toBe(false);
    expect(patch({ instrument: "harp", with: "flute" }).layers?.map((layer) => layer.instrument)).toEqual([
      "harp",
      "ocarina",
    ]);
  });

  it("lets Tik join as follower on the same instrument", () => {
    const duet = patch({ instrument: "glockenspiel", with: "tik", mood: "quiet" });
    expect(duet.instrument).toBe("glockenspiel");
    expect(duet.with).toBe("tik");
    expect(duet.layers).toHaveLength(2);
    expect(duet.layers![0]!.instrument).toBe("glockenspiel");
    expect(duet.layers![0]!.role).toBe("lead");
    expect(duet.layers![1]!.instrument).toBe("glockenspiel");
    expect(duet.layers![1]!.role).toBe("accompaniment");
    expect(duet.layers![1]!.notes.length).toBeGreaterThanOrEqual(4);
    expect(duet.description).toContain("with Tik");
  });
});

describe("MusicReservations", () => {
  it("gives one instrument one leader and at most one follower", () => {
    const reservations = new MusicReservations();
    const first = reservations.reserve({ instrument: "kalimba", actor: "alder", action: "play_kalimba", startedAtMs: 1000, endsAtMs: 60000 });
    expect(first.ok).toBe(true);
    expect(reservations.reserve({ instrument: "kalimba", actor: "visitor-1", action: "play_kalimba", startedAtMs: 2000, endsAtMs: 30000 })).toEqual({
      ok: false,
      reason: "reserved",
      holder: "alder",
    });
    expect(reservations.joinFollower("kalimba", "tik", 1429)?.follower).toBe("tik");
    expect(reservations.joinFollower("kalimba", "visitor-1", 0)).toBeNull();
    expect(reservations.release("kalimba", "visitor-1")).toBe(false);
    expect(reservations.release("kalimba", "alder")).toBe(true);
    expect(reservations.isBusy("kalimba", "visitor-1")).toBe(false);
  });

  it("blocks an actor while a visitor holds the instrument and releases on expiry", () => {
    const reservations = new MusicReservations();
    expect(reservations.reserve({ instrument: "piano", actor: "visitor-1", action: "visitor_music", startedAtMs: 0, endsAtMs: 5000 }).ok).toBe(true);
    expect(reservations.reserve({ instrument: "piano", actor: "alder", action: "play_piano", startedAtMs: 1000, endsAtMs: 4000 }).ok).toBe(false);
    reservations.sweep(5000);
    expect(reservations.isBusy("piano", "alder")).toBe(false);
    expect(reservations.reserve({ instrument: "piano", actor: "alder", action: "play_piano", startedAtMs: 5000, endsAtMs: 9000 }).ok).toBe(true);
  });
});

describe("CompanionNpc duet role", () => {
  it("holds position as follower with a staggered start and leaves after the duet", () => {
    const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
    const tik = new CompanionNpc(config, new SeededRng(3));
    tik.tick(1, 1080, 1000);
    const before = tik.getState().position;
    expect(tik.startDuet("kalimba", 1429, 3000)).toEqual({ instrument: "kalimba", offset_ms: 1429, duration_ms: 3000 });
    expect(tik.getDuet()).toMatchObject({ role: "follower", instrument: "kalimba", offset_ms: 1429, playing: false });
    expect(tik.tick(1, 1081, 1000).moved).toBe(false);
    expect(tik.getState().position).toEqual(before);
    tik.tick(1, 1082, 1000);
    expect(tik.getDuet()?.playing).toBe(true);
    for (let i = 0; i < 5; i += 1) tik.tick(1, 1083 + i, 1000);
    expect(tik.getDuet()).toBeNull();
    expect(tik.isInDuet()).toBe(false);
  });

  it("does not start a duet while flipped", () => {
    const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });
    const tik = new CompanionNpc(config, new SeededRng(4));
    tik.forceFlip(1080);
    expect(tik.startDuet("kalimba", 1000, 3000)).toBeNull();
  });
});

describe("duet and instrument reservation in the engine", () => {
  it("logs leader/follower roles, timing and a two-layer artifact, then releases the instrument", () => {
    const { config, db } = makeDb();
    try {
      const events: RealtimeEvent[] = [];
      const engine = new WorldEngine(config, db, { nowMs: T0, tickMs: 1000, seed: 42 });
      engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: (event) => events.push(event) });
      engine.applyDecision(
        {
          feeling_words: "bright and social",
          thought: "Tik can tap along on the handpan.",
          moves: [
            {
              action: "play_kalimba",
              target: "sound_corner",
              params: { instrument: "kalimba", with: "handpan", bpm: 84, idea: "Two small friends" },
              why: "A duet feels right.",
              speech: null,
            },
          ],
        },
        MODEL_META,
      );
      let active = null as ReturnType<WorldEngine["getMusicReservation"]>;
      for (let i = 0; i < 90 && !active; i += 1) {
        engine.advance(2, { persistEvery: 0 });
        active = engine.getMusicReservation("kalimba");
      }
      expect(active).not.toBeNull();
      expect(active).toMatchObject({
        instrument: "kalimba",
        leader: "alder",
        follower: "tik",
        duet: true,
        follower_offset_ms: Math.round((2 * 60_000) / 84),
      });
      expect(engine.getCompanionDuet()).toMatchObject({ role: "follower", instrument: "kalimba" });
      const refused = engine.reserveMusicForVisitor("visitor-1", "kalimba", 30_000);
      expect(refused).toEqual({ ok: false, reason: "reserved", holder: "alder" });
      expect(events.some((event) => event.type === "companion" && (event.data as { reason?: string }).reason === "duet_started")).toBe(true);

      engine.advance(260, { persistEvery: 0 });
      expect(engine.getMusicReservation("kalimba")).toBeNull();
      expect(engine.getCompanionDuet()).toBeNull();
      const log = db.listActionLogs({ limit: 30 }).find((entry) => entry.action_type === "play_kalimba");
      expect(log).toBeTruthy();
      const payload = JSON.parse(log!.payload_json ?? "{}") as {
        artifact_id?: number;
        music?: {
          role?: string;
          duet?: boolean;
          instrument?: string;
          with?: string;
          follower?: string;
          follower_role?: string;
          follower_offset_ms?: number;
          follower_starts_at_ms?: number;
          reservation?: { released_at_completion?: boolean };
        };
      };
      expect(payload.music?.role).toBe("leader");
      expect(payload.music?.duet).toBe(true);
      expect(payload.music?.follower).toBe("tik");
      expect(payload.music?.follower_role).toBe("follower");
      expect(payload.music?.follower_offset_ms).toBe(Math.round((2 * 60_000) / 84));
      expect(payload.music?.follower_starts_at_ms).toBeGreaterThan(0);
      expect(payload.music?.reservation?.released_at_completion).toBe(true);
      expect(payload.artifact_id).toBeTruthy();
      const artifact = db.listArtifacts({ kind: "music_patch", limit: 5 }).find((item) => item.id === payload.artifact_id);
      expect(artifact).toBeTruthy();
      const content = JSON.parse(artifact!.content) as MusicPatchContent;
      expect(content.instrument).toBe("kalimba");
      expect(content.with).toBe("handpan");
      expect(content.layers).toHaveLength(2);
      expect(content.layers![0]!.role).toBe("lead");
      expect(content.layers![1]!.role).toBe("accompaniment");
      expect(content.layers![1]!.instrument).toBe("handpan");
      expect(engine.reserveMusicForVisitor("visitor-1", "kalimba", 30_000).ok).toBe(true);
      expect(engine.reserveMusicForVisitor("visitor-2", "kalimba", 30_000)).toEqual({
        ok: false,
        reason: "reserved",
        holder: "visitor-1",
      });
      expect(engine.releaseMusicForVisitor("visitor-1", "kalimba")).toBe(true);
    } finally {
      db.close();
    }
  });
});
