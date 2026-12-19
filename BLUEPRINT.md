# Alder's Hollow — bouwspec en bijbel

Deze bijbel vat samen hoe Alder's Hollow nu in elkaar zit. Hij is bijgewerkt op 19 december 2026: grotere wereld met zes nieuwe locaties, zeven behoeften, zes hulpacties voor Merlijn, first person met spel-UI, de pagina's `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers`, en een wereldklok op 3× tempo (8 echte uren per werelddag, wereldtijd los van Europe/Amsterdam). De data-configs in `apps/server/config/` zijn leidend en data-driven; het volledige technische plan staat in `docs/UITBREIDING-PLAN.md`, de asset-specificatie in `docs/trellis-assets.md` en de bezoekersuitleg in `docs/HELP-EN-WERELD.md`.

## 1. Doel en karakter

Alder's Hollow is een eigen, 24/7 draaiende autonome 3D AI-simulatie, geïnspireerd op Pino's World. Hoofdpersoon is **Alder**, een kleine low-poly alchemie-uil met een te grote puntmuts, een zacht oplichtende koperen monocle (#FFB84C) en een leren schoudertas. Hij woont in een stil low-poly stadje aan de rand van het internet, samen met zijn opwindbare koperen kevertje **Tik**. Alder wordt niet door vaste scripts bestuurd: hij leeft autonoom, kiest zijn eigen acties, tekent, knutselt aan code en klanken, leest bezoekersbriefjes, houdt een dagboek en kompas bij en leert van patronen.

Kern van de architectuur blijft de strikte scheiding tussen simulatie en cognitie:
- De wereldsimulatie draait deterministisch op 1 Hz, zonder LLM-calls in de tick, en berekent tijd, behoeften, gevoelens, beweging, geldige acties, hulpacties en de deterministische fallback.
- Het breinmodel (lokaal op de desktop-GPU: **Inkling-2-Mini als GGUF IQ2_XXS via llama.cpp b13369**, bereikbaar via een reverse SSH-tunnel) wordt alleen event-driven aangeroepen voor beslissingen, slaapconsolidatie en het formuleren van korte reacties.
- Meer dan de helft van de handelingen vereist nul LLM-calls door meerstaps-wachtrijen, hulpacties, deterministische autopilot en fallback.
- Alder is een nachtuil: hij wordt rond **16:00** wakker in de laatste lichturen en slaapt van **09:00 tot 16:00** in De Roost (wereldtijd). Zijn activiteit stijgt via de schemering naar een hoogtepunt in de nacht. De wereldklok loopt 3×: één werelddag duurt 8 echte uren (20 echte seconden per wereldminuut).

## 2. Wereld en assets

De speelbare wereld is na twee eerdere uitbreidingen opnieuw 2,5× zo ruim opgezet: **200 × 145 = 29.000 eenheden²**, met bounds x −100…100 en z −70…75. Alle onderlinge locatieafstanden zijn eveneens 2,5× zo groot. De oorspronkelijke posities zijn nu: De Roost (0, −30), Alchemie-Atelier (−25, −10), Oude Terminal (25, −10), Offer-Altaar (0, 5), Telefooncel (27,5, 17,5), Klankhoek (−27,5, 15), De Vijver (−12,5, 32,5) en Het Uitkijkpunt (15, 35). De zes nieuwere locaties staan op:

| id | Naam | Positie (x, z) | prop_style |
|---|---|---|---|
| `night_market` | Nachtmarkt | −38,5 / −13 | `night_market_stall_with_canopy` |
| `old_bridge` | Oude brug | −8,75 / 39,5 | `old_stone_pond_bridge` |
| `kitchen_garden` | Moestuin en voedselhoek | 37,4 / −14,3 | `vegetable_garden_beds_basket` |
| `archive` | Nachtarchief | −34,1 / 24,7 | `archive_bookshelf_cabinet` |
| `watchtower` | Houten uitkijktoren | 37,4 / 26 | `wooden_watchtower` |
| `dark_grove` | Donker bosje | 0 / 40,3 | `dark_grove_gate` |

Elke locatie heeft `id`, `name_nl`, `description_nl`, `position`, `prop_style`, `actions[]`, `waypoints[]` en `lanterns[]`. Elke actie heeft `duration_sec`, `need_deltas` (positief = vervulling stijgt) en minstens drie Nederlandse `reactions_nl`. De veertien locaties en negentien waypoints vormen één ongerichte waypointgraph met 33 knopen en 44 paden; `Pathfinder` kent beide. De vijver is een waterellips (`x −13,5, z 39,25, rx 9, rz 4,75`); de oude stenen brug (`(−12,5, 33,75) → (−6, 44,5)`, breedte 6) is de enige oversteek en de enige plek waar edges het water mogen kruisen. Alle graph-edges zijn gecontroleerd tegen de gebouwfootprints.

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

- Een hulpactie doorloopt `queued → active → completed` (of `expired`/`cancelled`). De engine start een wachtende hulp zodra Alder wakker en idle is, vóór een nieuwe LLM-beslissing; hij wandelt via de waypointgraph naar de doelplek en voert de bijbehorende actie uit. Tijdens slaap (09:00–16:00 wereldtijd) blijft hulp `queued` en staat klaar voor de avond. De wachtrij is maximaal 5 (queued + active).
- Effecten worden eenmalig toegepast en vastgelegd in `help_effects` (uniek op `(help_action_id, effect_type)`). Een replay met dezelfde `idempotency_key` levert het bestaande record terug zonder dubbele werking. Taken en projectvoortgang staan in `visitor_tasks`.
- Bij voltooiing schrijft de engine een `social`-herinnering met een gestructureerd `help_completed`-event in `memories.meta_json` (actor, helpactie, soort, effecten, tick, werelddag/minuut, locatie).
- Een LLM mag alleen de Nederlandse reactie formuleren (event-driven via de DecisionWorker, met deterministische `reaction_nl`-terugval). Needs, paden en voortgang komen nooit uit een LLM en er is nooit een LLM-call in de 1 Hz-tick.
- API: `GET /api/v1/help/actions`, `POST /api/v1/help/actions` (`{ kind, payload, idempotency_key, visitor_id? }`), `GET /api/v1/help/actions/:id`. Validatie via Zod en `validateHelpPayload`; 400 bij ongeldige invoer, 409 bij cooldown/volle wachtrij/ongeldige actie (`HELP_COOLDOWN`, `HELP_QUEUE_FULL`, `HELP_UNAVAILABLE`, met `retry_after_seconds`), 429 bij te veel POSTs per IP (30/min, 300/dag).

## 5. Tijd en dag/nacht

- Wereldtijd loopt 3×: `day_length_sec = 28800` (8 echte uren per werelddag, 20 echte seconden per wereldminuut), `active_time_scale = 4.7` en `sleep_time_scale = 30.0` schalen de behoefte-daling en effecten per echte seconde, `timezone = "Europe/Amsterdam"` voor datum en weer.
- De wereldklok is een eigen wereldtijd en niet de lokale klok: bij 11:55 in Amsterdam kan de wereldtijd afwijken. `world.minute` en `world.clock` volgen het werelddagritme; `TimeSystem` bevat de tijdzone-helpers (`zonedClock`, `localMinuteOfDay`, `localDateKey`, `daysBetweenDateKeys`, `syncToLocal(epochMs)`) voor datum en weer.
- De engine hervat in productie op de bewaarde dag en minuut uit de database en laat de klok daarna doorlopen op `day_length_sec`; hij zet de klok niet gelijk aan de wandklok. In tests met een expliciete `nowMs` blijft het gedrag deterministisch.
- Het nachtritme is: wakker vanaf 16:00, actiever in de laatste lichturen en op zijn actiefst in de nacht, slapen 09:00–16:00 (wereldtijd). Overdag ziet een bezoeker een slapende Alder; hulpacties staan klaar tot 16:00. De hemel, thematische lichten, sterren en zon/maan hangen aan de wereldminuut (`computeSky`); de buitenwereld gebruikt emissive markers en maximaal drie echte point lights dicht bij de camera.

## 6. Brein en LLM

- **Event-driven brein.** Een beslissing wordt gevraagd bij een nieuw briefje (hoogste prioriteit), wanneer Tik omrolt, bij het voltooien van een actie, of na een idle-periode. Eén antwoord bevat 1–3 opeenvolgende acties (`moves[]`).
- **Model:** Inkling-2-Mini GGUF IQ2_XXS via llama.cpp build b13369 op de desktop-GPU (RX 7900 XT), bereikbaar op `127.0.0.1:11435/v1` via reverse SSH-tunnel; `LLM_REASONING_EFFORT=none` en de eigen chat-template zetten het denkblok uit. Zie `docs/MODEL-KEUZE.md` voor het VRAM-budget naast TRELLIS.2, het modelwissel/opruimbeleid en de testbewijzen.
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
- **Bubbels en log.** Gedachten en uitspraken van Alder staan boven zijn hoofd (ook in first person) en worden vastgelegd in een log in de viewer met tijd (`HH:MM`) en werelddag (`Day N`).
- **Spel-UI als overlay.** De home is een full-viewport game-shell (`100dvh`) met de 3D-wereld eronder en de HUD als overlay: klok met wereldtijd, dag, dag/nachtbalk en `Pace ×3 · 8 h/day`; actie met voortgang in procenten; zeven needs, stemming en energie als percentages; "Wat Alder mist"; compacte hulp-sectie met de zes acties, effecten, beschikbaarheid en cooldown; log; mini-kaart; companion; fullscreen- en UI-knoppen. Op 390 px: twee kolommen voor needs, compacte hulpkaarten, geen horizontale scroll.
- **Panelen in de wereld.** Wat eerder verspreid stond over De Hollow, Brein, Herinneringen en Feiten is te openen tijdens first person: Gedrag, Stats, Interesses, Tekeningen & creaties, Herinneringen, Overtuigingen, Karakterblad en Feiten. Panelen renderen binnen de wereld-stage zodat ze ook in fullscreen zichtbaar blijven. De pagina's `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers` staan in de header en footer en tonen elk hun eigen live data; alleen `/facts` redirect naar `/`.
- **Admin/backend-pagina.** Alleen `/admin` toont de volledige details en ruwe data (volledige API-antwoorden, alle herinneringen, feed, feiten, hulpacties en ruwe JSON). `/developers` blijft voor de API-uitleg. De header/footer staan op die pagina's, niet over de game-shell.
- **Fullscreen.** Fullscreen blijft het einddoel: de wereld vult het scherm standaard en de Fullscreen API (`F`/Scherm-knop) maakt de stage schermvullend met de spel-UI als overlay. De Shrine-modal verlaat eerst fullscreen (portal naar `document.body` valt anders buiten het fullscreen-element); de in-world panelen en hulpacties blijven binnen de stage.

## 9. API en realtime

Alle antwoorden hebben de vorm `{ "v": 1, "at": "<ISO>" }`; fouten krijgen `{ error: { code, message, issues? } }`. CORS beperkt tot `WEB_ORIGIN` (+ localhost), bodylimiet 32 kB, herstartmodus `503 BRAIN_RESTARTING` behalve `/health`. Zie `docs/API.md` voor alle velden en voorbeelden.

- `GET /api/v1/health`, `GET /api/v1/now` (alias `GET /api/v1/state`), `GET /api/v1/feed?limit=20`, `GET /api/v1/mind`, `GET /api/v1/memories`, `GET /api/v1/who`, `GET /api/v1/facts`, `GET /api/v1/artifacts` / `/:id`, `GET /api/v1/shrine/offerings`.
- `GET /api/v1/help/actions`, `POST /api/v1/help/actions`, `GET /api/v1/help/actions/:id` (nieuw).
- Schrijfacties: `POST /api/v1/shrine/offerings` (5/min, 20/dag per IP) en `POST /api/v1/help/actions` (30/min, 300/dag per IP; plus cooldown en wachtrijlimiet). Alle andere routes zijn read-only.
- `GET /api/v1/now` bevat `doing` (met `progress` en `progress_percent`), `thought`, `speech`, `speech_expires_at`, `feeling`, `needs` (7 sleutels), `need_meta[]`, `missing[]`, `help_actions[]`, `world` (`day`, `minute`, `clock` = wereldtijd `UU:MM`, `phase`, `weather`, `sleeping`, `time_scale` = 3), `position`, `companion` en `active_offering_count`.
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
apps/web/src/app/         / (world game-shell), /brain, /memories, /wants, /bounties, /admin, /developers; /facts (redirect naar /)
apps/web/public/assets/trellis/   (alleen TRELLIS-sessie: GLB's, previews, manifest)
```

## 12. Kwaliteit en open punten

- **Tests:** `pnpm -r typecheck`, `pnpm test`, `pnpm -r build`, `pnpm simulate:10d`. Server-tests dekken needs, hulpacties/API, waypointgraph, tijd (Amsterdam/DST), engine, spraak-TTL, tekeningvariatie, brein, db en de 10-daagse simulatie; web-tests dekken percentages/HUD, TRELLIS-manifest/placeholder-terugval, camera/first person, scene en wereldbesturing.
- **Live:** <https://alder.tovie.it.com> op de VPS (user-systemd, Caddy, SQLite in `data/`), model op de desktop-GPU via de tunnel. Zie `README.md` en `docs/DEPLOYMENT.md`.
- **Open punten:** de TRELLIS-GLB's en het manifest komen uit de aparte TRELLIS-sessie; tot die tijd placeholders. VRAM-co-existentie met TRELLIS.2 blijft krap (zie `docs/MODEL-KEUZE.md`). NIM is optionele terugval, geen standaard. De Pi is offline. Live-metingen en testcijfers van deze ronde staan in het eindrapport en het addendum in `docs/AUDIT.md` (geen verzonnen resultaten in deze bijbel).

## 13. Wereld: 200 × 145 met vrij te geven zones

Na 44 × 39 en daarna 80 × 58 schaalt de derde uitbreiding de wereld en alle onderlinge locatieafstanden nogmaals 2,5×: **200 × 145 = 29.000 eenheden²**, ofwel 6,25× de vorige oppervlakte. `previous_width`/`previous_depth` blijven 80/58. Alle veertien locaties, de negentien waypoints, vijver, brug en zones zijn meegeschaald. Er blijven **33 knopen**; de graph is opgeschoond tot **44 ongerichte paden** die geen gebouwfootprint of ongeoorloofd water kruisen. Alleen de drie brugpaden kruisen het water.

Vijf zones staan in `zones[]`: de open `hearth_ring` en vier afgesloten toekomstzones met eigen poortwaypoint, straal en `future_interest`: `sunken_orchard` (tuinieren en planten), `clockmaker_yard` (uurwerken en mechanica), `reed_marsh` (water, vogels en muziek) en `observatory_ridge` (sterrenkunde en navigatie). `packages/shared/src/world.ts` levert `zoneById`, `isZoneOpen` en `isNodeOpen`; `Pathfinder` is zonebewust (`openNodeIds`, `openLocationIds`, `openNeighbors`, `closestOpenLocation`) en weigert gesloten zones met `Afgesloten zone: <id>`. In de 3D-wereld krijgen afgesloten zones een grondring en wegwijzer; de mini-kaart verbergt hun paden en tekent ze gestippeld. Een zone vrijgeven kan door `unlocked: true` in `town-layout.json` te zetten; de poort en paden staan al klaar.

## 14. Activiteiten: 4–8 per locatie plus globale acties

Alle veertien locaties hebben nu **5–6 acties** (binnen de eis van 4–8), samen **80 locatieacties**, elk met geldige `need_deltas`, duur en minstens drie `reactions_nl`. Nieuwe creatieve acties zijn `draw_blueprint` (tekening), `write_tiny_script` (code), `write_lullaby` (klank), `sketch_arch` (tekening) en `sketch_sky_chart` (tekening). Daarnaast zijn er **6 globale acties** (`help_tik`, `speak_aloud`, `stretch_wings`, `hum_low`, `tidy_pouch`, `watch_sky_briefly`); `help_tik` en acties met een open aanbod of omgerolde Tik zijn alleen beschikbaar als de voorwaarde geldt. De promptkaart toont de beschikbare locatieacties en globale acties.

## 15. Vrij lopen en de kaart in de prompt

Het brein krijgt de hele open wereldkaart als compacte `kaart` in de user-prompt: huidige locatie, positie, zones (open/afgesloten), alle open locaties met hun beschikbare acties, alle open waypoints, de paden (adjacency) en de afgesloten zones. De engine accepteert `walk_to` en het alias `roam` met elk open knooppunt als target (locatie of waypoint); hij loopt via de paden, logt `walk_to`, en vraagt bij aankomst op een waypoint opnieuw een beslissing. Bij een afgesloten zone of onbekend punt weigert hij met een reden. De besliscontext bevat `position` en `reachable_nodes`; `nearby` bestaat uit de open buren en Tik. Routine/autopilot is alleen nog terugval wanneer het model faalt of alle moves weigert.

## 16. Klok en slaapfase

De wereldklok loopt 3× (`day_length_sec: 28800`) en is niet gelijk aan de lokale klok in `Europe/Amsterdam`; de `WorldEngine` hervat op de bewaarde dag en minuut en laat de klok daarna doorlopen op `day_length_sec`. Het ritme is wakker rond 16:00, actief bewegen in de laatste lichturen, steeds actiever in schemering/nacht en slapen van 09:00–16:00 (wereldtijd). `activity_curve` in `character-core.json` stuurt de werkelijke loopsnelheid en idle-beslissingen; dezelfde curve komt als `ritme` in de beslisprompt. Tijdzone-helpers voor winter/zomertijd blijven getest. De scèneklok blijft de klok uit `/api/v1/now`.

## 17. Zuinig contextvenster: FTS5-retrieval en detail op verzoek

De bestaande SQLite-database bevat een lichte FTS5-index `knowledge_fts` (migratie `20261217_retrieval_fts.sql`, automatische backfill via `kv.knowledge_fts_version`, synchronisatie bij mutaties van herinneringen, karakterregels, overtuigingen en causale lessen; gearchiveerde herinneringen verdwijnen). `AppDatabase.searchKnowledge(query, {kinds, limit})` saneert de query (injectie-veilig, stopwoorden en korte tokens eruit, `bm25`) en `getKnowledgeDetail(kind, refId)` levert de volledige tekst. `ContextRetriever` bouwt per beslissing een query uit locatie, buren, needs, interesses, recente acties, verzoeken en gevoel en geeft maximaal **4 herinneringen** en **5 feiten** als korte samenvattingen (≤140 tekens) met refs `m:`, `s:`, `b:`, `c:<actie>@<locatie>`. De prompt toont die samenvattingen onder `herinneringen` en `feiten`.

Het beslisschema heeft een optionele `lookup`-lijst (max 3 refs). Vraagt het model om details, dan doet `DecisionWorker` precies één extra LLM-ronde met `opgevraagde_details` (≤400 tekens per detail) en past de tweede beslissing toe; de eerste poging wordt gelogd als `lookup_requested`. Bij onbekende refs blijft het bij één ronde; faalt de tweede ronde, dan wordt de eerste geldige beslissing toegepast; een `lookup` in de tweede ronde wordt genegeerd (nooit een derde ronde). Zonder FTS-methoden valt de retriever terug op eenvoudige selectie uit de store. De modelconfiguratie en het llama.cpp-endpoint zijn in deze ronde niet gewijzigd.

## 18. Kwaliteit, bewijs en open punten (tweede uitbreiding)

- **Tests:** nieuwe en bijgewerkte servertests dekken de wereldgrafiek (80 × 58, 2,70×, 14 locaties met 4–8 acties, 19 waypoints, 5 zones, 52 symmetrische paden, alleen de brug over water), zonebewust zoeken en vrijgeven, vrij lopen en weigeringen, positie/bereikbare knopen/kaart in de prompt, de klok-regressie, FTS5-retrieval en `lookup` (twee ronden, fallback, nooit drie). Webtests dekken de nieuwe aantallen, zones en `isNodeOpen`.
- **Open punten:** de vier afgesloten zones zijn voorbereid maar nog niet aan interesses of een automatische ontgrendelregel gekoppeld; de TRELLIS-assets en het manifest worden door de aparte TRELLIS-sessie beheerd; de prompt is door de volledige kaart groter (richtwaarde in de tests: < 5000 tokens); er is geen git-remote geconfigureerd. Live-metingen en testcijfers staan in `docs/AUDIT.md`.

## 19. Derde uitbreiding: ritme, sfeerlicht en interieurschaal

- **Wereld en paden:** 200 × 145 met 14 locaties, 19 waypoints, 33 knopen, 44 paden en dezelfde 5 zones. De repo bevat geen zeventien locaties; de bestaande veertien zijn behouden.
- **Licht:** elke locatie heeft thematische lichtankers in `apps/web/src/scene/LocationLights.ts` (markt warm, atelier groen met vuuraccent, terminal CRT-groen, altaar kaarslicht, telefooncel zacht, vijver en randen koel/schemerig, bosje teal). De zichtbare laag bestaat uit instanced emissive markers, sprites en grondpoelen. Slechts drie echte point lights volgen de dichtstbijzijnde ankers bij de camera en gaan overdag uit.
- **Buiten ↔ binnen:** de vijf interieurgebouwen hebben een buitenfootprint van exact `room_bounds`: Roost 10 × 9, Atelier 11 × 9, Terminal 10 × 9, Archief 10 × 9 en Uitkijktoren 8 × 8. De zuiddeur staat op `locatie.z - 1,35`, heeft breedte uit `room.door.width` en hoogte 2,25; `outside_door` ligt 0,95 daarvoor. De colliderboxen volgen dezelfde configuratie en de deurtrigger heeft ook binnen en buiten straal 0,85. Placeholder-props gebruiken de collidermaten.
- **Tests:** `world-graph`, `sim.pathfinder`, `freeRoam`, `interiors`, `scene`, `camera`, `interiorsScale` en `locationLights` dekken de nieuwe aantallen, footprint/water-vrije paden, deurmaten, bounds, zones, placeholders en de limiet van maximaal drie echte lichten. Zie de eindmetingen in `docs/AUDIT.md`.

## 20. De smidse

Alder smeedt zelf, niet omdat iemand het vraagt, maar omdat een oehoe die de nacht wil begrijpen eerst moet weten hoe metaal zich onder de hamer gedraagt. De smidse staat aan de oostrand van de hearth-ring, op de nieuwe flat bij (53, −12), met een eigen waypoint `forge_yard` en twee paden terug naar de graaf. Binnen staan aambeeld, smidsoven, blaasbalg, blusbak, gereedschapsrek en werkbank. De vier stappen zijn altijd dezelfde: **verhitten** in de oven, **hameren** op het aambeeld, **afkoelen** in de blusbak en **temperen** in de restwarmte. Elke stap is een kans, geen belofte. De materialen komen uit de gesloten keten: hout en erts uit de donkere gaarde, schroot van de nachtmarkt, leer en water van de vijver, en de ingots die daaruit worden gesmolten. De regel is onwrikbaar: de engine bepaalt kwaliteit, duurzaamheid, faalkans en bijproduct. De stem van Alder mag erover praten alsof hij de oven persoonlijk kent; de uitkomst staat al vast voordat hij zijn snavel opendoet.

## 21. De runentafel

Runen zijn de taal van de wereld: kleine, uitgehouwen tekens die doen alsof ze alleen versiering zijn en dan iets echt veranderen. De runentafel staat als hoek bij het raam in het Alchemie-Atelier, geen nieuw gebouw en geen nieuwe POI. Runen hebben drie tiers: **I** (ember, quill, pebble), **II** (spark, ward) en **III** (tide). Een rune is geen sieraad: `enchant_item` zet haar in een echt slot van een wapen, harnas of gereedschap, en de sterkte volgt het runeniveau. Een tweede rune van hetzelfde type in hetzelfde item mag niet. Elke plaatsing heeft een instabiliteitskans die daalt met runencraft-niveau; `disenchant_item` haalt er terug wat er nog zit (een rune of rune dust), en `transfer_rune` verhuist een rune met kans op instabiliteit. De effecten zijn meetbaar: extra oogst, scherpere alchemie, lichtere stappen, meer bescherming of een betere prijs. Wie de tafel gebruikt, weet dat een teken dat je niet kunt uitleggen nog steeds je zakken leegt.

## 22. De Ember

Er is één munt: de **Ember**. Geen bank, geen lening, geen beurs, geen tweede valuta. De enige handelaar is koopman **Echo** op de bestaande nachtmarkt, en die handelt alleen na donker. Echo koopt alleen wat Alder zelf maakte of niet meer nodig heeft (potion, wapen, harnas, gereedschap, rune) en betaalt tachtig tot vijfentachtig procent van de basiswaarde, afhankelijk van vraag en verzadiging. Echo's dagbudget is 120 Embers, met een maximum aantal verkopen per dag, en de prijsformule in gewone taal is: basiswaarde × kwaliteit × vraag × korting, met een kleine fee voor de kraam. Elke ruil komt in het **grootboek**: bedrag, saldo erna, item, aantal en dag. De som van alle regels is altijd precies het saldo, en het saldo wordt nooit negatief. Waarom geen bank? Omdat een uil die zijn eigen geld kan drukken, zijn eigen verhaal verliest; de Ember is een gesloten kringloop, geen oneindige put.

## 23. Meesterschap

Er zijn vier ambachten: **alchemy**, **smithing**, **runecrafting** en **trading**. Elk kent vijf niveaus, met één gedeeld ervarings- en meesterschapsmodel: ervaring komt uit wat Alder echt doet, en elk niveau ontgrendelt iets: hogere kwaliteit, lagere faalkans, meer opbrengst, stabielere runen of scherpere prijzen. De stem van Alder kleurt hoe hij over dat werk praat. In **calm** klinkt hij rustig en vriendelijk, met donkere humor als zeldzame specerij. In **spicy** (standaard) is hij scherp, droog en obsessief, praat hij met de duisternis alsof die hem een antwoord schuldig is, en zijn namen en lore voor nieuwe items mogen diezelfde bijtende smaak hebben. In **unhinged** worden het middernachtcomplotten, grappen over de leegte en onverwachte wendingen, maar nooit echte wreedheid tegen Tik of de Hollow. De stem verandert alleen toon, namen en lore; regels, effecten, prijzen en statistieken blijven neutraal en deterministisch.

## 24. De gesloten keten

Oogsten, bijproducten en ambachten vormen één kringloop. De dagelijkse behoefte is richtlijn, geen quotum: twee brouwsels, één tot twee smeedstukken en één tot twee runen per werelddag, binnen de bestaande daglimieten en het 50-item-plafond. Oogsten levert grondstoffen en ervaring; brouwen en smeden leveren soms een bijproduct (soot, slag, rune dust) dat weer input is voor de volgende stap; runen en enchantments maken die stappen beter; en wat Alder niet nodig heeft, gaat bij Echo in Embers om, die hij weer uitgeeft aan materialen. Giften van bezoekers zijn aanvulling op die keten, nooit de voorwaarde: de prompt zegt uitdrukkelijk dat Alder eerst gebruikt wat hij al bezit en niet op giften wacht. De anti-repetitieregels (reflectie, laatste acties, daglimieten en de voorwaarden op `available_actions`) voorkomen dat de keten een herhalingslus wordt. De engine beslist elke uitkomst; het LLM kiest waarom en vertelt het in de stem van Alder.
