import { describe, expect, it } from "vitest";
import { MRI_NODE_IDS, V21_PALETTE_HEXES } from "@alders-hollow/shared";
import {
  ASSET_STATUS_UI,
  CATEGORY_UI,
  MRI_CENTER,
  MRI_NODE_POSITIONS,
  SOURCE_UI,
  STORAGE_SLOT_UI,
  SYNAPSE_UI,
  UI_PALETTE,
  UI_PALETTE_HEXES,
  assetStatusUi,
  brainSignalSuffix,
  categoryUi,
  doubleSynapsePaths,
  edgeEncoding,
  effectModifierLines,
  effectRemainingMs,
  formatRemaining,
  nodeEncoding,
  normalizeRecallStrip,
  partitionUi,
  recallBlockHeight,
  recallBlockLevel,
  recallStripTotal,
  ringStageAngle,
  ringStageLabel,
  ringStagePoint,
  sourceUi,
  synapseCurve,
  synapseUi,
} from "../src/lib/v21Ui";

describe("v2.1 colorblind-safe UI palette", () => {
  it("covers all six mandatory hexes and keeps the shared palette", () => {
    expect(UI_PALETTE_HEXES).toEqual(V21_PALETTE_HEXES);
    expect(UI_PALETTE_HEXES).toEqual(["#0E131F", "#0E0B08", "#FFB84C", "#C1762F", "#38BDF8", "#A78BFA"]);
    expect(UI_PALETTE.amber).toBe("#FFB84C");
    expect(UI_PALETTE.cyan).toBe("#38BDF8");
    expect(UI_PALETTE.violet).toBe("#A78BFA");
  });

  it("double-encodes every item category with color, symbol, pattern and label", () => {
    const rows = Object.values(CATEGORY_UI);
    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((row) => row.color)).size).toBe(5);
    expect(new Set(rows.map((row) => row.symbol)).size).toBe(5);
    expect(rows.every((row) => row.label.length > 0)).toBe(true);
    expect(categoryUi("potion_concoction")).toMatchObject({ label: "Potion", symbol: "flask", pattern: "double" });
    expect(categoryUi("unknown")).toMatchObject({ label: "Item", symbol: "mote" });
  });

  it("double-encodes sources, storage slots, asset status and partitions in English", () => {
    expect(sourceUi("visitor_gift").label).toBe("Visitor Gift");
    expect(sourceUi("tik_gift").label).toBe("Gift from Tik");
    expect(sourceUi("brewed").label).toBe("Brewed by Alder");
    expect(Object.values(SOURCE_UI).every((row) => row.label.length > 0)).toBe(true);
    expect(STORAGE_SLOT_UI.satchel.label).toBe("Satchel");
    expect(STORAGE_SLOT_UI.roost_shelf.label).toBe("Roost Shelf");
    expect(STORAGE_SLOT_UI.atelier_bench.label).toBe("Atelier Bench");
    expect(STORAGE_SLOT_UI.world_placed.label).toBe("Placed in the World");
    const statuses = Object.values(ASSET_STATUS_UI);
    expect(statuses).toHaveLength(5);
    expect(new Set(statuses.map((row) => row.symbol)).size).toBeGreaterThan(2);
    expect(assetStatusUi("ready").label).toBe("3D model ready");
    expect(assetStatusUi("placeholder").label).toBe("Alchemy icon");
    expect(partitionUi("maker_interaction").label).toBe("Maker interaction");
    expect(partitionUi("episodic").label).toBe("Episodic");
  });

  it("keeps the three synapse encodings double-coded", () => {
    expect(SYNAPSE_UI.engine).toMatchObject({ label: "HIS ENGINE (NO AI)", color: "#FFB84C", lineStyle: "solid", icon: "gear" });
    expect(SYNAPSE_UI.ai).toMatchObject({ label: "AN AI CALL", color: "#38BDF8", lineStyle: "double", icon: "spark" });
    expect(SYNAPSE_UI.stopped).toMatchObject({
      label: "STOPPED / BLOCKED",
      color: "#A78BFA",
      lineStyle: "dashed",
      icon: "stop",
    });
    expect(synapseUi("ai").lineStyle).toBe("double");
    expect(synapseUi("weird").icon).toBe("gear");
    expect(
      edgeEncoding({
        from: "decision",
        to: "actions",
        mode: "ai",
        color: "#38BDF8",
        icon: "spark",
        line_style: "double",
        active: true,
      }),
    ).toMatchObject({ color: "#38BDF8", symbol: "spark", lineStyle: "double" });
    expect(
      edgeEncoding({
        from: "decision",
        to: "actions",
        mode: "engine",
        color: "bad",
        icon: "gear",
        line_style: "solid",
        active: false,
      }).color,
    ).toBe("#FFB84C");
  });
});

