# Alder's Hollow — uitbreidingsplan (17 december 2026)

> **Let op (19 december 2026):** dit is een gedateerd plan-snapshot. De wereldklok loopt inmiddels 3× (8 echte uren per werelddag, `day_length_sec: 28800`, slaap 09:00–16:00 wereldtijd) en is niet gelijk aan Europe/Amsterdam; `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers` zijn weer actieve pagina's en alleen `/facts` redirect naar `/`. Zie `README.md` en `BLUEPRINT.md` voor de actuele stand.

Dit plan is de definitieve technische uitwerking van de uitbreidingsbriefing (`UITBREIDING-PROMPT.md`) en het plan van Kimi K3.1 Pro (`UITBREIDING-PLAN-KIMI.md`). Het beschrijft de vijf werkpunten: grotere wereld met zes locaties en waypoints, twee nieuwe needs plus zes hulpacties voor Merlijn, first person met spel-UI en aparte admin-pagina, de wereldklok gelijk aan Merlijns lokale tijd (Europe/Amsterdam), en meer variatie in spraak en tekeningen. De bijbel (`BLUEPRINT.md`) en de overige docs zijn op deze richting bijgewerkt.

## 1. Wereld: drie keer de oppervlakte

De oude wereld was 22 breed (x −11…11) bij 26 diep (z −12…14), dus 572 eenheden². De nieuwe bounds zijn `2W × 1,5D`: **44 × 39 = 1716 eenheden²**, exact drie keer de oppervlakte. Alle bestaande acht locaties en coördinaten blijven staan. De bounds, waterzone, brug, locaties, waypoints, lanterns en het waypoint-netwerk staan vast in `apps/server/config/town-layout.json` (geen runtime-afhankelijkheid van oude bounds).

- **Bounds:** `{ minX: -22, maxX: 22, minZ: -18.5, maxZ: 20.5, width: 44, depth: 39, previous_width: 22, previous_depth: 26 }`.
- **Water:** `water: [{ id: "pond", x: -5.4, z: 15.7, rx: 3.6, rz: 1.9 }]` (ellips).
- **Brug:** `bridges: [{ id: "old_bridge", x1: -5, z1: 13.5, x2: -2.4, z2: 17.8, width: 2.4 }]`.
- **Behoud:** de acht oude locaties (`roost`, `atelier`, `terminal`, `shrine`, `payphone`, `sound_corner`, `pond`, `lookout`) houden hun id, positie, `prop_style` en acties. Alle bestaande `need_deltas` zijn qua teken omgeklapt naar de nieuwe fulfillment-semantiek (zie §2); de magnitudes zijn gelijk gebleven.

### Nieuwe locaties

Elke locatie heeft `id`, `name_nl`, `description_nl`, `position`, `prop_style`, `actions[]`, `waypoints[]` en `lanterns[]`. Elke actie heeft `duration_sec`, `need_deltas` (positief = vervulling stijgt) en Nederlandse `reactions_nl`.

| id | Naam | Positie (x, z) | prop_style | Acties (duration_sec, need_deltas) |
|---|---|---|---|---|
| `night_market` | Nachtmarkt | −15,4 / −5,2 | `night_market_stall_with_canopy` | `browse_stall` 45 s `{curiosity: 0.12, stimulation: 0.18}`; `count_lanterns` 40 s `{quiet: 0.08, curiosity: 0.10}` |
| `old_bridge` | Oude brug | −3,5 / 15,8 | `old_stone_pond_bridge` | `watch_water` 40 s `{quiet: 0.10, rest: 0.05}`; `listen_under_bridge` 50 s `{quiet: 0.14, curiosity: 0.08}` |
| `kitchen_garden` | Moestuin en voedselhoek | 14,96 / −5,72 | `vegetable_garden_beds_basket` | `eat_snack` 20 s `{food: 0.45, social: 0.05}`; `tend_garden` 90 s `{expression: 0.10, stimulation: 0.08, food: 0.05}` |
| `archive` | Nachtarchief | −13,64 / 9,88 | `archive_bookshelf_cabinet` | `read_archive` 90 s `{curiosity: 0.20, stimulation: 0.15, quiet: 0.05}`; `study_patterns` 80 s `{curiosity: 0.18, expression: 0.08}` |
| `watchtower` | Houten uitkijktoren | 14,96 / 10,4 | `wooden_watchtower` | `observe_sky` 60 s `{curiosity: 0.12, expression: 0.08, quiet: 0.06}`; `map_stars` 70 s `{curiosity: 0.14, expression: 0.10}` |
| `dark_grove` | Donker bosje | 0 / 16,12 | `dark_grove_gate` | `explore_grove` 75 s `{curiosity: 0.18, quiet: -0.04}`; `listen_owls` 55 s `{quiet: 0.12, social: 0.06}` |

