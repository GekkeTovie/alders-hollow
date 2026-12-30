/**
 * Single source for the Developers page.
 * Every endpoint, event and example here is checked against the real server
 * sources by apps/web/test/developerDocs.test.ts. Keep docs/API.md in sync too.
 */

export type EndpointMethod = "GET" | "POST" | "DELETE" | "WS" | "SSE";
export type EndpointKind = "read" | "write" | "live";
export type EndpointGroupId = "world" | "brain" | "visitor" | "maker" | "data" | "worker" | "realtime";

export interface EndpointDoc {
  method: EndpointMethod;
  path: string;
  group: EndpointGroupId;
  summary: string;
  detail: string;
  auth?: "worker";
}

export interface EndpointGroup {
  id: EndpointGroupId;
  title: string;
  note: string;
}

export interface EndpointExample {
  title: string;
  note: string;
  code: string;
}

export const API_VERSION = "v1";

export const ENDPOINT_GROUPS: EndpointGroup[] = [
  { id: "world", title: "World & Alder", note: "Read his state, chronicle, thoughts and public counters." },
  { id: "brain", title: "Brain & memory", note: "The live MRI, memory partitions and character sheet." },
  { id: "visitor", title: "Visitor writing", note: "The few places where a visitor can write." },
  { id: "maker", title: "Maker & bounties", note: "The Bounty Board wants, visitor bounties and the vending gift." },
  { id: "data", title: "World data & inventory", note: "Layout, space, inventory, crafting and the Ember economy." },
  { id: "worker", title: "Worker routes", note: "For the local worker only. These require a Bearer token." },
  { id: "realtime", title: "Realtime", note: "WebSocket and SSE carry the same events." },
];

