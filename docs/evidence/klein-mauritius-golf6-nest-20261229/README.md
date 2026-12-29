# Golf 6 — Cadeautjes in het nest (2026-12-29)

Live bewijs voor de Zod-gevalideerde nest-slice in Alder's Hollow.

## Wat werkt

- Nest `nest:roost` op `(0, -29.4)` in `world_props_state`, met 3D-model `model: "nest"`, `anchor: "ground"`.
- Vaste cadeautjes-whitelist: `gift:roost:bell`, `gift:roost:leaf`, `gift:roost:tin`, elk met wachtplek in het nest en vaste goedgekeurde plek in de Roost.
- Inspecteren verplicht vóór goedkeuren of wegwippen; Alder geeft een inspectieblurb.
- Goedgekeurd cadeautje verhuist naar zijn vaste plek en verschijnt daar in 3D (`model: "gift_bell"` op `(2.2, -28.9)` voor de bel); weggewipt cadeautje krijgt `status: "tossed"`, `visible: false`, verdwijnt uit de 3D-wereld en is niet meer op te pakken (`GIFT_TOSSED`).
- Potten `pot:roost:clay` (3 scherven) en `pot:roost:glazed` (4 scherven) breken bij neerzetten op een gevalideerde plek (`bounds`, open zone, geen water, afstand) en laten blijvende scherven achter (`model: "pot_shards"`); opruimen zet `status: "cleaned"` en verwijdert de scherven uit 3D.
- Favoriet voorwerp en obsessie: na goedkeuren wordt het cadeautje Alder's favoriet met `pick_count`, zin en obsessie in het nest; oppakken (`pick`) verhoogt `pick_count` en werkt favoriet en obsessie bij. Zichtbaar in de HUD op desktop en 390px.
- HUD `NestPanel` op desktop in de linkerkolom en op 390px achter de knop `Nest` (`mobile-nest-button`); geen horizontale overflow.
- Foutcodes in werkbank-stijl: `400 UNKNOWN_NEST_GIFT`, `400 UNKNOWN_NEST_POT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 GIFT_NOT_INSPECTED`, `409 GIFT_ALREADY_APPROVED`, `409 GIFT_TOSSED`, `409 GIFT_NOT_APPROVED`, `409 INVALID_PLACE`, `409 POT_NOT_INTACT`, `409 POT_NOT_BROKEN`, `409 POT_CLEANED`, `503 UNAVAILABLE`.

## Checks

- `npm run verify`: 60/60 checks groen.
- `pnpm -r typecheck`: groen.
- `pnpm -r build`: groen.
- Web tests: 33 bestanden, 233 tests groen (incl. `test/movableProps.test.ts` met nest, gift, pot, scherven en verbergen, en `test/developerDocs.test.ts` met alle 7 nieuwe routes).
- Server tests: `test/nest.test.ts`, `test/worldPropsState.test.ts`, `test/workbench.test.ts` 15/15 groen.
- Live DB-backup vóór deploy: `/home/tovieit/sites/alders-hollow/data/backups/alders-hollow-pre-golf6-nest-20261229.db` (33 MB).

## Live meting

Uitgevoerd met `verify-nest.mjs` tegen `https://alder.tovie.it.com` op 2026-12-29 (wereldtijd ±13:02, dag 37, Alder rustte).

- Beginstand: 3 cadeautjes `waiting`, 2 potten `intact`, nog geen favoriet.
- Desktop 1440×900 via de HUD: bel inspecteren → goedkeuren → oppakken; blad inspecteren → wegwippen; terracotta pot neerzetten → breken → scherven opruimen. Alle 7 acties gaven HTTP 200.
- Na goedkeuren: bel 3D op `x: 2.2`, `z: -28.9`, `model: "gift_bell"`, `visible: true`; favoriet "Little brass bell · picked 1×".
- Na oppakken: favoriet "Little brass bell · picked 2×", `pick_count: 2`; zin "Alder keeps reaching for the Little brass bell." en obsessie "Alder turns the Little brass bell over and talks about it while tidying the nest."
- Na wegwippen: blad `status: "tossed"`, `visible: false`, HUD "Gone from the nest and no longer pickable.", geen 3D-entry meer voor `gift:roost:leaf`.
- Na neerzetten: pot `status: "broken"`, `shard_count: 3`, 3D `model: "pot_shards"`, `visible: true` op `x: 3.196`, `z: -25.524` (viewerpositie); na opruimen `status: "cleaned"`, `shard_count: 0`, geen 3D-entry meer.
- 390×844: `mobile-nest-button` toont dezelfde gedeelde staat; bel oppakken via de mobiele HUD gaf HTTP 200 en favoriet "Little brass bell · picked 3×". Paneel `left: 8`, `right: 382`, `scrollWidth 372 = clientWidth 372`, `docScrollWidth 390 = innerWidth 390`.
- 0 console errors, 0 page errors, 0 mislukte requests, 0 HTTP >= 400 responses op beide viewports.
- Directe serverweigeringen buiten de browser: onbekend cadeautje → 400 `UNKNOWN_NEST_GIFT`; extra veld → 400 `VALIDATION_ERROR`; goedkeuren vóór inspectie → 409 `GIFT_NOT_INSPECTED`; weggewipt cadeautje oppakken → 409 `GIFT_TOSSED`; onbekende pot → 400 `UNKNOWN_NEST_POT`; ongeldige plek → 409 `INVALID_PLACE`; intacte pot opruimen → 409 `POT_NOT_BROKEN`.
- Eindstand na de meting: 1 `waiting` (tin), 1 `approved` (bel, `pick_count: 3`), 1 `tossed` (blad), 1 `intact` (blauwe pot), 1 `cleaned` (terracotta), 0 scherven over; favoriet bel met `pick_count: 3`. Database `world_props_state` bevestigt dezelfde rijen.
- Bewijs: `nest-live.json`, `nest-live-output.txt`, screenshots `nest-inspect-desktop.png`, `nest-approved-desktop.png`, `nest-shards-desktop.png`, `nest-cleaned-desktop.png`, `nest-mobile-before-390.png`, `nest-mobile-result-390.png`.

## Opmerking over de meting

De eerste run faalde alleen op de mobiele wachtcheck die nog een opgeruimde pot in 3D verwachtte; de check is aangepast naar de dan zichtbare blauwe pot en de volledige run is vanaf een schone neststand opnieuw uitgevoerd met PASS.

## Commits

- `5a58d2b` Add nest gifts, pots and favorite to world_props_state
- `31e77bc` Add golf 6 nest live evidence

## Open punten

- De blauwe pot (`pot:roost:glazed`) staat nog intact en de tea tin (`gift:roost:tin`) staat nog `waiting`; Merlijn kan die zelf live proberen.
- De whitelist heeft 3 cadeautjes en 2 potten; uitbreiden vraagt een wijziging in `packages/shared/src/nest.ts`.
