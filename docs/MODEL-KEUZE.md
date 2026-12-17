# Modelkeuze voor Alder's Hollow

Stand: 17 december 2026 (vervolgronde). Deze versie vervangt het eerdere advies (Gemma 4 12B via LM Studio, de Pi als standaard en de tussenversie met Qwen4-35B-A3B). **Alder's AI-laag draait op de desktop-GPU van Merlijn, niet op de VPS of de Pi.**

> **Status nu (live):** gekozen en draaiend model is **Inkling-2-Mini SQ-10** via **Strata 0.2.33** (engine 0.1.83, Windows HIP/RDNA3) op `http://127.0.0.1:8080` van de desktop. Het model staat op `D:\AI\strata\models\inkling-2-mini\Inkling-2-Mini-SQ-10.strata` (10,5 GB). De VPS bereikt het model via een reverse SSH-tunnel: VPS `127.0.0.1:11435` → desktop `127.0.0.1:8080`. De VPS-`.env` gebruikt `inkling-2-mini-sq-10` met `LLM_REASONING_EFFORT=none`; live Alder-beslissingen komen als bron `small_model` binnen.

## 1. Uitgangspunt en besluit

Merlijn gaf vier kaders mee:

1. Het model draait op zijn desktop (RX 7900 XT, 20 GB VRAM, Ryzen 7 5800XT, 48 GB RAM, Windows 11), niet op de VPS of de Pi.
2. Het model moet **niet te slim** zijn voor zijn eigen project: een klein, snel model zoals Inkling 2 is genoeg. Eerder akkoord: Strata als Windows-engine (en Radiance voor Linux RDNA3), met lagere quants of FP als dat past.
3. TRELLIS.2 (image-to-3D) moet tegelijk op dezelfde 20 GB-kaart kunnen draaien.
4. Bij een modelwissel verdwijnt het oude model echt en komen grote bestanden op D:, niet op C:.

**Besluit:** **Inkling-2-Mini SQ-10** via Strata 0.2.33, 32K context, drafting/beeldlezer uit, 1 slot, `reasoning_effort: none` (denken uit), `vram-reserve-mib=8000` en `idle-unload=300`. Qwen4-35B-A3B Compact is op deze desktop getest en afgewezen omdat het te traag was naast TRELLIS.2.

## 2. Waarom Inkling-2-Mini SQ-10 (en waarom niet Qwen4 of iets anders)

| Optie | Beoordeling | Waarom niet / wel |
|---|---|---|
| **Inkling-2-Mini SQ-10 via Strata** (gekozen) | 26B totaal, **3B actief** per token (MoE); SQ-10-pack **10,47 GB**; past volgens Strata volledig op de GPU bij 12 GB-kaarten en is in de praktijk met alle 3.072 experts (8,01 GiB) in de elastic pool geladen | Precies "niet te slim, wel capabel": korte, karaktervolle keuzes zonder lange redeneringen. Kleinste download van de kansrijke Strata-modellen; laat naast TRELLIS.2 nog ruimte over. Inkling 2 was Merlijns eigen voorbeeld. |
| **Qwen4-35B-A3B Compact via Strata** (afgewezen na test) | 35B totaal/3B actief, maar Compact 15,3 GB + PLE Q4 11,5 GB; op deze desktop meetbaar onbruikbaar naast TRELLIS.2: prefill **0,1–0,7 tok/s** (24 tokens in 35–186 s), decode **1,8 tok/s**, expertcache-hitrate **0%**, 0 cache-slots door HDD-streaming en gedeelde VRAM | De PLE-tabel en experts moeten van de langzame WDC WD10EZEX-HDD komen; met TRELLIS.2 ernaast blijft er te weinig VRAM over. Een Alder-beslissing zou minuten duren of steeds op de autopilot terugvallen. |
| **Inkling-2-Mini SQ-15** (~14,4 GB) | Zelfde familie, groter pack | Meer VRAM en tragere download; SQ-10 is snel genoeg en laat meer ruimte voor TRELLIS.2. Niet nodig. |
| Gemma 4 12B / Qwen3.5 9B via LM Studio | Vervallen advies uit de vorige ronde | LM Studio-server stond uit en had geen LLM-gewichten; Merlijn koos voor Strata. Oude LM Studio-modellen op D: horen niet bij Alder. |
| Groter model (bijv. 27B dense) of cloud-reasoner | Te zwaar (VRAM) en "te slim" voor deze rol | Neemt te veel van de 20 GB af en maakt TRELLIS.2-co-existentie onmogelijk; Alder heeft korte, snelle keuzes nodig. |
| NIM (Merlijn heeft providers beschikbaar) | Alleen optionele terugval | Voorkeur blijft lokaal (privacy, geen quota, geen data naar derden). Later eventueel als `LLM_BIG_*` of `LLM_CREATIVE_*`; de lokale standaard blijft `LLM_SMALL_*`. |

