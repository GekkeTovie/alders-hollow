# Klein Mauritius — 30 December 2026 — Phase 3.4 pots/shards and Phase 3.5 hat/sky

Commit: `2a70dc6` (author GekkeTovie). Deployed archive excluded `docs/` and `apps/web/public/assets/trellis`
(0 matches in `tar -tzf`). Live deploy: backup `backups-live/alders-hollow-20261230-110311.db`
(`PRAGMA integrity_check` = ok), source backup `backups-live/src-20261230-110311-pre-pots.tar.gz`,
remote build exit 0, both services active.

## Open live check — day 41 night side quest

Checked before deploy at 07:33 and after deploy at 07:39 world time (day 41):
`/api/v1/now` still reports `night_quest = { id: "check_archive", location_id: "archive", minute: 1320, done: false }`.
It fires after 22:00 world time (about 4.8 real hours after 07:39 at 3× clock speed), so this remains open this session.
Earlier checks at 06:06–06:25 showed the same state: `night_side_quest` not in the feed, no quest memory, diary still
"Diary — Day 40", `Dream:` absent.

## Tests (local)

- Shared build: exit 0.
- `tsc --noEmit` server and web: exit 0.
- `apps/server/test/yardPots.test.ts`: 3/3 pass (whitelist/input, push/throw over the API with prop event, feed line and
  social memory, Alder sweeps shards after 10 world minutes at that place with `pot_cleaned` feed line and episodic memory).
- Focused server tests `nest`, `propEvents`, `hands`, `worldPropsState`, `docsConsistency` (rerun after `docs/API.md`),
  `nightQuest`, `microNpc`: pass (32/32 in the rerun set; the first run only failed the stale docs check before the doc rows
  were added, the single-file rerun is 7/7 green).
- Full web suite: 37 files, 245 tests pass.
- Full server suite (`--no-file-parallelism`): known Windows environment crash (exit 3221225477) partway through
  `help-actions.test.ts`; the only failure before the crash was the stale `docsConsistency` check from before the
  `docs/API.md` rows were added. No other failure was reported.
- Local build server + web: exit 0.

## Live checks (https://alder.tovie.it.com, after deploy)

- `GET /api/v1/health`: `ok:true, ready:true, world_day:41`.
- `GET /api/v1/now`: day 41, clock 07:39, sleeping false, night quest still pending.
- `GET /api/v1/feed?limit=100`: both pot events present:
  - `A visitor pushed Terracotta pot by the altar; it tipped over and broke into 3 shards.` (visitor "Live Check", push)
  - `A visitor threw Clay flower pot by the garden; it shattered into 3 shards.` (visitor "Live Check", throw at 36.4,-9.6)
- `GET /api/v1/pots`: `pot:shrine:clay` broken with 3 shards at 5.2, 6.2; `pot:garden:clay` broken with 3 shards at
  36.4, -9.6; `pot:shrine:glaze` and `pot:garden:glaze` intact.
- `GET /api/v1/memories?limit=100` → `long`: id 47 `social` `A visitor pushed Terracotta pot by the altar; it tipped over
  and broke into 3 shards.` and id 48 `social` `A visitor threw Clay flower pot by the garden; it shattered into 3 shards.`
- Browser (Local browser, 1280×800, live site): `POTS AROUND THE HOLLOW` renders the four yard pots with status, shard count
  and buttons; the two broken pots show `BROKEN · 3 SHARDS` and the two intact pots show `Push over` and
  `Throw at my spot` (throw disabled until the visitor has a spot). Screenshot: `scene-day.png` (day 41, 07:43, Dawn,
  Drizzle: gradient sky with sun disc through the rain).
- Hat panel live: `TWO HANDS` lists `Spare brimmed hat` with `Pick up`; clicking it returned the neutral message
  `Alder is too far away. Move him closer to the prop first.` because Alder was at -27.5, 15.0 (Sound Corner), 55.7 m
  from the spare hat at 4.5, -31.0. So the live hat on Alder's head and the `Put on`/`Take off` buttons were **not**
  viewed in the browser this round; the flow is covered by `hands.test.ts` and `movableProps.test.ts`.
- Browser console: only preload warnings for the CSS chunk, no errors.

## Not verified live

- Hat put on / take off in the live browser (Alder was too far from the spare hat).
- Night star field and moon phase in the browser (world clock was at 07:43 day; covered by `skyCycle.test.ts`).
- Alder sweeping the live broken shards (covered by `yardPots.test.ts`; live Alder was at Sound Corner).
