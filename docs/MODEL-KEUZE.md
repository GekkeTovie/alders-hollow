# Modelkeuze voor Alder's Hollow

Stand: 18 december 2026. Deze versie vervangt de Strata-versie van 17 december 2026. **Alder's AI-laag draait op de desktop-GPU van Merlijn, niet op de VPS of de Pi.**

> **Status nu (live):** **Inkling-2-Mini als GGUF IQ2_XXS via llama.cpp** (mainline build b13369, ROCm/HIP) op `http://127.0.0.1:8080`, alias `inkling-2-mini-sq-10`. De bestanden staan op `D:\inkling-llama`; de VPS bereikt het model via de reverse SSH-tunnel (`127.0.0.1:11435` → desktop `127.0.0.1:8080`). De VPS-`.env` gebruikt `LLM_MAX_TOKENS=350`, `LLM_TEMPERATURE=0.8`, `LLM_REASONING_EFFORT=none` en `LLM_SMALL_TIMEOUT_MS=60000`. Denken staat uit (0 denktokens) door een eigen chat-template plus logit-bias. Strata en de oude SQ-10 zijn uitgezet en verwijderd.

## 1. Uitgangspunt en besluit

Merlijn gaf vier kaders mee:

1. Het model draait op zijn desktop (RX 7900 XT, 20 GB VRAM, Ryzen 7 5800XT, 48 GB RAM, Windows 11), niet op de VPS of de Pi.
2. Het model moet **niet te slim** zijn voor zijn eigen project: een klein, snel model zoals Inkling-2-Mini is genoeg.
3. TRELLIS.2 (image-to-3D) moet tegelijk op dezelfde 20 GB-kaart kunnen draaien, o.a. voor de item-forge worker.
4. Bij een modelwissel verdwijnt het oude model echt en komen grote bestanden op D:, niet op C:.

**Besluit:** **Inkling-2-Mini GGUF `IQ2_XXS`** via **llama.cpp build b13369** met de eigen chat-template en logit-bias (denken uit, compacte JSON). `LLM_MAX_TOKENS=350` op de VPS, binnen de clamp van 350 in `validation.ts`. Qwen4-35B-A3B en Strata SQ-10 zijn afgewezen/vervallen (zie secties 3 en 6).

## 2. Denken: cijfers en oplossing

Zonder maatregel denkt Inkling-2-Mini in llama.cpp nog steeds na, ook met `reasoning_effort: "none"` (de template zet "Thinking effort level: 0"). Gemeten met IQ2_XXS op de GPU, `max_tokens 1000`, default template:

| Scenario | Denktokens | Contenttokens | Totaal | Finish | Muur |
|---|---|---|---|---|---|
| S1 (altaar, verzoek + Tik op rug) | 712 | 283 | 995 | `length` | 7,8–17,9 s |
| S2 (04:30, De Roost, moe) | 232 | 153 | 392 | `stop` | 7,8–17,9 s |
| S3 (23:40, Uitkijkpunt, mist) | 300 | 252 | 559 | `stop` | 7,8–17,9 s |

**Wat dat betekent voor het budget van 300 tokens:** bij max 300 gaat **100%** van het budget op aan denken bij S1 en S3 (300 denktokens, daarna geen JSON meer); bij S2 gaat **77%** (232 van 300) op aan denken en worden de 153 contenttokens afgekapt na 68 tokens, midden in de JSON. Het antwoord is dan ongeldig. Meer tokens geven lost het niet op binnen de serverclamp van 350: S1 heeft zelfs met 1000 nog te weinig, S2 en S3 hebben 392 en 559 nodig.

**Oplossing (bewezen):**

1. **Chat-template** `D:\inkling-llama\templates\inkling-json.jinja`: opent het antwoordblok direct (`<|message_model|><|content_text|>`, geen denkblok) en voegt een korte hint toe: één compact JSON-object op één regel, Engelse taal volgens de systemprompt, `feeling_words` ≤12 woorden, `thought` ≤25 woorden, korte `why`, geen markdown.
2. **Logit-bias** `-100` op de denk-token `200008` en op 25 newline-tokens (198, 68014, 68017, 68019, 68247, 70392, 77928, 90346, 117762, 118472, 125285, 142647, 149865, 149867, 149868, 149871, 149872, 149874, 149875, 150148, 150213, 150835, 152441, 160988, 197045). Elke token heeft een **herhaalde** `--logit-bias ID-100`-vlag (een komma-gescheiden lijst gaf problemen). De waarschuwing "DEPRECATED ... only last value will be used" verschijnt, maar alle biases werken: output heeft 0 denktokens en 0 newlines.

