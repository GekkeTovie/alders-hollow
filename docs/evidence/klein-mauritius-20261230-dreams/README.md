# Klein Mauritius — droom op rust (2026-12-30)

Vervolg op de vier fases van 28 december (1.2 `recent_events`, 1.3 bezoeker-point, 2.1 leernotities met bron, 3 `world_props_state`).
Die vier fases staan in `docs/evidence/klein-mauritius-20261228/README.md`, zijn live en zijn nog steeds groen.
Deze ronde pakt het eerste open punt uit de gap-analyse op: fase 2.2, het droomdeel "dreams at rest".

## Wat er is gebouwd

- `apps/server/src/brain/SleepConsolidator.ts`:
  - Nieuwe methode `buildDream(day, dayLogs, learningNotes)` maakt één korte, neutrale Engelse droomzin zonder LLM.
    De zin komt alleen uit echte gegevens: de laatste actie van de dag (locatie en actie) of de nieuwste leernotitie,
    met een vaste keuze op basis van het dagNummer. Een stille dag krijgt een vaste rustzin.
  - `consolidate()` schrijft de droom als `Dream:`-sectie onderaan het dagboek (na de leernotities) en geeft de zin terug als `result.dream`.
  - Bestaande idempotente route (al geconsolideerde dag) geeft `dream: ""` en verandert niets.
- Geen Scout, Kokosnoot, Klein Mauritius-namen, Nederlandse teksten of kunst overgenomen. Alle nieuwe tekst is Engels.
- `docs/KLEIN-MAURITIUS-GAP.md`: rij 2.2 bijgewerkt (dromen done, nightly side quest nog open).

## Tests

- `npx pnpm@10.34.10 --filter @alders-hollow/server exec tsc --noEmit` → exit 0.
- `npx pnpm@10.34.10 --filter @alders-hollow/server exec vitest run test/sleep.test.ts test/learningBrowser.test.ts test/recentEvents.test.ts test/brainPrompt.test.ts --pool=forks` → 4 bestanden, 33 tests groen.
  - Nieuw in `sleep.test.ts`: deterministische droom (twee runs met dezelfde dag geven dezelfde zin), `Dream:`-sectie in het dagboek, rustzin op een stille dag, en de bestaande dagboek-check bijgewerkt naar de nieuwe sectie.
- `npx pnpm@10.34.10 --filter @alders-hollow/server build` → exit 0.

## Commit en deploy

- Commit `da5b2c5` — "Write a deterministic dream line into Alder's sleep diary" (auteur GekkeTovie, geen AI-vermelding), gepusht naar `origin main`.
- Live basis op de VPS kwam overeen met `f6a414a` (md5-controle van `SleepConsolidator.ts`, `CareService.ts` en `v21Routes.ts` na strippen van CR).
- Deploy zoals in de repo: `git archive`-archief zonder de tracked TRELLIS-map, DB-backup `backups-live/alders-hollow-20261230-083158.db` (integrity_check=ok), bronbackup `backups-live/src-20261230-0932-pre-dream.tar.gz`, remote `pnpm -r build` groen, beide services daarna `active`.
- Eigen werkbestanden (`town-layout.json`, `trellis-style.json`, `trellisStyle.ts`, `v21TrellisPipeline.test.ts`, `scripts/trellis/*`, `docs/evidence/alder-nacht-20261220/*`) van de andere sessie zijn niet aangeraakt of meegenomen.

## Live bewijs

- `GET https://alder.tovie.it.com/api/v1/health` → 200 `ok:true ready:true world_day:41`.
- `GET /` → 200; `GET /dagboek` → 200.
- `GET /api/v1/artifacts?kind=diary` → 200 met de bestaande dagboeken (nieuwste vóór deze deploy: "Diary — Day 40").
- Op de VPS bevat `apps/server/dist/index.js` de nieuwe droomteksten (grep op "I dreamed " gaf 5 treffers), dus de nieuwe code draait live.
- Geen fouten in `journalctl --user -u alders-hollow-server` sinds de herstart.

## Nog open / volgende stap

- Live is de droomzin nog niet in een dagboek te zien: de consolidatie van dag 41 liep al vóór deze deploy. De volgende slaapconsolidatie schrijft de eerste live `Dream:`-sectie; daarna is `GET /api/v1/artifacts?kind=diary` de directe controle.
- Volgende open punt uit de gap-analyse: fase 2.2 tweede helft, één zeldzame nachtelijke side quest (bijv. sterrenkijken bij heldere nacht of archief controleren) met actielog en herinnering.
- Daarna: 2.5 (neutrale events voor de nieuwe prop-acties van golf 5–8), 3.2 micro-NPC, 3.3 geluidslaag, 3.5 garderobe/hemel.
