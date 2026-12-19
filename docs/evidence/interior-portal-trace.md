# Interieur-portaal trace (bewijs)

Scenario: Alder loopt van de Roost naar de Sound Corner, door de deur, naar de piano, speelt en gaat naar buiten

- Buitendeur bereikt voor het binnenstappen: **true**
- Binnen gekomen op tick: **55**
- Interieurwandeling gestart op: **{"x":0,"z":3.4}**
- Piano-interactie actie `play_piano` op tick **60** op positie **{"x":-2.6,"z":-2.5}** (interactiepunt {"x":-2.6,"z":-2.5})
- Weer buiten op tick **165** op **{"x":-27.5,"z":14.6}** (buitendeur {"x":-27.5,"z":14.6})

## Actielogs

| actie | doel | payload (begin) |
| --- | --- | --- |
| exit_building | sound_corner | {"outcome":{"mood_before":0.5756763587166773,"energy_before":0.6687919999999872,"mood_after":0.5756763587166773,"energy_after":0.66879199999 |
| interact_with_prop | sound_corner | {"outcome":{"mood_before":0.35477466142099745,"energy_before":0.6746199999999896,"mood_after":0.5857746614209973,"energy_after":0.6746199999 |
| enter_building | sound_corner | {"outcome":{"mood_before":0.3661674546529987,"energy_before":0.6896599999999957,"mood_after":0.3661674546529987,"energy_after":0.68965999999 |

## Collision-audit kamers

| kamer | muren dicht | deur open | props blokkeren | interactiepunten vrij |
| --- | --- | --- | --- | --- |
| archive | true | true | true | true |
| atelier | true | true | true | true |
| museum_newsstand | true | true | true | true |
| roost | true | true | true | true |
| sound_corner | true | true | true | true |
| terminal | true | true | true | true |
| watchtower | true | true | true | true |

## Collision-audit buiten

| gebouw | spawn vrij | deuropening in | zijmuur dicht |
| --- | --- | --- | --- |
| archive | true | true | true |
| atelier | true | true | true |
| museum_newsstand | true | true | true |
| roost | true | true | true |
| sound_corner | true | true | true |
| terminal | true | true | true |
| watchtower | true | true | true |
