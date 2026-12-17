# Alder's Hollow — swarmplan

Titel in swarm view: **Alder's Hollow** (2 woorden).
Native subagents, maximaal 5 tegelijk per golf. Totaal: **20 subagents in 4 golven** (golf 3 is geannuleerd door een runner-herstart en in golf 4 opnieuw uitgevoerd).

## Vaste contracten (lead, al geschreven)
- `packages/shared/src/*`: types, Zod-contracten (`DecisionSchema`, `SleepConsolidationSchema`, `OfferingInputSchema`), API-responsevormen.
- `apps/server/config/*.json`: leidende configs, letterlijk gekopieerd.
- `apps/server/src/config.ts`: `loadConfig()`, `AppConfig`.
- `apps/server/src/contracts.ts`: `WorldStore`, `EnginePort`, `WorldEnginePort`, `DecisionContext`, `DecisionWorkerPort`, `LlmClientPort`.
- `apps/server/src/db/schema.sql`: SQLite-schema (WAL).

## Golf 1 — bouwen (5)
| # | Subagent | Eigen bestanden | Resultaat |
|---|----------|-----------------|-----------|
| 1 | server-sim | `apps/server/src/sim/**`, `apps/server/test/sim*.test.ts`, `needs*.test.ts`, `pathfinder*.test.ts`, `autopilot*.test.ts` | Deterministische 1Hz-engine, needs, tijd, pathfinding, Tik, autopilot, creatiegeneratoren, tests |
| 2 | server-brain | `apps/server/src/brain/**`, `apps/server/test/brain*.test.ts`, `memory*.test.ts`, `sheet*.test.ts`, `decision*.test.ts`, `sleep*.test.ts` | LLM-client, prompts, single-concurrency worker, slaapconsolidatie, geheugen, 6/30-regels, interesses, tests |
| 3 | server-api | `apps/server/src/db/**` (behalve `schema.sql`), `src/api/**`, `src/index.ts`, `src/scripts/**`, `test/api*.test.ts`, `test/db*.test.ts` | SQLite-store, alle `/api/v1/*`, WS/SSE, Shrine, bootstrap, scripts |
| 4 | web-scene | `apps/web/src/scene/**` | Three.js wereld, DitherMaterial (Bayer 4x4), Alder, Tik, props, camera |
| 5 | web-shell | `apps/web/src/app/**`, `src/components/**`, `src/lib/**` | HUD, Shrine-modal, artifactviewers, pagina's `/`, `/brain`, `/memories`, `/facts`, `/developers` |

### Web-koppelvlak tussen #4 en #5
`apps/web/src/scene/TownScene.tsx` exporteert default:
```ts
interface TownSceneProps {
  now: NowResponse;
  cameraMode: "follow" | "orbit" | "walk";
  onCameraModeChange: (mode: "follow" | "orbit" | "walk") => void;
  onSelectLocation: (locationId: string) => void;
  onReady?: () => void;
}
```
`WorldProps` gebruikt de 8 locaties en posities uit `town-layout.json`; de Shrine (`shrine`) is klikbaar en roept `onSelectLocation("shrine")` aan. De scene doet geen eigen API-calls en gebruikt geen externe assets of webfonts.

## Golf 2 — integratie en productie (5)
| # | Subagent | Eigen bestanden | Resultaat |
|---|----------|-----------------|-----------|
| 6 | server-hardening | `apps/server/src/**` (fixes), `apps/server/test/**` | 10-dagen-test, LLM-timeout/fallback, repair-retry, API/WS/SSE-rooktest, alle serverbugs weg |
| 7 | web-world-polish | `apps/web/src/scene/**`, `apps/web/test/**` | Scene afwerken, animaties, performance, typecheck, visuele controle |
| 8 | web-pages-polish | `apps/web/src/app/**`, `src/components/**`, `src/lib/**`, `apps/web/public/**` | Pagina's en flows afwerken, 390 px, build, artifact- en Shrine-flow |
| 9 | pi-recon | `scripts/pi-discovery.py`, `.swarm/reports/pi.md` | Pi-netwerk/SSH/Ollama zo ver mogelijk echt onderzoeken; anders exacte blokkade en advies vastleggen |
| 10 | prod-deploy | `deploy/**`, `systemd/**`, `scripts/**` (behalve `pi-discovery.py`), `Dockerfile`, `docker-compose.yml`, `README.md`, `docs/**` | 24/7-start/stop, Docker/systemd, SQLite-backups, documentatie |

