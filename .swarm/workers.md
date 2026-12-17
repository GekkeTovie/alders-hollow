# Workers — Alder's Hollow

20 subagents in 4 golven (max 5 gelijktijdig per golf); golf 3 is geannuleerd door een runner-herstart en in golf 4 opnieuw uitgevoerd.

| # | Golf | Subagent | Slice (eigen bestanden) | Start | Einde | Overlap | Resultaat |
|---|------|----------|-------------------------|-------|-------|---------|-----------|
| 1 | 1 | server-sim | sim engine + tests | 23:28 | 23:36 | ja (5 parallel) | 42 tests groen; engine+autopilot+artifacts+tests |
| 2 | 1 | server-brain | brain + tests | 23:28 | 23:36 | ja (5 parallel) | 50 tests groen; LLM/worker/geheugen/6-30/slaap |
| 3 | 1 | server-api | db + api + bootstrap | 23:28 | 23:36 | ja (5 parallel) | 15 tests groen; SQLite+API+WS/SSE+bootstrap |
| 4 | 1 | web-scene | Three.js scene | 23:28 | 23:36 | ja (5 parallel) | scene+props+DitherMaterial+Alder/Tik+camera; tsc/build groen |
| 5 | 1 | web-shell | web app + HUD + pagina's | 23:28 | 23:36 | ja (5 parallel) | 21 bestanden; HUD+Shrine+artifacts+4 pagina's; build groen na scene |
| 6 | 2 | server-hardening | server-integratie + 10 dagen | 00:10 | 00:37 | ja (5 parallel) | 115 servertests; 10-dagenrun 119.240 ticks; fallback/repair/WS/SSE-flow bewezen |
| 7 | 2 | web-world-polish | scene afwerken | 00:10 | 00:37 | ja (5 parallel) | scene live getest desktop/390; 7 tests; HUD-pointerfix gemeld |
| 8 | 2 | web-pages-polish | pagina's/flows afwerken | 00:10 | 00:37 | ja (5 parallel) | flows/browser 0 consolefouten; hydration+390px fixes; build groen |
| 9 | 2 | pi-recon | Pi-onderzoek | 00:10 | 00:37 | ja (5 parallel) | Pi onbereikbaar bewezen; pi-discovery.py + rapport; VPS-Ollama onbruikbaar |
| 10 | 2 | prod-deploy | deploy/backup/docs | 00:10 | 00:37 | ja (5 parallel) | README/docs/systemd/Docker/backup+start/stop-scripts; backup/restore en start/stop getest |
| 11 | 3 | qa-desktop | desktop QA-rapport | — | 00:44 | — | geannuleerd door runner-herstart; geen rapport |
| 12 | 3 | qa-mobile | 390 px QA-rapport | — | 00:44 | — | geannuleerd door runner-herstart; geen rapport |
| 13 | 3 | qa-backend | live API/WS QA | — | 00:44 | — | geannuleerd door runner-herstart; geen rapport |
| 14 | 3 | security-audit | geheimen/validatie-audit | — | 00:44 | — | geannuleerd door runner-herstart; geen rapport |
| 15 | 3 | deploy-check | start/stop/backup/live-check | — | 00:44 | — | geannuleerd door runner-herstart; geen rapport |
| 16 | 4 | qa-desktop | live desktop QA | 01:05 | 01:07 | ja (5 parallel) | 0 console-/page-errors; 3D/HUD/camera/modal/4 pagina's groen; 11 screenshots; rapport door lead geschreven uit ruwe meting (subagent turnlimiet) |
| 17 | 4 | qa-mobile | live 390 px QA | 01:05 | 01:17 | ja (5 parallel) | eerste run faalde op verborgen selector; lead-fix + herrun: 0 fouten, geen overloop op home en 4 pagina's, 7 screenshots; rapport geschreven |
| 18 | 4 | qa-backend | live API/WS/SSE QA | 01:05 | 01:08 | ja (5 parallel) | 30/32 PASS (1 testverwachting fout, 1 echte P2 SSE-buffering); lead fixt Caddy en test opnieuw; 117+7 tests groen; rapport geschreven |
| 19 | 4 | security-final | eind-audit | 01:05 | 01:08 | ja (5 parallel) | P0 opgelost bevestigd; scans schoon; 1 hoge Zod-advisory; lead voegt WS maxPayload 64 kB + 500 WS/SSE-clients toe; rapport geschreven |
| 20 | 4 | deploy-final | VPS/deploy-check | 01:05 | 01:08 | ja (5 parallel) | services/backup/Caddy/HTTPS/WS/SSE/Shrine live gecontroleerd; Docker/system-systemd/Pi ongetest; rapport geschreven |

## Afronding door lead (17 december 2026)
- Caddy-SSE-fix toegepast en live getest (`flush_interval -1`, `/api/v1/stream` buiten `encode`).
- `alder.socialrejects.xyz` wijst publiek nog naar parkeer-IP's; nip.io blijft actief en de exacte DNS-wijziging staat in `docs/DEPLOYMENT.md`.
- `web.err.log`: 18 oude regels, na laatste herstart geen nieuwe regels; `outputFileTracingRoot` toegevoegd.
- Alle wijzigingen gecommit zonder AI-vermelding, auteur GekkeTovie; geen tag, release of push.
