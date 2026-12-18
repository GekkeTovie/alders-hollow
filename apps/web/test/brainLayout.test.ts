import { describe, expect, it } from "vitest";
import { MRI_NODE_IDS } from "@alders-hollow/shared";
import {
  BRAIN_MOBILE_NODE_LAYOUT,
  BRAIN_MOBILE_VIEWBOX,
  BRAIN_NODE_LAYOUT,
  BRAIN_VIEWBOX,
  brainEdgeCurve,
  brainLabelBox,
} from "../src/lib/brainLayout";

function overlaps(a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }) {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

describe("brain graph layout", () => {
  it("keeps every desktop label inside the viewBox without overlap", () => {
    const boxes = MRI_NODE_IDS.map((id) => ({ id, box: brainLabelBox(id) }));
    for (const { id, box } of boxes) {
      expect(box.x1, `${id} left`).toBeGreaterThanOrEqual(0);
      expect(box.x2, `${id} right`).toBeLessThanOrEqual(BRAIN_VIEWBOX.width);
      expect(box.y1, `${id} top`).toBeGreaterThanOrEqual(0);
      expect(box.y2, `${id} bottom`).toBeLessThanOrEqual(BRAIN_VIEWBOX.height);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlaps(boxes[i].box, boxes[j].box), `${boxes[i].id} ↔ ${boxes[j].id}`).toBe(false);
      }
    }
  });

  it("keeps every phone label inside the 420-wide viewBox without overlap", () => {
    const boxes = MRI_NODE_IDS.map((id) => ({ id, box: brainLabelBox(id, BRAIN_MOBILE_NODE_LAYOUT, 7.1) }));
    for (const { id, box } of boxes) {
      expect(box.x1, `${id} left`).toBeGreaterThanOrEqual(0);
      expect(box.x2, `${id} right`).toBeLessThanOrEqual(BRAIN_MOBILE_VIEWBOX.width);
      expect(box.y1, `${id} top`).toBeGreaterThanOrEqual(0);
      expect(box.y2, `${id} bottom`).toBeLessThanOrEqual(BRAIN_MOBILE_VIEWBOX.height);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlaps(boxes[i].box, boxes[j].box), `${boxes[i].id} ↔ ${boxes[j].id}`).toBe(false);
      }
    }
  });

  it("keeps the town node below the brain and every node inside its viewBox", () => {
    expect(BRAIN_NODE_LAYOUT.the_town.y).toBeGreaterThan(500);
    for (const id of MRI_NODE_IDS) {
      const node = BRAIN_NODE_LAYOUT[id];
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(BRAIN_VIEWBOX.width);
      expect(node.y).toBeGreaterThan(0);
      expect(node.y).toBeLessThan(BRAIN_VIEWBOX.height);
    }
  });

  it("draws a curve between any two nodes for the live graph", () => {
    const curve = brainEdgeCurve("memory", "the_town");
    expect(curve.d.startsWith("M 150 346")).toBe(true);
    expect(Number.isFinite(curve.midX)).toBe(true);
    expect(Number.isFinite(curve.midY)).toBe(true);
  });
});
