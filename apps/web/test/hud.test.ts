import { describe, expect, it } from "vitest";
import type { MissingNeed, NeedMeta, Needs } from "@alders-hollow/shared";
import {
  NEED_ORDER,
  alderStatusLabel,
  buildHudNeeds,
  formatWorldClockLabel,
  helpQueueLabel,
  helpStatusLabel,
  missingSummary,
  speechVisible,
} from "../src/lib/hud";

const needs: Needs = {
  rest: 0.85,
  curiosity: 0.55,
  social: 0.25,
  expression: 0.7,
  quiet: 0.9,
  food: 0.1,
  stimulation: 0.6,
};

describe("hud-helpers", () => {
  it("keeps the fixed order of the seven needs", () => {
    expect(NEED_ORDER).toEqual(["rest", "curiosity", "social", "expression", "quiet", "food", "stimulation"]);
  });

  it("builds seven English HUD needs with fallback values", () => {
    const hud = buildHudNeeds(needs);
    expect(hud.map((item) => item.key)).toEqual(NEED_ORDER);
    expect(hud).toHaveLength(7);
    expect(hud[0]).toMatchObject({ key: "rest", label: "Rest", percent: 85, value: 0.85, threshold: 0.3, missing: false });
    expect(hud[2]).toMatchObject({ key: "social", label: "Social", percent: 25, missing: true });
    expect(hud[5]).toMatchObject({ key: "food", label: "Food", percent: 10, missing: true });
    expect(hud[6]).toMatchObject({ key: "stimulation", label: "Stimulation", percent: 60, missing: false });
  });

  it("uses need_meta when present and keeps the order", () => {
    const meta: NeedMeta[] = [
      {
        key: "stimulation",
        label: "Stimulation",
        short: "restless",
        value: 0.22,
        percent: 22,
        threshold: 0.35,
        missing: true,
        speech: "I am bored.",
      },
      {
        key: "food",
        label: "Food",
        short: "hungry",
        value: 0.8,
        percent: 80,
        threshold: 0.2,
        missing: false,
        speech: "I am hungry.",
      },
    ];
    const hud = buildHudNeeds(needs, meta);
    expect(hud.map((item) => item.key)).toEqual(NEED_ORDER);
    const food = hud.find((item) => item.key === "food");
    expect(food).toMatchObject({ label: "Food", percent: 80, value: 0.8, threshold: 0.2, missing: false });
    const stim = hud.find((item) => item.key === "stimulation");
    expect(stim).toMatchObject({ label: "Stimulation", percent: 22, value: 0.22, threshold: 0.35, missing: true });
    const rest = hud.find((item) => item.key === "rest");
    expect(rest).toMatchObject({ percent: 85, threshold: 0.3, missing: false });
  });

  it("describes what Alder needs in English", () => {
    expect(missingSummary([])).toBe("Alder needs nothing right now.");
    const missing = [
      { key: "food", label: "Food" },
      { key: "stimulation", label: "Stimulation" },
    ] as MissingNeed[];
    expect(missingSummary(missing)).toBe("Alder needs: Food, Stimulation.");
  });

  it("maps help statuses to English labels", () => {
    expect(helpStatusLabel("queued")).toBe("Queued");
    expect(helpStatusLabel("active")).toBe("Active");
    expect(helpStatusLabel("completed")).toBe("Completed");
    expect(helpStatusLabel("expired")).toBe("Expired");
    expect(helpStatusLabel("cancelled")).toBe("Cancelled");
    expect(helpStatusLabel("unknown")).toBe("unknown");
  });

  it("formats the world clock with the day in English", () => {
    expect(formatWorldClockLabel("11:55", 3)).toBe("Day 3 · 11:55");
    expect(formatWorldClockLabel("07:05", 1)).toBe("Day 1 · 07:05");
    expect(formatWorldClockLabel("25:99", 2)).toBe("Day 2 · 25:99");
    expect(formatWorldClockLabel("nonsense", 4)).toBe("Day 4");
    expect(formatWorldClockLabel(null, 4)).toBe("Day 4");
    expect(formatWorldClockLabel("12:00", 0)).toBe("Day 1 · 12:00");
    expect(formatWorldClockLabel("12:00", Number.NaN)).toBe("Day 1 · 12:00");
  });

  it("decides whether an utterance is still visible", () => {
    const now = Date.parse("2026-12-17T12:00:00.000Z");
    expect(speechVisible(null, null, now)).toBe(false);
    expect(speechVisible("   ", null, now)).toBe(false);
    expect(speechVisible("Hello", null, now)).toBe(true);
    expect(speechVisible("Hello", "2026-12-17T12:00:05.000Z", now)).toBe(true);
    expect(speechVisible("Hello", "2026-12-17T12:00:00.000Z", now)).toBe(false);
    expect(speechVisible("Hello", "2026-12-17T11:59:55.000Z", now)).toBe(false);
    expect(speechVisible("Hello", "not-a-date", now)).toBe(true);
  });

  it("formats the help queue in English", () => {
    expect(helpQueueLabel({ active: 1, queued: 2, limit: 5 })).toBe("1 active · 2 queued (max 5)");
    expect(helpQueueLabel({ active: 0, queued: 0, limit: 3 })).toBe("0 active · 0 queued (max 3)");
  });

  it("builds the bottom-center status pill copy", () => {
    expect(alderStatusLabel({ sleeping: true, action: "sleep_roost", label: "" })).toBe("Alder is fast asleep");
    expect(alderStatusLabel({ sleeping: false, action: "brew_potion", label: "Alder is brewing at the Atelier" })).toBe(
      "Alder is brewing at the Atelier",
    );
    expect(alderStatusLabel({ sleeping: false, action: "walk", label: "" })).toBe("Alder is busy");
    expect(alderStatusLabel({ sleeping: false, action: null, label: "" })).toBe("Alder is having a think");
  });
});
