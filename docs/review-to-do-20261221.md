# Review Alder's Hollow — 21 december 2026

Audit tegen de bijbel (`BLUEPRINT.md`, 33 secties), Pino's World-blueprint (`.swarm/tmp/sources/blueprint-pinos-world.md`), de eerdere audit- en to-do-docs in `docs/` en de live site. Deze ronde is alleen lezen en meten: er is geen app-code gewijzigd. Meetvenster: 20 december 2026 23:07 UTC – 21 december 2026 00:30 UTC. Alle tijden hieronder zijn UTC tenzij anders vermeld.

Bewijs bij deze ronde:

- `docs/evidence/review-20261221/audit-live.mjs` + `report.json` + `audit-run.log` — 8 pagina's × 1440×900 en 390×844, met metingen van overloop, koppen, touchdoelen, animaties, console, netwerk en reduced-motion.
- `docs/evidence/review-20261221/probe.mjs` + `probe.json` — gerichte meting van /brain-layout en de wereld-HUD.
- `docs/evidence/review-20261221/rigged-live.mjs` + `rigged-live.json` — rigged Alder in de draaiende wereld (follow-modus, frames en live data).
- `docs/screenshots/review-20261221/` — 16 paginascreenshots (8 × desktop/mobiel), `brain-desktop-fullpage.png` en de `rigged-*.png`-frames.

---

## 1. Stand: main en live

| Punt | Meting |
|---|---|
| `main` | `3b46201` (20 dec 23:29 CET, docs/evidence-commit). Code-commit `6b72dc0` (23:10 CET). Geen git-remote geconfigureerd. |
| Live | `https://alder.tovie.it.com`, gedeployed vanaf `6b72dc0` om 23:10–23:13 CET. Beide user-services actief sinds 23:13:55 CET. |
| Code main = live | Alle getrackte bron-, config- en rootbestanden (apps, packages, lockfile, bijbel, README) zijn byte-gelijk na regeleinden: **0 verschillen**. Live `public/assets/trellis`: 59 GLB's en 59 manifestentries, gelijk aan de repo. |
| Enige afwijking | De docs/evidence van `3b46201` (23:29) staan niet op de VPS; live draait wat code betreft gelijk aan `6b72dc0` en mist alleen die documentbestanden. |
| Werkmap main | Vies door eerdere sessies: `apps/server/config/town-layout.json` (alleen witruimte/regeleinden; `git diff` is leeg), `docs/evidence/alder-nacht-20261220/trace.jsonl` (+956 regels) en `docs/evidence/alder-nacht-20261220/livecheck-golf2c.txt` (untracked). Geen app-code. Deze audit voegde alleen `docs/review-to-do-20261221.md`, `docs/evidence/review-20261221/` en `docs/screenshots/review-20261221/` toe. |
| Live health | `{ok:true, ready:true, world_day:13}`. `/` `/brain` `/memories` `/wants` `/bounties` `/developers` `/map` `/admin` = 200; `/facts` = 307 → `/`. Elke pagina heeft nu een eigen browsertitel. |

## 2. Checks (lokaal, op `main`)

`pnpm` stond niet in het shell-pad; elke check is gedraaid met `npx pnpm@10.34.10`.

| Check | Uitkomst |
|---|---|
| `pnpm -r typecheck` | **exit 0** |
| `pnpm -r build` | **exit 0** (shared, server, web) |
| `pnpm -r test` — shared | **7 bestanden / 47 tests groen** |
| `pnpm -r test` — web | **24 bestanden / 181 tests groen** |
| `pnpm -r test` — server | Alle **63 bestanden / 426 tests slagen**, maar de run eindigt met **exit 1**: eerst door één Vitest-workerfout `Timeout calling "onTaskUpdate"` tijdens `tenDays.test.ts` (171 s); bij een tweede run onder belasting **60/63 bestanden** met 3 time-outs van 30 s (`freeRoamV2`, `sim.engine` slaaptest, `v21FreeMovement`) en 5 workerfouten; `tenDays` duurde toen 262 s. |
| Herhaling van de 3 time-out-tests los | **3/3 groen in 42 s** (`freeRoamV2.test.ts`, `sim.engine.test.ts`, `v21FreeMovement.test.ts`, `--maxWorkers=2`). |

