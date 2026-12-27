import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");

const API_DOCS = [
  "README.md",
  "docs/API.md",
  "docs/HELP-EN-WERELD.md",
  "docs/DEPLOYMENT.md",
] as const;

interface RouteEntry {
  method: string;
  path: string;
}

function normalizePath(raw: string): string {
  const withoutQuery = raw.split("?")[0] ?? raw;
  return withoutQuery.replace(/<[^>]+>/g, ":id");
}

/** Parse the Fastify route table from the two API source files. */
function actualRoutes(): RouteEntry[] {
  const routes = new Map<string, RouteEntry>();
  const pattern = /app\.(get|post|put|patch|delete)\(\s*"(\/api\/v1\/[^"]+)"/g;
  for (const file of [
    "apps/server/src/api/app.ts",
    "apps/server/src/api/v21Routes.ts",
    "apps/server/src/api/drawingRoutes.ts",
    "apps/server/src/api/bankRoutes.ts",
    "apps/server/src/api/learningRoutes.ts",
  ]) {
    const source = read(file);
    for (const match of source.matchAll(pattern)) {
      const method = match[1]!.toUpperCase();
      const routePath = match[2]!;
      routes.set(`${method} ${routePath}`, { method, path: routePath });
    }
  }
  return [...routes.values()].sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

/** Parse the developer page ENDPOINTS table; SSE is documented on the GET /stream route. */
function documentedRoutes(page: string): RouteEntry[] {
  const pattern = /method:\s*"(GET|POST|PATCH|PUT|DELETE|WS|SSE)",\s*path:\s*"([^"]+)"/g;
  const routes: RouteEntry[] = [];
  for (const match of page.matchAll(pattern)) {
    const rawMethod = match[1]!;
    const method = rawMethod === "SSE" ? "GET" : rawMethod;
    routes.push({ method, path: normalizePath(match[2]!) });
  }
  return routes.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

function realtimeEventTypes(): string[] {
  const types = read("packages/shared/src/types.ts");
  const union = types.match(/export type RealtimeEventType =([\s\S]*?);/)?.[1] ?? "";
  return [...union.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]!);
}

function documentedApiTokens(apiDoc: string): string[] {
  const cleaned = apiDoc.replace(/<\/?code>/g, "");
  const pattern = /\/api\/v1\/[A-Za-z0-9_:/<>?=&.-]*/g;
  const tokens = new Set<string>();
  for (const match of cleaned.matchAll(pattern)) {
    const raw = (match[0] ?? "").replace(/[.,;)]+$/, "");
    if (!raw || raw.endsWith("*") || raw.endsWith("/")) continue;
    const pathOnly = normalizePath(raw.split("?")[0] ?? raw);
    if (pathOnly === "/api/v1" || pathOnly === "/api/v1/trellis") continue;
    tokens.add(pathOnly);
  }
  return [...tokens].sort();
}

interface TownConfig {
  locations: { id: string; actions?: unknown[] }[];
  global_actions?: unknown[];
  waypoints?: unknown[];
  zones?: unknown[];
  waypoint_graph?: Record<string, string[]>;
}

interface BuildingInteriorsConfig {
  buildings: Record<string, { props?: unknown[] }>;
}

function measureWorld() {
  const town = JSON.parse(read("apps/server/config/town-layout.json")) as TownConfig;
  const interiors = JSON.parse(read("apps/server/config/building-interiors.json")) as BuildingInteriorsConfig;
  const locations = town.locations.length;
  const locationActions = town.locations.reduce((sum, location) => sum + (location.actions?.length ?? 0), 0);
  const globalActions = town.global_actions?.length ?? 0;
  const waypoints = town.waypoints?.length ?? 0;
  const zones = town.zones?.length ?? 0;
  const nodes = locations + waypoints;
  const edges = new Set<string>();
  for (const [from, targets] of Object.entries(town.waypoint_graph ?? {})) {
    for (const to of targets ?? []) {
      edges.add([from, to].sort().join("|"));
    }
  }
  const buildings = Object.keys(interiors.buildings).length;
  const props = Object.values(interiors.buildings).reduce((sum, building) => sum + (building.props?.length ?? 0), 0);
  return { town, locations, locationActions, globalActions, waypoints, zones, nodes, edges: edges.size, buildings, props };
}

