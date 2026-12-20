import { describe, expect, it } from "vitest";
import type { MusicPatchContent } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import {
  createArtifactDraft,
  generateMusicPatchContent,
  normalizeInstrument,
} from "../src/sim/ArtifactGenerator";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

function patch(params: Record<string, unknown>, extra: { seed?: number; avoidMotifs?: string[] } = {}): MusicPatchContent {
  return generateMusicPatchContent({
    seed: extra.seed ?? 1234,
    palette: config.town.palette,
    params,
    avoidMotifs: extra.avoidMotifs,
  });
}

describe("music tools: multi-instrument patches", () => {
  it("normalizes instrument names and aliases", () => {
    expect(normalizeInstrument("kalimba")).toBe("kalimba");
    expect(normalizeInstrument("Frame Drum")).toBe("frame_drum");
    expect(normalizeInstrument("glock")).toBe("glockenspiel");
    expect(normalizeInstrument("bells")).toBe("glockenspiel");
    expect(normalizeInstrument("flute")).toBe("ocarina");
    expect(normalizeInstrument("unknown thing")).toBeNull();
  });

  it("uses the instrument tone and clamps bpm", () => {
    const kalimba = patch({ instrument: "kalimba", bpm: 500 });
    expect(kalimba.instrument).toBe("kalimba");
    expect(kalimba.wave).toBe("triangle");
    expect(kalimba.bpm).toBe(110);
    expect(kalimba.filterHz).toBeGreaterThanOrEqual(900);
    expect(kalimba.filterHz).toBeLessThanOrEqual(1800);
    expect(kalimba.notes.length).toBeGreaterThanOrEqual(8);
    expect(kalimba.notes.length).toBeLessThanOrEqual(12);
    expect(kalimba.description).toMatch(/^A short piece on kalimba in /);
    expect(kalimba.description).toContain("110 bpm");
    expect(kalimba.description).not.toMatch(/\b(Een|op|gefilterd|mineur|dorisch)\b/);

    const handpan = patch({ instrument: "handpan", tempo: 10 });
    expect(handpan.instrument).toBe("handpan");
    expect(handpan.wave).toBe("sine");
    expect(handpan.bpm).toBe(50);
  });

  it("honours a mood, key and motif", () => {
    const calm = patch({ instrument: "ocarina", mood: "calm and quiet" });
    expect(calm.root).toBe("A");
    expect(calm.scale).toBe("minor pentatonic");
    const bright = patch({ instrument: "glockenspiel", key: "G major" });
    expect(bright.root).toBe("G");
    expect(bright.scale).toBe("major pentatonic");
    const motif = patch({ instrument: "kalimba", motif: [0, 2, 4, 2, 0, 3] });
    expect(motif.notes.length).toBe(12);
    expect(motif.notes[0]!.step).toBe(0);
    for (const note of motif.notes) {
      expect(note.step).toBeLessThanOrEqual(31);
      expect(note.freq).toBeGreaterThan(60);
      expect(note.freq).toBeLessThan(2500);
    }
  });

  it("adds a second instrument layer for a duet", () => {
    const duet = patch({ instrument: "kalimba", with: "handpan", mood: "quiet" });
    expect(duet.instrument).toBe("kalimba");
    expect(duet.with).toBe("handpan");
    expect(duet.layers).toBeDefined();
    expect(duet.layers!.length).toBe(2);
    expect(duet.layers![0]!.instrument).toBe("kalimba");
    expect(duet.layers![0]!.role).toBe("lead");
    expect(duet.layers![1]!.instrument).toBe("handpan");
    expect(duet.layers![1]!.role).toBe("accompaniment");
    expect(duet.layers![1]!.wave).toBe("sine");
    expect(duet.layers![1]!.notes.length).toBeGreaterThanOrEqual(4);
    expect(duet.layers![0]!.notes).toEqual(duet.notes);
    expect(duet.description).toContain("duet on kalimba with handpan");
    expect(duet.description).not.toMatch(/\b(Een|op|gefilterd)\b/);
  });

  it("ignores a second instrument equal to the lead", () => {
    const solo = patch({ instrument: "kalimba", with: "kalimba" });
    expect(solo.with).toBeUndefined();
    expect(solo.layers).toBeUndefined();
    expect(solo.description).not.toContain("duet");
  });

  it("avoids the last instrument/key combo and last instrument", () => {
    const first = patch({ instrument: "kalimba", mood: "calm" }, { seed: 77 });
    const comboToken = `combo:${first.instrument}|${first.root}|${first.scale}`;
    const second = patch(
      { instrument: "kalimba", mood: "calm" },
      { seed: 77, avoidMotifs: [comboToken, `instrument:${first.instrument}`] },
    );
    expect(`${second.instrument}|${second.root}|${second.scale}`).not.toBe(
      `${first.instrument}|${first.root}|${first.scale}`,
    );

    const generic = generateMusicPatchContent({
      seed: 77,
      palette: config.town.palette,
      params: { idea: "Fresh tune" },
      avoidMotifs: ["instrument:kalimba"],
    });
    expect(generic.instrument).toBeDefined();
    expect(generic.instrument).not.toBe("kalimba");
  });

  it("creates an English Sound patch draft", () => {
    const draft = createArtifactDraft("music_patch", {
      seed: 9,
      palette: config.town.palette,
      params: { instrument: "frame_drum", with: "ocarina" },
    });
    expect(draft.kind).toBe("music_patch");
    expect(draft.title.startsWith("Sound patch: ")).toBe(true);
    const parsed = JSON.parse(draft.content) as MusicPatchContent;
    expect(parsed.type).toBe("music_patch");
    expect(parsed.instrument).toBe("frame_drum");
    expect(parsed.with).toBe("ocarina");
  });
});