Conclusie: de losse tests zijn groen, maar `pnpm -r test` is onder parallelle/zware belasting niet betrouwbaar exit 0. Dat staat als P0-2 hieronder.

## 3. Browserronde (live)

16 paginaweergaven (8 pagina's × 1440×900 en 390×844):

- **0 consolefouten, 0 paginafouten, 0 mislukte requests.**
- **0 horizontale overloop**: `scrollWidth == clientWidth` op alle 16 weergaven.
- **Geen afgekapte koppen**: de enige melding was de visueel verborgen 1×1-`h1` van de wereldpagina (screenreader-titel, geen zichtbaar probleem).
- **Reduced motion**: op `/brain`, `/wants`, `/bounties`, `/map` en `/admin` staan 0 animaties te draaien bij `prefers-reduced-motion` (op `/brain` blijven 840 CSS-animaties bestaan maar geen enkele loopt).
- **Animaties aanwezig** (voorbeeld): `/brain` 15 lopend van 863 (ademhaling, scanlijn, pulse, flow, rise, bar), `/wants` ring/reveal, `/bounties` ring-in, `/map` leader-line/ink, `/developers` request-pijlen, `/admin` oscilloscoop, wereld 4 van 5.
- **Mobiele touchdoelen**: 7 knoppen op de wereld zijn 40×40 px (Open map, satchel, fullscreen, Hide UI, camera, zoom in/out); op Developers mobiel zijn `/admin` (44×19) en `/map` (34×20) te klein. Alle andere pagina's halen ≥44 px.
- **Wereld-Log** (desktop en mobiel): toont ruwe actie-IDs als `interact_with_prop`, `enter_building`, `exit_building`, `idle_micro`, `inspect_inventory`, `sell_item` naast leesbare regels.
- **Wereld-HUD**: `Tempo: Attentive · 49/5 actions this hour` (en 50/5 eerder), terwijl `rest_due: true` en het brein steeds "tempo budget is spent" te horen krijgt.
- **/brain-layout**: de hele pagina heeft geen zijmarge. Op 1440 begint de `h1` op `x=0` en eindigt de rechterkaart op `x=1440` (tegen de rand); op 390 staat alles op `x=0`. Andere pagina's hebben wel een gutter. Ook staat "LIVE WEBSOCKET" naast "Waiting for live signal".
- **Wat goed staat**: Memories, Wants, Bounties, Developers, Map en Admin zijn volwaardig, met eigen hero, duidelijke lege/gevulde staten, kloppende data en zonder overloop. De Brain-tekening leest als een anatomische plaat (hemisferen, gyri, cerebellum, kern, scanlijn, vaste labels). De bijbelpagina's zien er afgewerkt uit.

## 4. Bijbel en Pino's World: wat er staat en wat er moet zijn

| Onderdeel | Bijbel / Pino | Live gemeten | Status |
|---|---|---|---|
| Wereld, locaties, paden | 17 locaties, 24 waypoints, 41 knopen, 56 paden, 5 zones, 8 interieurs | `/api/v1/world/layout`: 17 locaties, 24 waypoints, 8 interieurs, 5 zones, 59 manifestentries, 1 brug | Klopt |
| First person, HUD, weer | First person, spel-UI, weer, dag/nacht | Aanwezig; scene toont regen, mist, lantaarns, dag/nacht; HUD links, Log rechts | Aanwezig, met de gaten uit P0/P1 |
| Pagina's | `/brain`, `/memories`, `/wants`, `/bounties`, `/admin`, `/developers`, `/map`; `/facts` → `/` | Alle 200; titles per pagina; `/facts` 307 | Klopt |
| Brain MRI | Anatomische linedrawing + vaste graaf van 12 labels | Anatomische plaat met herkenbare tekening; API nu 7 actieve knopen / 7 edges / ring 5, labels vast | Inhoud klopt; layout-gutter ontbreekt (P1) |
| Geheugen | 5 partities, max 50, recall-dagboek | MRI: episodic 9/15, social 10/10, creation 0/10, discovery 6/10, maker 0/5 (som 28 actief) | Klopt |
| Wants / Bounty Board | Eén bron (`/api/v1/bounty-board`), maker-contract 5/2 | 2 kaarten, 2 requests, meta 5/2 (`pending_count:1, open_slots:1, can_submit:true`) | Klopt |
| Bounties | Seed met 3 voorbeeldvragen | 3 bounties, alle 3 `is_example:true` | Klopt |
| Developers / Admin | 36 HTTP-routes + SSE/WS, 25 events; admin-bronnen | Developers-pagina 37 endpoints/25 events; Admin toont "17 of 17 endpoints" | Pagina klopt; docs noemen nog 13 bronnen (P1) |
| Rigged Alder | 14 botten, 16 clips, geen root motion | Zie sectie 5 | Werkt; camera/leesbaarheid en animatiewensen open |
| Assets | Bijbel §2/§20/§31/§32: 42 GLB's, 42 previews, smidse ontbreekt (`live_in_manifest: false`) | **59 GLB's, 59 previews, 59 manifestentries; `building_smithy.glb` bestaat (7112 tris, live HTTP 200); `live_in_manifest: true`** | **Bijbel is verouderd (P1)** |
| Autonoom brein | Event-driven LLM kiest 1–3 acties; fallback alleen als vangnet | **LLM onbereikbaar**: circuit open, laatste succes `null`, 24 u: small_model 152, queued 690, autopilot 480, fallback 309; fallback vandaag 18 | **P0: nu geen autonoom brein** |
| Pino-gelijkheid | Interesses → hobby → mastery (publiceren), externe bruggen optioneel | Interesses/beliefs/compass/causaal model aanwezig; publiceren naar buiten en externe bruggen bewust niet gedaan (optioneel). `run_floppy` zonder floppy/Mandelbrot-output, `use_payphone` zonder inhoud, locatiebeschrijvingen uit config niet aan bezoeker getoond | Deels (P1/P2) |
| Zones | 4 afgesloten zones gaan open via interesse-hobby + momentum | 4 zones staan in layout maar zijn niet aan interesses/ontgrendelregel gekoppeld | Open sinds 18 dec (P1) |

## 5. Bewijs van de rigged Alder-GLB

**Asset (`apps/web/public/assets/alder/alder_rigged.glb`, gelijk aan live):**

- 360.452 bytes, geldige binaire glTF 2.0; 1 mesh, 1 skin, **14 joints**: `root, hips, chest, head, hat, beak_lower, wing_L, wing_R, satchel, tail, leg_L, foot_L, leg_R, foot_R`.
- **16 clips**, elk 42 channels: `call, hop, idle, lean, look_around, market, offer, play, read, sit, sleep, stir, think, walk, wave, write`. Duur 0,83–3,17 s.
- **Geen root motion**: `root`-translation is 0 in alle 16 clips. `hips` beweegt alleen verticaal (hop 0,30 m, walk 0,05 m, sit 0,01 m), zoals de bijbel voorschrijft.
- `apps/web/test/alderGlb.test.ts` (6 tests, groen in de web-suite) controleert lading, botten, clips, mapping, foutterugval en opruimen.

**In de draaiende game (live, 21 dec 00:03–00:24 UTC):**

- `/assets/alder/alder_rigged.glb` laadt op `/` met **HTTP 200** (360.452 bytes, ±99 KB gecomprimeerd, 423–650 ms), zonder consolefout; canvas aanwezig.
- `rigged-live-2.png`: Alder is in follow-modus van achteren te zien terwijl hij naar The Old Terminal loopt (puntmuts, monocle, schouderbandje, stappose). `rigged-firstperson.png` en `world-mobile.png`: Alder dichtbij in de wereld.
- **Wat niet werkt / eerlijk open:**
  - **Follow Alder volgt niet naar binnen.** `rigged-live-3.png` en `rigged-live-4.png`: de HUD zegt dat Alder binnen in The Old Terminal een slok uit de mok neemt (`interior.building_id: terminal`), maar de volgcamera blijft buiten op het gebouw staan en Alder is niet in beeld.
  - **Alder is 's nachts een bijna zwart silhouet**: alleen puntmutsvorm en de gloeiende monocle lezen; veren en kledingdetail vallen weg tegen de donkere scène (`rigged-live-4.png`, `rigged-follow-3.png`).
  - Niet live gecontroleerd: elke clip afzonderlijk (wel `walk` in beeld); of de pose bij prop-interacties klopt (objectafhankelijke pose, zitpositie en slaapovergang staan in `docs/ALDER-MODEL.md` §5 als niet gebouwd).

---

## 6. Prioriteiten-to-do voor twee sessies

Twee sessies, elk maximaal 4 subagents tegelijk (golven). Elke regel noemt pagina/onderdeel, wat er nu staat, wat er moet staan, soort werk, zwaarte (S/M/L), sessie met subagent en bewijs.

### P0 — direct, blokkeert de kern

| ID | Onderdeel | Nu | Moet zijn | Soort | Zwaarte | Sessie | Bewijs |
|---|---|---|---|---|---|---|---|
| P0-1 | Live brein (LLM-tunnel + desktop-stack) | VPS `127.0.0.1:11435` geeft geen antwoord; desktop `11435`, `8080`, `8081` alle drie `000`. `/api/v1/facts`: `circuit_open:true`, `last_success_at:null`, `fallbacks_today:18`; 24 u: small_model 152 vs fallback 309 + autopilot 480; `server.err.log` vult met `network_error` / `circuit_open`. Alder kiest niet zelf; alles is fallback/autopilot. | llama-server, proxy en tunnel/watcher draaien weer; health-check bewijst `small_model`-beslissingen; oorzaak (watcher/tunnel) vastleggen zodat dit niet elke nacht terugkomt. | Functioneel / infra (buiten repo) | S (start) + M (oorzaak) | Sessie B, golf 1 — **B1** | `server.err.log`, `/api/v1/facts`, poortprobe 11435/8080/8081, `rigged-firstperson.png` (Log vol autopilot/fallback) |
| P0-2 | Testsuite stabiel groen | `pnpm -r test` eindigt op exit 1: run 1 alle 63/426 server-tests groen + 1 Vitest-workerfout (`onTaskUpdate`, `tenDays` 171 s); run 2 onder belasting 3 time-outs van 30 s + 5 workerfouten (`tenDays` 262 s). Losse herrun van de 3 tests: 3/3 groen in 42 s. | `pnpm -r test` is altijd exit 0, zonder unhandled workerfouten; trage tests en Vitest-timeouts/concurrency afstemmen zonder asserts te verzwakken. | Functioneel / testinfra | M | Sessie B, golf 1 — **B4** | `/tmp/alder-review-checks.log`, `/tmp/alder-server-tests2.log`, losse herrun 3/3 |

### P1 — zichtbaar en inhoudelijk belangrijk

| ID | Onderdeel | Nu | Moet zijn | Soort | Zwaarte | Sessie | Bewijs |
|---|---|---|---|---|---|---|---|
| P1-1 | Wereld — Log | Ruwe actie-IDs in de Log: `interact_with_prop`, `enter_building`, `exit_building`, `idle_micro`, `inspect_inventory`, `sell_item`. | Leesbare labels (uit `actionLabels`/`actionLabel`) in de Log; geen ruwe IDs voor bezoekers. | Visueel / copy (data) | S | Sessie A, golf 1 — **A3** | `report.json` (`rawSnakeCase`), `rigged-firstperson.png`, `rigged-live-4.png` |
| P1-2 | Wereld — tempo/HUD | `Tempo: Attentive · 49/5 actions this hour` (soms 50/5) en `rest_due:true` terwijl Alder ~50 acties/uur doet; het brein krijgt steeds "tempo budget is spent". | Kloppende teller en een echte rustrem (of een begrijpelijke HUD zonder onmogelijke 49/5); tempo-budget en pauzes moeten elkaar niet tegenspreken. | Functioneel / data + UI | M | Sessie A, golf 1 — **A3** | `/api/v1/now` (`tempo`), `probe.json` (`tempoText`), `rigged-live-4.png` |
| P1-3 | Wereld — camera en Alder | Follow Alder blijft buiten als Alder binnen is (HUD: binnen in Terminal, camera toont gevel, Alder onzichtbaar). 's Nachts is de rigged Alder bijna zwart. | Volgcamera gaat mee naar binnen of schakelt daar over naar de kamer; Alder blijft in nachtlicht leesbaar (rim/fill/emissive op veren en hoed). | Visueel / animatie / functioneel | M | Sessie A, golf 1 — **A1** | `rigged-live-3.png`, `rigged-live-4.png`, `rigged-live.json` (interior terminal) |
| P1-4 | `/brain` — layout | Geen zijmarge: `h1`, tekst en kaarten beginnen op `x=0` op 1440 én 390; rechterkaart eindigt op `x=1440` tegen de rand. "LIVE WEBSOCKET" staat naast "Waiting for live signal". | Zelfde pagina-container/gutter als de andere pagina's (mobiel en desktop); nette rechterkolom met marge; één consistente live-status. | Visueel ontwerp | S | Sessie B, golf 1 — **B2** | `probe.json` (`brain.nearRightEdge`, `h1 left:0`), `brain-desktop.png`, `brain-mobile.png`, `brain-desktop-fullpage.png` |
| P1-5 | Mobiele touchdoelen (wereld + Developers) | Wereld: 7 knoppen 40×40 (map, satchel, fullscreen, Hide UI, camera, zoom in/out). Developers: `/admin` 44×19 en `/map` 34×20. | Alle interactieve doelen ≥44×44 px. | Visueel / toegankelijkheid | S | Sessie A golf 1 (**A3**, wereld) + Sessie B golf 1 (**B2**, Developers) | `report.json` (`world-mobile.smallTouch`, `developers-mobile.smallTouch`) |
| P1-6 | Bijbel en docs | `BLUEPRINT.md` §2, §20, §31, §32 zeggen nog 42 GLB's/previews/manifestentries en "smidse ontbreekt, `live_in_manifest:false`"; werkelijk 59 GLB's, 59 entries en `building_smithy.glb` (7112 tris) live. `docs/controle-matrix-20261219.md` noemt nog 13 admin-bronnen; live zijn het 17. | Bijbel en actuele docs gelijktrekken met config/code: 59 assets, smidse-sectie, admin-aantal, open punten actualiseren; historische audits duidelijk als archief labelen. | Data / docs | S–M | Sessie B, golf 1 — **B3** | `BLUEPRINT.md` regels 3/43/275/282, manifest 59, `/api/v1/world/layout`, asset 200 |
| P1-7 | Alder — animatie-afwerking | Van de P1-wensen uit `ALDER-MODEL.md` §5 is nog niets gebouwd: geen objectafhankelijke poses (piano/boekenkast/ketel/altaar/nest), geen opsta-/neerligovergang (0,8 s), geen echte zitpositie (stoelhoogte ~0,42 m; hij zweeft naast kruk/bank). | Deze drie P1-posities en overgangen inbouwen en testen/binair controleren. | Animatie | M | Sessie A, golf 1 — **A2** | `docs/ALDER-MODEL.md` §5, `alderGlb.test.ts`, live frames |
| P1-8 | Zones vrijgeven via interesses | Vier zones (`sunken_orchard`, `clockmaker_yard`, `reed_marsh`, `observatory_ridge`) staan klaar in de layout maar zijn nooit aan interesses/ontgrendelregel gekoppeld (open sinds 18 dec). | Ontgrendelregel uit `zone-unlocks.json`: hobby-fase + momentum opent de zone; engine, prompt en tests dekken dit. | Functioneel / data | L | Sessie B, golf 2 — **B3 + B4** | `BLUEPRINT.md` §13/§31, `/api/v1/world/layout` zones, `zone-unlocks.json` |

### P2 — afwerking en eerlijke gaten

| ID | Onderdeel | Nu | Moet zijn | Soort | Zwaarte | Sessie | Bewijs |
|---|---|---|---|---|---|---|---|
| P2-1 | Wereldactiviteiten en locatiebeschrijvingen | `run_floppy` levert geen zichtbaar floppy-/Mandelbrot-artifact; `use_payphone` heeft geen gespreksinhoud; `locations[].description` wordt niet aan de bezoeker getoond. | Echte uitkomst of duidelijke, eerlijke actie-omschrijving; locatiebeschrijving in de wereld-UI/paneel. | Data / functioneel | M | Sessie A, golf 2 — **A4** | `docs/AUDIT.md` regels 125/127/134, `grep description_nl` |
| P2-2 | Alder — P2-animaties | `read`/`write` zonder boek/papier, `stir` zonder lepel/fles, `play` zonder tune/listen-variant, `wave`/`hop` op een tijdslot in plaats van op een gebeurtenis (knipoog ontbreekt). | Boek/papier, roerlepel/flesje, `tune`/`listen`-subvarianten en een event-gestuurde zwaai/knipoog. | Animatie | M | Sessie A, golf 2 — **A2** | `docs/ALDER-MODEL.md` §5 (P2-rijen) |
| P2-3 | Wereld mobiel — leesbaarheid | Needs-labels ogen afgekapt in de smalle HUD (o.a. "Curious", "Express", "Stim"); de eerste indruk op 390 px kan een extreme close-up van Alder zijn die het halve scherm vult. | Volledige labels (of bewuste korte labels met legenda) en een startafstand/FOV waarbij de wereld zichtbaar blijft. | Visueel | S | Sessie A, golf 2 — **A3** | `world-mobile.png` |
| P2-4 | Legacy en opruiming | `GET /api/v1/maker/requests` blijft een tweede (legacy) makerbron naast SQLite; oude auditbeslissingen (klok, paginatitels, bounties, admin-bronnen) staan nog open in `controle-matrix-20261219.md`. | Legacy-endpoint laten samengaan of duidelijk gepensioneerd houden; verouderde open beslissingen sluiten of archiveren. | Data / docs | S | Sessie B, golf 2 — **B3** | `BLUEPRINT.md` §25/§31, `docs/controle-matrix-20261219.md` §Open beslissingen |
| P2-5 | `/learning` als publieke pagina | Alleen `/api/v1/learning` bestaat; geen publieke pagina (open sinds 18 dec). | Publieke leerpagina of bewust schrappen als productbesluit. | Functioneel / visueel | M | Sessie B, golf 2 — **B2** | `BLUEPRINT.md` §31, API `/learning` |
| P2-6 | FPS en GPU | Geen echte FPS-meting per kwaliteitsniveau op een GPU; deze audit draaide headless met SwiftShader. | Meet 60 FPS op desktop en speelbaar op mobiel per stand (laag/midden/hoog) en leg de cijfers vast. | Verificatie | S | Sessie A, golf 2 — **A1** | `BLUEPRINT.md` §16/§25, audit-modus SwiftShader |
| P2-7 | Git-remote | Geen remote geconfigureerd; "main" is alleen lokaal, pushen kan niet. | Remote instellen en voor het eerst pushen (besluit van Merlijn), of expliciet lokaal houden. | Ops | S | Sessie B, golf 2 — **B1** | `git remote -v` leeg |

### Bewust buiten scope (geen punt)

- Publiceren van mastery-werk naar GitHub/social/shop en de externe bruggen (X, Stripe, 3D-printer, token) zijn in de Pino-blueprint optioneel en in `docs/AUDIT.md` bewust niet gebouwd.
- Wereldklok 3× (8 echte uren per werelddag) en 7 needs in plaats van 5 zijn vastgelegde eigen keuzes.
- `/facts` blijft een 307 naar `/`; de wereld-UI en `/admin` dragen de feiten.

### Sessie- en golfindeling

**Sessie A — Wereld, Alder, animatie & wereld-HUD (4 subagents)**

- Golf 1: **A1** camera/follow/leesbaarheid/GLB (P1-3, P2-6), **A2** rig-animatie (P1-7), **A3** wereld-HUD, Log en mobiele touchdoelen (P1-1, P1-2, P1-5 wereld, P2-3), **A4** voorbereiding wereldcontent (P2-1).
- Golf 2: **A2** P2-animaties (P2-2), **A4** wereldcontent afronden (P2-1), **A1/A3** nameten op 1440×900 en 390×844.

**Sessie B — Pagina's, data, docs & operatie (4 subagents)**

- Golf 1: **B1** LLM-stack en tunnel herstellen + remote-besluit (P0-1, P2-7), **B2** /brain-layout, Developers-touchdoelen en live-status (P1-4, P1-5 Developers, P2-5), **B3** bijbel/docs gelijktrekken (P1-6, P2-4), **B4** testsuite stabiel groen (P0-2).
- Golf 2: **B3 + B4** zones vrijgeven via interesses (P1-8), **B2** `/learning`-besluit (P2-5), **B1** nameten dat `small_model`-beslissingen terug zijn.

---

## 6b. Stand na Sessie B (21 december 2026, lokaal)

- **P0-1 LLM (deels):** oorzaak vastgelegd in `docs/evidence/review-20261221/b1-llm.md`. De VPS-tunnel luistert; de desktop-watcher stopt het model bij invoer (ontwerp) en zag Epic Online Services-hulp­programma's ten onrechte als spel. Dat is in `D:/inkling-llama/tools/llama_busy_watcher.py` hersteld (back-up `.bak-20261221`), en dubbele watcher-processen zijn opgeruimd. De keten werkte om 00:26 UTC (live `last_success_at`, `small_model` 156 → 165). Tijdens actief PC-gebruik blijft het model met opzet uit; een nieuwe `small_model`-meting in een idle-venster bleef in deze sessie uit. Open besluit voor Merlijn: mag Alder tijdens PC-gebruik blijven draaien of blijft GPU-voorrang gelden?
- **P0-2 tests (deels):** `apps/server/vitest.config.ts` kreeg threads-pool, maxWorkers 3, reporter dot, silent, testtimeout 120 s; `shrineFlow.test.ts` kreeg ruimere time-outconstanten (geen assertie gewijzigd). B4 zag in 4 threads-runs geen `onTaskUpdate`; forks-varianten gaven die fout wel. Een volledige groene `pnpm -r test` bleef uit doordat `freeRoamV2.test.ts` (regel 126, `expected 7 >= 8`) faalt op Sessie A's ongestagede Tempo/WorldEngine-wijziging; die test faalt ook solo. Een keer trad bij de threads-run een Node-afsluitcrash op (`0xC0000005`).
- **P1-4 /brain (klaar, live):** pagina in dezelfde `CONTAINER`; live gemeten: h1 en kaarten 112 → 1328 op 1440, 16 → 374 op 390, `scrollWidth == clientWidth`, 0 consolefouten; live-status één regel (`LIVE WEBSOCKET` bij verbonden socket, anders `Waiting for live signal`).
- **P1-5 Developers (klaar, live):** live `/admin` 44,2 × 44 en `/map` 44 × 44 op 390, geen overloop.
- **P1-6 / P2-4 docs (klaar):** `BLUEPRINT.md` §2/§20/§25/§31/§32/§34 met 59 GLB's, smidse 7112 tris, 17 admin-bronnen en legacy-besluit; `docs/controle-matrix-20261219.md` als archief met statussen. `docsConsistency.test.ts` 7/7 groen.
- **P1-8 zones (bleek al klaar en live):** live `/api/v1/world/layout` toont alle 5 zones `unlocked: true`; `ZoneUnlockManager` + `DecisionWorker.syncZoneUnlocks` + `SleepConsolidator` zijn gekoppeld en gedekt door `v21InteriorsZones.test.ts` (groen).
- **Open besluiten:** P2-5 publieke `/learning`-pagina en P2-7 git-remote: geen productie- of opsbesluit genomen; niets aan veranderd.
- **Live:** commits `34c0799`, `020b104`, `970cce2`, `4fc64d0` staan op de VPS; health 200, alle 8 pagina's 200, `/facts` 307; de docs van `3b46201` staan nu ook op de VPS.

## 7. Wat niet gemeten is

- Echte FPS/GPU-prestaties: de browserronde draaide headless met SwiftShader, niet op de RX 7900 XT.
- Alle 16 Alder-clips afzonderlijk in de draaiende game; alleen `walk`/houding in beeld en de mapping via tests.
- Live mutaties: geen offer, like, bounty-inzending, wants-besluit, gift of aankoop uitgevoerd (alleen GET's).
- Live LLM-herstel: de LLM was tijdens de hele ronde down, dus herstel en `small_model`-keuzes zijn niet gemeten.
- Lege staten van Wants/Bounties live: Wants had 2 kaarten, Bounties 3 seed-vragen; lege staten zijn alleen via tests gedekt.
- WebSocket-events live: in headless bleef /brain op "Waiting for live signal" staan; polling en rustdata werkten.
- Klik-interacties op de kaart (POI's, callouts) en het doorlopen van de hele kaart op 390 px zijn niet doorgeklikt; alleen data en layout gemeten.
- Toegankelijkheid met screenreader en toetsenbordnavigatie; alleen touchdoelgroottes, headings, overloop en reduced-motion zijn gemeten.
- De docs/evidence van `3b46201` staan niet op de VPS; de live docs zijn niet één-op-één met de repo vergeleken.
