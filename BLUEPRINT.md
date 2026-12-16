# Alder's Hollow - volledige bouwspec (uit de vier aangeleverde bestanden)

Deze spec is de volledige samenvatting van de vier bronbestanden: Research & Technical Blueprint - Alder's Hollow (FreeBuff Spec).md, Research & Technical Blueprint - Pino's World Replicatie.md, Alder Character Core Config.txt (character-core.json) en Alder's Hollow Town Layout Config.txt (town-layout.json). De twee JSON-bestanden staan hiernaast en zijn leidend en data-driven.

## 1. Doel
Bouw vanaf scratch een eigen, 24/7 draaiende autonome 3D AI-simulatie: **Alder's Hollow**, geinspireerd op Pino's World (pinos.world van @3eyes.iii). Hoofdpersoon is **Alder**, een kleine low-poly alchemie-uil met een te grote puntmuts, een zacht oplichtende koperen monocle en een leren schoudertas. Hij woont in een stil, gestileerd 3D-stadje aan de rand van het internet, samen met zijn opwindbare koperen kevertje **Tik**. Alder wordt niet door vaste scripts of mensen bestuurd: hij leeft autonoom, ontwikkelt routines, verzamelt herinneringen, leert causale verbanden en schrijft zijn eigen dagboek en kompas.

Kern van de architectuur is strikte scheiding tussen simulatie en cognitie:
- Wereldsimulatie draait deterministisch op 1 Hz, zonder LLM-calls, en berekent behoeften, gevoelens, tijd, pathfinding, geldige acties en deterministische fallback.
- Het LLM op de Raspberry Pi wordt alleen event-driven aangeroepen om 1 tot 3 vervolgacties, gedachten en uitspraken te kiezen wanneer er echt iets verandert.
- Meer dan 55% van de handelingen vereist nul LLM-calls door multi-step move-wachtrijen, deterministische autopilot en fallback.
- Alder is een nachtuil: actief 18:00-08:00 in-world (active_time_scale 4.7), slaapt overdag 08:00-18:00 in De Roost met versnelde tijd (sleep_time_scale 30) waarin de slaapconsolidatie een keer per cyclus draait.

