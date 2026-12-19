# Interieur-portaal trace (bewijs)

Scenario: Alder loopt van de Roost naar de Sound Corner, door de deur, naar de piano, speelt en gaat naar buiten

- Buitendeur bereikt voor het binnenstappen: **true**
- Binnen gekomen op tick: **31**
- Interieurwandeling gestart op: **{"x":0,"z":3.4}**
- Piano-interactie actie `play_piano` op tick **36** op positie **{"x":-2.6,"z":-2.5}** (interactiepunt {"x":-2.6,"z":-2.5})
- Weer buiten op tick **131** op **{"x":-27.5,"z":14.6}** (buitendeur {"x":-27.5,"z":14.6})

## Actielogs

| actie | doel | payload (begin) |
| --- | --- | --- |
| exit_building | sound_corner | {"outcome":{"mood_before":0.6023228963415922,"energy_before":0.6751839999999898,"mood_after":0.6023228963415922,"energy_after":0.67518399999 |
| interact_with_prop | sound_corner | {"outcome":{"mood_before":0.37819249939059785,"energy_before":0.6791319999999914,"mood_after":0.6091924993905977,"energy_after":0.6791319999 |
| enter_building | sound_corner | {"outcome":{"mood_before":0.38958529262259933,"energy_before":0.6941719999999976,"mood_after":0.38958529262259933,"energy_after":0.694171999 |

## Collision-audit kamers

| kamer | muren dicht | deur open | props blokkeren | interactiepunten vrij |
| --- | --- | --- | --- | --- |
| archive | true | true | true | true |
| atelier | true | true | true | true |
| museum_newsstand | true | true | true | true |
| roost | true | true | true | true |
| smithy | true | true | true | true |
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
| smithy | true | true | true |
| sound_corner | true | true | true |
| terminal | true | true | true |
| watchtower | true | true | true |
