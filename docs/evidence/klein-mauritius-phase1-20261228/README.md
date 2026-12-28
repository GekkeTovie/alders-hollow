# Klein Mauritius Phase 1 — art wall in The Ruins (local preview)

Date: 2026-12-28
Scope: local check only (no live deploy, no push). Code tested on branch `main` based on `a8581c2`.

## Setup

- Temporary SQLite DB in the system temp folder (`alder-artwall-qa`), seeded with 40 generated drawings assigned to `wall_slot` 1–40 through `V21Repository.assignWallSlot`.
- Local API: `127.0.0.1:8787` from `apps/server/src/index.ts` with `LLM_ENABLED=false`.
- Local web: `127.0.0.1:3000` next dev with `?debugInterior=archive`.
- Headless Chrome via Playwright (`playwright-core`, SwiftShader software GL), 1440×900.

## Result (observed)

- `GET /api/v1/world/art-wall` returned HTTP 200 with `capacity: 40` and `items: 40`, slots 1–40 (see `art-wall-api.json`).
- The browser fetched the route twice (mount + refresh), both HTTP 200 with 40 items (see `browser-check.json`).
- Canvas rendered, page in `THE RUINS / OLD CELLAR`, 0 console errors and 0 page errors.
- Screenshot with HUD: `art-wall-archive.png`; with UI hidden: `art-wall-archive-clean.png`.
- In the clean screenshot all 40 frames are visible and clear of props:
  - 15 frames (3 columns × 5 rows) left of the bookcase (`archive_bookcase`, x -3.2..-1.6).
  - 25 frames (5 columns × 5 rows) right of the tall filing cabinet (`archive_shelf`, x -1.3..1.3).

## Issue found and fixed during this check

An earlier layout (4 columns × 5 rows left of the cabinet, slots 1–20) looked fine in unit tests but in the world the right two columns were partly hidden behind the runtime `archive_bookcase` prop, which is added from `apps/server/config/trellis-placements.json` and sits at x -3.2..-1.6 on the north wall. The rows also touched because the 6 cm frame border made the outer frame 0.44 m with a 0.43 m row pitch.

Fix:
- `apps/web/src/lib/wallArt.ts`: slots 1–15 on the left (3 columns, x = -4.56 + col·0.50), slots 16–40 on the right (5 columns, x = 1.82 + col·0.66), y = 1.26 + row·0.43.
- `apps/web/src/scene/WallArtBoard.ts`: 2 cm frame border (outer 0.42 m), inside the 0.43 m row pitch.
- `apps/web/test/wallArt.test.ts`: asserts clearance from both wall props and the block split (1–15 left, 16–40 right).

## Not checked here

- The live site was not touched or viewed.
- Only the archive interior at one camera position was viewed; other rooms and mobile sizes were not rechecked for this change.
