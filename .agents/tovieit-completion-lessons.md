# TovieIT completion lessons

## 2026-12-17 — Alder's Hollow live SSE-afronding

- **Trigger:** een SSE-endpoint gaat door een reverse proxy (Caddy) en de browser of een client gebruikt compressie.
- **Les:** test een stream altijd via de echte proxy met `curl -N --compressed` (niet alleen zonder compressie) en sluit het streampad uit van `encode` met `flush_interval -1` op de proxy-route. Zonder compressie leek SSE direct te werken, terwijl gzip/zstd de events bufferde.
- **Bewijs/referentie:** Caddy-siteblok in `docs/DEPLOYMENT.md` en `deploy/Caddyfile.example`; live check `curl -sSN --compressed https://alders-hollow.185.228.82.238.nip.io/api/v1/stream` gaf direct `event: hello` en `state`-events.
