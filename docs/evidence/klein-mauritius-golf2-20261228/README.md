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
- **Live bewijs:** `GET /api/v1/bounties` gaf 200 met 3 open opdrachten en beloningen 15/24/18 Embers; `/bounties` toont beloningsnodes op desktop en 390px zonder fouten of overloop. Op 2026-12-29 is de gelukkige reviewflow live gedemonstreerd op testbounty id 4; zie de sectie hieronder. Eerder zijn live alleen lezende GET's en ongeldige/onbekende POST's gedaan (`review` onbekend → 404, `close` onbekend → 404, ongeldige `decision` → 400).

## Fase 3 — Developers-pagina

- **Af:** de bestaande publieke `/developers`-pagina is bijgewerkt met de nieuwe endpoints `/api/v1/wants/residents`, `/api/v1/bounties/:id/review` en `/api/v1/bounties/:id/close`, het event `resident_wants_updated`, bijgewerkte uitleg voor `/wants` en `/bounties`, en het voorbeeld voor `/api/v1/world/props`; `docs/API.md` is gelijkgetrokken (docsConsistency bewaakt route- en eventpariteit).
- **Tests:** `docsConsistency.test.ts` 7/7 groen; web `developerDocs.test.ts` 6/6 groen.
- **Live bewijs:** `/developers` gaf 200 op desktop (1440×900) en 390×844, zonder console/page-errors en zonder horizontale overloop; de pagina bevat alle vijf gecontroleerde strings (`/api/v1/wants/residents`, `/api/v1/bounties/:id/review`, `/api/v1/bounties/:id/close`, `resident_wants_updated`, `/api/v1/world/props`). Screenshots: `screenshots/developers-desktop.png`, `screenshots/developers-390.png`.

## Fase 4 — Kaartpagina

- **Af:** `MapAtlas` leest echte `world_props_state` via `GET /api/v1/world/props` en toont de 19 live props als klikbare markers en als lijst (`map-prop-*`, `map-props-section`), plus zone-overlays uit het layout (`map-zone-*`) met open/gesloten status; `buildPropMarkers`, `buildZoneOverlays` en `describePropState` zetten echte staat om zonder state te verzinnen; toggle "Live props N"; responsive voor desktop en 390px.
- **Tests:** web `golf2Views.test.ts` 5/5 en `mapAtlas.test.ts` 7/7 groen; `pnpm -r build` groen.
- **Live bewijs:** `/map` gaf 200 op desktop en 390px met 0 console/page-errors en `overflowX: false`; beide viewports tonen 19 prop-markers, 19 lijstitems, 5 zone-overlays en de "Live props 19"-toggle; klikken op een marker toont de echte staat in de lijst (bijv. "High filing cabinet · Cabinet · The Hearth Ring · Closed · 0 entries · 0 items · Unlocked zone · updated by seed"). Screenshots: `screenshots/map-desktop.png`, `screenshots/map-390.png`; volledige meting in `live-check.json`.

## Aanvulling 2026-12-29 — CI en live bounty-review

### CI

De repo en `origin/main` hadden geen bestaande CI-workflow (geen `.github`, geen workflows op GitHub). Daarom is `.github/workflows/ci.yml` nieuw toegevoegd: job `build` draait checkout, pnpm 10.34.10, Node 22, `pnpm install --frozen-lockfile`, daarna `npm run verify` en pas als die slaagt `pnpm -r build`. Een kapotte statische check stopt dus de build. De workflow is na de push uitgevoerd voor commit `d29b40f` en slaagde (`status: completed`, `conclusion: success`).

### Live bounty-review (testbounty id 4)

Uitgevoerd met `docs/evidence/klein-mauritius-golf2-20261228/live-bounty-demo.mjs`; ruwe responses en DB-rijen staan in `live-bounty-demo.json` (verdict PASS).

