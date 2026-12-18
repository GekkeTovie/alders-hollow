import {
  DecisionSchema,
  NEED_KEYS,
  allActionDefs,
  type ActionDef,
  type Decision,
  type DecisionMove,
  type NeedKey,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { AvailableAction, DecisionContext } from "../contracts";
import { CODE_IDEA_POOL, MOTIF_POOL, MUSIC_NAME_POOL } from "./ArtifactGenerator";
import { describeFeeling, missingNeeds, pickReaction, stableHash, topNeed } from "./NeedsSystem";

const NEED_PREFERENCES: Record<NeedKey, string[]> = {
  rest: ["rest_at_roost", "stare_at_pond", "watch_water", "read_compass"],
  curiosity: ["browse_stall", "read_archive", "explore_grove", "observe_sky", "study_patterns", "run_floppy", "observe_edge", "read_compass"],
  social: ["reply_to_offering", "inspect_shrine", "use_payphone", "help_tik", "listen_owls"],
  expression: ["draw_in_atelier", "write_mini_code", "play_piano", "patch_synth", "speak_aloud", "tend_garden"],
  quiet: ["stare_at_pond", "watch_water", "listen_under_bridge", "listen_owls", "read_compass", "observe_edge", "play_piano"],
  food: ["eat_snack", "tend_garden"],
  stimulation: ["browse_stall", "play_piano", "patch_synth", "draw_in_atelier", "tend_garden", "explore_grove", "map_stars", "count_lanterns"],
};

const WHY_BY_NEED: Record<NeedKey, string> = {
  rest: "Mijn ogen worden zwaar; ik heb rust nodig.",
  curiosity: "Er blijft iets aan de rand te onderzoeken.",
  social: "De stilte duurt nu lang genoeg; ik mis bezoek.",
  expression: "Gedachten blijven hangen tot ik ze vorm geef.",
  quiet: "Te veel prikkels; ik zoek stilte op.",
  food: "Mijn maag knort; ik moet iets eten.",
  stimulation: "De nacht is te leeg; ik verveel me.",
};

type WeatherContext = DecisionContext & {
  weather_kind?: string;
  weather_prev?: string | null;
  weather_blend?: number;
  temperature_c?: number;
};

const WEATHER_KINDS = new Set([
  "clear",
  "partly_cloudy",
  "overcast",
  "mist",
  "drizzle",
  "rain",
  "thunderstorm",
]);

const INDOOR_WEATHER_ACTIONS = new Set([
  "enter_building",
  "draw_in_atelier",
  "write_mini_code",
  "patch_synth",
  "read_archive",
  "read_compass",
  "use_payphone",
  "brew_potion",
  "craft_at_station",
]);

const OUTDOOR_WEATHER_ACTIONS = new Set([
  "stare_at_pond",
  "watch_water",
  "explore_grove",
  "observe_sky",
  "listen_under_bridge",
  "map_stars",
  "count_lanterns",
  "observe_edge",
  "browse_stall",
  "listen_owls",
  "tend_garden",
]);

interface WeatherConditions {
  kind: string;
  wet: boolean;
  cold: boolean;
}

interface WeatherLine {
  thought: string;
  why: string;
}

function weatherConditions(context: DecisionContext): WeatherConditions {
  const ctx = context as WeatherContext;
  const rawLabel = String(ctx.weather_kind ?? ctx.weather ?? "")
    .trim()
    .toLowerCase();
  const normalized = rawLabel.replace(/[\s-]+/g, "_");
  let kind = WEATHER_KINDS.has(normalized) ? normalized : "";
  if (!kind) {
    if (/thunder|storm|onweer/.test(rawLabel)) kind = "thunderstorm";
    else if (/drizzle|motregen|miez/.test(rawLabel)) kind = "drizzle";
    else if (/rain|regen/.test(rawLabel)) kind = "rain";
    else if (/mist|fog/.test(rawLabel)) kind = "mist";
    else if (/overcast|cloud|bewolkt/.test(rawLabel)) kind = "overcast";
    else if (/partly/.test(rawLabel)) kind = "partly_cloudy";
    else kind = "clear";
  }
  const wet = kind === "drizzle" || kind === "rain" || kind === "thunderstorm" || /rain|drizzle|storm|thunder|onweer|regen|motregen/.test(rawLabel);
  const temp = typeof ctx.temperature_c === "number" && Number.isFinite(ctx.temperature_c) ? ctx.temperature_c : null;
  const night = context.world_minute < 8 * 60 || context.world_minute >= 19 * 60;
  const cold =
    temp !== null
      ? temp < 8
      : kind === "mist" || ((kind === "overcast" || kind === "rain" || kind === "drizzle" || kind === "thunderstorm") && night);
  return { kind, wet, cold };
}

function weatherLineFor(conditions: WeatherConditions): WeatherLine | null {
  if (!conditions.wet && !conditions.cold) return null;
  switch (conditions.kind) {
    case "thunderstorm":
      return { thought: "Onweer rammelt boven de Hollow.", why: "Het onweert; ik blijf liever binnen." };
    case "rain":
      return { thought: "De regen tikt op het dak.", why: "Het regent; ik blijf liever binnen." };
    case "drizzle":
      return { thought: "Fijne motregen hangt in de lucht.", why: "Het miezert; ik blijf liever binnen." };
    case "mist":
      return { thought: "De mist hangt dik tussen de lantaarns.", why: "Het is mistig; ik blijf liever binnen." };
    default:
      if (conditions.cold) {
        return { thought: "Het is koud buiten.", why: "Het is koud; ik blijf liever binnen." };
      }
      return { thought: "Het weer slaat om.", why: "Het weer slaat om; ik blijf liever binnen." };
  }
}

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

/** Kiest een vers item uit een pool, waarbij recente creaties (titels) worden overgeslagen. */
function pickFresh(pool: readonly string[], context: DecisionContext, salt: string): string {
  const recent = (context.recent_creations ?? []).map((c) => c.title.toLowerCase());
  const fresh = pool.filter((item) => !recent.some((title) => title.includes(item.toLowerCase())));
  const list = fresh.length > 0 ? fresh : pool;
  const index = stableHash([context.world_day, Math.floor(context.world_minute / 10), salt]) % list.length;
  return list[index] ?? pool[0]!;
}

function freshCreativeParams(action: string, context: DecisionContext, firstRequest: DecisionContext["active_requests"][number] | undefined): Record<string, unknown> {
  const fromRequest = firstRequest ? creativeParams(action, firstRequest.message) : {};
  if (action === "draw_in_atelier") {
    const motif = typeof fromRequest.motif === "string" && fromRequest.motif.trim() ? fromRequest.motif : pickFresh(MOTIF_POOL, context, "motif");
    return { motif };
  }
  if (action === "write_mini_code") {
    const idea = typeof fromRequest.idea === "string" && fromRequest.idea.trim() ? fromRequest.idea : pickFresh(CODE_IDEA_POOL, context, "code");
    return { idea };
  }
  if (action === "patch_synth") {
    const idea = typeof fromRequest.mood === "string" && fromRequest.mood.trim() ? fromRequest.mood : pickFresh(MUSIC_NAME_POOL, context, "sound");
    return { idea };
  }
  return {};
}

/**
 * Deterministische terugvalplanner. Kiest 1-3 geldige acties uit available_actions
 * op basis van de laagste behoeftevervulling (grootste tekort) en recente herhaling.
 * Elke move krijgt een korte, situationele uitspraak; nooit een oude zin die blijft hangen.
 */
export class Autopilot {
  constructor(private readonly config: AppConfig) {}

  chooseDecision(context: DecisionContext): Decision | null {
    if (context.sleeping) return null;
    const available = context.available_actions;
    if (available.length === 0) return null;

    const nonWalk = available.filter((a) => a.kind !== "walk");
    const pool = nonWalk.length > 0 ? nonWalk : available;

    const defByAction = new Map<string, ActionDef>();
    for (const def of allActionDefs(this.config.town)) defByAction.set(def.id, def);
    const missing = context.missing_needs ?? missingNeeds(context.needs, this.config.needs);

    // Score elke kandidaat-actie op basis van de urgentie (1 - vervulling) per behoefte.
    const availableByAction = new Map<string, AvailableAction>();
    for (const item of pool) {
      if (!availableByAction.has(item.action)) availableByAction.set(item.action, item);
    }

    const weather = weatherConditions(context);
    const weatherWetOrCold = weather.wet || weather.cold;
    const weatherLine = weatherLineFor(weather);
    const recent = context.recent_moves;
    const recentActions = recent.map((m) => m.action_type);
    const scores = new Map<string, number>();

    const sortedNeeds = [...NEED_KEYS].sort((a, b) => context.needs[a] - context.needs[b]);

    for (const need of sortedNeeds) {
      const urgency = 1 - context.needs[need];
      const prefs = NEED_PREFERENCES[need];
      for (let i = 0; i < prefs.length; i += 1) {
        const actionId = prefs[i]!;
        const action = availableByAction.get(actionId);
        if (!action) continue;
        const base = urgency * (1 - i * 0.11);
        scores.set(actionId, (scores.get(actionId) ?? 0) + Math.max(0.02, base));
      }
    }

    // Deterministische creatieve rotatie: tekenen, code en klank krijgen elk hun beurt
    // wanneer expressie laag is, zodat de fallback niet eenzijdig één atelier vult.
    const creativeRotation = ["draw_in_atelier", "write_mini_code", "patch_synth"] as const;
    const featuredCreative = creativeRotation[Math.floor(context.world_minute / 45) % creativeRotation.length]!;
    if (availableByAction.has(featuredCreative)) {
      const expressionUrgency = Math.max(0.25, 1 - context.needs.expression);
      scores.set(featuredCreative, (scores.get(featuredCreative) ?? 0) + 0.18 * expressionUrgency);
    }

    // Sociale en zorgbonussen.
    if (availableByAction.has("help_tik") && context.companion.mode === "flipped") {
      scores.set("help_tik", (scores.get("help_tik") ?? 0) + 0.35);
    }
    if (availableByAction.has("reply_to_offering") && context.active_requests.length > 0) {
      scores.set("reply_to_offering", (scores.get("reply_to_offering") ?? 0) + 0.45);
    }
    if (availableByAction.has("rest_at_roost") && context.needs.rest < 0.3) {
      scores.set("rest_at_roost", (scores.get("rest_at_roost") ?? 0) + 0.3);
    }
    if (availableByAction.has("eat_snack") && context.needs.food < this.config.needs.needs.food.shortage_threshold) {
      scores.set("eat_snack", (scores.get("eat_snack") ?? 0) + 0.4);
    }
    if (context.needs.stimulation < this.config.needs.needs.stimulation.shortage_threshold) {
      for (const actionId of NEED_PREFERENCES.stimulation) {
        if (availableByAction.has(actionId)) {
          scores.set(actionId, (scores.get(actionId) ?? 0) + 0.12);
        }
      }
    }

    // Rain or cold: prefer The Roost and indoor actions, avoid outdoor wandering.
    if (weatherWetOrCold) {
      if (availableByAction.has("rest_at_roost")) {
        scores.set("rest_at_roost", (scores.get("rest_at_roost") ?? 0) + 0.22);
      }
      for (const actionId of INDOOR_WEATHER_ACTIONS) {
        if (availableByAction.has(actionId)) {
          scores.set(actionId, (scores.get(actionId) ?? 0) + 0.22);
        }
      }
      for (const actionId of OUTDOOR_WEATHER_ACTIONS) {
        if (availableByAction.has(actionId)) {
          scores.set(actionId, (scores.get(actionId) ?? 0) - 0.12);
        }
      }
    }

    // Recente herhaling afstraffen.
    for (const actionId of scores.keys()) {
      let penalty = 0;
      for (let i = 0; i < recentActions.length; i += 1) {
        if (recentActions[i] === actionId) penalty += i < 3 ? 0.22 : 0.08;
      }
      scores.set(actionId, (scores.get(actionId) ?? 0) - penalty);
    }

    // Interieur-acties: interacties scoren op hun behoefte-effect, exit/enter krijgen een kleine basiskans.
    const interiorPool = available.filter((a) => a.kind === "special");
    const itemKey = (action: AvailableAction): string =>
      action.kind === "special"
        ? `${action.action}@${action.target ?? ""}@${String(action.params?.interaction ?? "")}`
        : action.action;
    const scoreFor = (action: AvailableAction): number => {
      if (action.kind === "special" && action.needs && Object.keys(action.needs).length > 0) {
        let score = 0.03 + (weatherWetOrCold ? 0.08 : 0);
        for (const [needKey, delta] of Object.entries(action.needs)) {
          if (typeof delta !== "number" || delta <= 0) continue;
          const urgency = Math.max(0, 1 - (context.needs[needKey as NeedKey] ?? 0.5));
          score += urgency * delta * 4.2;
        }
        for (const recentAction of recentActions) {
          if (recentAction === "interact_with_prop") score -= 0.04;
        }
        return score;
      }
      if (action.action === "exit_building") return 0.02 - (weatherWetOrCold ? 0.015 : 0);
      if (action.action === "enter_building") return 0.025 + (weatherWetOrCold ? 0.18 : 0);
      return (scores.get(action.action) ?? 0.01) + (action.action === "walk_to" ? 0 : 0.001);
    };

    // Acties zonder score krijgen een kleine basiskans zodat er altijd iets te kiezen valt.
    const candidates = [...availableByAction.values()]
      .map((action, index) => ({
        action,
        score: scoreFor(action),
        index,
      }))
      .sort((a, b) => b.score - a.score || a.index - b.index);
    // Interieur-interacties zijn meerdere kandidaten met dezelfde actie-id; voeg ze apart toe.
    for (const action of interiorPool) {
      if (action.action !== "interact_with_prop") continue;
      candidates.push({ action, score: scoreFor(action), index: candidates.length });
    }
    candidates.sort((a, b) => b.score - a.score || a.index - b.index);

    const strongestUrgency = 1 - topNeed(context.needs, this.config.needs).value;
    const desiredCount = Math.min(3, Math.max(1, pool.length >= 2 ? (strongestUrgency >= 0.5 ? 3 : 2) : 1));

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
      seenActions.add(itemKey(urgent.action));
      seenTargets.add(actionKey(urgent.action.action, urgent.action.target));
    }

    // Als een briefje om een schepping vraagt, plan die direct na het antwoord in.
    const firstRequest = context.active_requests[0];
    if (urgent?.action.action === "reply_to_offering" && firstRequest) {
      const wanted = requestedCreativeFor(firstRequest.message);
      const creative = wanted ? availableByAction.get(wanted) : undefined;
      if (creative && !seenActions.has(itemKey(creative))) {
        chosen.push(creative);
        seenActions.add(itemKey(creative));
        seenTargets.add(actionKey(creative.action, creative.target));
      }
    }

    for (const candidate of candidates) {
      if (chosen.length >= desiredCount) break;
      const a = candidate.action;
      const key = itemKey(a);
      if (seenActions.has(key)) continue;
      const targetKey = actionKey(a.action, a.target);
      if (a.kind !== "special" && seenTargets.has(targetKey)) continue;
      chosen.push(a);
      seenActions.add(key);
      seenTargets.add(targetKey);
    }

    if (chosen.length === 0) return null;

    const primary = topNeed(context.needs, this.config.needs);
    const usedSpeeches = new Set<string>();
    const moves: DecisionMove[] = chosen.map((action, index) => {
      const def = defByAction.get(action.action);
      let why = WHY_BY_NEED[primary.key];
      let params: Record<string, unknown> = {};
      let speech: string | null = null;

      if (action.kind === "special") {
        if (action.action === "interact_with_prop") {
          const needed = Object.entries(action.needs ?? {})
            .filter(([, delta]) => typeof delta === "number" && delta > 0)
            .sort((a, b) => context.needs[a[0] as NeedKey] - context.needs[b[0] as NeedKey])[0];
          const needKey = needed ? (needed[0] as NeedKey) : primary.key;
          why = WHY_BY_NEED[needKey] ?? "Er staat hier iets om even bij stil te staan.";
          params = { ...(action.params ?? {}) };
          speech = pickReaction(
            ["Even stilstaan bij dit spul.", "Klein werk, rustig gedaan.", "Dit is het bekijken waard."],
            [context.world_day, context.clock, action.target ?? "", index],
          );
        } else if (action.action === "exit_building") {
          why = "Buiten ligt de nacht weer open.";
          speech = "Ik stap naar buiten.";
        } else if (action.action === "enter_building") {
          why = "Binnen valt iets te onderzoeken.";
          speech = "Ik stap even naar binnen.";
        } else {
          params = { ...(action.params ?? {}) };
          why = "Een kleine klus met wat ik bij me heb.";
          speech = pickReaction(
            ["Eerst even kijken wat ik heb.", "Klein werk, rustig gedaan.", "Mijn handen weten wat te doen."],
            [context.world_day, context.clock, action.action, index],
          );
        }
      } else if (action.action === "reply_to_offering") {
        why = "Er ligt een briefje dat om een antwoord vraagt.";
        const request = firstRequest;
        if (request) {
          params = { offering_id: request.id, task: cleanText(request.message, 180) };
          speech = offeringReplySpeech(request.visitor_name, request.message);
        }
      } else if (action.action === "help_tik") {
        why = "Tik ligt weer op zijn rug; dat laat ik zo niet.";
        speech = "Tik ligt weer op zijn rug; dat laat ik zo niet.";
      } else {
        const deltas = def?.need_deltas ?? {};
        const addressed = missing.find((m) => (deltas[m.key] ?? 0) > 0);
        if (addressed) why = WHY_BY_NEED[addressed.key];
        else if (index > 0) {
          const secondary = [...NEED_KEYS].sort((a, b) => context.needs[a] - context.needs[b])[Math.min(NEED_KEYS.length - 1, index)] ?? primary.key;
          why = `Daarna vraag ik weer aandacht voor ${this.config.needs.needs[secondary]?.short_nl ?? secondary}.`;
        }
        if (addressed && !usedSpeeches.has(addressed.speech)) {
          speech = addressed.speech;
        }
        if (!speech) {
          const lines = (def?.reactions_nl ?? []).filter((line) => line && !usedSpeeches.has(line));
          speech = pickReaction(lines.length > 0 ? lines : def?.reactions_nl, [
            context.world_day,
            context.clock,
            action.action,
            index,
          ]);
        }
        if (!speech) speech = "Ik kijk rustig rond en luister naar de nacht.";
        if (["draw_in_atelier", "write_mini_code", "patch_synth"].includes(action.action)) {
          const fresh = freshCreativeParams(action.action, context, firstRequest);
          if (Object.keys(fresh).length > 0) params = { ...params, ...fresh };
          if (firstRequest && requestedCreativeFor(firstRequest.message) === action.action) {
            why = "Het briefje vroeg erom; ik maak er iets voor.";
          }
        }
      }

      const indoorAction =
        action.kind === "special"
          ? action.action !== "exit_building"
          : action.action === "rest_at_roost" || INDOOR_WEATHER_ACTIONS.has(action.action);
      if (weatherLine && index === 0 && indoorAction) {
        why = weatherLine.why;
      }

      if (speech) usedSpeeches.add(speech);
      return {
        action: action.action,
        target: action.target,
        params,
        why: trimWords(why, 24),
        speech: speech ? trimWords(speech, 18) : null,
      };
    });

    const feeling =
      context.feeling_words && countWords(context.feeling_words) <= 12
        ? context.feeling_words
        : describeFeeling(context.mood, context.energy);
    const needLabel = this.config.needs.needs[primary.key]?.short_nl ?? primary.key;
    const thoughtBase =
      primary.value < 0.45
        ? `Mijn ${needLabel} is laag. Ik kijk wat de nacht vraagt en begin klein.`
        : `Mijn ${needLabel} houdt stand. Ik kijk rustig wat de nacht nodig heeft.`;
    const thought = trimWords(weatherLine ? `${weatherLine.thought} ${thoughtBase}` : thoughtBase, 25);

    const parsed = DecisionSchema.safeParse({
      feeling_words: trimWords(feeling, 12),
      thought,
      moves,
    });
    return parsed.success ? parsed.data : null;
  }
}

export function chooseFallbackDecision(config: AppConfig, context: DecisionContext): Decision | null {
  return new Autopilot(config).chooseDecision(context);
}
