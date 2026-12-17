# Modelkeuze voor Alder's Hollow

Stand: 17 december 2026. Dit document kiest een kleiner, nieuwer model voor creatieve diepte (muziek, tekeningen, keuzes en interesses) en beschrijft hoe je het via configuratie aansluit en weer terugschakelt.

> **Status nu:** er is nog **geen** nieuw model actief. De Pi (`http://aipi:11434/v1`) is offline en blijft de standaard voor `LLM_SMALL_*` en `LLM_BIG_*`; Alder draait op de deterministische fallback. LM Studio op de desktop staat uit en heeft geen LLM-gewichten; er is nog geen NIM-sleutel. De AI-laag heeft een aparte creatieve tier: `LLM_CREATIVE_BASE_URL`, `LLM_CREATIVE_MODEL`, `LLM_CREATIVE_API_KEY` en `LLM_CREATIVE_TIMEOUT_MS`. Laat je die leeg, dan erft de creatieve tier `LLM_BIG_*` (en anders `LLM_SMALL_*`). Bij een expliciet andere creative-host probeert de client na een fout eenmaal de eerstvolgende echt andere laag (`big`, dan `small`) en valt daarna terug op de deterministische autopilot. `LLM_JSON_MODE=true` (standaard) stuurt `response_format: {type:"json_object"}` mee; zet hem op `false` als een provider dat weigert.

## 1. Gemeten uitgangssituatie

| Plek | Wat er is (alleen-lezen gecontroleerd op 17 dec 2026) | Beperking |
|---|---|---|
| Pi `aipi` | Offline, niet bereikbaar vanaf pc en VPS; geen internet | Geen modellen of latency te meten; `qwen2.5:7b-instruct` in `.env` is een placeholder |
| VPS `tovie.it.com` | 23 GiB RAM (13 GiB gebruikt, 9,5 GiB vrij), 20 GiB swap (12 GiB gebruikt), 6 vCPU AMD Ryzen 9 9950X, schijf 18 GB vrij (91% vol); Ollama 0.20.7 actief op `127.0.0.1:11434` | Alleen cloud/stub-modellen in Ollama (geen lokale gewichten, `~/.ollama` 16K); drie Java-processen gebruiken samen ~8 GiB RSS; ruimte voor een lokaal model is krap |
| Desktop-pc | AMD Radeon RX 7900 XT (20 GB VRAM), 48 GB RAM, 107 GB schijf vrij; LM Studio CLI `lms.exe` aanwezig, server **OFF**; `~/.ssh/config` heeft `Host tovie.it.com` met sleutel; VPS kan desktop niet direct bereiken | Geen GGUF-LLM-gewichten in `C:\AI\LMStudio\models` (0 bestanden; alleen lege mappen); `lms server start` nodig; tunnel moet vanaf de desktop naar de VPS worden opgezet |
| Externe API | Nog geen key | NIM gratis proeftier is alleen voor prototypen en legt prompts/antwoorden vast |

## 2. Opties vergeleken

