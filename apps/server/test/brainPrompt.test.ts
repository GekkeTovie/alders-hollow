import { describe, expect, it } from "vitest";
import type { DecisionContext } from "../src/contracts";
import { PromptBuilder } from "../src/brain/PromptBuilder";
import { makeConfig, makeContext, makeStore } from "./helpers/brainTestUtils";

interface PromptPayload {
  locatie: string;
  ritme: { fase: string; label: string; activiteit: number; venster: string; uitleg: string };
  kaart: {
    huidige_locatie: string;
    positie: { x: number; z: number } | null;
    zones: { id: string; naam: string; open: boolean; toekomst: string | null }[];
    locaties: { id: string; naam: string; x: number; z: number; zone: string | null; acties: string[] }[];
    waypoints: { id: string; naam: string; x: number; z: number }[];
    paden: Record<string, string[]>;
    afgesloten_zones: { id: string; naam: string; toekomst: string | null }[];
    globale_acties?: unknown;
  };
  toestand: {
    needs: Record<string, number>;
    tekorten: { behoefte: string; zin: string }[];
    schaal: string;
  };
  herinneringen: unknown[];
  feiten?: { ref: string; soort: string; samenvatting: string }[];
  opgevraagde_details?: { ref: string; soort: string; detail: string }[];
  causale_hints?: unknown;
  overtuigingen?: unknown;
  recente_uitspraken: string[];
  recente_motieven: string[];
  recente_creaties: unknown[];
  interesses: unknown[];
  beschikbare_acties?: unknown;
}

/** Context waarin alle acties (ook offering- en Tik-acties) beschikbaar zijn. */
function fullContext(config: ReturnType<typeof makeConfig>): DecisionContext {
  const base = makeContext(config);
  return {
    ...base,
    companion: { ...base.companion, mode: "flipped" },
  };
}

