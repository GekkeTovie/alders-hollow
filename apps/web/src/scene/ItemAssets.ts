import * as THREE from "three";
import type { ItemAssetReadyData, ItemCatalogEntry } from "@alders-hollow/shared";
import { ItemSlugSchema } from "@alders-hollow/shared";
import { createV21Material, createSymbolGeometry, categorySignal, ITEM_CATEGORY_ENCODING } from "./V21Palette";

/**
 * Alder's Hollow v2.1 — item asset registry with procedural placeholders and
 * live hot-swap. The TRELLIS item forge worker uploads `<slug>.glb` and
 * `<slug>.webp/.png`; the server broadcasts `item_asset_ready` and the scene
 * swaps the placeholder for the real model without a reload.
 */

export interface ItemAssetState {
  slug: string;
  name: string;
  category: string;
  model_glb_url: string | null;
  photo_url: string | null;
  asset_status: ItemAssetReadyData["asset_status"];
}

export interface ItemAssetChange {
  slug: string;
  asset: ItemAssetState;
  /** True when the real GLB/photo became available and a swap is needed. */
  hot_swap: boolean;
}

export type ItemAssetListener = (change: ItemAssetChange) => void;

const MODEL_PREFIX = "/models/items/";
const PHOTO_PREFIX = "/images/items/";

/** Accept only relative asset paths under the v2.1 item output folders. */
export function safeItemAssetUrl(value: unknown, kind: "model" | "photo"): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("..") || /^[a-z]+:/i.test(trimmed)) return null;
  const prefix = kind === "model" ? MODEL_PREFIX : PHOTO_PREFIX;
  if (!trimmed.startsWith(prefix)) return null;
  const rest = trimmed.slice(prefix.length);
  if (rest.length === 0) return null;
  if (kind === "model") return /\.glb$/i.test(rest) ? trimmed : null;
  return /\.(webp|png)$/i.test(rest) ? trimmed : null;
}

export function defaultItemAssetUrls(slug: string): { model_glb_url: string; photo_url: string } {
  return {
    model_glb_url: `${MODEL_PREFIX}${slug}.glb`,
    photo_url: `${PHOTO_PREFIX}${slug}.webp`,
  };
}

/** Normalize an unknown `item_asset_ready` WS payload. */
export function parseItemAssetReady(raw: unknown): ItemAssetReadyData | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const data = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : record;
  if (typeof data.item_slug !== "string" || !ItemSlugSchema.safeParse(data.item_slug).success) return null;
  const targetType = typeof data.target_type === "string" ? data.target_type : "item";
  if (targetType !== "item") return null;
  const status = typeof data.asset_status === "string" ? data.asset_status : "ready";
  if (!["placeholder", "queued", "processing", "ready", "failed"].includes(status)) return null;
  return {
    item_slug: data.item_slug,
    target_type: "item",
    model_glb_url: safeItemAssetUrl(data.model_glb_url, "model"),
    photo_url: safeItemAssetUrl(data.photo_url, "photo"),
    asset_status: status as ItemAssetReadyData["asset_status"],
  };
}

export class ItemAssetRegistry {
  private readonly assets = new Map<string, ItemAssetState>();
  private readonly listeners = new Set<ItemAssetListener>();

  get(slug: string): ItemAssetState | null {
    return this.assets.get(slug) ?? null;
  }

  list(): ItemAssetState[] {
    return [...this.assets.values()];
  }

