import { describe, expect, it } from "vitest";
import { MRI_NODE_IDS } from "@alders-hollow/shared";
import {
  ATLAS_BRAIN_BOUNDS,
  ATLAS_CALLOUT_ANCHOR,
  ATLAS_CENTER,
  ATLAS_MOBILE_VIEWBOX,
  ATLAS_NODES,
  ATLAS_RING_RADIUS,
  ATLAS_VIEWBOX,
  BRAIN_MOBILE_NODE_LAYOUT,
  BRAIN_MOBILE_VIEWBOX,
  BRAIN_NODE_LAYOUT,
  BRAIN_VIEWBOX,
  atlasLabelBox,
  atlasLeaderPath,
  atlasMobileNodes,
  atlasNodePositions,
  atlasRingPoint,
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


describe("field-atlas brain plate", () => {
  it("keeps desktop atlas labels outside the brain and inside the viewBox without overlap", () => {
    const boxes = MRI_NODE_IDS.map((id) => ({ id, box: atlasLabelBox(id) }));
    for (const { id, box } of boxes) {
      expect(box.x1, `${id} left`).toBeGreaterThanOrEqual(0);
      expect(box.x2, `${id} right`).toBeLessThanOrEqual(ATLAS_VIEWBOX.width);
      expect(box.y1, `${id} top`).toBeGreaterThanOrEqual(0);
      expect(box.y2, `${id} bottom`).toBeLessThanOrEqual(ATLAS_VIEWBOX.height);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlaps(boxes[i].box, boxes[j].box), `${boxes[i].id} ↔ ${boxes[j].id}`).toBe(false);
      }
    }
    // Side labels sit outside the execution ring (radius 282 around x=380).
    for (const id of MRI_NODE_IDS) {
      const node = ATLAS_NODES[id];
      if (node.anchor === "end") expect(atlasLabelBox(id).x2, id).toBeLessThanOrEqual(80);
      if (node.anchor === "start") expect(atlasLabelBox(id).x1, id).toBeGreaterThanOrEqual(680);
    }
  });

  it("projects every node onto the brain slice or its brainstem", () => {
    for (const id of MRI_NODE_IDS) {
      const pos = atlasNodePositions()[id];
      expect(pos.x, `${id} x`).toBeGreaterThanOrEqual(ATLAS_BRAIN_BOUNDS.x1);
      expect(pos.x, `${id} x`).toBeLessThanOrEqual(ATLAS_BRAIN_BOUNDS.x2);
      expect(pos.y, `${id} y`).toBeGreaterThanOrEqual(ATLAS_BRAIN_BOUNDS.y1);
      expect(pos.y, `${id} y`).toBeLessThanOrEqual(ATLAS_BRAIN_BOUNDS.y2);
    }
    // The town is anchored to the brainstem below the hemispheres; feelings sit in the centre.
    expect(ATLAS_NODES.the_town.x).toBe(ATLAS_CENTER.x);
    expect(ATLAS_NODES.the_town.y).toBeGreaterThan(452);
    expect(ATLAS_NODES.feelings.x).toBe(ATLAS_CENTER.x);
  });

  it("places all 10 ring stations on the ring, clockwise from the top, with a leader to the callout", () => {
    const top = atlasRingPoint(1);
    expect(top.x).toBeCloseTo(ATLAS_CENTER.x, 5);
    expect(top.y).toBeCloseTo(ATLAS_CENTER.y - ATLAS_RING_RADIUS, 5);
    const bottom = atlasRingPoint(6);
    expect(bottom.x).toBeCloseTo(ATLAS_CENTER.x, 5);
    expect(bottom.y).toBeCloseTo(ATLAS_CENTER.y + ATLAS_RING_RADIUS, 5);
    const points = Array.from({ length: 10 }, (_, i) => atlasRingPoint(i + 1));
    for (const point of points) {
      expect(Math.hypot(point.x - ATLAS_CENTER.x, point.y - ATLAS_CENTER.y)).toBeCloseTo(ATLAS_RING_RADIUS, 4);
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(ATLAS_VIEWBOX.width);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(ATLAS_VIEWBOX.height);
    }
    for (let stage = 1; stage <= 10; stage++) {
      const leader = atlasLeaderPath(stage);
      expect(leader.d.startsWith(`M ${leader.station.x.toFixed(1)} ${leader.station.y.toFixed(1)}`)).toBe(true);
      expect(leader.d.endsWith(`L ${ATLAS_CALLOUT_ANCHOR.x} ${ATLAS_CALLOUT_ANCHOR.y}`)).toBe(true);
    }
  });

  it("keeps the phone atlas nodes inside the 380-wide plate without collisions", () => {
    const nodes = atlasMobileNodes();
    for (const id of MRI_NODE_IDS) {
      const p = nodes[id];
      expect(p.x, `${id} x`).toBeGreaterThan(0);
      expect(p.x, `${id} x`).toBeLessThan(ATLAS_MOBILE_VIEWBOX.width);
      expect(p.y, `${id} y`).toBeGreaterThan(0);
      expect(p.y, `${id} y`).toBeLessThan(ATLAS_MOBILE_VIEWBOX.height);
    }
    const list = MRI_NODE_IDS.map((id) => ({ id, p: nodes[id] }));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const d = Math.hypot(list[i].p.x - list[j].p.x, list[i].p.y - list[j].p.y);
        expect(d, `${list[i].id} ↔ ${list[j].id}`).toBeGreaterThan(20);
      }
    }
  });
});
