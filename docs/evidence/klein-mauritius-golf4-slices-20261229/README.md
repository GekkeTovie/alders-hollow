# Golf 4 — brieven lezen, opruimen en `TOO_FAR` bij neerzetten (29 december 2026)

Live basis: `https://alder.tovie.it.com`. Alle controles draaien op desktop (1440×900) en 390 px (390×844), met console-, pagina- en netwerkfouten (status ≥ 400) als harde fail.

## Wat werkt en live is aangetoond

1. **Alder leest de brieven.**
   - `LetterBoardService.readNext()` kiest de hoogste prioriteit en daarna de oudste brief; de brief gaat van de wachtrij naar `read_letters` (max 50) met `read_by`/`read_at`.
   - De engine-actie `read_letter_board` (8 s) is beschikbaar als er brieven wachten; de Autopilot geeft die actie voorrang. `POST /api/v1/letter-board/read` zet de actie in de wachtrij (409 `ALDER_SLEEPING` als Alder slaapt, 409 `BOARD_EMPTY` als er niets wacht).
   - Live bewijs (`verify-step1.mjs` → `step1-live.json`, PASS): in de live `action_log` staan twee echte leesacties (id 22914 en 22920) met `count_after: 2` en `read_count` 1 → 2; in `world_props_state.letter_board.read_letters` staan `letter-7a61a795` ("Hello Alder, the letter board is open!") en `letter-dc8e1b2d` ("A second short note from the desk."), beide `read_by: alder`. De UI toont op desktop en 390 px `READ BY ALDER: 2` en de gelezen lijst; wachtrij stond op `3/12 letters`; 0 fouten en geen overflow.
   - De prioriteitsbrief (`priority: 2`) is met een unit- en routetest bewezen; live lezen van die brief kon niet meer omdat Alder tijdens de meting in zijn slaapvenster (09:00–16:00 wereldtijd) ging.

2. **Opruimen van testbrieven.**
   - `DELETE /api/v1/letter-board/letters` met body `{ ids: [...] }` (1–24) is beveiligd met de worker-token (`Authorization: Bearer <TRELLIS_WORKER_TOKEN>`), verwijdert uit de wachtrij én de gelezen lijst, en geeft 401 `UNAUTHORIZED` of 400 `VALIDATION_ERROR` bij fouten.
   - Live bewijs (`verify-step2.mjs` → `step2-live.json`, PASS): voor de opruiming stonden er 3 brieven in de wachtrij en 2 gelezen (samen 5, inclusief de drie oorspronkelijke testbrieven `letter-7a61a795`, `letter-dc8e1b2d`, `letter-9832aa02`). Zonder token gaf `DELETE` 401 `UNAUTHORIZED`; met worker-token zijn alle 5 verwijderd (`removed: 5`, alle vijf ids). Daarna: wachtrij 0, gelezen 0, `world_props_state.letter_board:roost` heeft `updated_by: letter-board-admin`; desktop en 390 px tonen `0/12 letters`, `READ BY ALDER: 0` en "No letters read yet."; 0 fouten en geen overflow. De live plank is nu leeg voor bezoekers.

3. **Neerzetten te ver (`TOO_FAR`).**
   - Live bewijs (`verify-step3.mjs` → `step3-live.json`, PASS): op desktop en 390 px is `hat:spare` via de UI opgepakt (3D-weergave aan de hand van Alder, `attachedTo: alder`, `visible: true`). Daarna gaf `POST /api/v1/hands/:visitor_id/place` op de geldige plek (6, -30) — 6 m van Alder op (0, -30), buiten `reach` 4,5 m — live **409 `TOO_FAR`** met "Alder is too far from that spot. Place it within 4.5 m of Alder." De hoed bleef in de hand en is daarna binnen bereik teruggezet. Beide pagina's: 0 console-, pagina- en netwerkfouten, geen overflow.
   - **Opstelling:** Alder sliep tijdens de proef op de Roost-knoop (0, -30) en geen enkel vrij voorwerp lag binnen 4,5 m (dichtstbijzijnde hoed op 4,61 m). Voor de proef is `hat:spare` daarom tijdelijk in `world_props_state` op (2, -30) gezet om hem via de UI te kunnen dragen; na de proef is de oorspronkelijke rij exact teruggezet (`x: 4.5`, `z: -31`, `zone_id: hearth_ring`, `updated_by: Visitor-25f4e6c1`). De pickup, place-aanroep en 409 zijn dus echte live acties; alleen het bereikbaar neerleggen van de hoed was vooraf opgesteld.

## Tests en checks

- `pnpm --filter @alders-hollow/server exec vitest run test/letterBoard.test.ts test/hands.test.ts`: 17/17 groen (8 briefboard-tests inclusief prioriteit/oudste, engine-leesactie, route `POST /read`, priority-validatie en auth op `DELETE`; 9 hands-tests inclusief `TOO_FAR` bij pickup en place).
- `pnpm --filter @alders-hollow/web exec vitest run test/developerDocs.test.ts`: 6/6 groen.
- `pnpm -r typecheck`, `npm run verify` (58 checks), `pnpm -r build`: groen.
- Live bewijs: `verify-step1.mjs`, `verify-step2.mjs`, `verify-step3.mjs` alle drie PASS (EXIT 0).

## Commits

- `281d784` — Connect letter board reading and cleanup to world state
- `4edf930` — Pass letter priority from the POST route into the board service
- Volgende commit: dit bewijs (scripts, rapporten, screenshots, README).

## Open punten

- **Slaapvenster:** Alder slaapt 09:00–16:00 wereldtijd (3× klok, ±2 uur echt). In dat venster geven leesverzoeken 409 `ALDER_SLEEPING` en ligt hij op de Roost-knoop buiten bereik van de voorwerpen. De prioriteitsbrief live lezen en een ongestagede pickup/place buiten bereik staan daarom nog open voor een wakker moment.
- **Opruiming:** de cleanup verwijderde ook de drie oorspronkelijke testbrieven; de plank is nu leeg (0 wachtend, 0 gelezen).
- **Toekomstige live proef:** `verify-step3.mjs` kan zelf een tijdelijk bereikbaar voorwerp opstellen als Alder slaapt; dat is in het rapport als `staged` vastgelegd en wordt na de proef teruggedraaid.
