# Alder's Hollow — swarmplan

Titel in swarm view: **Alder's Hollow** (2 woorden).
Native Freebuff-subagents, maximaal 5 tegelijk per golf. Totaal gepland: **15 subagents in 3 golven**.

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

## Golf 3 — bewijs en controle (5, read-only rapporten)
| # | Subagent | Eigen bestanden | Resultaat |
|---|----------|-----------------|-----------|
| 11 | qa-desktop | `.swarm/reports/qa-desktop.md`, `.swarm/shots/desktop-*.png` | Desktop 1440×900: 0 consolefouten, 3D zichtbaar, HUD, pagina's, volledige Shrine-flow |
| 12 | qa-mobile | `.swarm/reports/qa-mobile.md`, `.swarm/shots/mobile-*.png` | 390 px: geen horizontale overloop, menu, Shrine-modal, HUD, pagina's |
| 13 | qa-backend | `.swarm/reports/qa-backend.md` | Live API/WS/SSE, fallback, mock-LLM, rate limit, 10-dagenbewijs |
| 14 | security-audit | `.swarm/reports/security.md` | Geen geheimen in repo/frontend, invoervalidatie, XSS, CORS, `.env`-ischemie |
| 15 | deploy-check | `.swarm/reports/deploy.md` | Start/stop/backup lokaal testen; Pi/VPS/Caddy veilige livegang onderzoeken |

## Afspraken voor elke subagent
- Werk alleen in `C:/Users/TovieIT/Projects/alders-hollow`.
- Raak alleen je eigen bestanden aan. Lees `BLUEPRINT.md`, configs, `contracts.ts`, `types.ts` en `schema.sql` eerst.
- Geen geheimen, wachtwoorden of AI-vermeldingen in code, docs of commits. Credit: GekkeTovie.
- Fence guard-melding bij schrijven buiten `PC Chats`? Herhaal dezelfde schrijfactie; de melding komt één keer.
- Test je eigen deel (`pnpm --filter ... typecheck`, gerichte vitest). Rapporteer kort: gedaan, checks, open punten.
- Geen `git push`, geen productie- of VPS-wijzigingen zonder expliciete opdracht in je brief.
