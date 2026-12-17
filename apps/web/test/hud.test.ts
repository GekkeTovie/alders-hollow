import { describe, expect, it } from "vitest";
import type { MissingNeed, NeedMeta, Needs } from "@alders-hollow/shared";
import {
  NEED_ORDER,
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
  it("houdt de vaste volgorde van de zeven behoeften aan", () => {
    expect(NEED_ORDER).toEqual(["rest", "curiosity", "social", "expression", "quiet", "food", "stimulation"]);
  });

  it("bouwt zeven HUD-behoeften met terugvalwaarden", () => {
    const hud = buildHudNeeds(needs);
    expect(hud.map((item) => item.key)).toEqual(NEED_ORDER);
    expect(hud).toHaveLength(7);
    expect(hud[0]).toMatchObject({ key: "rest", label: "Rust", percent: 85, value: 0.85, threshold: 0.3, missing: false });
    expect(hud[2]).toMatchObject({ key: "social", label: "Sociaal", percent: 25, missing: true });
    expect(hud[5]).toMatchObject({ key: "food", label: "Voeding", percent: 10, missing: true });
    expect(hud[6]).toMatchObject({ key: "stimulation", label: "Prikkels", percent: 60, missing: false });
  });

  it("gebruikt need_meta als die aanwezig is en houdt de volgorde vast", () => {
    const meta: NeedMeta[] = [
      {
        key: "stimulation",
        label: "Prikkels",
        short: "prikkels",
        value: 0.22,
        percent: 22,
        threshold: 0.35,
        missing: true,
        speech: "Ik verveel me.",
      },
      {
        key: "food",
        label: "Voeding",
        short: "voeding",
        value: 0.8,
        percent: 80,
        threshold: 0.2,
        missing: false,
        speech: "Ik heb honger.",
      },
    ];
    const hud = buildHudNeeds(needs, meta);
    expect(hud.map((item) => item.key)).toEqual(NEED_ORDER);
    const food = hud.find((item) => item.key === "food");
    expect(food).toMatchObject({ label: "Voeding", percent: 80, value: 0.8, threshold: 0.2, missing: false });
    const stim = hud.find((item) => item.key === "stimulation");
    expect(stim).toMatchObject({ label: "Prikkels", percent: 22, value: 0.22, threshold: 0.35, missing: true });
    const rest = hud.find((item) => item.key === "rest");
    expect(rest).toMatchObject({ percent: 85, threshold: 0.3, missing: false });
  });

  it("beschrijft wat Alder mist", () => {
    expect(missingSummary([])).toBe("Alder heeft nu niets nodig.");
    const missing = [
      { key: "food", label: "Voeding" },
      { key: "stimulation", label: "Prikkels" },
    ] as MissingNeed[];
    expect(missingSummary(missing)).toBe("Alder mist: Voeding, Prikkels.");
  });

  it("vertaalt hulpstatussen naar het Nederlands", () => {
    expect(helpStatusLabel("queued")).toBe("In de rij");
    expect(helpStatusLabel("active")).toBe("Bezig");
    expect(helpStatusLabel("completed")).toBe("Afgerond");
    expect(helpStatusLabel("expired")).toBe("Verlopen");
    expect(helpStatusLabel("cancelled")).toBe("Geannuleerd");
    expect(helpStatusLabel("onbekend")).toBe("onbekend");
  });

  it("formatteert de wereldklok met dag", () => {
    expect(formatWorldClockLabel("11:55", 3)).toBe("Dag 3 · 11:55");
    expect(formatWorldClockLabel("07:05", 1)).toBe("Dag 1 · 07:05");
    expect(formatWorldClockLabel("25:99", 2)).toBe("Dag 2 · 25:99");
    expect(formatWorldClockLabel("onzin", 4)).toBe("Dag 4");
    expect(formatWorldClockLabel(null, 4)).toBe("Dag 4");
    expect(formatWorldClockLabel("12:00", 0)).toBe("Dag 1 · 12:00");
    expect(formatWorldClockLabel("12:00", Number.NaN)).toBe("Dag 1 · 12:00");
  });

  it("bepaalt of een uitspraak nog zichtbaar is", () => {
    const now = Date.parse("2026-12-17T12:00:00.000Z");
    expect(speechVisible(null, null, now)).toBe(false);
    expect(speechVisible("   ", null, now)).toBe(false);
    expect(speechVisible("Hallo", null, now)).toBe(true);
    expect(speechVisible("Hallo", "2026-12-17T12:00:05.000Z", now)).toBe(true);
    expect(speechVisible("Hallo", "2026-12-17T12:00:00.000Z", now)).toBe(false);
    expect(speechVisible("Hallo", "2026-12-17T11:59:55.000Z", now)).toBe(false);
    expect(speechVisible("Hallo", "geen-datum", now)).toBe(true);
  });

  it("formatteert de hulpwachtrij", () => {
    expect(helpQueueLabel({ active: 1, queued: 2, limit: 5 })).toBe("1 bezig · 2 in de rij (max 5)");
    expect(helpQueueLabel({ active: 0, queued: 0, limit: 3 })).toBe("0 bezig · 0 in de rij (max 3)");
  });
});
