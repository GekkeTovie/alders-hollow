import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { locations, locationDescription, locationName } from "../src/lib/config";
import { WorldActionPanel } from "../src/components/WorldActionPanel";

describe("Wereldcontent: locatiebeschrijvingen", () => {
  it("heeft voor elke locatie een niet-lege beschrijving", () => {
    expect(locations.length).toBeGreaterThanOrEqual(17);
    for (const loc of locations) {
      expect(locationDescription(loc.id), loc.id).toBeTruthy();
      expect(locationDescription(loc.id).length, loc.id).toBeGreaterThan(10);
    }
  });

  it("toont de locatiebeschrijving in het wereld-paneel", () => {
    const html = renderToStaticMarkup(
      React.createElement(WorldActionPanel, {
        locationId: "terminal",
        onClose: () => undefined,
        onShowArtifacts: () => undefined,
        onFocusLocation: () => undefined,
        onFollowAlder: () => undefined,
      }),
    );
    const description = locationDescription("terminal");
    expect(locationName("terminal").length).toBeGreaterThan(0);
    expect(html).toContain(description.replace(/&/g, "&amp;"));
    expect(html).toContain("buzzing CRT monitor");
  });
});
