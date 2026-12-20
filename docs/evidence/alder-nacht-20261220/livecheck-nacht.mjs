// Live controle nachtronde Alder (golf 1 + 2). Gebruikt alleen fetch.
const BASE = "https://alder.tovie.it.com";
const results = [];
const ok = (name, pass, detail = "") => {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const get = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { redirect: "manual", ...opts });
  let body = null;
  const text = await res.text();
  try { body = JSON.parse(text); } catch { body = text; }
  return { res, body, text };
};

for (const p of ["/developers", "/map", "/admin", "/wants", "/bounties", "/"]) {
  const r = await get(p);
  ok(`pagina ${p}`, r.res.status === 200, `status ${r.res.status}`);
}

{
  const { res, body } = await get("/api/v1/health");
  ok("health ok+ready", res.status === 200 && body?.ok === true && body?.ready === true, JSON.stringify(body));
}

const getPaths = [
  "/api/v1/now", "/api/v1/state", "/api/v1/feed?limit=5", "/api/v1/mind", "/api/v1/memories",
  "/api/v1/who", "/api/v1/facts", "/api/v1/artifacts", "/api/v1/learning", "/api/v1/brain/mri",
  "/api/v1/shrine/offerings", "/api/v1/help/actions", "/api/v1/maker/requests", "/api/v1/wants",
  "/api/v1/bounty-board", "/api/v1/bounties", "/api/v1/world/layout", "/api/v1/world/space",
  "/api/v1/inventory", "/api/v1/crafting", "/api/v1/economy", "/api/v1/stream?once=1"
];
for (const p of getPaths) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(BASE + p, { signal: ctrl.signal });
    ok(`GET ${p}`, res.status === 200, `status ${res.status}`);
    if (p === "/api/v1/stream?once=1") { await res.body?.cancel?.(); }
  } catch (e) {
    ok(`GET ${p}`, false, String(e));
  } finally { clearTimeout(t); }
}

for (const p of ["/api/v1/shrine/offerings", "/api/v1/help/actions", "/api/v1/admin/wants/1", "/api/v1/bounties/1/submit", "/api/v1/vending/gift"]) {
  const { res } = await get(p, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  ok(`POST ${p} validatie 4xx`, res.status >= 400 && res.status < 500, `status ${res.status}`);
}
for (const p of ["/api/v1/trellis/jobs", "/api/v1/trellis/jobs/next"]) {
  const { res } = await get(p);
  ok(`GET ${p} zonder token 401`, res.status === 401, `status ${res.status}`);
}
for (const p of ["/api/v1/economy/sell", "/api/v1/economy/buy", "/api/v1/trellis/jobs/1/complete"]) {
  const { res } = await get(p, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  ok(`POST ${p} zonder token 401`, res.status === 401, `status ${res.status}`);
}

// Manifest: elk asset in de web-manifest moet HTTP 200 geven.
{
  const { res, body: layout } = await get("/api/v1/world/layout");
  ok("/api/v1/world/layout 200", res.status === 200 && !!layout, "");
  const { readFileSync } = await import("node:fs");
  const manifest = JSON.parse(readFileSync("C:/Users/TovieIT/Projects/alders-hollow/apps/web/public/assets/trellis/manifest.json", "utf8"));
  let n = 0;
  const bad = [];
  await Promise.all(manifest.assets.map(async (a) => {
    const r = await fetch(`${BASE}/assets/trellis/${a.file}`, { method: "HEAD" });
    if (r.status === 200) n++; else bad.push(`${a.file}:${r.status}`);
  }));
  ok("manifest GLB's HTTP 200", n === manifest.assets.length && manifest.assets.length > 0, `${n}/${manifest.assets.length} ${bad.join(",")}`);
  const alder = await fetch(`${BASE}/assets/alder/alder_rigged.glb`, { method: "HEAD" });
  ok("alder_rigged.glb 200", alder.status === 200, `status ${alder.status}`);
}

// Artefacten: oude vormen blijven leveren.
{
  const d = (await get("/api/v1/artifacts?kind=drawing&limit=1")).body;
  const m = (await get("/api/v1/artifacts?kind=music_patch&limit=1")).body;
  ok("/artifacts drawing 200 met items", Array.isArray(d?.items), `items ${d?.items?.length}`);
  ok("/artifacts music_patch 200 met items", Array.isArray(m?.items), `items ${m?.items?.length}`);
}

const failed = results.filter((r) => !r.pass);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} pass, ${failed.length} fail`);
if (failed.length) { console.log("FAILED:", failed.map((f) => f.name).join(" | ")); process.exitCode = 1; }
