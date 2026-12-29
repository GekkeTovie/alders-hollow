import { describe, expect, it } from "vitest";
import { notebookPlaceStatusText, notebookTone } from "../src/lib/notebook";

describe("Golf 7 — notebook HUD helpers", () => {
  it("formats the status of a fixed place", () => {
    expect(notebookPlaceStatusText({ status: "home" })).toBe("at its fixed place");
    expect(notebookPlaceStatusText({ status: "moved" })).toBe("not on its fixed place");
    expect(notebookPlaceStatusText({ status: "carried" })).toBe("carried");
    expect(notebookPlaceStatusText({ status: "worn" })).toBe("worn by Alder");
  });

  it("gives moved and returned notes different tones", () => {
    expect(notebookTone("moved")).toContain("amber");
    expect(notebookTone("returned")).toContain("emerald");
    expect(notebookTone("moved")).not.toBe(notebookTone("returned"));
  });
});