export const ENDPOINTS: EndpointDoc[] = [
  // World & Alder
  {
    method: "GET",
    path: "/api/v1/health",
    group: "world",
    summary: "Health check",
    detail: "Returns ok, readiness and whether the brain is reachable. The Developers page polls this for its live status chip.",
  },
  {
    method: "GET",
    path: "/api/v1/now",
    group: "world",
    summary: "What Alder is doing now",
    detail: "Current action, seven needs with need_meta and missing, help_actions, speech, position, the world clock (3× pace: one world day is 8 real hours) and waiting notes.",
  },
  {
    method: "GET",
    path: "/api/v1/state",
    group: "world",
    summary: "Uncached alias of /now",
    detail: "Same response shape as /api/v1/now, read without a cache. Useful for dashboards and the admin view.",
  },
  {
    method: "GET",
    path: "/api/v1/feed",
    group: "world",
    summary: "The chronicle",
    detail: "Latest actions with text, reason, source and world time. Query: limit 1–100 (default 20).",
  },
  {
    method: "GET",
    path: "/api/v1/mind",
    group: "world",
    summary: "Thoughts and beliefs",
    detail: "Current thought, waiting room, beliefs, compass, interests, causal model, self-added rules and recent notes.",
  },
  {
    method: "GET",
    path: "/api/v1/memories",
    group: "world",
    summary: "Long-term memories",
    detail: "Active beliefs and memories with their partitions, plus the archived count and eviction history.",
  },
  {
    method: "GET",
    path: "/api/v1/who",
    group: "world",
    summary: "Character sheet",
    detail: "Name, species, core traits and all locked rules, plus the self-added rules with their evidence nights.",
  },
  {
    method: "GET",
    path: "/api/v1/facts",
    group: "world",
    summary: "Public counters",
    detail: "Model call and token counters, source mix, router status, world counters and uptime. Read the raw snapshot on /admin.",
  },
  {
    method: "GET",
    path: "/api/v1/artifacts",
    group: "world",
    summary: "Creations",
    detail: "Latest drawings, code, music patches, diaries and compasses. Query: optional kind, limit 1–100 (default 20).",
  },
  {
    method: "GET",
    path: "/api/v1/artifacts/:id",
    group: "world",
    summary: "One creation",
    detail: "Full content of one artifact, including the JSON payload for drawings, code and music.",
  },
  {
    method: "GET",
    path: "/api/v1/learning",
    group: "world",
    summary: "Learning log",
    detail: "Self-added rules and the learning history that produced them.",
  },

  // Brain & memory
  {
    method: "GET",
    path: "/api/v1/brain/mri",
    group: "brain",
    summary: "Live brain MRI",
    detail: "Ten ring stages, twelve nodes, encoded synapses, vitals, memory partitions with 30-day recall strips, eviction log, threads and promises. Also pushed as brain_mri_tick on the stream.",
  },

  // Visitor writing
  {
    method: "GET",
    path: "/api/v1/shrine/offerings",
    group: "visitor",
    summary: "Notes at the altar",
    detail: "Recent offerings, newest first. Query: optional status (pending, kept, rejected), limit 1–100.",
  },
  {
    method: "POST",
    path: "/api/v1/shrine/offerings",
    group: "visitor",
    summary: "Leave a note",
    detail: "Body: visitor_name (1–40 letters/digits/simple punctuation), message (2–500 chars) and optional http(s) attachment_url. Unknown fields are rejected. Creates a pending offering and asks the brain for a priority decision. Rate limit: 5 per minute and 20 per day per IP.",
  },
  {
    method: "POST",
    path: "/api/v1/shrine/offerings/:id/like",
    group: "visitor",
    summary: "Like a note",
    detail: "Adds one heart to an offering and returns the new like_count. 404 when the offering does not exist.",
  },
  {
    method: "GET",
    path: "/api/v1/help/actions",
    group: "visitor",
    summary: "Visitor action options",
    detail: "The help kinds (food, gift, message, task, company, project) with their effects, cooldown, availability, tasks, project progress, recent actions and what Alder is missing now.",
  },
  {
    method: "POST",
    path: "/api/v1/help/actions",
    group: "visitor",
    summary: "Send a visitor action",
    detail: "Body: kind, payload and idempotency_key (8–100 chars, letters/digits/._:-). The payload is validated per kind. Returns 201 for a new action, 200 when the same idempotency_key repeats an existing action; 409 on cooldown or a full queue, 429 on rate limit. Rate limit: 30 per minute and 300 per day per IP.",
  },
  {
    method: "GET",
    path: "/api/v1/help/actions/:id",
    group: "visitor",
    summary: "Visitor action status",
    detail: "One help action with status (queued, active, completed, expired, cancelled), applied effects and linked task or project progress.",
  },
  {
    method: "POST",
    path: "/api/v1/interact/point",
    group: "visitor",
    summary: "Point at a spot",
    detail: "Body: x and z world coordinates and an optional visitor_id. Alder gets a neutral event and looks or walks to the spot when free. 409 ZONE_LOCKED inside a closed zone, 429 with Retry-After during the 6 second cooldown per visitor or IP.",
  },

  // Maker & bounties
  {
    method: "GET",
    path: "/api/v1/maker/requests",
    group: "maker",
    summary: "Maker requests (legacy file)",
    detail: "Legacy file-based Maker log from maker-requests.json with meta, pending_count, unacknowledged_count, can_submit, cooldown_remaining_cycles and open_slots. The live board and Wants mirror use SQLite through /api/v1/wants and /api/v1/bounty-board.",
  },
  {
    method: "GET",
    path: "/api/v1/wants",
    group: "maker",
    summary: "Wants ledger (mirror)",
    detail: "Maker requests from Alder with status (pending, granted, declined), maker_note, pending_count, open_slots and can_submit, plus the cooldown limits (5/2) and the resident wants (residents and resident_wants) planned from real needs, zones and town actions. The Wants page reads the same snapshot from /api/v1/bounty-board.",
  },
  {
    method: "GET",
    path: "/api/v1/wants/residents",
    group: "maker",
    summary: "Resident wants and plans",
    detail: "Deterministic wants for Alder, Tik and Echo: residents (needs, active_want_id, last_reaction) plus wants with need_key, zone_id, plan steps (real action_id and location_id), status (planned, active, fulfilled, blocked, expired), progress, resolved_at, reason and reaction. Alder's plan runs on the normal action queue with decision_source want_plan, without an LLM call per step.",
  },
  {
    method: "GET",
    path: "/api/v1/bounty-board",
    group: "maker",
    summary: "Bounty Board (one source)",
    detail: "The in-world board with its cards (BountyBoardCard: WantRecord plus kind, kind_label, icon, color and board position), the full requests list and the same ledger meta as /wants. The Wants page reads this endpoint too, so the board and the Maker desk cannot drift apart.",
  },
  {
    method: "POST",
    path: "/api/v1/admin/wants/:id",
    group: "maker",
    summary: "Grant or decline a want",
    detail: "Body: status (granted or declined) and optional maker_note (max 600 chars). Updates the request and returns the updated request.",
  },
  {
    method: "GET",
    path: "/api/v1/bounties",
    group: "maker",
    summary: "Visitor bounties",
    detail: "Open, fulfilled and closed bounties with reward_embers, submission_count and approved_submissions (including Alder's reaction and review note). The starter prompts carry is_example: true.",
  },
  {
    method: "POST",
    path: "/api/v1/bounties/:id/submit",
    group: "maker",
    summary: "Submit a bounty entry",
    detail: "Body: visitor_name (1–40 chars), image_url (http(s), max 500) and optional caption (max 300). Creates a pending entry; 404 for an unknown bounty and 409 when the bounty is not open. Rate limited per IP.",
  },
  {
    method: "POST",
    path: "/api/v1/bounties/:id/review",
    group: "maker",
    summary: "Approve or reject a bounty entry",
    detail: "Body: submission_id (positive integer), decision (approved or rejected), optional note (max 300) and optional alder_reaction (max 280). A rejected entry gets review_note/reviewed_at and no reward; the bounty stays open. The first approved entry pays reward_embers once, records one bounty_rewards row and fulfils the bounty; later reviews return 409 ALREADY_REVIEWED or BOUNTY_CLOSED. 404 for unknown bounty or entry, 429 rate limited.",
  },
  {
    method: "POST",
    path: "/api/v1/bounties/:id/close",
    group: "maker",
    summary: "Close a bounty fairly",
    detail: "Body: optional note (max 300). Closes an open or fulfilled bounty, marks every pending entry rejected with the note and pays no reward. A fulfilled bounty keeps its bounty_rewards row. Returns the bounty and rejected_entries; 404 for unknown bounty, 409 BOUNTY_NOT_OPEN when it is already closed.",
  },
  {
    method: "POST",
    path: "/api/v1/vending/gift",
    group: "maker",
    summary: "Vending gift",
    detail: "Gift an inventory item to Alder through the vending contraption. Returns the response and any guaranteed drop.",
  },

  // World data & inventory
  {
    method: "GET",
    path: "/api/v1/world/layout",
    group: "data",
    summary: "World layout",
    detail: "The data behind the 3D world and /map: bounds, terrain, water, bridges, 17 locations with actions and lanterns, waypoints with their graph, zones, interiors with room bounds and props, and the trellis manifest.",
  },
  {
    method: "GET",
    path: "/api/v1/world/art-wall",
    group: "data",
    summary: "Art wall in The Ruins",
    detail: "Drawings that hang in The Ruins, sorted by wall_slot (1–40), with capacity. New drawings take the next free slot; the 3D archive shows them automatically.",
  },
  {
    method: "GET",
    path: "/api/v1/world/props",
    group: "data",
    summary: "World prop state",
    detail: "Single source of truth for doors, cabinets, glass shards, the pond water level and stored items. Each prop lists kind, zone_id, state, updated_at/updated_by and whether its zone is still locked.",
  },
  {
    method: "POST",
    path: "/api/v1/world/props/:id",
    group: "data",
    summary: "Change one prop",
    detail: "Body is a strict state patch: open (door/cabinet), stored_items or items (slug/quantity lists), count (shard 0–500) or level (water 0–1), plus optional visitor_id. Allowed keys depend on the prop kind. 404 for unknown props, 409 ZONE_LOCKED inside a closed zone, 400 VALIDATION_ERROR for wrong keys or values. Broadcasts world_props_updated.",
  },
  {
    method: "GET",
    path: "/api/v1/hands/:visitor_id",
    group: "data",
    summary: "Two hands view",
    detail: "Returns visitor_id, hands.left, hands.right (WorldPropRecord or null), hat_on_alder, movable_props (kinds item and hat), Alder's live position alder { x, z } and reach (4.5 m). 400 VALIDATION_ERROR for an invalid visitor id.",
  },
  {
    method: "POST",
    path: "/api/v1/hands/:visitor_id/pickup",
    group: "data",
    summary: "Pick up a movable prop",
    detail: "Body: prop_id and optional hand (left or right, first free hand by default). Carries one item or hat in that hand on world_props_state when Alder is within reach (4.5 m) of the prop. Returns the view plus prop and broadcasts world_props_updated. 404 NOT_FOUND, 409 NOT_MOVABLE, ALREADY_HELD, PROP_WORN, HAND_FULL, HANDS_FULL or TOO_FAR.",
  },
  {
    method: "POST",
    path: "/api/v1/hands/:visitor_id/place",
    group: "data",
    summary: "Place a carried prop",
    detail: "Body: hand, x and z. Places the held prop at a valid spot inside the bounds, an open zone, outside the pond and clear of other resting props, within reach (4.5 m) of Alder. Returns the view plus prop and broadcasts world_props_updated. 409 NOT_HELD, INVALID_PLACE, ZONE_LOCKED or TOO_FAR.",
  },
  {
    method: "POST",
    path: "/api/v1/hands/:visitor_id/hat",
    group: "data",
    summary: "Put a hat on Alder or take it off",
    detail: "Body: action (put_on or take_off) and optional hand. put_on moves a carried hat onto Alder; take_off takes Alder's hat into a free hand. Returns the view plus prop and broadcasts world_props_updated. 409 NOT_HELD, ALREADY_WORN, NOT_WEARING, HAND_FULL or HANDS_FULL.",
  },
  {
    method: "GET",
    path: "/api/v1/letter-board",
    group: "data",
    summary: "Read the Roost letter board",
    detail: "Returns board from world_props_state: prop_id, label, x, z, capacity (12), count, remaining, max_length (140), rate_limit (2 letters per 600 s), letters (queue with priority 0–2, oldest first), read_count and read_letters (read by Alder, with read_at and read_by). With visitor_id also visitor.remaining and visitor.retry_after_sec.",
  },
  {
    method: "POST",
    path: "/api/v1/letter-board/letters",
    group: "data",
    summary: "Leave a short letter",
    detail: "Body: visitor_id, text and optional priority 0–2 (default 0; strict; 1–140 plain characters). Stores one letter in the bounded queue on world_props_state, returns 201 letter plus board and broadcasts world_props_updated. 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, 409 BOARD_FULL when the queue is full, 429 RATE_LIMITED with Retry-After after 2 letters per visitor in 10 minutes.",
  },
  {
    method: "POST",
    path: "/api/v1/letter-board/read",
    group: "data",
    summary: "Ask Alder to read the letter board",
    detail: "Body: optional visitor_id (strict). Queues Alder's read_letter_board action at the Roost; on completion he reads the oldest waiting letter with the highest priority and moves it from letters to read_letters. Returns 202 requested, action and current board. 400 VALIDATION_ERROR, 409 BOARD_EMPTY, 409 ALDER_SLEEPING or ACTION_REJECTED.",
  },
  {
    method: "DELETE",
    path: "/api/v1/letter-board/letters",
    group: "data",
    auth: "worker",
    summary: "Remove test letters from the board",
    detail: "Worker-token route (Authorization: Bearer TRELLIS_WORKER_TOKEN). Body: ids array (strict, 1–24 letter ids). Removes matching letters from both the waiting queue and the read list, broadcasts world_props_updated and returns removed, removed_ids and board. 401 UNAUTHORIZED, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED.",
  },
  {
    method: "GET",
    path: "/api/v1/workbench",
    group: "data",
    summary: "Read the Roost workbench",
    detail: "Returns workbench from world_props_state: prop_id (workbench:roost), label, x, z, the fixed part whitelist with live state (free, held, worn, missing), fixed recipes, kept prototypes (max 24) with outcome, recipe_id, output_id, output_label, used parts, code, message, created_by and created_at, and counts.",
  },
  {
    method: "POST",
    path: "/api/v1/workbench/combine",
    group: "data",
    summary: "Combine whitelisted parts at the workbench",
    detail: "Body: visitor_id and parts (strict; 2–3 different parts from brass_cup, paper_lantern, spare_hat). A recipe returns 201 with accepted true, code OK and a success prototype. A valid combination without a recipe returns 200 with accepted false, code WORKBENCH_NO_RECIPE and a kept failed prototype with its used parts. Broadcasts world_props_updated. 400 UNKNOWN_WORKBENCH_PART, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED or WORKBENCH_PART_UNAVAILABLE.",
  },
  {
    method: "GET",
    path: "/api/v1/nest",
    group: "data",
    summary: "Read the Roost nest",
    detail: "Returns nest from world_props_state: prop_id (nest:roost), label, x, z, whitelisted gifts with status (waiting, approved, tossed), inspection, decision, pick_count, current x/z and visible flag, whitelisted pots with status (intact, broken, cleaned) and shard_count, Alder's favorite item with pick count, line and obsession, and counts.",
  },
  {
    method: "POST",
    path: "/api/v1/nest/gifts/inspect",
    group: "data",
    summary: "Let Alder inspect a nest gift",
    detail: "Body: visitor_id and gift_id (strict Zod whitelist: gift:roost:bell, gift:roost:leaf, gift:roost:tin). Marks the waiting gift inspected with Alder's blurb, returns gift and nest, and broadcasts world_props_updated. 400 UNKNOWN_NEST_GIFT, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, GIFT_ALREADY_APPROVED or GIFT_TOSSED.",
  },
  {
    method: "POST",
    path: "/api/v1/nest/gifts/approve",
    group: "data",
    summary: "Approve a nest gift for a fixed place",
    detail: "Body: visitor_id and gift_id (strict whitelist). Requires inspection; moves the gift to its fixed approved spot in the Roost (visible in 3D), makes it Alder's favorite and returns gift and nest. Broadcasts world_props_updated. 400 UNKNOWN_NEST_GIFT, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, GIFT_NOT_INSPECTED, GIFT_ALREADY_APPROVED or GIFT_TOSSED.",
  },
  {
    method: "POST",
    path: "/api/v1/nest/gifts/toss",
    group: "data",
    summary: "Toss a nest gift out",
    detail: "Body: visitor_id and gift_id (strict whitelist). Requires inspection of a waiting gift; marks it tossed, hides it from the 3D world and makes it no longer pickable. Returns gift and nest and broadcasts world_props_updated. 400 UNKNOWN_NEST_GIFT, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, GIFT_NOT_INSPECTED, GIFT_ALREADY_APPROVED or GIFT_TOSSED.",
  },
  {
    method: "POST",
    path: "/api/v1/nest/gifts/pick",
    group: "data",
    summary: "Let Alder pick his favorite gift",
    detail: "Body: visitor_id and gift_id (strict whitelist). Requires an approved gift; increments pick_count, updates Alder's favorite item and obsession and returns gift and nest. Broadcasts world_props_updated. 400 UNKNOWN_NEST_GIFT, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, GIFT_NOT_APPROVED or GIFT_TOSSED.",
  },
  {
    method: "POST",
    path: "/api/v1/nest/pots/place",
    group: "data",
    summary: "Place a pot and break it",
    detail: "Body: visitor_id, pot_id (strict Zod whitelist: pot:roost:clay, pot:roost:glazed), x and z. Validates the spot (bounds, open zone, no pond, spacing) and breaks the intact pot there, leaving a persistent shard count. Returns pot and nest and broadcasts world_props_updated. 400 UNKNOWN_NEST_POT, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, INVALID_PLACE, POT_NOT_INTACT or POT_CLEANED.",
  },
  {
    method: "POST",
    path: "/api/v1/nest/pots/clean",
    group: "data",
    summary: "Sweep up broken pot shards",
    detail: "Body: visitor_id and pot_id (strict whitelist). Marks broken pot shards cleaned so they disappear from the 3D world, returns pot and nest and broadcasts world_props_updated. 400 UNKNOWN_NEST_POT, 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, POT_NOT_BROKEN or POT_CLEANED.",
  },
  {
    method: "GET",
    path: "/api/v1/pots",
    group: "data",
    summary: "Read the yard pots",
    detail: "Returns the four breakable yard pots from world_props_state: two by the Offering Altar (pot:shrine:clay, pot:shrine:glaze) and two by the Kitchen Garden (pot:garden:clay, pot:garden:glaze), each with label, location_id, status (intact, broken, cleaned), shard_count, current x/z, broken_by/action/at, cleaned_by/at and message.",
  },
  {
    method: "POST",
    path: "/api/v1/pots/break",
    group: "data",
    summary: "Push over or throw a yard pot",
    detail: "Body: visitor_id, pot_id (strict yard whitelist), action (push or throw) and for throw a target x and z within 9 m of the pot on a valid spot. Breaks the intact pot into persistent shards, records a neutral world event, feed line and short memory, returns pot plus all yard pots and broadcasts world_props_updated. Alder sweeps old shards when he next is at that place; 400 UNKNOWN_POT or VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, INVALID_PLACE, POT_ALREADY_BROKEN or POT_CLEANED.",
  },
  {
    method: "GET",
    path: "/api/v1/notebook",
    group: "data",
    summary: "Read Alder's notebook",
    detail: "Returns notebook from world_props_state: prop_id (notebook:alder), label, x, z, cooldown_ms, newest-first notes with kind (moved, returned), prop_id, label, current x/z, fixed home_x/home_z, text, created_by and created_at, fixed places for brass cup, paper lantern and spare hat with status (home, moved, carried, worn), home and current coordinates, and counts.",
  },
  {
    method: "POST",
    path: "/api/v1/notebook/observe",
    group: "data",
    summary: "Let Alder notice moved items",
    detail: "Body: visitor_id (strict Zod object). Compares the resting movable props with their fixed place on world_props_state and writes at most one note per move or return with a 10 second rest per item; repeated moves during the rest period stay pending for one note after it. Returns observed count, changed flag, the new note or null, and notebook. Broadcasts world_props_updated when the notebook changes. 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, 503 UNAVAILABLE.",
  },
  {
    method: "GET",
    path: "/api/v1/care",
    group: "data",
    summary: "Read Alder's care, water and trough",
    detail: "Returns care from world_props_state: prop_id (care:alder), label, x, z, thirst and hunger (0 to 1, slowly rising), thresholds (warn 0.7, slow 0.5), effects (quiet, movement_scale, pace_scale, label; never illness or death), warning (active, kind thirst/hunger/both, short message), waters for water:butt and water:ditch with level, cost and can_drink, and trough (trough:roost) with feed, capacity 4, pocket_feed, can_eat, can_fill and can_empty.",
  },
  {
    method: "POST",
    path: "/api/v1/care/drink",
    group: "data",
    summary: "Let Alder drink from water butt or ditch",
    detail: "Body: visitor_id and source (butt or ditch, strict Zod object). Lowers thirst by 0.45 and the source water level by 0.08 (butt) or 0.04 (ditch) on world_props_state. Returns care, note and changed_props and broadcasts world_props_updated per changed prop. 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, 409 WATER_EMPTY, 503 UNAVAILABLE.",
  },
  {
    method: "POST",
    path: "/api/v1/care/eat",
    group: "data",
    summary: "Let Alder eat from the feed trough",
    detail: "Body: visitor_id (strict Zod object). Lowers hunger by 0.45 and takes one portion of feed from trough:roost on world_props_state. Returns care, note and changed_props and broadcasts world_props_updated. 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, 409 TROUGH_EMPTY, 503 UNAVAILABLE.",
  },
  {
    method: "POST",
    path: "/api/v1/care/trough/empty",
    group: "data",
    summary: "Empty the feed trough",
    detail: "Body: visitor_id (strict Zod object). Sets feed to 0 on world_props_state. Returns care, note and changed_props and broadcasts world_props_updated. 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, 409 TROUGH_ALREADY_EMPTY, 503 UNAVAILABLE.",
  },
  {
    method: "POST",
    path: "/api/v1/care/trough/fill",
    group: "data",
    summary: "Refill the feed trough from Alder's pocket",
    detail: "Body: visitor_id (strict Zod object). Adds one feed to trough:roost and takes one from pocket_feed on world_props_state. Returns care, note and changed_props and broadcasts world_props_updated. 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 ZONE_LOCKED, 409 TROUGH_FULL, 409 POCKET_EMPTY, 503 UNAVAILABLE.",
  },
  {
    method: "GET",
    path: "/api/v1/world/space",
    group: "data",
    summary: "World space state",
    detail: "Current world space and zones, including which zones are unlocked.",
  },
  {
    method: "GET",
    path: "/api/v1/inventory",
    group: "data",
    summary: "Inventory & grimoire",
    detail: "Satchel, roost shelf, atelier bench and world-placed items, alchemy recipes, active effects and studio photos, each with source and asset status.",
  },
  {
    method: "GET",
    path: "/api/v1/crafting",
    group: "data",
    summary: "Crafting",
    detail: "Recipes per craft (Alchemy, Smithing, Runecrafting), profession progress and daily yield limits.",
  },
  {
    method: "GET",
    path: "/api/v1/economy",
    group: "data",
    summary: "Ember economy",
    detail: "Ember balance, the latest 50 ledger rows, day totals and the Echo night-market limit and purse.",
  },
  {
    method: "GET",
    path: "/api/v1/shop",
    group: "data",
    summary: "Alder's Winkel",
    detail: "One-of-one drawing prints with their Ember price, sold or available status, recent sales and the purse goal progress.",
  },
  {
    method: "GET",
    path: "/api/v1/purse",
    group: "data",
    summary: "Alder's purse",
    detail: "Ember balance and the saving goal for the brass spyglass, with saved, remaining, progress and whether it is reached.",
  },
  {
    method: "POST",
    path: "/api/v1/shop/claim",
    group: "visitor",
    summary: "Claim a one-of-one print",
    detail: "Body: artifact_id and visitor_name (1–40 letters/digits/simple punctuation); unknown fields are rejected. Books the print price into Alder's Ember purse, marks the drawing as gone and returns the sale and purse. 404 for unknown or non-drawing artifacts, 409 when the print is already sold, 429 on the per-IP rate limit. Rate limit: 5 per minute and 20 per day per IP.",
  },

  {
    method: "GET",
    path: "/api/v1/artifacts/:id/export.svg",
    group: "data",
    summary: "Drawing SVG master",
    detail: "Print-ready transparent SVG of a drawing artifact with a fixed safe margin. 404 for unknown ids, 400 for non-drawing artifacts.",
  },
  {
    method: "GET",
    path: "/api/v1/artifacts/:id/export.png",
    group: "data",
    summary: "Drawing PNG at 300 DPI",
    detail: "Transparent 300 DPI PNG of a drawing artifact for apparel printing. 404 for unknown ids, 400 for non-drawing artifacts.",
  },
  {
    method: "GET",
    path: "/api/v1/artifacts/:id/print-check",
    group: "data",
    summary: "Drawing print check",
    detail: "Print-readiness report for light and dark fabric: stroke thickness, contrast, palette size, safe margin and transparency.",
  },
  {
    method: "GET",
    path: "/api/v1/bank",
    group: "data",
    summary: "Ember Bank",
    detail: "Total Ember balance, earmarked savings, spendable Embers, savings goal progress, recent bank ledger rows and placed orders.",
  },
  {
    method: "POST",
    path: "/api/v1/bank/deposit",
    group: "worker",
    auth: "worker",
    summary: "Deposit into savings",
    detail: "Worker token. Body: positive integer amount; moves spendable Embers into earmarked savings without changing the total balance.",
  },
  {
    method: "POST",
    path: "/api/v1/bank/withdraw",
    group: "worker",
    auth: "worker",
    summary: "Withdraw from savings",
    detail: "Worker token. Body: positive integer amount; moves earmarked savings back to spendable Embers.",
  },
  {
    method: "POST",
    path: "/api/v1/bank/goal",
    group: "worker",
    auth: "worker",
    summary: "Set savings goal",
    detail: "Worker token. Body: title, target_embers and optional why; updates the goal shown in the bank and Alder's purse.",
  },
  {
    method: "POST",
    path: "/api/v1/bank/order",
    group: "worker",
    auth: "worker",
    summary: "Place a local order",
    detail: "Worker token. Body: item_slug and optional quantity; spends only spendable Embers through the Ember ledger and records the order. No external payment or shipping.",
  },
  {
    method: "GET",
    path: "/api/v1/learning/requests",
    group: "data",
    summary: "Browser learning requests",
    detail: "Reading requests with status, open count, open limit and the domain allowlist.",
  },
  {
    method: "POST",
    path: "/api/v1/learning/requests",
    group: "visitor",
    summary: "Request a topic or source",
    detail: "Body: topic, source_url, optional reason and requested_by (visitor or alder; alder requires the worker token). Rejects blocked or unlisted domains and enforces the open request limit.",
  },
  {
    method: "POST",
    path: "/api/v1/admin/learning/requests/:id",
    group: "visitor",
    summary: "Approve or reject a reading request",
    detail: "Body: status approved or rejected. Approved requests are picked up by the separate Obscura worker on the VPS.",
  },
  {
    method: "GET",
    path: "/api/v1/learning/notes",
    group: "data",
    summary: "Stored reading notes",
    detail: "Short English facts and words learned by the worker, each with source URL and fetch date.",
  },
  {
    method: "GET",
    path: "/api/v1/learning/words",
    group: "data",
    summary: "Learned words",
    detail: "Vocabulary from reading notes with meaning, example sentence, source URL and use count.",
  },
  {
    method: "GET",
    path: "/api/v1/learning/browser",
    group: "data",
    summary: "Browser learning status",
    detail: "Requests, notes, words, prompt budget use, allowlist, rate limit and the loopback Obscura CDP URL.",
  },

  // Worker routes
  {
    method: "POST",
    path: "/api/v1/economy/sell",
    group: "worker",
    summary: "Sell at the night market",
    detail: "Worker-only trade with Echo while the night market is open. Requires a valid Bearer token.",
    auth: "worker",
  },
  {
    method: "POST",
    path: "/api/v1/economy/buy",
    group: "worker",
    summary: "Buy at the night market",
    detail: "Worker-only purchase with Echo while the night market is open. Requires a valid Bearer token.",
    auth: "worker",
  },
  {
    method: "GET",
    path: "/api/v1/trellis/jobs",
    group: "worker",
    summary: "Item-forge queue",
    detail: "Lists TRELLIS asset jobs with optional status (queued, claimed, processing, completed, failed) and limit 1–200, plus job counts. Requires a Bearer token.",
    auth: "worker",
  },
  {
    method: "GET",
    path: "/api/v1/trellis/jobs/next",
    group: "worker",
    summary: "Claim the next job",
    detail: "Claims the next queued job for a worker. Optional worker_id; the x-worker-id header is used as fallback. Requires a Bearer token.",
    auth: "worker",
  },
  {
    method: "POST",
    path: "/api/v1/trellis/jobs/:id/complete",
    group: "worker",
    summary: "Complete a job",
    detail: "Delivers the GLB, preview and metadata for a claimed job (body limit 64 MB). Requires a Bearer token. 409 when the job is claimed by another worker.",
    auth: "worker",
  },

  // Realtime
  {
    method: "WS",
    path: "/ws/world",
    group: "realtime",
    summary: "Live world socket",
    detail: "Sends a hello snapshot on connect, then state ticks and events. Clients fall back to SSE and then to polling the state endpoints.",
  },
  {
    method: "SSE",
    path: "/api/v1/stream",
    group: "realtime",
    summary: "Server-Sent Events",
    detail: "Streams the same RealtimeEvent envelopes as the WebSocket, including a heartbeat.",
  },
];