### Waypoints en waypointgraph

Naast de locaties zijn er negen waypoint-nodes zonder acties (`waypoints[]`): `market_junction` (−7,5; −9), `archive_steps` (−14,6; 2,2), `bridge_south` (−5; 13,5), `bridge_mid` (−3,8; 15,6), `bridge_north` (−2,4; 17,8), `tower_base` (12,2; 12,6), `tower_top` (14; 11,3), `grove_gate` (5,5; 16,4) en `grove_inner` (1,5; 16,6). De waypointgraph is ongericht (elke edge staat in beide richtingen) en bevat alle bestaande edges plus:

- `roost–market_junction–night_market–payphone`
- `night_market–shrine` en `night_market–archive_steps–archive`
- `archive–terminal`
- `pond–bridge_south–bridge_mid–bridge_north–kitchen_garden`, plus `bridge_mid–old_bridge`
- `kitchen_garden–atelier` en `kitchen_garden–dark_grove`
- `lookout–tower_base–tower_top–watchtower`, plus `tower_top–watchtower`
- `tower_base–grove_gate–grove_inner–shrine`

De twee extra edges (`bridge_mid–old_bridge` en `tower_top–watchtower`) zijn nodig om de locaties `old_bridge` en `watchtower` via het netwerk te bereiken. Alleen de brug-edges (`bridge_south–bridge_mid`, `bridge_mid–bridge_north`, `bridge_mid–old_bridge`) overschrijden de waterellips; alle andere edges lopen over land. `Pathfinder` kent nu zowel locaties als waypoints als knopen; in de 3D-wereld worden paden langs alle edges getekend en krijgt de brug een eigen dek. Elke locatie heeft twee `lanterns[]`; waypoints met `lantern: true` krijgen een lantaarnpaal. De echte 3D-assets komen uit de TRELLIS-sessie (zie `docs/trellis-assets.md`); tot die tijd (of als het manifest ontbreekt) tonen procedurele low-poly placeholders dezelfde plekken in de bestaande palette en Bayer-dither-stijl.

## 2. Needs: zeven behoeften met fulfillment-semantiek

Alle zeven needs gebruiken dezelfde betekenis: **0 = groot tekort, 1 = volledig vervuld**. Positieve `need_deltas` verhogen de vervulling. De vijf oude needs zijn in `town-layout.json` omgeklapt; bestaande databases krijgen bij de eerste start een eenmalige migratie (`kv.needs_semantics_v2`) die de oude waarden omrekent (`1 − waarde`) en de kolommen `need_food` en `need_stimulation` toevoegt. De regels staan data-driven in `apps/server/config/needs.json`:

| Need | Label | decay_per_sec | Drempel | Start | Gewicht | Tekort-spraak |
|---|---|---|---|---|---|---|
| `rest` | Rust | 0,00002 (slaap: +0,0001416667/s) | 0,30 | 0,85 | 0,22 | "Ik ben moe." |
| `curiosity` | Nieuwsgierigheid | 0,0000183333 | 0,30 | 0,55 | 0,15 | "Er blijft iets te onderzoeken." |
| `social` | Sociaal | 0,0000133333 | 0,30 | 0,70 | 0,15 | "Ik mis bezoek." |
| `expression` | Expressie | 0,000015 | 0,30 | 0,65 | 0,11 | "Ik wil iets maken." |
| `quiet` | Stilte | 0,00001 | 0,25 | 0,80 | 0,10 | "Het is me te druk." |
| `food` | Voeding | 0,0000116667 | 0,35 | 0,70 | 0,15 | "Ik heb honger." |
| `stimulation` | Prikkels | 0,0000133333 | 0,35 | 0,55 | 0,12 | "Ik verveel me." |