describe("v2.1 MRI geometry", () => {
  it("places the 10 ring stages clockwise from the top", () => {
    const top = ringStagePoint(1);
    expect(top.x).toBeCloseTo(MRI_CENTER.x, 4);
    expect(top.y).toBeLessThan(MRI_CENTER.y);
    const right = ringStagePoint(4);
    expect(right.x).toBeGreaterThan(MRI_CENTER.x);
    const bottom = ringStagePoint(6);
    expect(bottom.y).toBeGreaterThan(MRI_CENTER.y);
    expect(ringStageAngle(1)).toBeCloseTo(-Math.PI / 2, 6);
    expect(ringStageLabel(1)).toBe("SOMETHING HAPPENS");
    expect(ringStageLabel(4)).toBe("DECIDES (AI OR AUTOPILOT)");
    expect(ringStageLabel(10)).toBe("SLEEP (ONCE A CYCLE)");
    expect(ringStageLabel(99)).toBe("SLEEP (ONCE A CYCLE)");
  });

  it("defines a distinct node position and encoding for every MRI node", () => {
    expect(MRI_NODE_IDS).toHaveLength(12);
    const coords = new Set<string>();
    for (const id of MRI_NODE_IDS) {
      const point = MRI_NODE_POSITIONS[id];
      expect(point).toBeDefined();
      coords.add(`${point.x},${point.y}`);
      expect(nodeEncoding(id).symbol.length).toBeGreaterThan(0);
    }
    expect(coords.size).toBe(12);
    expect(nodeEncoding("decision")).toMatchObject({ color: "#38BDF8", symbol: "spark" });
    expect(nodeEncoding("autopilot")).toMatchObject({ color: "#FFB84C", symbol: "gear" });
    expect(nodeEncoding("feelings").symbol).toBe("heart");
  });

  it("builds Bézier synapses and parallel double curves", () => {
    const from = MRI_NODE_POSITIONS.attention;
    const to = MRI_NODE_POSITIONS.decision;
    const curve = synapseCurve(from, to);
    expect(curve.d.startsWith("M ")).toBe(true);
    expect(curve.d).toContain(" Q ");
    expect(Number.isFinite(curve.mid.x)).toBe(true);
    expect(Number.isFinite(curve.mid.y)).toBe(true);
    const [first, second] = doubleSynapsePaths(from, to);
    expect(first.d).not.toBe(second.d);
    expect(first.d).not.toBe(curve.d);
    const straight = synapseCurve({ x: 100, y: 100 }, { x: 200, y: 100 }, 0, 0);
    expect(straight.mid.x).toBeCloseTo(150, 1);
    expect(straight.mid.y).toBeCloseTo(100, 1);
  });
});

describe("v2.1 memory recall strip and effects", () => {
  it("normalizes a 30-day recall strip and encodes levels with height and markers", () => {
    const strip = normalizeRecallStrip([1, 2, 7, -3]);
    expect(strip).toHaveLength(30);
    expect(strip.slice(0, 5)).toEqual([1, 2, 7, 0, 0]);
    expect(normalizeRecallStrip(null).every((value) => value === 0)).toBe(true);
    expect(recallBlockLevel(0)).toBe(0);
    expect(recallBlockLevel(1)).toBe(1);
    expect(recallBlockLevel(2)).toBe(2);
    expect(recallBlockLevel(4)).toBe(3);
    expect(recallBlockLevel(9)).toBe(4);
    expect(recallBlockHeight(0)).toBeLessThan(recallBlockHeight(2));
    expect(recallBlockHeight(4)).toBe(100);
    expect(recallStripTotal([1, 2, 7])).toBe(10);
  });

  it("formats effect modifiers and remaining time in English", () => {
    expect(
      effectModifierLines({
        need_deltas: { quiet: 0.16, rest: -0.1 },
        mood_delta: 0.06,
        focus_boost: 0.25,
      }),
    ).toEqual(["Quiet +16%", "Rest -10%", "Mood +6%", "Focus +25%"]);
    expect(effectModifierLines({})).toEqual([]);
    expect(effectModifierLines(null)).toEqual([]);
    expect(effectRemainingMs("2026-12-17T12:10:00.000Z", Date.parse("2026-12-17T12:00:00.000Z"))).toBe(600000);
    expect(effectRemainingMs(null, 0)).toBe(0);
    expect(formatRemaining(600000)).toBe("10m 00s");
    expect(formatRemaining(45000)).toBe("45s");
    expect(formatRemaining(3720000)).toBe("1h 02m");
    expect(formatRemaining(0)).toBe("expired");
    expect(formatRemaining(-5)).toBe("expired");
  });

  it("shows one consistent live status on /brain", () => {
    expect(brainSignalSuffix(null, "connecting")).toBe(" · Waiting for live signal");
    expect(brainSignalSuffix(null, "poll")).toBe(" · Waiting for live signal");
    expect(brainSignalSuffix(null, "offline")).toBe(" · Waiting for live signal");
    expect(brainSignalSuffix(null, "websocket")).toBe("");
    expect(brainSignalSuffix("ai", "websocket")).toBe(` · Signal: ${synapseUi("ai").label}`);
    expect(brainSignalSuffix("engine", "poll")).toBe(` · Signal: ${synapseUi("engine").label}`);
  });
});
