# Alder's Hollow dichter bij Pino's World — bewijs (24 december 2026)

Bron: `docs/PINO-VERGELIJKING-20261224.md` (feature-matrix met bron-URL's). Live: `https://alder.tovie.it.com`.

## Pino's World gecrawld (24 december 2026)

- Firecrawl-scrape van `https://pinos.world/facts`, `https://pinos.world/brain`, `https://pinos.world/memories`, `https://pinos.world/shop` en `https://pinos.world/what-ships-next`; `https://pinos.world/developers` en de andere pagina's via gewone HTTP (`raw/`).
- Publieke API's met gewone HTTP opgeslagen in `raw/`: `/api/v1/now`, `/api/v1/feed`, `/api/v1/who`, `/api/v1/mind`, `/api/v1/memories`, `/api/life?npc=victor`, `https://sim.kiwiexe.fun/api/maker`, `https://sim.kiwiexe.fun/api/purse`.
- Live Alder-stand van vóór de wijziging in `live/` (24 dec 10:27–10:30 UTC).

## Gebouwd in deze ronde (commit `a9bad4e`)

### 1. Winkel + beurs (Pino: shop + purse/saving goal)
- `apps/server/src/sim/WinkelEngine.ts`, `apps/server/config/winkel.json`, migratie `apps/server/src/db/migrations/20261224_winkel.sql` (tabel `winkel_sales`, unieke `artifact_id`), `EconomyEngine.recordVisitorSale()`.
- Endpoints: `GET /api/v1/shop`, `GET /api/v1/purse`, `POST /api/v1/shop/claim` (strikte validatie, 12 Ember per prent, rate limit per IP, 409 `SOLD_OUT` bij een tweede claim, verkoopregel in het Ember-grootboek, broadcast `economy_updated`).
- Pagina `/winkel` met beurspaneel (doel "A brass spyglass for The Roost", 500 Ember, voortgang, "Put by"), one-of-one prentkaarten met tekeningpreview, claimformulier, "Weg — naar <naam>" en "Just gone".
- Tests: `apps/server/test/winkel.test.ts` 7/7 (lege winkel, lijst, claim + ledger/invariant, 409 dubbele claim, 404/400, doel bereikt, 429 rate limit); `apps/web/test/winkel.test.ts` 6/6.

### 2. Dagboek & kompas (Pino: diary + compass/soul)
- Publieke pagina `/dagboek` (`apps/web/src/app/dagboek/page.tsx`, `apps/web/src/components/DagboekView.tsx`), op de bestaande `GET /api/v1/artifacts?kind=diary|compass`; nieuwste dagboekblad en kompasvraag, dagboekarchief, kompasgeschiedenis, creaties-galerij met tabs All/Drawings/Music/Code (bestaande `ArtifactGallery`/`ArtifactViewer`).
- Tests: `apps/web/test/dagboek.test.ts` 4/4.

### 3. How Alder works op `/facts` (Pino: `/facts` met live cijfers en ruwe data)
- `apps/web/src/app/facts/page.tsx` (geen redirect meer), `apps/web/src/components/FactsView.tsx`, `apps/web/src/lib/facts.ts`; link in `SiteFooter`.
- Toont live uit `/now`, `/facts`, `/who`, `/feed?limit=10` en `/purse`: model-calls, tokens, aandeel zonder model, geleefde dagen, acties vandaag, beurs; de 4-stappen-beslisloop; wat het model beslist en wat deterministisch is; laatste moves met reden en bron; karakterblad gelockt/zelf-toegevoegd; dag/nacht; winkel/beurs; weer als stemming-modifier (geen munt); wie hem draait; 13 ruwe-data-links naar de publieke API's.
- Eerlijke status: als er geen `small_model`-bronnen zijn, toont de pagina dat het model nu geen keuzes levert en dat Alder op queued/autopilot/fallback doorgaat.
- Docs/tests bijgewerkt (`BLUEPRINT.md`, `README.md`, `docs/API.md`, `docs/HELP-EN-WERELD.md`, `apps/server/test/docsConsistency.test.ts`, `apps/web/test/facts.test.ts` 5/5).

## Checks (lokaal op `main`, na alle wijzigingen)

- Shared build 0, server build 0, web build 0; typechecks shared/server/web 0.
- Tests: shared **47/47** (7 bestanden), web **211/211** (28 bestanden), server **436/436** (64 bestanden, exit 0).
- Gerichte tests: winkel 7/7 + docsConsistency 7/7 + economy, web winkel 6/6 + dagboek 4/4 + facts 5/5, developerDocs 6/6.

## Live stand

- Gedeployed vanaf `a9bad4e` met `git archive`; backups op de VPS: `backups-live/alders-hollow-20261224-115756-pre-pino.db` (13 MB) en `backups-live/src-20261224-115756-pre-pino.tar.gz`.
- Beide user-services actief; health `{ok:true, ready:true, world_day:23}`.
- Live GET's: `/api/v1/shop` 200 (48 prenten beschikbaar, 0 verkocht, eerste `Schets: de moestuin na regen`, prijs 12 Ember), `/api/v1/purse` 200 (`balance: 384`, doel 500, `remaining: 116`, `progress: 0.768`, `reached: false`), `/api/v1/facts` 200, `/api/v1/memories` 200 (35 actieve, 10 gearchiveerd), `/api/v1/mind` 200, `/api/v1/who` 200, diary/compass 200.
- Live `POST /api/v1/shop/claim` met een onbekend `artifact_id` gaf 404 `NOT_FOUND` (geen data-effect). Een echte claim op productie is bewust niet uitgevoerd; die route is lokaal met een test-DB bewezen.
- Browserronde (`verify-live.mjs`, `verify-live.json`, screenshots in `screenshots/`), 3 pagina's × 1440×900 en 390×844:
  - `/winkel` (h1 "Alder's Winkel"), `/dagboek` (h1 "Alder's diary & compass"), `/facts` (h1 "How Alder works"): alle 6 weergaven HTTP 200, **0 consolefouten, 0 paginafouten, 0 mislukte requests, 0 horizontale overloop, 0 touchdoelen onder 44 px**.
  - `/winkel` toont beurs 384/500 Ember (77% saved, 116 to go), 48 prints on the shelf; op mobiel opent "Take this print · leave 12 Ember" een formulier met invoerveld 324×44 en knop 44 hoog (`winkel-mobile-form.png`); formulier is niet verstuurd.
  - `/dagboek` toont Diary — Day 23 en Compass — Day 23, 20 dagboekpagina's en de creaties-tabs; `/facts` toont live cijfers (model calls 31, 0 tokens, 100% moves zonder model, 23 dagen, 405 acties, 384 Ember) en de offline-melding voor het model.
- Live LLM-status tijdens de meting: `model_calls_today: 31`, `zero_llm_share_24h: 1`, bronnen 24 u queued 1022 / autopilot 665 / fallback 579, `last_success_at: null`, geen `small_model`-bronnen. `/facts` toont dat eerlijk.

## Open punten

- Live LLM geeft geen keuzes tijdens PC-gebruik (open infra-/productbesluit; buiten repo).
- Winkel/beurs werkt in Ember; geen echte betaling, verzending of printproductie. Echte claim op productie niet uitgevoerd (zou de economie wijzigen).
- Karakterblad-wijzigingslog is beperkter dan Pino's log met reden per regel; de 6/30-mechaniek klopt.
- Ogen/vision, meerdere NPC-minds en extern publiceren zijn bewust niet gebouwd.
