# TRELLIS nachtronde 20 december 2026 (Deel A)

Status: loopt (gestart 03:25, herstart 03:30 met exacte maatmontage). Harde stop 10:00 Europe/Amsterdam.
Dit is het verslag van de TRELLIS-sessie. De Alder-sessie (Deel B) schrijft in `docs/evidence/alder-nacht-20261220/`.

## Werkwijze

- Wachtrij: `D:/alder-assets/night-20261220/queue.json` (17 modellen).
- Runner: `D:/alder-assets/tools/night_batch.py` (gebruikt `D:/alder-assets/tools/asset_pipeline.py`).
- Voortgang: `D:/alder-assets/night-20261220/state.json`, `models.jsonl`, `summary.json`; log `D:/alder-assets/logs/night-20261220.log`.
- Voorrang: een stap start pas als de gedeelde ComfyUI-wachtrij 40 s leeg is. Daardoor krijgt de item-forge worker (Alder's maker-jobs) altijd eerst de beurt; de worker draait buiten deze runner om en publiceert items via de live API.
- Volgorde: (1) open item-forge jobs (worker), (2) `building_smithy`, (3) teken-props (ezel, kunstmuur, tekentafel), (4) muziek-props (kalimba, handpan, framedrum, glockenspiel, ocarina), (5) bibliotheek-props (uilenboekenkast, leesplank, uilen-bibliotheek), (6) P2-scenery (bounty board, uitkijkleuning), (7) extra's (harp, canvassenrek, inktstel).
- Per model: stijlprompt uit `trellis-style.json` / `docs/trellis-style-guide.md`, SDXL-bronbeeld, TRELLIS.2-mesh, decimatie op budget, exacte maatmontage op de colliderbox, preview, controle, export.
- Controles vóór export: tri-budget, oorsprong op de grond, gecentreerd in X/Z, textuur ≤ 512, 1–4 materialen, geen externe images, geen node-transforms, maatafwijking binnen 8% (min 8 cm) van de doelmaat. Bij een fout: één herkansing met aangepaste prompt en seed 12346.
- Export: `apps/web/public/assets/trellis/<slug>.glb` + `previews/<slug>.png`, merge in `apps/web/public/assets/trellis/manifest.json` en `apps/server/config/trellis-manifest.json`; `building_smithy` zet ook `live_in_manifest` in `apps/server/config/building-interiors.json`.
- Publicatie: `D:/alder-assets/tools/publish_night_assets.sh` maakt eerst een back-up op de VPS en kopieert daarna de trellis-map en serverconfigs; `livecheck_trellis.py` controleert manifest, GLB's, previews en `/api/v1/health` live.
- `apps/server/test/interiors.test.ts` controleert niet langer een hardcoded aantal van 42 assets, maar `>= 42` plus unieke id's, zodat nieuwe TRELLIS-assets mogen groeien zonder de bestaande afspraken te verliezen.

## Stand (eind 09:20)

- Hoofdwachtrij: 17 van 17 klaar, 0 mislukt, 0 open (afgerond 08:51:36).
- Golf 2: `scenery_bounty_board` v2 (7241 tris, 3,0×2,8×0,56 m) en `glockenspiel` v2 (2819 tris, 0,6×0,9×0,55 m) klaar. De afgekeurde v1's (bounty-board-huisje, glockenspiel-kooi) staan in `D:/alder-assets/backups/` en zijn niet live.
- Manifest: 59 assets lokaal = live; alle 17 nieuwe GLB's en previews geven HTTP 200; livecheck `--all`: 59 assets, 0 fouten. De drie 404's uit de livecheck van de Alder-sessie (kalimba, frame_drum, handpan) zijn weg.
- Tests: `assetsManifest.test.ts` + `interiors.test.ts` 19/19 groen.
- Publicatie: 6 batches met back-up op de VPS (`~/backups/trellis-night-20261220-*`). Nieuwe bestanden in `apps/web/public` worden pas geserveerd na een herstart van `alders-hollow-web.service` (2 s); dat zit nu in `publish_night_assets.sh`.
- Item-forge: jobs 37–46 deze nacht klaar (totaal 46: 41 klaar, 5 mislukt, 0 open).
- Zie `eindrapport.md`, `livecheck-final.txt`, `http-final.txt`, `tests-final.txt` en de publicatielogs in deze map.