**"Niet te slim":** Inkling-2-Mini activeert per token maar ~3B parameters. Strata's engine zet standaard een denkblok in `reasoning_content` (166 redeneertokens voor een simpele keuze, 17,4 s); met `reasoning_effort: "none"` gaat dat naar **0 redeneertokens** (13 tokens in 0,6–0,9 s). De server stuurt dit via `LLM_REASONING_EFFORT=none` en begrenst antwoorden op `LLM_MAX_TOKENS=300`. De creatieve tier erft hetzelfde model (geen tweede zwaarder model).

## 3. Waarom Qwen4-35B-A3B Compact is afgewezen (testbewijs)

Qwen4 is via Strata gedownload en met de engine 0.1.83 (hip-rdna3) getest. Wat we zagen:

- `--ple-io direct` op de HDD is rampzalig: de engine meldde `WARNING: --ple-io direct measures slow here (179 rows/s ...)` en adviseerde `mmap` (40–100× sneller). Met `mmap` bleef het te traag.
- `--ple q4` scheelt veel RAM (PLE-Q8 is ~23 GB), maar de eerste conversie faalde al met `Unable to allocate 64.0 MiB` door volle Windows-commit (TRELLIS.2 + Qwen4).
- `--set min-free-vram-mib=12000` wordt door de CLI geaccepteerd, maar de engine kent die vlag niet (`unknown argument: --min-free-vram-mib`).
- Met `--tune skip` en `vram-reserve-mib=12000` koos de engine **0 expertcache-slots**: prefill 24 tokens in **35–186 s** (0,1–0,7 tok/s), decode **1,8 tok/s**, hitrate **0%**. Tijdens de test groeide de pagefile op C: naar 43,5 GB.
- Oorzaak: het 15,3 GB-model plus 11,5 GB PLE-tabel moeten naast TRELLIS.2 (7–11 GB VRAM) en binnen 20 GB VRAM werken; de rest moet van de HDD komen. Voor een 24/7-simulatie die elke ~35 s een beslissing wil, is dat onbruikbaar.

Na de keuze voor Inkling zijn alle Qwen4- en oude llama.cpp-bestanden verwijderd (zie sectie 6).

## 4. Engine, opstelling en instellingen

- **Strata 0.2.33** (Terminal-build, engine 0.1.83 `windows-x86_64-hip-rdna3`) op de desktop, geïnstalleerd onder `C:\Users\TovieIT\AppData\Local\Strata\terminal\current\bin\strata.cmd`. Alleen de programma's staan op C: (klein); alle gewichten staan op D:.
- **Modelbestand:** `D:\AI\strata\models\inkling-2-mini\Inkling-2-Mini-SQ-10.strata` (9,75 GiB = 10,47 GB) + `tokenizer.json` (25 MB). Geen tweede kopie.
- **Linux/RDNA3 (toekomst):** op Linux RDNA3 is **Radiance** de engine voor RDNA3 (gfx11-generic, poort 8000, `.rad`-containers). Deze desktop is Windows, dus daar draait Strata's eigen HIP-motor. Bij verhuizing naar Linux: Radiance gebruiken en `LLM_SMALL_BASE_URL` daarop richten; de OpenAI-compatibele API aan de VPS-kant blijft gelijk.
- **Strata-instellingen waarmee Alder start** (preset **"Alder Desktop"**, ook in `scripts/start-alder-model.ps1`):
  - `--model sq-10 --family inkling-2-mini --data-dir D:\AI\strata`
  - `--context 32k --vision off --drafting off --parallel 1 --tune skip`
  - `--access local --port 8080`
  - `--set vram-reserve-mib=8000` (8.000 MiB VRAM reserveren voor TRELLIS.2/Windows)
  - `--set idle-unload=300` (na 5 minuten zonder verzoek laadt het model uit en geeft de VRAM vrij)
  - Opgeslagen als preset met `--save-preset "Alder Desktop"`.
