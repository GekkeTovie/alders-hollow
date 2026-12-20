"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchHealth } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Icon } from "@/components/Icon";
import { ApiFlowVisual } from "@/components/PageVisuals";
import { cn, CONTAINER, Panel } from "@/components/Ui";
import styles from "./developers.module.css";

interface EndpointDoc {
  method: "GET" | "POST" | "PATCH" | "WS" | "SSE";
  path: string;
  summary: string;
  detail: string;
}

/**
 * Single source for the endpoint list on this page. Keep this array in sync
 * with docs/API.md when routes, methods or cache headers change.
 */
const ENDPOINTS: EndpointDoc[] = [
  { method: "GET", path: "/api/v1/health", summary: "Health", detail: "Quick status check: ok, readiness and whether the brain is reachable. Always answers, even while the brain restarts." },
  { method: "GET", path: "/api/v1/now", summary: "Current state", detail: "What Alder is doing, thinking, feeling and needs: seven needs (0 = urgent, 1 = fulfilled) with need_meta, missing, help_actions, speech with speech_expires_at, position, world clock (runs 3×: one world day is 8 real hours), Tik, tempo, focus, interior, crafting_limits, economy and professions. Cache: 15 seconds." },
  { method: "GET", path: "/api/v1/state", summary: "Alias of now", detail: "Same NowResponse as /api/v1/now, but without cache (no-store). Useful for dashboards and the admin view." },
  { method: "GET", path: "/api/v1/feed?limit=20", summary: "Chronicle", detail: "Latest actions with text, reason (why), source, world day and world minute. limit: 1–100." },
  { method: "GET", path: "/api/v1/mind", summary: "Brain", detail: "Thought, waiting room, beliefs, compass, interests, causal model, self-added rules and recent notes." },
  { method: "GET", path: "/api/v1/memories", summary: "Memories", detail: "Beliefs and active long-term memories (max. 50) plus the archived count. Cache: 300 seconds." },
  { method: "GET", path: "/api/v1/who", summary: "Character sheet", detail: "Name, species, professions, Ember balance, core and all locked rules plus the self-added rules with evidence nights." },
  { method: "GET", path: "/api/v1/learning", summary: "Learning path", detail: "Learning tracks with progress, tier, current stage and title, plus self-efficacy lines." },
  { method: "GET", path: "/api/v1/facts", summary: "Telemetry", detail: "Model calls and tokens today, source mix 24 hours, LLM router status, world counters, crafting and economy summary." },
  { method: "GET", path: "/api/v1/artifacts?kind=&limit=20", summary: "Creations", detail: "Latest drawings, code, music patches, diaries and compasses. kind is optional; limit: 1–100." },
  { method: "GET", path: "/api/v1/artifacts/:id", summary: "One artifact", detail: "Full content of one creation, including the JSON payload for drawings, code and sound." },
  { method: "GET", path: "/api/v1/shrine/offerings?limit=20", summary: "Notes", detail: "Recent offerings at the Offering Altar, optionally filtered by status (pending, kept, rejected)." },
  { method: "POST", path: "/api/v1/shrine/offerings", summary: "Leave a note", detail: "Validates with Zod, rejects unknown fields and creates a pending offering. Gives priority to a new brain decision. Rate limit: 5 per minute and 20 per day per IP." },
  { method: "POST", path: "/api/v1/shrine/offerings/:id/like", summary: "Like a note", detail: "Leaves a heart on an offering and returns the new like_count. Unknown id: 404 NOT_FOUND." },
  { method: "GET", path: "/api/v1/help/actions", summary: "Visitor actions", detail: "Six help options (food, gift, message, task, company, project) with effects, cooldown, availability, tasks, project progress, recent actions, queue and what Alder is missing right now." },
  { method: "POST", path: "/api/v1/help/actions", summary: "Send a visitor action", detail: "Body: kind, payload and idempotency_key. Validates per kind; creates a help action (201) or repeats an existing idempotent call (200). 409 on cooldown or full queue, 429 on too many calls. Rate limit: 30 per minute and 300 per day per IP." },
  { method: "GET", path: "/api/v1/help/actions/:id", summary: "Visitor action status", detail: "One help action with status (queued, active, completed, expired, cancelled), applied effects and the linked visitor task or project progress." },
  { method: "GET", path: "/api/v1/brain/mri", summary: "Live brain MRI", detail: "Live MRI snapshot: ten ring stages, twelve nodes, encoded synapses, vitals (including how full his mind is), memory partitions with 30-day recall strips, eviction log, threads and promises." },
  { method: "GET", path: "/api/v1/inventory", summary: "Inventory & grimoire", detail: "Satchel, roost shelf, atelier bench and world-placed items, alchemy recipes, active effects, equipped items, professions and daily limits, each with source and asset status." },
  { method: "GET", path: "/api/v1/crafting", summary: "Crafting", detail: "Recipes per craft (Alchemy, Smithing, Runecrafting), profession progress and daily yield limits." },
  { method: "GET", path: "/api/v1/economy", summary: "Ember economy", detail: "The Ember balance, latest 50 ledger rows, day totals and Echo night-market sales limit and purse." },
  { method: "POST", path: "/api/v1/economy/sell", summary: "Sell to Echo", detail: "Worker-only (Authorization: Bearer <TRELLIS_WORKER_TOKEN>). Body: item_slug and optional quantity (1–3). Echo only buys after dark at the night market; otherwise 409 ECHO_CLOSED. The sale lands in the Ember ledger." },
  { method: "POST", path: "/api/v1/economy/buy", summary: "Buy from Echo", detail: "Worker-only (same bearer token). Body: item_slug and optional quantity (1–2). Only open while Echo trades at night; otherwise 409 ECHO_CLOSED." },
  { method: "GET", path: "/api/v1/world/layout", summary: "World layout", detail: "Locations, waypoints, bounds, zones and waypoint graph of the town layout (17 locations, 24 waypoints), plus interior rooms, colliders and the TRELLIS manifest." },
  { method: "GET", path: "/api/v1/world/space", summary: "World space", detail: "Stations (roost shelf, atelier bench, world-placed grid) with capacity, used and free slots, plus bounds and expanded state." },
  { method: "GET", path: "/api/v1/wants", summary: "Maker wants", detail: "Maker requests from Alder with meta (cooldown_cycles 5, max_open_requests 2), requests, pending_count, open_slots and can_submit." },
  { method: "POST", path: "/api/v1/admin/wants/:id", summary: "Decide a Maker want", detail: "Maker review: body { status: 'granted' | 'declined', maker_note? } (max. 600 characters). Returns the updated request; 404 when the id does not exist." },
  { method: "GET", path: "/api/v1/bounties", summary: "Visitor bounties", detail: "Open and closed bounties with approved submissions and reactions." },
  { method: "POST", path: "/api/v1/bounties/:id/submit", summary: "Submit a bounty entry", detail: "Body { visitor_name, image_url (http(s), max. 500), caption? (max. 300) }. Rate-limited; returns 201 with the pending submission, 404 when the bounty does not exist." },
  { method: "GET", path: "/api/v1/maker/requests", summary: "Maker requests (legacy file)", detail: "Legacy file-based Maker log from maker-requests.json with meta, pending_count, unacknowledged_count, can_submit, cooldown_remaining_cycles and open_slots. The live board and Wants mirror use SQLite through /api/v1/wants and /api/v1/bounty-board." },
  { method: "GET", path: "/api/v1/bounty-board", summary: "Bounty board", detail: "The in-world Bounty Board at bounty_board: position, capacity, occupied slots and pinned cards (Maker requests)." },
  { method: "POST", path: "/api/v1/vending/gift", summary: "Vending gift", detail: "Body { visitor_name, item_slug, note? (max. 160) }. Adds one catalog item to Alder's satchel and returns 201 with { granted, guaranteed_drop, catalog_item, inventory_item, vending_event_id }. Rate-limited; 404 ITEM_NOT_FOUND for an unknown slug." },
  { method: "GET", path: "/api/v1/trellis/jobs/next", summary: "TRELLIS next job", detail: "Worker-only (Authorization: Bearer <TRELLIS_WORKER_TOKEN>). Claims the next queued item job for worker_id (query or x-worker-id header) and returns { job } or { job: null }." },
  { method: "GET", path: "/api/v1/trellis/jobs", summary: "TRELLIS jobs", detail: "Worker-only. Lists jobs with counts; query status (queued, claimed, processing, completed, failed) and limit (1–200, default 50)." },
  { method: "POST", path: "/api/v1/trellis/jobs/:id/complete", summary: "Complete a TRELLIS job", detail: "Worker-only. Body { worker_id, status: 'completed' | 'failed', glb_base64, photo_base64, photo_mime?, error_msg? }. Completed jobs require both base64 files; body limit 64 MB." },
  { method: "WS", path: "/ws/world", summary: "Live world", detail: "WebSocket that sends a hello snapshot on connect, then world_tick, state and v2.1 events (including brain_mri_tick, inventory_updated and item_asset_ready). Fallback: SSE or polling." },
  { method: "SSE", path: "/api/v1/stream", summary: "Live stream", detail: "Server-Sent Events with the same events as the WebSocket, plus a heartbeat." },
];

