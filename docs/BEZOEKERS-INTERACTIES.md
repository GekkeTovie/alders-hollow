# Visitor interactions in Alder's Hollow

Every place where a visitor can interact now has one themed "Do something for Alder" action. All of them post to the existing `POST /api/v1/help/actions` endpoint, so the favour is queued for Alder and shows up in the normal help-action flow (no API changes were needed).

The shared UI pattern lives in `apps/web/src/components/VisitorPlaceAction.tsx` (choices + optional note + effect preview + success state). Place copy and payload builders live in `apps/web/src/lib/visitorPlaces.ts`.

## Exterior places (town layout)

| Place id | Name | Visitor action | Help kind | Payload |
| --- | --- | --- | --- | --- |
| `roost` | The Roost | Tuck a snack by the nest (honey bread / warm milk / seed biscuit) | `food` | preset text or custom note |
| `atelier` | Alchemy Atelier | Brew a little something at the bench (calming draught / courage tincture / sweet dream blend + steps) | `project` | `task_id: "atelier_project"`, `note` |
| `terminal` | The Old Terminal | Send Alder a tip (a small tip / a big idea / a joke to debug) | `message` | `message` (also creates an offering) |
| `payphone` | Phone Booth | Call Alder just to say hi (one ring / two rings / a long hello) | `company` | `note` |
| `sound_corner` | Sound Corner | Request a song for the speakers (choice) | `gift` | `item_nl` |
| `pond` | The Pond & Waterwheel | Skip stones together (watch the ripples / count the reflections / stay for one more) | `company` | `note` |
| `lookout` | The Edge / Lookout | Give Alder something to watch the sky for (a drifting star / a far-off light) | `gift` | `item_nl` |
| `night_market` | Night Market | Send a treat to the food corner (ginger tea / warm pastry / roasted chestnuts) | `food` | preset text or custom note |
| `museum_newsstand` | Micro-Museum & Newsstand | Leave a postcard line (from the sea / from the moon / a small joke) | `message` | `message` (also creates an offering) |
| `old_bridge` | Old Bridge | Drop a pebble together (a smooth pebble / a flat one / a bright one) | `company` | `note` |
| `kitchen_garden` | Kitchen Garden & Food Corner | Water the plants (bean rows / herb pots / the sleepy tomatoes) | `task` | `task_id: "water_plants"`, `note` |
| `archive` | The Ruins / Old Cellar | Tuck a bookmark note in the archive (choice + optional line) | `message` | `message` (also creates an offering) |
| `watchtower` | Wooden Watchtower | Add something to the watch list (an owl crossing the moon / a comet tail / the northern lights) | `gift` | `item_nl` |
| `dark_grove` | Dark Grove | Listen to the owls with Alder (choice) | `company` | `note` |

## Interiors and dedicated objects

- **Interior rooms** (`roost`, `atelier`, `terminal`, `archive`, `watchtower`, `museum_newsstand`, `sound_corner`): pressing `E` on a prop inside a room now opens the same "Do something for Alder" interaction in a modal (title = room, eyebrow = `Inside · <prop>`). The old Dutch reaction bubble is kept only as a fallback when no callback is wired.
- **Shrine / Offering Altar (`shrine`)**: keeps the dedicated `ShrineModal` ("Write a note for the altar" in the place panel opens it).
- **Vending contraption (`vending_contraption`)**: keeps the dedicated `VendingGiftModal` (not part of `town-layout.json` locations).

## Removed duplicate UI

- Removed the old `WorldActionPanel` "Alder can here" list of possible outcomes.
- Removed the duplicate contextual quick-action button (`world-action-contextual`, `QUICK_ACTIONS`) from the HUD; the nearby pill (`world-action-nearby`) now opens the new place panel with the visitor action.

## Gaps found in the bijbel/API

- `POST /api/v1/help/actions` validates payloads with Dutch field names (`item_nl`, `message`, `note`, `task_id`) even though the user-visible text is English; presets were sent in English and accepted.
- Cooldowns are per help kind (food 90s, gift 90s, message 30s, task 90s, company 120s, project 120s) and the queue holds 5. Visiting several places that share a kind in a row can hit the cooldown/queue limit; the panel shows this in English via `visitorHelpErrorText`.
- Interior prop definitions use Dutch names/reactions (`name_nl`, `reactions_nl`); the modal now shows the room name and prop interaction copy from the shared visitor place definition instead.
- Help config keys are named `*_nl` but contain English text.
- The old right-side generic `HelpPanel` (kind picker) is removed; visitor actions live per place in the place panel and inside interior modals.
- `night_market` moved west to (-52, -8); `museum_newsstand` keeps its building at (-38.5, -13.6). POI footprints and doors no longer overlap (checked by `packages/shared/test/v21Pois.test.ts`).

## Evidence screenshots

`docs/screenshots/bezoekers/desktop-<place>-form.png` / `-done.png` for every exterior place, `desktop-interior-archive-form.png` / `-done.png` for the interior modal path, and `mobile-<place>-form.png` for all 14 places plus `mobile-roost-done.png` at 390×844.
