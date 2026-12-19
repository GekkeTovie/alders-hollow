# Sessie A — visuele ronde 19 december 2026

Waarheid: live https://alder.tovie.it.com. Werkbranch `sessie-a-20261219`, samengevoegd in `main`; auteur GekkeTovie.

## X0 — main en live gelijk

- `site-rework-20261219` is samengevoegd in `main` (merge `3aedb91`), samen met de drie main-commits (focus, bounty board, deuren) en de llama.cpp-docs/scripts. `focus.test.ts` blijft groen (7/7); `enter_building` en `exit_building` zijn toegevoegd aan de toegestane beweegacties tijdens een focussessie.
- Live gedeployed met backup (`backups/alders-hollow-*-pre-x0.db`, `backups/src-*-pre-x0.tar.gz`) en opnieuw gebouwd op de VPS. Let op: een deploy-tar mag geen geneste `node_modules` bevatten.
- Live HTTP na X0: `/`, `/brain`, `/memories`, `/wants`, `/bounties`, `/admin`, `/developers` = 200; `/facts` = 307; `/models`, `/altar` = 404; `/api/v1/now` geeft `time_scale: 3`; `/api/v1/health` = ok.

## Besluiten van Merlijn

1. **Klok 3×** — gehouden, niets aan veranderd.
2. **Browsertitels** — per route een `layout.tsx` met metadata: Brain MRI, Memories, Wants, Bounties, Admin, Developers, Map. Live gecontroleerd in `<title>`.
3. **Admin-bronnen** — `/admin` toont nu 17 bronnen, inclusief `/api/v1/crafting`, `/api/v1/economy`, `/api/v1/world/layout` en `/api/v1/world/space`.
4. **Bounties seed** — ontwerp klaar voor lege, gevulde, ingezonden en goedgekeurde staten; de seed zelf hoort bij sessie B. Live staat de pagina nu nog op de eerlijke lege staat (`0` bounties).
5. **Legacy scripts** — `focusTrace.ts` compileert weer sinds de focus-sessies in `WorldEngine` zitten en is niet langer uitgesloten in `apps/server/tsconfig.json`. `LearningLibrary.ts` was niet geïmporteerd, verwees naar niet-bestaande shared-symbolen en is verwijderd.

## Ontwerp (field atlas)

- **Systeem** (`globals.css`, `Ui.tsx`, `PageVisuals.tsx`, `SiteHeader.tsx`, `SiteFooter.tsx`, `template.tsx`): warme obsidiaan/perkament/messing-basis, één kaartstijl, leesbare labels, geen blauw-violette glow-blobs; `LoadingBlock` is een skeleton in de vorm van de inhoud; rustige route-overgang; `prefers-reduced-motion` zet animaties uit.
- **Header/footer**: alle 7 navitems zichtbaar op 390 px (wrap-grid, geen afgekapte items), touchdoelen ≥ 44 px; footer en wereldmenu linken nu ook naar `/map`.
- **Brein** (`BrainAtlas.tsx`, `BrainMriView.tsx`, `brainLayout.ts`): anatomische linedrawing van het uilenbrein (hemisferen, gyri, cerebellum, hersenstam, oorpluimen), 10-staps buitenring met actief station, 12 nodes geprojecteerd op de plaat, Feelings-core gekoppeld aan energie/mood, The Town aan de hersenstam, callout met zichtbare leader line, 3D-diepteschakelaar. Op 1440×900 staat de plaat binnen het eerste scherm (svg top 228 px, bottom 793 px); op 390×844 plaat boven, lijst eronder, geen overloop.
- **Memories**: recall garden met gestapelde 30-daagse strip, eerlijke uitleg bij een jonge wereld (dashed dagen = echte nul), overvolle bedden krijgen een waarschuwing, lege bedden uitleg, geen statcard-quartet, eviction log en "how Alder remembers".
- **Wants**: maker-werkbank met stilstaande blueprint (geen shimmer), ledger-strip, rijke lege staat en aparte staten voor pending/granted/declined.
- **Bounties**: prikbord met perkamenten briefjes, messing tellers, lege staat, open/fulfilled/closed, entry-formulier en polaroid-galerij voor goedgekeurde inzendingen.
- **Admin**: 1824 px hoog op desktop in plaats van ~13.303 px; 17/17 healthgrid, sticky index, inklapbare secties (standaard dicht), zoeken/filter, raw JSON standaard dicht met Copy JSON en "Copied"-feedback.
- **Developers**: sticky inhoudsopgave, inklapbare endpoints met methode/pad, filters, kopieerfeedback, request-flow-diagram, `Test connection` ≥ 44 px, leesbare notities.
- **Map** (`/map`): field-atlas-kaartplaat met AVIF/WebP (19–92 KB in plaats van 2,26 MB PNG), echte `/api/v1/world/layout`-data (17 plaatsen, 8 kamers), markers, legenda, detailpaneel, links terug naar de wereld.

## Bewijs

- Typecheck: `pnpm -r typecheck` groen. Web-tests: 20 bestanden, 151/151 groen. Server `focus.test.ts`: 7/7 groen. Build: `pnpm -r build` groen (lokaal en op de VPS).
- Live HTTP: `/`, `/brain`, `/memories`, `/wants`, `/bounties`, `/admin`, `/developers`, `/map` = 200; titels per pagina kloppen; `/facts` = 307; `/models` = 404.
- Browser (Chromium, live): 1440×900 en 390×844. `scrollWidth` gelijk aan `clientWidth` op alle gecontroleerde pagina's; geen consolefouten (alleen Next.js CSS-preload-waarschuwingen); tijdens de herstart zag ik kort 502 op `/ws/world`, daarna niet meer; de WebSocket-upgrade geeft weer frames.
- Touchdoelen: geen klikbare elementen < 44 px in de hoofdacties op brain (390), wants, bounties, admin, developers, map; na de laatste aanpassing zijn ook de legenda-links op memories 44 px.
- Screenshots in `docs/screenshots/sessie-a-20261219/`: `before-memories-desktop.png`, `after-{brain,memories,wants,bounties,admin,developers,map}-{desktop,mobile}.png`. Let op: de browser-screenshot is 1280×720 gecropt; de layout is gemeten via viewport-eigenschappen.

## Niet live gecontroleerd / open

- `/facts` (307 → `/`) en `/library` vallen onder sessie B; nog geen publieke pagina.
- De 3 seed-bounties van sessie B zijn nog niet live; de gevulde, ingezonden en goedgekeurde staten zijn daarom nog niet met echte data in de browser gezien.
- De grant/decline-actie op Wants en het indienen van een bounty-entry zijn niet in de browser ingediend (geen mutatie op live data).
- Reduced-motion is in CSS gewaarborgd, niet apart in de browser geëmuleerd.
