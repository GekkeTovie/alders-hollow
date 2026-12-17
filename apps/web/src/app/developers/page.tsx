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
  { method: "GET", path: "/api/v1/health", summary: "Gezondheid", detail: "Snelle statuscontrole: ok, gereedheid en of het brein bereikbaar is." },
  { method: "GET", path: "/api/v1/now", summary: "Huidige stand", detail: "Wat Alder nu doet, denkt, voelt en nodig heeft: zeven behoeften (0 = tekort, 1 = vervuld) met need_meta, missing, help_actions, spraak met speech_expires_at, positie, wereldklok (lokale tijd Europe/Amsterdam), Tik en wachtende briefjes. Cache: 15 seconden." },
  { method: "GET", path: "/api/v1/state", summary: "Alias van now", detail: "Zelfde NowResponse als /api/v1/now, maar zonder cache (no-store). Handig voor dashboards en admin-inzage." },
  { method: "GET", path: "/api/v1/feed?limit=20", summary: "Kroniek", detail: "Laatste acties met tekst, reden (why), bron (source), werelddag en wereldminuut. limit: 1–100." },
  { method: "GET", path: "/api/v1/mind", summary: "Brein", detail: "Gedachte, wachtkamer, overtuigingen, kompas, interesses, causaal model, zelf toegevoegde regels en recente briefjes." },
  { method: "GET", path: "/api/v1/memories", summary: "Herinneringen", detail: "Overtuigingen en actieve langetermijnherinneringen (max. 50) plus het aantal gearchiveerde. Cache: 300 seconden." },
  { method: "GET", path: "/api/v1/who", summary: "Karakterblad", detail: "Naam, soort, kern en alle gelockte regels plus de zelf toegevoegde regels met bewijsnachten." },
  { method: "GET", path: "/api/v1/facts", summary: "Telemetrie", detail: "Model-calls en tokens vandaag, bronverdeling 24 uur, LLM-routerstatus, wereldteller en uptime." },
  { method: "GET", path: "/api/v1/artifacts?kind=&limit=20", summary: "Voortbrengselen", detail: "Nieuwste tekeningen, code, muziekpatches, dagboeken en kompassen. kind is optioneel; limit: 1–100." },
  { method: "GET", path: "/api/v1/artifacts/:id", summary: "Eén artifact", detail: "Volledige inhoud van één voortbrengsel, inclusief JSON-payload voor tekeningen, code en klank." },
  { method: "GET", path: "/api/v1/shrine/offerings?limit=20", summary: "Briefjes", detail: "Recente offertes bij het Offer-Altaar, optioneel gefilterd op status (pending, kept, rejected)." },
  { method: "POST", path: "/api/v1/shrine/offerings", summary: "Briefje achterlaten", detail: "Valideert met Zod, weigert onbekende velden en maakt een pending offering aan. Geeft prioriteit aan een nieuwe breinbeslissing. Rate limit: 5 per minuut en 20 per dag per IP." },
  { method: "GET", path: "/api/v1/help/actions", summary: "Hulpacties", detail: "Zes hulpopties (food, gift, message, task, company, project) met effecten, cooldown, beschikbaarheid, taken, projectvoortgang, recente acties, wachtrij en wat Alder nu mist." },
  { method: "POST", path: "/api/v1/help/actions", summary: "Hulpactie aanmelden", detail: "Body: kind, payload en idempotency_key. Valideert per soort; maakt een helpactie aan (201) of herhaalt een bestaande idempotente aanmelding (200). 409 bij cooldown of volle wachtrij, 429 bij te veel aanmeldingen. Rate limit: 30 per minuut en 300 per dag per IP." },
  { method: "GET", path: "/api/v1/help/actions/:id", summary: "Status van hulpactie", detail: "Eén hulpactie met status (queued, active, completed, expired, cancelled), toegepaste effecten en gekoppelde bezoekerstaak of projectvoortgang." },
  { method: "WS", path: "/ws/world", summary: "Live wereld", detail: "WebSocket die bij verbinden een hello-snapshot stuurt en daarna state-tikken en gebeurtenissen. Fallback: SSE of polling." },
  { method: "SSE", path: "/api/v1/stream", summary: "Live stream", detail: "Server-Sent Events met dezelfde gebeurtenissen als de WebSocket, plus een hartslag." },
];

