# Vervolgronde Alder's Hollow — 20 december 2026 (avond)

Live: `https://alder.tovie.it.com`. Alle tijden UTC. Sluit aan op `docs/evidence/alder-nacht-20261220/`.

## 1. Props in de wereld (plaatsing + pariteit)

- **Plaatstabel:** `apps/server/config/trellis-placements.json` (14 rijen). `replace`: `drawing_table` → `atelier_drawing_table`, `owl_library` → `roost_bookshelf`, `reading_desk` → `roost_desk`. `add`: `easel`, `art_wall`, `canvas_stack`, `inkwell_set` in `atelier`; `harp`, `glockenspiel`, `kalimba`, `handpan`, `frame_drum`, `ocarina` in `sound_corner`; `bookcase` in `archive`.
- **Merge voor server en web:** `applyTrellisPlacements` in `packages/shared/src/interiors.ts`, gebruikt door `InteriorSystem`, `WorldLayout` en de webconfig (`interiorsConfig.ts`, `roomsV21.ts`).
- **Collision + interactiepunt:** alle 14 hebben een collider en minstens één `interact_with_prop`-interactie; `art_wall` en `inkwell_set` kregen na controle ook een blokkerende collider. Interactiepunten zijn bereikbaar vanaf de deuringang (`interiors.isReachable` en `roomPath` in de test).
- **Pariteitstest:** `apps/server/test/trellisPlacements.test.ts` faalt als een niet-gebouw/landmark/locatie-manifestasset niet in de wereldlayout of `/api/v1/world/layout` staat; `apps/web/test/trellisPlacements.test.ts` controleert dezelfde tabel in de webconfig.
- **Alder gebruikt de plekken:** de nieuwe interacties komen automatisch in zijn DecisionContext en `available_actions` (getest in `trellisPlacements.test.ts`). Live koos hij bv. `interact_with_prop` in het Archief (acties 5699 `rest_in_armchair`, 5701 `spin_globe`).

## 2. Duet en prop-reservatie

- **Code:** `apps/server/src/sim/MusicReservations.ts` (één leider, maximaal één volger per instrument; derde actor krijgt `reserved`), `WorldEngine` reserveert bij `play_*`/`compose_small_song`/`record_melody`/`patch_synth`, geeft vrij bij afloop/slaap, start Tik als follower met stagger `120000 / bpm` ms; `CompanionNpc` houdt Tik tijdens de duet staan. `ArtifactGenerator` ondersteunt nu `harp` en `with: "tik"` als tweede laag.
- **Testrun:** `apps/server/test/duet.test.ts` (7 tests) laat een volledige engine-run zien: Alder naar Sound Corner, `play_kalimba` met `with: "handpan"`, reservering `kalimba` leider `alder` + volger `tik` (offset 1429 ms bij 84 bpm), bezoeker geweigerd, na afloop vrij; artifact met 2 lagen (lead kalimba, accompaniment handpan). Server-suite: 426/426 groen.
- **Live logbewijs (eigen keuze `small_model`):**
  - Actie **5656**, 21:48:01 UTC, `compose_small_song`, `decision_source=small_model`, `llm_calls` **3056 accepted** (2853/239 tokens). `action_log.payload_json.music`: `instrument: "piano"`, `role: "leader"`, `duet: true`, `with: "tik"`, `follower: "tik"`, `follower_role: "follower"`, `follower_offset_ms: 2308`, `bpm: 52`, `reservation: {instrument:"piano", leader:"alder", follower:"tik", released_at_completion:true}`.
  - Artefact **347** "Sound patch: two small voices balancing against e…": 2 lagen, `piano` lead (15 noten) + `piano` accompaniment (9 noten, Tik), bpm 52, 21:48 UTC.
  - Actie **5191**, 15:09:12 UTC, `compose_small_song`, `small_model`, met `with: "kalimba"`: artefact **340** "Sound patch: one quiet duet for the cold", 2 lagen `piano:lead:14` + `kalimba:accompaniment:5`, bpm 58, Tik follower offset 2069 ms (payload in `duet-raw.txt`).
  - Ook 5189 (`handpan` + `tik`, artefact 339), 338 (piano + `tik`) en 5658 (piano + `tik`, artefact 348) staan live in de database.
- **Let op:** het live LLM had in deze avond periodek `network_error` (o.a. 2979, 22:16); de duetacties hierboven zijn niettemin als `small_model` opgeslagen en hebben eigen artefacten.

## 3. Tekeningen 304–310 en 312 opnieuw gepland

