# FPS-meting Alder's Hollow — Sessie A / A1 (P2-6)

Datum: 21 december 2026 (UTC). Bron: `docs/evidence/sessie-a-20261221/fps.mjs`, ruwe data in `fps.json`, log in `fps-run.log`.

## Methode

- Draaiende productiesite `https://alder.tovie.it.com` (live, `main` = `6b72dc0`), niet de dev-server.
- Headless Google Chrome op de desktop van Merlijn met `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist` (hardware GPU, geen SwiftShader).
- Gemeten GPU: `ANGLE (AMD, AMD Radeon RX 7900 XT (0x0000744C) Direct3D11 vs_5_0 ps_5_0, D3D11)`.
- Per run: kwaliteitsstand in `localStorage["alders-hollow-quality"]` (`low` / `medium` / `high`), pagina laden, 8 s wachten, daarna 5 s `requestAnimationFrame`-tijden meten (`fps = frames / seconden`, plus p95 en max frame-tijd).
- Viewports: desktop 1440×900 (geen CPU-throttle) en mobiel 390×844 (zonder throttle én met CDP `Emulation.setCPUThrottlingRate: 4`, als voorzichtige trage-mobiel-simulatie).
- Kanttekening: de meting draaide terwijl andere sessies/subagents tegelijk tests en builds op dezelfde machine draaiden. Headless Chrome is niet aan vsync gekoppeld, dus >60 fps betekent vooral "GPU heeft ruimte over"; de absolute getallen zijn niet op een aparte stille machine gemeten. `mobile-cpu4x` is een gesimuleerde trage telefoon, geen echte telefoon.

## Uitkomst (laatste run, `fps.json`)

| Viewport | Stand | FPS | p95 frame | max frame |
|---|---|---:|---:|---:|
| desktop 1440×900 | low | 172,0 | 5,9 ms | 16,6 ms |
| desktop 1440×900 | medium | 129,3 | 11,2 ms | 16,8 ms |
| desktop 1440×900 | high | 100,9 | 16,6 ms | 22,3 ms |
| mobiel 390×844 | low | 178,2 | 5,8 ms | 11,2 ms |
| mobiel 390×844 | medium | 70,9 | 16,9 ms | 27,8 ms |
| mobiel 390×844 | high | 75,8 | 16,8 ms | 22,4 ms |
| mobiel 390×844, 4× CPU-throttle | low | 22,2 | 83,2 ms | 116,8 ms |
| mobiel 390×844, 4× CPU-throttle | medium | 7,4 | 161,2 ms | 188,8 ms |
| mobiel 390×844, 4× CPU-throttle | high | 6,7 | 227,9 ms | 311,0 ms |

Eerdere run in dezelfde sessie (andere belasting) gaf desktop 131–180 fps en mobiel met 4× throttle 7–41 fps. De orde van grootte is gelijk; de ruis komt door gelijktijdige builds/tests.

## Conclusie

- **Desktop haalt ruim 60 fps in alle drie de standen** (minstens ~100 fps, p95 ≤ 16,6 ms) op de RX 7900 XT.
- **Mobiel 390×844 zonder throttle haalt 60+ fps** in alle standen (laagste gemeten 70,9 fps; low juist het hoogst).
- **Mobiel met 4× CPU-throttle haalt geen 60 fps**: 22 fps (low), 7 fps (medium/high). Low quality is dan de enige enigszins bruikbare stand. Dit is een open prestatiepunt voor echte zwakke telefoons; niet alle standen zijn "speelbaar op mobiel" onder zware CPU-belasting.
- Alleen gemeten op desktop-GPU met headless Chrome; geen echte telefoon/GPU-meting en geen FPS-meting na de Sessie A-codewijzigingen (die voegen twee kleine PointLights toe; de meting is van de live build van vóór deploy).
