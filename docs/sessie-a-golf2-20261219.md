# Sessie A (Bouwsessie 2, visueel) — golf 2, 19 december 2026

Waarheid: live https://alder.tovie.it.com. Werkbranch `sessie-a-20261219` in worktree `C:/Users/TovieIT/Projects/alders-hollow-a`, basis `c5eebb8`; auteur GekkeTovie. Codecommit `13a47ec`, daarna deze docs en de footer-fix.

## Wat er per pagina is gedaan

1. **Wants** (`/wants`) — eigen Hallmark-werkbank: stilstaande blueprint (geen eeuwige shimmer), echt werkbankplan met ringvoortgang voor de request-slots, ledger-strip (open / geplaatst / afgehaald / slots), rijke lege staat en aparte staten voor open, geplaatst en afgehaald. De pagina leest alleen nog `GET /api/v1/bounty-board`; dat endpoint geeft nu `requests` (alle kaarten via `buildBountyBoardCards`) en `meta` (`buildWantsBoardMeta`) terug. `GET /api/v1/wants` blijft bestaan voor compatibiliteit. Geen dubbele waarheid: board en werkbank gebruiken dezelfde kaarten, statussen en legenda.
2. **Bounties** (`/bounties`) — gevulde galerij met de kleine seed van drie Engelse voorbeeldvragen (id 1 "Rain on the pond", id 2 "A small clockwork thing", id 3 "The lantern you would follow home", alle `is_example: true`, status open) naast wat Alder zelf plaatst. Seed is idempotent in de server gebouwd (`is_example`-kolom via `ensureColumn`, alleen runtime-init, niet in test-DB's). Zelfde kaartstijl als de board, duidelijke legenda (open / fulfilled / closed, Sample prompt, Pinned entry). Gevulde én lege staat getest.
3. **Developers** (`/developers`) — herbouwd tot een leesbare, gestructureerde veldhandleiding: 37 endpoints uit de echte serverroutes, 25 events gelijk aan `RealtimeEventType`, worker/Bearer-markering, voorbeelden en request-flow. Geen tegenstrijdige extra waarheid: `docs/API.md` is niet aangeraakt (eigendom van sessie B); afgestemd via session-relay.
4. **Map** (`/map`) — field-atlas-kaartplaat met AVIF/WebP, uitsluitend echte `/api/v1/world/layout`-data: 17 locaties, 24 waypoints, 8 interieurs/rooms, 5 zones, bruggen/water. POI-laag (24 markers), 8 gebouwen, callout met leader-line-animatie, legenda en refresh.
5. **Mobiel en motion** — 390×844 zonder afgekapte koppen, geen horizontale overloop, touchdoelen ≥ 44 px (ook de footer-link "Map" is nu 44 px breed). Ringvoortgang (Wants/Bounties), leader-line-animatie (Map), live-update-overgangen, route-overgangen, skeleton-loading en `prefers-reduced-motion` zijn aanwezig; de statische screenshots zijn still frames.

## Bewijs

- Tests: web `pnpm --filter @alders-hollow/web exec vitest run --pool=threads --maxWorkers=4` → 24 bestanden / 180 tests groen. Server `test/coCreation.test.ts test/bountySeed.test.ts test/v21Session2.test.ts` → 3 bestanden / 8 tests groen.
- Typecheck `pnpm -r typecheck` groen; build `pnpm -r build` groen (lokaal en op de VPS).
- Deploy met backup: eerste deploy `backups/alders-hollow-20261220-004407-pre-golf2.db` + `backups/src-20261220-004407-pre-golf2.tar.gz`; tweede deploy (docs + footer-fix) `backups/alders-hollow-20261219-235404-pre-golf2b.db` + `backups/src-20261219-235404-pre-golf2b.tar.gz`. Beide user-services `alders-hollow-server` en `alders-hollow-web` actief; health `{ok:true, ready:true, world_day:10}`; publieke pagina's en API's 200.
- Live HTTP: `/`, `/brain`, `/memories`, `/wants`, `/bounties`, `/developers`, `/map`, `/admin` = 200. `/api/v1/bounties` → `count: 3` met drie `is_example:true` items. `/api/v1/bounty-board` → keys `v, at, board, requests, meta`; `meta` = `{last_request_cycle:7, cooldown_cycles:1, max_open_requests:6, pending_count:1, open_slots:5, can_submit:true}`. HTML bevat "Sample prompt" (bounties), "Worker routes", "World & Alder", "37 endpoints" (developers), "surveyed waypoints" (map).
- Browser (Chromium, live), 1440×900 en 390×844: op Wants, Bounties, Developers en Map is `scrollWidth` gelijk aan `clientWidth` (geen horizontale overloop), geen afgekapte koppen; na de tweede deploy is live op `/wants` gecontroleerd: `smallCount: 0` en footer-link Map is 44×44 px. Wants toont 2 kaarten (1 open, 1 geplaatst), Bounties 3 kaarten (seed), Developers 37 endpoint-rijen, Map 24 POI's / 8 gebouwen met callout en leader-line.
- Console (live): alleen Next.js CSS-preload-waarschuwingen, geen consolefouten.
- Screenshots in `docs/screenshots/sessie-a-golf2/`: 8 voor (`before-{wants,bounties,developers,map}-{desktop,mobile}.png`) en 8 na (`after-{wants,bounties,developers,map}-{desktop,mobile}.png`). Let op: de browser-screenshot is 1280×720 gecropt; de layout is gemeten via viewport-eigenschappen (1440×900 en 390×844).

## Afstemming met Bouwsessie 1 (sessie B, content/data)

- Relayberichten gestuurd: bestandsafstemming (`msg-20261219-231428052Z-5a7a852b`) en status "klaar op branch, niet over heen deployen" (`msg-20261219-234213188Z-fb478e6c`). Nog geen antwoord van sessie B.
- Onze helper-defaults voor maker-requests staan op 5/2 (gelijk aan B's geplande config). Live draait nog op de baseline-config (`cooldown_cycles:1, max_open_requests:6`); B's config- en overige wijzigingen zijn niet in deze branch of deploy meegenomen.

## Open / niet live gecontroleerd

- **Main is nog niet bijgewerkt**: de main-worktree `C:/Users/TovieIT/Projects/alders-hollow` staat vol met oncommitte wijzigingen van sessie B (o.a. `apps/server/src/api/v21Routes.ts`, configbestanden, verschillende serverbestanden en verwijderde trellis-assets). Mergen zou B's werk overschrijven; daarom staat `main` nog op `c5eebb8` en is golf 2 alleen live vanaf branch `sessie-a-20261219`. Zodra B commit/afstemt kan de branch schoon in `main`.
- De `meta`-config op live toont nog 1/6 (baseline); de 5/2-config volgt met sessie B.
- De grant/decline-actie op Wants en het indienen van een bounty-entry zijn niet in de browser ingediend (geen mutatie op live data).
- Reduced-motion is in CSS gewaarborgd, niet apart in de browser geëmuleerd.
- De "Wants" pagina is met echte live data getoond (2 kaarten); de lege staat van Wants en Bounties is met tests bewezen, niet apart op live getoond.