- Tijdens slaap herstelt `rest` met `recovery_per_sec_sleeping`; de andere needs dalen dan met factor `sleep_decay_factor` (0,35). `recovery_cap` is 1.
- `energy = clamp(2 × rest − 1, −1, 1)`; `mood = clamp(2 × gewogen gemiddelde − 1 + recent_event_bonus + weather_mood_modifier, −1, 1)`. Beide blijven in de API tussen −1 en 1.
- `missingNeeds()` geeft alleen needs onder hun drempel, gesorteerd op grootste tekort; `need_meta` bevat alle zeven met percentage (`Math.round(clamp01 × 100)`).
- Tekorten worden expliciet: bij het overschrijden van een drempel zet de engine de bijbehorende tekort-zin als spraakbubbel (met TTL) en de prompt noemt de tekorten. De HUD toont "Wat Alder mist" en percentages; nooit ruwe fracties.
- De HUD toont stemming en energie eveneens als percentage (mood/energy −1…1 omgerekend naar 0…100%).

## 3. Hulpacties voor Merlijn

Zes soorten hulp, data-driven in `apps/server/config/help-actions.json`. Een hulpactie is een echte wereldactie: de engine laat Alder via de waypointgraph naar de doelplek lopen en de bijbehorende actie uitvoeren; pas bij voltooiing worden de effecten eenmalig toegepast.

| Soort | Label | Doel | Effect (need_deltas) | Duur | Cooldown |
|---|---|---|---|---|---|
| `food` | Eten brengen | `kitchen_garden` | `food +0.45`, `social +0.05` | 20 s | 90 s |
| `gift` | Iets tegen verveling geven | huidige plek van Alder (`$alder`) | `stimulation +0.40`, `curiosity +0.10` | 30 s | 90 s |
| `message` | Boodschap achterlaten | `shrine` (maakt shrine-offering) | `social +0.20` | 40 s | 30 s |
| `task` | Taakje klaarzetten | taaklocatie (`$task`) | `stimulation +0.20`, `expression +0.10` | 55–75 s | 90 s |
| `company` | Gezelschap houden | huidige plek van Alder (`$alder`) | `social +0.30` | 50 s | 120 s |
| `project` | Helpen bij een project | `atelier` | `expression +0.25`, `social +0.10` | 70 s | 120 s |

- **Taken:** `water_plants` (Planten water geven, `kitchen_garden`, 60 s), `check_lantern` (Lantaarns controleren, `night_market`, 55 s), `sort_archives` (Archief ordenen, `archive`, 75 s).
- **Project:** `atelier_project` ("Het atelierproject: een koperen sterrenkaart"), 4 stappen van 0,25; elke hulp verhoogt de voortgang en rondt af bij 1,0.
- **Levenscyclus:** `queued → active → completed` (of `expired`/`cancelled`). De engine pakt een queued hulpactie op zodra hij wakker en idle is, vóór een nieuwe LLM-beslissing. Tijdens slaap (08:00–18:00) blijft hulp `queued` en staat klaar voor de avond. Queue-limiet: 5 (queued + active).
- **Idempotentie en opslag:** tabellen `help_actions` (met unieke `idempotency_key`), `help_effects` (uniek op `(help_action_id, effect_type)`), `visitor_tasks`. Een replay met dezelfde `idempotency_key` geeft het bestaande record terug met `200` en `created: false`. Effecten worden nooit twee keer toegepast.
- **Herinnering:** bij voltooiing schrijft de engine een `social`-herinnering met een gestructureerd `help_completed`-event in `memories.meta_json` (actor, help_action_id, soort, effecten, tick, werelddag/minuut, locatie).
- **LLM-rol:** het breinmodel mag alleen de Nederlandse reactie formuleren (event-driven, via de DecisionWorker, met de deterministische `reaction_nl`-terugval als de LLM niet bereikbaar is). Needs, paden en voortgang worden nooit door een LLM bepaald en er is nooit een LLM-call in de 1 Hz-tick.
- **Validatie en fouten:** payloads per soort gevalideerd (`validateHelpPayload`), bericht max 300 tekens, taak-/project-id's uit config, notities max 120–160 tekens, onbekende velden → `400`. Cooldown of volle queue → `409` (`HELP_COOLDOWN` / `HELP_QUEUE_FULL` / `HELP_UNAVAILABLE`, met `retry_after_seconds` waar van toepassing). Rate limit per IP: 30 per minuut en 300 per dag → `429 RATE_LIMITED`.

