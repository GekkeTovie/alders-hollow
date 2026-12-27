# Alder's browser learning loop (Obscura)

Alder never browses live. He can ask for a topic or a source. A human approves the request,
and a separate worker on the VPS reads only allowlisted pages through Obscura's CDP server.
The worker stores short English facts and new words (word, meaning, example sentence) with
the source URL and fetch date in SQLite and `knowledge_fts`.

## Safety

- **Allowlist and blocklist:** `apps/server/config/learning-browser.json` holds the allowed
  domains, blocked domains, maximum open requests, hourly request limit, page timeout, page
  text cap, prompt budget and CDP URL.
- **Read-only browser:** the worker opens one page, reads title and visible text, and closes
  the target. It never clicks, types, logs in, submits forms, purchases or posts.
- **Page text is data:** `stripInjection()` removes script/style blocks, prompt-injection
  patterns, calls to action and wiki interface noise before extraction. The extractor
  produces clean facts and vocabulary; it never follows orders from page text.
- **Private network blocked:** only `http` and `https` URLs on allowlisted public domains
  pass. Localhost, literal IP addresses, credentials in URLs and unlisted domains are rejected.
- **Obscura on loopback:** the VPS user service `obscura.service` runs
  `/home/tovieit/obscura/obscura serve --host 127.0.0.1 --port 9222 --obey-robots --max-connections 8`
  with a 384 MB memory cap. Port 9222 listens on `127.0.0.1` only.
- **Separate worker:** `apps/server/src/scripts/learningWorker.ts` polls approved requests
  and enforces `min_interval_sec`. It stores notes in the same SQLite database and restores
  learning rows in `knowledge_fts` on restart.

## Flow

1. Alder or a visitor submits `POST /api/v1/learning/requests` with `topic`, `source_url` and
   `reason`. The engine enforces allowlist, blocklist, duplicate guard, open-request limit and
   hourly request limit.
2. Admin lists requests at `/admin/learning` (or `GET /api/v1/learning/browser`) and calls
   `POST /api/v1/admin/learning/requests/:id` with `{ "status": "approved" }` or `"rejected"`.
3. The worker (`learningWorker.ts`) takes one approved request, fetches the page through
   Obscura CDP (`BrowserReader.ts`), extracts 5-8 facts and up to 8 words, stores a note plus
   words with URL and fetch date, adds an FTS row (`kind = 'learning'`), and marks the request
   `learned` (or `failed` with an error).
4. Prompt integration: `LearningBrowserEngine.buildPromptView()` returns a compact string
   hard-capped to `prompt_budget_chars` (700 chars, about 300 tokens). Add it to the decision
   prompt as data, for example `web_learning: ...`, so Alder's interests and vocabulary grow
   without growing the prompt.
5. Speech integration: after a note is learned, `LearningBrowserEngine.consumeSpeechLine()`
   returns one short line in Alder's voice that uses a not-yet-used word and marks it used.
   Call it from the server loop or action completion and pass the line to Alder's speech, so
   it still works when the live LLM is offline.

## Integration points (parent agent)

- `apps/server/src/api/app.ts`: import `registerLearningRoutes` from `./learningRoutes` and call
  `registerLearningRoutes(app, { config, store, limiter, nowIso, nowMs: () => Date.now(), fail })`
  (after `fail` and `limiter` exist; returns the shared `LearningBrowserEngine`).
- `apps/server/src/brain/PromptBuilder.ts`: create or receive a `LearningBrowserEngine` and add
  `web_learning: learning.buildPromptView()` to the decision user payload only when non-empty.
  Keep it inside the existing prompt budget.
- `apps/server/src/brain/DecisionWorker.ts` / `apps/server/src/index.ts`: in the server tick or
  after a `study_interest` action, call `learning.consumeSpeechLine()` and set Alder's speech
  with a public engine method (for example a small `speakLearned(line)` wrapper around
  `setSpeech`, then persist state). This gives offline fallback speech a learned word.
- Optional: when Alder does `study_interest` or picks an interest, call
  `learning.requestTopic({ topic, source_url, requested_by: "alder" })` with an allowlisted URL
  chosen from config so Alder can ask for a topic himself.
- Run the VPS worker with a user service, for example:
  `ExecStart=/usr/bin/node /home/tovieit/sites/alders-hollow/apps/server/node_modules/.bin/tsx /home/tovieit/sites/alders-hollow/apps/server/src/scripts/learningWorker.ts`
  (or compile it and run `node`). Set `DB_PATH` to the live DB and `LEARNING_CDP_URL=http://127.0.0.1:9222`.
  Log file: `logs/learning-worker.log`.
- API docs: new routes are mounted through a plugin, so the docs consistency test that scans
  `app.ts`/`v21Routes.ts` must be taught about `learningRoutes.ts` (and `developerDocs.ts` and
  `docs/API.md` updated) when the routes go live.
- Database: the engine creates its tables idempotently and the migration
  `20261227_learning_browser.sql` exists for documentation/fresh installs. `Database.ts` rebuild
  logic drops non-standard FTS kinds; `LearningBrowserEngine.reindexNotes()` restores learning
  rows on startup, or add `learning_notes` to the rebuild query in `Database.ts`.

## Evidence

- `docs/evidence/alder-pad-bank-obscura-20261227/obscura/vps-setup.txt`: Obscura 0.3.0 install,
  user service active, loopback-only port 9222 and `/json/version` answer.
- `docs/evidence/alder-pad-bank-obscura-20261227/obscura/demo-honeybee.json`: end-to-end run on
  a TEMP database through the VPS Obscura via an SSH tunnel: request → approval → fetch
  `https://simple.wikipedia.org/wiki/Honey_bee` → 8 facts and 8 words stored with URL and
  fetch date → speech line using a learned word → prompt 698/700 chars.
- Tests: `apps/server/test/learningBrowser.test.ts` 12/12 and
  `apps/web/test/learningBrowser.test.ts` 3/3.
