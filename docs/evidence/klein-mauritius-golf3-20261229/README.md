# Klein Mauritius golf 3 — twee handen + testbounty sluiten (2026-12-29)

Bouwsessie op Alder's Hollow (`main`), gedeployed naar `https://alder.tovie.it.com`.
De drie vuile bestanden van de andere sessie (`apps/server/config/town-layout.json`,
`docs/evidence/alder-nacht-20261220/trace.jsonl`, `docs/evidence/alder-nacht-20261220/livecheck-golf2c.txt`)
zijn niet gewijzigd, niet gestaged en niet meegedeployed.

## Commits

- `b961c5f` Allow closing fulfilled bounties and keep reward rows
- `95f8500` Add two-hand pickup, carry, place, hat and disconnect drop
- `ed51646` Show two hands and hat controls in the world UI and docs
- `202bbef` Hide missing item asset files from the inventory catalog
- Evidence voor deze sessie staat in deze map (volgende commit).

## Deel 1 — Testbounty 4 sluiten

- **Endpoint:** `POST https://alder.tovie.it.com/api/v1/bounties/4/close` met
  `{ "note": "Testbounty: used only for the golf 2 live demo; closed as a test. The reward row stays as proof." }`.
- **Response:** HTTP **200**; `bounty.status` werd `closed`, `rejected_entries: 1`, de goedgekeurde inzending 1 bleef in `approved_submissions`.
- **DB voor:** bounty 4 `fulfilled` (1 Ember); inzending 1 `approved`, inzending 2 `pending`; `bounty_rewards` had één rij: `id=1, bounty_id=4, submission_id=1, visitor_name=Live Demo, amount_embers=1, paid_at=2026-12-29T00:32:34.525Z`.
- **DB na:** bounty 4 `closed`; inzending 1 nog `approved`; inzending 2 `rejected` met de testnotitie; `bounty_rewards` heeft nog steeds exact dezelfde ene rij (bewijs blijft staan); bounties 1, 2 en 3 zijn alle drie `open`.
- **Bewijsbestanden:** `before-db.txt`, `after-db.txt`, `close-bounty-4-status.txt`, `close-bounty-4-body.json`, samengevat in `close-bounty-4.json` (alle Checks `true`).
- **Code:** `closeBounty` accepteert nu zowel `open` als `fulfilled`; een `closed` bounty geeft nog steeds `409 BOUNTY_NOT_OPEN`. Een fulfilled bounty houdt zijn `bounty_rewards`-rij; alleen wachtende inzendingen worden afgewezen. Integratietest toegevoegd in `apps/server/test/golf2WantsBounties.test.ts`.

## Deel 2 — Golf 3 eerste slice: twee handen

- **Opslag op `world_props_state`:** nieuwe soorten `item` en `hat` met state `{ x, z, held_by, hand, worn_by }`; CHECK uitgebreid in de migratie en bestaande golf 2-tabellen worden eenmalig herbouwd (`world_props_state_golf2`). Geen inventory: alleen deze tabel.
- **Seeds:** `item:brass_cup` (Small brass cup), `item:paper_lantern` (Paper lantern) en `hat:spare` (Spare brimmed hat) bij de Roost.
- **Acties:**
  - `GET /api/v1/hands/:visitor_id` — view met `hands.left`, `hands.right`, `hat_on_alder` en `movable_props`.
  - `POST /api/v1/hands/:visitor_id/pickup` — `{ prop_id, hand? }`; eerste vrije hand (links, dan rechts), maximaal één voorwerp per hand, `409 HAND_FULL`/`HANDS_FULL`/`ALREADY_HELD`/`PROP_WORN`.
  - `POST /api/v1/hands/:visitor_id/place` — `{ hand, x, z }`; geldige plek = binnen bounds, in een open zone, niet in de vijver en minimaal 1 m van andere rustende voorwerpen; `409 INVALID_PLACE`/`ZONE_LOCKED`/`NOT_HELD`.
  - `POST /api/v1/hands/:visitor_id/hat` — `{ action: "put_on" | "take_off", hand? }`; gedragen hoed op Alder zetten (`worn_by: "alder"`) en weer in een vrije hand nemen.
  - **Disconnect:** de wereld-WebSocket leest `?visitor_id=`; sluit de laatste socket van die bezoeker, dan laat `HandsService.dropAll` al zijn voorwerpen op een vrije geldige plek vallen (met `world_props_updated` broadcasts). De webclient gebruikt een stabiele per-tab `visitor_id` in `getWsUrl()`.
  - Elke wijziging broadcast `world_props_updated`; routes zijn strikt gevalideerd en gedocumenteerd in `docs/API.md` en `/developers`.