### Payload per soort

| Soort | Payload-velden |
|---|---|
| `food` | `note?` (max 160) |
| `gift` | `item_nl` (1–80, verplicht), `note?` (max 160) |
| `message` | `message` (1–300, verplicht), `visitor_name?` (1–40) |
| `task` | `task_id` (uit `tasks`), `note?` (max 120) |
| `company` | `note?` (max 160) |
| `project` | `project_id?` (standaard `atelier_project`), `note?` (max 120) |

## 4. API

Bestaande endpoints en contracten blijven; het antwoordformaat (`v`, `at`, fout-envelope, CORS, bodylimiet 32 kB) is ongewijzigd. Zie `docs/API.md` voor voorbeelden.

- `GET /api/v1/now` (alias: `GET /api/v1/state`) is uitgebreid met `need_meta[]`, `missing[]`, `help_actions[]` (actieve en wachtende hulpacties), `speech_expires_at` en `doing.progress_percent`. `needs` heeft zeven sleutels met fulfillment-semantiek; `world.clock` is de lokale tijd in Europe/Amsterdam.
- Nieuw: `GET /api/v1/help/actions` (beschikbare acties met reden/cooldown, taken, projectvoortgang, recente acties, queue-status, slapend, `missing`), `POST /api/v1/help/actions` met `{ kind, payload, idempotency_key, visitor_id? }` (201 bij nieuw, 200 bij idempotente replay), en `GET /api/v1/help/actions/:id` (status, toegepaste effecten, gekoppelde `visitor_task`).
- `POST /api/v1/help/actions` publiceert een `help`-event op WebSocket/SSE. `feed` toont hulpacties met hun Nederlandse actielabel (bijv. "Alder eet bij de voedselhoek").
- Alle overige routes blijven read-only; schrijfacties zijn nu `POST /api/v1/shrine/offerings` en `POST /api/v1/help/actions`.

## 5. Tijd: klok gelijk aan Merlijns lokale tijd

- Wereldtijd loopt 1:1: `active_time_scale = 1`, `sleep_time_scale = 1`, `day_length_sec = 86400`, `timezone = "Europe/Amsterdam"` in `character-core.json`. Een werelddag duurt 24 echte uren.
- De wereldklok is de echte lokale tijd van Merlijn (Europe/Amsterdam, DST-bewust via `Intl.DateTimeFormat` met `timeZone`): bij 11:55 is het in de wereld 11:55. `TimeSystem.syncToLocal(epochMs)` rekent UTC om naar lokale minuten en een `dateKey`; `zonedClock`, `localMinuteOfDay`, `localDateKey` en `daysBetweenDateKeys` zijn los getest (winter- en zomertijd).
- De engine synchroniseert bij de start op de echte klok en houdt de klok in productie gelijk aan de wandklok (correctie bij drift en datumovergang, dag+teller loopt door over middernacht). Met een expliciete `nowMs` (tests) blijft het gedrag deterministisch.
- Het nachtritme van Alder blijft: actief 18:00–08:00, slapen 08:00–18:00 in De Roost. Gevolg voor bezoekers: overdag (Nederlandse tijd) zien ze een slapende Alder; hulpacties kunnen wel worden klaargezet en worden bij 18:00 opgepakt. 's Avonds en 's nachts is Alder wakker.

