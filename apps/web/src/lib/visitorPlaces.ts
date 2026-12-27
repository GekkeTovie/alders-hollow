import type { HelpKind } from "@alders-hollow/shared";

/**
 * Visitor interactions per place in the Hollow.
 * Every place offers one small, thematic favour that maps onto an existing
 * server action (POST /api/v1/help/actions), so the favour really reaches
 * Alder's queue, needs and memories. Pure data + helpers, no DOM.
 */

export interface VisitorChoice {
  id: string;
  label: string;
  blurb: string;
  /** Main payload value: item_nl (gift), note (food/company), message, task_id or project_id. */
  value: string;
  /** Optional extra note sent alongside a task or project id. */
  noteText?: string;
}

export interface VisitorPlaceDef {
  placeId: string;
  kind: HelpKind;
  verb: string;
  prompt: string;
  choicesLabel: string;
  choices: VisitorChoice[];
  note?: { label: string; placeholder: string; maxLength: number };
  submitLabel: string;
  doneTitle: string;
  doneBody: (choice: VisitorChoice) => string;
}

export const VISITOR_PLACES: Record<string, VisitorPlaceDef> = {
  roost: {
    placeId: "roost",
    kind: "food",
    verb: "Tuck a snack by the nest",
    prompt: "Alder wakes up hungry. What should he find waiting by the nest?",
    choicesLabel: "Pick a snack",
    choices: [
      { id: "honey_bread", label: "Honey bread", blurb: "Still warm, with a dusting of cinnamon.", value: "honey bread by the nest" },
      { id: "warm_milk", label: "Warm milk", blurb: "A mug with a drop of vanilla.", value: "warm milk by the nest" },
      { id: "seed_biscuit", label: "Seed biscuit", blurb: "Crisp, sweet and easy to carry.", value: "a seed biscuit by the nest" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. for a soft landing", maxLength: 100 },
    submitLabel: "Leave it by the nest",
    doneTitle: "Your snack is waiting by the nest.",
    doneBody: (choice) => `Alder will find the ${choice.label.toLowerCase()} when he wakes and eat it at the food corner.`,
  },
  atelier: {
    placeId: "atelier",
    kind: "project",
    verb: "Lend a hand at the bench",
    prompt: "The copper star map is half finished. Where will you help at the alchemy bench?",
    choicesLabel: "Choose a step",
    choices: [
      { id: "moonmint", label: "Crush moonmint for the ink", blurb: "Cool leaves that make the ink shimmer.", value: "atelier_project", noteText: "crushed moonmint for the star map ink" },
      { id: "constellation", label: "Trace a constellation on the plate", blurb: "One more line on the copper star map.", value: "atelier_project", noteText: "traced a new constellation on the copper plate" },
      { id: "pointers", label: "Polish the brass pointers", blurb: "Small work, big shine.", value: "atelier_project", noteText: "polished the brass pointers" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. left a sketch beside the bench", maxLength: 100 },
    submitLabel: "Get to work",
    doneTitle: "The copper star map moved a step forward.",
    doneBody: (choice) => `You ${choice.label.toLowerCase()}. Alder will pick up the atelier project with fresh eyes.`,
  },
  terminal: {
    placeId: "terminal",
    kind: "message",
    verb: "Send a tip to the green screen",
    prompt: "The old terminal is listening. What tip should scroll across the CRT?",
    choicesLabel: "Pick a tip",
    choices: [
      { id: "crt", label: "The CRT hums sweeter after midnight.", blurb: "Not a fix. Just a fact.", value: "Terminal tip: the CRT hums sweeter after midnight." },
      { id: "cable", label: "A loose cable by the pinboard wants a gentle push.", blurb: "He will find it on the notice board.", value: "Terminal tip: a loose cable by the pinboard wants a gentle push." },
      { id: "loop", label: "When the code loops, walk to the bridge and watch the water.", blurb: "A tip for stuck thoughts.", value: "Terminal tip: when the code loops, walk to the bridge and watch the water." },
    ],
    note: { label: "Add your own line (optional)", placeholder: "e.g. try the floppy with the blue label", maxLength: 120 },
    submitLabel: "Send the tip",
    doneTitle: "Tip sent to the terminal.",
    doneBody: () => "Alder will read it at the altar on his next round, right beside the candles.",
  },
  payphone: {
    placeId: "payphone",
    kind: "company",
    verb: "Ring the booth and keep him company",
    prompt: "The copper phone is ringing. What will he hear on the other end?",
    choicesLabel: "Pick what he hears",
    choices: [
      { id: "quiet", label: "A quiet line", blurb: "Just someone staying on the phone.", value: "stayed on the line at the payphone" },
      { id: "hum", label: "A hummed tune", blurb: "Half a melody, a little shy.", value: "hummed a tune down the payphone" },
      { id: "hello", label: "A hello from far away", blurb: "Proof there is a world out there.", value: "said hello from far away on the payphone" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. pick up, I am still here", maxLength: 100 },
    submitLabel: "Make the call",
    doneTitle: "The payphone rings in the Hollow.",
    doneBody: (choice) => `Alder will hear ${choice.label.toLowerCase()} and stay near the booth for a while.`,
  },
  bank: {
    placeId: "bank",
    kind: "message",
    verb: "Leave a line at the Ember Bank",
    prompt: "The ledger lies open on the counter. What should Alder read beside it?",
    choicesLabel: "Pick a line",
    choices: [
      { id: "promise", label: "A penny set aside is a promise kept.", blurb: "Small savings add up.", value: "Bank note: a penny set aside is a promise kept." },
      { id: "spyglass", label: "The brass spyglass is closer than it looks.", blurb: "A nudge toward the savings goal.", value: "Bank note: the brass spyglass is closer than it looks." },
      { id: "patience", label: "The vault door opens for patient hands.", blurb: "Slow and steady.", value: "Bank note: the vault door opens for patient hands." },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. save a little for the stars", maxLength: 100 },
    submitLabel: "Leave the note",
    doneTitle: "Your note rests beside the bank ledger.",
    doneBody: (choice) => `Alder will read it at the Ember Bank: ${choice.label.toLowerCase()}`,
  },
  sound_corner: {
    placeId: "sound_corner",
    kind: "gift",
    verb: "Request a song",
    prompt: "The piano and synth are free. What should Alder play tonight?",
    choicesLabel: "Pick a request",
    choices: [
      { id: "lullaby", label: "Slow lullaby", blurb: "Soft keys, slow as rain.", value: "a request for a slow lullaby" },
      { id: "rain", label: "Rain on the roof", blurb: "A rhythm like dripping gutters.", value: "a request for rain on the roof" },
      { id: "waltz", label: "Copper waltz", blurb: "Bright, cheerful and a little crooked.", value: "a request for a copper waltz" },
    ],
    note: { label: "Dedicate it with a line (optional)", placeholder: "e.g. for the quiet hours", maxLength: 100 },
    submitLabel: "Send the request",
    doneTitle: "Your song request is pinned by the piano.",
    doneBody: (choice) => `Alder gets a new idea to try: ${choice.label.toLowerCase()}.`,
  },
  pond: {
    placeId: "pond",
    kind: "company",
    verb: "Sit with him by the water",
    prompt: "The pond is still. What will you do while you keep Alder company?",
    choicesLabel: "Choose how to sit",
    choices: [
      { id: "skip", label: "Skip a stone", blurb: "Count the jumps together.", value: "skipped stones with me at the pond" },
      { id: "reflections", label: "Name the lights", blurb: "Lanterns and moons in the water.", value: "watched the reflections with me at the pond" },
      { id: "reeds", label: "Listen to the reeds", blurb: "No words needed.", value: "listened to the reeds with me at the pond" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. no rush, take your time", maxLength: 100 },
    submitLabel: "Stay a while",
    doneTitle: "You stayed by the water.",
    doneBody: () => "Alder notices the company. The pond feels a little less wide.",
  },
  lookout: {
    placeId: "lookout",
    kind: "gift",
    verb: "Point out a light to count",
    prompt: "From the Lookout you can see for miles. What should Alder keep an eye on?",
    choicesLabel: "Pick something to spot",
    choices: [
      { id: "lantern", label: "A far lantern", blurb: "Somewhere past the old bridge.", value: "a far lantern to count from the lookout" },
      { id: "star", label: "A drifting star", blurb: "Slow enough to follow.", value: "a drifting star to watch from the lookout" },
      { id: "water", label: "A light on the water", blurb: "The waterwheel's reflection.", value: "a light on the water to watch from the lookout" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. just left of the tower", maxLength: 100 },
    submitLabel: "Point it out",
    doneTitle: "Something new on the horizon.",
    doneBody: (choice) => `Alder will look for ${choice.label.toLowerCase()} on his next walk to the lookout.`,
  },
  night_market: {
    placeId: "night_market",
    kind: "food",
    verb: "Buy a treat from the stall",
    prompt: "The night market smells of spice and warm dough. What do you pick for Alder?",
    choicesLabel: "Pick a treat",
    choices: [
      { id: "spiced_bun", label: "Spiced bun", blurb: "Sticky, warm, with a crackled top.", value: "a spiced bun from the night market" },
      { id: "candied_plum", label: "Candied plum", blurb: "Sweet and a little tart.", value: "a candied plum from the night market" },
      { id: "ginger_tea", label: "Ginger tea", blurb: "Hot enough to wake a sleeping owl.", value: "ginger tea from the night market" },
    ],
    note: { label: "Add a short note with the purchase (optional)", placeholder: "e.g. keep the change for a lantern", maxLength: 100 },
    submitLabel: "Buy it for Alder",
    doneTitle: "The stall keeper wraps it up.",
    doneBody: (choice) => `Alder will find the ${choice.label.toLowerCase()} at the food corner and enjoy every bite.`,
  },
  museum_newsstand: {
    placeId: "museum_newsstand",
    kind: "message",
    verb: "Leave a postcard line for him",
    prompt: "The card rack has a blank postcard with room for one line. What will you write?",
    choicesLabel: "Pick a postcard",
    choices: [
      { id: "sea", label: "From the sea", blurb: "A salty postcard.", value: "Postcard from the museum: I hope the tide brings you something strange." },
      { id: "moon", label: "From the moon", blurb: "A night-sky postcard.", value: "Postcard from the museum: the moon looked like a lamp left on for you." },
      { id: "joke", label: "A small joke", blurb: "Short and silly.", value: "Postcard from the museum: why did the owl bring a pencil? To draw its own conclusions." },
    ],
    note: { label: "Add your own line (optional)", placeholder: "e.g. I left a stamp for you", maxLength: 120 },
    submitLabel: "Slide it into the rack",
    doneTitle: "Your postcard is in the rack.",
    doneBody: () => "Alder will find it and read it with the rest of the mail at the altar.",
  },
  old_bridge: {
    placeId: "old_bridge",
    kind: "company",
    verb: "Keep him company on the bridge",
    prompt: "The old bridge is a good place to stand still. What will you two do?",
    choicesLabel: "Choose what to do",
    choices: [
      { id: "water", label: "Watch the water", blurb: "Follow the current under the arches.", value: "watched the water with me on the old bridge" },
      { id: "pebble", label: "Drop a pebble", blurb: "One plink, then quiet.", value: "dropped a pebble with me on the old bridge" },
      { id: "moss", label: "Count the moss patches", blurb: "A slow, careful game.", value: "counted moss patches with me on the old bridge" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. halfway across", maxLength: 100 },
    submitLabel: "Stand with him",
    doneTitle: "You stood together on the bridge.",
    doneBody: () => "Alder takes a little of that quiet with him.",
  },
  kitchen_garden: {
    placeId: "kitchen_garden",
    kind: "task",
    verb: "Water the herb beds for him",
    prompt: "The beds are dry and the moon is out. Which patch gets your watering can first?",
    choicesLabel: "Pick a patch",
    choices: [
      { id: "herbs", label: "The herb beds", blurb: "Mint, thyme and the tall rosemary.", value: "water_plants", noteText: "watered the herb beds" },
      { id: "beans", label: "The bean rows", blurb: "They are climbing the fence again.", value: "water_plants", noteText: "watered the bean rows" },
      { id: "all", label: "Every bed", blurb: "A proper soak for the whole garden.", value: "water_plants", noteText: "watered every bed in the kitchen garden" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. left the can by the gate", maxLength: 100 },
    submitLabel: "Pick up the watering can",
    doneTitle: "The garden got a good soak.",
    doneBody: (choice) => `You ${choice.noteText}. Alder will find the soil damp and the herbs a little happier.`,
  },
  archive: {
    placeId: "archive",
    kind: "message",
    verb: "Leave a bookmark note in the archive",
    prompt: "There is a loose page on the reading table. What bookmark will you tuck in?",
    choicesLabel: "Pick a bookmark",
    choices: [
      { id: "reread", label: "Read this one twice", blurb: "For a well-worn page.", value: "Archive bookmark: read this one twice, it gets better." },
      { id: "here", label: "You left a mark here", blurb: "A note for the margin.", value: "Archive bookmark: you left a mark here, and so did I." },
      { id: "next", label: "Start with chapter three", blurb: "A small nudge for later.", value: "Archive bookmark: start with chapter three, trust me." },
    ],
    note: { label: "Add your own line (optional)", placeholder: "e.g. page 14 is the good part", maxLength: 120 },
    submitLabel: "Tuck in the bookmark",
    doneTitle: "Your bookmark is tucked in.",
    doneBody: () => "Alder will read your line at the altar and think of the archive.",
  },
  watchtower: {
    placeId: "watchtower",
    kind: "gift",
    verb: "Pick something to watch for",
    prompt: "The sky over the Watchtower is clear. What should Alder look for tonight?",
    choicesLabel: "Pick a sky sighting",
    choices: [
      { id: "shooting", label: "A shooting star", blurb: "Quick, so keep looking.", value: "a shooting star to watch for from the watchtower" },
      { id: "frost", label: "First frost", blurb: "A silver edge on the rails.", value: "the first frost to watch for from the watchtower" },
      { id: "owl_moon", label: "An owl crossing the moon", blurb: "A rare and lucky sight.", value: "an owl crossing the moon to watch for from the watchtower" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. look east after eight", maxLength: 100 },
    submitLabel: "Add it to the sky list",
    doneTitle: "The watch list is updated.",
    doneBody: (choice) => `Alder will look for ${choice.label.toLowerCase()} the next time he climbs the tower.`,
  },
  dark_grove: {
    placeId: "dark_grove",
    kind: "company",
    verb: "Listen for owls with him",
    prompt: "The grove is dark and full of small sounds. How will you keep Alder company?",
    choicesLabel: "Choose a quiet thing",
    choices: [
      { id: "owls", label: "Call back to the owls", blurb: "Two hoots and a pause.", value: "called back to the owls with me in the grove" },
      { id: "fireflies", label: "Follow the fireflies", blurb: "Step where they glow.", value: "followed fireflies with me in the grove" },
      { id: "roots", label: "Sit between the roots", blurb: "Still, safe and close to the trees.", value: "sat between the roots with me in the grove" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. listen, a tawny owl", maxLength: 100 },
    submitLabel: "Enter the quiet",
    doneTitle: "The grove feels less lonely.",
    doneBody: (choice) => `You ${choice.value}. Alder takes the quiet company with him into the night.`,
  },
  smithy: {
    placeId: "smithy",
    kind: "company",
    verb: "Keep Alder company at the forge",
    prompt: "The forge glows orange. What will you do while Alder works the anvil?",
    choicesLabel: "Choose how to help",
    choices: [
      { id: "bellows", label: "Work the bellows", blurb: "A steady breath for the coals.", value: "worked the bellows with me at the smithy" },
      { id: "tongs", label: "Hand over the tongs", blurb: "Pass each tool before it is asked for.", value: "handed over the tongs with me at the smithy" },
      { id: "quench", label: "Fetch cold water", blurb: "A full trough for hot metal.", value: "fetched quench water with me at the smithy" },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. mind the sparks", maxLength: 100 },
    submitLabel: "Stay by the fire",
    doneTitle: "The forge feels a little warmer.",
    doneBody: (choice) => `You ${choice.value}. Alder will remember the help at the anvil.`,
  },
  bounty_board: {
    placeId: "bounty_board",
    kind: "message",
    verb: "Pin a note on the Bounty Board",
    prompt: "Alder pins his wishes here. What note should you leave beside them?",
    choicesLabel: "Pick a note",
    choices: [
      { id: "photo", label: "A photo idea for the owl fountain", blurb: "Dawn light, still water.", value: "Bounty Board note: photograph the owl fountain at dawn." },
      { id: "draw", label: "A drawing idea for the bridge", blurb: "Lanterns on the old stones.", value: "Bounty Board note: draw the lantern bridge after dusk." },
      { id: "thanks", label: "Just a thank-you pin", blurb: "For the wishes already granted.", value: "Bounty Board note: thank you for every pinned wish." },
    ],
    note: { label: "Add a short note (optional)", placeholder: "e.g. no rush, whenever you pass by", maxLength: 100 },
    submitLabel: "Pin the note",
    doneTitle: "Your note is pinned on the Bounty Board.",
    doneBody: (choice) => `Alder will read it on his next walk past the board: ${choice.label.toLowerCase()}.`,  },
};

/** Places that already have a dedicated visitor UI of their own. */
export const DEDICATED_VISITOR_PLACES: Record<string, string> = {
  shrine: "Offering altar note (ShrineModal)",
  vending_contraption: "Vending gift (VendingGiftModal)",
};

export type VisitorHelpRequest =
  | { ok: true; kind: HelpKind; payload: Record<string, unknown> }
  | { ok: false; error: string };

function clean(value: string | undefined): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function joinNote(parts: Array<string | undefined>): string {
  return parts.map(clean).filter(Boolean).join("; ");
}

/**
 * Builds the validated help payload for a place action.
 * Mirrors the server rules so the visitor gets an English message before a round trip.
 */
export function buildVisitorHelpRequest(
  placeId: string,
  choiceId: string,
  extraNote?: string,
): VisitorHelpRequest {
  const def = VISITOR_PLACES[placeId];
  if (!def) return { ok: false, error: "This place has no visitor action yet." };
  const choice = def.choices.find((entry) => entry.id === choiceId);
  if (!choice) return { ok: false, error: "Pick one of the options first." };
  const extra = clean(extraNote);

  switch (def.kind) {
    case "food":
    case "company": {
      const note = joinNote([choice.value, extra]);
      if (note.length > 160) return { ok: false, error: "Keep the total note under 160 characters." };
      return { ok: true, kind: def.kind, payload: note ? { note } : {} };
    }
    case "gift": {
      const item = clean(choice.value);
      const note = joinNote([choice.noteText, extra]);
      if (!item || item.length > 80) return { ok: false, error: "Keep the gift name under 80 characters." };
      if (note.length > 160) return { ok: false, error: "Keep the total note under 160 characters." };
      return { ok: true, kind: def.kind, payload: note ? { item_nl: item, note } : { item_nl: item } };
    }
    case "message": {
      const message = joinNote([choice.value, extra]);
      if (message.length < 1 || message.length > 300) {
        return { ok: false, error: "Keep the message between 1 and 300 characters." };
      }
      return { ok: true, kind: def.kind, payload: { message } };
    }
    case "task":
    case "project": {
      const id = clean(choice.value);
      const note = joinNote([choice.noteText, extra]);
      if (note.length > 120) return { ok: false, error: "Keep the total note under 120 characters." };
      if (def.kind === "task") {
        return { ok: true, kind: "task", payload: note ? { task_id: id, note } : { task_id: id } };
      }
      return { ok: true, kind: "project", payload: note ? { project_id: id, note } : { project_id: id } };
    }
  }
}

/** Short English text for help error codes returned by the server. */
export function visitorHelpErrorText(code: string | undefined, retryAfterSeconds: number | undefined, fallback: string): string {
  switch (code) {
    case "HELP_COOLDOWN":
      return `Alder is still enjoying the last favour of this kind. Try again${retryAfterSeconds ? ` in ${retryAfterSeconds} s` : " in a moment"}.`;
    case "HELP_QUEUE_FULL":
      return "Alder's help queue is full. Wait until he finishes one.";
    case "HELP_UNAVAILABLE":
      return "That favour cannot run right now. Try another one.";
    case "RATE_LIMITED":
      return `Too many favours at once. Try again${retryAfterSeconds ? ` in ${retryAfterSeconds} s` : " in a moment"}.`;
    default:
      if (retryAfterSeconds) return `${fallback} Try again in ${retryAfterSeconds} s.`;
      return fallback;
  }
}