  subscribe(listener: ItemAssetListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Register catalog entries (from /api/v1/inventory) without notifying hot-swap. */
  registerCatalog(entries: Array<Partial<ItemCatalogEntry> & { slug: string }>): void {
    for (const entry of entries) {
      if (!ItemSlugSchema.safeParse(entry.slug).success) continue;
      const fallback = defaultItemAssetUrls(entry.slug);
      const category = typeof entry.category === "string" ? entry.category : "ingredient";
      const status = entry.asset_status ?? (entry.model_glb_url ? "ready" : "placeholder");
      this.assets.set(entry.slug, {
        slug: entry.slug,
        name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : humanizeSlug(entry.slug),
        category,
        model_glb_url: safeItemAssetUrl(entry.model_glb_url, "model") ?? (status === "ready" ? fallback.model_glb_url : null),
        photo_url: safeItemAssetUrl(entry.photo_url, "photo") ?? (status === "ready" ? fallback.photo_url : null),
        asset_status: status,
      });
    }
  }

  /** Apply an item_asset_ready broadcast (or equivalent SSE payload). */
  applyItemAssetReady(raw: unknown): ItemAssetChange | null {
    const data = parseItemAssetReady(raw);
    if (!data) return null;
    return this.applyReadyData(data);
  }

  applyReadyData(data: ItemAssetReadyData): ItemAssetChange {
    const previous = this.assets.get(data.item_slug);
    const fallback = defaultItemAssetUrls(data.item_slug);
    const ready = data.asset_status === "ready";
    const next: ItemAssetState = {
      slug: data.item_slug,
      name: previous?.name ?? humanizeSlug(data.item_slug),
      category: previous?.category ?? guessCategory(data.item_slug),
      model_glb_url: safeItemAssetUrl(data.model_glb_url, "model") ?? (ready ? fallback.model_glb_url : previous?.model_glb_url ?? null),
      photo_url: safeItemAssetUrl(data.photo_url, "photo") ?? (ready ? fallback.photo_url : previous?.photo_url ?? null),
      asset_status: data.asset_status,
    };
    const hotSwap = ready && (next.model_glb_url !== previous?.model_glb_url || previous?.asset_status !== "ready");
    this.assets.set(data.item_slug, next);
    const change: ItemAssetChange = { slug: data.item_slug, asset: next, hot_swap: hotSwap };
    for (const listener of this.listeners) listener(change);
    return change;
  }

  clear(): void {
    this.assets.clear();
  }
}

/** Shared singleton used by the scene and by the HUD hot-swap bridge. */
export const itemAssetRegistry = new ItemAssetRegistry();

/** Apply an `item_asset_ready` payload from any transport (WS, SSE or window event). */
export function applyItemAssetReadyEvent(raw: unknown): ItemAssetChange | null {
  return itemAssetRegistry.applyItemAssetReady(raw);
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function guessCategory(slug: string): string {
  if (slug.includes("potion") || slug.includes("tonic") || slug.includes("elixir")) return "potion_concoction";
  if (slug.includes("tea") || slug.includes("pastry") || slug.includes("sweet")) return "food_drink";
  if (slug.includes("trinket") || slug.includes("feather") || slug.includes("bead")) return "trinket_gift";
  if (slug.includes("crafted") || slug.includes("chime") || slug.includes("disk")) return "crafted_item";
  return "ingredient";
}

export interface PlaceholderOptions {
  category?: string | null;
  /** World size in metres of the largest dimension. */
  size?: number;
}

/** Stylized low-poly placeholder: category color plus category-shaped silhouette. */
export function createItemPlaceholder(slug: string, options: PlaceholderOptions = {}): THREE.Group {
  const group = new THREE.Group();
  group.name = `item-placeholder:${slug}`;
  const signal = categorySignal(options.category);
  const size = Math.max(0.05, options.size ?? 0.22);
  const material = createV21Material(signal.color, { emissive: signal.color, emissiveIntensity: 0.18, roughness: 0.8 });
  const geometry = createSymbolGeometry(signal.symbol);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const span = box ? Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) : 1;
  const scale = size / Math.max(0.001, span);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.setScalar(scale);
  if (box) mesh.position.y = -box.min.y * scale;
  mesh.name = `item-placeholder-mesh:${slug}`;
  group.add(mesh);
  // Secondary encoding ring: shape and pattern stay readable without color.
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(size * 0.42, size * 0.045, 6, 16),
    createV21Material(signal.color, { emissive: signal.color, emissiveIntensity: 0.25, roughness: 0.6, metalness: 0.3 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = size * 0.06;
  ring.name = `item-placeholder-ring:${slug}`;
  group.add(ring);
  group.userData = {
    itemSlug: slug,
    placeholder: true,
    category: signal.label,
    symbol: signal.symbol,
    pattern: signal.pattern,
  };
  return group;
}

export type GltfLoaderFactory = () => Promise<{
  loadAsync(url: string): Promise<{ scene: THREE.Object3D }>;
} | null>;

/** Loads a real item GLB from `/models/items/<slug>.glb`; resolves null on failure. */
export async function loadItemModel(url: string, loaderFactory?: GltfLoaderFactory): Promise<THREE.Object3D | null> {
  if (!safeItemAssetUrl(url, "model")) return null;
  try {
    const factory: GltfLoaderFactory =
      loaderFactory ??
      (async () => {
        const mod = (await import("three/examples/jsm/loaders/GLTFLoader.js")) as unknown as {
          GLTFLoader?: new () => { loadAsync(url: string): Promise<{ scene: THREE.Object3D }> };
        };
        return mod.GLTFLoader ? new mod.GLTFLoader() : null;
      });
    const loader = await factory();
    if (!loader) return null;
    const gltf = await loader.loadAsync(url);
    const model = gltf.scene;
    model.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = false;
        mesh.receiveShadow = true;
      }
    });
    return model;
  } catch {
    return null;
  }
}

/** Fit a loaded model to a target height while keeping its bottom on Y=0. */
export function fitItemModel(model: THREE.Object3D, height: number): void {
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > 1e-4) {
    const scale = height / maxDim;
    model.scale.multiplyScalar(scale);
    bounds.setFromObject(model);
  }
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= bounds.min.y;
}

/** All five v2.1 item categories have a distinct color AND a distinct symbol. */
export function categoryEncodingTable(): Array<{ category: string; color: string; symbol: string; pattern: string }> {
  return Object.entries(ITEM_CATEGORY_ENCODING).map(([category, signal]) => ({
    category,
    color: signal.color,
    symbol: signal.symbol,
    pattern: signal.pattern,
  }));
}