| Optie | Model(leuk) | Kosten | Aansluiting | Opbrengst voor muziek, tekeningen, keuzes/interesses | Risico's |
|---|---|---|---|---|---|
| **A. Desktop-GPU via LM Studio + reverse SSH-tunnel** | Gemma 4 12B (Q4_K_M, ~7-8 GB) of zwaarder Gemma 4 26B-A4B (~16-19 GB) / Qwen3.5 9B (~6,6-7,6 GB) | €0 extra (hardware is er al; stroom ~300 W onder belasting) | `lms server start --port 1234` op desktop; vanaf desktop `ssh -N -R 127.0.0.1:11435:127.0.0.1:1234 tovie.it.com`; VPS wijst `LLM_CREATIVE_*` naar `http://127.0.0.1:11435/v1` | **Best:** sterkere Nederlandse zinnen, rijkere motieven/ideeën, betere `why` en slaapconsolidatie; 12B is duidelijk dieper dan 4B | Desktop en tunnel moeten aan staan; SSH-tunnel kan wegvallen (valt netjes terug); geen extra geheugen op VPS |
| **B. Externe OpenAI-compatibele API (NVIDIA NIM)** | `z-ai/glm-5.3-flash` (sterk Nederlands), `google/gemma-4-31b-it`, `nvidia/nemotron-3.5-lightning-30b-a3b`; catalogus wisselt | Gratis proeftier: 40 req/min, 10.000 req/dag per account, geen creditcard maar telefoonverificatie; productie vraagt betaalde/Enterprise-licentie | API-key van `build.nvidia.com`; `LLM_CREATIVE_BASE_URL=https://integrate.api.nvidia.com/v1`, `LLM_CREATIVE_MODEL=...`, `LLM_CREATIVE_API_KEY=nvapi-...` in VPS `.env` (mode 600) | **Hoogste kwaliteit** voor diepe keuzes, dagboek/kompas en creatieve ideeën zonder eigen hardware | Proeftier is niet voor productie; NVIDIA legt input/output vast ("to improve NVIDIA products"); internet/privacy en quota-afhankelijkheid; modellen kunnen verdwijnen |
| **C. Klein lokaal model op de VPS (Ollama)** | `qwen3.5:4b` (3,3-4,0 GB download, ~4,2 GiB piek bij 8K context) of lichter `qwen3.5:2b` (2-3 GB); `qwen3.5:9b` (6,6 GB, ~7,3 GiB piek) is te krap | €0 extra; kost ~3-4 GB schijf en RAM/swap op een al volle VPS | `ollama pull qwen3.5:4b`; `LLM_CREATIVE_BASE_URL=http://127.0.0.1:11434/v1`, `LLM_CREATIVE_MODEL=qwen3.5:4b` | Matig: bruikbaar voor korte motieven, maar 4B is vlakker en herhaalt sneller; benchmarks noemen herhalingslussen bij Nederlands; 9B past niet veilig | Dicht bij 91% schijf en 12 GiB gebruikte swap; kan andere sites op de VPS vertragen of OOM geven; traag op CPU (orde 4-13 tok/s, afhankelijk van vCPU/context) |
| **D. Pi (wanneer weer online)** | `qwen3.5:4b`, Gemma 4 E4B of Llama 3.2 3B; pas na `scripts/pi-discovery.py` het echte model kiezen | €0 extra; stroom van de Pi | `http://aipi:11434/v1`; blijft standaard voor `LLM_SMALL_*` en `LLM_BIG_*` | Goed voor dagelijkse keuzes en korte reacties; voor creatieve diepte minder dan 12B/30B | Pi is nu offline; kwaliteit/snelheid afhankelijk van Pi-hardware en RAM |

## 3. Modellen per plek (praktisch)

### Desktop (20 GB VRAM, 48 GB RAM)
- **Aanbevolen startmodel:** **Gemma 4 12B** (Q4_K_M, ~7-8 GB). Sterke Nederlandstalige schrijfkwaliteit in de familie, creatieve Elo ~1.290, Apache 2.0, ruim binnen 20 GB VRAM met ruimte voor context. In LM Studio zoeken naar "Gemma 4 12B GGUF Q4_K_M" en de exacte model-ID uit `GET /v1/models` gebruiken.
- **Alternatief voor strikte JSON/meertaligheid:** **Qwen3.5 9B** (Q4_K_M, ~6,6-7,6 GB, 256K context, Apache 2.0). Goede instructie-opvolging, maar creatief iets minder sterk dan Gemma 4 12B.
- **Zwaarder (als 20 GB het toelaat):** **Gemma 4 26B-A4B** (~16-19 GB, MoE met 4B actief) of **Qwen3.8 27B** (Q4, ~18 GB, krap). Alleen kiezen na een test met korte context; laat anders ruimte voor de desktop-GPU.
- **Niet aanbevolen voor Nederlandse creatieve tekst:** `gpt-oss-20b` (creatieve rang lager in 2026-vergelijkingen).