/** Matches RealtimeEventType in packages/shared/src/types.ts. */
export const EVENTS = [
  "hello",
  "state",
  "action_started",
  "action_completed",
  "decision",
  "speech",
  "offering",
  "sleep",
  "artifact",
  "companion",
  "help",
  "world_tick",
  "brain_mri_tick",
  "action_toast",
  "vending_jam",
  "companion_gift",
  "interior_transition",
  "wall_art_updated",
  "visitor_point",
  "world_props_updated",
  "inventory_updated",
  "effect_started",
  "item_asset_ready",
  "economy_updated",
  "actor_positions",
  "bounty_board_updated",
  "world_space_updated",
  "resident_wants_updated",
] as const;

export const STATUS_CODES = [
  { code: "200, 201", label: "Request succeeded. A repeated idempotent action returns 200." },
  { code: "400", label: "Validation error; the body lists the fields in issues." },
  { code: "401", label: "Worker route without a valid Bearer token." },
  { code: "404", label: "Unknown artifact, offering, bounty, want, job or visitor action." },
  { code: "409", label: "Cooldown, full queue, closed bounty or a job claimed by another worker." },
  { code: "429", label: "Rate limit reached; Retry-After says how long to wait." },
  { code: "503", label: "Brain starting up or restarting, or submissions temporarily unavailable." },
] as const;

