# Golf 5 — Werkbank (2026-12-29)

Live bewijs voor de Zod-gevalideerde werkbank in Alder's Hollow.

## Wat werkt

- Vaste werkbank `workbench:roost` op `(7.2, -28.8)` in `world_props_state`, met 3D-model (`model: "workbench"`, `anchor: "ground"`).
- Vaste whitelist met drie onderdelen: `brass_cup`, `paper_lantern`, `spare_hat`. Onderdelen blijven in de wereld staan; de werkbank bewaart alleen prototypes.
- Twee vaste recepten: `lantern_cup` (`brass_cup` + `paper_lantern` → Lantern cup) en `lantern_hat` (`paper_lantern` + `spare_hat` → Lantern hat).
- Geslaagde combinatie: HTTP 201, `accepted:true`, `code:"OK"`, prototype `outcome:"success"`, HUD-note met de combinatie.
- Onbekende geldige combinatie: HTTP 200, `accepted:false`, `code:"WORKBENCH_NO_RECIPE"`, prototype `outcome:"failed"` met beide gebruikte onderdelen blijft bewaard.
- Weigeringen: onbekend onderdeel HTTP 400 `UNKNOWN_WORKBENCH_PART`; één onderdeel/ongeldige invoer HTTP 400 `VALIDATION_ERROR`; niet-vrij onderdeel HTTP 409 `WORKBENCH_PART_UNAVAILABLE`.
- HUD op desktop in de linkerkolom en op 390px achter de knop `Bench`; geen horizontale overflow.

## Checks

- `npm run verify`: 59/59 checks groen.
- `pnpm -r typecheck`: groen.
- `pnpm -r build`: groen.
- Server tests: `test/workbench.test.ts` + `test/worldPropsState.test.ts` 9/9 groen (Zod-whitelist, view, recepten, mislukte prototypes, weigeringen, routes).
- Web tests: `test/movableProps.test.ts`, `test/golf2Views.test.ts`, `test/developerDocs.test.ts` 17/17 groen.
- Live DB-backup vóór deploy: `/home/tovieit/sites/alders-hollow/data/backups/alders-hollow-pre-workbench-20261229.db`.

## Live meting

Uitgevoerd met `verify-workbench.mjs` tegen `https://alder.tovie.it.com` op 2026-12-29 (wereldtijd ±12:14, Alder rustte; de werkbank is niet van Alder-positie of slaap afhankelijk en er is niets gestaged).

- Desktop 1440×900 en mobiel 390×844: elk één geslaagde en één geweigerde combinatie via de HUD.
- Geslaagd: `POST /api/v1/workbench/combine` → 201 `accepted:true` `code:"OK"`; note "Alder combined Small brass cup + Paper lantern into Lantern cup."
- Geweigerd: `POST /api/v1/workbench/combine` → 200 `accepted:false` `code:"WORKBENCH_NO_RECIPE"`; HUD toont "No recipe matches Small brass cup + Spare brimmed hat. The failed prototype stays on the workbench as evidence. Error code: WORKBENCH_NO_RECIPE." Het mislukte prototype staat in de lijst met beide onderdelen.
- 0 console errors, 0 page errors, 0 mislukte requests, 0 HTTP >= 400 responses; geen horizontale overflow.
- `window.__alderMovableVisuals.props` bevat `workbench:roost` met `model:"workbench"`, `anchor:"ground"`, `visible:true`, `x:7.2`, `z:-28.8` op beide viewports.
- Directe serverweigeringen buiten de browser: onbekend onderdeel `banana` → 400 `UNKNOWN_WORKBENCH_PART`; één onderdeel → 400 `VALIDATION_ERROR`.
- Bewijs: `workbench-live.json`, `workbench-live-output.txt`, screenshots `workbench-success-desktop.png`, `workbench-result-desktop.png`, `workbench-success-390.png`, `workbench-result-390.png`.
- De live werkbank bevat na de meting de bewaarde prototypes (before 4/4 → after 6/6 succes/failed, 12 prototypes totaal, binnen de grens van 24); alle onderdelen staan nog `free`.

## Opmerking over de meting

De eerste live run liet zien dat de foutmelding na de WebSocket-verversing verdween; dat is verholpen in commit `b706f1b` en opnieuw live gemeten. De foutmelding blijft nu staan naast het bewaarde mislukte prototype.

## Commits

- `9351d24` Add Zod-validated workbench with recipes and kept prototypes
- `b706f1b` Keep workbench refusal message after live refresh
- `0822c0d` Add golf 5 workbench live evidence

## Open punten

- De werkbank heeft twee vaste recepten en drie vaste onderdelen; uitbreiden vraagt een whitelist- en receptwijziging in `packages/shared/src/workbench.ts`.
