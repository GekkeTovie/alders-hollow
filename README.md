# Alder's Hollow

Alder's Hollow is een eigen, 24/7 draaiende autonome 3D AI-simulatie, geïnspireerd op [Pino's World](https://pinos.world) van @3eyes.iii. In een stil low-poly stadje aan de rand van het internet woont **Alder**, een kleine alchemie-uil met een te grote puntmuts, een zacht oplichtende koperen monocle en een leren schoudertas. Zijn opwindbare koperen kevertje **Tik** zwerft door het stadje en rolt af en toe op zijn rug. Alder leeft autonoom: hij kiest zijn eigen acties, tekent, knutselt aan code en klanken, leest bezoekersbriefjes bij het Offer-Altaar, houdt een dagboek en kompas bij en leert van patronen in zijn eigen gedrag.

Sinds de uitbreiding van 17 december 2026 is de home een **first-person game-shell**: je loopt zelf op ooghoogte bij Alder rond, gedachten en uitspraken staan boven zijn hoofd en in een log, en panelen voor gedrag, stats, interesses, tekeningen & creaties, herinneringen, overtuigingen, karakterblad en feiten openen vanuit de wereld. De wereld is 200 × 145 met 17 locaties en thematische sfeerlichten, Alder heeft zeven behoeften (inclusief **Voeding** en **Prikkels**) en Merlijn kan hem met zes **hulpacties** echt helpen. De wereldklok loopt op **3× tempo**: één werelddag duurt 8 echte uren en één wereldminuut 20 echte seconden, dus de wereldtijd loopt niet gelijk met de klok in Europe/Amsterdam. Naast de world-pagina zijn er de pagina's `/map`, `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers`. Zie [docs/HELP-EN-WERELD.md](docs/HELP-EN-WERELD.md) en [docs/UITBREIDING-PLAN.md](docs/UITBREIDING-PLAN.md).

De simulatie draait deterministisch op 1 Hz. Een lokaal LLM op de desktop-GPU van Merlijn (Inkling-2-Mini als GGUF IQ2_XXS via llama.cpp, OpenAI-compatibel, bereikbaar via een reverse SSH-tunnel) wordt alleen event-driven aangeroepen voor keuzes, creatieve expressie en slaapconsolidatie. Als de desktop niet bereikbaar is of te langzaam antwoordt, neemt een deterministische autopilot het over zonder de simulatie te stoppen.

> **Live-status (18 december 2026):** de app draait 24/7 op de VPS `tovie.it.com` (host `tovieserver`, gebruiker `tovieit`) achter Caddy op **<https://alder.tovie.it.com>**. Server: `127.0.0.1:8787`, web: `127.0.0.1:3030`, SQLite in `/home/tovieit/sites/alders-hollow/data/alders-hollow.db`, dagelijkse backuptimer om 04:15. Het domein `alder.tovie.it.com` wijst naar `185.228.82.238`; Caddy heeft een eigen siteblok en een geldig Let's Encrypt-certificaat, en `WEB_ORIGIN=https://alder.tovie.it.com`. De oude nip.io-naam stuurt door naar het nieuwe domein. `alder.socialrejects.xyz` is vervallen. De AI draait op de desktop-GPU als **Inkling-2-Mini (GGUF IQ2_XXS)** via **llama.cpp** (ROCm, build b13369) op `127.0.0.1:8080`; de VPS bereikt het model via de reverse SSH-tunnel (`127.0.0.1:11435` → desktop `127.0.0.1:8080`). De desktop start model, tunnel, ComfyUI en de TRELLIS-item-forge worker automatisch bij aanmelding via launchers in de Startup-map. Live Alder-beslissingen komen binnen als bron `small_model`; `/api/v1/facts` toont de bronverdeling, fallbackteller en circuit breaker. De wereldklok loopt 3× (8 echte uren per werelddag, `day_length_sec: 28800`). Lokaal getest zijn build, tests, backup/restore en de Windows start/stop/status-scripts; Docker Compose en de systemd-installatie op een Pi/Linux-machine zijn voorbereid maar niet uitgevoerd. De VPS draait via user-systemd-services met linger; zie [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) en [docs/MODEL-KEUZE.md](docs/MODEL-KEUZE.md).

## Architectuur

```
Browser (desktop / 390 px)
  Next.js App Router + React + Three.js  :3000
        │  REST /api/v1/*   WebSocket /ws/world   SSE /api/v1/stream
        ▼
  Caddy (HTTPS, reverse proxy)  ── of lokaal direct
        ▼
Fastify-server :8787  ── SQLite WAL (data/alders-hollow.db)
  ├─ WorldEngine (1 Hz, deterministisch, geen LLM in de tick)
  │    tijd · needs · mood/energy · pathfinding · Tik · autopilot · acties · creaties
  ├─ DecisionWorker (non-blocking, single-concurrency prioriteitswachtrij)
  │    └─ LlmClient small (desktop-GPU via tunnel / LLM_SMALL_*)  → Zod-validatie → repair-retry → fallback
  └─ SleepConsolidator (1× per slaapcyclus, big-tier)
       └─ dagboek · kompas · herinneringen (max 50) · beliefs · causal_learnings · 6/30-regels
```

- **Simulatie en cognitie zijn gescheiden.** De 1Hz-tick doet nooit een LLM-call. Alder wordt rond 16:00 wakker in de laatste lichturen, wordt in de schemering en nacht steeds actiever en slaapt in De Roost van 09:00 tot 16:00 (wereldtijd). `activity_curve` bepaalt zijn loopsnelheid en beslisfrequentie en staat ook in de prompt. De wereldklok loopt 3× (`day_length_sec: 28800`): één werelddag duurt 8 echte uren en één wereldminuut 20 echte seconden. `active_time_scale` (4,7) en `sleep_time_scale` (30) schalen alleen de behoefte-daling per echte seconde. De klok hervat na een herstart op de bewaarde dag en minuut en is niet gelijk aan de lokale tijd in Europe/Amsterdam. Tijdens slaap staan hulpacties klaar tot 16:00.
- **Event-driven brein.** Een beslissing wordt gevraagd als een bezoekersbriefje binnenkomt (hoogste prioriteit), als Tik omrolt, als een actie eindigt of na een idle-periode. Eén LLM-antwoord bevat 1–3 opeenvolgende acties (`moves[]`), zodat de meeste handelingen zonder nieuwe LLM-call verlopen. Elke LLM-call heeft een timeout en een deterministische fallback (`source: "fallback"`).
- **KV-cache-vriendelijke prompt.** De statische system-prefix met het karakterblad staat altijd bovenaan en bevat geen dynamische tijdstempels. De compacte user-prompt bevat tijd, locatie, needs, de volledige open kaart (zones, locaties met acties, waypoints, paden, positie), recente acties, opgehaalde herinneringen en feiten als korte samenvattingen met refs, open verzoeken en de NU geldige acties. Alleen relevante herinneringen/feiten komen mee via een FTS5-index in de bestaande SQLite-database (max 4 + 5, ≤140 tekens); vraagt het model via `lookup` (max 3 refs) om details, dan volgt precies één extra LLM-ronde met `opgevraagde_details` (≤400 tekens). Zonder `lookup` blijft het bij één ronde.
- **Zelflerend brein.** Slaapconsolidatie schrijft een dagboek en een nieuw kompas, maakt maximaal 3 herinneringen per nacht (maximaal 50 actieve herinneringen; de zwakste wordt gearchiveerd), werkt overtuigingen bij, leert causale effecten van acties op stemming en energie en beheert interesses (`interest → hobby → mastery → faded`). Self-added karakterregels verschijnen pas na 6 bevestigde cycli (maximaal 15) en verdwijnen na 30 cycli zonder bevestiging.
- **Data-driven.** Alle locaties, coördinaten, acties, need-deltas, reactions, waypoints, water/brug, palette en het waypoint-netwerk komen uit `apps/server/config/town-layout.json`; Alder en Tik uit `character-core.json`; de zeven need-regels uit `needs.json`; de zes hulpacties, taken en projecten uit `help-actions.json`.
- **Wereld op schaal en sfeerlicht.** Na 44 × 39 en 80 × 58 is de derde uitbreiding **200 × 145 = 29.000 eenheden²**; bounds en onderlinge afstanden zijn 2,5× groter, dus 6,25× de vorige oppervlakte. Er zijn 17 locaties, 24 waypoints, 41 knopen en 56 paden zonder kruising door een gebouw of ongeoorloofd water. De vijf zones blijven werken met `unlocked`. Elke locatie heeft thematische lichtankers; emissive markers en grondpoelen dragen de sfeer en slechts drie echte point lights volgen de camera. De negen interieurgebouwen (59 props) hebben een buitenfootprint van exact `room_bounds` (10 × 9, 11 × 9 of 8 × 8), met dezelfde deuropening van 2,25 hoog, colliders en trigger. Placeholder-props gebruiken de collidermaten. De TRELLIS-sessie beheert `apps/web/public/assets/trellis/`; ontbreekt een model, dan valt de app stil terug op placeholders.
- **Vrij lopen en meer activiteiten.** Alle zeventien locaties hebben tussen 2 en 14 acties (samen 109 locatieacties) plus 6 globale acties (`help_tik`, `speak_aloud`, `stretch_wings`, `hum_low`, `tidy_pouch`, `watch_sky_briefly`). Alder ziet de hele open kaart met paden en zijn positie en mag met `walk_to` of `roam` naar elke open locatie of elk waypoint lopen; bij aankomst op een waypoint beslist hij opnieuw. Autopilot is alleen terugval als het model faalt.
- **Zeven behoeften en tekorten.** `rest`, `curiosity`, `social`, `expression`, `quiet`, `food` (Voeding) en `stimulation` (Prikkels) met fulfillment-semantiek: 0 = groot tekort, 1 = volledig vervuld. Tekorten worden expliciet in spraakbubbels ("Ik heb honger.", "Ik verveel me.", "Ik mis bezoek."), in de prompt en in het HUD-onderdeel "Wat Alder mist"; alle waarden staan als percentages in de HUD.
- **Zes hulpacties.** Merlijn kan Alder helpen met **eten brengen**, **iets tegen verveling geven**, **een boodschap achterlaten**, **een taakje klaarzetten**, **gezelschap houden** en **helpen bij een project** (atelierproject, 4 stappen). Elke hulp is een echte wereldactie: Alder loopt ernaartoe en doet iets; effecten worden eenmalig toegepast en als gestructureerde herinnering vastgelegd (`help_actions`, `help_effects`, `visitor_tasks`, `memories.meta_json`). Tijdens slaap blijft hulp klaarstaan voor de avond. Zie [docs/API.md](docs/API.md) voor de help-endpoints.
- **3D-wereld.** Low-poly met paden uit de waypoint-graph, lantaarns, dag/nacht-hemel en materiaal-dithering volgens Bayer 4×4 (`onBeforeCompile`, kleurkwantisatie naar 6 niveaus). Alder en Tik zijn procedureel low-poly gemodelleerd en animeren op hun toestand. Spraak van Alder is situationeel per actie (LLM-zin of deterministische `reactions_nl`-terugval), verloopt na 25 seconden en blijft nooit hangen; tekeningen variëren over 22+ motieven en twaalf composities.
- **First person en spel-UI.** De home is een full-viewport game-shell in eerste persoon (ooghoogte 1,72; WASD/pijltjes + Shift of touch-joystick; drag-look; bounds en water/brug-collisie). Gedachten en uitspraken staan boven Alder en in een log met tijd (`HH:MM`) en werelddag. De overlay bevat klok, actievoortgang in procenten, needs in procenten (op 390 px twee kolommen), hulp-sectie met cooldowns, log, mini-kaart en knoppen voor fullscreen (`F`), UI verbergen (`H`), kaart (`M`) en camera (`1/2/3/C`). Rechtsklik of de Menuknop opent de panelen (Gedrag, Stats, Interesses, Tekeningen & creaties, Herinneringen, Overtuigingen, Karakterblad, Feiten) boven de wereld; `E` opent het nabije object. De pagina's `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers` staan in de header en footer van elke niet-world-pagina en tonen elk hun eigen live data; `/map` staat in de footer en `/facts` is de publieke uitlegpagina "How Alder works". Zie ook [docs/HELP-EN-WERELD.md](docs/HELP-EN-WERELD.md) en [docs/AUDIT.md](docs/AUDIT.md) (addendum na golf 4).

## Projectstructuur

```
alders-hollow/
├─ apps/
│  ├─ server/
│  │  ├─ config/                 character-core.json, town-layout.json, needs.json, help-actions.json (leidend)
│  │  ├─ src/sim/                WorldEngine, TimeSystem, NeedsSystem, Pathfinder, CompanionNpc, Autopilot, ArtifactGenerator
│  │  ├─ src/help/               HelpService (hulpacties, cooldowns, validatie)
│  │  ├─ src/brain/              LlmClient, DecisionWorker, PromptBuilder, SleepConsolidator, MemoryManager, CharacterSheetManager, InterestManager
│  │  ├─ src/db/                 schema.sql, Database.ts (better-sqlite3, WAL), migrations/
│  │  ├─ src/api/                app.ts (REST + SSE), wsHub.ts (WebSocket)
│  │  ├─ src/scripts/            piHealth.ts, simulate10Days.ts
│  │  └─ test/                   Vitest-tests voor simulatie, brein, db en API
│  └─ web/
│     └─ src/
│        ├─ app/                 / (world game-shell), /map, /brain, /memories, /wants, /bounties, /admin, /developers; /facts (uitlegpagina "How Alder works")
│        ├─ components/          HomeClient, HelpPanel, WorldPanels, WorldContextMenu, VoiceLog, HUD, ShrineModal, ArtifactViewer, ...
│        ├─ lib/                 API-client, live WebSocket/SSE-hook, worldControls, percent, hud
│        └─ scene/               TownScene, TownWorld, WorldProps, NewProps, AlderMesh, TikMesh, DitherMaterial, CameraController, TrellisAssets
├─ packages/shared/              gedeelde types, Zod-contracten en API-vormen
├─ scripts/                      start/stop/status (Windows), backup/restore, VPS-deployhulp
├─ systemd/                      server-, web- en backuptimer-units + install.sh
├─ deploy/                       Caddyfile.example
├─ docs/                         API.md, DEPLOYMENT.md, AUDIT.md, MODEL-KEUZE.md, UITBREIDING-PLAN.md, trellis-assets.md, HELP-EN-WERELD.md
├─ Dockerfile, docker-compose.yml
└─ .env.example                  alleen voorbeeldwaarden; echte waarden staan lokaal in .env (niet in git)
```

## Vereisten

- **Node.js 22 of hoger** en **pnpm 10** (`npm install -g pnpm@10`).
- **Git**.
- Optioneel: lokaal OpenAI-compatibel model. In productie: **Inkling-2-Mini (GGUF IQ2_XXS)** via **llama.cpp** op de desktop-GPU (RX 7900 XT), bereikbaar op `http://127.0.0.1:11435/v1` via reverse SSH-tunnel (zie [docs/MODEL-KEUZE.md](docs/MODEL-KEUZE.md)).
- Optioneel: Docker + Docker Compose voor containerdeploy.
- Linux/Pi: bouwtools (`python3`, `make`, `g++`) als er geen voorgebouwde `better-sqlite3`-binary voor de architectuur is. Op Windows wordt de prebuilt binary gebruikt.

## Snelstart lokaal (Windows)

```powershell
cd C:\Users\TovieIT\Projects\alders-hollow
pnpm install
Copy-Item .env.example .env    # pas daarna LLM-instellingen aan; zet nooit geheimen in git
pnpm -r build                  # optioneel: start-local.ps1 bouwt ook als dist/.next ontbreken
powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\status-local.ps1
# open http://127.0.0.1:3000
powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1
```

- `start-local.ps1` start de server en de webapp verborgen, wacht tot `/api/v1/health` en de webpagina antwoorden, en schrijft logs en PID-bestanden naar `logs\`. Gebruik `-SkipBuild` om niet te bouwen. `-ServerPort` en `-WebPort` zijn bedoeld voor geïsoleerde tests; de Next.js-API-proxy en de lokale WebSocket-URL zijn op de standaardpoorten 8787 en 3000 gebouwd. Voor een structureel andere API-poort bouw je de webapp met `API_PROXY_TARGET=http://127.0.0.1:<poort>` en pas je de proxy/URL aan.
- `stop-local.ps1` stopt alleen processen die het script zelf heeft gestart (het controleert de command line van het PID-bestand). `-WebOnly` of `-ServerOnly` kan ook.
- Handmatig of in ontwikkeling:
  ```powershell
  pnpm --filter @alders-hollow/server dev   # API op http://127.0.0.1:8787
  pnpm --filter @alders-hollow/web dev      # web op http://127.0.0.1:3000
  ```
  Of productie: `pnpm --filter @alders-hollow/server start` en `pnpm --filter @alders-hollow/web start` (nadat `pnpm -r build` klaar is).
- De webapp proxyt `/api/v1/*` lokaal via Next.js naar poort 8787. De WebSocket gaat lokaal rechtstreeks naar `ws://127.0.0.1:8787/ws/world`; achter Caddy lopen REST, SSE en WebSocket allemaal via dezelfde origin.

## Configuratie (`.env`)

Kopieer `.env.example` naar `.env` in de projectroot. `.env` staat in `.gitignore`; zet daar **alleen lokaal** echte sleutels of wachtwoorden in. De frontend krijgt nooit een LLM-sleutel of het model-endpoint te zien: alleen de server praat met het endpoint.

Belangrijkste instellingen:

| Variabele | Betekenis | Standaard |
|---|---|---|
| `PORT`, `HOST` | Fastify-luisteradres | `8787`, `127.0.0.1` |
| `WEB_ORIGIN` | Toegestane browser-origin(s), komma-gescheiden; zet in productie op je publieke URL | `http://localhost:3000` |
| `DATA_DIR`, `DB_PATH` | Datamap en SQLite-bestand | `./data`, `./data/alders-hollow.db` |
| `LLM_ENABLED` | LLM-calls aan/uit; `false` = altijd deterministische fallback | `true` |
| `LLM_SMALL_BASE_URL`, `LLM_SMALL_MODEL` | Dagelijkse beslissingen (OpenAI-compatibel). Productie: desktop-GPU via tunnel; code-fallback: Pi `http://aipi:11434/v1` | productie `http://127.0.0.1:11435/v1` + `inkling-2-mini-sq-10` |
| `LLM_SMALL_API_KEY`, `LLM_SMALL_TIMEOUT_MS` | Optionele sleutel en timeout (productie 60 s voor gedeelde GPU) | leeg, `35000` |
| `LLM_BIG_BASE_URL`, `LLM_BIG_MODEL`, `LLM_BIG_TIMEOUT_MS` | Slaapconsolidatie; leeg valt terug op small (productie: erft Inkling) | leeg, `90000` |
| `LLM_CREATIVE_BASE_URL`, `LLM_CREATIVE_MODEL`, `LLM_CREATIVE_API_KEY`, `LLM_CREATIVE_TIMEOUT_MS` | Optionele creatieve tier voor tekeningen, muziek, code en expressieve keuzes; leeg erft van big/small. Fallback: creative → big → small → autopilot | leeg, `45000` |
| `LLM_JSON_MODE` | Stuurt `response_format: {"type":"json_object"}` mee naar OpenAI-compatibele endpoints | `true` |
| `LLM_REASONING_EFFORT` | Optionele `reasoning_effort` mee naar het endpoint; `none` zet het denkblok van Inkling uit (0 redeneertokens). Leeg = niet meesturen | leeg (productie: `none`) |
| `MIN_DECISION_INTERVAL_MS` | Minimale tijd tussen routinebeslissingen; Shrine gaat voor | `35000` |
| `LLM_FAILURE_THRESHOLD`, `LLM_CIRCUIT_COOLDOWN_MS` | Circuit breaker na opeenvolgende verbindingsfouten | `3`, `300000` |
| `BACKUP_DIR`, `BACKUP_RETENTION_DAYS` | Backuplocatie en retentie | `./backups`, `14` |
| `TICK_MS` | Simulatietick | `1000` |

### Lokaal model op de desktop-GPU (llama.cpp + tunnel)

Het productiemodel draait op de desktop-GPU (AMD Radeon RX 7900 XT, 20 GB) als **Inkling-2-Mini, GGUF IQ2_XXS** via **llama.cpp** (mainline build b13369, ROCm/HIP) op `127.0.0.1:8080`, alias `inkling-2-mini-sq-10`. Het model (8,49 GB) staat op `D:\inkling-llama\models\Inkling-2-Mini-UD-IQ2_XXS.gguf`, de engine op `D:\inkling-llama\engine\llama-b13369`. De VPS bereikt het endpoint via een reverse SSH-tunnel op `127.0.0.1:11435`. De server gebruikt `POST /chat/completions` (OpenAI-compatibel). Volledige onderbouwing, meetcijfers per variant, waarom Qwen4-35B-A3B en Strata zijn afgewezen en het opruimbeleid staan in [docs/MODEL-KEUZE.md](docs/MODEL-KEUZE.md).

- **Denken uit en compacte JSON:** `D:\inkling-llama\templates\inkling-json.jinja` opent het antwoordblok direct en vraagt om één compact JSON-object op één regel. Daarnaast blokkeert de server met `--logit-bias` de denk-token (200008) en 25 tokens met een nieuwe regel. Resultaat: 0 denktokens, 0 nieuwe regels in het antwoord en geldige JSON binnen 300–350 tokens.
- **VPS-`.env`:** `LLM_ENABLED=true`, `LLM_SMALL_BASE_URL=http://127.0.0.1:11435/v1`, `LLM_SMALL_MODEL=inkling-2-mini-sq-10`, `LLM_SMALL_API_KEY=`, `LLM_SMALL_TIMEOUT_MS=60000`, `LLM_MAX_TOKENS=350`, `LLM_TEMPERATURE=0.8`, `LLM_REASONING_EFFORT=none`; `LLM_BIG_*` en `LLM_CREATIVE_*` blijven leeg en erven hetzelfde model.
- **Start, stop en autostart (desktop):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1                  # start en wacht op /health
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1 -Stop            # stopt llama-server
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1 -InstallAutostart # al gedaan: AldersHollowModel.vbs
  ```
- **Tunnel:** `scripts\desktop-tunnel.ps1` (watchdog; herstart ssh bij wegvallen) met Startup-launcher `AldersHollowTunnel.vbs`.
- **TRELLIS.2 en item-forge worker:** ComfyUI (`127.0.0.1:8188`) en de worker (`D:\trellis2\venv\Scripts\python.exe scripts\trellis\item-forge-worker.py --poll 5`) starten automatisch bij aanmelding via `scripts\trellis\install-item-forge-autostart.ps1` (Startup-launchers `TrellisComfyUI.vbs` en `AldersHollowItemForge.vbs`). De worker-cmd heeft een watchdog en logt naar `%LOCALAPPDATA%\AldersHollow\item-forge-worker.log`. De game-watcher (`D:\trellis2\tools\game_watcher.py`) stopt ComfyUI als een game start en laat llama-server staan.
- **VRAM naast TRELLIS.2:** het geladen model gebruikt ~10,3 GB van de 20,5 GB kaart (proces ~8,8 GB). Tijdens de eerste TRELLIS-job was het adaptergebruik 15,55–16,07 GB tijdens het SDXL-laden, 17,36 GB tijdens de SDXL-generatie en 19,32–19,46 GB tijdens de TRELLIS-3D-fase (llama-server 8,79 GB, ComfyUI 5,28–9,52 GB) → ±1,0 GB vrij; Alder antwoordde tijdens de 3D-fase in 5,2 s. De 3D-job was bij afronden nog bezig. Meetcijfers en alternatieven (IQ1_S voor meer marge) staan in [docs/MODEL-KEUZE.md](docs/MODEL-KEUZE.md). Bij een zware TRELLIS.2-run kan Alder tijdelijk uit met `scripts\start-alder-model.ps1 -Stop`.
- **Testen:**
  ```bash
  curl -sS http://127.0.0.1:8080/health            # op de desktop: {"status":"ok"}
  curl -sS http://127.0.0.1:8080/v1/models         # id: inkling-2-mini-sq-10
  ssh tovie.it.com 'curl -sS http://127.0.0.1:11435/v1/models'   # via de tunnel
  ```
- **Schijf:** engine, model en templates staan op D: (`D:\inkling-llama`), niet op C:. De SQ-10-gewichten (10,47 GB) en Strata-presets zijn verwijderd; de Strata Terminal-app staat nog klein op C: en wordt niet meer gebruikt.

> De Pi (`aipi`, Ollama) is offline en is niet langer de standaard voor Alder. De oude Pi-discovery (`scripts/pi-discovery.py`) staat alleen nog voor archief in de repo; geheimen horen nooit in git. NIM kan optioneel als externe terugval voor `LLM_CREATIVE_*` worden ingesteld, maar de voorkeur is het lokale model op de desktop-GPU.

## Scripts en commando's

| Commando | Wat het doet |
|---|---|
| `pnpm -r build` | Bouwt shared, server (tsup) en web (Next.js) |
| `pnpm test` / `pnpm -r test` | Draait alle Vitest-tests |
| `pnpm -r typecheck` | TypeScript strict check voor alle packages |
| `pnpm simulate:10d` | Versnelde simulatie van 10 in-world dagen (klok 12× versneld, LLM uit, fallback/autopilot) en samenvatting |
| `pnpm pi:health` | Echte healthcheck + latency naar het geconfigureerde LLM-endpoint |
| `scripts/start-alder-model.ps1` | Start Inkling-2-Mini via llama.cpp op poort 8080 en wacht op `/health`; `-Stop` stopt het model, `-InstallAutostart`/`-RemoveAutostart` beheert de Startup-launcher |
| `scripts/trellis/start-item-forge-worker.cmd` | Watchdog voor de TRELLIS-item-forge worker (`--poll 5`; log in `%LOCALAPPDATA%\AldersHollow\item-forge-worker.log`) |
| `scripts/trellis/install-item-forge-autostart.ps1` | Zet (of verwijdert met `-Remove`) de Startup-launchers voor de item-forge worker en ComfyUI |
| `scripts/desktop-tunnel.ps1` | Houdt de reverse SSH-tunnel VPS `127.0.0.1:11435` → desktop `127.0.0.1:8080` open (watchdog) |
| `scripts/desktop-model-hygiene.ps1` | Toont (of ruimt met `-Apply` op) oude Qwen4/Strata-resten op D: en bewaakt dat modellen niet op C: staan; het actieve model staat in `D:\inkling-llama` |
| `scripts/start-local.ps1`, `stop-local.ps1`, `status-local.ps1` | Lokaal starten/stoppen/status op Windows (PID's + logs in `logs\`) |
| `node scripts/backup-sqlite.mjs` | Online SQLite-backup + `integrity_check` + retentie |
| `node scripts/restore-sqlite.mjs <backup> --yes` | Veilig herstellen (stop eerst de server; huidige DB wordt apart bewaard) |
| `sudo ./systemd/install.sh` | Linux/Pi: bouwt en installeert server-, web- en backuptimer-services |
| `scripts/deploy-vps.sh` | Dry-run VPS-deployhulp; `--apply` synchroniseert en installeert via SSH (Caddy blijft handmatig) |
| `docker compose up -d --build` | Containerdeploy van server + web met volumes voor data en backups |

## API in het kort

Alle REST-antwoorden hebben de vorm `{ "v": 1, "at": "<ISO>", ... }`. Schrijfacties zijn `POST /api/v1/shrine/offerings` en `POST /api/v1/help/actions`; de rest is read-only.

| Methode | Pad | Inhoud |
|---|---|---|
| GET | `/api/v1/health` | Health/readiness (geen 503) |
| GET | `/api/v1/now` (alias `/api/v1/state`) | Wat Alder nu doet, denkt, voelt, zijn zeven needs (`need_meta`, `missing`), hulpacties, wereldtijd (`world.day`, `world.minute`, `world.clock`, 3× tempo), positie en Tik (cache 15 s) |
| GET | `/api/v1/feed?limit=20` | Laatste acties met tekst, reden, bron en wereldtijd |
| GET | `/api/v1/mind` | Gedachten, kompas, overtuigingen, Waiting Room, interesses, causale leerregels, recente briefjes |
| GET | `/api/v1/memories` | Langetermijngeheugen (max 50 actief) en overtuigingen (cache 300 s) |
| GET | `/api/v1/who` | Naam, soort, gelockt karakterblad en self-added regels |
| GET | `/api/v1/facts` | LLM-calls/tokens vandaag, bronverdeling 24 u, zero-LLM-aandeel, geleefde dagen, LLM-status |
| GET | `/api/v1/artifacts` / `/:id` | Tekeningen, code, muziekpatches, dagboek en kompas |
| GET/POST | `/api/v1/shrine/offerings` | Briefjes lezen of achterlaten (Zod-validatie, rate limit 5/min + 20/dag per IP) |
| GET | `/api/v1/help/actions` | Beschikbare hulpacties, effecten, cooldowns, taken, projectvoortgang, wachtrij en tekorten |
| POST | `/api/v1/help/actions` | Hulpactie klaarzetten (`kind`, `payload`, `idempotency_key`) — 201 nieuw, 200 idempotent, 409 bij cooldown/volle wachtrij |
| GET | `/api/v1/help/actions/:id` | Status, toegepaste effecten en gekoppelde bezoekerstaak van één hulpactie |
| WS | `/ws/world` | Live state + events (`hello`, `state`, `action_completed`, `artifact`, ...) |
| SSE | `/api/v1/stream` | Zelfde events als WebSocket, met `text/event-stream` |

Volledige specificatie, voorbeelden en foutcodes: [docs/API.md](docs/API.md).

## Tests en kwaliteit

```powershell
pnpm -r typecheck
pnpm test
pnpm -r build
pnpm simulate:10d
```

De testsuite dekt onder meer: tijd en dag/nacht-overgang, wereldklok (3× tempo, 8 echte uren per werelddag) en tijdzone-conversie (winter/zomertijd), zeven needs met fulfillment-semantiek, tekorten en mood/energy, Dijkstra-pathfinding over locaties én waypoints, waypointgraph (200 × 145, 2,5× afstand, 17 locaties met 2–14 acties, 24 waypoints, 5 zones, 56 paden zonder gebouw- of ongeoorloofde waterkruising), zonebewust zoeken en vrijgeven, vrij lopen (`roam`/`walk_to`, weigeringen, positie/bereikbare knopen), klok- en slaapvenster-regressies (slaap 09:00–16:00, wakker 16:00–09:00 wereldtijd), FTS5-retrieval en `lookup` (max 4+5 samenvattingen, `expand`, twee ronden, fallback), Tik flip/help, autopilot met spraak en motiefvariatie, hulpacties en API (idempotentie, cooldown, queue vol, 400/409/429, engine-uitvoering en herinnering), tekeningvariatie, spraak-TTL, engine-persistentie, Zod-validatie en repair-retry, single-concurrency en prioriteit van de DecisionWorker, time-out/fallback, LLM-tiers en fallback (`llmTiers.test.ts`), geheugen-evictie op 50, de 6/30-karakterregels, interesses, slaapconsolidatie, SQLite WAL en migraties, de API/WS/SSE-routes en de webcamera/first person, scene, wereldbesturing, percentages/HUD en TRELLIS-manifest/placeholder-terugval (`percent.test.ts`, `hud.test.ts`, `trellisManifest.test.ts`, `camera.test.ts`, `worldControls.test.ts`, `scene.test.ts`).

## Backups en herstel

De database draait in SQLite WAL-modus (`data/alders-hollow.db`). Maak een online backup zonder de server te stoppen:

```powershell
node scripts\backup-sqlite.mjs
# -> backups\alders-hollow-YYYYMMDD-HHmmss.db, daarna PRAGMA integrity_check
```

Het script gebruikt de online backup-API van `better-sqlite3`, controleert de kopie met `PRAGMA integrity_check` en verwijdert daarna backups ouder dan `BACKUP_RETENTION_DAYS` (standaard 14). Opties: `--db`, `--out`, `--retention-days`, `--no-prune`.

Herstellen (altijd eerst de server stoppen):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1 -ServerOnly
node scripts\restore-sqlite.mjs backups\alders-hollow-20261217-041500.db --yes
powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1
```

Zonder `--yes` weigert het restore-script een bestaande database te overschrijven. Met `--yes` wordt de huidige database bewaard als `*.before-restore-*.bak`, daarna wordt de backup gevalideerd en teruggezet. Op de Pi draait `alders-hollow-backup.timer` dagelijks om 04:15 (met jitter). Zie [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) voor systemd, Docker en VPS/Caddy.

## 24/7-productie

### Actueel live op de VPS

- **URL:** <https://alder.tovie.it.com> (HTTPS via bestaande Caddy met Let's Encrypt-certificaat; server `127.0.0.1:8787`, web `127.0.0.1:3030`).
- **Host:** `tovieserver` (`ssh tovie.it.com`), gebruiker `tovieit`; app-map `/home/tovieit/sites/alders-hollow`; `.env` daar met mode `600`.
- **Services (user-systemd, `Linger=yes`):** `alders-hollow-server.service`, `alders-hollow-web.service`, `alders-hollow-backup.timer` (dagelijks 04:15). Actieve Caddy-config: `/home/tovieit/apps/caddy/Caddyfile`; herladen met `caddy reload --config /home/tovieit/apps/caddy/Caddyfile --adapter caddyfile --address 127.0.0.1:2019`.
- **Beheren:** `ssh tovie.it.com`, daarna met `XDG_RUNTIME_DIR=/run/user/$(id -u)` en `DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus`: `systemctl --user status alders-hollow-server alders-hollow-web alders-hollow-backup.timer` en `systemctl --user restart alders-hollow-server alders-hollow-web`. Logs: `logs/server.log` en `logs/web.log` in de app-map.
- **Domein:** `alder.tovie.it.com` wijst via DNS naar `185.228.82.238`. De actieve Caddyfile heeft een siteblok voor `alder.tovie.it.com` en `WEB_ORIGIN=https://alder.tovie.it.com`. De oude nip.io-naam (`alders-hollow.185.228.82.238.nip.io`) stuurt met een 301 door naar het nieuwe domein. `alder.socialrejects.xyz` is vervallen.
- **Caddy-SSE:** `/api/*` gebruikt `flush_interval -1` en `/api/v1/stream` is uitgezonderd van `encode`; daardoor blijven SSE-events ook bij gecomprimeerde requests direct binnenkomen.
- **Volledige stappen en alternatieven:** zie [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Raspberry Pi / Linux met systemd

- **Raspberry Pi / Linux met systemd:** kopieer de repo en draai `sudo ./systemd/install.sh`. Het script bouwt en installeert de services en maakt `/etc/alders-hollow/alders-hollow.env` aan vanuit `.env.example` (of vanuit een lokaal `.env`). Pas daarna `/etc/alders-hollow/alders-hollow.env` aan en herstart de services. Server, web en dagelijkse backup krijgen `Restart=always` / een timer en starten automatisch na herstart. Zet Caddy ervoor met [deploy/Caddyfile.example](deploy/Caddyfile.example).
- **Docker Compose:** `cp .env.example .env`, `docker compose up -d --build`. Alleen `127.0.0.1`-poorten worden gepubliceerd; gebruik Caddy voor HTTPS.
- **Bestaande VPS/Caddy:** de huidige livegang gebruikt user-systemd en de actieve Caddy-config `/home/tovieit/apps/caddy/Caddyfile` (zie hierboven). `scripts/deploy-vps.sh` (standaard dry-run) is een alternatief voor een host met vrije poort 3000 en system-systemd; volg de handmatige stappen in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Caddy routeert `/api/*` en `/ws/*` naar de server en de rest naar de webapp.

## Beveiliging

- Geen sleutels, wachtwoorden of echte `.env`-bestanden in git; alleen `.env.example`. De frontend bevat geen LLM-configuratie.
- De browser praat nooit direct met het LLM-endpoint (desktop of Pi); alleen de server doet dat.
- Standaard binden server en web aan `127.0.0.1`; publiceer ze alleen via een reverse proxy met HTTPS.
- `POST /api/v1/shrine/offerings` valideert strikt met Zod, beperkt de bodygrootte tot 32 kB en rate-limit per IP (5 per minuut, 20 per dag). `POST /api/v1/help/actions` heeft eigen Zod-validatie per soort, idempotency keys, cooldowns (30–120 s), een wachtrijlimiet van 5 en rate limit per IP (30 per minuut, 300 per dag); de effecten worden eenmalig toegepast.
- CORS en WebSocket `/ws/world` accepteren alleen browser-origins uit `WEB_ORIGIN` (plus lokale localhost-origins); een vreemde Origin krijgt bij WebSocket `403`. Niet-browserclients zonder Origin (curl, SSE) blijven werken.
- WebSocket `/ws/world` accepteert frames tot 64 kB (`maxPayload`) en maximaal 500 gelijktijdige clients; SSE `/api/v1/stream` accepteert maximaal 500 gelijktijdige streams (daarboven `503 TOO_MANY_STREAMS` met `Retry-After: 5`).
- `.env`, `.swarm`, `data`, `backups` en `BLUEPRINT.md` worden niet meegenomen in Docker-builds of VPS-deploys; `.env` staat in `.gitignore`.
- Artefacten worden veilig gerenderd: tekeningen als React-SVG, code in een sandboxed iframe zonder same-origin-rechten, onbekende inhoud als tekst.
- Bewaar `.env` op de server met beperkte rechten (`chmod 600`); de VPS gebruikt daarvoor `/home/tovieit/sites/alders-hollow/.env`, systemd `/etc/alders-hollow/alders-hollow.env` met mode `0640`.
- `pnpm audit --prod` na de PostCSS-override (`8.5.35`): nog één hoge advisory voor `zod@3.25.76` (gepatcheerd in `>=4.6.6`). De upgrade naar Zod 4 is niet gedaan vanwege breaking changes; de impact is beperkt door de 32 kB bodylimit en kleine schema's.

## Credits

Gebouwd door **GekkeTovie** (Merlijn). Inspiratie: Pino's World van @3eyes.iii. Alder, Tik en Alder's Hollow zijn eigen personages en een eigen wereld.
