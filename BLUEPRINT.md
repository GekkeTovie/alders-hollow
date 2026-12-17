# Alder's Hollow — bouwspec en bijbel

Deze bijbel vat samen hoe Alder's Hollow nu in elkaar zit. Hij is bijgewerkt op 17 december 2026 voor de uitbreiding: grotere wereld met zes nieuwe locaties, zeven behoeften, zes hulpacties voor Merlijn, first person met spel-UI en admin-pagina, en de wereldklok gelijk aan Merlijns lokale tijd (Europe/Amsterdam). De data-configs in `apps/server/config/` zijn leidend en data-driven; het volledige technische plan staat in `docs/UITBREIDING-PLAN.md`, de asset-specificatie in `docs/trellis-assets.md` en de bezoekersuitleg in `docs/HELP-EN-WERELD.md`.

## 1. Doel en karakter

Alder's Hollow is een eigen, 24/7 draaiende autonome 3D AI-simulatie, geïnspireerd op Pino's World. Hoofdpersoon is **Alder**, een kleine low-poly alchemie-uil met een te grote puntmuts, een zacht oplichtende koperen monocle (#FFB84C) en een leren schoudertas. Hij woont in een stil low-poly stadje aan de rand van het internet, samen met zijn opwindbare koperen kevertje **Tik**. Alder wordt niet door vaste scripts bestuurd: hij leeft autonoom, kiest zijn eigen acties, tekent, knutselt aan code en klanken, leest bezoekersbriefjes, houdt een dagboek en kompas bij en leert van patronen.

Kern van de architectuur blijft de strikte scheiding tussen simulatie en cognitie:
- De wereldsimulatie draait deterministisch op 1 Hz, zonder LLM-calls in de tick, en berekent tijd, behoeften, gevoelens, beweging, geldige acties, hulpacties en de deterministische fallback.
- Het breinmodel (lokaal op de desktop-GPU: **Inkling-2-Mini SQ-10 via Strata 0.2.33**, bereikbaar via een reverse SSH-tunnel) wordt alleen event-driven aangeroepen voor beslissingen, slaapconsolidatie en het formuleren van korte reacties.
- Meer dan de helft van de handelingen vereist nul LLM-calls door meerstaps-wachtrijen, hulpacties, deterministische autopilot en fallback.
- Alder is een nachtuil: hij is actief van **18:00 tot 08:00** en slaapt overdag (08:00–18:00) in De Roost. De tijd loopt 1:1 (24 echte uren per werelddag) en de klok is gelijk aan de echte lokale tijd van Merlijn (Europe/Amsterdam).

## 2. Wereld en assets

De speelbare wereld is drie keer zo groot als de oorspronkelijke: **44 × 39 = 1716 eenheden²** (2W × 1,5D ten opzichte van 22 × 26), met bounds x −22…22 en z −18,5…20,5. Alle acht oorspronkelijke locaties en coördinaten blijven behouden: De Roost (0, −12), Alchemie-Atelier (−10, −4), Oude Terminal (10, −4), Offer-Altaar (0, 2), Telefooncel (11, 7), Klankhoek (−11, 6), De Vijver (−5, 13) en Het Uitkijkpunt (6, 14). Zes nieuwe locaties kwamen erbij:

| id | Naam | Positie (x, z) | prop_style |
|---|---|---|---|
| `night_market` | Nachtmarkt | −15,4 / −5,2 | `night_market_stall_with_canopy` |
| `old_bridge` | Oude brug | −3,5 / 15,8 | `old_stone_pond_bridge` |
| `kitchen_garden` | Moestuin en voedselhoek | 14,96 / −5,72 | `vegetable_garden_beds_basket` |
| `archive` | Nachtarchief | −13,64 / 9,88 | `archive_bookshelf_cabinet` |
| `watchtower` | Houten uitkijktoren | 14,96 / 10,4 | `wooden_watchtower` |
| `dark_grove` | Donker bosje | 0 / 16,12 | `dark_grove_gate` |

Elke locatie heeft `id`, `name_nl`, `description_nl`, `position`, `prop_style`, `actions[]`, `waypoints[]` en `lanterns[]`. Elke actie heeft `duration_sec`, `need_deltas` (positief = vervulling stijgt) en minstens drie Nederlandse `reactions_nl`. Negen waypoint-nodes (`market_junction`, `archive_steps`, `bridge_south`, `bridge_mid`, `bridge_north`, `tower_base`, `tower_top`, `grove_gate`, `grove_inner`) vormen samen met de locaties één ongerichte waypointgraph. De waypointgraph loopt logisch van en naar de oude acht locaties; `Pathfinder` kent zowel locaties als waypoints. De vijver is een waterellips (`x −5.4, z 15.7, rx 3.6, rz 1.9`); de oude stenen brug (`(−5, 13.5) → (−2.4, 17.8)`, breedte 2,4) is de enige oversteek en de enige plek waar edges het water mogen kruisen.

De look blijft low-poly met Bayer-4×4-dithering op de palette (`night_sky #0E131F`, `dusk_sky #2B2438`, `day_sky #7C8FA6`, `ground #1E242B`, `path #353B45`, `lantern_glow #FFB84C`, 6 kleurniveaus). Tot de TRELLIS-sessie de GLB's en het manifest in `apps/web/public/assets/trellis/` levert, tonen procedurele placeholders alle nieuwe locaties, de brug, water, paden en lantaarns. De app leest het manifest alleen (nooit schrijven in die map) en valt stil terug op placeholders als het ontbreekt of ongeldig is. Zie `docs/trellis-assets.md` voor de volledige assetlijst, prompts, schaal, oriëntatie, tri-budgetten en het manifest-schema.

## 3. Behoeften, stemming en energie

Er zijn **zeven behoeften** met één uniforme betekenis: **0 = groot tekort, 1 = volledig vervuld**. De vijf oude needs (`rest`, `curiosity`, `social`, `expression`, `quiet`) zijn qua semantiek omgeklapt (config + eenmalige DB-migratie `needs_semantics_v2`); nieuw zijn **`food` (Voeding)** en **`stimulation` (Prikkels)**.

- Regels staan in `apps/server/config/needs.json`: per need `label_nl`, `short_nl`, `hint_nl`, `decay_per_sec`, `recovery_per_sec_sleeping` (voor rust), `sleep_decay_factor` (0,35 voor de overige), `shortage_threshold`, `recovery_cap`, `initial`, `weight`, `shortage_speech_nl`, `priority`.
- Alder start met rust 0,85, nieuwsgierigheid 0,55, sociaal 0,70, expressie 0,65, stilte 0,80, voeding 0,70 en prikkels 0,55. Elke seconde awake daalt de vervulling volgens `decay_per_sec`; tijdens slaap herstelt rust en dalen de andere needs zachter.
- `energy = clamp(2 × rest − 1, −1, 1)`; `mood = clamp(2 × gewogen gemiddelde − 1 + recent_event_bonus + weather_mood_modifier, −1, 1)`. In de API blijven mood en energie tussen −1 en 1; de HUD toont ze als percentage.
- Voltooide acties passen hun `need_deltas` toe. Een actie kan ook een kleine teruggang kosten (bijv. `rest: −0.08` bij tekenen).
- **Tekorten zijn expliciet.** `missingNeeds()` sorteert behoeften onder hun drempel op grootste tekort. Bij het overschrijden van een drempel zet de engine de tekort-zin als spraakbubbel ("Ik heb honger.", "Ik verveel me.", "Ik mis bezoek.", "Ik ben moe.", enz.) en de prompt noemt de tekorten. De HUD toont percentages en een sectie "Wat Alder mist".

## 4. Hulpacties voor Merlijn

Merlijn (en elke bezoeker) kan Alder op zes echte manieren helpen. De config staat in `apps/server/config/help-actions.json`.

| Soort | Wereldverloop | Effect bij voltooiing | Cooldown |
|---|---|---|---|
| `food` | Eten brengen naar de voedselhoek; Alder loopt erheen en eet. | `food +0.45`, `social +0.05` | 90 s |
| `gift` | Cadeau aanbieden op Alder's huidige plek; hij bekijkt/gebruikt het. | `stimulation +0.40`, `curiosity +0.10` | 90 s |
| `message` | Briefje bij het Offer-Altaar (maakt een shrine-offering); Alder leest het. | `social +0.20` | 30 s |
| `task` | Kies `water_plants` (moestuin, 60 s), `check_lantern` (nachtmarkt, 55 s) of `sort_archives` (archief, 75 s); Alder voert het uit. | `stimulation +0.20`, `expression +0.10` | 90 s |
| `company` | Tijdgebonden bezoek bij Alder op zijn huidige plek. | `social +0.30` | 120 s |
| `project` | Helpen bij `atelier_project` ("een koperen sterrenkaart", 4 stappen van 0,25). | `expression +0.25`, `social +0.10` | 120 s |

- Een hulpactie doorloopt `queued → active → completed` (of `expired`/`cancelled`). De engine start een wachtende hulp zodra Alder wakker en idle is, vóór een nieuwe LLM-beslissing; hij wandelt via de waypointgraph naar de doelplek en voert de bijbehorende actie uit. Tijdens slaap (08:00–18:00) blijft hulp `queued` en staat klaar voor de avond. De wachtrij is maximaal 5 (queued + active).
- Effecten worden eenmalig toegepast en vastgelegd in `help_effects` (uniek op `(help_action_id, effect_type)`). Een replay met dezelfde `idempotency_key` levert het bestaande record terug zonder dubbele werking. Taken en projectvoortgang staan in `visitor_tasks`.
- Bij voltooiing schrijft de engine een `social`-herinnering met een gestructureerd `help_completed`-event in `memories.meta_json` (actor, helpactie, soort, effecten, tick, werelddag/minuut, locatie).
- Een LLM mag alleen de Nederlandse reactie formuleren (event-driven via de DecisionWorker, met deterministische `reaction_nl`-terugval). Needs, paden en voortgang komen nooit uit een LLM en er is nooit een LLM-call in de 1 Hz-tick.
- API: `GET /api/v1/help/actions`, `POST /api/v1/help/actions` (`{ kind, payload, idempotency_key, visitor_id? }`), `GET /api/v1/help/actions/:id`. Validatie via Zod en `validateHelpPayload`; 400 bij ongeldige invoer, 409 bij cooldown/volle wachtrij/ongeldige actie (`HELP_COOLDOWN`, `HELP_QUEUE_FULL`, `HELP_UNAVAILABLE`, met `retry_after_seconds`), 429 bij te veel POSTs per IP (30/min, 300/dag).

## 5. Tijd en dag/nacht

- Wereldtijd loopt 1:1: `active_time_scale = 1`, `sleep_time_scale = 1`, `day_length_sec = 86400`, `timezone = "Europe/Amsterdam"` in `character-core.json`. Eén werelddag duurt 24 echte uren.
- De wereldklok is de echte lokale tijd van Merlijn: bij 11:55 is het in de wereld 11:55. `TimeSystem` rekent UTC naar Europe/Amsterdam (DST-bewust via `Intl.DateTimeFormat`), met `zonedClock`, `localMinuteOfDay`, `localDateKey`, `daysBetweenDateKeys` en `syncToLocal(epochMs)`.
- De engine synchroniseert bij de start op de echte klok en houdt de klok in productie gelijk aan de wandklok (driftcorrectie en datumovergang; de dagteller loopt door over middernacht). In tests met een expliciete `nowMs` blijft het gedrag deterministisch.
- Het nachtritme blijft: Alder is actief 18:00–08:00 en slaapt 08:00–18:00 in De Roost. Overdag ziet een bezoeker dus een slapende Alder; hulpacties staan klaar tot 18:00. De hemel, lantaarns, sterren en zon/maan in de 3D-wereld hangen aan de wereldminuut (`computeSky`).

## 6. Brein en LLM

- **Event-driven brein.** Een beslissing wordt gevraagd bij een nieuw briefje (hoogste prioriteit), wanneer Tik omrolt, bij het voltooien van een actie, of na een idle-periode. Eén antwoord bevat 1–3 opeenvolgende acties (`moves[]`).
- **Model:** Inkling-2-Mini SQ-10 via Strata 0.2.33 op de desktop-GPU (RX 7900 XT), bereikbaar op `127.0.0.1:11435/v1` via reverse SSH-tunnel; `LLM_REASONING_EFFORT=none` zet het denkblok uit. Zie `docs/MODEL-KEUZE.md` voor het VRAM-budget naast TRELLIS.2, het modelwissel/opruimbeleid en de testbewijzen.
- **Single-concurrency worker.** De `DecisionWorker` is de enige eigenaar van LLM-calls: prioriteiten `offering > companion_flipped > startup > action_complete > idle`, routine-throttle via `MIN_DECISION_INTERVAL_MS`, time-out/circuit breaker, Zod-validatie met repair-retry en deterministische fallback (`source: "fallback"`). Hulp-reacties en slaapconsolidatie lopen via dezelfde wachtrij.
- **Prompt.** De statische system-prefix bevat de gelockte en actieve regels uit `character_sheet_lines` (KV-cache-vriendelijk, geen dynamische timestamps). De user-prompt bevat tijd, locatie, zeven needs, tekorten, stemming/energie, recente acties, herinneringen, causale hints, open verzoeken, interesses, recente creaties/motieven en alleen de NU geldige acties. Elke move moet een korte situationele `speech` hebben; herhaling van recente uitspraken en motieven wordt gevraagd te vermijden.
- **Zelflerend brein.** Slaapconsolidatie (1× per slaapcyclus) schrijft een dagboek en kompas, maakt max 3 herinneringen per nacht (max 50 actief; zwakste archiveren), werkt overtuigingen bij, leert causale effecten en beheert interesses (`interest → hobby → mastery → faded`). Self-added karakterregels verschijnen na 6 bevestigde cycli (max 15) en verdwijnen na 30 zonder bevestiging.
- **Uitval.** Zonder bereikbaar model of bij time-outs blijft de simulatie draaien op de autopilot; `/api/v1/facts` toont fallbacks, circuit breaker en bronverdeling.

## 7. Spraak en tekeningen

- **Spraak per actie of beslissing.** Het breinmodel levert `moves[].speech` (kort, droog, Nederlands, situationeel). Zonder modelzin pakt de engine een passende zin uit `reactions_nl` van de actie (deterministisch gevarieerd). De oude zin blijft nooit staan: een nieuwe actie zonder spraak wist de oude. Spraak heeft een TTL van `speech_ttl_sec: 25` seconden en `speech_expires_at` in `/api/v1/now`; daarna verdwijnt hij uit de bubbel en het log.
- **Tekort-spraak.** Bij een nieuwe drempeloverschrijding zet de engine de tekort-zin als spraakbubbel; de prompt vraagt tekorten expliciet te benoemen.
- **Tekeningen.** De motievenpool bevat 22+ werelden-motieven (vijver, brug, nachtmarkt, moestuin, archief, toren, bosje, Tik, kompas, telefooncel, piano, terminal, altaar, sterren, enz.) en de generator heeft twaalf compositiefamilies; maan en uil zijn niet meer standaard in elke tekening aanwezig. Recente motieven worden vermeden via `avoidMotifs`, recente creaties in de prompt en rotatie in de autopilot.

## 8. First person, spel-UI, admin en fullscreen

- **First person is standaard.** `CameraMode = "first" | "follow" | "orbit"`. De camera staat op ooghoogte (1,72), loopt met WASD/pijltjes/joystick (Shift sneller), kijkt rond met slepen, blijft binnen de rechthoekige bounds en kan niet door water lopen behalve over de brug. `1/2/3` en `C` wisselen van stand; `E` opent het nabije object; rechtsklik opent het contextmenu.
- **Bubbels en log.** Gedachten en uitspraken van Alder staan boven zijn hoofd (ook in first person) en worden vastgelegd in een log in de viewer met tijd (`HH:MM`) en werelddag (`Dag N`).
- **Spel-UI als overlay.** De home is een full-viewport game-shell (`100dvh`) met de 3D-wereld eronder en de HUD als overlay: klok met lokale tijd, dag, dag/nachtbalk en `Tempo 1:1 · 24 u per dag`; actie met voortgang in procenten; zeven needs, stemming en energie als percentages; "Wat Alder mist"; compacte hulp-sectie met de zes acties, effecten, beschikbaarheid en cooldown; log; mini-kaart; companion; fullscreen- en UI-knoppen. Op 390 px: twee kolommen voor needs, compacte hulpkaarten, geen horizontale scroll.
- **Panelen in de wereld.** Wat eerder verspreid stond over De Hollow, Brein, Herinneringen en Feiten is te openen tijdens first person: Gedrag, Stats, Interesses, Tekeningen & creaties, Herinneringen, Overtuigingen, Karakterblad en Feiten. Panelen renderen binnen de wereld-stage zodat ze ook in fullscreen zichtbaar blijven. De oude pagina's `/brain`, `/memories` en `/facts` redirecten naar `/`.
- **Admin/backend-pagina.** Alleen `/admin` toont de volledige details en ruwe data (volledige API-antwoorden, alle herinneringen, feed, feiten, hulpacties en ruwe JSON). `/developers` blijft voor de API-uitleg. De header/footer staan op die pagina's, niet over de game-shell.
- **Fullscreen.** Fullscreen blijft het einddoel: de wereld vult het scherm standaard en de Fullscreen API (`F`/Scherm-knop) maakt de stage schermvullend met de spel-UI als overlay. De Shrine-modal verlaat eerst fullscreen (portal naar `document.body` valt anders buiten het fullscreen-element); de in-world panelen en hulpacties blijven binnen de stage.

## 9. API en realtime

Alle antwoorden hebben de vorm `{ "v": 1, "at": "<ISO>" }`; fouten krijgen `{ error: { code, message, issues? } }`. CORS beperkt tot `WEB_ORIGIN` (+ localhost), bodylimiet 32 kB, herstartmodus `503 BRAIN_RESTARTING` behalve `/health`. Zie `docs/API.md` voor alle velden en voorbeelden.

- `GET /api/v1/health`, `GET /api/v1/now` (alias `GET /api/v1/state`), `GET /api/v1/feed?limit=20`, `GET /api/v1/mind`, `GET /api/v1/memories`, `GET /api/v1/who`, `GET /api/v1/facts`, `GET /api/v1/artifacts` / `/:id`, `GET /api/v1/shrine/offerings`.
- `GET /api/v1/help/actions`, `POST /api/v1/help/actions`, `GET /api/v1/help/actions/:id` (nieuw).
- Schrijfacties: `POST /api/v1/shrine/offerings` (5/min, 20/dag per IP) en `POST /api/v1/help/actions` (30/min, 300/dag per IP; plus cooldown en wachtrijlimiet). Alle andere routes zijn read-only.
- `GET /api/v1/now` bevat `doing` (met `progress` en `progress_percent`), `thought`, `speech`, `speech_expires_at`, `feeling`, `needs` (7 sleutels), `need_meta[]`, `missing[]`, `help_actions[]`, `world` (`day`, `minute`, `clock` = Europe/Amsterdam, `phase`, `weather`, `sleeping`, `time_scale`), `position`, `companion` en `active_offering_count`.
- Realtime via WebSocket `/ws/world` en SSE `/api/v1/stream`: `hello`, `state`, `action_started`, `action_completed`, `decision`, `speech`, `offering`, `sleep`, `artifact`, `companion`, `help`, `pong`; plus hartslagen en limieten (500 clients/streams, frames max 64 kB).

## 10. SQLite-schema (WAL)

- `agent_state` (singleton): wereldtijd, slaapstatus, locatie/positie, lopende actie, gedachte, spraak + `speech_expires_at`, zeven need-kolommen (`need_rest`, `need_curiosity`, `need_social`, `need_expression`, `need_quiet`, `need_food`, `need_stimulation`), `mood`, `energy`, `feeling_words`, `weather_mood_modifier`, `updated_at`.
- `character_sheet_lines` (core/drives/quirks/fears/self_added, gelockt + bewijscycli), `memories` (incl. `meta_json` voor gestructureerde events zoals `help_completed`; max 50 actief, archief), `beliefs`, `causal_learnings`, `interests`.
- `action_log` (met bron `small_model`/`big_model`/`queued`/`autopilot`/`fallback`, tokens, latency, payload met needs voor/na en evt. hulpinfo), `shrine_offerings`, `waiting_room_tasks`, `artifacts` (drawing, code, diary, music_patch, compass), `llm_calls`, `kv`, `companion_state`.
- Nieuw: `help_actions` (unieke `idempotency_key`, status, ticks, payload_json, toegepast, resultaattekst), `help_effects` (uniek `(help_action_id, effect_type)`), `visitor_tasks` (taak/project/message met voortgang).
- Migratie: `db/migrations/20261217_help_and_needs.sql` (idempotente tabellen) plus kolomtoevoeging via `PRAGMA table_info` en de eenmalige needs-omklap (`kv.needs_semantics_v2`) in `Database.ts`.

## 11. Stack en projectstructuur

TypeScript strict, pnpm workspaces, Node 22+. Backend Fastify + better-sqlite3 (WAL) + zod. Frontend Next.js App Router + React + Three.js + Tailwind. Shared package met types, Zod-schemas, needs/help/world-helpers en API-contracten.

```
packages/shared/src/      types.ts, api-schemas.ts, needs.ts, help.ts, world.ts, actions.ts, index.ts
apps/server/config/       character-core.json, town-layout.json, needs.json, help-actions.json
apps/server/src/sim/      WorldEngine.ts, NeedsSystem.ts, TimeSystem.ts, Pathfinder.ts, Autopilot.ts, ArtifactGenerator.ts, CompanionNpc.ts
apps/server/src/help/     HelpService.ts
apps/server/src/brain/    LlmClient.ts, DecisionWorker.ts, PromptBuilder.ts, SleepConsolidator.ts, MemoryManager.ts, CharacterSheetManager.ts, InterestManager.ts, validation.ts
apps/server/src/db/       schema.sql, Database.ts, migrations/20261217_help_and_needs.sql
apps/server/src/api/      app.ts (REST + SSE), wsHub.ts (WebSocket)
apps/web/src/scene/       TownScene.tsx, TownWorld.tsx, WorldProps.tsx, NewProps.tsx, CameraController.tsx, TrellisAssets.ts, worldMath.ts, AlderMesh.tsx, TikMesh.tsx, DitherMaterial.ts
apps/web/src/lib/         worldControls.ts, percent.ts, hud.ts, api.ts, useWorldSocket.ts, config.ts, format.ts
apps/web/src/components/  HomeClient.tsx, HelpPanel.tsx, WorldPanels.tsx, WorldContextMenu.tsx, VoiceLog.tsx, DayNightClock.tsx, MiniMap.tsx, TownViewport.tsx, ShrineModal.tsx, ArtifactGallery.tsx, ...
apps/web/src/app/         / (game-shell), /admin, /developers, /brain|/memories|/facts (redirect naar /)
apps/web/public/assets/trellis/   (alleen TRELLIS-sessie: GLB's, previews, manifest)
```

## 12. Kwaliteit en open punten

- **Tests:** `pnpm -r typecheck`, `pnpm test`, `pnpm -r build`, `pnpm simulate:10d`. Server-tests dekken needs, hulpacties/API, waypointgraph, tijd (Amsterdam/DST), engine, spraak-TTL, tekeningvariatie, brein, db en de 10-daagse simulatie; web-tests dekken percentages/HUD, TRELLIS-manifest/placeholder-terugval, camera/first person, scene en wereldbesturing.
- **Live:** <https://alder.tovie.it.com> op de VPS (user-systemd, Caddy, SQLite in `data/`), model op de desktop-GPU via de tunnel. Zie `README.md` en `docs/DEPLOYMENT.md`.
- **Open punten:** de TRELLIS-GLB's en het manifest komen uit de aparte TRELLIS-sessie; tot die tijd placeholders. VRAM-co-existentie met TRELLIS.2 blijft krap (zie `docs/MODEL-KEUZE.md`). NIM is optionele terugval, geen standaard. De Pi is offline. Live-metingen en testcijfers van deze ronde staan in het eindrapport en het addendum in `docs/AUDIT.md` (geen verzonnen resultaten in deze bijbel).

## 13. Wereld: 80 × 58 met vrij te geven zones

De eerste uitbreiding bracht de wereld naar 44 × 39 (1716 eenheden²). De tweede uitbreiding maakt het loopgebied **80 × 58 = 4640 eenheden²**, ofwel 2,70× de vorige oppervlakte (8,1× de oorspronkelijke 22 × 26). De bounds staan in `apps/server/config/town-layout.json`; de veertien locaties en hun coördinaten, de vijver en de oude brug zijn ongewijzigd. Er zijn nu **19 waypoints** (9 oude, 6 nieuwe open ringpunten `west_meadow`, `north_fields`, `north_east_turn`, `east_fields`, `south_shore`, `southwest_turn`, en 4 poortwaypoints van toekomstzones), **33 knopen** en **52 ongerichte paden**. Alleen de drie brugpaden kruisen het water.

Vijf zones staan in `zones[]`: de open `hearth_ring` en vier afgesloten toekomstzones met eigen poortwaypoint, straal en `future_interest`: `sunken_orchard` (tuinieren en planten), `clockmaker_yard` (uurwerken en mechanica), `reed_marsh` (water, vogels en muziek) en `observatory_ridge` (sterrenkunde en navigatie). `packages/shared/src/world.ts` levert `zoneById`, `isZoneOpen` en `isNodeOpen`; `Pathfinder` is zonebewust (`openNodeIds`, `openLocationIds`, `openNeighbors`, `closestOpenLocation`) en weigert gesloten zones met `Afgesloten zone: <id>`. In de 3D-wereld krijgen afgesloten zones een grondring en wegwijzer; de mini-kaart verbergt hun paden en tekent ze gestippeld. Een zone vrijgeven kan door `unlocked: true` in `town-layout.json` te zetten; de poort en paden staan al klaar.

## 14. Activiteiten: 4–8 per locatie plus globale acties

Alle veertien locaties hebben nu **5–6 acties** (binnen de eis van 4–8), samen **80 locatieacties**, elk met geldige `need_deltas`, duur en minstens drie `reactions_nl`. Nieuwe creatieve acties zijn `draw_blueprint` (tekening), `write_tiny_script` (code), `write_lullaby` (klank), `sketch_arch` (tekening) en `sketch_sky_chart` (tekening). Daarnaast zijn er **6 globale acties** (`help_tik`, `speak_aloud`, `stretch_wings`, `hum_low`, `tidy_pouch`, `watch_sky_briefly`); `help_tik` en acties met een open aanbod of omgerolde Tik zijn alleen beschikbaar als de voorwaarde geldt. De promptkaart toont de beschikbare locatieacties en globale acties.

## 15. Vrij lopen en de kaart in de prompt

Het brein krijgt de hele open wereldkaart als compacte `kaart` in de user-prompt: huidige locatie, positie, zones (open/afgesloten), alle open locaties met hun beschikbare acties, alle open waypoints, de paden (adjacency) en de afgesloten zones. De engine accepteert `walk_to` en het alias `roam` met elk open knooppunt als target (locatie of waypoint); hij loopt via de paden, logt `walk_to`, en vraagt bij aankomst op een waypoint opnieuw een beslissing. Bij een afgesloten zone of onbekend punt weigert hij met een reden. De besliscontext bevat `position` en `reachable_nodes`; `nearby` bestaat uit de open buren en Tik. Routine/autopilot is alleen nog terugval wanneer het model faalt of alle moves weigert.

## 16. Klok en slaapfase

De wereldklok is altijd de echte tijd in `Europe/Amsterdam` (1:1, DST-bewust via `Intl`); de `WorldEngine` synchroniseert bij elke start en tickt daarna mee. Het ritme is wakker 18:00–08:00 en slapen 08:00–18:00; `sleeping`, `phase` en de toegestane acties volgen daaruit. Een regressietest legt 12:52 Amsterdamse tijd (winter en zomer) vast als `12:52` met `sleeping: true` en `phase: "sleep"`, en 06:16 als `06:16` met `sleeping: false`. In de web-HUD toont de scèneklok altijd de klok uit `/api/v1/now` (niet langer de terugval `Dag 1 · 18:00`).

## 17. Zuinig contextvenster: FTS5-retrieval en detail op verzoek

De bestaande SQLite-database bevat een lichte FTS5-index `knowledge_fts` (migratie `20261217_retrieval_fts.sql`, automatische backfill via `kv.knowledge_fts_version`, synchronisatie bij mutaties van herinneringen, karakterregels, overtuigingen en causale lessen; gearchiveerde herinneringen verdwijnen). `AppDatabase.searchKnowledge(query, {kinds, limit})` saneert de query (injectie-veilig, stopwoorden en korte tokens eruit, `bm25`) en `getKnowledgeDetail(kind, refId)` levert de volledige tekst. `ContextRetriever` bouwt per beslissing een query uit locatie, buren, needs, interesses, recente acties, verzoeken en gevoel en geeft maximaal **4 herinneringen** en **5 feiten** als korte samenvattingen (≤140 tekens) met refs `m:`, `s:`, `b:`, `c:<actie>@<locatie>`. De prompt toont die samenvattingen onder `herinneringen` en `feiten`.

Het beslisschema heeft een optionele `lookup`-lijst (max 3 refs). Vraagt het model om details, dan doet `DecisionWorker` precies één extra LLM-ronde met `opgevraagde_details` (≤400 tekens per detail) en past de tweede beslissing toe; de eerste poging wordt gelogd als `lookup_requested`. Bij onbekende refs blijft het bij één ronde; faalt de tweede ronde, dan wordt de eerste geldige beslissing toegepast; een `lookup` in de tweede ronde wordt genegeerd (nooit een derde ronde). Zonder FTS-methoden valt de retriever terug op eenvoudige selectie uit de store. De modelconfiguratie en het Strata-endpoint zijn in deze ronde niet gewijzigd.

## 18. Kwaliteit, bewijs en open punten (tweede uitbreiding)

- **Tests:** nieuwe en bijgewerkte servertests dekken de wereldgrafiek (80 × 58, 2,70×, 14 locaties met 4–8 acties, 19 waypoints, 5 zones, 52 symmetrische paden, alleen de brug over water), zonebewust zoeken en vrijgeven, vrij lopen en weigeringen, positie/bereikbare knopen/kaart in de prompt, de klok-regressie, FTS5-retrieval en `lookup` (twee ronden, fallback, nooit drie). Webtests dekken de nieuwe aantallen, zones en `isNodeOpen`.
- **Open punten:** de vier afgesloten zones zijn voorbereid maar nog niet aan interesses of een automatische ontgrendelregel gekoppeld; de TRELLIS-assets en het manifest worden door de aparte TRELLIS-sessie beheerd; de prompt is door de volledige kaart groter (richtwaarde in de tests: < 5000 tokens); er is geen git-remote geconfigureerd. Live-metingen en testcijfers staan in `docs/AUDIT.md`.