export function endpointKind(method: EndpointMethod): EndpointKind {
  if (method === "WS" || method === "SSE") return "live";
  if (method === "GET") return "read";
  return "write";
}

export function buildExamples(origin: string): EndpointExample[] {
  const base = origin.replace(/\/$/, "");
  return [
    {
      title: "Read the current state",
      note: "Every public read starts with one GET and returns the same envelope.",
      code: `curl -s ${base}/api/v1/now \\
  -H "Accept: application/json"`,
    },
    {
      title: "Pin a note at the Offering Altar",
      note: "visitor_name, message and an optional http(s) attachment_url. Unknown fields return 400.",
      code: `curl -s -X POST ${base}/api/v1/shrine/offerings \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_name":"Merlijn","message":"Can you draw the rain on the pond?"}'`,
    },
    {
      title: "Send a visitor action",
      note: "The idempotency_key is 8–100 characters. Repeating it returns the same action.",
      code: `curl -s -X POST ${base}/api/v1/help/actions \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"food","payload":{"note":"A warm bun for you."},"idempotency_key":"merlijn-20261219-01"}'`,
    },
    {
      title: "Submit a bounty entry",
      note: "image_url must start with http:// or https://; caption is optional (max 300 chars).",
      code: `curl -s -X POST ${base}/api/v1/bounties/1/submit \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_name":"Merlijn","image_url":"https://example.com/rain.png","caption":"Rain on the wheel"}'`,
    },
    {
      title: "Decide on a Maker request",
      note: "status is granted or declined; maker_note is optional and at most 600 characters.",
      code: `curl -s -X POST ${base}/api/v1/admin/wants/2 \\
  -H "Content-Type: application/json" \\
  -d '{"status":"granted","maker_note":"I will place a reading bench in the atelier."}'`,
    },
    {
      title: "Read residents' plans",
      note: "Alder, Tik and Echo plan from the same seven needs and real town actions without an LLM call per step.",
      code: `curl -s ${base}/api/v1/wants/residents \\
  -H "Accept: application/json"`,
    },
    {
      title: "Read the live props behind /map",
      note: "Every door, cabinet, shard pile, pond level and storage state in world_props_state.",
      code: `curl -s ${base}/api/v1/world/props \\
  -H "Accept: application/json"`,
    },
    {
      title: "Read the layout behind /map",
      note: "Locations, waypoints, zones, interiors and the trellis manifest in one response.",
      code: `curl -s ${base}/api/v1/world/layout \\
  -H "Accept: application/json"`,
    },
  ];
}

export const SUCCESS_ENVELOPE_EXAMPLE = `{
  "v": 1,
  "at": "2026-12-19T22:10:00.000Z",
  "doing": { "action": "draw_in_atelier", ... },
  "needs": { "rest": 0.62, "curiosity": 0.48, "food": 0.35, ... },
  "need_meta": [{ "key": "food", "percent": 35, "missing": true, ... }],
  "missing": [{ "key": "food", "label": "Food", "percent": 35, ... }]
}`;

export const ERROR_ENVELOPE_EXAMPLE = `{ "v": 1, "at": "...", "error": { "code": "VALIDATION_ERROR", "message": "...", "issues": [...] } }`;

export const EVENT_ENVELOPE_EXAMPLE = `{
  "type": "help",
  "at": "2026-12-19T22:10:00.000Z",
  "data": { "help_action": { ... }, "created": true }
}`;
