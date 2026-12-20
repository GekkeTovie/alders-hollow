"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchHealth } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { usePolled } from "@/lib/hooks";
import {
  ENDPOINT_GROUPS,
  ENDPOINTS,
  ERROR_ENVELOPE_EXAMPLE,
  EVENT_ENVELOPE_EXAMPLE,
  EVENTS,
  STATUS_CODES,
  SUCCESS_ENVELOPE_EXAMPLE,
  buildExamples,
  endpointKind,
  type EndpointDoc,
  type EndpointKind,
} from "@/lib/developerDocs";
import { Icon } from "@/components/Icon";
import { ApiFlowVisual } from "@/components/PageVisuals";
import { cn, CONTAINER, Panel } from "@/components/Ui";
import styles from "./developers.module.css";

type Filter = "all" | EndpointKind;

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

function methodClass(method: string): string {
  if (method === "GET") return styles.methodGet;
  if (method === "POST") return styles.methodPost;
  return styles.methodLive;
}

function matchesQuery(endpoint: EndpointDoc, needle: string): boolean {
  if (!needle) return true;
  const haystack = `${endpoint.method} ${endpoint.path} ${endpoint.summary} ${endpoint.detail} ${endpoint.auth ?? ""}`;
  return haystack.toLowerCase().includes(needle);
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

function EndpointDetails({ endpoint }: { endpoint: EndpointDoc }) {
  return (
    <details className={styles.endpoint} data-testid="endpoint-row">
      <summary className={styles.endpointSummary}>
        <span className={cn(styles.method, methodClass(endpoint.method))}>{endpoint.method}</span>
        <code className={styles.endpointPath}>{endpoint.path}</code>
        <span className={styles.endpointSummaryText}>
          {endpoint.summary}
          {endpoint.auth === "worker" ? <span className={styles.authTag}>Worker · Bearer</span> : null}
        </span>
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
          <CopyButton text={endpoint.path} label="Copy path only" ariaLabel={`Copy path ${endpoint.path}`} />
        </div>
      </div>
    </details>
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
  const examples = useMemo(() => buildExamples(origin ?? "https://alders-hollow.example"), [origin]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return ENDPOINTS.filter((endpoint) => {
      if (filter !== "all" && endpointKind(endpoint.method) !== filter) return false;
      return matchesQuery(endpoint, needle);
    });
  }, [filter, query]);

  const grouped = useMemo(
    () =>
      ENDPOINT_GROUPS.map((group) => ({
        group,
        items: filtered.filter((endpoint) => endpoint.group === group.id),
      })).filter((entry) => entry.items.length > 0),
    [filtered],
  );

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
              Everything the Hollow knows is readable through one small JSON API. Writing is possible in a few
              places: a note at the Offering Altar, a visitor action, a bounty entry or a vending gift.
            </p>
            <div className={styles.statusRow}>
              <span className={styles.statusChip} data-testid="api-status" aria-busy={healthLoading && !health}>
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
                {ENDPOINTS.length} endpoints in {ENDPOINT_GROUPS.length} groups. Public reads are always open; worker
                routes need a Bearer token.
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
                    Every response carries an envelope with a version and timestamp. The browser talks only to this
                    server; the server talks to SQLite and the local model.
                  </p>
                  <ul className={styles.factList}>
                    <li>
                      <span className={styles.factKey}>World clock</span>
                      <span>3× pace: one world day is 8 real hours.</span>
                    </li>
                    <li>
                      <span className={styles.factKey}>Raw data</span>
                      <span>
                        Read every source at{" "}
                        <a href="/admin" className={styles.link}>
                          /admin
                        </a>
                        .
                      </span>
                    </li>
                    <li>
                      <span className={styles.factKey}>Last check</span>
                      <span key={health?.at ?? "none"} className={styles.healthFlash}>
                        {health ? formatDateTime(health.at) : "Health has not answered yet."}
                      </span>
                    </li>
                  </ul>
                </Panel>

                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Response envelope</span>
                  <div className="mt-2.5">
                    <CodeBlock title="GET /api/v1/now (trimmed)">{SUCCESS_ENVELOPE_EXAMPLE}</CodeBlock>
                  </div>
                  <p className={cn(styles.smallNote, "mt-3")}>
                    On error the envelope is <code className={styles.mono}>{ERROR_ENVELOPE_EXAMPLE}</code>.
                  </p>
                </Panel>
              </div>
            </section>

            <section id="endpoints" className={styles.section} aria-label="Endpoints">
              <SectionHead
                title="Endpoints"
                note="One list, grouped by what it touches. Expand a row for the details and copy buttons."
              />
              <div className={styles.toolbar}>
                <div className={styles.filterGroup} role="group" aria-label="Filter endpoints by kind">
                  {FILTERS.map((item) => {
                    const count =
                      item.key === "all"
                        ? ENDPOINTS.length
                        : ENDPOINTS.filter((endpoint) => endpointKind(endpoint.method) === item.key).length;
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
                    No endpoints match{query.trim() ? ` “${query.trim()}”` : " this filter"}. Clear the search or
                    choose another kind.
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
                <div className={styles.groupList} data-testid="endpoint-list">
                  {grouped.map(({ group, items }) => (
                    <section key={group.id} className={styles.groupBlock} aria-labelledby={`group-${group.id}`}>
                      <div className={styles.groupHead}>
                        <h3 id={`group-${group.id}`} className={styles.groupTitle}>
                          {group.title}
                        </h3>
                        <span className={styles.groupCount}>{items.length}</span>
                        <p className={styles.groupNote}>{group.note}</p>
                      </div>
                      <ul className={styles.endpointList}>
                        {items.map((endpoint) => (
                          <li key={`${endpoint.method}-${endpoint.path}`}>
                            <EndpointDetails endpoint={endpoint} />
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </section>

            <section id="examples" className={styles.section} aria-label="Examples">
              <SectionHead title="Examples" note="Copy-ready cURL calls against this origin" />
              <div className={styles.exampleGrid}>
                {examples.map((example) => (
                  <div key={example.title} className={styles.exampleCard}>
                    <div className={styles.codeBlock}>
                      <div className={styles.codeHeader}>
                        <span className={styles.codeTitle}>{example.title}</span>
                        <CopyButton text={example.code} ariaLabel={`Copy ${example.title} example`} />
                      </div>
                      <pre className={styles.codePre}>
                        <code>{example.code}</code>
                      </pre>
                    </div>
                    <p className={cn(styles.smallNote, "mt-2")}>{example.note}</p>
                  </div>
                ))}
              </div>
            </section>

            <section id="realtime" className={styles.section} aria-label="Realtime">
              <SectionHead title="Realtime" note="WebSocket and SSE carry the same events" />
              <div className={styles.split}>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <p className={styles.bodyText}>
                    Connect to <code className={styles.mono}>/ws/world</code> for a direct stream, or listen to{" "}
                    <code className={styles.mono}>/api/v1/stream</code> as SSE. On connect you first get a{" "}
                    <code className={styles.mono}>hello</code> snapshot.
                  </p>
                  <div className="mt-4">
                    <CodeBlock title="Event envelope">{EVENT_ENVELOPE_EXAMPLE}</CodeBlock>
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
                <div className={styles.stack}>
                  <Panel className="min-w-0 p-5 sm:p-6">
                    <span className={styles.label}>Fallback</span>
                    <p className={cn(styles.bodyText, "mt-2")}>
                      If the socket closes, the page falls back to SSE and then to polling the same state endpoints.
                      Event names stay the same across all three transports.
                    </p>
                  </Panel>
                  <Panel className="min-w-0 p-5 sm:p-6">
                    <span className={styles.label}>Where the data comes from</span>
                    <p className={cn(styles.bodyText, "mt-2")}>
                      The API reads one SQLite database and the live world engine. The layout behind{" "}
                      <a href="/map" className={styles.link}>
                        /map
                      </a>{" "}
                      is the same response as <code className={styles.mono}>GET /api/v1/world/layout</code>; the Wants
                      page and the Bounty Board share <code className={styles.mono}>GET /api/v1/bounty-board</code>.
                    </p>
                  </Panel>
                </div>
              </div>
            </section>

            <section id="agreements" className={styles.section} aria-label="Agreements and status codes">
              <SectionHead title="Agreements" note="Validation, status codes and architecture" />
              <div className={styles.agreements}>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Validation</span>
                  <h3 className={styles.cardTitle}>Strict but friendly</h3>
                  <p className={cn(styles.bodyText, "mt-2.5")}>
                    The server validates input with Zod and rejects unknown fields. The model gets a strict JSON
                    contract and at most one repair attempt; after that the deterministic autopilot takes over. Visitor
                    actions are carried out by the engine; the model only writes the reply.
                  </p>
                </Panel>
                <Panel className="min-w-0 p-5 sm:p-6">
                  <span className={styles.label}>Status and limits</span>
                  <h3 className={styles.cardTitle}>Predictable behaviour</h3>
                  <ul className={styles.stripList}>
                    {STATUS_CODES.map((item) => (
                      <li key={item.code} className={styles.statusItem}>
                        <span className={styles.statusCode}>{item.code}</span>
                        <span>{item.label}</span>
                      </li>
                    ))}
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
                        and bridges, Tik and visitor actions.
                      </span>
                    </li>
                    <li className={styles.orderedItem}>
                      <span className={styles.orderedIndex}>02</span>
                      <span>
                        Event-driven brain: one model call at a time with a timeout and fallback; speech and help
                        replies use the same small model.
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
                      <span>Next.js and Three.js: first-person world, game UI, live MRI, map and admin page.</span>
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
                      API keys, worker tokens, model names and the model address live only in the server environment.
                      This page never shows a key or a full internal URL.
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
