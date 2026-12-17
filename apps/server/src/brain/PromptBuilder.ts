import {
  sortedMissingNeeds,
  type ActionDef,
  type CharacterCoreWithExtensions,
  type CharacterSheetLine,
  type CuriosityEngineConfig,
  type MakerProtocolConfig,
  type MakerRequestRecord,
  type SheetSection,
  type TownLayout,
  type TownZone,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { ChatMessage, DecisionContext, WorldStore } from "../contracts";
import { CuriosityEngine } from "../maker/CuriosityEngine";
import { MakerRequestStore } from "../maker/MakerRequestStore";
import { rhythmStateForMinute } from "../sim/TimeSystem";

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
      "action": "actie-id uit de kaart, of walk_to/roam",
      "target": "locatie-id of waypoint-id uit de kaart, of null",
      "params": {},
      "why": "korte reden in eigen woorden",
      "speech": "korte, situationele uitspraak bij deze actie (max 12 woorden, nooit null)"
    }
  ],
  "lookup": ["m:12"],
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

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function zoneIsOpen(town: TownLayout, zoneId: string | null | undefined): boolean {
  if (!zoneId) return true;
  const zone = (town.zones ?? []).find((item: TownZone) => item.id === zoneId);
  return zone ? zone.unlocked !== false : true;
}

