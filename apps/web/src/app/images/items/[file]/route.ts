import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Alder's Hollow v2.1 — live item photo endpoint.
 *
 * Same reason as `/models/items/[file]`: the TRELLIS item-forge worker adds
 * `<slug>.webp` or `<slug>.png` to `apps/web/public/images/items` at runtime,
 * which `next start` only serves after a restart. Read it from disk directly.
 */
export const dynamic = "force-dynamic";

const SAFE_PHOTO = /^[a-z0-9_-]+\.(webp|png)$/i;

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!SAFE_PHOTO.test(file)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const bytes = await readFile(path.join(process.cwd(), "public", "images", "items", file));
    const type = file.toLowerCase().endsWith(".png") ? "image/png" : "image/webp";
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
