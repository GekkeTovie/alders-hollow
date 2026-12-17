import {
  DecisionSchema,
  NEED_KEYS,
  type Decision,
  type DecisionMove,
  type NeedKey,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { AvailableAction, DecisionContext } from "../contracts";
import { describeFeeling, NEED_LABELS_NL, topNeed } from "./NeedsSystem";

const NEED_PREFERENCES: Record<NeedKey, string[]> = {
  rest: ["rest_at_roost", "stare_at_pond", "read_compass"],
  curiosity: ["run_floppy", "observe_edge", "read_compass", "draw_in_atelier", "patch_synth"],
  social: ["reply_to_offering", "inspect_shrine", "use_payphone", "help_tik"],
  expression: ["draw_in_atelier", "write_mini_code", "play_piano", "patch_synth", "speak_aloud"],
  quiet: ["stare_at_pond", "read_compass", "observe_edge", "play_piano", "rest_at_roost"],
};

const WHY_BY_NEED: Record<NeedKey, string> = {
  rest: "Mijn ogen worden zwaar; ik heb rust nodig.",
  curiosity: "Er blijft iets aan de rand te onderzoeken.",
  social: "De stilte duurt nu lang genoeg.",
  expression: "Gedachten blijven hangen tot ik ze vorm geef.",
  quiet: "Te veel prikkels; ik zoek stilte op.",
};

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function trimWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, maxWords).join(" ");
}

function actionKey(action: string, target: string | null): string {
  return `${action}@${target ?? ""}`;
}

function cleanText(value: string, max = 180): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function requestedCreativeFor(message: string): "draw_in_atelier" | "write_mini_code" | "patch_synth" | null {
  const lower = message.toLowerCase();
  if (/(teken|schets|schilder|draw|illustr)/.test(lower)) return "draw_in_atelier";
  if (/(code|program|brouwsel|script|html)/.test(lower)) return "write_mini_code";
  if (/(muziek|klank|synth|melodie|lied|toon)/.test(lower)) return "patch_synth";
  return null;
}

function offeringReplySpeech(name: string, message: string): string {
  const cleanName = cleanText(name, 40) || "bezoeker";
  const lower = message.toLowerCase();
  if (/(teken|schets|schilder|draw|illustr)/.test(lower)) return `Ik heb je briefje gelezen, ${cleanName}. Ik teken het voor je.`;
  if (/(code|program|brouwsel|script|html)/.test(lower)) return `Ik heb je briefje gelezen, ${cleanName}. Ik knutsel er iets in de terminal bij.`;
  if (/(muziek|klank|synth|melodie|lied|toon)/.test(lower)) return `Ik heb je briefje gelezen, ${cleanName}. Ik zoek er een klank bij.`;
  return `Ik heb je briefje gelezen, ${cleanName}. Ik neem het mee de nacht in.`;
}

function motifFromMessage(message: string): string {
  const clean = cleanText(message, 120);
  const lower = clean.toLowerCase();
  if (lower.includes("maan") && lower.includes("vijver")) return "de maan boven de vijver";
  const match = clean.match(/(?:teken(?:en)?|schets(?:en)?|schilder(?:en)?)\s+(.{3,44})/i);
  if (match?.[1]) return cleanText(match[1].replace(/[?.!]+$/g, ""), 44);
  return cleanText(clean, 44) || "een briefje op het altaar";
}

function creativeParams(action: string, requestMessage: string | undefined): Record<string, unknown> {
  if (!requestMessage) return {};
  if (action === "draw_in_atelier") return { motif: motifFromMessage(requestMessage) };
  if (action === "write_mini_code") return { idea: cleanText(requestMessage, 48) };
  if (action === "patch_synth") return { mood: cleanText(requestMessage, 48) };
  return {};
}

/**
 * Deterministische terugvalplanner. Kiest 1-3 geldige acties uit available_actions
 * op basis van de hoogste behoeftes en recente herhaling.
 */
export class Autopilot {
  constructor(private readonly config: AppConfig) {}

