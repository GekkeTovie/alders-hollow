import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Alder's Hollow v2.1 — live item GLB endpoint.
 *
 * The TRELLIS item-forge worker writes `/models/items/<slug>.glb` into
 * `apps/web/public` while `next start` is already running, but Next caches the
 * public file list at startup, so new files return 404 until a restart. This
 * route reads the file from disk on every request so `item_asset_ready` can
 * hot-swap a placeholder without reloading or restarting the web service.
 */
export const dynamic = "force-dynamic";

const SAFE_GLB = /^[a-z0-9_-]+\.glb$/i;

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!SAFE_GLB.test(file)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const bytes = await readFile(path.join(process.cwd(), "public", "models", "items", file));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "model/gltf-binary",
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