- **Testbounty vooraf aangemaakt in de live DB:** id `4`, titel `TEST - Golf 2 live demo (1 Ember, niet voor bezoekers)`, prompt met `Veilig om te sluiten; niet voor bezoekers.`, `status = open`, `created_day = 37`, `is_example = 0`, `reward_embers = 1`.
- **DB voor de review:** 3 bounties (ids 1–3, alle `open`, beloningen 18/24/15), 0 inzendingen, 0 rijen in `bounty_rewards`; testbounty id 4 had 2 nieuwe inzendingen: id 1 (`Live Demo`, `pending`) en id 2 (`Live Demo Twee`, `pending`), beide via `POST /api/v1/bounties/4/submit` met status 201.
- **Goedkeuring:** `POST /api/v1/bounties/4/review` met `{ submission_id: 1, decision: "approved", note: "Live golf 2 demonstration: one approved test entry, exactly one Ember paid. Test bounty; safe to close.", alder_reaction: "A small test that held its shape. The rain stays on the pond." }` gaf status 200. Respons: `bounty.status = fulfilled`, `submission.moderation_status = approved`, `reward = { bounty_id: 4, submission_id: 1, visitor_name: "Live Demo", amount_embers: 1, paid_at: "2026-12-29T00:32:34.525Z" }`.
- **Tweede goedkeuring geweigerd:** `POST /api/v1/bounties/4/review` met `{ submission_id: 2, decision: "approved" }` gaf status 409 met `error.code = BOUNTY_CLOSED`; inzending 2 bleef `pending` en er kwam geen tweede beloning bij.
- **DB na de review:** bounty 4 staat `fulfilled`; inzending 1 staat `approved` met de notitie hierboven en `reviewed_at = 2026-12-29T00:32:34.525Z`; inzending 2 staat nog `pending`; `bounty_rewards` bevat precies één rij: `id = 1`, `bounty_id = 4`, `submission_id = 1`, `visitor_name = Live Demo`, `amount_embers = 1`, `paid_at = 2026-12-29T00:32:34.525Z`; query op dubbele beloningen per bounty gaf een lege lijst.
- **Stand daarna:** de testbounty blijft staan als `fulfilled` met de duidelijke TEST-titel en reviewnotitie (veilig om te sluiten); de drie gewone starter-bounties zijn ongewijzigd open. De testbounty is niet verwijderd.

## Verificatie en deploy

- `npm run verify` → **40/40 checks passed** (nieuw `scripts/verify.mjs` + root-script; de repo had nog geen `verify`-script).
- `node docs/evidence/klein-mauritius-golf2-20261228/verify-live.mjs` → **PASS**, 0 failures, 8 pagina-metingen (map, developers, wants, bounties op desktop en 390px), alle 200, 0 console/page-errors, `overflowX: false`, plus API-controles; zie `live-check.json` en `screenshots/`.
- Deploy: backup van de live DB `backups/alders-hollow-20261229-012142-golf2.db` (integriteit `ok`) en bronarchief `backups/src-20261229-012142-pre-golf2.tar.gz`; daarna `git archive` van commit `94d28eb` (zonder de tracked TRELLIS-assets) naar `/home/tovieit/sites/alders-hollow`, remote `pnpm -r build` groen, `alders-hollow-server` en `alders-hollow-web` actief; de bekeken journaltail toonde geen foutregels. Live health: 200 `ok:true ready:true`.

## Open punten / beslissingen voor Merlijn

- **Besluit Merlijn:** `npm run verify` blijft (40/40) en staat nu als verplichte stap vóór de build in `.github/workflows/ci.yml`. De repo had geen bestaande workflow, dus deze workflow is nieuw aangemaakt; pas eventueel triggers of jobnaam aan.
- **Besluit Merlijn:** de `action_log`-CHECK blijft zoals hij is (guarded rebuild voor `want_plan`); er komt geen omweg via een bestaande bron.
- **Besluit Merlijn:** de live wereld heeft alle zones al ontgrendeld; het blokkeren van een gesloten zone blijft alleen lokaal in tests bewezen en is niet op de live site getest. Dit blijft zo.
- **Besluit Merlijn:** de developers-pagina blijft zoals hij is; er komt geen aparte golf 2-sectie bij.
- **Afgesloten op 2026-12-29:** testbounty id 4 is met een testnotitie gesloten (`status = closed`), waarbij de bestaande `bounty_rewards`-rij als bewijs blijft staan; de drie starter-bounties zijn ongewijzigd open. Bewijs: `docs/evidence/klein-mauritius-golf3-20261229/close-bounty-4.json`.
