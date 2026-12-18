# Tempo-trace: live baseline vs. twee varianten

Bron: `..\..\docs\evidence\live-actions.json` (2297 actielogs).

| variant | acties | acties/uur | mediaan gat (s) | p10 gat (s) | pauzes | rust | rustshare | aandachtshare | tempo_score |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| live baseline | 2297 | 52.53 | 44.03 | 5 | 0 | 165 | 0.07 | 0.36 | 0.15 |
| steady | 2297 | 51.6 | 35 | 35 | 2297 | 2458 | 1 | 0.36 | 0.64 |
| attentive | 2297 | 41.12 | 50 | 50 | 2297 | 2459 | 1 | 0.36 | 0.67 |

Gekozen variant: **attentive**.

Hoogste tempo_score (rust + aandacht + pauzes), met lagere acties per uur; kies attentive als die wint.