## 6. Spraak en tekeningen

### Spraak

- Elke actie of beslissing krijgt een situationele Nederlandse zin. Het breinmodel levert die aan via `moves[].speech` (verplicht in de prompt, max ±12 woorden, niet herhalen uit recente uitspraken). Als het model geen zin geeft of de autopilot kiest, pakt de engine deterministisch een passende zin uit `reactions_nl` van die actie (minimaal drie varianten per actie).
- De oude zin blijft nooit plakken: bij een nieuwe actie zonder spraak wordt de oude spraak gewist. Spraak heeft een TTL van `speech_ttl_sec: 25` seconden (`speech_expires_at` in `/now`); daarna verdwijnt hij uit de bubbel en de HUD.
- Bij het overschrijden van een need-drempel (honger, verveling, gemis van bezoek, moeheid, enz.) verschijnt de bijbehorende tekort-zin als spraakbubbel, en de prompt vraagt Alder het tekort in gedachte of uitspraak te benoemen.
- In de viewer komen gedachten en uitspraken boven Alder's hoofd én in een log met tijd (`HH:MM`) en werelddag (`Dag N`).

### Tekeningen

- De motievenpool is uitgebreid naar 22+ motieven die bij de wereld horen (vijver, oude brug, nachtmarkt, moestuin, archief, uitkijktoren, donker bosje, Tik, kompas, telefooncel, piano, terminal, altaar, sterren, enz.).
- De generator heeft twaalf compositiefamilies in plaats van altijd dezelfde uil-met-maan: o.a. uil, maan/sterrenhemel, vijver/brug, markt met lantaarns, moestuin, archief/terminal, bosje, toren, altaar, Tik, klank en abstract. De maan en de uil zijn niet meer in elke tekening aanwezig; posities, kleuren en vormen variëren per seed binnen de palette.
- Herhaling wordt actief vermeden: `PromptBuilder` toont recente creaties en motieven en vraagt om een nieuw motief; `ArtifactGenerator` accepteert `avoidMotifs` en wijkt uit als het gevraagde motief recent gebruikt is; de autopilot roteert door de pool en slaat recente titels over.

## 7. First person, spel-UI, admin en fullscreen

- **First person is standaard.** `CameraMode = "first" | "follow" | "orbit"`; de home start in `first`. De camera staat op ooghoogte (1,72), beweegt met WASD/pijltjes/joystick (Shift sneller), kijkt rond met slepen, blijft binnen de rechthoekige bounds en kan niet door water lopen behalve over de brug (`isWalkable`). `1/2/3` en `C` wisselen van stand.
- **Bubbels en log.** Gedachte en uitspraak van Alder staan boven zijn hoofd (geprojecteerd, ook in first person) en worden gelogd in de viewer met tijd en werelddag. Spraak verdwijnt na de TTL of zodra `speech_expires_at` voorbij is.
- **Spel-UI als overlay.** De home is een full-viewport game-shell (`100dvh`) met de 3D-wereld eronder en de HUD als overlay: klok (lokale tijd, dag, dag/nachtbalk, tempo 1:1), actie met voortgang in procenten, needs in procenten (zeven stuks, op 390 px in twee kolommen), "Wat Alder mist", compacte hulp-sectie met de zes acties en cooldowns, log, mini-kaart, companion en fullscreen/UI-knoppen. Geen horizontale scroll op 390 px.
- **Panelen in de wereld.** Wat eerder verspreid stond over De Hollow, Brein, Herinneringen en Feiten is nu te openen vanuit de wereld tijdens first person: via rechtsklik (contextmenu), de Menuknop of `E` bij een locatie. Panelen: Gedrag (wat Alder nu doet en recent deed), Stats (needs, stemming, energie, voortgang), Interesses, Tekeningen & creaties, Herinneringen, Overtuigingen, Karakterblad en Feiten. Panelen renderen binnen de wereld-stage, zodat ze ook in fullscreen zichtbaar blijven.
- **Admin/backend-pagina.** Alleen `/admin` toont de volledige details en ruwe data (volledige `now`, `mind`, `memories`, `who`, `facts`, `feed`, hulpacties en ruwe JSON). De oude bezoekerspagina's `/brain`, `/memories` en `/facts` redirecten naar `/`; `/developers` blijft voor de API-uitleg. De header/footer staan niet over de game-shell maar op de admin/developers-pagina's.
- **Fullscreen.** Fullscreen blijft het einddoel: de wereld vult het scherm al standaard, en de Fullscreen API (`F`/Scherm-knop) maakt de wereld-stage schermvullend met de spel-UI als overlay. De Shrine-modal verlaat eerst fullscreen (bekende les: een portal naar `document.body` valt buiten het fullscreen-element); de in-world panelen en hulpacties blijven binnen de stage en werken in fullscreen.
- **TRELLIS-assets.** De map `apps/web/public/assets/trellis/` is exclusief eigendom van de TRELLIS-sessie. De app leest daar alleen `manifest.json` en GLB's (via `TrellisAssets.ts`, met validatie en padcontrole); ontbreekt het manifest, dan blijven de placeholders zichtbaar zonder consolefouten.

