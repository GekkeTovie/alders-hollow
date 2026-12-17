import { describe, expect, it } from "vitest";
import { InterestManager } from "../src/brain/InterestManager";
import { FakeBrainStore } from "./helpers/brainFakeStore";

describe("InterestManager (interest -> hobby -> mastery -> faded)", () => {
  it("doorloopt de hele levenscyclus met momentum en faded na 7 dagen zonder aanraking", () => {
    const store = new FakeBrainStore();
    const manager = new InterestManager(store);

    expect(manager.touch("tekenen", 1, 1).stage).toBe("interest");
    expect(manager.touch("tekenen", 2, 1).stage).toBe("interest");
    expect(manager.touch("tekenen", 3, 1).stage).toBe("hobby");
    expect(manager.touch("tekenen", 4, 1).stage).toBe("hobby");
    expect(manager.touch("tekenen", 5, 1).stage).toBe("hobby");
    expect(manager.touch("tekenen", 6, 1).stage).toBe("hobby");
    const mastery = manager.touch("tekenen", 7, 1);
    expect(mastery.stage).toBe("mastery");
    expect(mastery.momentum).toBe(7);
    expect(mastery.last_touched_day).toBe(7);

    const afterOneIdleNight = manager.consolidateDay(8, {});
    const interest = afterOneIdleNight.find((i) => i.topic === "tekenen");
    expect(interest?.momentum).toBe(6.5);
    expect(interest?.stage).toBe("hobby");

    const faded = manager.consolidateDay(14, {}).find((i) => i.topic === "tekenen");
    expect(faded?.last_touched_day).toBe(7);
    expect(faded?.stage).toBe("faded");

    const revived = manager.touch("tekenen", 15, 1);
    expect(revived.stage).toBe("interest");
    expect(revived.last_touched_day).toBe(15);
    expect(JSON.parse(revived.history_json).length).toBeGreaterThan(5);
  });

  it("bouwt momentum op uit dagactiviteiten en fadet daarna", () => {
    const store = new FakeBrainStore();
    const manager = new InterestManager(store);
    const day1 = manager.consolidateDay(1, { tekenen: 2 }).find((i) => i.topic === "tekenen");
    expect(day1?.stage).toBe("interest");
    expect(day1?.momentum).toBeGreaterThan(1);
    const day2 = manager.consolidateDay(2, { tekenen: 2 }).find((i) => i.topic === "tekenen");
    expect(day2?.stage).toBe("interest");
    const day3 = manager.consolidateDay(3, { tekenen: 2 }).find((i) => i.topic === "tekenen");
    expect(day3?.stage).toBe("hobby");
    manager.consolidateDay(4, { tekenen: 2 });
    manager.consolidateDay(5, { tekenen: 2 });
    const day6 = manager.consolidateDay(6, { tekenen: 2 }).find((i) => i.topic === "tekenen");
    expect(day6?.stage).toBe("mastery");

    for (let day = 7; day <= 12; day += 1) {
      const row = manager.consolidateDay(day, {}).find((i) => i.topic === "tekenen");
      expect(row?.stage).not.toBe("faded");
    }
    const faded = manager.consolidateDay(13, {}).find((i) => i.topic === "tekenen");
    expect(faded?.stage).toBe("faded");
  });

  it("telt een thema niet dubbel als touch() en consolidateDay() op dezelfde dag draaien", () => {
    const store = new FakeBrainStore();
    const manager = new InterestManager(store);
    manager.touch("piano", 5, 1);
    const after = manager.consolidateDay(5, { piano: 3 }).find((i) => i.topic === "piano");
    expect(after?.momentum).toBe(1);
    expect(after?.last_touched_day).toBe(5);
    expect(after?.stage).toBe("interest");
  });
});