Resultaat met deze combinatie: **0 denktokens, 0 nieuwe regels, geldig JSON-object**, `finish_reason: stop`.

## 3. Meetresultaten per variant (GPU, 18 december 2026)

Llama.cpp b13369 op de RX 7900 XT. VRAM = adapter dedicated (max gemeten) / proces dedicated. Kwaliteit = streng bench-schema op S1–S3 uit `prompts.json` (temperatuur 0,7; `reasoning_effort: none`). Let op: de bench gebruikte de oudere Nederlandse prompt, terwijl de live validatie (`EnglishDecisionV21Schema`) Engels eist; de benchcijfers zeggen dus iets over schema en denken, niet over live taalvaliditeit. `motif > 44 tekens` bestaat live niet (`params` is een vrije record).

| Variant | VRAM adapter / proces | Geldige JSON | Outputtokens | Decode tok/s | Muur (3 scenario's) | Oordeel |
|---|---|---|---|---|---|---|
| **IQ2_XXS + template + bias, max 300** | 10,25–10,36 GB / 8,76–8,79 GB | 7/9 streng (2× S1 tegen 300: `length`, JSON afgekapt) | 105–300 | 68–71 | 2,9–7,7 s | Te krap met 300 |
| **IQ2_XXS + template + bias, max 350** | 10,25–10,36 GB / 8,76–8,79 GB | **8/9 streng** (1× `motif > 44 tekens`, live geen fout; benchprompt Nederlands) | 177–309, alle `stop` | 66–71 | 2,9–4,7 s | **Gekozen** |
| **IQ1_S + template + bias, max 300** | 9,57 GB / ±8,08 GB | **9/9 streng**, alle `stop` | 186–292 | 64–72 | 2,9–8,2 s | Reserve: 0,8 GB meer marge, iets lagere kwaliteit |
| Q2_K_XL | 11,09 GB | 0/9: `HTTP 500: got exception: Unexpected empty grammar stack after accepting piece: (200057)`; gewone prompt gaf lege content | 0 | — | — | Afgewezen (kapot in deze build) |
| Strata SQ-10, 8,06 GB experts (referentie 17-12) | 12,36 GB / — | 3/3 | — | 67–71 (warm) | — | Was live; verwijderd |
| Strata SQ-10, 8,06 GB experts + `vram-reserve-mib=12000` | 13,18 GB / 11,76 GB | niet gebenchmarkt | — | — | — | Geen winst: reservering verlaagt de expertlimiet niet |
| **Strata SQ-10, 4,5 GB experts** | **9,69 GB / 8,28 GB** | 4/5 streng (1× thought >25) | 188–279 | **8,5–10,6** | **47,9–58,7 s** | Onbruikbaar traag |

Aanvullende cijfers:

- llama.cpp prefill is ongeveer **1.090–1.200 tok/s**; het laden van IQ2_XXS duurt warm enkele seconden (koude HDD-load tientallen seconden tot ±80 s).
- **Strata met lagere expert-VRAM:** `vram-experts-gb 4.5` laat de kaart van 13,18 naar **9,69 GB** gaan (proces 11,76 → 8,28 GB): **3,5 GB minder** dan de meting met 8,06 GB experts in dezelfde sessie (2,7 GB minder dan de oude referentie van 12,36 GB). De prijs is groot: decode zakt van 67–71 naar **8,5–10,6 tok/s** (verlies ±57–62 tok/s, **85–88% langzamer**), prefill naar 104–173 tok/s en een beslissing duurt **48–59 s** in plaats van 3–8 s. Daarom is Strata niet gehouden.
- Kwaliteitsreferentie Unsloth (KLD, lager is beter): Q2_K_XL 0,0595; IQ2_XXS 0,0726; IQ1_S 0,0911. IQ1_S is de kleinere reserve met meer VRAM-marge.
- `Ternary-Bonsai-2-9B-Q2_0.gguf` is niet verder getest: de eerdere CPU-test gaf 1/3 geldig en taalfouten.

## 4. Gekozen opstelling

- **Engine:** `D:\inkling-llama\engine\llama-b13369\llama-server.exe` (mainline llama.cpp `1.2.0-dev`, build 13369, Windows ROCm/HIP). ROCm-map `C:\Users\TovieIT\.lmstudio\extensions\backends\vendor\win-llama-rocm-vendor-v6\bin` staat in PATH; `hipblas.dll` staat in de engine-map.
- **Model:** `D:\inkling-llama\models\Inkling-2-Mini-UD-IQ2_XXS.gguf` (8.486.237.632 bytes = 8,49 GB). Staat op D:, niet op C:.
- **Template:** `D:\inkling-llama\templates\inkling-json.jinja` (antwoordblok direct open + compacte-JSON-hint met woordlimieten).
- **Vlaggen:** `--alias inkling-2-mini-sq-10 --host 127.0.0.1 --port 8080 -ngl 99 -fa on -c 8192 -np 1 -t 8 --chat-template-file ...` plus de 26 `--logit-bias ID-100`-vlaggen. Er is geen idle-unload: het model blijft geladen zolang llama-server draait.
- **Starten/stoppen (desktop):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1            # start en wacht op /health
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1 -Stop      # stopt llama-server
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-alder-model.ps1 -InstallAutostart
  ```
  `-InstallAutostart` is uitgevoerd: `AldersHollowModel.vbs` staat in de Startup-map en start het model bij aanmelding verborgen. Logs: `D:\inkling-llama\logs\llama-server-alder.out.log` en `.err.log`.
- **Tunnel:** ongewijzigd. `scripts\desktop-tunnel.ps1` (watchdog) stuurt VPS `127.0.0.1:11435` naar desktop `127.0.0.1:8080`; autostart `AldersHollowTunnel.vbs`.
- **VPS-`.env`** (`/home/tovieit/sites/alders-hollow/.env`, back-up `.env.bak-20261218-llamacpp`):
  ```dotenv
  LLM_ENABLED=true
  LLM_SMALL_BASE_URL=http://127.0.0.1:11435/v1
  LLM_SMALL_MODEL=inkling-2-mini-sq-10
  LLM_SMALL_API_KEY=
  LLM_SMALL_TIMEOUT_MS=60000
  LLM_MAX_TOKENS=350
  LLM_TEMPERATURE=0.8
  LLM_REASONING_EFFORT=none
  ```
  `LLM_BIG_*` en `LLM_CREATIVE_*` blijven leeg en erven hetzelfde model. Na de wijziging zijn `alders-hollow-server` en `alders-hollow-web` herstart.
- **Alternatief bij meer VRAM-marge:** start met `-Model D:\inkling-llama\models\Inkling-2-Mini-UD-IQ1_S.gguf` (9,57 GB, 9/9 geldig bij 300). Niet gekozen omdat IQ2_XXS bij 350 de betere kwaliteit geeft en binnen de kaart past.

## 5. Kwaliteit en live test

**Echte live prompt (Engels).** De Alder-server gebruikt `PromptBuilder.decisionSystemPrompt()` (Engels) en `EnglishDecisionV21Schema`: alleen Engels, `feeling_words` ≤12 woorden, `thought` ≤25 woorden, 1–3 `moves` uit `available_actions`, `why` verplicht, optioneel `lookup`/`maker_request`. Bij een validatiefout volgt één repair-retry (temperatuur ≤0,4); daarna fallback. Met de echte PromptBuilder zijn drie scenario's gemaakt (E1 altaar 22:10, E2 De Roost 04:30, E3 Uitkijkpunt 23:40) en via de VPS-tunnel (`127.0.0.1:11435`) getest met live instellingen: `max_tokens 350`, `temperature 0.8`, `response_format json_object`, `reasoning_effort none`.

- **Vóór de aangescherpte hint:** 4/6 eerste antwoorden geldig; 2× alleen `thought > 25 woorden`; de repair-retry loste dat geval niet op (28 woorden).
- **Na de aangescherpte hint** (met expliciete woordlimieten): **5/6 eerste antwoorden geldig**; 1× `thought > 25 woorden`. De repair-retry werkte in een aparte steekproef (29 → 19 woorden, 4,9 s); op diezelfde zes is de repair niet opnieuw gemeten.
- Antwoorden: 195–314 completion-tokens, alle `finish stop`, 0 newlines, 0 `reasoning_content`, decode 66–69 tok/s, muur 4,0–7,4 s per verzoek (eerste koude verzoek na herstart 18,2 s; nog binnen de 60 s-timeout). Promptgrootte ±2.655 tokens.
- **Oudere Nederlandse benchprompt:** max 300 → 7/9 streng; max 350 met de eerste hintversie → 8/9 streng (1× `motif > 44`; de Nederlandse benchprompt valt live af op de Engelse taaleis); met de definitieve hint één run op 350 → 2/3 streng (S1: `thought > 25` én 4 moves, 347 tokens; S2/S3 geldig met 191/202 tokens). De live Engelse prompt is maatgevend en daarvan zijn de cijfers hierboven beter.

**Live status na de overstap:** `https://alder.tovie.it.com/api/v1/facts` toont `llm.enabled: true`, `endpoint_host: 127.0.0.1:11435`, `small_model` en `big_model` = `inkling-2-mini-sq-10`, `timeout_ms: 60000`, `circuit_open: false`. De tunnel geeft `{"status":"ok"}` en `/v1/models` toont de alias. Alder slaapt tussen 09:00 en 16:00 (wereldtijd, 3× tempo); daardoor is er na de herstart nog **geen automatische Alder-beslissing** met bron `small_model` gevallen. `model_calls_today` (513) en de 25 `small_model`-items in de feed zijn van de Strata-sessie van vanochtend. De eerste echte beslissing na het ontwaken (15:00/16:00) moet in `/feed` en `/facts` (`last_success_at`) worden gecontroleerd. Tijdens de eerste TRELLIS-job (SDXL-fase) antwoordde het model via de tunnel in 4,04 s met geldige JSON (thought 21 woorden).

## 6. TRELLIS.2, item-forge worker en VRAM-budget

TRELLIS.2 draait op dezelfde desktop via ComfyUI 0.49.0 (ROCm) op `127.0.0.1:8188`.

- **Opstarten (stand 27 december 2026):** er is geen aparte ComfyUI-autostart meer; `TrellisComfyUI.vbs` en `install-item-forge-autostart.ps1` bestaan niet meer. ComfyUI start alleen als Merlijn afwezig is (geen game en idle ≥ 120 s bij de WacOS-eigenaar; de standalone terugval gebruikt 300 s): de aanwezigheidswatcher start `trellis.py server`, dat met `wait_s=1800` op poort 8188 wacht en ComfyUI via `D:\trellis2\bin\start-server.cmd`-equivalent opstart. Een koude start vanaf de HDD duurde eerder ±25 min; op 27 december 2026 was een start 91 seconden. De eerste job bleef daardoor lang in de SDXL-laadfase.
- **Worker:** `scripts\trellis\start-item-forge-worker.cmd` is een watchdog-lus die `D:\trellis2\venv\Scripts\python.exe scripts\trellis\item-forge-worker.py --poll 5 --pause-file D:\trellis2\logs\comfyui-pause.flag --status-file D:\trellis2\logs\item-forge-status.json --lock-file D:\trellis2\logs\item-forge-worker.lock` draait. `AldersHollowItemForge.vbs` in de Startup-map start die lus verborgen. De gebruikersvariabelen `TRELLIS_WORKER_TOKEN` (ingesteld op de desktop, gelijk aan de VPS-`.env`) en `ALDER_API_BASE=https://alder.tovie.it.com` zijn nodig en staan nu in de gebruikersomgeving. De worker logt naar `%LOCALAPPDATA%\AldersHollow\item-forge-worker.log`, kapt foutmeldingen af op 480 tekens (serverlimiet 500), wacht bij een pauze of weggevallen ComfyUI binnen dezelfde claim en heeft een single-instance lock.
- **Watcher en healthcheck:** de WacOS-telemetriedienst (`%LOCALAPPDATA%\Programs\WacOS\bin\wacos-telemetrie.py`) draait `D:\trellis2\tools\game_watcher.py` in-process en is de enige eigenaar van het starten/stoppen van ComfyUI; de losse taak `AldersHollow-TrellisPresenceWatcher` staat daarom uit. De watcher schrijft `D:\trellis2\logs\game-watcher.log`. `scripts\trellis\trellis-health.py` controleert worker, watcher (WacOS of standalone), ComfyUI, pauze-vlag, queue via de API, HTTP-status van de laatst geleverde GLB/preview en open Maker-verzoeken; met `--guard` herstart hij worker en zo nodig de WacOS-telemetrie. De taak `AldersHollow-TrellisHealth` draait die guard elke 15 minuten (verborgen via `trellis-health-guard.vbs`); status staat in `%LOCALAPPDATA%\AldersHollow\trellis-health.json` en `.log`.
- **Eerste job:** de worker claimde om 11:50:07 job 2 (`strange_stone`, seed 12345). De queue stond daarna op 1 claimed, 17 queued.
- **VRAM tijdens de eerste TRELLIS-job (SDXL + 3D):** tijdens het SDXL-laden adapter **15,55–16,07 GB**, tijdens de SDXL-generatie **17,36 GB**, tijdens de TRELLIS-3D-fase **19,32–19,46 GB** van 20,46 GB (ComfyUI-proces 5,28–9,52 GB, llama-server 8,79 GB, desktop/dwm/zen ±1,7 GB). Er bleef in de 3D-fase **±1,0 GB** vrij. Alder gaf tijdens de 3D-fase een geldig antwoord in 5,2 s (223 tokens, `stop`). De 3D-job was bij afronden nog bezig (na ±6 min in de 3D-fase). De marge is krap: bij grotere resoluties of een zwaardere TRELLIS-run kan de kaart vol raken. Houd TRELLIS.2 op 512/1024, stop Alder tijdelijk met `scripts\start-alder-model.ps1 -Stop`, of gebruik IQ1_S (0,8 GB kleiner).

## 7. Opruiming en schijfruimte

- Strata is gestopt en de SQ-10-gewichten zijn verwijderd: `D:\AI\strata\models\inkling-2-mini\Inkling-2-Mini-SQ-10.strata` (10,47 GB) plus `tokenizer.json` en de preset `alder-desktop.json` en launchbestanden. Geen back-up.
- D: had 317 GB vrij en heeft nu **326 GB** vrij; C: heeft **98 GB** vrij. Engine, modellen, templates en logs van llama.cpp staan op `D:\inkling-llama`.
- Opgeruimd: `D:\inkling-llama\stop_gpu_watch`. De oude Qwen4-modellen waren al eerder verwijderd (63,19 GB).
- Nog op D: `IQ1_S` (7,76 GB, reserve), `Q2_K_XL` (9,14 GB, kapot in deze build; mag weg) en `Ternary-Bonsai-2-9B-Q2_0.gguf` (2,56 GB, niet gebruikt).

## 8. Wat Merlijn nog moet weten

1. **Eerste echte beslissing:** controleer na 16:00 in `/api/v1/feed` of er nieuwe `small_model`-items zijn en in `/api/v1/facts` of `last_success_at` gevuld is. Als Alder vaak fallback toont terwijl llama-server gezond is, kijk dan naar de verhouding `valid_after_repair` versus `fallback` (de repair-retry vangt lange thoughts op).
2. **Autostart:** in de Startup-map staan `AldersHollowItemForge.vbs` (worker) en `AldersHollowTunnel.vbs`; `AldersHollowModel.vbs.disabled` en `TrellisComfyUI.vbs.disabled` staan uit in `%LOCALAPPDATA%\AldersHollow`. ComfyUI start via de WacOS-telemetrie (`game_watcher.py`) alleen bij afwezigheid; de taak `AldersHollow-TrellisHealth` draait elke 15 minuten de healthcheck-guard. De worker gebruikt de gebruikersvariabele `TRELLIS_WORKER_TOKEN`; die staat niet in git of in de repo-`.env`.
3. **TRELLIS naast Alder:** tijdens de SDXL-fase is er ±4,5 GB VRAM over. Bij een zware TRELLIS-3D-run is de marge kleiner; stop Alder dan tijdelijk met `scripts\start-alder-model.ps1 -Stop` en start hem daarna weer (10–30 s laden). Houd TRELLIS.2 op 512/1024.
4. **ComfyUI-start:** vandaag duurde de koude start ±25 min door de langzame HDD; een warme start is 1,5–2,5 min. De worker wacht netjes zolang ComfyUI nog niet bereikbaar is (hij claimt pas werk als ComfyUI antwoordt).
5. **Denken:** het 300-tokenbudget ging zonder maatregel 77–100% op aan denken; nu is dat 0% en blijft het volledige budget voor de JSON. `LLM_MAX_TOKENS=350` is de serverclamp; hoger zetten heeft geen effect.
6. **Schijf:** D: 326 GB vrij, C: 98 GB vrij. `Q2_K_XL` (9,14 GB) is onbruikbaar en kan weg.

## 9. Noot bij de uitbreiding

De uitbreiding van 17 december (grotere wereld, zeven needs, zes hulpacties, first person/spel-UI, wereldklok op 3× tempo van 8 echte uren per werelddag) verandert de modelkeuze niet: dezelfde llama.cpp-server met `inkling-2-mini-sq-10` bedient gewone beslissingen, hulp- en actiereacties en slaapconsolidatie via `LLM_SMALL_*`/`LLM_BIG_*`; `LLM_REASONING_EFFORT=none` blijft staan en het tokenbudget is 350.
