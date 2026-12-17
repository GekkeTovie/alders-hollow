import {
  sortedMissingNeeds,
  type CharacterCoreWithExtensions,
  type CharacterSheetLine,
  type CuriosityEngineConfig,
  type MakerProtocolConfig,
  type MakerRequestRecord,
  type SheetSection,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { AvailableAction, ChatMessage, DecisionContext, WorldStore } from "../contracts";
import { CuriosityEngine } from "../maker/CuriosityEngine";
import { MakerRequestStore } from "../maker/MakerRequestStore";

export interface SleepPromptPattern {
  action_type: string;
  count: number;
  days?: number;
}

export interface SleepPromptInput {
  day: number;
  daybook: string[];
  patterns: SleepPromptPattern[];
  beliefs: { text: string; confidence: number; evidence: number }[];
  compass: string | null;
  candidate_memories: string[];
}

const SECTION_ORDER: SheetSection[] = ["core", "drives", "quirks", "fears", "self_added"];
const SECTION_LABEL: Record<SheetSection, string> = {
  core: "Kern",
  drives: "Drijfveren",
  quirks: "Eigenaardigheden",
  fears: "Angsten",
  self_added: "Zelf toegevoegd",
};

const DECISION_SCHEMA_TEXT = `{
  "feeling_words": "korte beschrijving van je gevoel nu (max 12 woorden)",
  "thought": "interne gedachte in eerste persoon (max 25 woorden)",
  "moves": [
    {
      "action": "actie-id uit available_actions",
      "target": "locatie-id of null",
      "params": {},
      "why": "korte reden in eigen woorden",
      "speech": "korte, situationele uitspraak bij deze actie (max 12 woorden, nooit null)"
    }
  ],
  "maker_request": null
}`;

const SLEEP_SCHEMA_TEXT = `{
  "diary_entry": "dagboekfragment in het Nederlands, eerste persoon, 2-6 droge zinnen",
  "new_memories": [
    { "text": "korte herinnering", "kind": "episodic|social|creation|discovery", "strength": 0.0 }
  ],
  "belief_updates": [
    { "text": "overtuiging in eigen woorden", "confidence": 0.0, "evidence_delta": 1 }
  ],
  "sheet_proposal": null,
  "compass_update": "1-3 open vragen over je wereld"
}`;

function trimText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Haalt het motief uit een opgeslagen tekening (JSON) of valt terug op de titel. */
function motifOfArtifact(artifact: { kind: string; title: string; content: string }): string {
  if (artifact.kind === "drawing") {
    try {
      const parsed = JSON.parse(artifact.content) as { motif?: unknown };
      if (typeof parsed.motif === "string" && parsed.motif.trim()) return parsed.motif.trim();
    } catch {
      // ongeldige JSON: gebruik de titel
    }
  }
  return artifact.title.replace(/^(Schets|Klankpatch):\s*/i, "").trim();
}

function paramsHint(action: string): string | null {
  switch (action) {
    case "reply_to_offering":
      return '{"offering_id": <id uit open_verzoeken>, "reject": false}';
    case "draw_in_atelier":
      return '{"motif": "kort, concreet beeld voor je tekening (max 44 tekens)"}';
    case "write_mini_code":
      return '{"idea": "kort, concreet idee voor je code-brouwsel (max 40 tekens)"}';
    case "patch_synth":
      return '{"idea": "korte klanknaam of sfeer (max 36 tekens)", "name": "optionele naam"}';
    case "help_tik":
      return "{}";
    case "speak_aloud":
      return '{"speech": "korte droge uitspraak"}';
    default:
      return null;
  }
}

export class PromptBuilder {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly makerRequests: MakerRequestStore;
  private readonly curiosity: CuriosityEngine;
  private readonly curiosityConfig: CuriosityEngineConfig | undefined;
  private readonly makerConfig: MakerProtocolConfig | undefined;

  constructor(config: AppConfig, store: WorldStore, options: { makerRequests?: MakerRequestStore } = {}) {
    this.config = config;
    this.store = store;
    const extended = config.character as CharacterCoreWithExtensions;
    this.curiosityConfig = extended.curiosity_engine;
    this.makerConfig = extended.maker_protocol;
    this.curiosity = new CuriosityEngine(this.curiosityConfig);
    this.makerRequests =
      options.makerRequests ??
      new MakerRequestStore({
        filePath: config.makerRequestsPath,
        limits: {
          cooldownCycles: this.makerConfig?.cooldown_cycles ?? 5,
          maxOpenRequests: this.makerConfig?.max_open_requests ?? 2,
        },
      });
  }

  private activeSheetLines(): CharacterSheetLine[] {
    let lines = this.store.getSheetLines({ activeOnly: true });
    if (lines.length === 0) {
      const now = new Date().toISOString();
      let id = 0;
      lines = [];
      for (const section of ["core", "drives", "quirks", "fears"] as const) {
        for (const text of this.config.character.character_sheet_locked[section]) {
          id += 1;
          lines.push({ id, section, text, locked: 1, evidence_nights: 0, last_confirmed_day: null, created_at: now, active: 1 });
        }
      }
    }
    return lines;
  }

  private renderSheet(lines: CharacterSheetLine[]): string {
    const parts: string[] = [];
    for (const section of SECTION_ORDER) {
      const group = lines.filter((l) => l.section === section && l.active === 1);
      if (group.length === 0) continue;
      parts.push(`## ${SECTION_LABEL[section]}`);
      for (const line of group) parts.push(`- ${line.text}`);
    }
    return parts.join("\n");
  }

  /** Statische system-prefix voor dagelijkse beslissingen (geen timestamps; KV-cache-vriendelijk). */
  decisionSystemPrompt(): string {
    const sheet = this.renderSheet(this.activeSheetLines());
    return [
      `Je bent ${this.config.character.name}, een ${this.config.character.species.toLowerCase()} in ${this.config.town.town_name}.`,
      "",
      "Dit is je karakterblad. Deze regels blijven geldig, ook als je ze niet elke seconde herhaalt:",
      sheet,
      "",
      "## Kerninstructie",
      "Je bent Alder. Kies 1 tot 3 opeenvolgende acties uitsluitend uit available_actions. Verzin geen acties buiten de lijst. Antwoord UITSLUITEND met geldig JSON volgens het schema.",
      "",
      "## Spelregels",
      "- Schrijf in het Nederlands. Praat kort, droog en bedachtzaam; nooit als een assistent.",
      "- Kies wat past bij je behoeften, de tijd, je herinneringen en wat er in de buurt gebeurt.",
      "- Je behoeften lopen van 0 (groot tekort) tot 1 (volledig vervuld). Lage waarden zijn tekorten; hoge waarden zijn voldaan.",
      "- Als een behoefte onder de drempel zit, noem je tekort expliciet in je gedachte of uitspraak, bijvoorbeeld 'Ik heb honger', 'Ik verveel me' of 'Ik mis bezoek'.",
      "- Als je een locatieactie kiest, zet de locatie-id in target; de simulatie wandelt er automatisch heen.",
      "- Kies geen actie die niet in available_actions staat. Herhaal niet eindeloos dezelfde actie zonder reden.",
      "- feeling_words: maximaal 12 woorden. thought: maximaal 25 woorden, eerste persoon.",
      "- moves: 1 tot 3 items, in de volgorde waarin je ze wilt doen.",
      "- Elke move heeft precies de velden action, target, params, why en speech.",
      "- Elke move heeft een korte, situationele uitspraak in speech (max 12 woorden, Nederlands, kort en droog) die past bij die actie en dit moment. Gebruik nooit null en herhaal geen uitspraak uit recente_uitspraken.",
      "- reply_to_offering: gebruik het offering_id uit open_verzoeken in params; zet eventueel reject op true.",
      "- Creatieve acties mogen in params een korte, concrete noot hebben: draw_in_atelier {motif}, write_mini_code {idea}, patch_synth {idea, name}.",
      "- Maak iets nieuws: herhaal geen motief, klanknaam of code-idee uit recente_creaties of recente_motieven. Kies bij voorkeur een nieuw beeld uit de wereld (nachtmarkt, oude brug, moestuin, nachtarchief, uitkijktoren, donker bosje, Tik, altaar, vijver, kompas) in plaats van steeds de maan of jezelf.",
      "- Zoek bij keuzes en interesses naar een kleine verdieping: wat je eerder leerde, wat je nog niet begrijpt, of een vraag die je openhoudt. Blijf kort en in je eigen stem.",
      "- Gebruik geen tekst buiten de JSON. Geen markdown, geen uitleg eromheen.",
      "",
      "## Reflectie voor actie (Anti-Herhaling)",
      "1. Controleer je laatste 3 creaties of logregels (zie reflectie in de context).",
      "2. Komt meer dan één keer hetzelfde medium of patroon voor (zoals sterren-chains, herhaalde CSS-patronen of een soortgelijk muziekje), dan MOET je afwijken.",
      "3. Kies dan: (a) een volledig nieuw concept uit latent_sparks of een eigen nieuw idee met je huidige tools; of (b) leg een concreet voorstel neer via het Offer-Altaar of de Telefooncel in maker-requests.json als er minder dan max_open_requests openstaande pending verzoeken zijn én de cooldown verstreken is.",
      "4. Controleer aan het begin van elke cyclus altijd of er granted/declined antwoorden zijn waarbij acknowledged_by_alder nog false is. Reageer daar eerst op voordat je iets nieuws kiest.",
      "",
      "## Maker Protocol",
      `- Je spreekt de Maker aan als ${this.makerConfig?.address_as ?? "de Maker"}. Toon: ${this.makerConfig?.tone ?? "Droog, beleefd, nieuwsgierig en licht filosofisch."}`,
      `- Kanaal: ${this.makerConfig?.channel ?? "Leg een officieel verzoek op het Offer-Altaar of bel via de Telefooncel."}`,
      "- Verzoekvelden: type (tool|building|api_ingredient), title, channel (offer_altaar|telefooncel), reason_boredom, first_experiment, world_fit.",
      "- Dien alleen een verzoek in als maker.mag_indienen true is. Zet dan in je JSON een maker_request-object; anders laat je maker_request weg of null.",
      "",
      "## JSON-schema",
      DECISION_SCHEMA_TEXT,
    ].join("\n");
  }

  /** Compacte user-prompt met alleen dynamische context. */
  buildDecisionMessages(context: DecisionContext): ChatMessage[] {
    const actions = context.available_actions.map((a) => this.compactAction(a));
    const recentArtifacts = this.store.listArtifacts({ limit: 16 });
    const recentCreations = recentArtifacts
      .filter((artifact) => ["drawing", "code", "music_patch"].includes(artifact.kind))
      .slice(0, 6)
      .map((artifact) => ({ soort: artifact.kind, titel: trimText(artifact.title, 80) }));
    const recentMotifs = [
      ...new Set(
        recentArtifacts
          .filter((artifact) => artifact.kind === "drawing")
          .slice(0, 8)
          .map((artifact) => trimText(motifOfArtifact(artifact), 80))
          .filter(Boolean),
      ),
    ];
    const recentSpeech = this.store
      .listActionLogs({ limit: 12 })
      .filter((log) => typeof log.speech === "string" && log.speech.trim().length > 0)
      .slice(0, 6)
      .map((log) => trimText(log.speech as string, 120));
    const missing = context.missing_needs ?? sortedMissingNeeds(context.needs, this.config.needs);
    const interests = this.store
      .getInterests()
      .filter((interest) => interest.stage !== "faded")
      .slice(0, 5)
      .map((interest) => ({
        onderwerp: trimText(interest.topic, 60),
        fase: interest.stage,
        momentum: round3(interest.momentum),
      }));
    const reflectie = this.buildReflectie();
    const makerView = this.buildMakerView(context.world_day);
    const payload: Record<string, unknown> = {
      tijd: { dag: context.world_day, klok: context.clock, weer: context.weather },
      locatie: context.location,
      dichtbij: context.nearby.slice(0, 8),
      toestand: {
        needs: {
          rest: round3(context.needs.rest),
          curiosity: round3(context.needs.curiosity),
          social: round3(context.needs.social),
          expression: round3(context.needs.expression),
          quiet: round3(context.needs.quiet),
          food: round3(context.needs.food),
          stimulation: round3(context.needs.stimulation),
        },
        schaal: "0 = groot tekort, 1 = volledig vervuld",
        tekorten: missing.map((m) => ({
          behoefte: m.key,
          label: m.label,
          waarde: round3(m.value),
          drempel: m.threshold,
          zin: m.speech,
        })),
        stemming: round3(context.mood),
        energie: round3(context.energy),
        gevoel: trimText(context.feeling_words || "onbestemd", 120),
      },
      tik: { modus: context.companion.mode, locatie: context.companion.location },
      recente_acties: context.recent_moves.slice(0, 5).map((m) => ({
        actie: m.action_type,
        doel: m.target_location,
        waarom: m.why ? trimText(m.why, 100) : null,
        dag: m.world_day,
      })),
      herinneringen: context.top_memories.slice(0, 5).map((m) => trimText(m.text, 180)),
      causale_hints: context.causal_hints.slice(0, 4).map((h) => ({
        actie: h.action_type,
        locatie: h.location_id,
        effect: trimText(h.effect_summary, 140),
        stemming: round3(h.avg_mood_delta),
        energie: round3(h.avg_energy_delta),
        bevestigd: h.borne_out_count,
      })),
      open_verzoeken: context.active_requests.slice(0, 5).map((r) => ({
        id: r.id,
        van: trimText(r.visitor_name, 40),
        bericht: trimText(r.message, 300),
      })),
      reflectie,
      maker: makerView,
      beschikbare_acties: actions,
      kompas: context.current_compass ? trimText(context.current_compass, 280) : null,
      overtuigingen: context.current_beliefs.slice(0, 5).map((b) => ({
        tekst: trimText(b.text, 140),
        zekerheid: round3(b.confidence),
      })),
      interesses: interests,
      recente_creaties: recentCreations,
      recente_motieven: recentMotifs,
      recente_uitspraken: recentSpeech,
    };
    return [
      { role: "system", content: this.decisionSystemPrompt() },
      { role: "user", content: JSON.stringify(payload) },
    ];
  }

  private compactAction(action: AvailableAction): Record<string, unknown> {
    const hint = paramsHint(action.action);
    const item: Record<string, unknown> = {
      action: action.action,
      label: trimText(action.label, 72),
      target: action.target,
    };
    if (action.duration_sec !== undefined) item.seconden = action.duration_sec;
    if (action.requires) item.nodig = action.requires;
    if (hint) item.params_hint = hint;
    return item;
  }

  private buildReflectie(): Record<string, unknown> | null {
    try {
      const report = this.curiosity.inspect(this.store);
      const items = this.curiosity.recentItems(this.store).map((item) => ({
        soort: item.kind,
        titel: trimText(item.title, 60),
      }));
      const sparks = (this.curiosityConfig?.interest_evolution.latent_sparks ?? []).slice(0, 6);
      return {
        laatste_3: items,
        verzadigd: report.saturated,
        herhaling: report.repeated_pattern ?? report.repeated_medium,
        opdracht: this.curiosity.guidance(report),
        latent_sparks: sparks,
      };
    } catch {
      return null;
    }
  }

  private buildMakerView(cycle: number): Record<string, unknown> | null {
    try {
      const status = this.makerRequests.status(cycle);
      const open = this.makerRequests
        .pendingRequests()
        .slice(-status.meta.max_open_requests)
        .map((request) => ({ id: request.id, titel: trimText(request.title, 50), soort: request.type }));
      const answered = this.makerRequests
        .listRequests()
        .filter((request) => request.status !== "pending")
        .slice(-2)
        .map((request) => this.summaryMakerRequest(request));
      return {
        mag_indienen: status.can_submit,
        open: status.pending_count,
        max_open: status.meta.max_open_requests,
        cooldown_rest: status.cooldown_remaining_cycles,
        openstaande_verzoeken: open,
        antwoorden: answered,
      };
    } catch {
      return null;
    }
  }

  private summaryMakerRequest(request: MakerRequestRecord): Record<string, unknown> {
    return {
      id: request.id,
      titel: trimText(request.title, 50),
      status: request.status,
      maker_note: request.maker_note ? trimText(request.maker_note, 160) : "",
      eerste_experiment: trimText(request.first_experiment, 160),
      gelezen: request.acknowledged_by_alder,
    };
  }

  sleepSystemPrompt(): string {
    const sheet = this.renderSheet(this.activeSheetLines());
    return [
      `Je bent ${this.config.character.name}, een ${this.config.character.species.toLowerCase()} in ${this.config.town.town_name}.`,
      "",
      "Je ligt te slapen in De Roost en consolideert je dag. Je bent nog steeds dezelfde uil; dit karakterblad blijft gelden:",
      sheet,
      "",
      "## Opdracht",
      "Je bent Alder. Kijk terug op je dag en herschrijf wat je hebt geleerd. Antwoord UITSLUITEND met geldig JSON volgens het schema.",
      "",
      "## Regels",
      "- Schrijf in het Nederlands, kort, droog en bedachtzaam; nooit als een assistent.",
      "- diary_entry: 2 tot 6 zinnen in de eerste persoon over wat je vandaag echt deed en merkte.",
      "- new_memories: 0 tot 3 korte herinneringen (kind: episodic, social, creation of discovery; strength tussen 0 en 1).",
      "- belief_updates: 0 tot 4 overtuigingen met confidence tussen 0 en 1 en een kleine evidence_delta.",
      "- compass_update: 1 tot 3 open vragen over je wereld, in eigen woorden.",
      "- sheet_proposal: meestal null. Alleen invullen als hetzelfde patroon in minimaal 6 cycli is bevestigd; gebruik dan { text, evidence_cycles } met evidence_cycles >= 6.",
      "- Gebruik alleen wat in het daglogboek, de patronen en je herinneringen staat. Verzin geen gebeurtenissen.",
      "- Geen markdown, geen uitleg buiten de JSON.",
      "",
      "## JSON-schema",
      SLEEP_SCHEMA_TEXT,
    ].join("\n");
  }

  buildSleepMessages(input: SleepPromptInput): ChatMessage[] {
    const payload = {
      dag: input.day,
      daglogboek: input.daybook.slice(0, 60).map((line) => trimText(line, 240)),
      patronen: input.patterns.filter((p) => p.count >= 6).slice(0, 10),
      overtuigingen: input.beliefs.slice(0, 8).map((b) => ({
        tekst: trimText(b.text, 160),
        zekerheid: round3(b.confidence),
        bewijs: b.evidence,
      })),
      kompas: input.compass ? trimText(input.compass, 320) : null,
      kandidaat_herinneringen: input.candidate_memories.slice(0, 8).map((m) => trimText(m, 180)),
    };
    return [
      { role: "system", content: this.sleepSystemPrompt() },
      { role: "user", content: JSON.stringify(payload) },
    ];
  }

  /** Ruwe token-schatting (4 tekens per token) voor budgetcontrole. */
  estimateTokens(messages: ChatMessage[]): number {
    return messages.reduce((sum, m) => sum + Math.ceil(m.content.length / 4) + 6, 0);
  }
}
