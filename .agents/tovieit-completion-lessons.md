# TovieIT completion lessons

## 2026-12-17 — Alder's Hollow live SSE-afronding

- **Trigger:** een SSE-endpoint gaat door een reverse proxy (Caddy) en de browser of een client gebruikt compressie.
- **Les:** test een stream altijd via de echte proxy met `curl -N --compressed` (niet alleen zonder compressie) en sluit het streampad uit van `encode` met `flush_interval -1` op de proxy-route. Zonder compressie leek SSE direct te werken, terwijl gzip/zstd de events bufferde.
- **Bewijs/referentie:** Caddy-siteblok in `docs/DEPLOYMENT.md` en `deploy/Caddyfile.example`; live check `curl -sSN --compressed https://alders-hollow.185.228.82.238.nip.io/api/v1/stream` gaf direct `event: hello` en `state`-events.

## 2026-12-17 — Domeinwissel op een bestaande Caddy-VPS

- **Trigger:** een nieuwe publieke hostnaam moet op een bestaande VPS achter Caddy werken terwijl de oude naam nog bestaat.
- **Les:** kopieer het volledige bestaande siteblok (inclusief `import`s, security headers, SSE-uitsluiting en `flush_interval -1`), maak van de oude host een redirect, zet `WEB_ORIGIN` op de nieuwe origin, herstart de services en controleer extern TLS-uitgever, home, health, SSE met compressie, CORS en WebSocket-Origin.
- **Bewijs/referentie:** `docs/DEPLOYMENT.md` sectie "Domeinwissel naar `alder.tovie.it.com`"; live metingen op 17 december 2026: Let's Encrypt-certificaat voor `alder.tovie.it.com`, home 200, health `ok:true`, SSE `hello`/`state`, WS 101/403.