describe("PromptBuilder", () => {
  it("bouwt een KV-cache-vriendelijke statische system-prefix met karakterblad, vrije loop en lookup", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const ctx = fullContext(config);
    const messages = builder.buildDecisionMessages(ctx);
    const system = messages[0]?.content ?? "";

    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.role).toBe("user");
    expect(system).toContain("Je bent Alder. Je beslist zelf wat je doet.");
    expect(system).toContain("Kies 1 tot 3 opeenvolgende moves uit de kaart");
    expect(system).toContain("walk_to (of roam)");
    expect(system).toContain("open: false");
    expect(system).toContain("lookup");
    expect(system).toContain("opgevraagde_details");
    expect(system).toContain("samenvattingen");
    expect(system).toContain("automatische piloot");
    for (const line of config.character.character_sheet_locked.core) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.drives) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.quirks) expect(system).toContain(line);
    for (const line of config.character.character_sheet_locked.fears) expect(system).toContain(line);
    expect(system).toContain("feeling_words");
    expect(system).toContain("thought");
    expect(system).toContain("moves");
    expect(system).toContain("0 (groot tekort)");
    expect(system).toContain("nooit null");
    expect(system).toContain("recente_uitspraken");
    expect(system).toContain("recente_motieven");
    expect(system).toContain("nachtmarkt");
    expect(system).toContain("Ritme: je wordt rond 15:00 wakker");
    expect(system).toContain("schemering en nacht steeds actiever");
    expect(system).toContain("[motif]");
    expect(system).toContain("[idea,name]");

    const user = messages[1]?.content ?? "";
    const payload = JSON.parse(user) as PromptPayload;
    expect(payload.locatie).toBe("roost");
    expect(payload.ritme.venster).toBe("wakker 15:00–08:00");
    expect(payload.ritme.fase).toBe("nacht");
    expect(payload.ritme.activiteit).toBeGreaterThan(0.9);
    expect(payload.ritme.uitleg).toContain("actiever");
    expect(payload.beschikbare_acties).toBeUndefined();
    expect(payload.kaart).toBeDefined();
    expect(payload.kaart.huidige_locatie).toBe("roost");
    expect(payload.kaart.positie).toEqual({ x: 0, z: -12 });

    // Volledige open kaart: 14 locaties, 15 open waypoints, 29 open knooppunten en alle paden.
    expect(payload.kaart.locaties).toHaveLength(14);
    expect(payload.kaart.locaties.map((l) => l.id)).toContain("night_market");
    expect(payload.kaart.locaties.map((l) => l.id)).toContain("dark_grove");
    for (const loc of payload.kaart.locaties) {
      expect(loc.acties.length).toBeGreaterThanOrEqual(4);
      expect(loc.acties.length).toBeLessThanOrEqual(8);
      for (const line of loc.acties) expect(line).toMatch(/^[a-z0-9_]+: .+ \(\d+s\)/);
    }
    expect(payload.kaart.waypoints).toHaveLength(15);
    const waypointIds = payload.kaart.waypoints.map((w) => w.id);
    expect(waypointIds).toEqual(expect.arrayContaining(["west_meadow", "north_fields", "east_fields", "south_shore"]));
    for (const lockedGate of ["orchard_gate", "clock_yard", "marsh_edge", "ridge_path"]) {
      expect(waypointIds).not.toContain(lockedGate);
      expect(payload.kaart.paden[lockedGate]).toBeUndefined();
    }
    const openNodeIds = new Set([
      ...payload.kaart.locaties.map((l) => l.id),
      ...payload.kaart.waypoints.map((w) => w.id),
    ]);
    expect(openNodeIds.size).toBe(29);
    expect(Object.keys(payload.kaart.paden).sort()).toEqual([...openNodeIds].sort());
    for (const [from, neighbours] of Object.entries(payload.kaart.paden)) {
      expect(openNodeIds.has(from)).toBe(true);
      for (const to of neighbours) expect(openNodeIds.has(to)).toBe(true);
    }

    // Zones: een open binnenring en vier afgesloten toekomstzones.
    expect(payload.kaart.zones).toHaveLength(5);
    expect(payload.kaart.zones.find((z) => z.id === "hearth_ring")?.open).toBe(true);
    expect(payload.kaart.afgesloten_zones.map((z) => z.id).sort()).toEqual([
      "clockmaker_yard",
      "observatory_ridge",
      "reed_marsh",
      "sunken_orchard",
    ]);
    for (const zone of payload.kaart.afgesloten_zones) expect(zone.toekomst).toBeTruthy();

    // Alle 80 locatieacties en alle 6 globale acties staan in de prompt.
    const actieText = payload.kaart.locaties.map((l) => l.acties.join("\n")).join("\n");
    const allLocationActionIds = config.town.locations.flatMap((loc) => loc.actions.map((a) => a.id));
    expect(allLocationActionIds).toHaveLength(80);
    for (const id of allLocationActionIds) expect(actieText).toContain(`${id}:`);
    const globalText = JSON.stringify(payload.kaart.globale_acties ?? "");
    for (const globalId of ["help_tik", "speak_aloud", "stretch_wings", "hum_low", "tidy_pouch", "watch_sky_briefly"]) {
      expect(globalText, `globale actie ${globalId} in de prompt`).toContain(globalId);
    }

    // Overige context blijft aanwezig en compact.
    expect(payload.toestand.needs).toMatchObject({ rest: 0.7, food: 0.5, stimulation: 0.45 });
    expect(Object.keys(payload.toestand.needs)).toHaveLength(7);
    expect(payload.toestand.schaal).toContain("0 = groot tekort");
    expect(Array.isArray(payload.toestand.tekorten)).toBe(true);
    expect(Array.isArray(payload.recente_uitspraken)).toBe(true);
    expect(Array.isArray(payload.recente_motieven)).toBe(true);
    expect(payload.opgevraagde_details).toBeUndefined();
    expect(user).toContain("Kun je een tekening van de maan maken?");
    expect(user).toContain("Het water bij de vijver bracht rust.");
    // De volledige kaart met 86 acties blijft binnen een begrensd budget.
    expect(builder.estimateTokens(messages)).toBeLessThan(5000);
    expect(builder.estimateTokens(messages)).toBeGreaterThan(500);
  });

  it("geeft in de context een compact ritme mee dat van ontwaken naar nacht actiever wordt", () => {
    const config = makeConfig();
    const builder = new PromptBuilder(config, makeStore(config));
    const wake = JSON.parse(
      builder.buildDecisionMessages(makeContext(config, { world_minute: 15 * 60 + 30, clock: "15:30" }))[1]?.content ?? "",
    ) as PromptPayload;
    const dusk = JSON.parse(
      builder.buildDecisionMessages(makeContext(config, { world_minute: 18 * 60, clock: "18:00" }))[1]?.content ?? "",
    ) as PromptPayload;
    const night = JSON.parse(
      builder.buildDecisionMessages(makeContext(config, { world_minute: 21 * 60 + 14, clock: "21:14" }))[1]?.content ?? "",
    ) as PromptPayload;
    const sleep = JSON.parse(
      builder.buildDecisionMessages(makeContext(config, { world_minute: 12 * 60, clock: "12:00" }))[1]?.content ?? "",
    ) as PromptPayload;
    expect(wake.ritme).toMatchObject({ fase: "laatste_daglicht", venster: "wakker 15:00–08:00" });
    expect(dusk.ritme.fase).toBe("schemering");
    expect(night.ritme.fase).toBe("nacht");
    expect(wake.ritme.activiteit).toBeLessThan(dusk.ritme.activiteit);
    expect(dusk.ritme.activiteit).toBeLessThan(night.ritme.activiteit);
    expect(night.ritme.activiteit).toBeGreaterThan(0.9);
    expect(sleep.ritme).toMatchObject({ fase: "slaap", activiteit: 0 });
    expect(sleep.ritme.uitleg).toContain("15:00");
  });

  it("houdt de system-prefix identiek tussen verschillende dynamische contexten en bevat geen klok/tijdstempel", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const ctxA = makeContext(config);
    const ctxB = makeContext(config, {
      world_day: 9,
      world_minute: 3 * 60 + 33,
      clock: "03:33",
      location: "pond",
      nearby: ["sound_corner", "shrine", "lookout"],
      needs: { rest: 0.9, curiosity: 0.1, social: 0.05, expression: 0.8, quiet: 0.1, food: 0.6, stimulation: 0.5 },
      mood: -0.4,
      energy: -0.8,
      feeling_words: "moe en stil",
      active_requests: [],
      recent_moves: [],
    });
    const a = builder.buildDecisionMessages(ctxA);
    const b = builder.buildDecisionMessages(ctxB);

    expect(a[0]?.content).toBe(b[0]?.content);
    expect(a[1]?.content).not.toBe(b[1]?.content);
    const system = a[0]?.content ?? "";
    expect(system).not.toContain("21:14");
    expect(system).not.toContain("03:33");
    expect(system).not.toMatch(/\b202[0-9]-\d\d-\d\d\b/);
  });

  it("neemt actieve self-added regels op in de system-prefix zonder de gelockte regels te verliezen", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    store.insertSheetLine({ section: "self_added", text: "Ik tel graag kleine herhalingen.", active: true });
    const messages = builder.buildDecisionMessages(makeContext(config));
    const system = messages[0]?.content ?? "";
    expect(system).toContain("Ik tel graag kleine herhalingen.");
    expect(system).toContain("## Zelf toegevoegd");
    expect(system).toContain(config.character.character_sheet_locked.core[0]!);
  });

  it("neemt tekorten, recente uitspraken en recente motieven op in de dynamische prompt", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    store.insertArtifact({ kind: "drawing", title: "Schets: de oude stenen brug", content: JSON.stringify({ type: "drawing", motif: "de oude stenen brug" }), world_day: 2 });
    store.insertActionLog({ world_day: 3, world_minute: 1290, action_type: "speak_aloud", speech: "De nacht is stil.", decision_source: "small_model" });
    const ctx = makeContext(config);
    ctx.needs = { ...ctx.needs, food: 0.2, social: 0.1, quiet: 0.5 };
    const user = builder.buildDecisionMessages(ctx)[1]?.content ?? "";
    const payload = JSON.parse(user) as PromptPayload;
    expect(payload.toestand.tekorten.map((t) => t.behoefte)).toEqual(["social", "food"]);
    expect(payload.toestand.tekorten[0]?.zin).toBe("Ik mis bezoek.");
    expect(payload.toestand.tekorten[1]?.zin).toBe("Ik heb honger.");
    expect(payload.recente_uitspraken).toEqual(["De nacht is stil."]);
    expect(payload.recente_motieven).toContain("de oude stenen brug");
  });

  it("gebruikt korte samenvattingen met refs voor herinneringen en feiten in plaats van volledige dumps", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const longText = "De maan boven de vijver bracht me terug naar de oude stenen brug waar ik vroeger elke nacht naar de sterren keek en tekende.";
    const ctx = makeContext(config, {
      retrieved_memories: [{ ref: "m:12", kind: "discovery", summary: `${longText.slice(0, 130)}…`, strength: 0.8 }],
      retrieved_facts: [
        { ref: "b:3", kind: "belief", summary: "Stilte helpt me denken." },
        { ref: "s:4", kind: "sheet", summary: "Ik teken graag bij het water." },
        { ref: "c:stare_at_pond@pond", kind: "causal", summary: "Staren bij de vijver tilt mijn stemming op." },
      ],
      looked_up_details: undefined,
    });
    const payload = JSON.parse(builder.buildDecisionMessages(ctx)[1]?.content ?? "") as PromptPayload;
    expect(payload.herinneringen).toEqual([{ ref: "m:12", soort: "discovery", samenvatting: expect.any(String) }]);
    const mem = payload.herinneringen[0] as { samenvatting: string };
    expect(mem.samenvatting.length).toBeLessThanOrEqual(140);
    expect(payload.feiten).toEqual([
      { ref: "b:3", soort: "belief", samenvatting: "Stilte helpt me denken." },
      { ref: "s:4", soort: "sheet", samenvatting: "Ik teken graag bij het water." },
      { ref: "c:stare_at_pond@pond", soort: "causal", samenvatting: "Staren bij de vijver tilt mijn stemming op." },
    ]);
    expect(payload.causale_hints).toBeUndefined();
    expect(payload.overtuigingen).toBeUndefined();
    expect(payload.opgevraagde_details).toBeUndefined();
    const user = JSON.stringify(payload);
    expect(user).not.toContain("Staren bij de vijver: tilt mijn stemming omhoog.");
  });

  it("toont opgevraagde_details alleen na een lookup, begrensd op 3 en 400 tekens", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const detail = "Volledige herinnering: ".concat("x".repeat(600));
    const ctx = makeContext(config, {
      looked_up_details: [{ ref: "m:12", kind: "memory", detail }],
    });
    const payload = JSON.parse(builder.buildDecisionMessages(ctx)[1]?.content ?? "") as PromptPayload;
    expect(payload.opgevraagde_details).toHaveLength(1);
    expect(payload.opgevraagde_details![0]).toMatchObject({ ref: "m:12", soort: "memory" });
    expect(payload.opgevraagde_details![0]!.detail.length).toBeLessThanOrEqual(400);
    expect(payload.opgevraagde_details![0]!.detail.length).toBeGreaterThan(20);
  });

  it("bouwt een compacte slaapprompt met alleen patronen van >=6 en een statische prefix", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const builder = new PromptBuilder(config, store);
    const input = {
      day: 4,
      daybook: ["21:00 stare_at_pond @ pond — Het water trok me."],
      patterns: [
        { action_type: "stare_at_pond", count: 7, days: 4 },
        { action_type: "speak_aloud", count: 2, days: 2 },
      ],
      beliefs: [{ text: "Stilte helpt me denken.", confidence: 0.6, evidence: 2 }],
      compass: "Waarom keer ik terug naar het water?",
      candidate_memories: ["Het water bracht rust."],
    };
    const a = builder.buildSleepMessages(input);
    const b = builder.buildSleepMessages({ ...input, day: 11, daybook: ["03:00 observe_edge @ lookout"] });
    const system = a[0]?.content ?? "";
    const user = a[1]?.content ?? "";

    expect(a[0]?.content).toBe(b[0]?.content);
    expect(system).toContain(config.character.character_sheet_locked.core[0]!);
    expect(system).toContain("sheet_proposal");
    expect(system).toContain("evidence_cycles");
    expect(system).toContain("Antwoord UITSLUITEND met geldig JSON volgens het schema");
    expect(system).not.toContain("dag 4");
    expect(system).not.toContain("21:00");
    expect(user).toContain("stare_at_pond");
    expect(user).toContain('"count":7');
    expect(user).not.toContain("speak_aloud");
    expect(builder.estimateTokens(a)).toBeLessThan(2200);
  });
});
