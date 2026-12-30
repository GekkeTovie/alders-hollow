# Klein Mauritius — micro-NPC's en omgevingsgeluid (2026-12-30)

Derde ronde op dezelfde dag, na het droomdeel (`docs/evidence/klein-mauritius-20261230-dreams/`) en de nachtquest + prop-eventsronde (`docs/evidence/klein-mauritius-20261230-nightquest-prop-events/`).
Deze ronde doet fase 3.2 (micro-NPC's met eigen rondje en korte neutrale reactie) en fase 3.3 (omgevingsgeluid dat meebeweegt met tijd en weer, met volumeknop en zachte standaard).
Geen Scout, Kokosnoot of Klein Mauritius-namen, teksten of kunst; alle nieuwe tekst is Engels.

## Fase 3.2 — twee micro-NPC's met eigen rondje

- `packages/shared/src/microNpcs.ts`: twee originele Hollow-bewoners, gedeeld door server en web:
  - **Moss** de slak: langzame ronde over het open plein rond het Offering Altar (6 punten, cyclus 90 wereldminuten, dicht bij de grond).
  - **Wick** de mot: kleine fladderbaan rond de lantaarn bij de vijver (6 punten, cyclus 6 wereldminuten, 2,3 m boven de grond).
  - De positie is een pure functie van de absolute wereldminuut (`microNpcPosition(def, worldMinute)`), dus deterministisch en zonder opgeslagen state.
  - `MICRO_NPC_REACT_RADIUS = 3.5` m en `MICRO_NPC_REACTION_MS = 12000` ms (echte tijd).
- `apps/server/src/sim/WorldEngine.ts`:
  - `microNpcViews()` levert per beestje positie, hoogte (`surfaceHeightAt` + `hover_m`), richting en een actieve reactie of `null`.
  - `reactMicroNpcsAt(x, z)` draait in `receiveVisitorPoint`: wijst een bezoeker binnen 3,5 m van een beestje, dan draait het zich naar het punt en toont 12 seconden een korte neutrale zin.
  - `GET /api/v1/now` krijgt het optionele veld `micro_npcs` (`NowResponse.micro_npcs` in `packages/shared/src/api-schemas.ts`).
  - Reacties: Moss "Moss the snail pauses and lifts its feelers toward the spot." en Wick "Wick the moth flutters once toward the spot, then drifts back to the lantern."
- `apps/web/src/scene/MicroNpcMesh.ts`: kleine procedurele meshes (slak met huisje en voelsprieten, mot met fladderende vleugels en zachte bob), plus een tekstsprite voor de reactie. Aangestuurd vanuit `TownScene.tsx`: positie en richting uit `now.micro_npcs`, verborgen binnenshuis, opgeruimd bij dispose.

## Fase 3.3 — omgevingsgeluid met tijd en weer

- `apps/web/src/lib/weatherAudio.ts` (uitbreiding van de bestaande procedurele `WeatherAudio`, nog steeds zonder audiobestanden of externe diensten):
  - `ambientSoundLevels(world)` combineert bestaande weer-niveaus (`weatherSoundLevels`: regen, wind, donder) met tijd-van-de-dag via `ambientTimeLevels(minute)` (zelfde zonnecurve als de hemel: `daylightFromMinute`).
  - Nieuwe geluidslagen in de WebAudio-graaf: nachtkrekels (bandpass ruis rond 4300 Hz) en zachte dagvogels (bandpass ruis rond 2400 Hz plus korte sinus-fluitjes). Regen dempt het wilde leven (nacht × (1 − regen × 0,7), dag × (1 − regen × 0,85)).
  - `setVolume(volume)` / `getVolume()`; master gain = 0,55 × volume. Niveau `DEFAULT_AMBIENT_VOLUME = 0.25` (standaard zacht). Keuze en volume worden bewaard in `localStorage` (`alders-hollow-weather-sound`, `alders-hollow-ambient-volume`).
- UI in `WorldPanels.tsx` (samen met `HomeClient.tsx`): het blok heet nu "Ambient sound" met dezelfde aan/uit-knop (`weather-sound-toggle`) en daaronder een duidelijke volumeschuif (`ambient-volume`, 0–100% in stappen van 5, label "Volume", procentwaarde ernaast, aria-label "Ambient sound volume"). De schuif staat standaard op 25%. De geluidslaag zelf blijft opt-in via de knop (browser-autoplay vereist een klik).

## Tests

- `npx pnpm@10.34.10 --filter @alders-hollow/shared build` → exit 0.
- Server typecheck en web typecheck → exit 0.
- Gerichte batch: `test/microNpc.test.ts`, `test/nightQuest.test.ts`, `test/propEvents.test.ts`, `test/docsConsistency.test.ts` → 4 bestanden, 14 tests groen.
  - `microNpc.test.ts`: twee beestjes met unieke id's en namen (Moss, Wick), ronde sluit (positie op minuut 0 en op minuut `cycle_minutes` gelijk), beweegt halverwege de cyclus, geen verboden namen; engine toont beide in `/now` (Wick vliegt hoger dan Moss), een punt naast Moss laat alleen Moss reageren, een ver punt niet, een punt naast Wick laat Wick reageren, reacties verlopen na 13 ticks (13 s echte tijd).
- Web: `test/ambientAudio.test.ts` (volume-standaard 25%, clamp, localStorage, tijdniveaus om 12:00/18:00/23:00, mix met weer en demping door regen) plus bestaande `weatherDisplay.test.ts`, `weatherVisual.test.ts`, `v21Ui.test.ts` → 4 bestanden, 27 tests groen na het bijstellen van de schemerverwachting (18:00 geeft dagfactor 0,18).
- Web volledige suite: `vitest run` → 36 bestanden, 242 tests groen.
- Volledige serverrun (`vitest run --reporter=verbose`, 81 bestanden): 80 bestanden / 530 tests groen, 1 test faalt: `test/autopilot.test.ts > ArtifactGenerator > maakt deterministische, geldige tekeningen`. Het verschil is alleen `created_at` (een milliseconde tussen twee directe aanroepen: `09:29:33.605Z` vs `09:29:33.604Z`), een bestaande tijdsflak, niets uit deze wijziging. Alleen gedraaid slaagt dat bestand 13/13, en `test/sim.engine.test.ts` slaagt alleen 14/14. Eerdere volledige runs op deze Windows-machine crashten met een native fout (exitcode 3221225477) in de bestaande zware integratietests. De nieuwe en gerelateerde serverbestanden zijn groen.
- Bouw: `npx pnpm@10.34.10 --filter @alders-hollow/server --filter @alders-hollow/web build` → exit 0.

## Commit, deploy en live bewijs

- Commit `7653a82` "Add ambient micro-NPCs and time-and-weather ambience layer", auteur GekkeTovie, geen AI-vermelding, gepusht naar `origin main`.
- Deploy naar `/home/tovieit/sites/alders-hollow`: archief van de commit zonder `docs/` en zonder `apps/web/public/assets/trellis` (30 MB), DB-backup `backups-live/alders-hollow-20261230-103131.db` (integrity_check=ok), bronbackup `backups-live/src-20261230-103131-pre-micronpc.tar.gz`, remote build groen, beide services `active`, geen fouten in `journalctl`.
- Live controles op `https://alder.tovie.it.com` (2026-12-30 rond 10:35 CET):
  - `/api/v1/health` → 200 `ok:true ready:true world_day:41`.
  - `/api/v1/now` → `world.day 41`, `clock 06:06`, `sleeping false`, `night_quest = { id: "check_archive", location_id: "archive", minute: 1320, done: false }`, en `micro_npcs` met twee items:
    `moss Moss snail (3.34, 2.41, 6.49) reaction null` en `wick Wick moth (-4.4, 3.88, 33.72) reaction null`.
  - `POST /api/v1/interact/point` met `{"x": moss.x + 0.6, "z": moss.z, "visitor_id": "live-micro-npc-1"}` → 200 tekst "A visitor pointed near shrine.". Directe `/api/v1/now` daarna: Moss `reaction = "Moss the snail pauses and lifts its feelers toward the spot."`, Wick `reaction = null`.
  - `/api/v1/feed?limit=5` → 200 met acties van Alder (idle_micro, interact_with_prop, enter_building).
  - `/` en `/dagboek` → 200. Server-dist bevat `micro_npcs`; web-chunk bevat `ambient-volume`.
- Open controle van de vorige ronde (na 22:00 wereldtijd): nog niet gebeurd. Op 06:06 wereldtijd staat de quest van dag 41 nog op `done:false`; `night_side_quest` komt nog niet voor in `/api/v1/feed?limit=100`; `/api/v1/memories` heeft nog 0 herinneringen met "quiet night"; het dagboek is nog "Diary — Day 40" zonder `Dream:`-sectie.

## Open punten / volgende stap

1. Live controle na 22:00 wereldtijd op dag 41 (eerste open punt): `night_side_quest` in `/api/v1/feed`, de "On a quiet night ..." herinnering in `/api/v1/memories`, en `Dream:` in het dagboek van dag 41 na de volgende slaapconsolidatie.
2. Visuele/geluidscontrole in de browser door de gebruiker: de slak en mot in de scène, de tekstsprite bij een bezoekerspunt, en de volumeschuif in Panels ("Ambient sound"). Alleen de API-kant en de build zijn live gecontroleerd; de geluidsweergave zelf is niet in een browser beluisterd.
3. Volgende open punten uit de gap-analyse: 3.4 breekbare potten/scherven (deels aanwezig), 3.5 garderobe/hoed en hemel; en voor fase 1–2: Alder's eigen potbreuk, hoed plaatsen, statuswijziging en reflectie als triggers.