const EVENTS = ["hello", "state", "action_started", "action_completed", "decision", "speech", "offering", "help", "sleep", "artifact", "companion"];

const METHOD_TONES: Record<string, Tone> = {
  GET: "teal",
  POST: "amber",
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
  const baseUrl = `${origin ?? "zelfde origin"}/api/v1`;

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="Developers · API v1"
        title="Bouw mee aan de rand"
        lead="Alles wat de Hollow weet is leesbaar via een kleine, voorspelbare JSON-API. Schrijven kan op twee plekken: een briefje bij de Shrine of een helpactie voor Alder."
        meta="NASLAG · API v1"
      />
      <div className={cn(CONTAINER, "space-y-12 pt-8 sm:pt-10")}>
        <section className="grid gap-5 lg:grid-cols-12" aria-label="Snel beginnen">
          <Panel className="p-5 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="eyebrow">Basis-URL</p>
                <p className="mt-2 break-all font-mono text-sm text-hollow-parchment/85">{baseUrl}</p>
              </div>
              <button type="button" onClick={refresh} className="btn-ghost !px-3 !py-1.5 !text-xs">Test verbinding</button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {healthLoading && !health ? <Badge tone="muted">controleren…</Badge> : null}
              {health && !healthError ? <Badge tone={healthOk ? "teal" : "rose"}>{healthOk ? "API bereikbaar" : "API niet gereed"}</Badge> : null}
              {healthError ? <Badge tone="rose">niet bereikbaar</Badge> : null}
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
                {health?.ready === false ? "brein start op" : health ? `status ${health.v}` : "live controle"}
              </span>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-white/55">
              Alle antwoorden dragen een envelope met versie en tijdstip. De browser praat alleen met deze server; de server praat met SQLite en het lokale LLM op de Pi. Sleutels en endpoints wonen uitsluitend in de server-omgeving.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-white/55">
              Alles ruw teruglezen kan op{" "}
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
  "missing": [{ "key": "food", "label": "Voeding", "percent": 35, ... }]
}`}</CodeBlock>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-white/40">
              Bij een fout: <code className="font-mono text-rose-200/75">{"{ v, at, error: { code, message, issues? } }"}</code>.
            </p>
          </Panel>
        </section>

        <section aria-label="Endpoints">
          <SectionHeading index="01" title="Endpoints" note="lezen kan altijd; schrijven via Shrine en hulp" />
          <Panel className="overflow-hidden">
            <div className="hidden grid-cols-[78px_1.05fr_1.8fr] gap-4 border-b border-white/10 bg-white/[0.025] px-5 py-3 font-mono text-[10px] uppercase tracking-[0.16em] text-white/35 md:grid">
              <span>Methode</span>
              <span>Pad</span>
              <span>Wat het doet</span>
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

        <section className="grid gap-6 lg:grid-cols-12" aria-label="Voorbeelden en realtime">
          <div className="min-w-0 space-y-5 lg:col-span-7">
            <SectionHeading index="02" title="Voorbeelden" note="cURL" />
            <CodeBlock title="Huidige stand opvragen">{`curl -s ${origin ?? "https://alders-hollow.example"}/api/v1/now \\
  -H "Accept: application/json"`}</CodeBlock>
            <CodeBlock title="Briefje achterlaten">{`curl -s -X POST ${origin ?? "https://alders-hollow.example"}/api/v1/shrine/offerings \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_name":"Merlijn","message":"Kun je een tekening van de maan maken?"}'`}</CodeBlock>
            <CodeBlock title="Helpactie aanmelden">{`curl -s -X POST ${origin ?? "https://alders-hollow.example"}/api/v1/help/actions \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"food","payload":{"note":"Een warm broodje voor je."},"idempotency_key":"merlijn-20261217-01"}'`}</CodeBlock>
            <p className="text-xs leading-relaxed text-white/40">
              Een briefje is maximaal 500 tekens. Een optionele <code className="font-mono text-white/60">attachment_url</code> moet een http(s)-link zijn. Onbekende velden worden geweigerd. Een helpactie gebruikt een <code className="font-mono text-white/60">idempotency_key</code> (8–80 tekens): dezelfde sleutel nogmaals sturen geeft de bestaande actie terug met <code className="font-mono text-white/60">created: false</code>.
            </p>
          </div>

          <div className="min-w-0 space-y-5 lg:col-span-5">
            <SectionHeading index="03" title="Realtime" note="WebSocket & SSE" />
            <Panel className="p-5 sm:p-6">
              <p className="text-sm leading-relaxed text-white/60">
                Verbind met <code className="font-mono text-xs text-hollow-parchment/85">/ws/world</code> voor een directe stroom, of luister naar <code className="font-mono text-xs text-hollow-parchment/85">/api/v1/stream</code> als SSE. Bij verbinden krijg je eerst een <code className="font-mono text-xs">hello</code>-snapshot.
              </p>
              <div className="mt-4">
                <CodeBlock title="Gebeurtenis">{`{
  "type": "state",
  "at": "2026-12-16T22:10:00.000Z",
  "data": { "v": 1, "doing": {...}, "needs": {...}, ... }
}`}</CodeBlock>
              </div>
              <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">Gebeurtenissen</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {EVENTS.map((event) => (
                  <span key={event} className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-white/55">{event}</span>
                ))}
              </div>
            </Panel>
          </div>
        </section>

        <section className="grid gap-5 md:grid-cols-3" aria-label="Afspraken">
          <Panel className="p-5 sm:p-6">
            <p className="eyebrow">Validatie</p>
            <h2 className="mt-2 font-display text-2xl text-hollow-parchment">Streng maar vriendelijk</h2>
            <p className="mt-2.5 text-sm leading-relaxed text-white/55">
              De server valideert invoer met Zod, per hulpsoort. Het LLM krijgt een strikt JSON-contract en maximaal één reparatiepoging; daarna neemt de deterministische autopilot over. Hulpacties worden deterministisch door de engine uitgevoerd; het LLM formuleert alleen de reactie.
            </p>
          </Panel>
          <Panel className="p-5 sm:p-6">
            <p className="eyebrow">Status & limieten</p>
            <h2 className="mt-2 font-display text-2xl text-hollow-parchment">Voorspelbaar gedrag</h2>
            <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-white/55">
              <li><span className="font-mono text-xs text-hollow-parchment/80">200 / 201</span> · verzoek gelukt</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">400</span> · validatiefout met velden</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">404</span> · onbekend artifact of hulpactie</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">409</span> · hulpactie op cooldown of wachtrij vol</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">429</span> · te veel briefjes of hulpacties</li>
              <li><span className="font-mono text-xs text-hollow-parchment/80">503</span> · brein start op of herstart</li>
            </ul>
          </Panel>
          <Panel className="p-5 sm:p-6">
            <p className="eyebrow">Architectuur</p>
            <h2 className="mt-2 font-display text-2xl text-hollow-parchment">Twee werelden, één grens</h2>
            <ol className="mt-3 space-y-2 text-sm leading-relaxed text-white/55">
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">01</span> 1 Hz wereld engine — lokale tijd, zeven behoeften, waypoints &amp; brug, Tik en hulpacties.</li>
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">02</span> Event-driven brein — één LLM-call tegelijk, time-out met terugval; spraak en hulp-reacties door hetzelfde kleine model.</li>
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">03</span> Fastify + SQLite WAL — API, hulpwachtrij, WebSocket/SSE, telemetrie.</li>
              <li><span className="font-mono text-[10px] text-hollow-lantern/75">04</span> Next.js + Three.js — first-person wereld, spel-UI en admin-pagina.</li>
            </ol>
          </Panel>
        </section>

        <section>
          <Panel className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="min-w-0">
              <p className="eyebrow">Geen geheimen in de browser</p>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
                API-sleutels, modelnamen en het Pi-adres staan alleen in de server-omgeving. Deze pagina toont nooit een sleutel of volledige interne URL.
              </p>
            </div>
            {health ? (
              <p className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
                laatst gecontroleerd {formatDateTime(health.at)}
              </p>
            ) : null}
          </Panel>
        </section>
      </div>
    </div>
  );
}
