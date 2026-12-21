# Sessie A — Wereld, Alder, animatie en wereld-HUD (21 december 2026)

Bron: `docs/review-to-do-20261221.md`. Alle tijden UTC. Live: `https://alder.tovie.it.com`.

## Commits (lokaal op `main`, auteur GekkeTovie, geen AI-vermelding)

- `4370800` — Finish Session A: readable world log, tempo rest brake, follow camera, Alder poses and content.
- `5ec0dde` — Give waypoint travel targets readable names in the world feed.

## Uitkomst per punt

### P1-1 Wereld-Log — leesbare acties (A3) — `test` + `live gemeten`
- Server `feedText` geeft systeemacties leesbare labels (`interact_with_prop`, `enter_building`, `exit_building`, `idle_micro`, `inspect_inventory`, `sell_item`, `run_floppy`, `use_payphone`, …), gebruikt `payload.label` voor `idle_micro`, `payload.interaction` voor propacties en waypointnamen voor `walk_to`. Nooit een ruwe snake_case-id.
- Web `actionLabels`/`actionLabel` en `logActionTitle` in `VoiceLog.tsx` vangen een ruwe `item.text` altijd op; test in `apps/web/test/hud.test.ts`.
- Live feed (40 regels): **0 ruwe ids** (`RAW []`), voorbeelden: `Went outside`, `Checked the satchel`, `Paused for a moment`, `Spin globe`, `Sort a shelf by topic`.
- Mobiele Log live (`a3-world-mobile.json`): `rawIds: []`, leesbare titels.

### P1-2 Wereld — tempo/HUD en rustrem (A3) — `test` + `live gemeten`
- Oorzaak: `hourly_action_budget` stond op 5/7 terwijl Alder 44–50 acties/uur doet; daardoor was `rest_due` altijd waar, kreeg het brein steeds "tempo budget is spent" en toonde de HUD `49/5`.
- Fix: budget naar **64 (attentive) / 90 (steady)**, passend bij de gemeten cadans met marge. `TempoController.hourlyBudgetWaitSec` berekent de wachttijd tot de oudste actie uit het rollende uur valt; `pauseFor` maakt daar een echte rustpauze van minstens die wachttijd. `rest_after_actions` (elke 4 acties, 50 s rust) blijft intact. De teller blijft dus kloppen en een vol budget remt echt.
- Tests: `tempo.test.ts` (7/7) bewijst de teller, de wachttijd tot een slot vrijkomt en dat een volgende actie weer past; `freeRoamV2` en `tenDays` blijven groen met 64 (met 72 viel `tenDays` buiten de economieband, met 40/48 te weinig locaties in `freeRoamV2` — daarom 64).
- Live (`/api/v1/now`): `actions_last_hour: 50–57`, `hourly_action_budget: 64`, `rest_due: false`, guidance normale dagvorm; HUD live: `Tempo: Attentive · 51/64 actions this hour` en `Rest pause: Attentive · 57/64 actions this hour` tijdens een rustpauze.

### P1-3 Wereld — volgcamera en nachtleesbaarheid (A1) — `live gemeten` + `test`
- `CameraController`: `enterInteriorForFollow`, `isFollowingInterior`, `exitFollowInterior`; `TownScene` laat de follow-stand automatisch de kamer van Alder binnengaan, meewisselen naar een andere kamer en terug naar buiten/follow gaan als Alder vertrekt. HUD-camerastand blijft "Follow Alder". Handmatig naar buiten lopen wordt niet teruggedwongen.
- Live gemeten (`live-follow.mjs` / `live-follow.json`): wachtte tot Alder echt in The Old Terminal was, klikte op de live site op de camera-knop → `First person` → `Follow Alder`, titel `THE OLD TERMINAL · ALDER IS HERE`, 1 match, **0 page/console-errors**; screenshot `screenshots/live-follow-inside.png`.
- Nacht: twee PointLights (`alder-night-fill` warm, `alder-night-rim` koel) volgen Alder en schalen met `sky.nightFactor`. Screenshots `screenshots/night-follow-desktop.png` en `mobile-start-night.png`: Alder is leesbaar (lichter lijf + randlicht op hoed) tegen de donkere scène.
- Kamerview met Alder bij de piano: `screenshots/follow-inside-desktop.png` (lokale productiebuild van dezelfde HEAD; de live deploy bevat dezelfde web-bundle). `verify-a1.mjs` gebruikt gemockte `/api/v1/now`; live SSR liet die mock niet toe, daarom is de live kamercheck apart met `live-follow.mjs` gedaan.
- Tests: `camera.test.ts` +3 tests (follow in/uit kamer, kamerwissel, orbit verlaat auto-gevolgde kamer, portret start verder terug), 20/20 groen.