### VPS (alleen als lichte terugvaloptie)
- `qwen3.5:4b` is het enige model dat qua schijf (3,4 GB) en RAM (4,2 GiB piek) misschien past, maar de VPS heeft 9,5 GiB vrij en 12 GiB swap in gebruik. Test eerst met `free -h` en `ollama ps`; gebruik `OLLAMA_MAX_LOADED_MODELS=1`, korte context (4K) en `OLLAMA_KEEP_ALIVE=5m`.
- `gemma4:e4b` (6,6-9,5 GB) en `qwen3.5:9b` (6,6 GB / ~7,3 GiB piek) zijn te zwaar voor de huidige vrije ruimte.

### Pi (standaard, zodra online)
- Houd `LLM_SMALL_*`/`LLM_BIG_*` op `http://aipi:11434/v1` en zet na `python scripts/pi-discovery.py` + `pnpm pi:health` het echte model in `.env`. Kandidaten: `qwen3.5:4b`, `gemma4:e4b`, `llama3.2:3b`, afhankelijk van het RAM van de Pi.

### NVIDIA NIM (alleen met key van Merlijn)
- **Eerste keuze:** `z-ai/glm-5.3-flash` — in de NL-LLM-test 2026 als beste lokale/middelgrote model voor Nederlands genoemd (1,2 fouten per 100 woorden) en gratis endpoint in de catalogus van december 2026.
- **Terugvalopties:** `google/gemma-4-31b-it` (sterk Nederlands, 262K context), `nvidia/nemotron-3.5-lightning-30b-a3b` (30B MoE, 3B actief, snel) of `openai/gpt-oss-20b`.
- **Niet vastpinnen:** `mistralai/mistral-large-4-1t-a52b` stond in de catalogus met een deprecatie-waarschuwing. Controleer vóór activeren `/v1/models` en het "Free Endpoint"-label; gratis modellen kunnen maandelijks wijzigen.

## 4. Wat het oplevert voor Alder

- **Muziek (`music_patch`):** de LLM kiest nu vooral de naam/het idee en de reden; de synthpatch zelf komt deterministisch uit `ArtifactGenerator`. Een sterker creatieve tier geeft rijkere namen, sfeerbeelden en muzikale bedoelingen in `why`/`speech` en koppelt muziek aan interesses en herinneringen. De noten, het tempo en de golfvorm blijven procedureel; echte muzikale compositie vraagt later een uitbreiding van het artifact-contract.
- **Tekeningen ("foto's"):** Alder maakt momenteel procedurele SVG-schetsen (`drawing`), geen rasterfoto's. De LLM levert het motief en de gedachte; een groter model zorgt voor gevarieerdere, betekenisvollere motieven en minder herhaling. Een echte fotogenerator zou een aparte beeld-API zijn en valt buiten deze ronde.
- **Keuzes en interesses:** dit is waar een groter model het meest oplevert. Betere `why`-teksten, meer samenhang tussen herinneringen, overtuigingen en karakterblad, minder herhaling en rijkere dagboek-, kompas- en interesseteksten tijdens de slaapconsolidatie. De 4B VPS-optie levert hier duidelijk minder dan 12B+ of NIM.

## 5. Aanbeveling

1. **Kies A (desktop-GPU via LM Studio + reverse SSH-tunnel) als creatieve tier.** Beste balans tussen kwaliteit, privacy en kosten: de RX 7900 XT (20 GB) is al aanwezig, de VPS houdt zijn schaarse RAM vrij, en de Pi blijft de standaard voor dagelijkse beslissingen. Merlijn hoeft alleen een model in LM Studio te downloaden, de server te starten en de tunnel aan te zetten.
2. **Runner-up: B (NIM met eigen key).** Eenvoudigst om te proberen en mogelijk de sterkste teksten, maar alleen als Merlijn akkoord gaat met de proeftiervoorwaarden (NVIDIA legt prompts/antwoorden vast) en de key lokaal in de VPS-`.env` zet.
3. **C (klein lokaal model op de VPS)** alleen als noodterugval wanneer de desktop uit staat en er geen key is. Niet als hoofdkeuze door de krappe schijf/RAM en de beperkte Nederlandse creatieve kwaliteit van 4B.
4. **D (Pi)** blijft de standaard voor `LLM_SMALL_*` en `LLM_BIG_*` zodra hij weer online is.