const EVENTS = [
  "hello",
  "state",
  "action_started",
  "action_completed",
  "decision",
  "speech",
  "offering",
  "help",
  "sleep",
  "artifact",
  "companion",
  "pong",
  "world_tick",
  "actor_positions",
  "brain_mri_tick",
  "action_toast",
  "vending_jam",
  "companion_gift",
  "interior_transition",
  "wall_art_updated",
  "inventory_updated",
  "effect_started",
  "item_asset_ready",
  "economy_updated",
  "bounty_board_updated",
  "world_space_updated",
];

type Filter = "all" | "read" | "write" | "live";

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All" },
  { key: "read", label: "Read" },
  { key: "write", label: "Write" },
  { key: "live", label: "Live" },
];

const PAGE_LINKS = [
  { id: "quickstart", href: "#quickstart", number: "01", label: "Quick start" },
  { id: "endpoints", href: "#endpoints", number: "02", label: "Endpoints" },
  { id: "examples", href: "#examples", number: "03", label: "Examples" },
  { id: "realtime", href: "#realtime", number: "04", label: "Realtime" },
  { id: "agreements", href: "#agreements", number: "05", label: "Agreements" },
];

function groupOf(method: string): Exclude<Filter, "all"> {
  if (method === "WS" || method === "SSE") return "live";
  if (method === "GET") return "read";
  return "write";
}

