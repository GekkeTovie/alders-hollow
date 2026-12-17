import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { CompanionNpc } from "../src/sim/CompanionNpc";
import { SeededRng } from "../src/sim/rng";

const config = loadConfig({ env: { LLM_ENABLED: "false" }, doNotLoadEnvFile: true });

describe("CompanionNpc (Tik)", () => {
  it("start zwerfbereid en beweegt over de waypoint_graph", () => {
    const tik = new CompanionNpc(config, new SeededRng(123));
    const start = tik.getState();
    expect(start.id).toBe("tik");
    expect(start.name).toBe("Tik");
    expect(start.color).toBe("#C88A3B");
    expect(start.mode).toBe("roaming");
    expect(["shrine", "roost"]).toContain(start.location);
    let moved = false;
    for (let i = 0; i < 120; i += 1) {
      const res = tik.tick(1, 1080 + i * 0.08, 1000);
      if (res.moved) moved = true;
    }
    expect(moved).toBe(true);
    const later = tik.getState();
    expect(later.position.x !== start.position.x || later.position.z !== start.position.z || later.location !== start.location).toBe(true);
  });

  it("rolt met kans per minuut om en blijft liggen tot hulp", () => {
    const tik = new CompanionNpc(config, () => 0);
    let flippedNow = false;
    for (let i = 0; i < 59; i += 1) {
      const res = tik.tick(1, 1080 + i, 1000);
      flippedNow = flippedNow || res.flippedNow;
      expect(tik.isFlipped()).toBe(false);
    }
    const sixtieth = tik.tick(1, 1139, 1000);
    expect(sixtieth.flippedNow).toBe(true);
    expect(tik.isFlipped()).toBe(true);
    const state = tik.getState();
    expect(state.mode).toBe("flipped");
    expect(state.flipped_since_minute).not.toBeNull();
    expect(state.target_location).toBeNull();

    // Beweegt niet meer terwijl hij op zijn rug ligt.
    const posFlipped = { ...state.position };
    for (let i = 0; i < 20; i += 1) {
      const res = tik.tick(1, 1140 + i, 1000);
      expect(res.moved).toBe(false);
      expect(res.flippedNow).toBe(false);
    }
    expect(tik.getState().position).toEqual(posFlipped);

    expect(tik.helpUp()).toBe(true);
    expect(tik.isFlipped()).toBe(false);
    expect(tik.getState().mode).toBe("roaming");
    expect(tik.helpUp()).toBe(false);
  });

  it("flipt niet bij een hoge random waarde en forceFlip werkt eenmalig", () => {
    const tik = new CompanionNpc(config, () => 0.99);
    for (let i = 0; i < 180; i += 1) {
      const res = tik.tick(1, 1080 + i * 0.5, 1000);
      expect(res.flippedNow).toBe(false);
    }
    expect(tik.isFlipped()).toBe(false);
    expect(tik.forceFlip(1200)).toBe(true);
    expect(tik.isFlipped()).toBe(true);
    expect(tik.forceFlip(1201)).toBe(false);
  });

  it("hervat een opgeslagen staat", () => {
    const rng = new SeededRng(7);
    const tik = new CompanionNpc(config, rng);
    for (let i = 0; i < 50; i += 1) tik.tick(1, 1080 + i, 1000);
    const saved = tik.getState();
    const restored = new CompanionNpc(config, new SeededRng(8), saved);
    expect(restored.getState()).toEqual(saved);
  });
});
