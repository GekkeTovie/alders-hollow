# Focus-trace: lange blokken in echte tijd

De sessies rekenen in echte simtijd (1 tick = 1 seconde). De wereldklok loopt daarnaast 4.7x sneller tijdens waken; de 3x/4.7x wereldtijd blijft ongewijzigd.

| sessie | domein | gevraagd | duur echt (s) | einde | onderbroken door | acties | pauzes tijdens | alleen domein | mediaan gat (s) | acties/uur | pauzes erna |
|---|---|---:|---:|---|---|---:|---:|---|---:|---:|---:|
| Muzieksessie van 30 echte minuten | music | 30 min | 1800 | completed | - | 24 | 0 | ja | 69 | 48 | 2 |
| Alchemiesessie van 30 echte minuten | alchemy | 30 min | 1800 | completed | - | 65 | 0 | ja | 27.5 | 130 | 2 |
| Muzieksessie onderbroken door urgente honger | music | 30 min | 680 | interrupted | food (hunger or thirst) | 9 | 0 | ja | 69 | 47.65 | 1 |

## Bewijs per sessie

### Muzieksessie van 30 echte minuten
- Doel: "Write a short night motif" (music).
- Start: 2026-12-16T17:00:50.000Z; einde: 2026-12-16T17:30:50.000Z; duur: 1800 s echte tijd.
- Uitkomst: completed.
- Acties in de sessie: 24 (24 logs), pauzes tijdens: 0.
- Eerste acties: compose_small_song, compose_small_song, play_kalimba; laatste: record_melody, play_handpan, play_glockenspiel.
- Alleen acties uit het focusdomein: ja.
- Na afloop: 2 normale pauze(s) in 240 s.

### Alchemiesessie van 30 echte minuten
- Doel: "Study one luminous mixture" (alchemy).
- Start: 2026-12-16T17:01:17.000Z; einde: 2026-12-16T17:31:17.000Z; duur: 1800 s echte tijd.
- Uitkomst: completed.
- Acties in de sessie: 65 (65 logs), pauzes tijdens: 0.
- Eerste acties: mix_flasks, mix_flasks, distill_essence; laatste: distill_essence, stir_cauldron, inspect_notes.
- Alleen acties uit het focusdomein: ja.
- Na afloop: 2 normale pauze(s) in 240 s.

### Muzieksessie onderbroken door urgente honger
- Doel: "Write a short night motif" (music).
- Start: 2026-12-16T17:00:50.000Z; einde: 2026-12-16T17:12:10.000Z; duur: 680 s echte tijd.
- Uitkomst: interrupted door food (hunger or thirst).
- Acties in de sessie: 9 (9 logs), pauzes tijdens: 0.
- Eerste acties: compose_small_song, compose_small_song, play_kalimba; laatste: play_ocarina, play_frame_drum, tune_instrument.
- Alleen acties uit het focusdomein: ja.
- Na afloop: 1 normale pauze(s) in 240 s.