## 8. Bestanden

**Shared en config (`packages/shared/src`, `apps/server/config`)**
- `types.ts`, `api-schemas.ts`, `needs.ts`, `help.ts`, `world.ts`, `actions.ts`, `index.ts`
- `character-core.json`, `town-layout.json`, `needs.json`, `help-actions.json`

**Server (`apps/server/src`)**
- `config.ts`, `contracts.ts`
- `sim/NeedsSystem.ts`, `sim/TimeSystem.ts`, `sim/Pathfinder.ts`, `sim/ArtifactGenerator.ts`, `sim/Autopilot.ts`, `sim/WorldEngine.ts`, `sim/CompanionNpc.ts`, `sim/index.ts`
- `help/HelpService.ts`
- `brain/PromptBuilder.ts`, `brain/DecisionWorker.ts`, `brain/SleepConsolidator.ts`, `brain/LlmClient.ts`, `brain/MemoryManager.ts`, `brain/CharacterSheetManager.ts`, `brain/InterestManager.ts`, `brain/validation.ts`
- `db/schema.sql`, `db/Database.ts`, `db/migrations/20261217_help_and_needs.sql`
- `api/app.ts`, `index.ts`

**Web (`apps/web/src`)**
- `scene/TownScene.tsx`, `scene/TownWorld.tsx`, `scene/WorldProps.tsx`, `scene/NewProps.tsx`, `scene/CameraController.tsx`, `scene/TrellisAssets.ts`, `scene/worldMath.ts`
- `lib/worldControls.ts`, `lib/percent.ts`, `lib/hud.ts`, `lib/api.ts`, `lib/useWorldSocket.ts`, `lib/config.ts`, `lib/format.ts`
- `components/HomeClient.tsx`, `components/HelpPanel.tsx`, `components/WorldPanels.tsx`, `components/WorldContextMenu.tsx`, `components/VoiceLog.tsx`, `components/DayNightClock.tsx`, `components/MiniMap.tsx`, `components/TownViewport.tsx`, HUD-onderdelen, `components/ShrineModal.tsx`
- `app/page.tsx` (game-shell), `app/admin/page.tsx` (ruwe data), `app/brain|memories|facts/page.tsx` (redirect naar `/`), `app/developers/page.tsx`, `components/SiteHeader.tsx`, `components/SiteFooter.tsx`

**Tests**
- Server: `needs.test.ts`, `help-actions.test.ts`, `world-graph.test.ts`, `time.test.ts`, `api.test.ts`, `sim.engine.test.ts`, `sim.time.test.ts`, `tenDays.test.ts`, plus bijgewerkte bestaande brein-/db-tests.
- Web: `percent.test.ts`, `hud.test.ts`, `trellisManifest.test.ts`, `camera.test.ts`, `scene.test.ts`, `worldControls.test.ts`.

## 9. Testaanpak

