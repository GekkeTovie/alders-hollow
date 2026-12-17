import type { CharacterCore, CharacterSheetLine } from "@alders-hollow/shared";
import type { WorldStore } from "../contracts";

export type SheetProposalOutcome = "added" | "confirmed" | "rejected";

export interface SheetProposalResult {
  action: SheetProposalOutcome;
  reason?: string;
  line?: CharacterSheetLine;
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenSet(text: string): Set<string> {
  return new Set(normalizeText(text).split(" ").filter((w) => w.length >= 3));
}

function similarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (na === nb) return 1;
  const ta = tokenSet(a);
  const tb = tokenSet(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const t of ta) if (tb.has(t)) intersection += 1;
  return intersection / (ta.size + tb.size - intersection);
}

type SheetStore = WorldStore & {
  updateSheetLine(id: number, patch: Record<string, unknown>): void;
  insertSheetLine(input: Record<string, unknown>): CharacterSheetLine;
};

/**
 * Manages locked seed traits and self-added adaptive traits (max 15).
 * 6/30 rule: self-added traits need >= 6 confirmed cycles and are pruned after
 * 30 unconfirmed cycles. Writes both evidence_cycles and legacy evidence_nights.
 */
export class CharacterSheetManager {
  private readonly store: WorldStore;
  private readonly rules: CharacterCore["evolution_rules"];
  private readonly nowMs: () => number;

  constructor(store: WorldStore, rules: CharacterCore["evolution_rules"], options: { nowMs?: () => number } = {}) {
    this.store = store;
    this.rules = rules;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }

  private sheetStore(): SheetStore {
    return this.store as SheetStore;
  }

  lockedLines(): CharacterSheetLine[] {
    return this.store.getSheetLines({ activeOnly: true }).filter((l) => l.locked === 1);
  }

  selfAddedLines(opts: { activeOnly?: boolean } = { activeOnly: true }): CharacterSheetLine[] {
    return this.store
      .getSheetLines({ activeOnly: opts.activeOnly ?? true })
      .filter((l) => l.section === "self_added" && l.locked === 0);
  }

  activeSelfAddedCount(): number {
    return this.selfAddedLines({ activeOnly: true }).length;
  }

  private findSimilar(text: string, lines: CharacterSheetLine[]): CharacterSheetLine | undefined {
    let best: { line: CharacterSheetLine; score: number } | undefined;
    for (const line of lines) {
      const score = similarity(text, line.text);
      if (score >= 0.8 && (!best || score > best.score)) best = { line, score };
    }
    return best?.line;
  }

  /**
   * Processes a sleep proposal. Only at >= min_evidence_cycles_to_add_trait (6)
   * is an existing rule confirmed or a new rule added (max 15 active).
   */
  applyProposal(text: string, evidenceCycles: number, day: number): SheetProposalResult {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 180);
    if (clean.length < 5) return { action: "rejected", reason: "text_too_short" };
    if (!Number.isFinite(evidenceCycles) || evidenceCycles < this.rules.min_evidence_cycles_to_add_trait) {
      return { action: "rejected", reason: "insufficient_evidence" };
    }
    const cycles = Math.max(1, Math.round(evidenceCycles));
    const active = this.selfAddedLines({ activeOnly: true });
    const existingActive = this.findSimilar(clean, active);
    if (existingActive) {
      this.sheetStore().updateSheetLine(existingActive.id, {
        evidence_nights: Math.max(existingActive.evidence_nights, cycles),
        evidence_cycles: Math.max(existingActive.evidence_nights, cycles),
        last_confirmed_day: day,
      });
      const updated = this.store.getSheetLines({ activeOnly: true }).find((l) => l.id === existingActive.id);
      return { action: "confirmed", line: updated ?? existingActive };
    }

    if (active.length >= this.rules.max_self_added_traits) {
      return { action: "rejected", reason: "max_self_added_traits" };
    }

    const inactive = this.store
      .getSheetLines({ activeOnly: false })
      .filter((l) => l.section === "self_added" && l.locked === 0 && l.active === 0);
    const previous = this.findSimilar(clean, inactive);
    if (previous) {
      this.sheetStore().updateSheetLine(previous.id, {
        text: clean,
        active: 1,
        evidence_nights: Math.max(previous.evidence_nights, cycles),
        evidence_cycles: Math.max(previous.evidence_nights, cycles),
        last_confirmed_day: day,
      });
      const updated = this.store.getSheetLines({ activeOnly: true }).find((l) => l.id === previous.id);
      return { action: "added", line: updated ?? previous };
    }

    const inserted = this.sheetStore().insertSheetLine({
      section: "self_added",
      text: clean,
      locked: false,
      evidence_nights: cycles,
      evidence_cycles: cycles,
      last_confirmed_day: day,
      active: true,
      created_at: this.nowIso(),
    });
    return { action: "added", line: inserted };
  }

  /** Explicitly confirm an existing active self-added rule. */
  confirmExisting(lineId: number, day: number, evidenceCycles?: number): SheetProposalResult {
    const line = this.store.getSheetLines({ activeOnly: true }).find((l) => l.id === lineId && l.section === "self_added" && l.locked === 0);
    if (!line) return { action: "rejected", reason: "not_found" };
    const cycles =
      evidenceCycles === undefined ? line.evidence_nights : Math.max(line.evidence_nights, Math.round(evidenceCycles));
    this.sheetStore().updateSheetLine(lineId, {
      last_confirmed_day: day,
      evidence_nights: cycles,
      evidence_cycles: cycles,
    });
    const updated = this.store.getSheetLines({ activeOnly: true }).find((l) => l.id === lineId);
    return { action: "confirmed", line: updated ?? line };
  }

  /** Prune active self-added rules unconfirmed for 30 cycles. */
  pruneUnconfirmed(currentDay: number): CharacterSheetLine[] {
    const pruned: CharacterSheetLine[] = [];
    for (const line of this.selfAddedLines({ activeOnly: true })) {
      const last = line.last_confirmed_day ?? 0;
      if (currentDay - last >= this.rules.cycles_without_evidence_to_prune) {
        this.store.updateSheetLine(line.id, { active: 0 });
        pruned.push({ ...line, active: 0 });
      }
    }
    return pruned;
  }
}