- **Script:** `apps/server/src/scripts/replanDrawings.ts` + `apps/server/src/brain/DrawingReplanner.ts` (idempotent; bewaart titel, motief, seed, datum en gekozen gereedschap; oude fallbackinhoud in `fallback_archive`; anti-repetitie via recente motieven/stijlen).
- **Run:** lokale kopie van de live DB, echt model `inkling-2-mini-sq-10` via `http://127.0.0.1:8080/v1`; rapport `replan.json`.
  - **Herplan (eigen tekenplan, `planner: "small_model"`):** 304 `owl (marker)` 18 ops, 305 `de moestuin na regen (stamp)` 18 ops, 306 `moon (stamp)` 9 ops, 307 `de piano in de klankhoek (stamp)` 16 ops, 308 `het offer-altaar (stamp)` 15 ops. Tokengebruik 1387–1393 prompt / 529–1000 completion, 19–35 s. Oude fallbackinhoud staat in `fallback_archive.content`.
  - **Eerlijk fallback gelabeld:** 309, 310 en 312 kregen geen plan (`drawing_plan_failed`, o.a. timeouts/leeg antwoord) en houden hun bestaande inhoud met `fallback_label: "procedural fallback (no model drawing plan)"`.
  - **Onveranderd:** 311 (al `small_model`) en de latere tekeningen (o.a. 317, 318).
- **Toegepast op live:** ja, na extra DB-backup `backups-live/alders-hollow-*-pre-replan.db`; titel, `created_at` en `seed` zijn gelijk gebleven.

## 4. Live build en screenshots (desktop + 390 px)

- **Script:** `docs/evidence/alder-vervolg-20261220/verify-live.mjs`. Eindrun: **77/77 pass, 0 fail** (`verify-live-final.txt`, `report.json`).
- **API:** alle 14 nieuwe props staan live met `has_collider: true` en minstens één interactie; geen ontbrekende props.
- **Kamers in de draaiende game:** atelier, sound_corner, roost en archive zijn op desktop (1440×1000) en mobiel (390×844) betreden via een gemockte `/api/v1/now`; alle nieuwe GLB's laden met HTTP 200; geen overloop (`scrollWidth <= innerWidth`); 0 page-errors en 0 console-errors.
- **Screenshots (`screenshots/`):** `atelier-{desktop,mobile}.png` (ezel, tekentafel, canvas, inkt), `sound_corner-{desktop,mobile}.png` (piano, glockenspiel, kalimba, handpan, harp), `roost-{desktop,mobile}.png` (uilenbibliotheek, leesbureau), `archive-{desktop,mobile}.png` (boekenkast), `artwall-drawing-{desktop,mobile}.png`, `artwall-music-{desktop,mobile}.png`. Desktop- en mobiele beelden zijn bekeken: de nieuwe props zijn zichtbaar in de 3D-kamer.

## 5. Checks, deploy en livecheck

- **Volledige checks:** shared typecheck 0, server typecheck 0, web typecheck 0; tests shared **47/47**, server **426/426** (63 bestanden), web **181/181** (24 bestanden); server-build 0, web-build 0.
- **Commits op `main` (auteur GekkeTovie, geen AI-vermelding):** `147e4e8` (plaatsing, duet, replanner), `d24dd47` (WorldLayout merge), `6b72dc0` (collider verhoogde props + tests); daarvóór nachtronde `5f4e27b`, `91c5152`, `05fbcae`, golf 2c–2l `d71bf56`…`86c67cd`, en TRELLIS-commits `6103b4e`, `256cc39`. **Geen remote geconfigureerd** (`git remote` is leeg), dus er is geen externe push mogelijk; alles staat op lokale `main`.
- **Deploy:** archief van `6b72dc0` naar VPS; backups vóór elke deploy in `backups-live/` (`*-pre-vervolg.db`, `*-pre-layout.db`, `*-pre-collider.db`, `*-pre-replan.db` plus src-backup); shared/server/web op de VPS gebouwd en beide services herstart; health `ok:true, ready:true` (world_day 12).
- **Livecheck:** `docs/evidence/alder-nacht-20261220/livecheck-nacht.mjs` → **44/44 pass, 0 fail** (`livecheck-final.txt`).

## 6. Open punten

- **Push:** geen git-remote ingesteld; push naar een externe remote kan niet zonder URL/credentials.
- **LLM-tunnel:** het kleine model valt live af en toe terug op `network_error` wanneer de desktop-watcher het model stopt (bij actieve desktopinvoer) of de tunnel niet meegaat. De duet- en tekenbewijzen hierboven zijn van momenten dat het model wel antwoordde.
- **Alder-loop:** de nieuwe props zijn opgenomen in zijn acties (`available_actions`/DecisionContext) en hij gebruikt ze; een langere live observatie van alle veertien plekken is nog niet afgerond.
- **Fallbacktekeningen:** 309, 310 en 312 blijven bewust als fallback gelabeld; een latere nieuwe planpoging kan ze alsnog opwaarderen met `--retry-failed`.

## Les

**Trigger:** je voegt een data-gedreven configuratie (zoals een placement-tabel) samen in een kamerlader en de unittests op die lader zijn groen. **Les:** controleer elke consument die dezelfde data apart inleest (hier `WorldLayout` naast `InteriorSystem` en de webconfig) en zet een test op de publieke API-payload (`/api/v1/world/layout`) plus een live smoke-check. Zonder die stap stonden de props wel in de kamerruntime maar niet in het layout-endpoint (27/49 live checks); na de merge in `WorldLayout` en de API-test ging het naar 77/77.