## 6. Activeren en testen

### A. Desktop-GPU via tunnel (aanbevolen)

Op de desktop (eenmalig):
1. Download in LM Studio een GGUF-model, bijvoorbeeld **Gemma 4 12B Q4_K_M** (~7-8 GB), en noteer de model-ID.
2. Start de server alleen op localhost: `lms server start --port 1234` (standaard `127.0.0.1:1234`; gebruik **niet** `--bind 0.0.0.0`). Zet desgewenst "Require Authentication" aan en maak een token.
3. Test lokaal: `curl -sS http://127.0.0.1:1234/v1/models` (met token: `-H "Authorization: Bearer <token>"`).
4. Start de tunnel vanuit de desktop (PowerShell; `tovie.it.com` staat al in `~/.ssh/config`):
   ```powershell
   ssh -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -N -R 127.0.0.1:11435:127.0.0.1:1234 tovie.it.com
   ```
   Op de VPS staat `GatewayPorts no` (standaard), dus de tunnel luistert alleen op `127.0.0.1:11435`. Houd het venster open of start dit via Taakplanner; `autossh` is niet geïnstalleerd. Tailscale op de desktop is een alternatief, maar vereist een extra installatie.

Op de VPS (zonder root):
```bash
ssh tovie.it.com
curl -sS http://127.0.0.1:11435/v1/models | head -c 400   # tunnel + LM Studio bereikbaar?
# Zet in /home/tovieit/sites/alders-hollow/.env (mode 600):
# LLM_CREATIVE_BASE_URL=http://127.0.0.1:11435/v1
# LLM_CREATIVE_MODEL=<exacte model-ID uit /v1/models>
# LLM_CREATIVE_API_KEY=<LM Studio-token of leeg>
# LLM_CREATIVE_TIMEOUT_MS=45000
export XDG_RUNTIME_DIR=/run/user/$(id -u)
export DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus
systemctl --user restart alders-hollow-server
curl -fsS https://alder.tovie.it.com/api/v1/facts | head -c 600
```
Controleer daarna in `/api/v1/feed` en `/api/v1/artifacts` of creatieve acties rijker worden; in `/api/v1/facts` zie je welk endpoint/model de server gebruikt.

### B. NVIDIA NIM met key

1. Maak een key op <https://build.nvidia.com> (gratis Developer Program; telefoonverificatie).
2. Zet in de VPS-`.env` (nooit in git of chat):
   ```
   LLM_CREATIVE_BASE_URL=https://integrate.api.nvidia.com/v1
   LLM_CREATIVE_MODEL=z-ai/glm-5.3-flash
   LLM_CREATIVE_API_KEY=nvapi-...
   LLM_CREATIVE_TIMEOUT_MS=45000
   ```
3. Test vanaf de VPS zonder de sleutel te printen:
   ```bash
   curl -fsS https://integrate.api.nvidia.com/v1/chat/completions \
     -H "Authorization: Bearer $LLM_CREATIVE_API_KEY" -H 'Content-Type: application/json' \
     -d '{"model":"z-ai/glm-5.3-flash","messages":[{"role":"user","content":"Antwoord met OK."}],"max_tokens":8}'
   ```
4. Herstart `alders-hollow-server` en controleer `/api/v1/facts` en `/api/v1/feed`. Bij 429/5xx/time-out schakelt de circuit breaker de tier uit en valt Alder terug op de Pi/automatische piloot.

### C. Klein lokaal model op de VPS (alleen terugval)