describe("API-documentatie en echte routes", () => {
  it("noemt elke echte route op de developers-pagina en andersom", () => {
    const actual = actualRoutes().map((route) => `${route.method} ${route.path}`);
    const page = read("apps/web/src/lib/developerDocs.ts");
    const documented = documentedRoutes(page);
    const pageApi = documented
      .filter((route) => route.path.startsWith("/api/v1"))
      .map((route) => `${route.method} ${route.path}`)
      .sort();
    expect(actual.length).toBeGreaterThanOrEqual(30);
    expect(new Set(pageApi)).toEqual(new Set(actual));
    expect(documented.filter((route) => route.path === "/ws/world")).toEqual([{ method: "WS", path: "/ws/world" }]);
  });

  it("noemt alleen bestaande API-paden in docs/API.md en dekt alle routes", () => {
    const actualPaths = new Set(actualRoutes().map((route) => route.path));
    const apiDoc = read("docs/API.md");
    const tokens = documentedApiTokens(apiDoc);
    const unknown = tokens.filter((token) => !actualPaths.has(token));
    expect(unknown, `onbekende paden in docs/API.md: ${unknown.join(", ")}`).toEqual([]);
    for (const routePath of actualPaths) {
      expect(apiDoc, `docs/API.md mist ${routePath}`).toContain(routePath);
    }
  });

  it("houdt de bounty-endpoint gelijk aan de echte POST-route", () => {
    const page = read("apps/web/src/lib/developerDocs.ts");
    expect(page).toContain("/api/v1/bounties/:id/submit");
    for (const file of ["apps/web/src/lib/developerDocs.ts", ...API_DOCS]) {
      expect(read(file), `${file} noemt nog /submissions`).not.toMatch(/bounties\/:id\/submissions/);
    }
    const routes = actualRoutes().map((route) => `${route.method} ${route.path}`);
    expect(routes).toContain("POST /api/v1/bounties/:id/submit");
  });

  it("houdt de eventlijst van de developers-pagina en docs/API.md gelijk aan de echte realtime-events", () => {
    const page = read("apps/web/src/lib/developerDocs.ts");
    const block = page.match(/const EVENTS = \[([\s\S]*?)\](?:\s*as const)?;/)?.[1] ?? "";
    const pageEvents = [...block.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]!).sort();
    const expected = [...new Set(realtimeEventTypes())].sort();
    expect(pageEvents).toEqual(expected);
    expect(pageEvents).not.toContain("help_completed");
    expect(pageEvents).not.toContain("pong");

    const apiDoc = read("docs/API.md");
    const realtimeStart = apiDoc.indexOf("## Realtime");
    const realtimeEnd = apiDoc.indexOf("## Curl-voorbeelden");
    expect(realtimeStart).toBeGreaterThan(-1);
    expect(realtimeEnd).toBeGreaterThan(realtimeStart);
    const realtimeSection = apiDoc.slice(realtimeStart, realtimeEnd);
    for (const event of expected) {
      expect(realtimeSection, `docs/API.md mist event ${event}`).toContain(`\`${event}\``);
    }
  });
});

describe("docs-tellingen komen overeen met de config", () => {
  it("meten de wereld exact uit town-layout.json en building-interiors.json", () => {
    const stats = measureWorld();
    expect(stats.locations).toBeGreaterThanOrEqual(17);
    expect(stats.locationActions).toBeGreaterThanOrEqual(109);
    const readme = read("README.md");
    const apiDoc = read("docs/API.md");
    const help = read("docs/HELP-EN-WERELD.md");
    const deployment = read("docs/DEPLOYMENT.md");

    expect(readme).toContain(`${stats.locations} locaties`);
    expect(readme).toContain(`${stats.waypoints} waypoints`);
    expect(readme).toContain(`${stats.nodes} knopen`);
    expect(readme).toContain(`${stats.edges} paden`);
    expect(readme).toContain(`${stats.locationActions} locatieacties`);
    expect(readme).toContain("negen interieurgebouwen");
    expect(readme).toContain(`${stats.props} props`);

    expect(apiDoc).toContain(`${stats.locations} locaties`);
    expect(apiDoc).toContain(`${stats.waypoints} waypoints`);
    expect(apiDoc).toContain(`${stats.nodes} knopen`);
    expect(apiDoc).toContain(`${stats.edges} paden`);
    expect(apiDoc).toContain("negen interieurgebouwen");
    expect(apiDoc).toContain(`${stats.props} props`);

    expect(help).toContain(`${stats.locations} locaties`);
    expect(help).toContain(`${stats.locationActions} locatieacties`);
    expect(help).toContain("negen gebouwen");
    expect(help).toContain(`${stats.props} props`);

    expect(deployment).toContain(`${stats.locations} locaties`);
    expect(deployment).toContain(`${stats.waypoints} waypoints`);
    expect(deployment).toContain(`${stats.nodes} knopen`);
    expect(deployment).toContain(`${stats.edges} paden`);
    expect(deployment).toContain(`${stats.props} props`);

    const zoneText = JSON.stringify(stats.town.zones ?? []);
    expect(zoneText).toContain("seventeen places");
  });

  it("bevat geen verouderde wereldclaims in README en docs", () => {
    const stale = [
      "14 locaties",
      "veertien locaties",
      "80 locatieacties",
      "tachtig locatieacties",
      "vijf interieurgebouwen",
      "30 interieur-GLB",
      "all fourteen places",
    ];
    for (const file of [...API_DOCS, "apps/server/config/town-layout.json"]) {
      const text = read(file);
      for (const phrase of stale) {
        expect(text, `${file} bevat nog "${phrase}"`).not.toContain(phrase);
      }
    }
  });

  it("documenteert /map en de publieke uitlegpagina /facts", () => {
    expect(read("apps/web/src/app/map/page.tsx")).toContain("MapAtlas");
    expect(read("apps/web/src/app/facts/page.tsx")).toContain("FactsView");
    expect(read("apps/web/src/app/facts/page.tsx")).not.toContain("redirect(");
    expect(read("README.md")).toContain("/map");
    expect(read("README.md")).toContain("How Alder works");
    expect(read("docs/HELP-EN-WERELD.md")).toContain("`/facts` is de publieke uitlegpagina");
    expect(read("docs/DEPLOYMENT.md")).toContain("`/map`");
    expect(read("docs/API.md")).toContain("`/facts` is de publieke uitlegpagina");
  });
});
