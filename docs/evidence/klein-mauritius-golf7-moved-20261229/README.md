# Golf 7 — Verplaatste spullen herkennen (2026-12-29)

Live bewijs voor de Zod-gevalideerde moved-slice van Alder's notitieboek in Alder's Hollow.

## Wat werkt

- Notitieboek `notebook:alder` (kind `notebook`) op `(0, -29.4)` in `world_props_state`, met `notes` (max 60, nieuwste eerst) en per voorwerp een `track` (`x`, `z`, `displaced`, `last_note_kind`, `last_noted_at`, `last_noted_ms`, `note_count`, `pending_kind`).
- Vaste plekken staan op `world_props_state` bij de voorwerpen zelf (`home_x`, `home_z`) en in de Zod-gevalideerde whitelist `MOVED_FIXED_PLACES`: `item:brass_cup` "Small brass cup" thuis `(4.5, -27)`, `item:paper_lantern` "Paper lantern" thuis `(-4.5, -27)`, `hat:spare` "Spare brimmed hat" thuis `(4.5, -31)`.
- `POST /api/v1/notebook/observe` (body strikt `{ visitor_id }` via `MovedObserveInputSchema`) vergelijkt elk rustend voorwerp met zijn vaste plek. Voorwerpen in een hand (`held_by`) of op Alder (`worn_by`) wachten tot ze weer rusten.
- Eerste verplaatsing geeft één notitie met naam en huidige plek: `Small brass cup is no longer in its fixed place (4.5, -27). It now stands at (2, -29).`
- Rusttijd van 10 s per voorwerp (`MOVED_COOLDOWN_MS`): een tweede verplaatsing binnen de rusttijd geeft geen nieuwe notitie en werkt de nieuwste positie bij; na de rusttijd volgt precies één notitie voor de laatst gemeten positie (`pending_kind`), dus geen spam.
- Terugzetten op de vaste plek geeft een returned-notitie: `Small brass cup is back in its fixed place at (4.5, -27).`
- `GET /api/v1/notebook` geeft het notitieboek met `notes` (nieuwste eerst), `places` met `status` (`home`/`moved`/`carried`/`worn`) en `counts`.
- HUD `NotebookPanel` op desktop in de linkerkolom onder het nest en op 390px achter de knop `Notes` (`mobile-notebook-button`); roept zelf `observe` aan bij openen en na `world_props_updated`, met een `Check again`-knop.
- Foutcodes in werkbank/nest-stijl: `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `503 UNAVAILABLE`; broadcast `world_props_updated` bij wijziging.
- `world_props_state` CHECK, migratie, `Database`-fallback en `WorldPropKind` bevatten `notebook`; `syncSeed` vult `home_x`/`home_z` aan op bestaande rijen zonder de positie te overschrijven; `setMovableState` bewaart de vaste plek.

## Checks

- `npm run verify`: 61/61 checks groen.
- `pnpm -r typecheck`: groen.
- `pnpm -r build` (lokaal en op de VPS): groen.
- Web tests: 34 bestanden, 235 tests groen (incl. `test/notebook.test.ts` en `test/developerDocs.test.ts` met de 2 nieuwe routes).
- Server tests: `test/notebook.test.ts` 5/5 groen, plus `worldPropsState`, `nest` en `workbench` (20/20 in de focused run).
- Live DB-backup vóór deploy: `/home/tovieit/sites/alders-hollow/data/backups/alders-hollow-pre-golf7-moved-20261229.db` (33 MB).

## Live meting

Uitgevoerd met `verify-moved.mjs` tegen `https://alder.tovie.it.com` op 2026-12-29 rond 04:24 UTC (werelddag 37, Alder rustte op de Roost).

- Beginstand: geen notities; koperen beker stond live op `(-28.7, 32.2)` van eerder spel, dus voor de meting op de Roost klaargezet op `(2, -29)` (vastgelegd als `staged`, vaste plek `(4.5, -27)` bleef ongewijzigd).
- Desktop 1440×900: pagina laden liet het notitieboek automatisch observeren → notitie 1 `moved` op `(2, -29)`, HUD toont de volledige tekst en vast plek `MOVED`, `Now (2, -29) · fixed (4.5, -27)`.
- Tweede verplaatsing binnen de rusttijd: beker naar `(2.6, -29.2)` op 7,9 s na notitie 1 (gemeten `cooldownElapsedMs: 7911`), `Check again` gaf `changed: true`, `note: null`, nog steeds 1 notitie; de positie in de HUD sprong wel naar `(2.6, -29.2)` en de oude notitie bleef staan.
- Na de rusttijd: één `pending`-notitie `moved` op `(2.6, -29.2)`, notities 2, HUD-tekst `... It now stands at (2.6, -29.2).`
- Terug op de vaste plek `(4.5, -27)` na de rusttijd: notitie 3 `returned`, `Small brass cup is back in its fixed place at (4.5, -27).`, vast plek `HOME`, `note_count: 3`, 3 notitie-regels in de HUD.
- 390×844: `mobile-notebook-button` (`Notes`) opent het paneel met dezelfde gedeelde staat: returned-notitie nieuwste, 3 notitie-regels (`returned`, `moved`, `moved`), beker `HOME` op `(4.5, -27)`, alle drie de vaste plekken zichtbaar. Paneel `left: 8`, `right: 382`, `scrollWidth 372 = clientWidth 372`, `docScrollWidth 390 = innerWidth 390`.
- Desktop-layout: `docScrollWidth 1440 = innerWidth 1440`, paneel `scrollWidth 324 = clientWidth 324`.
- 0 console errors, 0 page errors, 0 mislukte requests, 0 HTTP >= 400 responses op beide viewports.
- Directe serverweigeringen buiten de browser: extra veld → 400 `VALIDATION_ERROR`; lege body → 400 `VALIDATION_ERROR`; lege `visitor_id` → 400 `VALIDATION_ERROR`.
- Eindstand na de meting: 3 notities (returned, moved, moved), beker thuis op `(4.5, -27)` (`status: home`), lampion en hoed ongewijzigd thuis. De notities blijven staan voor Merlijn; de database `world_props_state` bevestigt dezelfde rijen.
- Bewijs: `moved-live.json`, `moved-live-output.txt`, screenshots `notebook-moved-desktop.png`, `notebook-second-desktop.png`, `notebook-returned-desktop.png`, `notebook-mobile-390.png`.

## Opmerking over de meting

De eerste live run faalde alleen op de rusttijd-check: de tweede verplaatsing werd pas 11,0 s na notitie 1 klaargezet (na een screenshot), dus de rusttijd was al voorbij en de tweede verplaatsing gaf terecht direct een notitie. Daarna is de notitieboekstand voor de herhaling leeggemaakt en is de tweede verplaatsing meteen na notitie 1 klaargezet en gecontroleerd; de volledige run gaf PASS met `cooldownElapsedMs: 7911`.

## Commits

- `d03a476` Let Alder note moved props and returns on world_props_state
- `Add golf 7 moved evidence` (deze commit, live bewijs en screenshots)

## Open punten

- De notitieteksten zijn Engels, net als de rest van Alder's HUD en de werkbank/nest-teksten.
- De whitelist heeft 3 vaste plekken; uitbreiden vraagt een wijziging in `packages/shared/src/moved.ts`.
- De lampion en de hoed staan nog thuis; Merlijn kan die zelf verplaatsen om nieuwe notities te zien, en de bestaande 3 notities staan klaar in het notitieboek.