### P1-5 Wereld — mobiele touchdoelen (A3) — `live gemeten`
- Alle wereld-toolknoppen (`HudToolButton`, `RailButton`, camera/zoom) zijn `h-11 w-11` (44×44). Mobiele needs in 4 kolommen.
- Live meting 390×844 (`a3-world-mobile.json`): `smallTouch: []`, `horizontalOverflow: false`, 0 consolefouten; 7 needs-labels volledig en niet afgekapt: Rest, Curiosity, Social, Expression, Quiet, Food, Stimulation.

### P1-7 Alder — P1-posities en overgangen (A2) — `test` + deels `live gemeten`
- **Object-afhankelijke pose:** `resolveAlderPropPose(now)` kiest `piano`, `bookshelf`, `cauldron`, `altar`, `nest` uit `doing.prop_id`, `interior.prop_id`, `interaction_action` en `action`; rigged GLB krijgt additieve bone-overlays op `chest`, `head`, `wing_L`/`wing_R` (elke frame eerst naar de basisquaternion terug), procedurele fallback past dezelfde houdingen toe.
- **Opstaan/neerliggen:** `ALDER_SLEEP_TRANSITION_SEC = 0.8`; bij wisseling van `world.sleeping` crossfadet de GLB-clip in 0,8 s in plaats van 0,22 s en kantelt/zakt de anchor; procedurele rig gebruikt `cur.sleepMix` (0,8 s) en lichaamskanteling.
- **Echte zitpositie:** `ALDER_CHAIR_SEAT_HEIGHT = 0.42`; bij zitacties tilt de root naar 0,42 m (GLB en procedureel) met behoud van de bestaande `bodyDrop` 0,18 m; schaduw blijft op de grond.
- Tests: `alderGlb.test.ts` + `alderMesh.test.ts` **22/22 groen** (12 + 10), inclusief keuze per meubel, bone-overlay en herstel, 0,8 s slaap/waak-overgang, zithoogte 0,42 m en binaire controle dat de echte GLB `hips`, `chest`, `head`, `wing_L`, `wing_R` animeert.
- Visueel: piano-houding in Sound Corner op `screenshots/follow-inside-desktop.png` (Alder bij de piano, in de kamer); nachtbeelden op `night-follow-desktop.png`/`mobile-start-night.png`. De overige poses en de 0,8 s-overgang zijn op botniveau en met de procedurele rig getest, niet allemaal apart met een screenshot in de wereld bekeken.

### P2-1 Wereldcontent — floppy, payphone, locatiebeschrijving (A4) — `test` + `live gemeten`
- `run_floppy` maakt nu een `code`-artifact `Floppy: Mandelbrot, disk N` met HTML/JS-Mandelbrotcanvas en server-side ASCII (56×20), payload `floppy.mandelbrot: true`.
- `use_payphone` kiest deterministisch een van vijf korte gesprekken; de gespreksregel wordt spraak (tenzij model-spraak aanwezig is) en het volledige transcript staat in `payload.payphone`.
- Locatiebeschrijvingen: `WorldActionPanel` toonde `locationDescription` al; nieuwe test `worldContent.test.ts` bewijst dat alle 17 locaties een beschrijving hebben en dat `terminal` zijn beschrijving rendert (2/2 groen).
- Server `sim.engine.test.ts` 14/14 groen (inclusief de twee nieuwe tests).

### P2-2 Alder — P2-animaties (A2, golf 2) — `test`
- Boek/papier tijdens `read_*`/`write_*`/`draw_*`/`sketch_*`/`study_*` (canvas-regels), roerlepel bij `stir_*`/`brew_potion`/`distill_essence`, glazen flesje bij `mix_flasks`/`mix_ink`/`inspect_flasks`; hangt aan de rigged GLB-anchor en de procedurele fallback, verborgen als de GLB laadt.
- Play-subvarianten: `resolveAlderPlayVariant` → `play`, `tune` (één vleugel aan stemknop), `listen` (hoofd 0,25 rad gekanteld, oorpluimen op, stille vleugels; GLB bone-overlays).
- Event-gestuurd zwaaien/huppelen/knipoog: `stepAlderEvents` vervangt de 16 s/9 s-tijdsloten. Nieuwe groet (hello/welcome/good evening/goedenavond/…) of stijgende `active_offering_count` geeft 1,8 s zwaai + 0,45 s knipoog; groet of stemmingsstijging ≥0,15 geeft 0,8 s hop; 5 s cooldown. Procedurele fallback sluit bij de knipoog alleen het rechterooglid; de GLB krijgt een korte hoofdkanteling (het model heeft geen ooglidbot).
- Tests: onderdeel van de 22/22 groen in `alderGlb.test.ts`/`alderMesh.test.ts`.
- Open: objecten/subvarianten zijn unit-getest; niet allemaal apart met een live frame gecontroleerd.