```bash
ollama pull qwen3.5:4b
curl -sS http://127.0.0.1:11434/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"qwen3.5:4b","messages":[{"role":"user","content":"Antwoord met OK."}],"max_tokens":8,"stream":false}'
# Daarna in .env:
# LLM_CREATIVE_BASE_URL=http://127.0.0.1:11434/v1
# LLM_CREATIVE_MODEL=qwen3.5:4b
# LLM_CREATIVE_API_KEY=
# LLM_CREATIVE_TIMEOUT_MS=45000
```
Stop/verwijder bij problemen met `ollama rm qwen3.5:4b` en haal de `LLM_CREATIVE_*`-regels weg.

### Terug naar de Pi als standaard / noodval

- Laat `LLM_SMALL_*` en `LLM_BIG_*` altijd naar de Pi wijzen (`http://aipi:11434/v1`).
- Maak `LLM_CREATIVE_*` leeg om de creatieve tier automatisch op `LLM_BIG_*`/`LLM_SMALL_*` te laten terugvallen, of zet `LLM_ENABLED=false` om direct de deterministische autopilot te gebruiken. Herstart daarna `alders-hollow-server`.
- Instellingen staan uitsluitend in de server-`.env`; de frontend en git bevatten geen sleutels of endpoint-URL's.

## 7. Wat is getest en wat niet

- **Getest (in deze golf):** configuratie en fallback van de AI-laag in de servertests (`apps/server/test/brainLlm.test.ts` en `apps/server/test/llmTiers.test.ts` met 8 tests); bestaande tests en simulatie blijven groen. De creatieve timeout staat standaard op 45 s, zodat een dode tunnel de beslissingswachtrij niet 90 s blokkeert; verhoog dit alleen als het model aantoonbaar snel genoeg antwoordt.
- **Niet live getest:** LM Studio-tunnel (server stond uit en er zijn geen gewichten), NIM-call (geen key) en een lokaal VPS-model (niet gepulld wegens schijf-/RAMdruk en alleen-lezen opdracht). De commando's hierboven zijn het concrete, controleerbare activeringsplan.

## 8. Wat Merlijn moet leveren

Kies één van deze twee voor creatieve diepte:
- **Voorkeur:** zet LM Studio aan met een model (bijv. Gemma 4 12B Q4_K_M), start de reverse SSH-tunnel en geef de exacte model-ID door; dan zet ik de VPS-`LLM_CREATIVE_*` goed en test ik het live.
- **Alternatief:** maak een NVIDIA NIM-key en zet hem zelf in de VPS-`.env` (of geef toestemming om hem lokaal in te voeren zonder hem in chat/commit te tonen).
Optioneel: geef toestemming om `qwen3.5:4b` op de VPS te pullen als lichte terugval (kost ~3,4 GB schijf en ~4,2 GiB RAM).

## Bronnen

- NIM API en models: <https://build.nvidia.com/llms.txt>, <https://docs.api.nvidia.com/nim/reference/llm-apis>, <https://docs.api.nvidia.com/nim/docs/run-anywhere>
- NIM gratis proeftier, limieten en datatermijn: <https://mvalentsev.github.io/awesome-free-ai-coding/providers/nvidia-nim/> (gecontroleerd 7-10 december 2026), <https://byoklist.com/guides/nvidia-api-key>
- Modelgroottes/snelheden 2026: <https://computingforgeeks.com/ollama-models-cheat-sheet>, <https://www.arct.cloud/blog/best-ollama-models-cpu>, <https://vdf.ai/blog/best-local-llm-for-writing/> (7 nov 2026)
- Nederlands en meertalig: <https://www.allsubjectsmatter.nl/which-ai-model-writes-the-best-dutch>, <https://huggingface.co/Qwen/Qwen3.5-9B>, <https://aclanthology.org/2026.aacl-long.203.pdf>
- LM Studio server/tunnel: <https://lmstudio.ai/docs/cli/serve/server-start>, <https://lmstudio.ai/docs/developer/core/authentication>, <https://lmstudio.ai/docs/cli/server-start>
