# Obscura learning loop evidence — 27 December 2026

- `vps-setup.txt`: Obscura v0.3.0 installed at `/home/tovieit/obscura`, user systemd service
  `obscura.service` active, listening on `127.0.0.1:9222` only, `/json/version` response.
- `vps-service-check.txt`: service still active after the demo.
- `demo-honeybee.json`: end-to-end run on a temporary database (not the live DB) through the
  VPS Obscura CDP server using an SSH tunnel. Request `honey bees` for
  `https://simple.wikipedia.org/wiki/Honey_bee` was created, approved, fetched, extracted into
  8 facts and 8 words with source URL and fetch date, indexed in `knowledge_fts`, and Alder's
  speech line used a learned word. Prompt view was 698 of 700 allowed characters.
- The worker log lines (`request_picked`, `page_fetched`, `note_stored`) are inside the JSON
  file under `logs`.
- Blocked-domain and allowlist behavior is proven by server tests
  `apps/server/test/learningBrowser.test.ts` (12/12).
- Not run live yet: production app routes and worker service. The parent agent integrates and
  deploys those, then runs a live request/approval/worker measurement on `alder.tovie.it.com`.