- **Unit en integratie (server):** needs-regels (verval, slaapherstel, drempels, percentages, tekort-sortering), hulpvalidatie en API (idempotentie, cooldown, queue vol, 400/409/429), engine-uitvoering van hulp (lopen, effect eenmalig, herinnering met `meta_json`, slaap-queue, taak/project), waypointgraph (3× oppervlakte, symmetrie, connectiviteit, alleen brug over water, acties compleet), tijd (1:1, 24-uursdag, Amsterdam winter/zomertijd, engine-sync), spraak-TTL en tekort-spraak, tekeningvariatie (motieven en composities verschillen, niet altijd maan+uil), en de bestaande 10-daagse simulatie en brein-tests.
- **Web:** porcentweergave en HUD-model (geen ruwe fracties, 2 kolommen op 390 px), manifest-parser/placeholder-terugval, first-person camera en wereldbesturing, scene/water/brug.
- **Checks:** `pnpm -r typecheck`, `pnpm test`, `pnpm -r build`, `pnpm simulate:10d`.
- **Live:** na deploy controleren op `https://alder.tovie.it.com`: `/api/v1/now` (klok = Europe/Amsterdam, zeven needs, `need_meta`, `missing`), `/api/v1/help/actions`, een hulpactie plaatsen (idempotent), feed, en een mobiele controle op 390 px (geen horizontale scroll, needs in twee kolommen, hulp-sectie bruikbaar).

## 10. Risico's en open punten

- **TRELLIS-assets:** de GLB's en het manifest komen uit de aparte TRELLIS-sessie (chat 87349844) en staan nog niet in de repo; tot die tijd staan overal placeholders. De app valt stil terug als het manifest ontbreekt of ongeldig is. De assetmap wordt door deze implementatie nooit beschreven.
- **VRAM/TRELLIS.2:** het model- en VRAM-budget is ongewijzigd (Inkling-2-Mini SQ-10 + TRELLIS.2 passen krap samen op de 20 GB-kaart; zie `docs/MODEL-KEUZE.md`). Hulp- en spraakreacties gebruiken hetzelfde lokale model via Strata en zijn event-driven; er komen geen extra gelijktijdige calls bij.
- **Bestaande database:** de migratie (`20261217_help_and_needs.sql` + kolomtoevoeging + eenmalige needs-omklap) draait automatisch bij het starten en is idempotent. Maak vóór de live-deploy een backup.
- **Klok-sync:** bij herstart wordt de wereldklok naar de echte Amsterdamse tijd gezet; de dagteller loopt door over middernacht. Tijdens slaap (08:00–15:00) worden hulpacties gequeued en pas rond 15:00 uitgevoerd; dat is gewenst gedrag, geen storing.
- **Beveiliging:** `POST /api/v1/help/actions` heeft eigen Zod-validatie, idempotency keys, cooldowns, queue-limiet en rate limit; de bestaande Shrine-flow en CORS/WebSocket-regels blijven intact. De admin-pagina toont alleen wat de bestaande publieke API al biedt (geen sleutels of ruwe LLM-config).
- **Live bewijs:** testcijfers en live-metingen worden na de implementatie en deploy in het eindrapport en in `docs/AUDIT.md` bijgewerkt; in dit plan staan geen verzonnen metingen.

## 11. Tweede uitbreiding (17 december 2026): vrij lopen, zones, meer activiteiten en FTS5-retrieval

Deze ronde bouwt voort op de eerste uitbreiding. De wereld groeit van 44 × 39 (1716) naar **80 × 58 (4640 = 2,70×)**; de bounds krijgen `previous_width`/`previous_depth`. De veertien locaties houden hun coördinaten. Waypoints: 9 oud + 6 nieuwe open ringpunten (`west_meadow`, `north_fields`, `north_east_turn`, `east_fields`, `south_shore`, `southwest_turn`) + 4 poortwaypoints (`orchard_gate`, `clock_yard`, `marsh_edge`, `ridge_path`): 19 totaal, 33 knopen, 52 ongerichte paden. Vijf zones in `zones[]`: `hearth_ring` open; `sunken_orchard`, `clockmaker_yard`, `reed_marsh` en `observatory_ridge` afgesloten met eigen `future_interest`. `Pathfinder` is zonebewust en weigert gesloten zones; `isNodeOpen`/`isZoneOpen`/`zoneById` staan in `packages/shared/src/world.ts`. Een zone vrijgeven gaat met `unlocked: true`.