function methodClass(method: string): string {
  if (method === "GET") return styles.methodGet;
  if (method === "POST" || method === "PATCH") return styles.methodPost;
  return styles.methodLive;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  ariaLabel,
  className,
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const onCopy = async () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    const ok = await copyText(text);
    setStatus(ok ? "copied" : "failed");
    timer.current = window.setTimeout(() => setStatus("idle"), 1600);
  };

  return (
    <button
      type="button"
      onClick={() => void onCopy()}
      aria-label={ariaLabel ?? label}
      className={cn(
        styles.copyButton,
        status === "copied" && styles.copyButtonDone,
        status === "failed" && styles.copyButtonFailed,
        className,
      )}
    >
      <Icon name={status === "copied" ? "check" : status === "failed" ? "alert" : "log"} className="h-4 w-4" />
      <span aria-live="polite">{status === "copied" ? copiedLabel : status === "failed" ? "Copy failed" : label}</span>
    </button>
  );
}

function CodeBlock({ title, children }: { title?: string; children: string }) {
  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeHeader}>
        <span className={styles.codeTitle}>{title ?? "JSON"}</span>
        <CopyButton text={children} ariaLabel={`Copy ${title ?? "code"}`} />
      </div>
      <pre className={styles.codePre}>
        <code>{children}</code>
      </pre>
    </div>
  );
}

function SectionHead({ id, title, note }: { id?: string; title: string; note?: string }) {
  return (
    <div className={styles.sectionHead}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {note ? <p className={styles.sectionNote}>{note}</p> : null}
    </div>
  );
}

