# TovieIT completion lessons

## 2026-12-17 — Alder's Hollow live SSE-afronding

- **Trigger:** een SSE-endpoint gaat door een reverse proxy (Caddy) en de browser of een client gebruikt compressie.
- **Les:** test een stream altijd via de echte proxy met `curl -N --compressed` (niet alleen zonder compressie) en sluit het streampad uit van `encode` met `flush_interval -1` op de proxy-route. Zonder compressie leek SSE direct te werken, terwijl gzip/zstd de events bufferde.
- **Bewijs/referentie:** Caddy-siteblok in `docs/DEPLOYMENT.md` en `deploy/Caddyfile.example`; live check `curl -sSN --compressed https://alders-hollow.185.228.82.238.nip.io/api/v1/stream` gaf direct `event: hello` en `state`-events.

## 2026-12-17 — Domeinwissel op een bestaande Caddy-VPS

- **Trigger:** een nieuwe publieke hostnaam moet op een bestaande VPS achter Caddy werken terwijl de oude naam nog bestaat.
- **Les:** kopieer het volledige bestaande siteblok (inclusief `import`s, security headers, SSE-uitsluiting en `flush_interval -1`), maak van de oude host een redirect, zet `WEB_ORIGIN` op de nieuwe origin, herstart de services en controleer extern TLS-uitgever, home, health, SSE met compressie, CORS en WebSocket-Origin.
- **Bewijs/referentie:** `docs/DEPLOYMENT.md` sectie "Domeinwissel naar `alder.tovie.it.com`"; live metingen op 17 december 2026: Let's Encrypt-certificaat voor `alder.tovie.it.com`, home 200, health `ok:true`, SSE `hello`/`state`, WS 101/403.

## 2026-12-17 — Alder's Hollow wereld-HUD na QA-golf 2

- **Trigger:** een nieuwe 3D-wereld-HUD (zoomknoppen, UI verbergen, scèneklok, mini-kaart, fullscreen-modal) lijkt op aanwezigheid getest, maar gedraagt zich in de praktijk niet.
- **Les:** test HUD-acties op hun effect, niet alleen op het element: dispatch een synthetic `WheelEvent` met echte `clientX/clientY` in het canvas, controleer `getComputedStyle(...).display` en bounding-box-overlap van klok/toolbar, test mini-kaart-hit-targets via `elementFromPoint`, en verlaat de Fullscreen API vóór een modal die naar `document.body` portalt.
- **Bewijs/referentie:** lokale browsercheck op 17 december 2026: wheel-log kreeg `delta -140` op canvas-midden `(715,423)`, UI-overlay kreeg `display:none`, klok/toolbar-overlap `false`, Shrine-dialoog zichtbaar met rect `[208,140,1024,621]` na verlaten focusmodus; commit `02a7342`.

## 2026-12-17 — Alder's Hollow: denkblok van lokaal Strata-model uitzetten

- **Trigger:** je koppelt een lokaal OpenAI-compatibel redeneermodel (Strata Inkling-2-Mini of vergelijkbaar) en korte JSON-beslissingen duren 15–20 s of eindigen op `structured_output_failed` (`finish_reason=length`).
- **Les:** de engine zet standaard een denkblok in `reasoning_content` (166 redeneertokens voor een simpele keuze); `--thinking off` is alleen voor Ling-3.2-Air en `"thinking": false` of `"reasoning_effort": "low"` hielpen niet. Stuur per verzoek `"reasoning_effort": "none"` (of `chat_template_kwargs.enable_thinking=false`) via een env-instelling (`LLM_REASONING_EFFORT`) met een test op de request-body, en controleer in het antwoord dat `usage.completion_tokens_details.reasoning_tokens` 0 is.
- **Bewijs/referentie:** Inkling-2-Mini SQ-10 via Strata 0.1.83 op 17 december 2026: met `none` 0 redeneertokens, 13 tokens in 0,6–0,9 s; zonder 166 redeneertokens en 17,4 s. `apps/server/src/brain/LlmClient.ts`, `apps/server/test/llmTiers.test.ts`; VPS `LLM_REASONING_EFFORT=none`; commit `2a6a2c3`.

## 2026-12-17 — Alder's Hollow: eigen werk committen naast een tweede sessie in dezelfde worktree

- **Trigger:** een tweede, niet op session-relay bereikbare sessie bewerkt dezelfde gedeelde bestanden (`PromptBuilder.ts`, `DecisionWorker.ts`, `WorldEngine.ts`, `contracts.ts`, `api-schemas.ts`) ongestaged in dezelfde worktree.
- **Les:** doe geen `git add` op gedeelde bestanden die ook wijzigingen van de andere sessie bevatten; dat stage't de hele werkboom en neemt hun werk mee in jouw commit. Stage alleen eigen bestanden normaal en bouw voor gedeelde bestanden een blob van `git show HEAD:<pad>` plus alleen je eigen replacements, en zet die in de index met `git hash-object -w --stdin` en `git update-index --cacheinfo 100644,<sha>,<pad>`. Controleer daarna `git diff --cached --stat` op onverwacht grote aantallen regels.

## 2026-12-17 — Alder's Hollow: deployen vanuit een gedeelde worktree

- **Trigger:** je deployt een commit terwijl een tweede sessie in dezelfde worktree ongestaged werk en untracked mappen (bijv. TRELLIS-assets) heeft staan.
- **Les:** bouw het deploy-archief met `git archive --format=tar.gz <commit>` in plaats van de worktree te tarreren, en controleer dat je eigen commit alleen je eigen bestanden bevat (`git diff --cached --stat`). Zo gaan onaffe wijzigingen en untracked mappen van de andere sessie niet mee naar de VPS; de bestaande bestanden op de VPS blijven staan.
- **Bewijs/referentie:** commit `4f64f79` (archief 545 KB zonder `apps/web/public/`), remote build exit 0, live `/api/v1/now` klok `15:02` = Amsterdam met `sleeping:true`, FTS-tabel 27 rijen, 390 px zonder overloop en scèneklok live; `docs/AUDIT.md` sectie 9.
- **Bewijs/referentie:** commit `4ddc4b9` (Alder curiosity engine en Maker-protocol); een gewone `git add` van vijf gedeelde bestanden werd teruggedraaid door de HEAD+mine-blobs opnieuw te stagen.

## 2026-12-17 — Alder's Hollow: gedeelde integratie al in HEAD controleren

- **Trigger:** je krijgt de opdracht om ongestagede integratiedelen van meerdere sessies in een gedeelde worktree samen te voegen en te deployen.
- **Les:** controleer eerst `git status`, `git diff` en `git log`, en zoek met `git grep` op HEAD naar de kernwoorden van de integratie. Een andere sessie kan de gedeelde bestanden al hebben meegenomen in een latere commit. Is de werkboom schoon en zijn de checks groen, maak dan geen lege of dubbele commit; deploy HEAD met `git archive` en vermeld welke commit de integratie al bevat.
- **Bewijs/referentie:** op 17 december 2026 stond de interieur/collision-integratie al in `4f64f79` en het Maker-protocol in `4ddc4b9`; `git status` toonde alleen untracked `apps/web/public/`. `pnpm test` gaf 27 serverbestanden (217 tests) en 6 webbestanden (53 tests) groen; live 390 px-check bevestigde de kamer `De Roost` en `?debugColliders=1`.

## 2026-12-17 — Alder's Hollow: wereldschaal, collision en GLB's als één geheel

- **Trigger:** locatiecoördinaten en gebouw-/interieurschalen samen vergroten.
- **Les:** valideer elke waypointedge tegen de gebouwfootprints, niet alleen tegen wereldgrenzen of water. Houd `outside_door`, deurtrigger en zichtbare deuropening op dezelfde breedte/hoogte als `room_bounds`, en schaal bestaande GLB's gemeten naar dezelfde footprint en brugpositie. Voorkom zo paden door muren en props die niet meer bij hun collider passen.
- **Bewijs/referentie:** commits `52bcf6e` en `1086d3e`; `world-graph` weigert gebouwkruisingen, `interiors` controleert deurmaten, `interiorsScale` controleert de geschaalde Uitkijktoren/Oude brug en `locationLights` precies drie echte lichten. Volledige checks groen; live op 17 december 2026 om 17:51 CET klopte de Amsterdamse klok, liep Alder wakker door de 200 × 145-wereld en had de 390 px-weergave geen overloop (`docs/AUDIT.md` sectie 10).