  chooseDecision(context: DecisionContext): Decision | null {
    if (context.sleeping) return null;
    const available = context.available_actions;
    if (available.length === 0) return null;

    const nonWalk = available.filter((a) => a.kind !== "walk");
    const pool = nonWalk.length > 0 ? nonWalk : available;

    // Score elke kandidaat-actie op basis van de behoeftes.
    const availableByAction = new Map<string, AvailableAction>();
    for (const item of pool) {
      if (!availableByAction.has(item.action)) availableByAction.set(item.action, item);
    }

    const recent = context.recent_moves;
    const recentActions = recent.map((m) => m.action_type);
    const scores = new Map<string, number>();

    const sortedNeeds = [...NEED_KEYS].sort((a, b) => context.needs[b] - context.needs[a]);

    for (const need of sortedNeeds) {
      const value = context.needs[need];
      const prefs = NEED_PREFERENCES[need];
      for (let i = 0; i < prefs.length; i += 1) {
        const actionId = prefs[i]!;
        const action = availableByAction.get(actionId);
        if (!action) continue;
        const base = value * (1 - i * 0.11);
        scores.set(actionId, (scores.get(actionId) ?? 0) + Math.max(0.02, base));
      }
    }

    // Deterministische creatieve rotatie: tekenen, code en klank krijgen elk hun beurt
    // wanneer expressie meespeelt, zodat de fallback niet eenzijdig één atelier vult.
    const creativeRotation = ["draw_in_atelier", "write_mini_code", "patch_synth"] as const;
    const featuredCreative = creativeRotation[Math.floor(context.world_minute / 45) % creativeRotation.length]!;
    if (availableByAction.has(featuredCreative)) {
      const expressionWeight = Math.max(0.25, context.needs.expression);
      scores.set(featuredCreative, (scores.get(featuredCreative) ?? 0) + 0.18 * expressionWeight);
    }

    // Sociale en zorgbonussen.
    if (availableByAction.has("help_tik") && context.companion.mode === "flipped") {
      scores.set("help_tik", (scores.get("help_tik") ?? 0) + 0.35);
    }
    if (availableByAction.has("reply_to_offering") && context.active_requests.length > 0) {
      scores.set("reply_to_offering", (scores.get("reply_to_offering") ?? 0) + 0.45);
    }
    if (availableByAction.has("rest_at_roost") && context.needs.rest >= 0.7) {
      scores.set("rest_at_roost", (scores.get("rest_at_roost") ?? 0) + 0.25);
    }

    // Recente herhaling afstraffen.
    for (const actionId of scores.keys()) {
      let penalty = 0;
      for (let i = 0; i < recentActions.length; i += 1) {
        if (recentActions[i] === actionId) penalty += i < 3 ? 0.22 : 0.08;
      }
      scores.set(actionId, (scores.get(actionId) ?? 0) - penalty);
    }

    // Acties zonder score krijgen een kleine basiskans zodat er altijd iets te kiezen valt.
    const candidates = [...availableByAction.values()]
      .map((action, index) => ({
        action,
        score: (scores.get(action.action) ?? 0.01) + (action.action === "walk_to" ? 0 : 0.001),
        index,
      }))
      .sort((a, b) => b.score - a.score || a.index - b.index);

    const strongest = topNeed(context.needs).value;
    const desiredCount = Math.min(3, Math.max(1, pool.length >= 2 ? (strongest >= 0.5 ? 3 : 2) : 1));

    const chosen: AvailableAction[] = [];
    const seenActions = new Set<string>();
    const seenTargets = new Set<string>();

    // Zorg eerst dat een dringend briefje of omgerolde Tik voorgaat.
    const urgent = candidates.find(
      (c) =>
        (c.action.action === "reply_to_offering" && context.active_requests.length > 0) ||
        (c.action.action === "help_tik" && context.companion.mode === "flipped"),
    );
    if (urgent) {
      chosen.push(urgent.action);
      seenActions.add(urgent.action.action);
      seenTargets.add(actionKey(urgent.action.action, urgent.action.target));
    }

    // Als een briefje om een schepping vraagt, plan die direct na het antwoord in.
    const firstRequest = context.active_requests[0];
    if (urgent?.action.action === "reply_to_offering" && firstRequest) {
      const wanted = requestedCreativeFor(firstRequest.message);
      const creative = wanted ? availableByAction.get(wanted) : undefined;
      if (creative && !seenActions.has(creative.action)) {
        chosen.push(creative);
        seenActions.add(creative.action);
        seenTargets.add(actionKey(creative.action, creative.target));
      }
    }

    for (const candidate of candidates) {
      if (chosen.length >= desiredCount) break;
      const a = candidate.action;
      if (seenActions.has(a.action)) continue;
      const targetKey = actionKey(a.action, a.target);
      if (seenTargets.has(targetKey)) continue;
      chosen.push(a);
      seenActions.add(a.action);
      seenTargets.add(targetKey);
    }

    if (chosen.length === 0) return null;

    const primaryNeed = topNeed(context.needs).key;
    const moves: DecisionMove[] = chosen.map((action, index) => {
      let why = WHY_BY_NEED[primaryNeed];
      let params: Record<string, unknown> = {};
      let speech: string | null = null;
      if (action.action === "reply_to_offering") {
        why = "Er ligt een briefje dat om een antwoord vraagt.";
        const request = firstRequest;
        if (request) {
          params = { offering_id: request.id, task: cleanText(request.message, 180) };
          speech = offeringReplySpeech(request.visitor_name, request.message);
        }
      } else if (action.action === "help_tik") {
        why = "Tik ligt weer op zijn rug; dat laat ik zo niet.";
      } else if (index > 0) {
        why = `Daarna trekt ${NEED_LABELS_NL[pickSecondaryNeed(context, index)]} weer.`;
      }
      if (["draw_in_atelier", "write_mini_code", "patch_synth"].includes(action.action) && firstRequest) {
        const creative = creativeParams(action.action, firstRequest.message);
        if (Object.keys(creative).length > 0) params = { ...params, ...creative };
        if (requestedCreativeFor(firstRequest.message) === action.action) why = "Het briefje vroeg erom; ik maak er iets voor.";
      }
      return {
        action: action.action,
        target: action.target,
        params,
        why: trimWords(why, 24),
        speech,
      };
    });

    const feeling =
      context.feeling_words && countWords(context.feeling_words) <= 12
        ? context.feeling_words
        : describeFeeling(context.mood, context.energy);
    const thoughtBase = `Mijn ${NEED_LABELS_NL[primaryNeed]} trekt. Ik kijk wat de nacht vraagt en begin klein.`;
    const thought = trimWords(thoughtBase, 25);

    const parsed = DecisionSchema.safeParse({
      feeling_words: trimWords(feeling, 12),
      thought,
      moves,
    });
    return parsed.success ? parsed.data : null;
  }
}

function pickSecondaryNeed(context: DecisionContext, offset: number): NeedKey {
  const sorted = [...NEED_KEYS].sort((a, b) => context.needs[b] - context.needs[a]);
  return sorted[Math.min(sorted.length - 1, offset)] ?? sorted[0]!;
}

export function chooseFallbackDecision(config: AppConfig, context: DecisionContext): Decision | null {
  return new Autopilot(config).chooseDecision(context);
}
