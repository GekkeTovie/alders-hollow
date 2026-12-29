# Klein Mauritius golf 2 — bewijs per fase (2026-12-28)

Bouwsessie 2, golf 2 op Alder's Hollow (`main`), gedeployed naar `https://alder.tovie.it.com`.
De drie vuile bestanden van de andere sessie (`apps/server/config/town-layout.json`,
`docs/evidence/alder-nacht-20261220/trace.jsonl`, `docs/evidence/alder-nacht-20261220/livecheck-golf2c.txt`)
zijn niet gewijzigd, niet gestaged en niet meegedeployed.

## Commits

- `650bb00` Add resident want plans and fair bounty review rewards
- `3809641` Show resident wants, bounty rewards and live props on the map
- `94d28eb` Add offline verify script with 40 checks

## Fase 1 — Wants (bewoners plannen en reageren zonder LLM per stap)

- **Af:** deterministische `ResidentWants`-planner in `apps/server/src/sim/ResidentWants.ts`; config `apps/server/config/residents.json` voor Alder, Tik en Echo; planning uit echte behoeften en echte acties/locaties uit `town-layout.json` (alleen open zones, positieve need-delta); Alder's plan wordt op de normale actiewachtrij gezet met `decision_source: "want_plan"` en volgende stappen `queued`; voltooien past echte `need_deltas` toe en geeft een reactie; NPC's Tik en Echo ticken hun behoeften en plannen zelf; een gesloten zone blokkeert de want met `reason: "zone_locked"` en een reactie in plaats van nepsucces; nieuwe tabellen `resident_wants` (migratie `20261228_resident_wants_bounty_rewards.sql`), `action_log`-CHECK uitgebreid voor `want_plan` (alleen herbouwd als oude CHECK aanwezig is), `GET /api/v1/wants` uitgebreid met `residents`/`resident_wants`, nieuw `GET /api/v1/wants/residents`, realtime event `resident_wants_updated`, UI-paneel `ResidentWantsBoard` op `/wants`.
- **Tests:** `apps/server/test/golf2WantsBounties.test.ts` 5/5 groen (config-acties bestaan echt, Alder-plan voert uit met `want_plan` en `queued`, NPC-tick + locked zone + ontgrendelen, bountyflow, wants-API). `apps/server/test/docsConsistency.test.ts` 7/7 groen. Web `apps/web/test/golf2Views.test.ts` 5/5 groen.
- **Lokaal bewijs:** volledige server-suite 71 bestanden / 468 tests groen (zonder de bekende `autopilot.test.ts`-flake; met de bestaande vitest `onTaskUpdate`-timeoutwaarschuwing bij de forks-run), web-suite 32 bestanden / 226 tests groen, `pnpm -r typecheck` groen, `pnpm -r build` groen.
- **Live bewijs:** `GET /api/v1/wants/residents` gaf 200 met `alder`, `tik`, `echo`; `active_count: 1`, `fulfilled_count: 2`, waaronder Alder `active` met echte `action_id: "eat_snack"` en 2 stappen. `/wants` toont op desktop en 390px 3 bewonerskaarten en 3 want-rijen zonder console/page-errors of horizontale overloop. Live DB na deploy: `action_log` bevat 1 rij met `decision_source = want_plan` en `resident_wants` bevat 3 rijen.

## Fase 2 — Bounties (beloning en eerlijke afhandeling)

- **Af:** `reward_embers` op bounties (starter-opdrachten 18, 24 en 15 Embers), nieuwe tabel `bounty_rewards` met unieke `bounty_id` zodat één opdracht maximaal één keer betaalt; `review_note`/`reviewed_at` op inzendingen; `POST /api/v1/bounties/:id/review` (strikt: `approved` keert de beloning één keer uit en zet de bounty op `fulfilled`; `rejected` geeft een eerlijke notitie en geen beloning en houdt de bounty open; `409 ALREADY_REVIEWED`/`BOUNTY_CLOSED`, `404`, `400`, `429`) en `POST /api/v1/bounties/:id/close` (wachtende inzendingen worden afgewezen met notitie, geen beloning, `409 BOUNTY_NOT_OPEN`); `BountyBoard` toont de Ember-beloning per opdracht.
- **Tests:** in `golf2WantsBounties.test.ts` lokaal tegen een test-DB: 3 voorbeelden met beloning, 3 inzendingen, afwijzen geeft geen beloning en bounty blijft open, opnieuw beoordelen geeft 409 `ALREADY_REVIEWED`, goedkeuren betaalt precies 18 Embers en zet op `fulfilled`, tweede goedkeuring geeft 409 en betaalt niet nogmaals, nieuwe inzending op fulfilled geeft 409 `BOUNTY_CLOSED`, sluiten wijst wachtende inzending af zonder beloning, daarna 409 `BOUNTY_NOT_OPEN`, validatie 400 en onbekend id 404. `BountyBoard`- en view-tests groen.
- **Live bewijs:** `GET /api/v1/bounties` gaf 200 met 3 open opdrachten en beloningen 15/24/18 Embers; `/bounties` toont 3 beloningsnodes op desktop en 390px zonder fouten of overloop. Live zijn alleen lezende GET's en ongeldige/onbekende POST's gedaan (`review` onbekend → 404, `close` onbekend → 404, ongeldige `decision` → 400); er is live geen echte inzending ingestuurd, goedgekeurd of gesloten, dus de productie-DB en economie zijn niet gemuteerd (`bounty_rewards` telt live 0 rijen).

