import { describe, expect, it } from "vitest";
import { validateHelpPayload, type HelpActionsConfig } from "@alders-hollow/shared";
import townJson from "../../server/config/town-layout.json";
import helpJson from "../../server/config/help-actions.json";
import type { TownLayout } from "@alders-hollow/shared";
import { applyBankOverlay } from "../src/lib/townOverlay";
import { INTERIORS_BY_BUILDING } from "../src/lib/interiorsConfig";
import {
  DEDICATED_VISITOR_PLACES,
  VISITOR_PLACES,
  buildVisitorHelpRequest,
  visitorHelpErrorText,
} from "../src/lib/visitorPlaces";

const town = applyBankOverlay(townJson as unknown as TownLayout) as unknown as { locations: Array<{ id: string }> };
const helpConfig = helpJson as unknown as HelpActionsConfig;

describe("visitorPlaces", () => {
  it("covers every location in the town with either a place action or a dedicated UI", () => {
    for (const location of town.locations) {
      const covered = Boolean(VISITOR_PLACES[location.id]) || Boolean(DEDICATED_VISITOR_PLACES[location.id]);
      expect(covered, `location ${location.id} has no visitor interaction`).toBe(true);
    }
  });

  it("only defines actions for real locations", () => {
    const known = new Set(town.locations.map((location) => location.id));
    for (const placeId of Object.keys(VISITOR_PLACES)) {
      expect(known.has(placeId), `unknown place ${placeId}`).toBe(true);
    }
    expect(DEDICATED_VISITOR_PLACES.shrine).toBeDefined();
    for (const placeId of Object.keys(DEDICATED_VISITOR_PLACES)) {
      expect(VISITOR_PLACES[placeId], `dedicated place ${placeId} also has a place action`).toBeUndefined();
    }
  });

  it("covers every interior room so E on a prop opens a real action", () => {
    for (const room of Object.values(INTERIORS_BY_BUILDING)) {
      expect(VISITOR_PLACES[room.building_id], `room ${room.building_id} has no visitor action`).toBeDefined();
    }
  });

  it("builds payloads that pass the server help validation for every choice", () => {
    for (const def of Object.values(VISITOR_PLACES)) {
      expect(def.choices.length).toBeGreaterThanOrEqual(2);
      expect(new Set(def.choices.map((choice) => choice.id)).size).toBe(def.choices.length);
      expect(def.verb.length).toBeGreaterThan(3);
      expect(def.submitLabel.length).toBeGreaterThan(2);
      for (const choice of def.choices) {
        const request = buildVisitorHelpRequest(def.placeId, choice.id);
        expect(request.ok, `${def.placeId}/${choice.id} failed to build`).toBe(true);
        if (!request.ok) continue;
        expect(request.kind).toBe(def.kind);
        const validation = validateHelpPayload(request.kind, request.payload, helpConfig);
        expect(validation.ok, `${def.placeId}/${choice.id}: ${validation.ok ? "" : validation.message}`).toBe(true);
        expect(def.doneTitle.length).toBeGreaterThan(3);
        expect(def.doneBody(choice).length).toBeGreaterThan(10);
      }
    }
  });

  it("appends the optional note to the payload and rejects an overlong note", () => {
    const gift = buildVisitorHelpRequest("sound_corner", "lullaby", "for the quiet hours");
    expect(gift).toEqual({
      ok: true,
      kind: "gift",
      payload: { item_nl: "a request for a slow lullaby", note: "for the quiet hours" },
    });
    const task = buildVisitorHelpRequest("kitchen_garden", "beans");
    expect(task).toEqual({ ok: true, kind: "task", payload: { task_id: "water_plants", note: "watered the bean rows" } });
    const project = buildVisitorHelpRequest("atelier", "moonmint");
    expect(project).toEqual({
      ok: true,
      kind: "project",
      payload: { project_id: "atelier_project", note: "crushed moonmint for the star map ink" },
    });
    const tooLong = buildVisitorHelpRequest("terminal", "crt", "x".repeat(300));
    expect(tooLong.ok).toBe(false);
    expect(buildVisitorHelpRequest("unknown_place", "x").ok).toBe(false);
    expect(buildVisitorHelpRequest("roost", "nope").ok).toBe(false);
  });

  it("turns server help errors into visitor-friendly English", () => {
    expect(visitorHelpErrorText("HELP_COOLDOWN", 42, "raw")).toContain("42 s");
    expect(visitorHelpErrorText("HELP_QUEUE_FULL", undefined, "raw")).toContain("queue is full");
    expect(visitorHelpErrorText("RATE_LIMITED", 5, "raw")).toContain("Too many favours");
    expect(visitorHelpErrorText(undefined, undefined, "Something broke.")).toBe("Something broke.");
  });
});
