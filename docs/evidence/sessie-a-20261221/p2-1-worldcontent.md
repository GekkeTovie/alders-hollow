# Sessie A golf 1 — P2-1 wereldcontent (21 december 2026)

## run_floppy
- `apps/server/src/sim/ArtifactGenerator.ts`: nieuwe `generateFloppyContent(args)` maakt een `code`-artifact (HTML/JS) met titel `Floppy: Mandelbrot, disk N`, een groen-fosfor canvas dat de Mandelbrot-verzameling rendert en een server-side ASCII-tekst (56×20) in `<pre id="ascii">`.
- `apps/server/src/sim/WorldEngine.ts`: `run_floppy` levert nu altijd een artifact van het type `code` (via `generateFloppyContent`), logt `artifact_id`, `artifact_kind: "code"` en `payload.floppy = { title, mandelbrot: true }`. `write_mini_code` blijft ongewijzigd via `createArtifactDraft("code", …)`.
- Bewijs: test `maakt bij run_floppy een zichtbaar Mandelbrot-floppy-artifact` in `apps/server/test/sim.engine.test.ts` (artifact bestaat, `kind: "code"`, titel/HTML bevatten Mandelbrot en ASCII-pre, payload heeft `floppy.mandelbrot: true`).

## use_payphone
- `apps/server/src/sim/WorldEngine.ts`: vijf deterministische telefoongesprekken (`PAYPHONE_CALLS`) met caller, gesproken regel en transcript. Bij `use_payphone` wordt de gespreksregel de log-spraak (tenzij het model zelf al spraak gaf) en komt het volledige gesprek in `payload.payphone = { caller, line, transcript }`. De gekozen index wordt in `move.params.payphone_call` bewaard zodat begin en afronding hetzelfde gesprek gebruiken.
- Bewijs: test `geeft use_payphone echte gespreksinhoud in spraak en payload` in `apps/server/test/sim.engine.test.ts` (spraak niet leeg, caller/line/transcript aanwezig, spraak == payload.line).

## Locatiebeschrijvingen
- `apps/web/src/components/WorldActionPanel.tsx` toonde `locationDescription(locationId)` al (regel 36/66), en `apps/web/src/lib/config.ts` leest `description_nl`. Geen UI-wijziging nodig.
- Bewijs: nieuwe web-test `apps/web/test/worldContent.test.ts` controleert dat alle 17 locaties een niet-lege beschrijving hebben en rendert `WorldActionPanel` voor `terminal` met `renderToStaticMarkup`; de HTML bevat de beschrijving (“buzzing CRT monitor”).
- Nieuwe `apps/web/vitest.config.ts` (alias `@` → `src`, automatische JSX) maakt die render-test mogelijk.

## Commando's en uitkomsten
- `apps/server`: `./node_modules/.bin/tsc --noEmit` → exit 0; `./node_modules/.bin/vitest run test/sim.engine.test.ts --pool=threads --testTimeout=120000 --reporter=dot` → **14/14 pass, exit 0** (47 s).
- `apps/web`: `./node_modules/.bin/tsc --noEmit` → exit 0; `./node_modules/.bin/vitest run test/worldContent.test.ts --reporter=verbose` → **2/2 pass, exit 0**.