## Fase 3 — Developers-pagina

- **Af:** de bestaande publieke `/developers`-pagina is bijgewerkt met de nieuwe endpoints `/api/v1/wants/residents`, `/api/v1/bounties/:id/review` en `/api/v1/bounties/:id/close`, het event `resident_wants_updated`, bijgewerkte uitleg voor `/wants` en `/bounties`, en het voorbeeld voor `/api/v1/world/props`; `docs/API.md` is gelijkgetrokken (docsConsistency bewaakt route- en eventpariteit).
- **Tests:** `docsConsistency.test.ts` 7/7 groen; web `developerDocs.test.ts` 6/6 groen.
- **Live bewijs:** `/developers` gaf 200 op desktop (1440×900) en 390×844, zonder console/page-errors en zonder horizontale overloop; de pagina bevat alle vijf gecontroleerde strings (`/api/v1/wants/residents`, `/api/v1/bounties/:id/review`, `/api/v1/bounties/:id/close`, `resident_wants_updated`, `/api/v1/world/props`). Screenshots: `screenshots/developers-desktop.png`, `screenshots/developers-390.png`.

## Fase 4 — Kaartpagina

- **Af:** `MapAtlas` leest echte `world_props_state` via `GET /api/v1/world/props` en toont de 19 live props als klikbare markers en als lijst (`map-prop-*`, `map-props-section`), plus zone-overlays uit het layout (`map-zone-*`) met open/gesloten status; `buildPropMarkers`, `buildZoneOverlays` en `describePropState` zetten echte staat om zonder state te verzinnen; toggle "Live props N"; responsive voor desktop en 390px.
- **Tests:** web `golf2Views.test.ts` 5/5 en `mapAtlas.test.ts` 7/7 groen; `pnpm -r build` groen.
- **Live bewijs:** `/map` gaf 200 op desktop en 390px met 0 console/page-errors en `overflowX: false`; beide viewports tonen 19 prop-markers, 19 lijstitems, 5 zone-overlays en de "Live props 19"-toggle; klikken op een marker toont de echte staat in de lijst (bijv. "High filing cabinet · Cabinet · The Hearth Ring · Closed · 0 entries · 0 items · Unlocked zone · updated by seed"). Screenshots: `screenshots/map-desktop.png`, `screenshots/map-390.png`; volledige meting in `live-check.json`.

## Verificatie en deploy

- `npm run verify` → **40/40 checks passed** (nieuw `scripts/verify.mjs` + root-script; de repo had nog geen `verify`-script).
- `node docs/evidence/klein-mauritius-golf2-20261228/verify-live.mjs` → **PASS**, 0 failures, 8 pagina-metingen (map, developers, wants, bounties op desktop en 390px), alle 200, 0 console/page-errors, `overflowX: false`, plus API-controles; zie `live-check.json` en `screenshots/`.
- Deploy: backup van de live DB `backups/alders-hollow-20261229-012142-golf2.db` (integriteit `ok`) en bronarchief `backups/src-20261229-012142-pre-golf2.tar.gz`; daarna `git archive` van commit `94d28eb` (zonder de tracked TRELLIS-assets) naar `/home/tovieit/sites/alders-hollow`, remote `pnpm -r build` groen, `alders-hollow-server` en `alders-hollow-web` actief; de bekeken journaltail toonde geen foutregels. Live health: 200 `ok:true ready:true`.

## Open punten / beslissingen voor Merlijn

- `npm run verify` bestond niet in de repo; toegevoegd als offline statische check van 40 punten. Beslis of dit script blijft en/of in CI moet.
- De `action_log`-CHECK is voor `want_plan` met een guarded table-rebuild uitgebreid (nodig voor bestaande DB's). Bestaande les zei terughoudend te zijn met herbouwen; hier is het getest op verse DB en live DB, maar een alternatief is `want_plan` op termijn op een bestaande bron te mappen als je geen tabelrebuild wilt.
- De live wereld heeft alle zones al ontgrendeld; het blokkeren van een gesloten zone is daarom alleen lokaal in tests bewezen, niet op de live site.
- Bounty-review/close is live alleen op foutpaden getest (404/400); de gelukkige flow is lokaal tegen een test-DB bewezen. Wil je dat er live een echte inzending/review wordt gedaan voor een demonstratie, dan moet die actie bewust worden uitgevoerd.
- De developers-pagina was al aanwezig; golf 2 heeft de nieuwe endpoints, events en voorbeelden toegevoegd. Beslis of de pagina nog een aparte "golf 2"-sectie of meer voorbeeldcode nodig heeft.
