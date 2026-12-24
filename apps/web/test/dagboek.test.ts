import { describe, expect, it } from "vitest";
import type { ArtifactRecord } from "@alders-hollow/shared";
import { artifactText, buildDagboekView, sortArtifactsNewest } from "../src/components/DagboekView";

function artifact(overrides: Partial<ArtifactRecord> & Pick<ArtifactRecord, "id" | "kind" | "created_at">): ArtifactRecord {
  return {
    title: `Artifact ${overrides.id}`,
    content: "text",
    world_day: 1,
    ...overrides,
  };
}

describe("dagboek helpers", () => {
  it("sorts artifacts newest first and breaks timestamp ties by id", () => {
    const items = [
      artifact({ id: 1, kind: "diary", created_at: "2026-12-20T10:00:00.000Z" }),
      artifact({ id: 3, kind: "diary", created_at: "2026-12-22T10:00:00.000Z" }),
      artifact({ id: 2, kind: "diary", created_at: "2026-12-21T10:00:00.000Z" }),
      artifact({ id: 4, kind: "diary", created_at: "2026-12-22T10:00:00.000Z" }),
    ];
    const originalOrder = items.map((item) => item.id);
    expect(sortArtifactsNewest(items).map((item) => item.id)).toEqual([4, 3, 2, 1]);
    // The helper returns a copy and leaves the input alone.
    expect(items.map((item) => item.id)).toEqual(originalOrder);
  });

  it("reads plain diary text and JSON-wrapped text", () => {
    expect(artifactText("Day 23. A quiet night.")).toBe("Day 23. A quiet night.");
    expect(artifactText('{"text":"A wrapped page."}')).toBe("A wrapped page.");
    expect(artifactText('{"content":"Wrapped content."}')).toBe("Wrapped content.");
    expect(artifactText("  ")).toBe("");
    expect(artifactText("{not json")).toBe("{not json");
  });

  it("splits diary into the latest page and the archive, and keeps compass separate", () => {
    const diary = [
      artifact({ id: 1, kind: "diary", created_at: "2026-12-20T10:00:00.000Z" }),
      artifact({ id: 2, kind: "diary", created_at: "2026-12-21T10:00:00.000Z" }),
    ];
    const compass = [
      artifact({ id: 10, kind: "compass", created_at: "2026-12-21T10:00:00.000Z", content: "What next?" }),
      artifact({ id: 11, kind: "compass", created_at: "2026-12-22T10:00:00.000Z", content: "Where now?" }),
    ];
    const view = buildDagboekView({ diary, compass });
    expect(view.diary.map((item) => item.id)).toEqual([2, 1]);
    expect(view.compass.map((item) => item.id)).toEqual([11, 10]);
    expect(view.latestDiary?.id).toBe(2);
    expect(view.diaryArchive.map((item) => item.id)).toEqual([1]);
  });

  it("handles an empty or missing bundle", () => {
    expect(buildDagboekView(null)).toEqual({
      diary: [],
      compass: [],
      latestDiary: null,
      diaryArchive: [],
    });
    expect(buildDagboekView({ diary: [], compass: [] })).toEqual({
      diary: [],
      compass: [],
      latestDiary: null,
      diaryArchive: [],
    });
    const single = buildDagboekView({
      diary: [artifact({ id: 5, kind: "diary", created_at: "2026-12-22T10:00:00.000Z" })],
      compass: [],
    });
    expect(single.latestDiary?.id).toBe(5);
    expect(single.diaryArchive).toEqual([]);
  });
});