### P2-3 Wereld mobiel — leesbaarheid (A3 + A1) — `live gemeten`
- Needs-labels mobiel: volledige labels in 4 kolommen, niet afgekapt (`a3-world-mobile.json`).
- Startbeeld mobiel: `placeFirstNearAlder` stapt op smalle portretverhoudingen verder terug (5,5 m desktop → ruim 9 m op 390×844); `camera.test.ts` dekt dit, `screenshots/mobile-start-night.png` toont de wereld en Alder van verder weg in plaats van de oude close-up.

### P2-6 FPS/GPU (A1) — `live gemeten` (na deploy, rustige machine)
- Gemeten op de live site na deploy van Sessie A, headless Chrome met hardware-GPU `ANGLE (AMD, AMD Radeon RX 7900 XT (0x0000744C) Direct3D11 vs_5_0 ps_5_0, D3D11)`, 5 s `requestAnimationFrame` per stand (ruwe data `fps.json`, log `fps-live-postdeploy.log`).
- Desktop 1440×900: low 180,2 / medium 180,2 / high 180,2 fps (p95 5,7 ms) → ruim 60 fps.
- Mobiel 390×844 zonder throttle: low 180,2 / medium 180,2 / high 180,2 fps → ruim 60 fps.
- Mobiel 390×844 met 4× CPU-throttle: low 64,2 / medium 49,2 / high 47,4 fps → low haalt 60, medium/high niet (47–49 fps). Open punt voor echte zwakke telefoons; geen echte telefoonmeting, headless Chrome. Een eerdere meting tijdens gelijktijdige builds/tests gaf lagere getallen (desktop 101–172, mobiel 71–178, 4× throttle 7–22); de rustige meting hierboven is leidend.

## Checks (lokaal op `main`, na alle wijzigingen)

- Typechecks: shared 0, server 0, web 0.
- Builds: shared 0, server 0, web 0.
- Tests: shared **47/47** (7 bestanden), web **196/196** (25 bestanden), server **429/429** (63 bestanden, exit 0).
- Gerichte tests: tempo 7/7 + sim.engine 14/14, freeRoamV2 5/5, tenDays 1/1, Alder 22/22, camera+scene 32/32, hud+worldControls 19/19, worldContent 2/2.

## Live stand

- `https://alder.tovie.it.com/api/v1/health`: `ok:true, ready:true, world_day:13`; beide user-services actief na deploy van `4370800` (02:31 CET) en serverfix `5ec0dde` (02:33 CET).
- Backups voor de deploy: `backups-live/alders-hollow-20261221-012800-pre-sessie-a.db` + `src-20261221-012800-pre-sessie-a.tar.gz`; daarna `alders-hollow-*-pre-feedfix.db`.
- Live gemeten: tempo 50–57/64, feed 40 regels zonder ruwe ids, mobiele HUD zonder kleine touchdoelen of afgekapte labels, follow-in-kamer in The Old Terminal (`ALDER IS HERE`, 0 errors).

## Open punten

- Zwakke mobiele CPU (4× throttle) haalt in medium/high geen 60 fps (47–49 fps); low haalt 64 fps. Geen echte telefoonmeting.
- A2-poses/objecten en knipoog zijn unit-getest; alleen de piano-houding in de kamer en de nachtbeelden zijn met een screenshot bekeken. De GLB-knipoog is een hoofdkanteling (geen ooglidbot).
- `run_floppy` maakt nu bij elke uitvoering een code-artifact; als dat te veel code-artifacts oplevert kan dat later beperkt worden tot modelkeuzes.
- Sessie B-punten (LLM-tunnel, /brain, docs, zones, testsuite-infra, remote, /learning) vallen buiten deze sessie.