export default function DevelopersPage() {
  const { data: health, error: healthError, loading: healthLoading, refresh } = usePolled(fetchHealth, 15000);
  const [origin, setOrigin] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const healthOk = Boolean(health?.ok);
  const baseUrl = `${origin ?? "same origin"}/api/v1`;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return ENDPOINTS.filter((endpoint) => {
      if (filter !== "all" && groupOf(endpoint.method) !== filter) return false;
      if (!needle) return true;
      return (
        endpoint.method.toLowerCase().includes(needle) ||
        endpoint.path.toLowerCase().includes(needle) ||
        endpoint.summary.toLowerCase().includes(needle) ||
        endpoint.detail.toLowerCase().includes(needle)
      );
    });
  }, [filter, query]);

  const statusText = healthError
    ? "API not reachable"
    : healthLoading && !health
      ? "Checking API…"
      : health
        ? healthOk
          ? "API reachable"
          : "API not ready"
        : "Not checked yet";
  const dotClass = healthError
    ? styles.statusDotOff
    : health && healthOk
      ? styles.statusDotLive
      : health || healthLoading
        ? styles.statusDotWarn
        : styles.statusDot;

  return (
    <div className={cn("pb-24", styles.codex)}>
      <header className={styles.masthead}>
        <div className={cn(CONTAINER, "max-w-7xl", styles.mastheadGrid)}>
          <div className="min-w-0">
            <p className={styles.kicker}>Developers · API v1 field manual</p>
            <h1 className={styles.title}>Build along the edge</h1>
            <p className={styles.lead}>
              Everything the Hollow knows is readable through a small, predictable JSON API. Writing is possible in a few
              places: a note at the Offering Altar, a visitor action for Alder, a bounty entry, a vending gift, a Maker
              decision on a want or a trade with Echo. Worker routes need a bearer token.
            </p>
            <div className={styles.statusRow}>
              <span className={styles.statusChip} data-testid="api-status">
                <span className={cn(styles.statusDot, dotClass)} aria-hidden="true" />
                <span aria-live="polite">{statusText}</span>
              </span>
              <span className={styles.statusMeta}>
                {healthError
                  ? "The live check failed."
                  : health
                    ? health.ready === false
                      ? `API v${health.v}, brain starting up`
                      : `API v${health.v}, ready`
                    : "Live health check"}
              </span>
              <button
                type="button"
                onClick={refresh}
                disabled={healthLoading}
                className="btn-ghost !px-3 !text-[13px]"
                data-testid="test-connection"
              >
                <Icon name="refresh" className={cn("h-4 w-4", healthLoading && "animate-spin")} />
                {healthLoading ? "Checking…" : "Test connection"}
              </button>
            </div>
            {healthError ? (
              <div className={styles.inlineError} role="alert">
                <Icon name="alert" className="h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1">Could not reach the API: {healthError}</span>
                <button type="button" onClick={refresh} className="btn-ghost !px-3 !text-[13px]">
                  Try again
                </button>
              </div>
            ) : null}
          </div>
          <div className={styles.flowShell}>
            <ApiFlowVisual />
          </div>
        </div>
      </header>

      <div className={cn(CONTAINER, "max-w-7xl pt-6 sm:pt-8")}>
        <div className={styles.layout}>
          <aside className={styles.aside} aria-label="Field manual contents">
            <nav className={styles.mobileIndex} aria-label="Sections">
              {PAGE_LINKS.map((link) => (
                <a key={link.id} href={link.href} className={styles.indexLink}>
                  <span>{link.label}</span>
                </a>
              ))}
            </nav>
            <nav className={styles.desktopIndex} aria-label="Sections">
              <p className={styles.indexTitle}>Field manual</p>
              {PAGE_LINKS.map((link) => (
                <a key={link.id} href={link.href} className={styles.indexLink}>
                  <span>{link.label}</span>
                  <span className={styles.indexNumber}>{link.number}</span>
                </a>
              ))}
              <p className={styles.indexHint}>
                {ENDPOINTS.length} endpoints across {FILTERS.length - 1} kinds. Reading is always open.
              </p>
            </nav>
          </aside>

          <div className="min-w-0 space-y-12">
            <section id="quickstart" className={styles.section} aria-label="Quick start">
              <SectionHead title="Quick start" note="Base URL, envelope and live health" />
              <div className={styles.quickGrid}>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Base URL</span>
                  <div className={styles.baseUrlRow}>
                    <code className={styles.baseUrl}>{baseUrl}</code>
                    <CopyButton text={baseUrl} label="Copy URL" ariaLabel="Copy base URL" />
                  </div>
                  <p className={cn(styles.bodyText, "mt-4")}>
                    All responses carry an envelope with version and timestamp. The browser talks only to this server; the
                    server talks to SQLite and the local LLM on the Maker&apos;s PC. Keys and endpoints live only in the
                    server environment.
                  </p>
                  <p className={cn(styles.bodyText, "mt-2.5")}>
                    You can read everything raw at{" "}
                    <a href="/admin" className={styles.link}>
                      /admin
                    </a>
                    .
                  </p>
                  <div className={styles.copyRow}>
                    <span className={cn(styles.statusMeta, "inline-flex items-center gap-2")}>
                      <Icon name="info" className="h-4 w-4" />
                      {health ? `Last checked ${formatDateTime(health.at)}` : "Health has not answered yet."}
                    </span>
                  </div>
                </Panel>

                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Success envelope</span>
                  <div className="mt-2.5">
                    <CodeBlock title="JSON response">
                      {`{
  "v": 1,
  "at": "2026-12-16T22:10:00.000Z",
  "doing": { "action": "draw_in_atelier", ... },
  "needs": { "rest": 0.62, "curiosity": 0.48, "food": 0.35, ... },
  "need_meta": [{ "key": "food", "percent": 35, "missing": true, ... }],
  "missing": [{ "key": "food", "label": "Food", "percent": 35, ... }]
}`}
                    </CodeBlock>
                  </div>
                  <p className={cn(styles.smallNote, "mt-3")}>
                    On error the envelope is{" "}
                    <code className={styles.mono}>{`{ v, at, error: { code, message, issues? } }`}</code>.
                  </p>
                </Panel>
              </div>
            </section>

            <section id="endpoints" className={styles.section} aria-label="Endpoints">
              <SectionHead
                title="Endpoints"
                note="Reading is always open; writing goes through the altar, visitor actions, bounties and vending"
              />
              <div className={styles.toolbar}>
                <div className={styles.filterGroup} role="group" aria-label="Filter endpoints by kind">
                  {FILTERS.map((item) => {
                    const count =
                      item.key === "all"
                        ? ENDPOINTS.length
                        : ENDPOINTS.filter((endpoint) => groupOf(endpoint.method) === item.key).length;
                    const active = filter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setFilter(item.key)}
                        aria-pressed={active}
                        className={cn(styles.filterButton, active && styles.filterButtonActive)}
                      >
                        {item.label}
                        <span className={styles.filterCount}>{count}</span>
                      </button>
                    );
                  })}
                </div>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search path, action or description…"
                  aria-label="Search endpoints"
                  className={styles.searchField}
                />
                <span className={styles.shownCount} aria-live="polite">
                  {filtered.length} of {ENDPOINTS.length} shown
                </span>
              </div>

              {filtered.length === 0 ? (
                <div className={styles.emptyFilter} role="status">
                  <p>
                    No endpoints match{query.trim() ? ` “${query.trim()}”` : " this filter"}. Clear the search or choose
                    another kind.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setFilter("all");
                    }}
                    className={cn(styles.copyButton, "mt-3")}
                  >
                    <Icon name="refresh" className="h-4 w-4" />
                    Clear filters
                  </button>
                </div>
              ) : (
                <ul className={styles.endpointList} data-testid="endpoint-list">
                  {filtered.map((endpoint) => (
                    <li key={`${endpoint.method}-${endpoint.path}`}>
                      <details className={styles.endpoint} data-testid="endpoint-row">
                        <summary className={styles.endpointSummary}>
                          <span className={cn(styles.method, methodClass(endpoint.method))}>{endpoint.method}</span>
                          <code className={styles.endpointPath}>{endpoint.path}</code>
                          <span className={styles.endpointSummaryText}>{endpoint.summary}</span>
                          <span className={styles.chevron} aria-hidden="true">
                            <Icon name="plus" className="h-4 w-4" />
                          </span>
                        </summary>
                        <div className={styles.endpointBody}>
                          <p className={styles.endpointDetail}>{endpoint.detail}</p>
                          <div className={styles.copyRow}>
                            <CopyButton
                              text={`${endpoint.method} ${endpoint.path}`}
                              label="Copy method and path"
                              ariaLabel={`Copy ${endpoint.method} ${endpoint.path}`}
                            />
                            <CopyButton
                              text={endpoint.path}
                              label="Copy path only"
                              ariaLabel={`Copy path ${endpoint.path}`}
                            />
                          </div>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className={styles.split}>
              <section id="examples" className={styles.section} aria-label="Examples">
                <SectionHead title="Examples" note="cURL" />
                <div className={styles.stack}>
                  <CodeBlock title="Fetch the current state">
                    {`curl -s ${origin ?? "https://alders-hollow.example"}/api/v1/now \\
  -H "Accept: application/json"`}
                  </CodeBlock>
                  <CodeBlock title="Leave a note">
                    {`curl -s -X POST ${origin ?? "https://alders-hollow.example"}/api/v1/shrine/offerings \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_name":"Merlijn","message":"Can you make a drawing of the moon?"}'`}
                  </CodeBlock>
                  <CodeBlock title="Send a visitor action">
                    {`curl -s -X POST ${origin ?? "https://alders-hollow.example"}/api/v1/help/actions \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"food","payload":{"note":"A warm bun for you."},"idempotency_key":"merlijn-20261217-01"}'`}
                  </CodeBlock>
                  <CodeBlock title="Read the live brain MRI">
                    {`curl -s ${origin ?? "https://alders-hollow.example"}/api/v1/brain/mri \\
  -H "Accept: application/json"`}
                  </CodeBlock>
                  <CodeBlock title="Submit a bounty entry">
                    {`curl -s -X POST ${origin ?? "https://alders-hollow.example"}/api/v1/bounties/1/submit \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_name":"Merlijn","image_url":"https://example.com/bounty.webp","caption":"A moonlit sketch"}'`}
                  </CodeBlock>
                  <p className={cn(styles.smallNote, "text-[13px]")}>
                    A note is at most 500 characters. An optional <code className={styles.mono}>attachment_url</code> must
                    be an http(s) link. Unknown fields are rejected. A visitor action uses an{" "}
                    <code className={styles.mono}>idempotency_key</code> (8–80 characters): sending the same key again
                    returns the existing action with <code className={styles.mono}>created: false</code>.
                  </p>
                </div>
              </section>

              <section id="realtime" className={styles.section} aria-label="Realtime">
                <SectionHead title="Realtime" note="WebSocket and SSE" />
                <div className={styles.stack}>
                  <Panel className="min-w-0 p-5 sm:p-6">
                    <p className={styles.bodyText}>
                      Connect to <code className={styles.mono}>/ws/world</code> for a direct stream, or listen to{" "}
                      <code className={styles.mono}>/api/v1/stream</code> as SSE. On connect you first get a{" "}
                      <code className={styles.mono}>hello</code> snapshot.
                    </p>
                    <div className="mt-4">
                      <CodeBlock title="Event envelope">
                        {`{
  "type": "state",
  "at": "2026-12-16T22:10:00.000Z",
  "data": { "v": 1, "doing": {...}, "needs": {...}, ... }
}`}
                      </CodeBlock>
                    </div>
                    <p className={cn(styles.label, "mt-5")}>Events on the stream</p>
                    <div className={styles.eventGrid}>
                      {EVENTS.map((event) => (
                        <span key={event} className={styles.eventChip}>
                          {event}
                        </span>
                      ))}
                    </div>
                  </Panel>
                  <Panel className="min-w-0 p-5 sm:p-6">
                    <span className={styles.label}>Polling fallback</span>
                    <p className={cn(styles.bodyText, "mt-2")}>
                      If the socket closes, the page falls back to SSE and then to polling the same state endpoints. The
                      event names above stay the same across all three transports.
                    </p>
                  </Panel>
                </div>
              </section>
            </div>

            <section id="agreements" className={styles.section} aria-label="Agreements and status codes">
              <SectionHead title="Agreements" note="Validation, status codes and architecture" />
              <div className={styles.agreements}>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Validation</span>
                  <h3 className={styles.cardTitle}>Strict but friendly</h3>
                  <p className={cn(styles.bodyText, "mt-2.5")}>
                    The server validates input with Zod, per visitor action kind. The LLM gets a strict JSON contract and
                    at most one repair attempt; after that the deterministic autopilot takes over. Visitor actions are
                    carried out deterministically by the engine; the LLM only writes the reply.
                  </p>
                </Panel>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Status and limits</span>
                  <h3 className={styles.cardTitle}>Predictable behaviour</h3>
                  <ul className={styles.stripList}>
                    <li className={styles.statusItem}>
                      <span className={styles.statusCode}>200, 201</span>
                      <span>Request succeeded</span>
                    </li>
                    <li className={styles.statusItem}>
                      <span className={styles.statusCode}>400</span>
                      <span>Validation error with fields</span>
                    </li>
                    <li className={styles.statusItem}>
                      <span className={styles.statusCode}>404</span>
                      <span>Unknown artifact or visitor action</span>
                    </li>
                    <li className={styles.statusItem}>
                      <span className={styles.statusCode}>409</span>
                      <span>Visitor action on cooldown or queue full</span>
                    </li>
                    <li className={styles.statusItem}>
                      <span className={styles.statusCode}>429</span>
                      <span>Too many notes or visitor actions</span>
                    </li>
                    <li className={styles.statusItem}>
                      <span className={styles.statusCode}>503</span>
                      <span>Brain starting up or restarting</span>
                    </li>
                  </ul>
                </Panel>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Architecture</span>
                  <h3 className={styles.cardTitle}>Two worlds, one border</h3>
                  <ol className={styles.orderedList}>
                    <li className={styles.orderedItem}>
                      <span className={styles.orderedIndex}>01</span>
                      <span>
                        1 Hz world engine: a world clock at 3× pace (8 real hours per world day), seven needs, waypoints
                        and bridge, Tik and visitor actions.
                      </span>
                    </li>
                    <li className={styles.orderedItem}>
                      <span className={styles.orderedIndex}>02</span>
                      <span>
                        Event-driven brain: one LLM call at a time, timeout with fallback; speech and help replies use the
                        same small model.
                      </span>
                    </li>
                    <li className={styles.orderedItem}>
                      <span className={styles.orderedIndex}>03</span>
                      <span>
                        Fastify and SQLite WAL: API, help queue, WebSocket and SSE, telemetry, brain MRI, inventory and
                        effects.
                      </span>
                    </li>
                    <li className={styles.orderedItem}>
                      <span className={styles.orderedIndex}>04</span>
                      <span>Next.js and Three.js: first-person world, game UI, live MRI and admin page.</span>
                    </li>
                  </ol>
                </Panel>
              </div>
            </section>

            <section aria-label="Privacy note">
              <Panel className="min-w-0 p-5 sm:p-6">
                <div className={styles.privacyStrip}>
                  <div className="min-w-0">
                    <span className={styles.label}>No secrets in the browser</span>
                    <p className={cn(styles.bodyText, "mt-2 max-w-2xl")}>
                      API keys, model names and the model address live only in the server environment. This page never
                      shows a key or a full internal URL.
                    </p>
                  </div>
                  {health ? (
                    <p className={cn(styles.statusMeta, "shrink-0")}>Last checked {formatDateTime(health.at)}</p>
                  ) : null}
                </div>
              </Panel>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