## 2026-12-17 — Alder's Hollow: vijf live kamers controleren in headless Chrome

- **Trigger:** je wilt op de live site alle interieurs via echte toetsen binnengaan en de placeholders en `?debugColliders=1` op 390 × 844 controleren.
- **Les:** de eerste-persoonscamera start 5,5 m achter Alder op vaste hoek `theta = 0.62`, niet op de positie uit `/now`. Overschrijf in de headless-test daarom de `/now`-positie naar de deur van de kamer, schakel WebSocket/EventSource uit zodat de echte state de testpositie niet overschrijft, houd `W` 2 s vast via CDP en roep `Page.bringToFront` aan (anders pauzeert de animatielus). Controleer daarna de binnen-HUD (`z-index: 26`, `bottom: 96px`) op kamernaam, `scrollWidth === 390` en de debug-colliderlijnen.
- **Bewijs/referentie:** op 17 december 2026 gingen zo alle vijf kamers (`roost`, `atelier`, `terminal`, `archive`, `watchtower`) open met de juiste titel, placeholders en colliders, zonder JS-fouten; commit `80f1553` maakte daarnaast `shrineFlow` en `decision` deterministisch (vaste avondklok in de API-tijd en een controleerbare klok voor de routine-throttle).

## 2026-12-17 — Alder's Hollow: additieve SQLite-migratie naast bestaande tabellen

- **Trigger:** een nieuwe versie voegt tabellen en kolommen toe aan een live SQLite-database met WAL terwijl bestaande tabellen en CHECK-constraints niet mogen breken.
- **Les:** maak in de migratie-SQL alleen nieuwe tabellen/indexen, voeg kolommen op bestaande tabellen daarna idempotent toe met `ensureColumn()` (`ALTER TABLE ADD COLUMN`), en maak indexen op die nieuwe kolommen pas daarna. Herbouw bestaande tabellen niet om oude CHECK-enums uit te breiden; houd de nieuwe kolom leidend en leg de compatibiliteitsmapping vast voor de sessie die de tabel bezit.
- **Bewijs/referentie:** `apps/server/src/db/migrations/20261217_v21_contracts.sql`, `Database.ts` (`applyMigrations`), `test/v21Phase0.test.ts` (heropenen behoudt rijen, vult `memories.partition` en houdt unieke TRELLIS-dedupe); `docs/V2.1-CONTRACTS.md` sectie 4; commit `f5311b2`.

## 2026-12-17 — Alder's Hollow: gedeelde worktree verandert tijdens je testrun

- **Trigger:** een volledige testsuite of typecheck faalt plots op bestanden die je niet hebt aangeraakt (`sim/CompanionNpc.ts`, `sim/WorldEngine.ts`, `v21FreeMovement.test.ts`), terwijl je eigen tests net groen waren.
- **Les:** controleer `git status` en de foutregels op eigendom; een tweede sessie kan onaffe sim-bestanden en untracked tests in dezelfde worktree achterlaten. Jaag die fouten niet na en wijzig ze niet; draai je eigen testbestanden en de build, en commit alleen je eigen paden. Meld gedeelde/overige fouten expliciet in de overdracht.
- **Bewijs/referentie:** op 17 december 2026 faalden `freeRoam`, vier `help-actions`-tests en `tenDays` tijdelijk tijdens een run door een gelijktijdige wijziging in `sim/CompanionNpc.ts` (syntaxfout mid-run) en `sim/WorldEngine.ts`; eigen breintests (54) en `api.test.ts` (15) bleven groen; commit `59909ec` bevat alleen sessie 1-bestanden.

## 2026-12-17 — Alder's Hollow: vaste simklok doorgeven aan de REST-app in tests

- **Trigger:** je test een REST-endpoint (zoals `GET /api/v1/inventory` met `active_effects`) tegen een echte `WorldEngine` met een vaste `nowMs`, terwijl `buildServer` zijn eigen `nowIso` op de wandklok draait.
- **Les:** geef `buildServer` in zo'n integratietest een `now`-functie die met de simklok meeloopt (bijv. `new Date(T0 + engine.getTicks() * 1000).toISOString()`); anders schat de app-instantie een net gestart effect in als verlopen op basis van de echte datum en geeft `/inventory` een lege lijst terwijl de database en het `effect_started`-event wel kloppen.
- **Bewijs/referentie:** `apps/server/test/v21Session2.test.ts`; met de wandklok faalde `invAfter.active_effects.length >= 1`, met de simklok erin slaagde de volledige brouw/effect/TRELLIS-flow; commit `5b3a4a9`.

## 2026-12-17 — Alder's Hollow: valideer elke NavGrid-route vóór gebruik

- **Trigger:** je laat Alder of Tik vrij lopen via `planRoute()` op de gedeelde `NavGrid`, terwijl een vrij einddoel in een cel valt waarvan het celmidden naast een collider of water ligt.
- **Les:** vertrouw niet blind op `NavGrid.findPath()`: die geeft `[start, target]` terug zodra de afgeronde start- of goalcel geblokkeerd is, en kan bij smalle bruggen/waterranden een rechte lijn geven die niet vrij is. Controleer elke route met `segmentClear`/`pathsIsClear`, snap het einddoel naar een naburig vrij celmidden met vrij zicht, en gebruik de v2.1-navgraaf (met waypoints van lantaarns naar vrije grond en een kleine lokale omweg) als richtinghint vóór de grid-fallback.
- **Bewijs/referentie:** `apps/server/src/sim/v21/Movement.ts`, `apps/server/test/v21FreeMovement.test.ts` (o.a. `bridge_south` bij de vijver en alle open doelen/kamers); `pnpm --filter @alders-hollow/server exec vitest run test/v21FreeMovement.test.ts test/freeRoam.test.ts test/sim.companion.test.ts test/v21Session2.test.ts` groen.

## 2026-12-17 — Alder's Hollow: nieuwe interieur-JSON's breken hardcoded kamertests

- **Trigger:** je voegt canonieke interieurconfigs toe aan `apps/server/config/interiors/` terwijl `InteriorSystem` alle JSON's automatisch inlaadt.
- **Les:** bestaande tests die het aantal kamers hardcoden (`interiors.test.ts`) falen meteen; werk alleen de eigen configverwachtingen bij en laat externe koppelingen (collision-world, deurtriggers) expliciet aan S2 over. Controleer daarnaast dat een zone-ontgrendeling met `tik_min_actions: 0` niet per ongeluk alle zones opent: eis altijd `tik_min_actions > 0` voordat je de Tik-teller vergelijkt.
- **Bewijs/referentie:** commit `8c8068f`; `v21InteriorsZones.test.ts` (7 tests), `interiors.test.ts` (13 tests), `sleep.test.ts`, `v21Brain.test.ts`, `brainInterest.test.ts` en `v21Phase0.test.ts` groen; server-typecheck exit 0.

## 2026-12-17 — Alder's Hollow: server-typecheck leest de gebouwde shared-types

- **Trigger:** je voegt een nieuw `RealtimeEventType`-lid toe in `packages/shared/src/types.ts` en `tsc --noEmit` in `apps/server` geeft daarna nog steeds "not assignable to parameter of type 'RealtimeEventType'".
- **Les:** de server resolvet `@alders-hollow/shared` via `packages/shared/dist/index.d.ts`, niet via `src`. Draai na een wijziging in de shared contracten eerst `pnpm --filter @alders-hollow/shared build` en daarna de server- en web-typecheck; de gegenereerde `dist` is gitignored en hoort niet in de commit.
- **Bewijs/referentie:** `packages/shared/src/types.ts` kreeg `actor_positions`; na `pnpm --filter @alders-hollow/shared build` gaven `pnpm --filter @alders-hollow/server exec tsc --noEmit` en `pnpm --filter @alders-hollow/web exec tsc --noEmit` beide exit 0.


## 2026-12-17 — Alder's Hollow: Python-worker test niet met spawnSync