## 2. Configuratiebestanden (leidend)
Plaats character-core.json en town-layout.json letterlijk in apps/server/config/.
- character-core.json: id alder, naam Alder, soort Alchemie-Uil, taal nl, nachtritme (active_start_hour 18, active_end_hour 8, active_time_scale 4.7, sleep_time_scale 30), visuals (compact_round_owl, kleuren #4A3B32, #D49B54, #2C2E43, monocle #FFB84C, accessoires oversized_tilted_wizard_hat, glowing_brass_monocle, small_leather_satchel, mood_animations), companion_npc Tik (opwindbare koperen kever, #C88A3B, zwerft over waypoints, flip_chance_per_minute 0.015), initial_needs (rest 0.15, curiosity 0.45, social 0.30, expression 0.35, quiet 0.20), need_decay_per_world_minute (rest_awake 0.0012, rest_sleeping -0.0085, curiosity 0.0011, social 0.0008, expression 0.0009, quiet 0.0006), character_sheet_locked met core/drives/quirks/fears (Nederlandse teksten leidend overnemen), evolution_rules (min_evidence_cycles_to_add_trait 6, cycles_without_evidence_to_prune 30, max_self_added_traits 15, max_long_term_memories 50).
- town-layout.json: version 1, town_name "Alder's Hollow", palette (night_sky #0E131F, dusk_sky #2B2438, day_sky #7C8FA6, ground #1E242B, path #353B45, lantern_glow #FFB84C, dither_color_levels 6), spawn_location roost, 8 locaties met id/naam/beschrijving/positie/prop_style/actions/need_deltas en global_actions (help_tik requires_companion_flipped, speak_aloud), en waypoint_graph: roost, atelier, terminal, shrine, payphone, sound_corner, pond, lookout. Locaties: roost (0,0,-12), atelier (-10,0,-4), terminal (10,0,-4), shrine (0,0,2, interactive_for_visitors true), payphone (11,0,7), sound_corner (-11,0,6), pond (-5,0,13), lookout (6,0,14). Acties o.a. rest_at_roost 120s, read_compass 45s, draw_in_atelier 90s (creates drawing), run_floppy 60s, write_mini_code 100s (creates code), inspect_shrine 45s, reply_to_offering (requires_pending_offering) 60s, use_payphone 55s, play_piano 75s, patch_synth 80s (creates music_patch), stare_at_pond 70s, observe_edge 65s.

## 3. Hybride beslissingsloop (Observe - Synthesize - Decide - Act)
1. Trigger: bezoeker laat een briefje achter bij de Shrine, een lopende actie eindigt, Tik rolt op zijn rug in de buurt, of een idle-timer verloopt.
2. Context assemblage (Mind): waar Alder is, wat er in de buurt is, berekende gevoelens (mood, energy), de 5 needs, relevante herinneringen, zijn character sheet en de strikte lijst met NU geldige acties.
3. LLM-keuze (Decide): het lokale Pi-model kiest 1 tot 3 opeenvolgende acties uit het aanbod, formuleert in eigen woorden waarom (why) en eventuele korte gesproken tekst (geen voorgeschreven dialoogregels).
4. Werelduitvoering en validatie (Act): de 1Hz-simulatie voert de acties uit of weigert ongeldige acties en koppelt het resultaat terug aan needs en geheugen.

### Zelf-evoluerend brein
- Character sheet: gelockte kern uit character-core.json plus self_added regels. Tijdens slaapconsolidatie mogen nieuwe regels worden toegevoegd op basis van harde herhaling (minimaal 6 cycli statistisch waargenomen, max 15 self-added traits). Een self-added regel die 30 cycli niet bevestigd wordt, wordt gepruned.
- Causaal wereldmodel ("What he has decided"): tijdens slaap analyseren welke activiteiten consequent positief of negatief effect hadden op mood en energy, met bewijskracht-teller (borne_out_count).
- Overtuigingen (beliefs) met confidence 0.0-1.0 en evidence-teller, plus een kompas-document dat Alder elke slaapcyclus in eigen woorden herschrijft als open vragen over zijn wereld.
- Begrensd competitief langetermijngeheugen (max 50, uit config): nieuwe herinneringen verdringen de zwakste op basis van strength, recency en recalled-teller. Velden: text, kind, strength, recalled, created_day, last_recalled_at.
- Interesse-levenscyclus: interest -> hobby -> mastery -> faded, met momentum en last_touched_day.

## 4. Raspberry Pi als lokaal AI-brein (LAN)
De Pi is vanaf de pc bereikbaar met hostnaam **aipi** (SSH; gebruiker en pad eerst ontdekken; tijdelijk wachtwoord [GEREDIGEERD]). Verken op de Pi welke inference-server draait (Ollama op :11434/v1/chat/completions of llama.cpp server met GBNF JSON-support, modellen, poort, evt. service) en gebruik dat als standaard LAN-endpoint. Nooit geheimen in de repo of frontend; alleen in .env op de server. Zet in de repo een .env.example.
- Inference node: OpenAI-compatible HTTP API op de Pi. World/simulation server: Node.js/TypeScript met Fastify, SQLite WAL, asynchrone LLM-worker, REST /api/v1/* en WebSocket/SSE. 3D web frontend: Next.js (App Router) + React + Three.js + Tailwind. De frontend praat nooit direct met de Pi.
- Non-blocking async worker met single-concurrency queue (max 1 actieve LLM-call tegelijk), timeout LLM_TIMEOUT_MS (bijv. 35s) met naadloze deterministische autopilot-fallback (source: "fallback").
- Multi-step move batching: elke LLM-aanroep levert 1-3 opeenvolgende acties (moves[]), configureerbare MIN_DECISION_INTERVAL_MS (bijv. 25-45s) voor routine-events; bezoekersberichten bij de Shrine krijgen prioriteit.
- Prompt-budget: routine-prompts onder 1500-2200 tokens, max_tokens 250-350. Statische instructies en gelockte character sheet altijd bovenaan de system prompt, zonder dynamische timestamps, voor KV-cache hergebruik.
- Tiered routing via .env: LLM_SMALL_* (standaard lokaal Pi-endpoint) voor dagelijkse beslissingen; LLM_BIG_* (standaard ook Pi, ruimere timeout tijdens slaapconsolidatie) om te schakelen naar zwaardere LAN-GPU of cloud-API. Strikte Zod-validatie van JSON, max 1 repair-retry, anders deterministische fallback.
- Test de echte verbinding met de Pi (health-check / chat completion) en documenteer het gebruikte endpoint/model in README. Houd timeouts realistisch en test met echte latency.

## 5. Stack en monorepo
TypeScript strict, pnpm workspaces, Node 22+. Backend Fastify + better-sqlite3 (WAL) + zod. Frontend Next.js App Router + React + Three.js (mag @react-three/fiber/drei of pure three in gecontroleerd canvas) + Tailwind. Shared package met types, Zod-schemas, actie- en API-contracten.
```
packages/shared/        types.ts, actions.ts, api-schemas.ts
apps/server/config/     character-core.json, town-layout.json
apps/server/src/sim/    WorldEngine.ts, NeedsSystem.ts, TimeSystem.ts, Pathfinder.ts, Autopilot.ts, CompanionNpc.ts
apps/server/src/brain/  LlmClient.ts, DecisionWorker.ts, PromptBuilder.ts, SleepConsolidator.ts, MemoryManager.ts, CharacterSheetManager.ts
apps/server/src/db/     schema.sql, Database.ts, repositories/
apps/server/src/api/    v1Routes.ts, wsHub.ts, shrineRoutes.ts
apps/web/src/scene/     TownScene.tsx, AlderMesh.tsx, TikMesh.tsx, DitherMaterial.ts, CameraController.tsx, WorldProps.tsx
apps/web/src/app/       /, /brain, /memories, /facts, /developers
```
(Exacte bestandsnamen mogen afwijken waar nodig, maar de scheiding en functionaliteit moeten er zijn.)

## 6. SQLite WAL-schema (tabellen)
1. agent_state singleton id=1: world_day, world_minute (0-1440), is_sleeping, current_location, pos_x, pos_y, pos_z, current_action, action_started_at, action_ends_at, thought, speech, need_rest, need_curiosity, need_social, need_expression, need_quiet, mood, energy, feeling_words, weather_mood_modifier, updated_at.
2. character_sheet_lines: id, section (core/drives/fears/quirks/self_added), text, locked, evidence_nights, last_confirmed_day, created_at, active.
3. memories: id, text, kind (episodic/social/creation/discovery), strength, recalled, created_day, created_at, last_recalled_at. Max max_long_term_memories actieve rijen; bij overloop de laagste score (strength * recency_decay + log(recalled+1)) verdringen/archiveren.
4. beliefs: id, text, confidence (0-1), evidence, updated_at.
5. causal_learnings: id, action_type, location_id, effect_summary, avg_mood_delta, avg_energy_delta, borne_out_count, updated_at.
6. interests: id, topic UNIQUE, stage (interest/hobby/mastery/faded), momentum, last_touched_day, history_json.
7. action_log: id, world_day, world_minute, action_type, target_location, payload_json, reason_why, speech, decision_source (small_model/big_model/queued/autopilot/fallback), model_name, prompt_tokens, completion_tokens, latency_ms, created_at.
8. shrine_offerings: id, visitor_name, message, attachment_url, status (pending/kept/rejected), agent_reply, created_at, reviewed_at.
9. waiting_room_tasks: id, offering_id, requester_name, task_summary, status (offered/accepted/completed/faded), created_at, updated_at.
10. artifacts: id, kind (drawing/code/diary/music_patch/compass), title, content, world_day, created_at.

## 7. Deterministische simulatieregels (1Hz)
- Tijdverloop: actieve uren 18:00-08:00 in-world met active_time_scale 4.7 (1 echte seconde = 4,7 in-world seconden); slaapuren 08:00-18:00 of is_sleeping=true met sleep_time_scale 30, waarin SleepConsolidator 1x per cyclus draait. Begin bij spawn roost en initial_needs uit config.
- Needs: elke behoefte loopt op richting 1.0 volgens need_decay_per_world_minute (rest daalt tijdens slaap), elke voltooide actie past de need_deltas uit town-layout toe en logt voor/na mood en energy.
- energy = clamp(1 - 2 * need_rest, -1, 1)
- mood = clamp(1 - 2 * weighted_average(needs) + recent_event_bonus + weather_mood_modifier, -1, 1)
- Companion Tik: zwerft deterministisch over waypoints uit town-layout; kleine kans per minuut (flip_chance_per_minute) om op zijn rug te rollen (state flipped), wat help_tik ontgrendelt zodra Alder in de buurt is. Na hulp weer rechtop.
- Action registry & validator: alleen acties die op dit moment geldig zijn aan de LLM geven. Locatie-acties automatisch vooraf laten gaan door walk_to via Pathfinder over waypoint_graph. reply_to_offering alleen bij pending offering, help_tik alleen bij flipped Tik, rest_at_roost tijdens slaap.

## 8. Strikte LLM-contracten
Beslissing (Zod-gevalideerd):
```json
{ "feeling_words": "korte beschrijving van je gevoel nu (max 12 woorden)", "thought": "interne gedachte in eerste persoon (max 25 woorden)", "moves": [ { "action": "walk_to", "target": "atelier", "params": {}, "why": "korte reden in eigen woorden", "speech": "optioneel iets om hardop te zeggen of null" } ] }
```
System prompt (statische prefix) bevat de gelockte en actieve regels uit character_sheet_lines en de kerninstructie: "Je bent Alder... Kies 1 tot 3 opeenvolgende acties uitsluitend uit available_actions. Verzin geen acties buiten de lijst. Antwoord UITSLUITEND met geldig JSON volgens het schema." (Taal nl, passend bij de Nederlandse character sheet.)
User prompt compact: time, location & nearby, state (5 needs, mood, energy), recent_moves (laatste 5), top_memories (5), causal_hints (4), active_requests, available_actions.
Slaapconsolidatie (1x per nacht, mag 30-90s duren): input daglogboek, patronen met >=6 tellingen, huidige beliefs/compass en kandidaat-herinneringen; output strikte JSON met diary_entry, new_memories[] (1-3 met kind en strength), belief_updates[], optioneel sheet_proposal (alleen bij >=6 bevestigingen) en compass_update. Schrijf ook een artifact diary en een compass artifact.

## 9. API en realtime
Alle REST-endpoints read-only (behalve shrine POST), CORS, vorm { "v": 1, "at": "<ISO>" }:
- GET /api/v1/now (cache 15s): doing, thought, speech, feeling (mood, energy, words), needs, world (dag, klok, weer, slapend), position (x,y,z,location).
- GET /api/v1/feed?limit=20: laatste acties met text, why, source, world_day, world_minute.
- GET /api/v1/mind: gedachten, waiting_room, beliefs, compass, interests, causal_learnings.
- GET /api/v1/memories (cache 300s): beliefs[] en long[].
- GET /api/v1/who: name, core, sheet_locked[], sheet_self_added[].
- GET /api/v1/facts: model-calls vandaag, tokens vandaag, verdeling decision sources (24u), geleefde dagen.
- POST /api/v1/shrine/offerings: bezoeker laat bericht/verzoek achter (rate-limited, validatie; inzending wordt pending offering en triggert Alder met prioriteit).
- WS /ws/world (of SSE /api/v1/stream): push-updates van positie, actie-events, tekstballonnen, dag/nacht-belichting. Retourneer 503 net als Pino als het brein slaapt/herstart waar passend.

## 10. Three.js wereld en visuele stijl
- Low-poly 3D-stadje Alder's Hollow met alle 8 locaties op de coördinaten uit town-layout, herkenbare props per prop_style (toren met warm raam, atelier met ezel, CRT-booth met groene gloed, stenen shrine met kaarsjes, koperen telefooncel, piano + mini-synth, reflecterende donkere vijver met riet, houten reling aan de rand), paden volgens waypoint_graph, lantaarns, dag/nacht-hemel en palette uit config.
- Material-level Bayer 4x4 ordered dithering via onBeforeCompile op MeshStandardMaterial/MeshLambertMaterial, met gl_FragCoord.xy voor kleurkwantisatie naar de kleurniveaus uit de palette. Geen zware post-processing pass; moet 60 FPS halen op desktop en mobiel.
- Procedurele low-poly Alder (compacte ronde uil, puntmuts, koperen monocle met emissive #FFB84C, schoudertas) en Tik (koperen kever), met eenvoudige statische/procedurele animaties: waggel-loop, denken (head_tilt_slow), slapen, slouched_blinking bij hoge rest, ear_tufts_perk bij hoge curiosity, gentle_flutter_hop bij hoge mood, Tik flip en rechtop.
- Camera: Follow Alder (standaard), Free Orbit / Walk Town. Klikken op Shrine opent een modal om een briefje/verzoek achter te laten. HUD toont huidige actie, gedachteballon, needs-balken en links naar /brain, /memories, /facts, /developers. Alles responsief, ook 390 px.
- Extra pagina's: /brain (character sheet, beliefs, causal model, interests), /memories (langetermijngeheugen), /facts (live telemetrie en decision-source-verdeling), /developers (API-docs).

## 11. Interactie & creatie
- Shrine: bezoekers laten berichten/verzoeken achter; Alder inspecteert ze, bewaart of wijst af, schrijft antwoorden en zet concrete verzoeken in de Waiting Room ("What people have asked of him").
- Atelier: tekenmodule (procedurele SVG/Canvas tekeningen op basis van LLM-instructies) opgeslagen in artifacts (drawing), toonbaar in de UI.
- Oude Terminal: virtuele floppy's draaien en kleine HTML/JS mini-creaties opslaan/tonen als code artifacts.
- Klankhoek: piano/synth-acties, music_patch artifact (bijv. compacte synth-parameters).
- Compass/dagboek: artifacts en zichtbaar op /brain.
- Externe optionele "omgevingspuls" (weer/homelab/markt) mag eenvoudig via weather_mood_modifier, maar geen externe betaalde diensten of geheimen nodig.

## 12. Fasen (werk in golven, test en bewijs per fase)
1. Fase 1 - Core simulatie, SQLite, Pi LLM-koppeling (MVP headless): monorepo, configs laden, schema, WorldEngine 1Hz, NeedsSystem, TimeSystem, Pathfinder, Autopilot, LlmClient, DecisionWorker, /api/v1/now + /api/v1/feed. Test: health-check tegen Pi-endpoint en simulatie draait autonoom zonder dat de 1Hz-loop blokkeert of vastloopt.
2. Fase 2 - Zelf-evoluerend brein en slaap: MemoryManager, CharacterSheetManager (6/30), causal_learnings, beliefs, interests, SleepConsolidator, /api/v1/mind, /memories, /who, /facts. Test: versnelde simulatie van 10 in-world dagen verifieert slaapreflectie, dagboek, causale effecten en geheugen-evictie.
3. Fase 3 - 3D Three.js wereld: WS/SSE hub, Alder's Hollow met alle locaties en paden, dag/nacht, DitherMaterial (Bayer 4x4), Alder en Tik procedureel met animaties, live HUD. Test in browser (desktop en 390 px), consolefouten 0.
4. Fase 4 - Interactie: Shrine+offerings+Waiting Room, Atelier tekenmodule, Terminal mini-code, Klankhoek, inspectorpagina's /brain /memories /facts /developers. Test de volledige flow (briefje plaatsen -> Alder reageert -> artifact zichtbaar).
5. Fase 5 - Productie: zorg dat de hele app 24/7 kan draaien (bij voorkeur op de Raspberry Pi met systemd/Docker Compose, of aantoonbaar lokaal op de pc), met automatische SQLite-backups. Zet de publieke site live via de bestaande VPS/Caddy als dat veilig en mogelijk is; anders lokaal op de pc/Pi houden en in de app een duidelijke start/README geven. Documenteer hoe Merlijn het start, stopt, waar het draait en welke URL het heeft. Geen geheimen in git. Geen AI-vermelding in commits/PR's/releases; push alleen wat werkt.

## 13. Kwaliteitseisen
- Alles data-driven uit de twee JSON-configs; teksten van Alder in het Nederlands, kort, droog, bedachtzaam, nooit als een assistent.
- Schrijf echte tests voor de deterministische simulatie, needs, tijd, pathfinding, autopilot, Zod-validatie, geheugen-evictie en de 6/30-regels. pnpm test en build moeten groen zijn.
- Gebruik de echte Pi-verbinding en meet latency; bij timeout moet fallback werken zonder dat de simulatie stopt.
- Respecteer de Freebuff swarm-regels: max 5 subagents tegelijk per golf, meerdere golven mogen; ieder zijn eigen taak en bestanden, integreer daarna zelf en test alles.