- **UI:** `HandsPanel` in de desktop-rechterkolom en via de nieuwe mobiele knop `Hands` (390px). Toont linker/rechterhand, knoppen `Pick up`, `Place here`, `Put on Alder` en `Take hat off`, notitie/foutmelding en de lijst met bewegende voorwerpen. `/map` toont de drie nieuwe voorwerpen met echte state-coördinaten (`movable item`/`hat`), en de lijstgroottte is nu 22 props.
- **Extra live fix:** de live catalogus markeerde `glass_bead` als `ready` met een ontbrekend `glass_bead.glb`, waardoor de scene een 404 console-error gaf. `InventoryEngine` geeft nu alleen bestaande assetbestanden uit (`asset_status` valt terug op `placeholder`); live `/api/v1/inventory` toont voor `glass_bead`: `asset_status: "placeholder"`, `model_glb_url: null`, `photo_url: null`. Unit-test toegevoegd in `apps/server/test/revision3.test.ts`.

## Tests

- `npm run verify` → **52/52 checks passed** (golf 2-checks + 12 nieuwe golf 3-checks).
- `pnpm -r typecheck` → alle drie projecten groen.
- Server volledige suite (zonder bekende `autopilot.test.ts`-flake, threads pool): **72 bestanden / 476 tests groen**.
- Web volledige suite: **32 bestanden / 227 tests groen**.
- `pnpm -r build` lokaal en remote groen.
- Golf 3 server tests: `apps/server/test/hands.test.ts` met unit-tests voor pickup (links/rechts/vol), place (geldig + ongeldig/water/gesloten zone/bezet), hat put_on/take_off, dropAll, plus integratie via echte Fastify-routes en een echte WebSocket-disconnect. `worldPropsState.test.ts` dekt de nieuwe seeds/kinds; `docsConsistency.test.ts` groen voor de vier nieuwe routes.

## Live check

- `node docs/evidence/klein-mauritius-golf3-20261229/verify-live.mjs` → **PASS**, 0 failures. Volledige meting: `live-check.json`, output: `live-check-output.txt`.
- **Home desktop (1440×900):** echte klikken: cup oppakken (links), lantern oppakken (rechts), `Pick up` voor de hoed geblokkeerd bij volle handen, cup neerzetten (`Placed Small brass cup at 40.6, -9.8.`), hoed oppakken, `Put on Alder` (rij toont `On Alder` + `Take hat off`), hoed afzetten (links), daarna context sluiten. Server-handen voor sluiten: links `hat:spare`, rechts `item:paper_lantern`; na sluiten: beide handen leeg en alle drie voorwerpen `held_by: null, hand: null, worn_by: null` (drop bij disconnect bewezen). 0 console/page-errors, `overflowX: false`.
- **Home 390×844:** mobiele `Hands`-knop, paneel met 3 voorwerpen, cup oppakken/neerzetten, lantern oppakken, daarna sluiten en drop bij disconnect. 0 console/page-errors, `overflowX: false`.
- **`/map` desktop + 390px:** 22 prop-lijstitems, de drie nieuwe markers (`map-prop-hat:spare`, `map-prop-item:brass_cup`, `map-prop-item:paper_lantern`), 0 errors, `overflowX: false`.
- **`/developers` desktop + 390px:** alle vier hands-routes aanwezig, 0 errors, `overflowX: false`.
- **Testbounty via live API:** `GET /api/v1/bounties` gaf testbounty 4 `closed` en starters 1–3 `open`; `POST /hands/Evidence%20Viewer/place` met lege hand gaf `409 NOT_HELD`.
- Screenshots in `screenshots/`: `home-desktop-hands.png`, `home-390-hands-pickup.png`, `home-390-hands.png`, `map-desktop.png`, `map-390.png`, `developers-desktop.png`, `developers-390.png`.

## Deploy

- Backup live DB vooraf: `/home/tovieit/sites/alders-hollow/backups/alders-hollow-before-golf3-20261229.db` (33 MB); integriteit na afloop `ok`.
- Gedeployed vanaf `HEAD` (`202bbef` + eerdere commits) via `git archive` (zonder tracked TRELLIS-assets) naar `/home/tovieit/sites/alders-hollow`, remote `pnpm -r build` groen, daarna `alders-hollow-server` en `alders-hollow-web` herstart en actief; health `200 ok:true ready:true` op `2026-12-29T01:17:11Z`.

## Open punten

- **3D-weergave:** de hoed staat functioneel op Alder in `world_props_state`, API, HUD en `/map` (met `worn_by: "alder"`), maar er is nog geen apart 3D-hoedmesh op het Alder-model in de scène; ook losse voorwerpen krijgen nog geen eigen 3D-mesh in de scène. Dat kan een volgende slice zijn.
- **Afstand:** oppakken vanaf de HUD controleert nog geen loopafstand tot het voorwerp; de validatie zit op de handen (vol/bezet) en op `place` (bounds, open zone, water, botsing). Bewust klein gehouden.
- **Buiten scope:** geen brievenplank of werkbank gebouwd; geen inventory toegevoegd.
- **Bekende flake:** `apps/server/test/autopilot.test.ts` blijft de bestaande 1 ms-flake en is net als in golf 2 buiten de volledige suite-run gehouden.
- **Testbounty 4:** gesloten als test; `bounty_rewards`-rij blijft staan. Geen verdere opruiming nodig; de drie starter-bounties zijn open.
