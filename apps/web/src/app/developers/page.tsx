"use client";

import { useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api";
import { formatDateTime, type Tone } from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import { Badge, cn, CONTAINER, PageHeader, Panel, SectionHeading } from "@/components/Ui";

interface EndpointDoc {
  method: string;
  path: string;
  summary: string;
  detail: string;
}

const ENDPOINTS: EndpointDoc[] = [
  { method: "GET", path: "/api/v1/health", summary: "Health", detail: "Quick status check: ok, readiness and whether the brain is reachable." },
  { method: "GET", path: "/api/v1/now", summary: "Current state", detail: "What Alder is doing, thinking, feeling and needs: seven needs (0 = urgent, 1 = fulfilled) with need_meta, missing, help_actions, speech with speech_expires_at, position, world clock (local time Europe/Amsterdam), Tik and waiting notes. Cache: 15 seconds." },
  { method: "GET", path: "/api/v1/state", summary: "Alias of now", detail: "Same NowResponse as /api/v1/now, but without cache (no-store). Useful for dashboards and the admin view." },
  { method: "GET", path: "/api/v1/feed?limit=20", summary: "Chronicle", detail: "Latest actions with text, reason (why), source, world day and world minute. limit: 1–100." },
  { method: "GET", path: "/api/v1/mind", summary: "Brain", detail: "Thought, waiting room, beliefs, compass, interests, causal model, self-added rules and recent notes." },
  { method: "GET", path: "/api/v1/memories", summary: "Memories", detail: "Beliefs and active long-term memories (max. 50) plus the archived count. Cache: 300 seconds." },
  { method: "GET", path: "/api/v1/who", summary: "Character sheet", detail: "Name, species, core and all locked rules plus the self-added rules with evidence nights." },
  { method: "GET", path: "/api/v1/facts", summary: "Telemetry", detail: "Model calls and tokens today, source mix 24 hours, LLM router status, world counters and uptime." },
  { method: "GET", path: "/api/v1/artifacts?kind=&limit=20", summary: "Creations", detail: "Latest drawings, code, sound patches, diaries and compasses. kind is optional; limit: 1–100." },
  { method: "GET", path: "/api/v1/artifacts/:id", summary: "One artifact", detail: "Full content of one creation, including the JSON payload for drawings, code and sound." },
  { method: "GET", path: "/api/v1/shrine/offerings?limit=20", summary: "Notes", detail: "Recent offerings at the Offering Altar, optionally filtered by status (pending, kept, rejected)." },
  { method: "POST", path: "/api/v1/shrine/offerings", summary: "Leave a note", detail: "Validates with Zod, rejects unknown fields and creates a pending offering. Gives priority to a new brain decision. Rate limit: 5 per minute and 20 per day per IP." },
  { method: "POST", path: "/api/v1/shrine/offerings/:id/like", summary: "Like a note", detail: "Leaves a heart on an offering and returns the new like_count." },
  { method: "GET", path: "/api/v1/help/actions", summary: "Visitor actions", detail: "Six help options (food, gift, message, task, company, project) with effects, cooldown, availability, tasks, project progress, recent actions, queue and what Alder is missing right now." },
  { method: "POST", path: "/api/v1/help/actions", summary: "Send a visitor action", detail: "Body: kind, payload and idempotency_key. Validates per kind; creates a help action (201) or repeats an existing idempotent call (200). 409 on cooldown or full queue, 429 on too many calls. Rate limit: 30 per minute and 300 per day per IP." },
  { method: "GET", path: "/api/v1/help/actions/:id", summary: "Visitor action status", detail: "One help action with status (queued, active, completed, expired, cancelled), applied effects and the linked visitor task or project progress." },
  { method: "GET", path: "/api/v1/brain/mri", summary: "Live brain MRI", detail: "Live MRI snapshot: ten ring stages, twelve nodes, encoded synapses, vitals (including how full his mind is), memory partitions with 30-day recall strips, eviction log, threads and promises." },
  { method: "GET", path: "/api/v1/inventory", summary: "Inventory & grimoire", detail: "Satchel, roost shelf, atelier bench and world-placed items, alchemy recipes, active effects and studio photos, each with source and asset status." },
  { method: "GET", path: "/api/v1/wants", summary: "Maker wants", detail: "Maker requests from Alder with status, note and open slots. PATCH /api/v1/admin/wants/:id grants or declines a request." },
  { method: "GET", path: "/api/v1/bounties", summary: "Visitor bounties", detail: "Open and closed bounties with approved submissions and reactions. POST /api/v1/bounties/:id/submissions adds an entry." },
  { method: "POST", path: "/api/v1/vending/gift", summary: "Vending gift", detail: "Gift an inventory item to Alder through the vending contraption. Returns the response and any guaranteed drop." },
  { method: "WS", path: "/ws/world", summary: "Live world", detail: "WebSocket that sends a hello snapshot on connect, then state ticks and events (including brain_mri_tick, inventory_tick and item_asset_ready). Fallback: SSE or polling." },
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
  "brain_mri_tick",
  "inventory_tick",
  "item_asset_ready",
];

const METHOD_TONES: Record<string, Tone> = {
  GET: "teal",
  POST: "amber",
  PATCH: "violet",
  WS: "violet",
  SSE: "sky",
};

function CodeBlock({ title, children }: { title?: string; children: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-[#060a11]">
      {title ? (
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/35">{title}</span>
          <span className="flex gap-1.5" aria-hidden="true">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-300/50" />
            <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern/50" />
            <span className="h-1.5 w-1.5 rounded-full bg-teal-300/50" />
          </span>
        </div>
      ) : null}
      <pre className="max-w-full whitespace-pre-wrap break-words p-4 font-mono text-[11px] leading-relaxed text-teal-100/75">
        <code>{children}</code>
      </pre>
    </div>
  );
}

export default function DevelopersPage() {
  const { data: health, error: healthError, loading: healthLoading, refresh } = usePolled(fetchHealth, 15000);
  const [origin, setOrigin] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const healthOk = Boolean(health?.ok);
  const baseUrl = `${origin ?? "same origin"}/api/v1`;

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="Developers · API v1"
        title="Build along the edge"
        lead="Everything the Hollow knows is readable through a small, predictable JSON API. Writing is possible in a few places: a note at the Offering Altar, a visitor action for Alder, a bounty entry or a vending gift."
        meta="REFERENCE · API v1"
      />
      <div className={cn(CONTAINER, "space-y-12 pt-8 sm:pt-10")}>
        <section className="grid gap-5 lg:grid-cols-12" aria-label="Quick start">
          <Panel className="p-5 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="eyebrow">Base URL</p>
                <p className="mt-2 break-all font-mono text-sm text-hollow-parchment/85">{baseUrl}</p>
              </div>
              <button type="button" onClick={refresh} disabled={healthLoading} className="btn-ghost !px-3 !py-1.5 !text-xs">
                {healthLoading ? "Checking…" : "Test connection"}
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {healthLoading && !health ? <Badge tone="muted">checking…</Badge> : null}
              {health && !healthError ? <Badge tone={healthOk ? "teal" : "rose"}>{healthOk ? "API reachable" : "API not ready"}</Badge> : null}
              {healthError ? <Badge tone="rose">not reachable</Badge> : null}
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
                {health?.ready === false ? "brain starting up" : health ? `API v${health.v}` : "live check"}
              </span>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-white/55">
              All responses carry an envelope with version and timestamp. The browser talks only to this server; the server talks to SQLite and the local LLM on the Maker's PC. Keys and endpoints live only in the server environment.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-white/55">
              You can read everything raw at{" "}
              <a href="/admin" className="text-hollow-lantern underline decoration-hollow-lantern/40 underline-offset-2 transition hover:text-[#ffc76f]">
                /admin
              </a>
              .
            </p>
          </Panel>

          <Panel className="p-5 sm:p-6 lg:col-span-5">
            <p className="eyebrow">Envelope</p>
            <div className="mt-3">
              <CodeBlock title="JSON">{`{
  "v": 1,
  "at": "2026-12-16T22:10:00.000Z",
  "doing": { "action": "draw_in_atelier", ... },
  "needs": { "rest": 0.62, "curiosity": 0.48, "food": 0.35, ... },
  "need_meta": [{ "key": "food", "percent": 35, "missing": true, ... }],
  "missing": [{ "key": "food", "label": "Food", "percent": 35, ... }]
}`}</CodeBlock>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-white/40">
              On error: <code className="font-mono text-rose-200/75">{"{ v, at, error: { code, message, issues? } }"}</code>.
            </p>
          </Panel>
        </section>

        <section aria-label="Endpoints">
          <SectionHeading index="01" title="Endpoints" note="reading is always open; writing via Offering Altar, visitor actions, bounties and vending" />
          <Panel className="overflow-hidden">
            <div className="hidden grid-cols-[78px_1.05fr_1.8fr] gap-4 border-b border-white/10 bg-white/[0.025] px-5 py-3 font-mono text-[10px] uppercase tracking-[0.16em] text-white/35 md:grid">
              <span>Method</span>
              <span>Path</span>
              <span>What it does</span>
            </div>
            <ul>
              {ENDPOINTS.map((endpoint) => (
                <li
                  key={`${endpoint.method}-${endpoint.path}`}
                  className="grid gap-2 border-b border-white/10 px-4 py-4 last:border-b-0 md:grid-cols-[78px_1.05fr_1.8fr] md:items-start md:gap-4 md:px-5"
                >
                  <div>
                    <Badge tone={METHOD_TONES[endpoint.method] ?? "muted"}>{endpoint.method}</Badge>
                  </div>
                  <div className="min-w-0">
                    <code className="break-all font-mono text-xs leading-relaxed text-hollow-parchment/85">{endpoint.path}</code>
                    <p className="mt-1 text-[11px] font-medium text-white/45 md:hidden">{endpoint.summary}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="hidden text-xs font-medium text-hollow-parchment/75 md:block">{endpoint.summary}</p>
                    <p className="mt-1 break-words text-xs leading-relaxed text-white/50">{endpoint.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </section>

        <section className="grid gap-6 lg:grid-cols-12" aria-label="Examples and realtime">
          <div className="min-w-0 space-y-5 lg:col-span-7">
            <SectionHeading index="02" title="Examples" note="cURL" />
            <CodeBlock title="Fetch the current state">{`curl -s ${origin ?? "https://alders-hollow.example"}/api/v1/now \\
  -H "Accept: application/json"`}</CodeBlock>
            <CodeBlock title="Leave a note">{`curl -s -X POST ${origin ?? "https://alders-hollow.example"}/api/v1/shrine/offerings \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_name":"Merlijn","message":"Can you make a drawing of the moon?"}'`}</CodeBlock>
            <CodeBlock title="Send a visitor action">{`curl -s -X POST ${origin ?? "https://alders-hollow.example"}/api/v1/help/actions \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"food","payload":{"note":"A warm bun for you."},"idempotency_key":"merlijn-20261217-01"}'`}</CodeBlock>
            <CodeBlock title="Read the live brain MRI">{`curl -s ${origin ?? "https://alders-hollow.example"}/api/v1/brain/mri \\
  -H "Accept: application/json"`}</CodeBlock>
            <p className="text-xs leading-relaxed text-white/40">
              A note is at most 500 characters. An optional <code className="font-mono text-white/60">attachment_url</code> must be an http(s) link. Unknown fields are rejected. A visitor action uses an <code className="font-mono text-white/60">idempotency_key</code> (8–80 characters): sending the same key again returns the existing action with <code className="font-mono text-white/60">created: false</code>.
            </p>
          </div>

          <div className="min-w-0 space-y-5 lg:col-span-5">
            <SectionHeading index="03" title="Realtime" note="WebSocket & SSE" />
            <Panel className="p-5 sm:p-6">
              <p className="text-sm leading-relaxed text-white/60">
                Connect to <code className="font-mono text-xs text-hollow-parchment/85">/ws/world</code> for a direct stream, or listen to <code className="font-mono text-xs text-hollow-parchment/85">/api/v1/stream</code> as SSE. On connect you first get a <code className="font-mono text-xs">hello</code> snapshot.
              </p>
              <div className="mt-4">
                <CodeBlock title="Event">{`{
  "type": "state",
  "at": "2026-12-16T22:10:00.000Z",
  "data": { "v": 1, "doing": {...}, "needs": {...}, ... }
}`}</CodeBlock>
              </div>
              <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">Events</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {EVENTS.map((event) => (
                  <span key={event} className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-white/55">{event}</span>
                ))}
              </div>
            </Panel>
          </div>
        </section>

        <section className="grid gap-5 md:grid-cols-3" aria-label="Agreements">
          <Panel className="p-5 sm:p-6">
            <p className="eyebrow">Validation</p>
            <h2 className="mt-2 font-display text-2xl text-hollow-parchment">Strict but friendly</h2>
            <p className="mt-2.5 text-sm leading-relaxed text-white/55">
              The server validates input with Zod, per visitor action kind. The LLM gets a strict JSON contract and at most one repair attempt; after that the deterministic autopilot takes over. Visitor actions are carried out deterministically by the engine; the LLM only writes the reply.
            </p>
          </Panel>
          <Panel className="p-5 sm:p-6">
            <p className="eyebrow">Status & limits</p>
            <h2 className="mt-2 font-display text-2xl text-hollow-parchment">Predictable behaviour</h2>
            <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-white/55">
              <li><span className="font-mono text-xs text-hollow-parchment/80">200 / 201</span> · request succeeded</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">400</span> · validation error with fields</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">404</span> · unknown artifact or visitor action</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">409</span> · visitor action on cooldown or queue full</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">429</span> · too many notes or visitor actions</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">503</span> · brain starting up or restarting</li>
            </ul>
          </Panel>
          <Panel className="p-5 sm:p-6">
            <p className="eyebrow">Architecture</p>
            <h2 className="mt-2 font-display text-2xl text-hollow-parchment">Two worlds, one border</h2>
            <ol className="mt-3 space-y-2 text-sm leading-relaxed text-white/55">
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">01</span> 1 Hz world engine — local time, seven needs, waypoints &amp; bridge, Tik and visitor actions.</li>
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">02</span> Event-driven brain — one LLM call at a time, timeout with fallback; speech and help replies use the same small model.</li>
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">03</span> Fastify + SQLite WAL — API, help queue, WebSocket/SSE, telemetry, brain MRI, inventory and effects.</li>
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">04</span> Next.js + Three.js — first-person world, game UI, live MRI and admin page.</li>
            </ol>
          </Panel>
        </section>

        <section>
          <Panel className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="min-w-0">
              <p className="eyebrow">No secrets in the browser</p>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
                API keys, model names and the model address live only in the server environment. This page never shows a key or a full internal URL.
              </p>
            </div>
            {health ? (
              <p className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
                last checked {formatDateTime(health.at)}
              </p>
            ) : null}
          </Panel>
        </section>
      </div>
    </div>
  );
}