- **Waarom geen `--thinking off`:** die vlag is voor Ling-3.2-Air; Strata negeert hem voor Inkling. Denken uitzetten gebeurt per verzoek met `reasoning_effort: "none"` (of `chat_template_kwargs.enable_thinking=false`). Let op: `"thinking": false` en `"reasoning_effort": "low"` werken niet (bleven 116 redeneertokens geven).
- **Let op bij preset-naam:** de oude `alder-desktop.json` hoorde bij Qwen4. Na het verwijderen daarvan is de preset opnieuw voor Inkling opgeslagen. Bij een toekomstige modelwissel: eerst oude preset verwijderen of een nieuwe runnaam gebruiken.
- **Starten:** `strata launch --preset "Alder Desktop"` of `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1`. Stoppen: `strata launch --stop --preset "Alder Desktop"`.
- **Eerste start:** het laden van 10,5 GB van de HDD duurde ongeveer 3 minuten; daarna is het model geladen en antwoordt het snel.

## 5. TRELLIS.2 en het VRAM-budget op de gedeelde 20 GB-kaart

TRELLIS.2 staat op dezelfde desktop: `D:\trellis2` (ComfyUI 0.49.0, PyTorch 2.13 + ROCm 10.0, custom node `ComfyUI-Trellis2-AMD`), API op `127.0.0.1:8188`, op de RX 7900 XT (20.464 MiB). Het is een image-to-3D-generator met langdurige jobs; tijdens deze ronde liep er continu een 512-resolutie-job (wizard-dog). De eerdere aanname dat TRELLIS.2 rond 7,2 GB VRAM bleef, klopt alleen voor lichte tussenfasen: **tijdens een actieve job zag Windows 11.132 MiB dedicated GPU-geheugen voor het ComfyUI-proces (`python`)**.

**Gemeten tijdens gelijktijdig gebruik (Inkling geladen + actieve TRELLIS.2-job):**

| Gebruiker | Gemeten | Toelichting |
|---|---|---|
| **TRELLIS.2 (ComfyUI/ROCm)** | **~11,1 GB** dedicated | `python` (pid 8080) 11.132 MiB tijdens de zware fase; lichte fase eerder ~3,6–7,2 GB |
| **Alder (Inkling SQ-10 via Strata)** | **~9,6–10,5 GB** | `strata-inkling` 9.646 MiB onder druk; engine koos bij start 8,01 GiB experts + dense deel + K/V |
| **Windows/desktop** | ~0,4–1 GB | display en achtergrond |
| **Totaal adapter** | **19.529 van 20.464 MiB** | ~0,9 GB vrij tijdens de piek; beide processen bleven werken |

Wat de engine zelf logde tijdens die periode: herhaald `VRAM pressure (headroom 0 MiB): 0 MiB of experts / idle chunks went back to the OS (448 MiB shed in all)` en later `memory is free again (headroom 5097 MiB): 192 MiB of experts are back on the card (0 MiB still shed)`. De elastic expert pool van Strata schuift dus automatisch experts weg wanneer TRELLIS.2 ruimte nodig heeft en haalt ze terug als er ruimte vrijkomt. De TRELLIS.2-wrapper liep in dezelfde periode door (`RUN_EXIT=0` in `D:\trellis2\logs\run-wizard-dog.log` om 10:34) en de queue had daarna weer een volgende job.

**Conclusie voor co-existentie:** het past, maar het is **krap** (ongeveer 0,9 GB marge op de kaart tijdens de TRELLIS.2-piek). Daarom:

- Houd TRELLIS.2 op **512 of 1024 resolutie** zolang Alder actief is; vermijd 1536-runs terwijl Alder beslist.
- Is Alder 5 minuten inactief (`idle-unload=300`), dan laadt Strata het model uit en krijgt TRELLIS.2 de volle kaart. Het volgende Alder-verzoek laadt het model opnieuw vanaf D: (eerste keer ~3 min; de beslissing valt zolang terug op de autopilot) en de engine kiest de expertruimte op basis van wat dan vrij is.
- Wil je TRELLIS.2 meer ruimte geven terwijl Alder geladen blijft, dan kan Alder met een hogere reservering opnieuw starten (bijv. `--set vram-reserve-mib=12000`, expertbudget ~6 GB). Dat is **niet als standaard getest**: de verwachting is dat meer experts via RAM/HDD moeten komen en de beslissingstijd toeneemt. Stop Alder liever tijdelijk met `strata launch --stop --preset "Alder Desktop"` bij een zware TRELLIS.2-run.
- **RAM:** 48 GB totaal. ComfyUI had tijdens de job ~17,9 GB werkgeheugen nodig (later ~11,6 GB); `strata-inkling` maar ~1,3 GB. De vrije fysieke RAM zakte naar 3–9 GB. Omdat Windows 11 (WDDM) GPU-allocaties ook als commit-charge meetelt, liep de commit-limit op tot 90,1 van 90,5 GB en groeide de pagefile op C: naar **42,5 GB** (huidig gebruik 5,7 GB, piek 6,8 GB). Daardoor zakte C: vrije ruimte van ~99,8 GB naar **63,7 GB** zolang beide modellen draaien. Dit is geen modelkopie op C:, maar wel een schijf-effect om in de gaten te houden. Na uitladen van Alder/afsluiten van TRELLIS.2 kan Windows de pagefile weer verkleinen; wie C: structureel wil sparen kan de pagefile naar D: verplaatsen via Systeemeigenschappen (admin + herstart) — dat is een aparte systeemkeuze en niet automatisch gedaan.
- **Alder-kant:** `LLM_SMALL_TIMEOUT_MS=60000` op de VPS. Onder TRELLIS.2-druk duurde een live Alder-beslissing 9–12 s, met een uitschieter naar 31 s; binnen 60 s dus gehaald. Bij een time-out of 503 valt Alder terug op de deterministische autopilot; de circuit breaker (`LLM_FAILURE_THRESHOLD=3`, `LLM_CIRCUIT_COOLDOWN_MS=300000`) vangt herhaalde fouten op.

## 6. Modelwissel, schijfruimte en hygiëne

- **C: sparen:** Strata Terminal staat klein op C: (`%LOCALAPPDATA%\Strata\terminal`), maar downloads en gewichten staan op D: via `--data-dir D:\AI\strata`. `scripts\desktop-model-hygiene.ps1` controleert dat er geen grote modelbestanden (>500 MB, `.gguf/.strata/.safetensors/.bin`) in de Strata-installatie op C: staan. C: had geen modelgewichten; de pagefile is de enige grote tijdelijke gebruiker (zie sectie 5).
- **Oud model echt weg (uitgevoerd):** met `scripts\desktop-model-hygiene.ps1 -Apply` is **63,19 GB** verwijderd:
  - `D:\AI\strata\models\qwen4-35b-a3b` (30,84 GB: Qwen4 Compact, PLE-Q4 en tussenbestanden)
  - `D:\AI\qwen4-35b-a3b\models` (30,67 GB: oude llama.cpp UD-IQ4_XS-shards + mmproj)
  - `D:\AI\qwen4-35b-a3b\strata\packs`, `engine`, `engine-0.1.74` (samen 1,68 GB oude proeven)
  - D: ging daardoor van 289,1 GB naar **352,3 GB vrij**. Alleen `inkling-2-mini` (9,78 GB) staat nog in `D:\AI\strata\models`.
  - De oude Qwen4-presetbestanden (`alder-desktop.json`, `.choices.json`, logs) zijn verwijderd; de preset "Alder Desktop" is opnieuw voor Inkling opgeslagen. De oude kleine restbestanden in `D:\AI\qwen4-35b-a3b` (notities/startbatjes, <1 MB per stuk) zijn geen modelgewichten.
