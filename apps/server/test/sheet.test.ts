import { describe, expect, it } from "vitest";
import { CharacterSheetManager } from "../src/brain/CharacterSheetManager";
import { makeConfig, makeStore } from "./helpers/brainTestUtils";

describe("CharacterSheetManager (6/30-regels)", () => {
  it("laadt de gelockte regels uit config en begint zonder self-added regels", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new CharacterSheetManager(store, config.character.evolution_rules);
    const locked = manager.lockedLines();
    const expected =
      config.character.character_sheet_locked.core.length +
      config.character.character_sheet_locked.drives.length +
      config.character.character_sheet_locked.quirks.length +
      config.character.character_sheet_locked.fears.length;
    expect(locked).toHaveLength(expected);
    expect(locked.every((l) => l.locked === 1 && l.active === 1)).toBe(true);
    expect(manager.selfAddedLines()).toHaveLength(0);
  });

  it("weigert een self-added regel met minder dan 6 bevestigde cycli", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new CharacterSheetManager(store, config.character.evolution_rules);
    const result = manager.applyProposal("Ik zoek rust bij het water als het druk wordt.", 5, 1);
    expect(result.action).toBe("rejected");
    expect(result.reason).toBe("insufficient_evidence");
    expect(manager.activeSelfAddedCount()).toBe(0);
    expect(store.getSheetLines({ activeOnly: false }).filter((l) => l.section === "self_added")).toHaveLength(0);
  });

  it("voegt een regel toe bij 6 cycli en bevestigt hem daarna zonder duplicaat", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new CharacterSheetManager(store, config.character.evolution_rules, { nowMs: () => 1_700_000_000_000 });
    const first = manager.applyProposal("Ik zoek rust bij het water als het druk wordt.", 6, 10);
    expect(first.action).toBe("added");
    expect(first.line).toMatchObject({
      section: "self_added",
      locked: 0,
      evidence_nights: 6,
      last_confirmed_day: 10,
      active: 1,
    });
    expect(manager.activeSelfAddedCount()).toBe(1);

    const second = manager.applyProposal("Ik zoek rust bij water als het druk wordt.", 8, 12);
    expect(second.action).toBe("confirmed");
    expect(second.line?.id).toBe(first.line?.id);
    expect(second.line?.last_confirmed_day).toBe(12);
    expect(second.line?.evidence_nights).toBe(8);
    expect(manager.activeSelfAddedCount()).toBe(1);
  });

  it("bevestigt alleen bij genoeg bewijs en bewaakt het maximum van 15 self-added regels", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new CharacterSheetManager(store, config.character.evolution_rules);
    const topics = [
      "water", "piano", "code", "tekenen", "fluiten", "stenen", "lantaarn", "paden", "letters",
      "sterren", "modder", "koper", "inkt", "schaduw", "wolken", "regen",
    ];
    for (let i = 0; i < 15; i += 1) {
      const result = manager.applyProposal(`Gewoonte ${i}: ik kies telkens voor ${topics[i]}.`, 6, i + 1);
      expect(result.action).toBe("added");
    }
    expect(manager.activeSelfAddedCount()).toBe(15);
    const sixteenth = manager.applyProposal(`Gewoonte 15: ik kies telkens voor ${topics[15]}.`, 6, 20);
    expect(sixteenth.action).toBe("rejected");
    expect(sixteenth.reason).toBe("max_self_added_traits");
    expect(manager.activeSelfAddedCount()).toBe(15);
  });

  it("prunet een self-added regel na 30 cycli zonder bevestiging en laat de gelockte regels staan", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new CharacterSheetManager(store, config.character.evolution_rules);
    const lockedCount = manager.lockedLines().length;
    const added = manager.applyProposal("Ik word rustig van tellen.", 6, 10);
    expect(added.action).toBe("added");

    expect(manager.pruneUnconfirmed(39)).toHaveLength(0); // 29 dagen sinds bevestiging
    expect(manager.activeSelfAddedCount()).toBe(1);
    expect(manager.pruneUnconfirmed(40)).toHaveLength(1); // 30 cycli zonder bevestiging
    expect(manager.activeSelfAddedCount()).toBe(0);
    expect(manager.pruneUnconfirmed(70)).toHaveLength(0); // niet nogmaals
    const allSelf = manager.selfAddedLines({ activeOnly: false });
    expect(allSelf).toHaveLength(1);
    expect(allSelf[0]?.active).toBe(0);
    expect(manager.lockedLines()).toHaveLength(lockedCount);
  });

  it("een bevestiging verlengt de levensduur met 30 cycli", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new CharacterSheetManager(store, config.character.evolution_rules);
    const added = manager.applyProposal("Ik kijk vaak naar de rand van de wereld.", 6, 5);
    expect(added.action).toBe("added");
    expect(manager.pruneUnconfirmed(34)).toHaveLength(0); // 29 dagen
    const confirmed = manager.confirmExisting(added.line!.id, 34, 6);
    expect(confirmed.action).toBe("confirmed");
    expect(manager.pruneUnconfirmed(63)).toHaveLength(0); // 29 dagen na bevestiging
    expect(manager.activeSelfAddedCount()).toBe(1);
    expect(manager.pruneUnconfirmed(64)).toHaveLength(1); // 30 dagen na bevestiging
    expect(manager.activeSelfAddedCount()).toBe(0);
  });

  it("heractiveert een geprunede regel als hetzelfde patroon opnieuw 6 cycli bevestigd wordt", () => {
    const config = makeConfig();
    const store = makeStore(config);
    const manager = new CharacterSheetManager(store, config.character.evolution_rules);
    const first = manager.applyProposal("Ik zoek stilte bij de vijver.", 6, 1);
    expect(first.action).toBe("added");
    expect(manager.pruneUnconfirmed(31)).toHaveLength(1);
    expect(manager.activeSelfAddedCount()).toBe(0);
    const again = manager.applyProposal("Ik zoek stilte bij de vijver.", 7, 40);
    expect(again.action).toBe("added");
    expect(again.line?.id).toBe(first.line?.id);
    expect(again.line?.active).toBe(1);
    expect(again.line?.last_confirmed_day).toBe(40);
    expect(manager.selfAddedLines({ activeOnly: false })).toHaveLength(1);
  });
});
