import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ENDPOINT_GROUPS,
  ENDPOINTS,
  EVENTS,
  STATUS_CODES,
  buildExamples,
  endpointKind,
} from "../src/lib/developerDocs";

const repoDir = fileURLToPath(new URL("../../../", import.meta.url));

function readRepoFile(relative: string): string {
  return readFileSync(`${repoDir}${relative}`, "utf8");
}

function extractServerRoutes(): Array<{ method: string; path: string }> {
  const sources = [
    "apps/server/src/api/app.ts",
    "apps/server/src/api/v21Routes.ts",
    "apps/server/src/api/drawingRoutes.ts",
    "apps/server/src/api/bankRoutes.ts",
    "apps/server/src/api/learningRoutes.ts",
  ].map(readRepoFile);
  const routes: Array<{ method: string; path: string }> = [];
  const routePattern = /app\.(get|post|patch|put|delete)\(\s*"([^"]+)"/g;
  for (const source of sources) {
    let match: RegExpExecArray | null;
    while ((match = routePattern.exec(source)) !== null) {
      routes.push({ method: match[1].toUpperCase(), path: match[2] });
    }
  }
  return routes.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

function extractRealtimeEventTypes(): string[] {
  const typesSource = readRepoFile("packages/shared/src/types.ts");
  const block = /export type RealtimeEventType =([\s\S]*?);/.exec(typesSource);
  if (!block) throw new Error("RealtimeEventType not found in shared types");
  const names = [...block[1].matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  return [...new Set(names)].sort();
}

describe("developer docs truth", () => {
  it("documents every real server route and no invented route", () => {
    const real = extractServerRoutes().map((route) => `${route.method} ${route.path}`);
    const documented = ENDPOINTS.filter(
      (endpoint) =>
        endpoint.method === "GET" || endpoint.method === "POST" || endpoint.method === "DELETE" || endpoint.method === "SSE",
    ).map((endpoint) => `${endpoint.method === "SSE" ? "GET" : endpoint.method} ${endpoint.path}`);

    expect(documented.length).toBeGreaterThanOrEqual(30);
    expect([...documented].sort()).toEqual(real);
    expect(new Set(documented).size).toBe(documented.length);
  });

  it("covers the realtime transports and marks worker-only routes", () => {
    const live = ENDPOINTS.filter((endpoint) => endpointKind(endpoint.method) === "live");
    expect(live.map((endpoint) => `${endpoint.method} ${endpoint.path}`).sort()).toEqual([
      "SSE /api/v1/stream",
      "WS /ws/world",
    ]);

    const worker = ENDPOINTS.filter((endpoint) => endpoint.auth === "worker").map(
      (endpoint) => `${endpoint.method} ${endpoint.path}`,
    );
    expect(worker.sort()).toEqual([
      "DELETE /api/v1/letter-board/letters",
      "GET /api/v1/trellis/jobs",
      "GET /api/v1/trellis/jobs/next",
      "POST /api/v1/bank/deposit",
      "POST /api/v1/bank/goal",
      "POST /api/v1/bank/order",
      "POST /api/v1/bank/withdraw",
      "POST /api/v1/economy/buy",
      "POST /api/v1/economy/sell",
      "POST /api/v1/trellis/jobs/:id/complete",
    ]);
  });

  it("lists exactly the events from RealtimeEventType", () => {
    expect([...EVENTS].sort()).toEqual(extractRealtimeEventTypes());
  });

  it("assigns every endpoint to a known group and gives every group content", () => {
    const groupIds = new Set(ENDPOINT_GROUPS.map((group) => group.id));
    for (const endpoint of ENDPOINTS) {
      expect(groupIds.has(endpoint.group)).toBe(true);
      expect(endpoint.summary.trim().length).toBeGreaterThan(3);
      expect(endpoint.detail.trim().length).toBeGreaterThan(10);
    }
    for (const group of ENDPOINT_GROUPS) {
      expect(ENDPOINTS.some((endpoint) => endpoint.group === group.id)).toBe(true);
    }
  });

  it("builds examples only against routes the server really has", () => {
    const routes = new Set(extractServerRoutes().map((route) => `${route.method} ${route.path}`));
    const examples = buildExamples("https://alder.tovie.it.com");
    expect(examples.length).toBeGreaterThanOrEqual(6);
    for (const example of examples) {
      expect(example.code).toContain("https://alder.tovie.it.com/api/v1/");
      expect(example.note.length).toBeGreaterThan(10);
    }
    const referenced = examples.flatMap((example) => {
      const method = example.code.includes("-X POST") ? "POST" : "GET";
      const matches = [...example.code.matchAll(/\/api\/v1\/([a-z0-9/:_-]+)/g)];
      return matches.map((match) => `${method} /api/v1/${match[1]}`);
    });
    for (const call of referenced) {
      const normalised = call
        .replace("/api/v1/bounties/1/submit", "/api/v1/bounties/:id/submit")
        .replace("/api/v1/admin/wants/2", "/api/v1/admin/wants/:id");
      expect(routes.has(normalised)).toBe(true);
    }
  });

  it("keeps status codes unique and covers the error paths", () => {
    const codes = STATUS_CODES.map((item) => item.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of ["400", "401", "404", "409", "429"]) {
      expect(codes.some((item) => item.split(/[,\s]+/).includes(code))).toBe(true);
    }
  });
});
