# Klein Mauritius — nachtelijke side quest en neutrale prop-events (2026-12-30)

Tweede ronde op dezelfde dag, na het droomdeel (`docs/evidence/klein-mauritius-20261230-dreams/`).
Deze ronde doet fase 2.2 tweede helft (één zeldzame nachtelijke side quest) en fase 2.5 (neutrale events voor de golf 5–8 prop-acties).
Geen Scout, Kokosnoot of Klein Mauritius-namen, teksten of kunst; alle nieuwe tekst is Engels.

## Fase 2.2 — zeldzame nachtelijke side quest

- `apps/server/src/sim/NightQuest.ts`: vaste regel op het dagNummer. De quest valt op elke twaalfde werelddag: 5, 17, 29, 41, 53, … (31 van de 365 dagen, minder dan 9%). Om de beurt:
  - `watch_stars`: "Watch the stars from The Edge" bij `lookout`;
  - `check_archive`: "Check the old archive by lantern light" bij `archive`.
  Start om 22:00 wereldtijd (`minute 1320`), midden in het actieve nachtvenster.
- `WorldEngine`: `maybeRunNightQuest()` draait in de tick wanneer Alder wakker is. Op de questdag na 22:00, en maar één keer per dag (kv `night_side_quest_done_day`, overleeft een herstart), schrijft de engine:
  - één actielogregel `night_side_quest` met locatie, reden en payload (`quest_id`, `title`, `world_day`, `world_minute`);
  - één episodische herinnering met dezelfde meta;
  - één neutraal event `night_side_quest` in `recent_events`, plus een gedachte.
- `GET /api/v1/now` toont `world.night_quest` (`id`, `label`, `location_id`, `minute`, `done`) of `null`; het veld is optioneel in het gedeelde `NowResponse`-type.

## Fase 2.5 — neutrale events voor golf 5–8 prop-acties

- `WorldEngine.recordPropEvent(kind, text, options)`: legt een geslaagde bezoekers-propactie vast als
  - neutraal event in `recent_events` met soort `workbench`, `nest`, `notebook` of `care`;
  - één actielogregel `visitor_prop_action` (met `reason_why` = tekst en payload met `event`, `text`, `visitor_id` en details), die `/api/v1/feed` als tekstregel toont;
  - één herinnering in de passende partitie (`creation` voor werkbank, `discovery` voor notitieboek, `social` voor nest en verzorging).
- Routes in `v21Routes.ts` roepen dit na elke geslaagde actie: werkbank combineren (gelukt en mislukt), nest inspecteren/goedkeuren/wegwippen/oppakken, potten neerzetten/scherven opruimen, notitieboek observe (bij een nieuwe notitie), verzorging drinken/eten/voerbak legen/voerbak vullen. Mislukte validatie of geweigerde actie voegt niets toe.
- `apps/server/src/api/app.ts`: `feedText` geeft `visitor_prop_action` de neutrale eventtekst in plaats van de ruwe actienaam.
- Let op: de competitieve `MemoryManager.add` weigert op live een nieuwe herinnering zodra een partitie vol zit met oude herinneringen met hoge recall-tellingen (social staat op 10/10). Daarom schrijft `recordPropEvent` de herinnering rechtstreeks via `store.insertMemory` in de juiste partitie; de normale opschoning blijft daarna gelden. Fix in commit `cd9e611`.

## Tests

- `npx pnpm@10.34.10 --filter @alders-hollow/shared build` → exit 0.
- Server typecheck en web typecheck → exit 0.
- Gerichte batch: `test/nightQuest.test.ts`, `test/propEvents.test.ts`, `test/sleep.test.ts`, `test/recentEvents.test.ts`, `test/workbench.test.ts`, `test/nest.test.ts`, `test/care.test.ts`, `test/notebook.test.ts`, `test/docsConsistency.test.ts` → 9 bestanden, 48 tests groen.
  - `nightQuest.test.ts`: regel (5/17/29/41, 31 van 365 dagen, afwisselende quests), engine schrijft op dag 5 precies één actielogregel, één herinnering en één event en herhaalt niet; `/now` toont de geplande quest en daarna `done:true`.
  - `propEvents.test.ts`: werkbank, nest, notitieboek en verzorging leveren event, actielogregel en herinnering; weigeringen voegen niets toe; potbreuk, opruimen en voerbakacties ook.
- Na de `insertMemory`-fix opnieuw: server typecheck exit 0 en `propEvents.test.ts` + `nightQuest.test.ts` → 5/5 groen.
- `npx pnpm@10.34.10 --filter @alders-hollow/server --filter @alders-hollow/web build` → exit 0.

## Commits, deploy en live bewijs

- Commits: `b2b80c0` ("Add rare nightly side quest and neutral events for prop actions") en `cd9e611` ("Keep prop action memories even when a memory partition is full"), auteur GekkeTovie, geen AI-vermelding, gepusht naar `origin main`.
- Deploy: live basis kwam overeen met de ouder-commit (md5-controle van de gewijzigde bestanden), archief zonder `docs/` en zonder de tracked TRELLIS-map (30,4 MB in plaats van 171 MB), DB-backup `backups-live/alders-hollow-20261230-085451.db` (integrity_check=ok) en bronbackup `backups-live/src-20261230-0955-pre-nightquest.tar.gz`, remote build groen, beide services `active`.
- Live controles op `https://alder.tovie.it.com` (2026-12-30 rond 09:00 CET):
  - `/api/v1/health` → 200 `ok:true ready:true world_day:41`; `/` → 200; `/dagboek` → 200.
  - `/api/v1/now` → `world.day 41`, `world.clock 04:29`, `sleeping false`, `world.night_quest = { id: "check_archive", label: "Check the old archive by lantern light", location_id: "archive", minute: 1320, done: false }`. Live bewijs dat de zeldzame regel op dag 41 de quest plant.
  - `POST /api/v1/care/drink` met `{"visitor_id":"live-prop-events-2","source":"ditch"}` → 200, note "Alder drank from the kitchen garden ditch. Thirst eased to 16%.".
  - `/api/v1/feed?limit=3` → eerste regel `visitor_prop_action` met tekst "A visitor brought Alder a drink from the kitchen garden ditch." en `visitor_id: live-prop-events-2`.
  - `/api/v1/memories` → 1 treffer: partitie `social`, tekst "A visitor brought Alder a drink from the kitchen garden ditch.".
  - Live build bevat de nieuwe code (`night_side_quest`/`visitor_prop_action` in `apps/server/dist/index.js`), geen fouten in `journalctl`.
  - Eerste poging (commit `b2b80c0`) liet wel de feedregel zien maar nog geen herinnering; daarom de fix in `cd9e611` en de tweede live meting hierboven.

## Nog open / volgende stap

- De side quest van dag 41 staat live gepland om 22:00 wereldtijd; daarna zijn `GET /api/v1/feed` (actielogregel `night_side_quest`) en `/api/v1/memories` de directe controle. Op het moment van deze meting (04:29 wereldtijd) was hij nog niet gelopen.
- Het dagboek van dag 41 (met `Dream:`-sectie) en de eerste live droom zijn nog niet verschenen; de volgende slaapconsolidatie schrijft ze.
- Volgende open punten uit de gap-analyse: 3.2 micro-NPC, 3.3 geluidslaag, 3.5 garderobe/hemel; en voor fase 1–2: Alder's eigen potbreuk, hoed plaatsen, statuswijziging en reflectie als triggers.