- **Niet aangeraakt:** `D:\AI\lmstudio-models` (~27 GB oude Qwen3.8/Qwen3.5-modellen van andere projecten) en de rest van D:. Die horen niet bij Alder; Merlijn kan ze zelf opruimen als hij ze niet meer nodig heeft.
- **Bij een volgende modelwissel:** 1) nieuw model op D: downloaden/valideren, 2) pas daarna oude Alder-gewichten met `desktop-model-hygiene.ps1 -Apply` verwijderen (of het oude modelpad daar toevoegen), 3) geen extra kopieën op C: of in een andere map bewaren. Houd op D: minimaal ~100 GB vrij voor een nieuw model.

## 7. Activeren, tunnel en VPS-configuratie

### Desktop (eenmalig / na reboot)

1. **Model starten** (preset "Alder Desktop" of het helperscript met dezelfde vlaggen):
   ```powershell
   strata launch --preset "Alder Desktop"
   # of:
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1
   ```
   Controleer lokaal: `curl http://127.0.0.1:8080/health` en `curl http://127.0.0.1:8080/v1/models`. Het model-ID is `inkling-2-mini-sq-10`; `/health` toont `status: ok`, `loaded: true`, `images: false`, `api_key: false`, `max_context: 32768`.
2. **Tunnel starten** (watchdog; herstart automatisch bij wegvallen):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\desktop-tunnel.ps1
   ```
   Opstarten bij aanmelding: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-desktop-tunnel-autostart.ps1` (zet een verborgen launcher in de Startup-map; geen adminrechten nodig; `-Remove` haalt hem weg). De tunnel gebruikt de bestaande SSH-config (`Host tovie.it.com`) en draait `ssh -N -T -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -R 127.0.0.1:11435:127.0.0.1:8080 tovie.it.com`. De VPS heeft `GatewayPorts no`, dus poort 11435 luistert alleen op `127.0.0.1` van de VPS. De autostart-launcher `AldersHollowTunnel.vbs` staat in de Startup-map van TovieIT.
3. **Test vanaf de VPS:**
   ```bash
   ssh tovie.it.com 'curl -sS http://127.0.0.1:11435/health'
   ssh tovie.it.com 'curl -sS http://127.0.0.1:11435/v1/models'
   ```

### VPS (`/home/tovieit/sites/alders-hollow/.env`, mode 600)

```dotenv
LLM_ENABLED=true
LLM_SMALL_BASE_URL=http://127.0.0.1:11435/v1
LLM_SMALL_MODEL=inkling-2-mini-sq-10
LLM_SMALL_API_KEY=
LLM_SMALL_TIMEOUT_MS=60000
LLM_JSON_MODE=true
LLM_REASONING_EFFORT=none
LLM_MAX_TOKENS=300
# LLM_BIG_BASE_URL/MODEL en LLM_CREATIVE_* leeg: die erven van LLM_SMALL_* en gebruiken hetzelfde lokale model.
```

Back-up van de vorige `.env`: `.env.bak-20261217-inkling` (mode 600). Na een wijziging: `XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus systemctl --user restart alders-hollow-server alders-hollow-web`. Controleer daarna `https://alder.tovie.it.com/api/v1/facts` (`llm.endpoint_host` = `127.0.0.1:11435`, `small_model` = `inkling-2-mini-sq-10`, `circuit_open: false`, `last_success_at` gevuld, bron `small_model` in `/api/v1/feed`) en `/api/v1/now` (`world.time_scale: 1`).

## 8. Testbewijs en wat Merlijn nog moet doen

**Lokaal op de desktop gemeten (17 december 2026):**