/** Korte params-markering voor acties met een bijzondere parameter. */
function paramTag(def: ActionDef): string {
  if (def.creates_artifact === "drawing") return "[motif]";
  if (def.creates_artifact === "code") return "[idea]";
  if (def.creates_artifact === "music_patch") return "[idea,name]";
  if (def.id === "reply_to_offering") return "[offering_id]";
  if (def.id === "speak_aloud") return "[speech]";
  return "";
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
      "Je bent Alder. Je beslist zelf wat je doet. Kies 1 tot 3 opeenvolgende moves uit de kaart (locatieacties en globale acties) of loop vrij rond. Verzin geen actie-ids buiten de kaart. Antwoord UITSLUITEND met geldig JSON volgens het schema.",
      "",
      "## Spelregels",
      "- Schrijf in het Nederlands. Praat kort, droog en bedachtzaam; nooit als een assistent.",
      "- Kies wat past bij je behoeften, de tijd, je herinneringen en wat er in de buurt gebeurt. Volg geen vaste routine als je iets beters ziet; routine en automatische piloot zijn alleen terugval als het denken faalt.",
      "- Ritme: je wordt rond 15:00 wakker in de laatste lichturen, slaapt van 08:00 tot 15:00 en wordt in de schemering en nacht steeds actiever. Zie 'ritme' in de context.",
      "- Je behoeften lopen van 0 (groot tekort) tot 1 (volledig vervuld). Lage waarden zijn tekorten; hoge waarden zijn voldaan.",
      "- Als een behoefte onder de drempel zit, noem je tekort expliciet in je gedachte of uitspraak, bijvoorbeeld 'Ik heb honger', 'Ik verveel me' of 'Ik mis bezoek'.",
      "- Vrij lopen: de kaart toont alle open locaties, waypoints (knooppunten), paden tussen knooppunten en zones, plus je huidige locatie en positie. Kies walk_to (of roam) met target = elke locatie-id of waypoint-id uit de kaart om daarheen te lopen; de simulatie loopt via de paden. Je mag ook alleen naar een punt lopen en daar weer beslissen; je hoeft niet per se een locatieactie te kiezen.",
      "- Locatieacties: zet de locatie-id in target; de simulatie wandelt er automatisch heen. Kies geen actie-id die niet in de kaart staat.",
      "- Binnen: je kunt gebouwen binnenstappen. enter_building met target = gebouw-id (bijv. roost, atelier, terminal, archive, watchtower) brengt je naar binnen; de simulatie loopt er zelf heen. Binnen kies je walk_to_prop of interact_with_prop met target = prop-id en params { building_id, interaction } (de interactie-id staat in de kaart onder binnen.kamers). Met exit_building en target = gebouw-id ga je weer naar buiten. Je kunt ook buiten interact_with_prop kiezen; je loopt dan zelf naar binnen.",
      "- Binnen zijn dezelfde regels: korte, droge uitspraken; gebruik een reactie die bij het spul past.",
      "- Zones met open: false zijn nog afgesloten voor toekomstige interesses; kies die niet als doel en gebruik geen acties daar.",
      "- Je herinneringen (herinneringen) en feiten (feiten) in de prompt zijn korte samenvattingen met een ref. Wil je ergens meer over weten, zet maximaal 3 refs in lookup (bijvoorbeeld [\"m:12\"]). Je krijgt dan één extra ronde met de volledige details in opgevraagde_details; doe dat alleen als je het echt nodig hebt.",
      "- feeling_words: maximaal 12 woorden. thought: maximaal 25 woorden, eerste persoon.",
      "- moves: 1 tot 3 items, in de volgorde waarin je ze wilt doen.",
      "- Elke move heeft precies de velden action, target, params, why en speech.",
      "- Elke move heeft een korte, situationele uitspraak in speech (max 12 woorden, Nederlands, kort en droog) die past bij deze actie en dit moment. Gebruik nooit null en herhaal geen uitspraak uit recente_uitspraken.",
      "- reply_to_offering: gebruik het offering_id uit open_verzoeken in params; zet eventueel reject op true.",
      "- Acties met [motif], [idea] of [idea,name] in de kaart mogen in params een korte, concrete noot hebben: tekeningen {motif}, code {idea}, klank {idea, name}. speak_aloud gebruikt {speech}.",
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
      "- Verzoekvelden: type (tool|building|api_ingredient|interior_prop), title, channel (offer_altaar|telefooncel), reason_boredom, first_experiment, world_fit. Gebruik interior_prop voor een nieuw meubelstuk of deco-item in een van je kamers; zet in world_fit in welk gebouw en bij welke prop het hoort.",
      "- Dien alleen een verzoek in als maker.mag_indienen true is. Zet dan in je JSON een maker_request-object; anders laat je maker_request weg of null.",
      "",
      "## JSON-schema",
      DECISION_SCHEMA_TEXT,
    ].join("\n");
  }

  /** Compacte user-prompt met dynamische context, inclusief de volledige open wereldkaart. */
  buildDecisionMessages(context: DecisionContext): ChatMessage[] {
    const town = this.config.town;
    const openLocations = town.locations.filter((loc) => zoneIsOpen(town, loc.zone));
    const openWaypoints = (town.waypoints ?? []).filter((wp) => zoneIsOpen(town, wp.zone));
    const availableIds = new Set(context.available_actions.map((a) => a.action));
    const hasPendingOffering = context.active_requests.length > 0;
    const companionFlipped = context.companion.mode === "flipped";
    const isAvailable = (def: ActionDef): boolean => {
      if (availableIds.size > 0 && !availableIds.has(def.id)) return false;
      if (def.requires_pending_offering && !hasPendingOffering) return false;
      if (def.requires_companion_flipped && !companionFlipped) return false;
      return true;
    };
    const locaties = openLocations.map((loc) => ({
      id: loc.id,
      naam: trimText(loc.name_nl, 36),
      x: round1(loc.position.x),
      z: round1(loc.position.z),
      zone: loc.zone ?? null,
      acties: loc.actions
        .filter(isAvailable)
        .map((def) => {
          const tag = paramTag(def);
          return `${def.id}: ${trimText(def.label, 34)} (${def.duration_sec}s)${tag ? ` ${tag}` : ""}`;
        }),
    }));
    const openNodeIds = new Set<string>([
      ...openLocations.map((loc) => loc.id),
      ...openWaypoints.map((wp) => wp.id),
    ]);
    const zones = (town.zones ?? []).map((zone) => ({
      id: zone.id,
      naam: trimText(zone.name_nl, 40),
      open: zone.unlocked !== false,
      toekomst: zone.future_interest ? trimText(zone.future_interest, 40) : null,
    }));
    const paden: Record<string, string[]> = {};
    for (const from of [...openNodeIds].sort()) {
      const neighbours = (town.waypoint_graph[from] ?? []).filter((to) => openNodeIds.has(to)).slice().sort();
      if (neighbours.length > 0) paden[from] = neighbours;
    }
    const globaleActies = (town.global_actions ?? [])
      .filter(isAvailable)
      .map((def) => {
        const tag = paramTag(def);
        return `${def.id}: ${trimText(def.label, 34)} (${def.duration_sec}s)${tag ? ` ${tag}` : ""}`;
      });
    const kaart = {
      huidige_locatie: context.location,
      positie: context.position ? { x: round1(context.position.x), z: round1(context.position.z) } : null,
      zones,
      locaties,
      waypoints: openWaypoints.map((wp) => ({
        id: wp.id,
        naam: trimText(wp.name_nl, 36),
        x: round1(wp.position.x),
        z: round1(wp.position.z),
      })),
      paden,
      globale_acties: globaleActies,
      afgesloten_zones: (town.zones ?? [])
        .filter((zone) => zone.unlocked === false)
        .map((zone) => ({
          id: zone.id,
          naam: trimText(zone.name_nl, 40),
          toekomst: zone.future_interest ?? null,
        })),
    };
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
    const hasRetrievedMemories = Array.isArray(context.retrieved_memories);
    const hasRetrievedFacts = Array.isArray(context.retrieved_facts);
    const herinneringen = hasRetrievedMemories
      ? context.retrieved_memories!.slice(0, 5).map((m) => ({
          ref: m.ref,
          soort: m.kind,
          samenvatting: trimText(m.summary, 140),
        }))
      : context.top_memories.slice(0, 5).map((m) => trimText(m.text, 140));
    const rhythm = rhythmStateForMinute(this.config.character.rhythm, context.world_minute);
    const payload: Record<string, unknown> = {
      tijd: { dag: context.world_day, klok: context.clock, weer: context.weather },
      ritme: {
        fase: rhythm.phase,
        label: rhythm.label,
        activiteit: round3(rhythm.activity),
        venster: rhythm.window,
        uitleg: rhythm.guidance,
      },
      locatie: context.location,
      kaart,
      dichtbij: context.nearby.slice(0, 6),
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
      herinneringen,
      ...(hasRetrievedFacts
        ? {
            feiten: context.retrieved_facts!.slice(0, 5).map((f) => ({
              ref: f.ref,
              soort: f.kind,
              samenvatting: trimText(f.summary, 140),
            })),
          }
        : {
            causale_hints: context.causal_hints.slice(0, 4).map((h) => ({
              actie: h.action_type,
              locatie: h.location_id,
              effect: trimText(h.effect_summary, 140),
              stemming: round3(h.avg_mood_delta),
              energie: round3(h.avg_energy_delta),
              bevestigd: h.borne_out_count,
            })),
            overtuigingen: context.current_beliefs.slice(0, 5).map((b) => ({
              tekst: trimText(b.text, 140),
              zekerheid: round3(b.confidence),
            })),
          }),
      ...(context.looked_up_details && context.looked_up_details.length > 0
        ? {
            opgevraagde_details: context.looked_up_details.slice(0, 3).map((detail) => ({
              ref: detail.ref,
              soort: detail.kind,
              detail: trimText(detail.detail, 400),
            })),
          }
        : {}),
      open_verzoeken: context.active_requests.slice(0, 5).map((r) => ({
        id: r.id,
        van: trimText(r.visitor_name, 40),
        bericht: trimText(r.message, 300),
      })),
      reflectie,
      ...(context.interiors && context.interiors.length > 0
        ? {
            binnen: {
              aanwezig: context.interior ?? null,
              acties: context.available_actions
                .filter((a) => a.kind === "special")
                .slice(0, 40)
                .map((a) => ({
                  actie: a.action,
                  doel: a.target,
                  label: trimText(a.label, 50),
                  params: a.params ?? {},
                })),
              kamers: context.interiors.map((room) => ({
                id: room.building_id,
                locatie: room.location_id,
                naam: trimText(room.name_nl, 40),
                spullen: room.props.map((prop) => ({
                  id: prop.id,
                  naam: trimText(prop.name_nl, 40),
                  interacties: prop.interactions.map((item) => ({
                    id: item.action,
                    label: trimText(item.label, 50),
                    duur: item.duration_sec,
                  })),
                })),
              })),
            },
          }
        : {}),
      maker: makerView,
      kompas: context.current_compass ? trimText(context.current_compass, 280) : null,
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
