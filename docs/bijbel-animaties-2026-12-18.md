# Bijbel-audit: animaties en visuals (18 december 2026)

> **Historisch archief (stand 18 december 2026).** Dit is een gedateerd auditverslag. Latere standen: `/admin` heeft 17 bronnen in plaats van 13 (zie `BLUEPRINT.md` §34), het manifest heeft 59 GLB's en de smidse heeft `building_smithy.glb`. Zie `BLUEPRINT.md` en `docs/review-to-do-20261221.md` voor de actuele stand.

Bron: `BLUEPRINT.md` in de repo. De nieuwste versie bevat **19 genummerde hoofdstukken** (1–19); een hoofdstuk 20 staat niet in de repo of in `docs/`. Deze ronde werkt alleen de niet-firstperson pagina's en gedeelde UI-animaties bij. Wereld-scene, mist, weer, first-person HUD en TRELLIS-assets blijven bewust ongemoeid (Bouwsessie 2 / TRELLIS-sessie).

## Wat de bijbel belooft en wat er nu staat

| Hoofdstuk | Belofte in de bijbel | Status voor deze ronde | Status na deze ronde |
|---|---|---|---|
| 1. Doel en karakter | Alder als nachtuil, Tik, autonome simulatie | Wereld/3D | Ongewijzigd (buiten scope) |
| 2. Wereld en assets | Low-poly wereld, 14 locaties, placeholders/GLB's | Wereld/3D | Ongewijzigd; TRELLIS niet aangeraakt |
| 3. Behoeften, stemming en energie | Zeven needs, tekorten, spraakbubbels bij drempel | HUD/world | Ongewijzigd; vitalen op Brain MRI tonen energie, stemming, mind-fullness |
| 4. Hulpacties | Hulpacties in de wereld, wachtrij, effecten | World/HUD | Ongewijzigd; Admin toont hulpacties en wachtrij |
| 5. Tijd en dag/nacht | Wereldklok, hemel, sterren, zon/maan, thematische lichten | Wereld-scene | Ongewijzigd (Bouwsessie 2) |
| 6. Brein en LLM | Beslissingen, herinneringen, zelflerend brein, uitval | Alleen graaf in 480-box; labels overlapten; node 6 viel weg | **Klaar:** echt geanimeerd brein (hemisferen, gyri, cerebellum, hersenstam, pulserende kern, scanlijn, ademhaling), vaste graaf met 12 leesbare labels, The Town onder het brein, nette rechterkolom, mobiele indeling zonder overlap |
| 7. Spraak en tekeningen | Spraakbubbels, TTL, log, tekeningen | World/HUD | Ongewijzigd; Brain MRI callout toont live spraak/badge |
| 8. First person, spel-UI, admin, fullscreen | Bubbels/log, HUD, panelen, admin raw data, fullscreen | Admin generieke kaarten; geen eigen visual | **Klaar:** Admin met live oscilloscoop, endpoint-healthraster, anker-navigatie, kopieerbare raw JSON, live status; spel-UI/fullscreen ongewijzigd |
| 9. API en realtime | Rust + WebSocket/SSE events (`hello`, `state`, `speech`, `brain_mri_tick`, enz.) | Developers statische tabel | **Klaar:** Developers met request-flow-diagram, live health-pill, endpointfilters, kopieerbare codeblokken, event-chips met reveal |
| 10. SQLite-schema | Tabellen en migraties | Geen UI | Ongewijzigd |
| 11. Stack en projectstructuur | Next.js, Fastify, shared | — | Ongewijzigd |
| 12. Kwaliteit en open punten | Tests, live, open punten | — | Deze ronde: typecheck, web-tests en build groen; live gecontroleerd |
| 13. Wereldzones | 5 zones, afgesloten zones | Wereld | Ongewijzigd |
| 14. Activiteiten | 80 locatieacties + 6 globale acties | Wereld | Ongewijzigd |
| 15. Vrij lopen en kaart | Waypointgraph, `walk_to` | Wereld | Ongewijzigd |
| 16. Klok en slaapfase | Echte Amsterdamse klok, slaapritme | Wereld | Ongewijzigd |
| 17. Contextvenster | FTS5-retrieval, lookup | Server | Ongewijzigd |
| 18. Kwaliteit en bewijs | Tests en open punten | — | Ongewijzigd |
| 19. Ritme, sfeerlicht, interieurschaal | Lichtankers, interieurs, tests | Wereld | Ongewijzigd |

## Pagina's die deze ronde hebben gekregen

- **Brain MRI (`/brain`)**: nieuw `HollowBrainGraph` met echt brein en leesbare graaf; desktop- en mobiele layout (390 px) met korte labels; `ObservatoryHero`; rechterkolom met vitale waarden, execution ring en legenda; callout onder de graaf; geanimeerde recall-strips en partitie-ringen.
- **Memories (`/memories`)**: hero met 30-daagse recall-garden, vier samenvattingskaarten, partitiekaarten met voortgangsringen en recall-strips, en een "How Alder remembers"-strip (consolidate → recall → forget).
- **Wants (`/wants`)**: hero met draaiende maker-tandwiel en shimmer, vier statuskaarten, blueprint-achtige requestkaarten met tijdlijn en Maker-besluitformulier; bestaande testids en API-wiring behouden.
- **Bounties (`/bounties`)**: hero met gepinde noticeboard-frames, statistieken, galerijkaarten en een rijke lege staat met uitleg in drie stappen; bestaande testids en submitflow behouden.
- **Admin (`/admin`)**: hero met live oscilloscoop, endpoint-healthraster (13 bronnen), anker-navigatie, raw JSON-blokken met kopieerknop en bestaande tabellen.
- **Developers (`/developers`)**: hero met request-flow-diagram, live health-status, filterbare endpointlijst (All/Read/Write/Live), voorbeelden met kopieerknop, realtime-events en afspraken.

## Ingebouwde animaties (met `prefers-reduced-motion`-respect)

- Brein: ademhaling, bewegende scanlijn, pulserende kern, stromende actieve synapsen, pulserende actieve nodes, gyri-signaal.
- Herinneringen: recall-balken groeien in, partitie-ringen, reveal van kaarten.
- Wants: draaiend tandwiel, shimmer op wachtregels, reveal, spinner bij refresh.
- Bounties: zwevende gepinde frames, getekende lijnen, reveal, hover op galerijkaarten.
- Admin: oscilloscoop die zich intekent, knipperende live-dot, spinner, kopieer-feedback.
- Developers: bewegende request-pijlen, event-chips met vertraagde reveal, live-dot, kopieer-feedback.
- Algemeen: hero-reveal, veldnotitie-raster, live-pill met ademende dot; alle animaties vallen terug bij `prefers-reduced-motion`.

## Nog open / bewust niet gedaan

- Wereld-scene, mist, weer, dag/nacht-hemel, spraakbubbels in de 3D-wereld, companion en first-person HUD: niet aangeraakt (Bouwsessie 2).
- TRELLIS-assets en manifest: niet aangeraakt.
- Hoofdstuk 20 bestaat niet in de repo; hoofdstuk 8 noemt redirects van `/brain`, `/memories` en `/facts` naar `/`, maar de huidige app heeft echte pagina's en die zijn op verzoek van Merlijn bijgewerkt.
- Live data kan leeg zijn (Bounties 0 items, Wants 0 open requests op het moment van de opnames); de lege staten zijn daarom volwaardig vormgegeven.