- `/health` en `/v1/models`: `inkling-2-mini-sq-10`, 32K context, geladen; via de tunnel op de VPS geven beide hetzelfde antwoord.
- Directe chat via Strata: korte JSON-keuze met `reasoning_effort: "none"` → 0 redeneertokens, 13 tokens, **0,6–0,9 s**. Zonder die instelling: 166 redeneertokens, 17,4 s. Warme langere tekst (64 tokens): **2,13 s** (~30 tok/s). Twee korte verzoeken tegelijk: samen 1,1 s (engine verwerkt ze na elkaar op 1 slot).
- Naast een actieve TRELLIS.2-job: Alder antwoordde in **~2 s** op een korte observatievraag; live Alder-beslissingen via de tunnel duurden **9–12 s**, met één piek van **31 s** tijdens een zware TRELLIS.2-fase. Alle binnen de 60 s-timeout; geen nieuwe fallbacks na de herstart (fallbackteller bleef 19).
- Live Alder via de VPS: `/api/v1/facts` toonde `endpoint_host: 127.0.0.1:11435`, `small_model: inkling-2-mini-sq-10`, `last_success_at: 2026-12-17T09:45:34Z`, `circuit_open: false`; `/api/v1/feed` toonde acties met bron `small_model` (o.a. `patch_synth`: "Nieuwe klank, anders dan de laatste patch." en `walk_to`: "Stil bij het water om energie te krijgen."). De openbare site `https://alder.tovie.it.com/` gaf HTTP 200.
- Spelerstests: `pnpm -r typecheck` groen; `pnpm test` groen (server **126 tests** in 19 bestanden, web **27 tests** in 3 bestanden); `pnpm -r build` groen; `pnpm simulate:10d` groen (0 LLM-calls, autopilot).
- Opruiming: hygiëne-script dry-run en `-Apply` groen; 63,19 GB oud modelmateriaal verwijderd; D: 352,3 GB vrij; geen grote modelbestanden op C:.

**Wat Merlijn zelf nog moet doen / weten:**

1. **Na een reboot:** de tunnel start automatisch (Startup-launcher), maar **het Strata-model start nog niet automatisch**. Start het met `strata launch --preset "Alder Desktop"` of `scripts\start-alder-model.ps1` (of maak daar zelf een Taakplanner-item/Startup-snelkoppeling voor). Zonder model blijft de simulatie draaien op de autopilot.
2. **TRELLIS.2 + Alder:** het werkt gelijktijdig, maar de kaart is met ~19,5 van 20,5 GB vrijwel vol tijdens TRELLIS.2-pieken. Houd TRELLIS.2 op 512/1024, of stop Alder tijdelijk bij een zware 1536-run. Wil je meer marge, start Alder dan met `--set vram-reserve-mib=12000` (nog niet getest op snelheid).
3. **C:-ruimte:** tijdens gelijktijdig draaien groeide de Windows-pagefile op C: naar 42,5 GB (huidig gebruik 5,7 GB; C: nog 63,7 GB vrij). Geen modelbestanden op C:. Wil je C: structureel sparen, verplaats de pagefile naar D: via Systeemeigenschappen (admin, herstart); anders is 63,7 GB de krappe maar werkbare marge tijdens zware TRELLIS.2-jobs.
4. **NIM (optioneel):** als terugval of creatieve tier kun je in de VPS-`.env` `LLM_BIG_*` of `LLM_CREATIVE_*` naar NIM zetten met je eigen sleutel en model-ID; de lokale desktop blijft de standaard. Zet nooit een sleutel in git.
5. **Rapporteer een trage beslissing (>30 s) of fallbackpiek** tijdens TRELLIS.2-runs; dan kan de timeout/reservering worden bijgesteld of TRELLIS.2 worden gescheiden.

## 9. Noot bij de uitbreiding (17 december 2026)

De uitbreiding (grotere wereld, zeven needs, zes hulpacties, first person/spel-UI, klok gelijk aan Europe/Amsterdam, meer spraak- en tekenvariatie) verandert de modelkeuze en het VRAM-budget **niet**. Alder gebruikt voor beslissingen, slaapconsolidatie en het formuleren van korte hulp- of actiereacties hetzelfde lokale model: Inkling-2-Mini SQ-10 via Strata 0.2.33 met `LLM_REASONING_EFFORT=none`. De nieuwe LLM-calls zijn event-driven (na een voltooide hulpactie, naast gewone beslissingen en slaapconsolidatie), lopen via dezelfde single-concurrency DecisionWorker en hebben een korte timeout met deterministische terugval (`reaction_nl`). Er komen geen extra gelijktijdige calls of een tweede model bij; de VRAM-reservering voor TRELLIS.2 en het opruimbeleid op D: blijven zoals in dit document beschreven.
