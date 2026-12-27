# Alder's Hollow — pad authorship, print export, Ember Bank, and Obscura learning loop

Date: 27 December 2026 (late round). Live site: `https://alder.tovie.it.com`.

This folder contains the evidence for the three requested units:

1. Alder as maker: pad plans, saved strokes, provenance, print-ready SVG/PNG, print check, shirt mockup, Winkel link and royalty proposal.
2. Ember Bank: a real building with interior and props, deposit, balance, savings goal and a local order action.
3. Obscura reading loop: approval-gated topic requests, allowlist, rate limit, CDP fetch, facts/words stored with URL and date, and use in Alder's speech.

## Evidence by requirement

### 1a. Alder draws with saved strokes and provenance

- Live drawings by Alder (small model) appeared after the deploy:
  - Artifact `853`: `Schets: de nachtmarkt met lantaarns (marker)`, created `2026-12-27T23:44:33.888Z`, planner `small_model`, tool `marker`, 20 shapes.
  - Artifact `854`: `Schets: lantern (stamp)`, created `2026-12-27T23:46:09.910Z`, planner `small_model`, tool `stamp`, 14 shapes.
- Each drawing has a provenance record with author `Alder`, seed, motif, tool, tool list, palette, style, timestamp and planner. See `live/live-drawings-20261227.json`.
- The live action trace shows Alder chose `draw_small_sketch` at the atelier with source `small_model` and model `inkling-2-mini-sq-10`: `live/drawing-854-trace.txt`.
- The UI shows the authorship record: `screenshots/drawing-export-mockup.png` (author Alder, tool stamp, motif lantern, seed 3844407419, source "planned by Alder (small mode)").
- Offline pad planner path: `apps/server/src/brain/PadPlanner.ts`, `DecisionWorker.prepareDrawingMoves` (planner `pad_rules` when the drawing model is unavailable), `ArtifactGenerator` and tests `apps/server/test/drawingExport.test.ts`. The offline sample (`drawing/`) has full provenance `planner: pad_rules`.

### 1b. Print-ready export

- Export endpoints: `GET /api/v1/artifacts/:id/export.svg`, `GET /api/v1/artifacts/:id/export.png`, `GET /api/v1/artifacts/:id/print-check`.
- Live exports from artifact 854: `live/alder-854-export.svg`, `live/alder-854-export.png` (1800 x 1800 px, 300 DPI `pHYs` 11811 ppm, transparent background, 6 x 6 in print area, 0.5 in safe margin), and `live/alder-854-print-check.json`.
- Live UI export, print check and light/dark shirt mockup: `screenshots/drawing-export-mockup.png`. Standalone mockup from the live export: `screenshots/shirt-mockup-light.png`, `screenshots/shirt-mockup-dark.png`.
- Print check works and gives real guidance: live artifact 854 reports 2 issues (thin 0.238 mm stroke and 2 shapes crossing the safe margin). The pad-rules sample in `drawing/` has `print-check.json` green (`ok: true`) and its own light/dark mockups. This is a known follow-up: pad-plans pass the check, while older small-model op plans can still trip the check.

### 1c. Alder's Winkel and sale

- Live shop: 48 one-of-one prints, purse total 436/500 Ember, goal "A brass spyglass for The Roost". See `live/shop.json`, `live/purse.json`.
- Winkel page: `screenshots/winkel.png`.
- Existing `economy_ledger` and Winkel claim paths remain; the royalty proposal is in `docs/AUTHORSHIP-AND-LICENSE.md` (2 Ember per 12 Ember print, or 10% / about EUR 2.50 on a real tee; current shop credits the full 12 Ember with no royalty split). Price/royalty is left for Merlijn to confirm.

### 1d. The Ember Bank building

- New location/waypoint overlay: `apps/server/config/bank.json`; interior `apps/server/config/interiors/bank.json`; collision and exit trigger in `config/collision-world.json`; GLB props under `apps/web/public/assets/models/interiors/bank/`.
- Actions: `deposit`, `check_balance`, `set_savings_goal` in the bank interior; exterior location actions `visit_bank`, `inspect_vault_door`, `save_at_counter`, `read_bank_ledger`.
- Fixed during live verification: `TownScene.tsx` read the raw `town-layout.json`, so the 3D bank did not render and camera focus ignored it. It now applies `applyBankOverlay` (commit `fd7dbb2`). Live exterior `screenshots/bank-exterior.png` shows the building with the sign "The Ember Bank"; live interior `screenshots/bank-interior.png` shows the counter, vault, sign, lights and props.
- Live deposit proof: `POST /api/v1/bank/deposit` of 25 with worker token at `2026-12-27T23:25:42.830Z`. Ledger row 1 in `live/bank-ledger.txt`; state in `live/bank-state.txt`: savings 25, goal "A brass spyglass for The Roost", target 500; public API `live/bank.json`: total 436, savings 25, spendable 411.

### 1e. Order action

