# Golf 8 — Dorst en de voerbak (2026-12-29)

Live bewijs voor de Zod-gevalideerde care-slice van Alder's Hollow: dorst en honger, korte HUD-melding, waterton, sloot en voerbak op `world_props_state`.

## Wat werkt

- `care:alder` (kind `care`) op `(0, -30)` in `world_props_state` met `thirst` en `hunger` (0–1, begin `0.12`/`0.15`), `last_tick_at`, `last_drink_at` en `last_eat_at`. Dorst stijgt langzaam met `1/3600` per seconde en honger met `1/5400` per seconde; `GET /api/v1/care` werkt de meters bij vanaf `last_tick_at` en slaat ze op.
- Waterton `water:butt` ("Roost water butt", `(-3.2, -29.8)`, `level: 1`), sloot `water:ditch` ("Kitchen garden ditch", `(33.8, -16.5)`, `level: 1`) en voerbak `trough:roost` ("Roost feed trough", `(3, -28)`, `feed: 2`, `capacity: 4`, `pocket_feed: 3`) staan als rijen in `world_props_state`; de vijver `water:pond` blijft bestaan.
- `POST /api/v1/care/drink` met strikte body `{ visitor_id, source: "butt" | "ditch" }` verlaagt dorst met `0.45` en het waterniveau met `0.08` (ton) of `0.04` (sloot); onder `0.05` weigert de server met `409 WATER_EMPTY`.
- `POST /api/v1/care/eat` met `{ visitor_id }` verlaagt honger met `0.45` en haalt één portie uit de voerbak; een lege bak geeft `409 TROUGH_EMPTY`.
- `POST /api/v1/care/trough/empty` maakt de voerbak leeg (`409 TROUGH_ALREADY_EMPTY` als hij al leeg is); `POST /api/v1/care/trough/fill` vult met één portie uit Alder's broekzak (`409 TROUGH_FULL`, `409 POCKET_EMPTY`).
- Zod-schemas in `packages/shared/src/care.ts`: `CareDrinkInputSchema`, `CareVisitorInputSchema`, `CareStoredStateSchema`, `TroughStoredStateSchema`, `CareWaterSourceSchema` en `CareMeterSchema`; alle POST-bodies zijn strikt (`400 VALIDATION_ERROR` bij extra veld, ongeldige bron of ontbrekende bezoeker).
- HUD-melding: as dorst of honger boven `0.7` komt, toont `CareHudAlert` een korte melding (`care-hud-alert`) met de tekst `Alder is getting thirsty and hungry. A drink and a bite would help.` (of alleen dorst/honger). Boven `0.5` wordt Alder stiller en langzamer: `effects.quiet: true`, `movement_scale` zakt tot `0.55`, `pace_scale` stijgt tot `1.6`; de engine vermenigvuldigt daarmee de loopsnelheid, actieduur en pauzeduur. Er is geen ziekte en geen dood; onder de drempel is alles weer `Steady`.
- HUD `CarePanel` op desktop in de linkerkolom onder het notitieboek en op 390px achter de tiende knop `Care` (`mobile-care-button`): dorst/honger-balken, waarschuwing, effectregel, waterton en sloot met drinkknoppen, voerbak met `Eat`, `Fill from pocket` en `Empty`, note en foutmelding. Knoppen zijn uitgeschakeld als de actie niet kan.
- `world_props_state` CHECK, migratie, `Database`-fallback en `WorldPropKind` bevatten `care` en `trough`; de bestaande tabel wordt in place herbouwd als de CHECK deze waarden mist.
- Routes, docs en developerDocs: `GET /api/v1/care`, `POST /api/v1/care/drink`, `POST /api/v1/care/eat`, `POST /api/v1/care/trough/empty`, `POST /api/v1/care/trough/fill`; broadcast `world_props_updated` voor elke gewijzigde prop.

## Checks

- `npm run verify`: 62/62 checks groen.
- `pnpm --filter @alders-hollow/server typecheck` en `pnpm --filter @alders-hollow/web typecheck`: exit 0.
- `pnpm --filter @alders-hollow/server build` en `pnpm --filter @alders-hollow/web build`: exit 0 (lokaal en op de VPS).
- Web tests: 35 bestanden, 238 tests groen (incl. `test/care.test.ts` en `test/developerDocs.test.ts` met de 5 nieuwe routes).
- Server tests: `test/care.test.ts`, `test/worldPropsState.test.ts` en `test/notebook.test.ts` 15/15 groen.
- Live DB-backup vóór deploy: `/home/tovieit/sites/alders-hollow/data/backups/alders-hollow-pre-golf8-care-20261229.db` (33 MB).

## Live meting

Uitgevoerd met `verify-care.mjs` tegen `https://alder.tovie.it.com` op 2026-12-29 om 04:52 UTC (werelddag 37, Alder in de Roost).