- **Trigger:** een vitest-integratietest start de Python item-forge worker tegen de in-process Fastify-testserver.
- **Les:** gebruik geen `spawnSync`: dat blokkeert de event loop van hetzelfde Node-proces, zodat de testserver de poll-verzoeken van de worker niet kan beantwoorden en de worker na time-out faalt. Start de worker met async `spawn` (Promise op `close`) zodat de server tijdens het wachten blijft antwoorden.
- **Bewijs/referentie:** `apps/server/test/v21TrellisPipeline.test.ts` (`runWorker` met `spawn`); `pnpm --filter @alders-hollow/server exec vitest run test/v21TrellisPipeline.test.ts` gaf 3 passed na de wijziging, met `spawnSync` faalde de mock-worker met `TimeoutError: timed out`; commit `4d1f282`.

## 2026-12-17 — Alder's Hollow: kamer-ID's in layout en simulatie gelijk aan de gedeelde collision

- **Trigger:** je koppelt een nieuwe canonieke kamer (`museum_newsstand`) terwijl `sim/v21/db.ts` en `shared/collision/v21.ts` verschillende aliassen gebruiken (`watchtower` → `museum_newsstand` versus `pendulum_chamber`).
- **Les:** houd canonieke kamer- en locatiealiassen op één bron en test dat `/api/v1/world/layout` unieke `portals` en `interior_rooms` heeft; anders overschrijft een oude kamer stil de nieuwe en ontstaan dubbele portal-ID's, terwijl de web-scene wel de juiste gedeelde indeling gebruikt.
- **Bewijs/referentie:** `sim/v21/db.ts`, `sim/v21/WorldLayout.ts` (portal `exterior` gebruikt `room.outside_door`), `buildWorldLayout`-controle op `sound_corner`/`museum_newsstand`/`pendulum_chamber` en `apps/web/test/v21Scene.test.ts` (7 portalen/7 kamers) groen.

## 2026-12-17 — Alder's Hollow: Alder is procedureel, geen GLB of clips

- **Trigger:** je wilt Alder hoger-definitie maken of zijn animaties en "clips" nalopen.
- **Les:** Alder is geen GLB/Blender-model met rig en clips, maar code in `apps/web/src/scene/AlderMesh.tsx` (`createAlderMesh` → `{group, update, dispose}`); alle animaties zijn toestanden in `update()` op basis van `NowResponse`. Pas het daar aan en houd het contract aan (voeten op y=0, front +Z, schaal 1.18, palette uit `character-core.json`, zie `docs/ALDER-MODEL.md`). Gebruik je een CanvasTexture die al de palettekleur bevat, zet dan de materiaalkleur op wit; anders vermenigvuldigt Three.js de kleur dubbel en wordt het model bijna zwart.
- **Bewijs/referentie:** renderharness (`D:/alder-render-20261217/`) toont open/knipperende oogleden; browsercheck op 390 px en desktop zonder JS-fouten; `pnpm --filter @alders-hollow/web typecheck` en build groen; commit met AlderMesh.tsx en docs/ALDER-MODEL.md.


## 2026-12-17 — Alder's Hollow: nieuwe public-assets 404 na kopiëren zonder web-herstart