- `POST /api/v1/bank/order` exists and is covered by `apps/server/test/bank.test.ts` (local tests green). The live order action was not run to avoid creating a real order on the live account; no external payment or shipping is implemented.

### 1f. Authorship, license and choices

- `docs/AUTHORSHIP-AND-LICENSE.md` records that the art belongs to GekkeTovie and sets the shirt license terms; it also records prototype garment, print area, price and royalty advice. `docs/LEARNING-BROWSER.md`, `docs/API.md`, `docs/DEPLOYMENT.md` and `docs/HELP-EN-WERELD.md` are updated.

### 2a. Obscura on the VPS

- Obscura v0.3.0 runs as `obscura.service` on `127.0.0.1:9222` on the VPS; only the learning worker reaches it through `LEARNING_CDP_URL`. Service checks: `obscura/vps-service-check.txt`, `obscura/vps-setup.txt`.

### 2b. Approval-gated reading loop

- Live request 1: topic `honey bees`, URL `https://simple.wikipedia.org/wiki/Honey_bee`, requested as Alder, approved and learned. Worker log `live/worker-log.txt`:
  - `request_picked` 23:25:56.936Z
  - `page_fetched` 23:25:58.033Z
  - `note_stored` 23:25:58.053Z, note 1, 8 facts, 8 words
- Stored note includes source URL and date: `live/learning_notes.json`, `live/learning_requests.json`, `live/learning_browser.json`. Admin UI: `screenshots/admin-learning.png`.

### 2c. Safety

- Allowlist and blocklist are enforced by the learning engine. Blocked domain test on live: `POST /api/v1/learning/requests` with `https://www.facebook.com/page` returns HTTP 403 `BLOCKED_DOMAIN` (`live/blocked-domain.txt`).
- Pages are read as data only; the worker has no accounts, forms, purchases or posting. Rate limit and open-request limit (3) are enforced. Prompt stays within budget: `learning_browser.json` shows `prompt_chars` 699 / 700.

### 2d. Use in Alder's speech without prompt bloat

- All 8 learned words were used by Alder (`learning_words.json`: `used_count` 1 for female, drones, workers, mating, fossil, species, queen, honey).
- Live action rows show learned lines in Alder's speech, e.g. `play_piano` at 23:33:34Z and `rest_at_roost` at 23:42:14Z (`live/speech-proof.txt`).
- Offline/fallback: requests, worker, extraction and speech line consumption work without the live LLM; `WorldEngine` consumes the next unused learned line on the next non-sleep action. Tests cover the offline path.

### 2e. Checks

- Server typecheck + full suite: 67 files, 465 tests passed.
- Web typecheck + full suite: 30 files, 216 tests passed.
- See `live/tests.txt`.

## Commits

- `560bcc9` Add Alder pad authorship and print export, the Ember Bank, and the Obscura reading loop
- `299d65f` Let Alder use a freshly learned word in his next spoken action
- `af6684c` Speak a learned word on the next completed action
- `d67b8ac` Add debugInterior URL preview for inspecting live interior rooms
- `1b9ebc8` Place debugInterior preview after the initial camera mode
- `a3d8e62` Add debugLocation URL preview for framing an exterior building
- `fd7dbb2` Render the Ember Bank overlay in the 3D town scene
- `04a362d` Add live evidence and completion lesson for pad, bank and Obscura round

All commits use author GekkeTovie and no AI attribution. The three dirty files from the other session (`apps/server/config/town-layout.json`, `docs/evidence/alder-nacht-20261220/trace.jsonl`, `docs/evidence/alder-nacht-20261220/livecheck-golf2c.txt`) were not touched or staged.

## Live state at handoff

- Site healthy: `/api/v1/health` -> `{ok:true, ready:true, world_day:34}`.
- Bank: total 436, savings 25, spendable 411; goal 25/500 (5%).
- Learning: request 1 learned; note 1 has 8 facts and 8 words with URL and date; 8 words used in speech; prompt 699/700 chars; blocked domain returns 403.
- Drawings: live artifacts 853 and 854 exist with provenance and live exports. Shrine offerings 9 and 10 posted during testing are still `pending`; they were not processed by the worker in this window.
- Services on VPS: `alders-hollow-server`, `alders-hollow-web`, `obscura`, `alders-hollow-learning` active.

## Notes and open choices for Merlijn

- Confirm shirt price, royalty per sale and which garments to produce (recommendation in `docs/AUTHORSHIP-AND-LICENSE.md`: EUR 24.95 tee, 2 Ember per print or 10% / about EUR 2.50 on a real tee).
- The live LLM created drawings 853/854 with `planner: small_model`; its plan trips 2 print-check warnings. Recommend making pad-rules the default print planner (or normalizing small-model plans before saving) for future sale-ready art.
- The bank exterior screenshot uses `?debugLocation=bank` and the interior uses `?debugInterior=bank`, both added as debug preview parameters matching existing debug hooks; normal play uses the live mini-map and the door.