## Golf 3 — bewijs en controle (5, geannuleerd)
| # | Subagent | Eigen bestanden | Resultaat |
|---|----------|-----------------|-----------|
| 11 | qa-desktop | `.swarm/reports/qa-desktop.md`, `.swarm/shots/desktop-*.png` | geannuleerd door runner-herstart (00:44); geen rapporten |
| 12 | qa-mobile | `.swarm/reports/qa-mobile.md`, `.swarm/shots/mobile-*.png` | geannuleerd door runner-herstart (00:44); geen rapporten |
| 13 | qa-backend | `.swarm/reports/qa-backend.md` | geannuleerd door runner-herstart (00:44); geen rapporten |
| 14 | security-audit | `.swarm/reports/security.md` | geannuleerd door runner-herstart (00:44); geen rapporten |
| 15 | deploy-check | `.swarm/reports/deploy.md` | geannuleerd door runner-herstart (00:44); geen rapporten |

## Golf 4 — QA en afronding (5, ter vervanging van golf 3)
| # | Subagent | Eigen bestanden | Resultaat |
|---|----------|-----------------|-----------|
| 16 | qa-desktop | `.swarm/reports/qa-desktop.md`, `.swarm/shots/desktop-live-*.png` | Live 1440×900: 0 console-/page-errors, 3D/HUD/camera/modal/4 pagina's groen; rapport door lead afgerond uit ruwe meting |
| 17 | qa-mobile | `.swarm/reports/qa-mobile.md`, `.swarm/shots/mobile-live-*.png` | Eerste run geblokkeerd op verborgen selector; lead heeft zichtbare selector gebruikt en run opnieuw gedraaid: 0 fouten, geen overloop op 390 px, 7 screenshots |
| 18 | qa-backend | `.swarm/reports/qa-backend.md` | 30/32 live checks PASS (1 testverwachting fout, 1 echte P2: SSE-buffering bij compressie); lead heeft Caddy-SSE gefixt en opnieuw getest; 117+7 tests groen |
| 19 | security-final | `.swarm/reports/security.md` | P0 gecontroleerd opgelost; scans schoon; 1 resterende hoge Zod-advisory; lead heeft WS maxPayload 64 kB en WS/SSE-clientlimieten (500) toegevoegd en getest |
| 20 | deploy-final | `.swarm/reports/deploy.md` | VPS-services, backup (integriteit ok), Caddy, HTTPS, WS/SSE en Shrine-flow live gecontroleerd; Docker/system-systemd/Pi-LLM ongetest; rapport door lead afgerond |

### Afronding door lead (17 december 2026)
- Caddy-SSE-fix: `flush_interval -1` op `/api/*` en `/api/v1/stream` buiten `encode`; live getest met `curl -N --compressed`.
- Domein `alder.socialrejects.xyz`: DNS wijst nog naar parkeer-IP's (203.161.32.252 / 104.219.250.37), niet naar de VPS; nip.io blijft voorlopig actief. Exacte DNS-wijziging staat in `docs/DEPLOYMENT.md`.
- `alder.socialrejects.xyz` is nog niet in Caddy opgenomen zolang DNS niet naar `185.228.82.238` wijst.
- `web.err.log`: 18 oude regels (stale Server Reference ID's en lockfile-waarschuwing); na de laatste herstart geen nieuwe regels; `outputFileTracingRoot` ingesteld.
- Alle wijzigingen gecommit zonder AI-vermelding, auteur GekkeTovie; geen tag, release of push (geen remote).

## Afspraken voor elke subagent
- Werk alleen in `C:/Users/TovieIT/Projects/alders-hollow`.
- Raak alleen je eigen bestanden aan. Lees `BLUEPRINT.md`, configs, `contracts.ts`, `types.ts` en `schema.sql` eerst.
- Geen geheimen, wachtwoorden of AI-vermeldingen in code, docs of commits. Credit: GekkeTovie.
- Fence guard-melding bij schrijven buiten `PC Chats`? Herhaal dezelfde schrijfactie; de melding komt één keer.
- Test je eigen deel (`pnpm --filter ... typecheck`, gerichte vitest). Rapporteer kort: gedaan, checks, open punten.
- Geen `git push`, geen productie- of VPS-wijzigingen zonder expliciete opdracht in je brief.