- **Trigger:** je kopieert nieuwe bestanden (TRELLIS GLB's of manifest) naar `apps/web/public/` van een draaiende Next.js-productieserver en de URL geeft 404 terwijl het bestand op schijf staat.
- **Les:** `next start` cachet de lijst met public-bestanden bij het starten. Herstart de web-service na het bijwerken van `apps/web/public/` en test daarna de nieuwe URL's via de publieke proxy.
- **Bewijs:** live manifest met 35 assets; de 10 nieuwe GLB's gaven 404 tot `systemctl --user restart alders-hollow-web`, daarna gaf een HEAD-check op alle 35 bestanden 200.

## 2026-12-17 — Alder's Hollow: visuele inhoudsvalidatie van 35 TRELLIS-assets

- **Trigger:** gegenereerde TRELLIS.2 low-poly GLB's voldoen aan trianglebudget, maat en materiaalregels, maar verliezen dunne stammen of missen een voorgeschreven onderdeel uit de prompt.
- **Les:** keur zo'n asset niet alleen op de exportcontrole goed. Bekijk per klaar asset ook de getextureerde, en bij twijfel de witte, preview op samenhang en gevraagde onderdelen. Regenereer planten met dikkere, compacte structuren, of voeg kleine steun- en montageonderdelen doelgericht toe met de bestaande matte textuur; blijf binnen het polygonbudget en gebruik geen extra materiaal als dat niet nodig is.
- **Bewijs/referentie:** een wit mesh toonde ontbrekende plantstammen; herstelde `bush` (drie stammen) en `headphone_hook` (montageplaat met J-haak) behielden daarna de vereiste maat en bleven onder 3000 tris. Alle 35 previews zijn bekeken en de exportcontrole is geslaagd: `apps/web/public/assets/trellis/manifest.json`; commit `679e9d4`.

## 2026-12-17 — Alder's Hollow: echte item-forge-run blokkeert op python, Caddy-limiet en Next public-cache

- **Trigger:** je start de TRELLIS item-forge worker op de desktop voor een echte job (niet `--mock`).
- **Les:** gebruik `D:/trellis2/venv/Scripts/python.exe` (de systeem-Python 3.13 heeft een kapotte Pillow); laat in `redirect_pipeline` `pipeline.OUT_DIR` op de ComfyUI-outputmap staan; en test na `complete` direct de publieke GLB-URL. De live Caddy heeft site-breed `request_body max_size 64KB` (base64-upload van ~0,8 MB krijgt 502/10054; uitzondering `handle /api/v1/trellis/*` met 64MB staat in `deploy/Caddyfile.example`) en `next start` serveert nieuwe `public`-bestanden pas na herstart; de dynamische routes `apps/web/src/app/{models,images}/items/[file]/route.ts` lezen ze per request van schijf.
- **Bewijs/referentie:** job 1 (`parchment_paper`) werd `completed` via `POST /api/v1/trellis/jobs/1/complete`; GLB 602.188 B en webp 17.366 B stonden op de VPS, catalogus `asset_status=ready`, `item_asset_ready` bereikte de open pagina via WS, maar de publieke GLB-URL gaf 404 tot web-herstart/deploy. Web-typecheck en -build groen (met bestaand bestand in `public/models/items`), `help-actions.test.ts` 11/11 groen (Engelse `use_item`-regel voor parchment_paper). Commit `a0990df`.

## 2026-12-17 — Alder's Hollow: TRELLIS-decor plaatsen in een worktree

- **Trigger:** een eigen git-worktree van Alder's Hollow mist `node_modules` en draait op Node 26, terwijl `better-sqlite3` daar geen native binding voor heeft.
- **Les:** installeer in de worktree en bouw eerst `@alders-hollow/shared` (`pnpm --filter @alders-hollow/shared build`); reken de decorposities vooraf door tegen de waypoint-segmenten en bestaande colliders (kleine props zonder collider, meubels/obstakels met) in plaats van te vertrouwen op geschatte coördinaten, en laat een test alle 35 manifest-assets plus deur/pad/collider-vrijheid controleren. DB-tests die `better-sqlite3` laden falen op Node 26 door de ontbrekende binding; dat is een omgevingsbeperking, geen regressie.
- **Bewijs/referentie:** branch `trellis-props-plaatsen`, commit `525e4ab` (later samengevoegd in main met deze les); web `trellisPlacements`/`trellisManifest` 11 tests groen, server `interiors`/`world-graph`/`sim.pathfinder` groen, typecheck groen.


## 2026-12-17 — Alder's Hollow: headless CDP-testopstelling faalt stil bij verkeerde CLI-argumenten

- **Trigger:** een headless-Chrome/CDP-driver mockt `/api/v1/now` per locatie en werkt op desktop wel, maar op 390 px of bij bepaalde plekken consequent niet ("no nearby action" of steeds dezelfde verkeerde plek).
- **Les:** laat de driver eerst de geïnjecteerde mock teruggeven en controleer dat `x`/`z` eindige getallen zijn (JSON `null` betekent `NaN`). Een extra positie-argument in de CLI schuift de destructuring op, waardoor de offset als `undefined`/`NaN` wordt gelezen en de viewer via de fallback bij het altaar belandt; gebruik voor negatieve offsets een niet-option-vorm zoals `m3,0` (Node ziet `-3,0` als optie) en print de mock in elke faalmelding. Voor een plek dicht bij een deur/gebouw: zet de mock-Alder zo neer dat de viewer 3 m naast de locatie staat (buiten de deurtrigger) in plaats van in het deurportaal, en voor een interieurtest start de viewer 0,75 m voor `outside_door` en houd `W` kort vast.
- **Bewijs/referentie:** lokale CDP-run op 17 december 2026: met `mock.z: null` faalden 13 van de 14 plekken op 390 px; na correcte argumenten en offset `3,0` gaven alle 14 plekken `hasForm: true` en `overflowX: false`, en de interieurtest via de archiveerdeur gaf `Armchair — Take a rest in the armchair [E]` plus een gequeuede `message`-actie (offering_id 4).

## 2026-12-18 — Alder's Hollow: live route-mock voor `/api/v1/now` moet elke poll en per vers context gelden

- **Trigger:** live Playwright-controle van bezoekersacties en Alder-poses op alder.tovie.it.com waarbij `/api/v1/now` gemockt wordt voor plek of tijd.
- **Les:** de pagina krijgt de eerste `now` server-side en de client-poll overschrijft die elke seconde; pas de mock dus op elke poll toe (niet alleen de eerste). Gebruik per plek een vers browsercontext: hergebruik van dezelfde pagina hield de eerste viewerpositie vast (pill "Old Bridge" bij kitchen_garden). De viewer spawnt 5,5 m achter de gemockte Alder; houd kort `W` vast om binnen de nearby-radius (5,4 m) te komen.
- **Bewijs/referentie:** live ronde 18 december 2026: lookout, kitchen_garden en dark_grove gaven form + done (POST 201, WS `help`-frames) en echte Alder-reacties; de Alder-shots (terminal-nacht, archive-dag, atelier-stir, marktkraam, zitten, lopen) toonden de juiste pose.

## 2026-12-18 — Alder's Hollow: POI verplaatsen en de interieur-wachtrij

- **Trigger:** een locatie in `town-layout.json` verplaatsen om POI-overlap op te lossen, of de interieur-TRELLIS-batch automatisch laten starten na de hoofdbatch.
- **Les:** verplaats niet alleen `position`, maar verschuif ook lantaarns en decor en draai direct de bestaande controles (`shared` POI-test, `world-graph`, `trellisPlacements`, `interiors`, `v21FreeMovement`); de waypoint-edges en decor-afstand tot paden breken anders. De PowerShell-wachter in `wait_and_run_interiors.py` matchte zijn eigen commandline (`alder-assets.*batch.py`), waardoor de wachtrij nooit startte; filter op `Name -match 'python'` en sluit eigen/interieur-commandlines uit.
- **Bewijs/referentie:** `night_market` van (-38.5,-13) naar (-52,-8) met aangepaste lanterns/decor; `packages/shared/test/v21Pois.test.ts` groen, web 107 en server 244 tests groen, live `/api/v1/world/layout` toont de nieuwe positie; commit `529c116`.

## 2026-12-18 — Alder's Hollow: HUD-voor/na-screenshots zonder oude dev-server of dev-indicator

- **Trigger:** je start na een eerdere sessie opnieuw een Next.js dev-server voor voor/na-screenshots en de pagina blijft in de laadstatus of toont een dev-indicator over de mobiele balk.
- **Les:** controleer vóór `next dev` of poort 3100 al luistert (`netstat -ano | grep ':3100'`) en stop het oude proces; anders start de nieuwe server niet (EADDRINUSE) en serveert de oude een verouderde/onvolledige build. Laat een `waitFor`-helper een fout gooien als hij niet waar wordt in plaats van stil door te gaan, en maak de definitieve na-screenshots van een productiebuild (`pnpm --filter @alders-hollow/web build` + `next start`) zodat de Next dev-indicator niet in beeld zit.
- **Bewijs/referentie:** de eerste HUD-run gaf `click failed: rail-calendar` en een laadscherm omdat een oude dev-server (PID 17336) poort 3100 bezette; na stoppen, `rm -rf apps/web/.next`, productiebuild en `next start` gaf `hud-after.mjs` 7 screenshots en `report.json` met `worldClock: 1`, `needsPillBar: 0` en alle `overflowX: false`.

## 2026-12-18 — Alder's Hollow: sfeer-screenshots van de 3D-scene

- **Trigger:** je maakt dagdeel- en weerscreenshots van de 3D-wereld voor graphicsbewijs en de eerste run toont een enorme close-up van Alder of een donker top-down wereldboard dat op nacht lijkt, terwijl het 13:00 helder is.
- **Les:** gebruik voor sfeerbeelden de standaardcamera met Alder op De Roost (daar kijkt de camera naar het gebouw en de hemel) en verberg alleen de HUD met `h`; zet Alder niet bij de vijver (de eerste-persoonscamera staat dan achter zijn rug en vult het beeld) en gebruik niet de top-down volgcam voor daglichtbeelden. Positioneer additieve lichtkegels (LightShafts) op afstand van de camera; anders vult een kegel het hele scherm als warme vlakte.
- **Bewijs/referentie:** `docs/screenshots/graphics-weather/` (roost-camera, HUD verborgen): ochtend warm, middag blauw, schemer paars met horizonwarmte, nacht met sterren; `weather/desktop-{clear,overcast,rain,mist,thunderstorm}.png` tonen regen, mistbanken en onweer; `report.json` bevat de HUD-weertekst en FPS per kwaliteitsniveau.

## 2026-12-18 — Alder's Hollow: weer-HUD en kwaliteit op desktop en mobiel

- **Trigger:** een HUD-gegeven zoals het weer wordt toegevoegd aan een klok die voor desktop en mobiel als twee aparte React-blokken met `hidden`/`lg:hidden` bestaat, en toolbar-knoppen openen panelen via een eigen lijst.
- **Les:** render één klok/weer-element met responsieve klassen in plaats van twee verborgen kopieën, en test per viewport zowel het DOM-aantal en de zichtbaarheid als `scrollWidth <= clientWidth` van de langste waarde (bijv. "Partly cloudy · 12°C") op 390 px. Zet elke toolbar-knop op dezelfde paneel-id als het Panels-menu (voeg ontbrekende items zoals `log` aan `PANEL_ITEMS` toe) en laat de headless check dezelfde `data-panel` en titel via beide routes vergelijken.
- **Bewijs/referentie:** commit `1b310cc`; `apps/web/src/components/HomeClient.tsx` (één `DayNightClock`), `DayNightClock.tsx` (`hud-weather`), `WorldPanels.tsx` (`weather-sound-toggle`), `docs/screenshots/ui-weather-hud/` met `report.json` (desktop en mobiel: `clockCount: 1`, `weatherCount: 1`, weertekst niet afgekapt, kwaliteit Auto/Low/Medium/High, Stats/Log via knop en menu gelijk, `overflowX: false`).

## 2026-12-18 — Alder's Hollow: tests in een worktree laadden config uit de main-checkout

- **Trigger:** tests in een eigen git-worktree falen op promptinhoud of config terwijl de worktree-code en `character-core.json` wel kloppen.
- **Les:** testhelpers die `ROOT_DIR` hardcoden naar `C:/Users/TovieIT/Projects/alders-hollow` lezen de main-checkout in plaats van de worktree. Leid de projectroot af van `import.meta.url` (diepte afhankelijk van `test/` of `test/helpers/`), en controleer na een merge met main opnieuw de gedeelde shared-config en testverwachtingen.
- **Bewijs/referentie:** `apps/server/test/helpers/brainTestUtils.ts`, `makerProtocol.test.ts`, `retrieval.test.ts`; na dynamische root gaven de volledige server- en websuite groen (288 + 125 tests) en werd de promptbudget-test weer positief.

## 2026-12-18 — Alder's Hollow: beloopbare trapringen naast een collider

- **Trigger:** je maakt een trap of platform beloopbaar via een hoogtefunctie, maar de bovenste tree ligt tegen een bestaande ronde collider (zoals het altaar) en de speler komt er niet op.
- **Les:** teken de trap eerst vanuit de colliderrand: de speler stopt op `collider.radius + playerRadius` van het middelpunt, dus een tree moet over een band van minstens ~0,25 m voorbij dat stoppunt lopen. Test het oplopen met echte `moveCircle`-stappen en controleer de bereikte hoogte, niet alleen de hoogtefunctie op losse punten.
- **Bewijs/referentie:** commit `d37a900`; bij de altaartrap stopte de speler op z=3,34 terwijl de bovenste ring (r=1,84) daar net voorbij lag; na verbreden naar r=3,10/2,58/2,12 kwam de test in `apps/web/test/terrainTraversal.test.ts` op de bovenste tree (3,47 m).
## 2026-12-18 — Alder's Hollow: CDP-scenario's voor graphics/weer

- **Trigger:** dezelfde productiebuild met CDP gemockte `/api/v1/now` geeft voor onweer, regen en schemer identieke screenshots of een leeg canvasscherm ("did not answer in time" / client-side exception).
- **Les:** de Next-rewrite naar poort 8787 kan door een bestaande lokale server worden afgevangen; mock daarom `/api/v1/now` en `/api/v1/state` direct in de browser met `Fetch.enable` + `Fetch.fulfillRequest`, en laat alle andere `/api/v1/*`-verzoeken (vooral `/api/v1/inventory` en `/api/v1/feed`) gewoon doorlopen. Een vereenvoudigde inventory-mock laat de React-client crashen en een niet-gemockte now geeft steeds hetzelfde scenario; controleer per scenario dat de screenshot echt verschilt voordat je meet.
- **Bewijs/referentie:** `docs/screenshots/graphics-fog/before/` en `after/` (onweer, regen, schemer, schemer+regen, mist en mobiel) uit de productiebuild met CDP-Fetch-mock; `report.json` bevat de bijbehorende FPS-metingen.


## 2026-12-18 — Alder's Hollow: minideploy naast een live Bouw1-worktree

- **Trigger:** je deployt een gerichte archive vanuit een eigen worktree (gfx/time) terwijl de live VPS al een nieuwere deploy uit een andere worktree (bouw1) draait.
- **Les:** controleer vóór extract per bestand of het live doelbestand nog overeenkomt met je basis (md5 of bron-worktree); neem alleen bestanden mee die je echt wijzigt en raak gedeelde web-scenebestanden zoals `TownScene.tsx`/`DitherMaterial.ts` niet aan als een andere worktree ze al heeft bijgewerkt. Overschrijf je toch een bestand, herstel dan de live-compatibele versie (hier: een `TownScene` zonder `setDitherQuality`-import maar met `quality`-prop) en bouw opnieuw; een `git archive` van je eigen commit kan een bestand terugzetten dat niet bij de live `DitherMaterial`/`TownViewport` past.
- **Bewijs/referentie:** time-deploy 18 december 2026: de eerste VPS-build faalde op `setDitherQuality` na het overschrijven van live `TownScene.tsx`; met de compatibele `TownScene`-versie bouwde de VPS groen, bleven live `DitherMaterial`/`TownViewport` staan en liep de publieke klok daarna 3×.

## 2026-12-18 hoogtecollisie (Alder/Tik)
- NavGrid-A*-randen moeten dezelfde collider- en hoogtecontrole hebben als `segmentIsFree`, anders levert een A*-pad een segment dat `pathIsClear` afkeurt (brugrand bij lantaarn). Alleen midpoint-collidercheck bij cellen naast een geblokkeerde cel en fijnere hoogtecheck bij water/brug houdt de A* snel.
- Live VPS wijkt af van de branch (eigen pacing- en UI-wijzigingen, geen git): vergelijk md5 van live bestanden met de merge-basis en pas alleen eigen hunks toe op de live versie; nooit blind overheen tarmen. Live heeft geen pnpm in non-interactive PATH: bouw met `./node_modules/.bin/tsup` en `./node_modules/.bin/next build`.

## 2026-12-18 Fase 2 ambachten (oogst en alchemie)
- Nieuwe `InventorySource`-waarden zoals `gathered` botsen met de bestaande SQLite CHECK-constraint op `inventory_items.source`; additieve migraties herbouwen die constraint niet. Gebruik voor nieuwe bronnen een bestaande toegestane waarde plus `source_note` (hier `scavenged` + `Gathered: ...`), of herschrijf de tabel pas als de CHECK echt mee moet groeien.
- In WorldEngine-tests: `AppDatabase` heeft geen `actionLogs`-array; gebruik `store.listActionLogs()` (nieuwste eerst) en maak per engine-scenario een eigen config/DB, anders erft de tweede engine de bewaarde wereldtijd van de eerste.

## 2026-12-18 Fase 3 smederij (nieuw gebouw en live-merge)
- Een nieuw POI-gebouw moet aan drie bestaande poorten voldoen: de buitenfootprint is exact gecentreerd op `location.position.x` met `maxZ = location.z - 1.35` (interiors.test), bestaande waypoint-edges mogen de footprint niet kruisen (world-graph `buildingCrossedByEdge`), en elke prop moet met echte navgrid-paden bereikbaar zijn (niet alleen `isFreePoint`: houd minstens ~0,7 m loopgat tussen props). Verplaats liever een prop of reroute één edge dan de footprint te verschuiven.
- Draai de volledige server-vitest-suite alleen: parallel met de web-suite of andere zware taken geeft soms een Vitest `Timeout calling "onTaskUpdate"`-fout terwijl alle 44 bestanden slagen; de exitstatus is dan toch 1. Even opnieuw solo draaien geeft een schone exit 0.

## 2026-12-18 Fase 4 runentafel
- Als je een gedeelde seed-tabel zoals `craft_recipes` vult met een nieuw soort rij (hier `kind = 'rune'`), pas dan bestaande tests aan die de totale rijen tellen: filter op het eigen soort (`kind != 'rune'`) in plaats van het totaal te vergelijken met alleen `crafting.recipes`. Zelfde soort effect bij uitbreiding van `V21_ACTION_IDS` of seed-catalogus.
- In tests voor enchant-effecten: kijk eerst naar `item_kind` in `seedCatalog` (`copper_sickle` en `copper_pick` zijn allebei `tool`; een wapen zoals `iron_dagger`/`bronze_sword` is nodig voor de weapon-slot). En onthoud dat `store.listActionLogs()` nieuwste eerst teruggeeft, dus de laatste actie heeft index 0.
- Bewijs/referentie: commit `Fase 4 runentafel`; shared 41/41, server 315/315 (met `--testTimeout=90000`; de bestaande `v21FreeMovement`-test tikte solo één keer tegen de 30 s-limiet), web 142/142, live health/web 200, layout bevat `atelier_rune_table`, DB heeft 6 rune-recepten, backup `alders-hollow-20261218-202232-fase4.db`.

## 2026-12-18 Fase 5 economie (Ember en koopman Echo)
- Voor de Echo-nachtcheck in WorldEngine-tests: Alder slaapt tussen 09:00 en 16:00 en Echo is open vanaf 20:00 (night_start_minute 1200) tot 06:00. Gebruik voor een "wakker maar Echo dicht"-test 16:30 lokale tijd (15:30 UTC in december), anders krijg je "Alder slaapt" in plaats van de Echo-melding. Voor een verkooptest is 21:00 lokaal veilig.
- Live kan buiten de branch om een sterk afwijkende pagina hebben (hier was de live `/developers`-pagina 278 regels terwijl de branch er 397 had). Doe geen 3-way merge van zo'n bestand; neem de live versie als basis en voeg alleen je eigen regel toe. Gebruik `git merge-file -p` alleen voor bestanden waar de live afwijking klein is (zoals `WorldEngine.ts` met actionPacing); de resulterende bestanden bouwden op de VPS met tsup en next build.
- Bewijs/referentie: commit `Fase 5 economie`; shared 47/47, server 322/322 in één solo run (exit 0, `--testTimeout=90000`), web 142/142, live health/web 200, `/api/v1/economy`, `/api/v1/crafting` (5 alchemy, 12 smithing, 6 runecrafting), `/api/v1/inventory`, `/api/v1/now`, `/api/v1/who` en `/api/v1/facts` gecontroleerd; backup `alders-hollow-20261218-204841-fase5.db`.

## 2026-12-18 Fase 6 LLM-gedrag en spicy lore
- Server-vitest met `tenDays` gaf na een volledig groene run (48 bestanden, 337 tests) exit 1 door `vitest-worker: Timeout calling "onTaskUpdate"` bij de standaard forks-pool. Draai de suite in één keer met `--pool=threads --maxWorkers=4 --testTimeout=120000 --reporter=dot` voor een schone exit 0; `extraLimitsInteriors` heeft een eigen 180s-timeout nodig naast de Tempo-pauzes.
- Bewijs/referentie: commit `8c525d4` (merge `main` Tempo/leerlijn met Fase 6); shared 47/47, server 337/337 exit 0, web 142/142, builds groen; live `/api/v1/now`, `/api/v1/crafting` (5/12/6 recepten), `/api/v1/economy` en health 200, md5 757/757 vóór remote build, DB-backup `backups/alders-hollow-20261218-222344-pre-merge.db`.

## 2026-12-19 Interieurkwaliteitsronde Alder's Hollow
- **Trigger:** je vervangt of beoordeelt interieurprops en tekstborden op assets die alleen op maat, telling en tests groen zijn.
- **Les:** bekijk elke gewijzigde kamer in de echte runtime vanaf de deur (voor/na-screenshot) voordat je groen verklaart: een TRELLIS-GLB die exact de collidermaat haalt kan alsnog een verkeerd leesbaar object zijn (het groene bureel-Paneel van `terminal_computer_desk`), en een CanvasTexture-bord knipt tekst af als het canvasaspect en de tekstbreedte niet meeschalen. Vervang zo'n prop liever door een procedurele GLB en laat bordtekst automatisch passen op de canvasbreedte en het bordaspect.
- **Bewijs/referentie:** screenshots `docs/screenshots/interiors-20261219/before|after/`; `apps/web/src/scene/InteriorWorld.ts` (`makeSignTexture`, `addWallSign`); server `interiors.test.ts` + `interiorPortal.test.ts` 22/22, web 147/147, web build exit 0 na de visuele correcties.

## 2026-12-19 Site-controle en World-rework
- **Trigger:** je neemt live bronbestanden over van een andere sessie/worktree en wilt daarna deployen.
- **Les:** vergelijk niet alleen `src`-md5's: de live deploy kan ook nieuwe `apps/web/public/assets/models/...` GLB's, tests en docs bevatten, en losse bestanden uit een andere worktree (`LearningLibrary.ts`, `focusTrace.ts`) die niet in de andere branch zitten. Neem de assets en tests uit de schone commit van de andere worktree over, sluit niet-geïmporteerde kapotte scripts uit in `tsconfig` (of laat ze weg), en test interieur-colliders na elke decor-verplaatsing: een kist/vat naast de muur kan een vrije hoek afsluiten zonder dat de prop zelf fout lijkt.
- **Bewijs/referentie:** `docs/controle-matrix-20261219.md`; Roost-decor `crate_corner` naar `[3.0, 0, -2.6]`; server 363/363 (drawing, interiors, interiorPortal, v21InteriorsZones, v21FreeMovement groen), live health/routes 200 en screenshots `docs/screenshots/world-rework-20261219/live-*.png`.

## 2026-12-20 — Alder's Hollow: archive-deploy en verwijderde bestanden op de VPS
- **Trigger:** je deployt een commit met `git archive HEAD | tar xz` naar de live VPS nadat een eerdere deploy bestanden had toegevoegd die in de nieuwe commit zijn verwijderd (bijv. wees-GLB's en previews).
- **Les:** `tar` overschrijft alleen en verwijdert niets. Zoek vóór of na extract welke tracked bestanden sinds de live deploy zijn verwijderd (`git diff --diff-filter=D --name-only <vorige-live>..HEAD`), verwijder die paden expliciet op de VPS, en controleer met HEAD-checks via de publieke proxy dat ze 404 geven en de nieuwe aantallen kloppen (hier 42 GLB's 200, 4 orphans 404).
- **Bewijs/referentie:** deploy van main `9bcc688` op 20 december 2026; vier orphan-GLB's en previews met `rm -f` verwijderd; `livecheck-sessieB.mjs` gaf 54/54 pass.

## 2026-12-20 — Alder's Hollow: TRELLIS-golf 2 opnieuw maken zonder v1-terugval
- **Trigger:** je wilt een afgekeurd TRELLIS-model met een nieuwe prompt opnieuw maken met dezelfde checkpoint-runner (aparte golf-queue).
- **Les:** de runner slaat bron en mesh over als `raw/<slug>/source.png` of `raw/<slug>/model.glb` nog bestaat en exporteert dan in ±1 s het oude v1-resultaat opnieuw. Back-up v1, verwijder `raw/<slug>` en de golf-`state.json` vóór de herstart, en bekijk het SDXL-bronbeeld in het 40 s-venster vóór de mesh start: een verkeerd begrepen sleutelwoord in de prompt ("notice board with a little roof, two wooden posts" werd een huisje) kost anders 10–13 min mesh.
- **Bewijs/referentie:** `scenery_bounty_board` v1 (7323 tris, huisje) en `glockenspiel` v1 (kooi) afgekeurd na bron/preview-controle; golf 2 leverde v2 (7241 en 2819 tris), livecheck 59 assets 0 fouten; back-ups in `D:/alder-assets/backups/*_v1/`; `D:/alder-assets/tools/night_batch.py` (`--dry-export`).

## 2026-12-20 — Alder's Hollow: TRELLIS-plaatsing in alle laders en op de publieke API

- **Trigger:** je voegt een gedeelde data-gedreven placement-tabel toe en merget die in de kamerlader (`InteriorSystem`) en de webconfig, terwijl de unittests op die lader groen zijn.
- **Les:** zoek alle consumenten die dezelfde config apart inlezen (hier `sim/v21/WorldLayout.ts` naast `InteriorSystem`) en neem de merge daar ook op; test de publieke payload (`/api/v1/world/layout`) en draai daarna de live smoke-check. Anders staan de props wel in de runtime en in de browser, maar niet in het layout-endpoint.
- **Bewijs/referentie:** `apps/server/config/trellis-placements.json`, `applyTrellisPlacements` in `packages/shared/src/interiors.ts`, merge in `WorldLayout.ts` (commit `d24dd47`); vóór de fix 27/49 live checks, na de fix + API-test 77/77 (`docs/evidence/alder-vervolg-20261220/verify-live-final.txt`, `report.json`).


## 2026-12-24 — Alder's Hollow: Pino-vergelijking met bewijs zonder productie te muteren

- **Trigger:** je zet mechanieken van een referentiesite (Pino's World) over naar Alder's Hollow en moet per punt bronnen en live bewijs leveren, terwijl schrijvende acties (winkelclaim, aankoop, posting) de echte wereld-DB en economie zouden wijzigen.
- **Les:** crawl de referentie met Firecrawl voor de gerenderde pagina's en gewone HTTP voor de publieke JSON-API's, bewaar alle ruwe antwoorden onder `docs/evidence/<ronde>/raw/` en de live Alder-antwoorden onder `live/`; test schrijvende routes lokaal tegen een test-DB en meet live alleen GET's, pagina's en een ongeldige POST zonder data-effect (bijv. onbekend id -> 404). Zeg in de handoff expliciet welke schrijvende live-actie niet is uitgevoerd. Bij het vervangen van een redirect-pagina (`/facts` 307) eerst alle docs- en consistentietests op de oude redirect aanpassen.
- **Bewijs/referentie:** `docs/PINO-VERGELIJKING-20261224.md`, `docs/evidence/pino-vergelijking-20261224/` (`verify-live.mjs/.json`, screenshots), server winkel-tests 7/7, web 211/211, server 436/436; commit `a9bad4e`; live GET `/api/v1/shop` 48 prenten en `/api/v1/purse` 384/500 Ember, claim met onbekend id gaf 404.

## 2026-12-27 — Alder's Hollow: TRELLIS item-forge stond stil (watcher + foutcap)

- **Trigger:** de item-forge worker of ComfyUI-start lijkt stil te staan terwijl er geen `game_watcher.py`-proces draait en toch steeds "start afgebroken" in `game-watcher.log` verschijnt.
- **Les:** zoek een in-process gastheer voordat je de watcher als dood bestempelt: de WacOS-telemetrie (`%LOCALAPPDATA%\Programs\WacOS\bin\wacos-telemetrie.py`) laadt `game_watcher.py` als module en is de enige eigenaar van ComfyUI (de taak `AldersHollow-TrellisPresenceWatcher` blijft uit). Herstart na een wijziging aan `game_watcher.py` die dienst, anders blijft de oude code draaien; geef `input_idle_s` een eigen `WinDLL`-prototype omdat `llama_busy_watcher` `argtypes` op de gedeelde `ctypes.windll.user32` zet (anders altijd idle 0 = bezig). Houd workerfouten onder de serverlimiet van 500 tekens (max 480) en laat de healthcheck een boot, dubbele watchers en een vastzittende watcher (pauze + WacOS IDLE) herkennen.
- **Bewijs/referentie:** job 9 `moon_cap_mushroom` klaar om 17:31:30, GLB 548548 B HTTP 200, `/api/v1/inventory` ready; daarna liepen job 10, 11 en 23 automatisch door; `scripts/trellis/trellis-health.py`, taak `AldersHollow-TrellisHealth` (aan) en `AldersHollow-TrellisPresenceWatcher` (uit); commits `35148ea` en `4068fa3`.

## 2026-12-27 — Alder's Hollow: bank-overlay in elke 3D-consument

- **Trigger:** je voegt een nieuw gebouw toe via een overlay (`config/bank.json`) en merget die in de gedeelde webconfig (`lib/config.ts`), terwijl de 3D-scene het ruwe `town-layout.json` zelf inleest.
- **Les:** grep na een overlay-merge alle directe importeurs van het ruwe layoutbestand (hier `TownScene.tsx`: `townLayoutJson`) en pas dezelfde merge daar toe; anders tonen HUD/minimap en API het gebouw wel, maar rendert de 3D-wereld het niet en werkt camerafocus niet. Test buiten en binnen op de live site met een screenshot.
- **Bewijs/referentie:** `apps/web/src/scene/TownScene.tsx` (`applyBankOverlay`), commit `fd7dbb2`; live screenshots `docs/evidence/alder-pad-bank-obscura-20261227/screenshots/bank-exterior.png` en `bank-interior.png`; server 465/465, web 216/216.

## 2026-12-28 — Alder's Hollow: wall_slot bestond wel op de server, niet in de wereld

- **Trigger:** je wilt een bestaand gegeven (hier `artifacts.wall_slot` + het `wall_art_updated`-event) zichtbaar maken in de 3D-wereld en de API-tests zijn al groen.
- **Les:** controleer eerst of een consument het veld echt rendert: de server gaf al sinds v2.1 een slot 1–40 uit en zond een event, maar geen enkele scène las het. Voeg een kleine read-route toe (`GET /api/v1/world/art-wall`), laat de webparser kwaadwillige of kapotte items droppen en test daarna de wereld zelf met `?debugInterior=archive` op een tijdelijke DB; anders blijft de mechanic onzichtbaar ondanks groene server-tests.
- **Bewijs/referentie:** `apps/server/src/api/v21Routes.ts`, `apps/web/src/lib/wallArt.ts`, `apps/web/src/scene/WallArtBoard.ts`, `apps/web/src/scene/TownScene.tsx`; tests `apps/server/test/artWall.test.ts` (2/2) en `apps/web/test/wallArt.test.ts` (3/3); lokale preview in `docs/evidence/klein-mauritius-phase1-20261228/`.

## 2026-12-28 — Alder's Hollow golf 2: nieuwe waarde in een bestaande SQLite CHECK

- **Trigger:** je voegt een nieuwe waarde toe aan een bestaande CHECK-enum in SQLite (hier `action_log.decision_source = 'want_plan'`) en alleen `schema.sql` aanpassen.
- **Les:** pas `schema.sql` aan voor nieuwe DB's én voeg in `applyMigrations` een guarded rebuild toe die alleen draait als `sqlite_master.sql` de nieuwe waarde nog mist; test zowel een verse DB als de bestaande DB. Zo niet, dan blokkeert de oude CHECK de eerste schrijfactie in productie terwijl alle unit-tests op een verse DB groen zijn.
- **Bewijs/referentie:** `apps/server/src/db/Database.ts` (`migrateActionLogDecisionSource`), `apps/server/src/db/schema.sql`, `apps/server/test/golf2WantsBounties.test.ts` 5/5; live na deploy commit `94d28eb`: server actief, `action_log` bevat 1 `want_plan`-rij en `resident_wants` 3 rijen.

## 2026-12-29 — Alder's Hollow golf 3: live catalogus noemt ontbrekend assetbestand

- **Trigger:** een live browsercheck faalt alleen op een console-404 voor een model of foto (hier `/models/items/glass_bead.glb`) terwijl de code lokaal en in tests groen is.
- **Les:** vergelijk catalogus-URL's (`item_catalog.asset_status = 'ready'`, `model_glb_url`, `photo_url`) met de bestanden die echt in de deploy staan. Laat de server alleen bestaande bestanden aanbieden en zet een ontbrekend model terug op `placeholder` (met unit-test op een ontbrekend bestand); een live check moet console- en paginafouten als harde failure tellen, ook als alle functionele acties slagen.
- **Bewijs/referentie:** `apps/server/src/sim/v21/InventoryEngine.ts` (`withExistingAssets`), `apps/server/test/revision3.test.ts`; live `/api/v1/inventory` gaf daarna voor `glass_bead` `asset_status: "placeholder"`, `model_glb_url: null`; `docs/evidence/klein-mauritius-golf3-20261229/verify-live.mjs` PASS met 0 consolefouten; commits `202bbef` en `0e8b715`.

## 2026-12-29 — Alder's Hollow golf 4: live bewijs tijdens Alder-slaapvenster

- **Trigger:** een live browsercheck voor pickup/place moet draaien terwijl Alder tussen 09:00 en 16:00 wereldtijd slaapt; hij staat dan exact op de Roost-knoop (0, -30) en geen enkel voorwerp ligt binnen 4,5 m.
- **Les:** laat het bewijs-script eerst een bereikbaar voorwerp checken en pas daarna op slaap wachten (niet omgekeerd), en stage voor een slaapvenster één vrij voorwerp tijdelijk via `world_props_state` (snapshot van de rij, daarna exact terugzetten). Doe pickup via de UI en de `TOO_FAR`-place via de live API, leg de stagering als `staged` in het rapport vast, en test sqlite-stdin via ssh met `stdio: ["pipe","pipe","pipe"]`.
- **Bewijs/referentie:** `docs/evidence/klein-mauritius-golf4-slices-20261229/verify-step3.mjs` gaf op desktop en 390 px 409 `TOO_FAR` voor `hat:spare` op (6, -30) en zette de hoed terug op (4.5, -31); `step3-live.json` PASS, 0 fouten.

## 2026-12-29 — Alder's Hollow golf 5: weigering aan de werkbank blijft zichtbaar na WebSocket-refresh

- **Trigger:** een live HUD-controle van een geweigerde werkbankcombinatie toont het bewaarde mislukte prototype wel, maar de foutmelding verdwijnt direct.
- **Les:** laat een achtergrond-refetch (na een `world_props_updated`-broadcast) alleen de view zetten en niet `error` wissen; houd die foutmelding vast tot de volgende gebruikersactie. Test de weigering via de HTTP 200 `accepted:false`-route zodat de browser geen consolefout krijgt, en controleer de melding case-insensitive op de tekst die de server echt teruggeeft.
- **Bewijs/referentie:** `apps/web/src/components/WorkbenchPanel.tsx` (commit `b706f1b`); `docs/evidence/klein-mauritius-golf5-workbench-20261229/verify-workbench.mjs` PASS op desktop en 390 px met note, foutmelding, 201/200-combine-antwoorden en 0 console-, pagina- en netwerkfouten.

## 2026-12-29 — Alder's Hollow golf 3: verwachte 4xx geeft consolefout in live browsercheck

- **Trigger:** een live browsercheck telt consolefouten hard en de UI roept voor een verwachte weigering (te ver weg, plank vol, rate limit) een API-route aan die 4xx teruggeeft.
- **Les:** Chrome logt elke `fetch` met 4xx als consolefout, ook als de app hem netjes afvangt. Doe de verwachte grenscontrole eerst client-side met dezelfde velden uit de view (zoals `alder`/`reach` of `visitor.remaining`) en toon de melding zonder netwerkcall; houd de servercontrole en test die apart via de API. Zo blijven de nette foutmelding en de happy path consolefoutvrij in de browser.
- **Bewijs/referentie:** de step 2-livecheck faalde eerst op console-errors van 409 `TOO_FAR`; na `tooFarFromAlder` in `HandsPanel.tsx` en de lokale quota-check in `LetterBoardPanel.tsx` gaven `verify-step2.mjs` en `verify-step3.mjs` PASS met 0 consolefouten; commits `329e886` en `11fde08`.

## 2026-12-29 — Alder's Hollow golf 7: rusttijd live bewijzen zonder de cooldown te missen

- **Trigger:** een live browsercheck wil een verplaatsing binnen de rusttijd van een notitie (10 s) aantonen, maar tussen de eerste notitie en de tweede verplaatsing zit een screenshot of andere trage stap.
- **Les:** zet de timinggevoelige stap meteen na het vastleggen van de eerste notitie klaar en klik daarna de observe-knop; maak screenshots en trage checks pas daarna. Meet de rusttijd als het verschil tussen het observe-antwoordtijdstip en `note.created_at` en eis dat dit kleiner is dan de cooldown; anders is de tweede verplaatsing terecht een nieuwe notitie en lijkt de suppressie te falen.
- **Bewijs/referentie:** `docs/evidence/klein-mauritius-golf7-moved-20261229/verify-moved.mjs`; eerste run faalde met 11,0 s (na screenshot), tweede run PASS met `cooldownElapsedMs: 7911`, `note: null`, `notes: 1`, en daarna één pending notitie na de rusttijd.

## 2026-12-29 — Alder's Hollow golf 8: seed-tijd van WorldEngine naast een fake klok in care-tests

- **Trigger:** een integratietest maakt een `WorldEngine` met vaste `nowMs` (T0) en daarnaast een `WorldPropsState`/service met een fake klok, terwijl de engine zijn eigen `WorldPropsState` met `Date.now()` seedt. Een care-rij kreeg daardoor de echte wandklok als `last_tick_at`; lag T0 in de toekomst, dan rekende `CareService.view()` direct uren passieve stijging en stonden dorst en honger op 1.
- **Les:** stem in zulke tests de seed-tijd af op de fake klok (overschrijf de care-rij met `last_tick_at = new Date(T0).toISOString()` in de setup) voordat je de eerste view test, en controleer de ruwe seedwaarden apart. Zo test je de echte passieve stijging zonder dat de engine-seed de beginstand beïnvloedt.
- **Bewijs/referentie:** `apps/server/test/care.test.ts` faalde eerst met `thirst: 1, hunger: 1` en `movement_scale: 0.55` in de seedtest; na het stempelen van `care:alder` op T0 in `setup()` gaven `care.test.ts`, `worldPropsState.test.ts` en `notebook.test.ts` 15/15 groen.

## 2026-12-30 — Alder's Hollow: groot deploy-archief door docs-screenshots

- **Trigger:** je bouwt een deploy-archief met `git archive` en uploadt het met `scp` naar de VPS; de upload loopt vast of de opdracht timeout na 120 s.
- **Les:** `git archive` nam hier ook `docs/screenshots` (143 MB) mee, waardoor het archief 171 MB werd. Sluit naast de tracked TRELLIS-map ook `docs/` (of minstens `docs/screenshots`) uit bij het hertarreren van het deploy-archief; de VPS heeft die beelden niet nodig voor de build. Werkt de upload toch nog, dan is de extractie op de VPS gewoon doorgegaan.
- **Bewijs/referentie:** deploy van commit `da5b2c5` op 30 december 2026: archief 171.510.061 B, `scp` timeoutte op 120 s maar het bestand stond daarna volledig op de VPS (171.510.061 B) en de remote build en beide services waren groen; `docs/evidence/klein-mauritius-20261230-dreams/README.md`.

## 2026-12-30 — Alder's Hollow: nieuwe herinnering verdwijnt stil bij volle partitie

- **Trigger:** je laat een nieuwe gebeurtenis een herinnering schrijven via `MemoryManager.add` en de live `/api/v1/memories` toont hem niet, terwijl de DB-schrijving en de feedregel wel gelukt zijn.
- **Les:** `MemoryManager.add` is competitief: bij een volle partitie wint de nieuwe herinnering alleen als haar score (`0.45*strength + 0.35*ln(recalled+1) + 0.2*recency`) de zwakste bewoner verslaat. Oude live-herinneringen hebben recall-tellingen in de honderden, dus een verse herinnering met recall 0 verliest altijd en wordt stil niet opgeslagen. Wil je een gebeurtenis gegarandeerd bewaren, schrijf dan rechtstreeks met `store.insertMemory` in de juiste partitie (zoals `recordPropEvent` nu doet) en test live via `/api/v1/memories`, niet alleen met een verse test-DB.
- **Bewijs/referentie:** `apps/server/src/sim/WorldEngine.ts` (`recordPropEvent`), commit `cd9e611`; live `POST /api/v1/care/drink` gaf eerst wel een feedregel maar 0 herinneringen, na de fix 1 `social`-herinnering in `GET /api/v1/memories`; `docs/evidence/klein-mauritius-20261230-nightquest-prop-events/README.md`.

## 2026-12-30 — Alder's Hollow: volledige server-vitestrun crasht op Windows

- **Trigger:** `pnpm --filter @alders-hollow/server exec vitest run` (81 bestanden, threads-pool) eindigde met exitcode 3221225477 (native access violation) zonder eindoverzicht; één bestand (`autopilot.test.ts`) gaf in die run een losse faal die alleen 13/13 groen is.
- **Les:** vertrouw op deze machine niet op één volledige parallelle serverrun als bewijs. Draai de nieuwe en geraakte testbestanden gericht en noteer een crash of losse faal eerlijk. Bij `autopilot.test.ts` bleek de faal een bestaande tijdsflak: alleen `created_at` verschilt één milliseconde tussen twee directe aanroepen; alleen gedraaid is het bestand 13/13 groen. De volledige web-suite draait wel volledig groen.
- **Bewijs/referentie:** `docs/evidence/klein-mauritius-20261230-micronpc-ambient/README.md`; commit `7653a82`.

## 2026-12-30 — Alder's Hollow: opruimhaak in WorldEngine-tick vóór handleIdle

- **Trigger:** een nieuwe Alder-actie (scherven opruimen) in `tick()` werd vóór de beweging gecontroleerd; op de tick dat de wandeling klaar was stond `walking` nog op true, en daarna startte de idle-beslissing meteen een nieuwe actie waardoor de opruiming nooit aan de beurt kwam.
- **Les:** zet een "Alder is nu ter plekke en idle"-haak in de tick ná de bewegingsstap en vóór `handleIdle`, zodat hij één keer op de aankomsttick kan vuren voordat de volgende beslissing start. Test het met een engine die start zonder callbacks, daarna `onDecisionNeeded: () => undefined` en `walkToPoint(...)` direct na setup (niet eerst ticks draaien, want de eerste tick start anders al een fallback-actie).
- **Bewijs/referentie:** `apps/server/src/sim/WorldEngine.ts` (`maybeSweepYardPots` vóór `handleIdle`), `apps/server/test/yardPots.test.ts` 3/3 groen; commit `2a70dc6`; `docs/evidence/klein-mauritius-20261230-pot-hat-sky/README.md`.

## 2026-12-30 — Alder's Hollow: server-vitestrun op Windows: forks-pool en ademruimte in lange testlussen

- **Trigger:** de volledige server-vitestrun crasht met een native access violation (exit 3221225477) onder `pool: "threads"` (al gezien op 21 december in `docs/review-to-do-20261221.md`), of eindigt met exit 1 op `Timeout calling "onTaskUpdate"` onder `pool: "forks"` wanneer één test langer dan 60 s synchroon blokkeert (`extraLimitsInteriors.test.ts`, autopilot-interiors).
- **Les:** houd `pool: "forks"` met `maxWorkers: 3` in `apps/server/vitest.config.ts`; worker-threads deelden één proces voor de native better-sqlite3-addon en gaven de crash. Laat lange synchrone testlussen periodiek yielden (`await new Promise<void>(r => setImmediate(r))` elke 200 ticks), zoals `tenDays.test.ts` al doet. Zet in de deterministische tekeningtest van `autopilot.test.ts` `params.provenance_at` vast.
- **Bewijs/referentie:** drie volledige forks-runs na elkaar 82/82 bestanden en 534/534 tests groen (EXIT=0, 282-299 s), `npm run verify` 62/62 en `pnpm -r typecheck` groen; wijzigingen in `apps/server/vitest.config.ts`, `apps/server/test/autopilot.test.ts` en `apps/server/test/extraLimitsInteriors.test.ts`.