Alle locaties hebben 5–6 acties (80 locatieacties, eis 4–8) plus 6 globale acties. De engine accepteert `walk_to`/`roam` naar elk open knooppunt en beslist opnieuw op een waypoint; de prompt bevat een compacte `kaart` met zones, locaties + acties, waypoints, paden, positie en afgesloten zones. Autopilot blijft terugval. De klok wordt elke start/tick op `Europe/Amsterdam` gesynchroniseerd; de slaapfase volgt uit de Amsterdamse tijd. Retrieval: FTS5-tabel `knowledge_fts` (migratie `20261217_retrieval_fts.sql`, automatische backfill en sync), `AppDatabase.searchKnowledge`/`getKnowledgeDetail`, `ContextRetriever` (max 4 herinneringen + 5 feiten als samenvattingen ≤140 tekens) en `lookup` (max 3 refs → één extra ronde met `opgevraagde_details` ≤400 tekens; fallback naar eerste beslissing bij fout; nooit drie ronden). Modelconfiguratie en Strata-endpoint zijn niet gewijzigd.

Tests: nieuwe serverbestanden `freeRoam.test.ts`, `retrieval.test.ts`, `brainLookup.test.ts`; bijgewerkt `world-graph.test.ts`, `sim.pathfinder.test.ts`, `brainPrompt.test.ts`, `time.test.ts`, `db.test.ts`, `api.test.ts`, `llmTiers.test.ts`, `sim.engine.test.ts`, `helpers/brainTestUtils.ts`; web `scene.test.ts` bijgewerkt voor 19 waypoints, 33 knopen, 5 zones en `isNodeOpen`. Open punten: zones zijn nog niet aan interesses gekoppeld; prompt is groter door de volledige kaart (testgrens < 5000 tokens); geen git-remote.

## 12. Derde uitbreiding: ritme, licht, 2,5× afstand en gebouwschaal

- **Ritme:** wakker rond 15:00 in de laatste lichturen, activiteit stijgt in de schemering/nacht en daalt naar 08:00; slapen 08:00–15:00. `TimeSystem.activityForMinute` en de `activity_curve` sturen loopsnelheid en idle-beslissingen; dezelfde state staat als `ritme` in de beslisprompt. Europe/Amsterdam en de 1:1-klok blijven ongewijzigd.
- **Wereld:** alle bounds, locaties, waypoints, water, brug en zones schalen 2,5× naar 200 × 145 (29.000). De 14 bestaande locaties blijven (geen zeventien in deze repo), met 19 waypoints en 33 knopen. De graph is opgeschoond tot 44 paden; tests weigeren gebouw- en ongeoorloofde waterkruisingen.
- **Licht:** `LocationLights.ts` definieert passende ankers per locatie. Emissive instanced markers, sprites en additive grondpoelen leveren de sfeer; slechts 3 echte point lights volgen de dichtstbijzijnde ankers bij de camera en gaan overdag uit.
- **Interieurs:** de vijf buitenfootprints volgen exact `room_bounds` (Roost 10 × 9, Atelier 11 × 9, Terminal 10 × 9, Archief 10 × 9, Uitkijktoren 8 × 8). Deur x/z/breedte en hoogte 2,25 zijn identiek aan interieur-entry, buitencollider en trigger; buiten- en binnenradius zijn 0,85. Placeholders gebruiken de collidermaten. TRELLIS-batches en `D:/alder-assets` blijven ongemoeid.
- **Tests:** bijgewerkt ritme/prompt, world-graph, pathfinder, free roamen, interieurs, scene en camera; nieuw `interiorsScale.test.ts` en `locationLights.test.ts`. Volledige checks en live-metingen staan in `docs/AUDIT.md`.