- Staging: voor de waarschuwingsfoto's is `care:alder` twee keer tijdelijk op `thirst: 0.92`, `hunger: 0.86` gezet met een verse `last_tick_at` (vastgelegd als `staged`); daarna heeft de browser alle acties zelf uitgevoerd. Water en voerbak zijn vooraf exact naar de oorspronkelijke rijen teruggezet na de weigeringstests.
- Desktop 1440×900: hoge dorst/honger gaf de HUD-melding `Alder is getting thirsty and hungry. A drink and a bite would help.` (`kind: both`), dezelfde tekst in het paneel, `Thirst 92%`, `Hunger 86%`, effect `Quiet and slowed (movement ×0.62)` en `movement_scale: 0.62`.
- Drinken uit de waterton: `Alder drank from the Roost water butt. Thirst eased to 47%.` (dorst `0.92 → 0.474`, waterton `1 → 0.92`); de HUD-melding wisselde daarna naar `Alder is getting hungry. A little feed in the trough would help.` (`kind: hunger`).
- Drinken uit de sloot: `Alder drank from the kitchen garden ditch. Thirst eased to 2%.` (dorst `0.474 → 0.024`, sloot `1 → 0.96`).
- Eten: `Alder ate from the feed trough. Hunger eased to 41%.` (honger `0.862 → 0.412`, voerbak `2 → 1`); de HUD-melding verdween en het effect werd `Steady` (`movement_scale: 1`).
- Voerbak leegmaken: `The feed trough is empty.` (`feed: 0`, `Eat` uitgeschakeld); vullen uit de broekzak: `Alder filled the feed trough from his pocket (2 left in his pocket).` (`feed: 1`, `pocket_feed: 2`).
- 390×844: `mobile-care-button` (`Care`) is de tiende knop in de balk (`Now`, `Needs`, `Log`, `Menu`, `Letters`, `Hands`, `Bench`, `Nest`, `Notes`, `Care`), balk `left: 8`, `right: 382`, geen horizontale overloop. De HUD-melding is zichtbaar boven de balk vóór het openen van het paneel (`kind: both`); in het mobiele paneel staat dezelfde waarschuwing, `Thirst 92%`, `Hunger 86%` en `Quiet and slowed (movement ×0.62)`.
- Mobiel drinken uit de ton: dorst `0.92 → 0.472`, waterton `0.92 → 0.84`; eten: honger `0.86 → 0.411`, voerbak `1 → 0`; vullen: voerbak `0 → 1`, broekzak `2 → 1`. HUD-melding weg, effect `Steady`.
- Directe serverweigeringen buiten de browser: `drink` lege ton → `409 WATER_EMPTY`; `eat` lege bak → `409 TROUGH_EMPTY`; `trough/empty` al leeg → `409 TROUGH_ALREADY_EMPTY`; `trough/fill` lege broekzak → `409 POCKET_EMPTY`; `trough/fill` volle bak → `409 TROUGH_FULL`; extra veld, bron `pond` en ontbrekende bezoeker → `400 VALIDATION_ERROR`.
- 0 console errors, 0 page errors, 0 mislukte requests, 0 HTTP >= 400 responses op desktop en 390px.
- Eindstand na de meting: dorst `0.472`, honger `0.411`, warning inactief, effect `Steady`, waterton `0.84`, sloot `0.96`, voerbak `1/4` met `pocket_feed: 1`. De database-rijen `care:alder`, `water:butt`, `water:ditch` en `trough:roost` bevestigen dezelfde waarden.
- Bewijs: `care-live.json`, `care-live-output.txt`, screenshots `care-warning-desktop.png`, `care-done-desktop.png`, `care-hud-mobile-390.png`, `care-warning-mobile-390.png`, `care-done-mobile-390.png`.

## Opmerking over de meting

De eerste run was meteen PASS; er is geen herhaling nodig geweest. De hoge dorst/honger is voor de waarschuwingsfoto's tijdelijk via `sqlite3` op de VPS gezet, omdat de meters in echt verkeer pas na tientallen minuten boven `0.7` komen; de daaropvolgende drink-, eet-, leeg- en vulacties zijn allemaal via de echte HUD-knoppen en de live API gelopen. De water- en voerbakstand zijn voor en na de weigeringstests exact teruggezet met een snapshot.

## Commits

- `50a6ffd` Add Alder's thirst, water butt, ditch and feed trough on world_props_state
- `58f0a8c` Keep the care HUD notice clear of mobile camera controls
- `Add golf 8 care evidence` (deze commit, live bewijs en screenshots)

## Open punten

- De waterton, sloot en voerbak bestaan in `world_props_state`, de API en de HUD, maar hebben nog geen eigen 3D-model in de scène; Merlijn ziet ze in het Care-paneel en op de kaartlaag, niet als apart voorwerp in de wereld.
- Drinken en eten gaan via de Care-knoppen (bezoeker of HUD); Alder plant niet zelfstandig een wandeling naar de ton of voerbak.
- De waterton en sloot vullen niet automatisch aan en de broekzak heeft een vaste voorraad van 3 porties; bijvullen van water of broekzak is geen onderdeel van deze slice.
- De HUD-teksten zijn Engels, net als de rest van de HUD, werkbank en nest.
