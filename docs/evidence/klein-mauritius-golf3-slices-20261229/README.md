# Golf 3 slices — live evidence (2026-12-29)

Three slices on top of the two-hand feature, each with local checks and live proof on desktop 1440×900 and mobile 390×844. A console error, page error, failed request or browser 4xx/5xx response is a hard fail.

## Step 1 — visible 3D movable props and hat

- Commit `d4cf141` (code), `02fce76` (evidence).
- Models: `apps/web/src/scene/MovableProps.ts` renders a brass cup, paper lantern, spare hat and the Roost letter board as named Three.js meshes. Ground props use `surfaceHeightAt`; carried props follow Alder's left/right hand offsets; a worn hat follows the `alder-head` offset.
- Local checks: `apps/web/test/movableProps.test.ts` (3/3 at that step), web typecheck, `npm run verify` 54/54.
- Live proof: `verify-step1.mjs` → `step1-live.json` / `step1-live-output.txt` → PASS.
  - Desktop and 390px: all three props reported by `window.__alderMovableVisuals`; cup in left hand, lantern in right hand, hat on Alder's head, hat in hand again, disconnect drops hands.
  - Placed cup visual x/z matched `world_props_state`.
  - Roost orbit screenshot shows the resting props in the scene.
  - Console/page errors and failed requests: none.
- Screenshots: `screenshots/step1-home-desktop.png`, `screenshots/step1-home-390.png`, `screenshots/step1-roost-props.png`.

## Step 2 — Alder walking distance for pickup and place

- Commit `329e886` (code), `65787d9` (evidence).
- `HandsService` now takes Alder's live position and enforces `HANDS_REACH = 4.5` m on pickup and place; too far returns `too_far` → HTTP 409 `TOO_FAR`. `HandsView` exposes `alder` and `reach`; the HUD shows the reach line and the clear message "Alder is too far away…" (local pre-check avoids a browser 409 console entry; the server guard still enforces it).
- Local checks: `apps/server/test/hands.test.ts` 9/9 (including unit + route `TOO_FAR`, boundary at 4.5 m allowed, held prop stays in hand), `pnpm -r typecheck`, `npm run verify` 55/55.
- Live proof: `verify-step2.mjs` → `step2-live.json` / `step2-live-output.txt` → PASS.
  - Desktop and 390px: hands view reports `alder` (-34.1, 24.7) and `reach` 4.5; the farthest prop (hat at 67.8 m) is refused with the clear message and hands stay empty.
  - Direct API boundary: pickup of the far prop returns 409 `TOO_FAR` with the 4.5 m message.
  - Console/page errors and failed requests: none.
- Screenshots: `screenshots/step2-too-far-desktop.png`, `screenshots/step2-too-far-390.png`.

## Step 3 — Roost letter board

- Commit `11fde08` (code), followed by the evidence commit.
- `world_props_state` gains kind `letter_board` (table CHECK widened in place; migration SQL updated) and seed `letter_board:roost` at (0.6, -27.4). `LetterBoardService` stores the letter queue (`letters`) and per-visitor post timestamps (`recent`) in the same prop state.
- Limits: queue capacity 12 letters; each letter 1–140 plain characters; each visitor may leave 2 letters per 10 minutes. A full queue returns 409 `BOARD_FULL`; a visitor over quota returns 429 `RATE_LIMITED` with `Retry-After`; validation errors return 400.
- Routes: `GET /api/v1/letter-board?visitor_id=` (board + visitor quota), `POST /api/v1/letter-board/letters` (201 letter + board, broadcasts `world_props_updated`).
- 3D: wooden post, plank, frame, roof and pinned paper sheets (`model-letter-board-*`) placed at the Roost via the same world-props rig.
- HUD: `LetterBoardPanel` in the desktop right column and behind the mobile "Letters" button; shows count/spots, quota, recent letters, input with counter and clear note/error messages.
- Local checks: `apps/server/test/letterBoard.test.ts` 4/4 (queue, per-visitor rate limit and window reset, capacity `BOARD_FULL`, routes/headers/events/validation), `worldPropsState.test.ts` 3/3, web `movableProps.test.ts` + `golf2Views.test.ts` 10/10, `pnpm -r typecheck`, `pnpm -r build`, `npm run verify` 56/56.
- Live proof: `verify-step3.mjs` → `step3-live.json` / `step3-live-output.txt` → PASS.
  - Live DB backup before deploy: `/home/tovieit/sites/alders-hollow/data/backups/alders-hollow-pre-letter-board-20261229.db`.
  - Desktop: posted 2 letters; API and UI count went 0 → 1 → 2, quota 2 → 1 → 0, letters present on live board and in `world_props_state` (`letter_board:roost`). Third letter was refused locally with "You left enough letters for now. Try again in … s."; direct API attempt returned 429 `RATE_LIMITED` with `Retry-After`.
  - 390px: opened Letters, posted 1 letter; count 2 → 3, quota shows 1 left, no horizontal overflow.
  - `window.__alderMovableVisuals` reports `letter_board:roost` with model `letter_board`, anchor/attached ground, visible true on desktop, mobile and Roost orbit view.
  - Console/page errors, failed requests and browser 4xx/5xx: none.
- Screenshots: `screenshots/step3-letter-board-desktop.png`, `screenshots/step3-letter-board-390.png`, `screenshots/step3-roost-board.png`.

## Open points

- Three test letters from this live check remain on the live board (queue 3/12). There is no read/clear-by-Alder flow yet; the queue fills to 12 and then refuses new letters with `BOARD_FULL`.
- Step 2 live proof covers the too-far refusal on pickup from the UI and the API boundary; Alder's live position was far from every prop, so a successful live pickup/place after walking there was not staged. That path is covered by the hands unit/route tests and by the step 1 live pickup/place/hat run.
- The letter board queue is not yet connected to Alder's reading/actions; that would be a next slice.
