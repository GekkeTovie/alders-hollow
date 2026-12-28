import { describe, expect, it } from "vitest";
import { WALL_ART_CAPACITY, parseWallArtResponse, wallArtSlotPose } from "../src/lib/wallArt";

function drawingContent(motif: string): string {
  return JSON.stringify({
    v: 1,
    type: "drawing",
    width: 640,
    height: 640,
    background: "#0E131F",
    motif,
    seed: 1,
    shapes: [
      { kind: "circle", cx: 320, cy: 320, r: 60, fill: "#FFB84C" },
      { kind: "bogus" },
    ],
  });
}

describe("art wall layout in The Ruins", () => {
  it("places 40 unique framed spots inside the archive room, clear of the wall props", () => {
    const poses = [];
    for (let slot = 1; slot <= WALL_ART_CAPACITY; slot += 1) {
      const pose = wallArtSlotPose(slot);
      expect(pose, `slot ${slot}`).not.toBeNull();
      poses.push(pose!);
    }
    expect(WALL_ART_CAPACITY).toBe(40);
    expect(wallArtSlotPose(0)).toBeNull();
    expect(wallArtSlotPose(41)).toBeNull();
    expect(wallArtSlotPose(1.5)).toBeNull();
    for (const pose of poses) {
      expect(pose.x - pose.width / 2).toBeGreaterThan(-5);
      expect(pose.x + pose.width / 2).toBeLessThan(5);
      expect(pose.y - pose.height / 2).toBeGreaterThan(1.06);
      expect(pose.y + pose.height / 2).toBeLessThan(3.2);
      // North wall props: bookcase x -3.2..-1.6 and filing cabinet x -1.3..1.3.
      const left = pose.x + pose.width / 2;
      const right = pose.x - pose.width / 2;
      expect(left < -3.2 || right > 1.3).toBe(true);
    }
    // Left block (1..15) sits left of the bookcase, right block (16..40) right of the cabinet.
    expect(poses[14]!.x + poses[14]!.width / 2).toBeLessThan(-3.2);
    expect(poses[15]!.x - poses[15]!.width / 2).toBeGreaterThan(1.3);
    expect(poses[39]!.x + poses[39]!.width / 2).toBeLessThan(5);
    // No two frames overlap.
    for (let i = 0; i < poses.length; i += 1) {
      for (let j = i + 1; j < poses.length; j += 1) {
        const a = poses[i]!;
        const b = poses[j]!;
        const overlapsX = Math.abs(a.x - b.x) < a.width;
        const overlapsY = Math.abs(a.y - b.y) < a.height;
        expect(overlapsX && overlapsY, `slots ${i + 1} and ${j + 1} overlap`).toBe(false);
      }
    }
  });
});

describe("parseWallArtResponse", () => {
  it("keeps valid hanging drawings, sorts them by slot and drops bad entries", () => {
    const payload = {
      v: 1,
      at: "2026-12-28T10:00:00.000Z",
      capacity: 40,
      items: [
        { id: 9, kind: "drawing", wall_slot: 5, title: "Sketch: pond", created_at: "2026-12-28T09:00:00Z", content: drawingContent("pond") },
        { id: 3, kind: "drawing", wall_slot: 2, title: "Sketch: lantern", created_at: "2026-12-28T08:00:00Z", content: drawingContent("lantern") },
        // duplicate slot
        { id: 4, kind: "drawing", wall_slot: 2, title: "Duplicate", content: drawingContent("dup") },
        // out-of-range slot
        { id: 5, kind: "drawing", wall_slot: 41, title: "Too high", content: drawingContent("high") },
        // not a drawing
        { id: 6, kind: "music_patch", wall_slot: 7, title: "Tune", content: JSON.stringify({ type: "music_patch", notes: [] }) },
        // broken JSON
        { id: 7, kind: "drawing", wall_slot: 8, title: "Broken", content: "{" },
        // missing id
        { kind: "drawing", wall_slot: 9, title: "No id", content: drawingContent("noid") },
        null,
      ],
    };
    const items = parseWallArtResponse(payload);
    expect(items.map((item) => item.slot)).toEqual([2, 5]);
    expect(items.map((item) => item.artifact_id)).toEqual([3, 9]);
    expect(items[0]).toMatchObject({ title: "Sketch: lantern", created_at: "2026-12-28T08:00:00Z" });
    expect(items[0]?.drawing.motif).toBe("lantern");
    expect(items[0]?.drawing.shapes).toHaveLength(1);
    expect(items[1]?.drawing.shapes).toHaveLength(1);
  });

  it("returns an empty list for missing or malformed payloads and caps at 40 items", () => {
    expect(parseWallArtResponse(null)).toEqual([]);
    expect(parseWallArtResponse({})).toEqual([]);
    expect(parseWallArtResponse("nope")).toEqual([]);
    const items = Array.from({ length: 45 }, (_, index) => ({
      id: index + 1,
      kind: "drawing",
      wall_slot: index + 1,
      title: `Sketch ${index + 1}`,
      content: drawingContent(`m${index + 1}`),
    }));
    const parsed = parseWallArtResponse({ items });
    expect(parsed).toHaveLength(40);
    expect(parsed[0]?.slot).toBe(1);
    expect(parsed[39]?.slot).toBe(40);
  });
});
