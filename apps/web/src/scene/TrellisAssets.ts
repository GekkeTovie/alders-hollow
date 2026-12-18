import type * as THREE from "three";
import type { TownLayout } from "@alders-hollow/shared";

/**
 * Runtime-loader voor de GLB-assets die de TRELLIS-sessie in
 * `apps/web/public/assets/trellis/` levert. Deze module schrijft daar nooit iets;
 * hij leest alleen het manifest en de GLB's. Ontbreekt het manifest (of is het
 * ongeldig), dan blijven de procedurele placeholders gewoon staan.
 */

export interface TrellisAssetEntry {
  id: string;
  file: string;
  url: string;
  location?: string;
  prop_style?: string;
  position?: { x: number; y: number; z: number };
  rotation_y?: number;
  scale?: number | { x: number; y: number; z: number };
  origin?: string;
  up?: string;
  preview?: string;
}

export interface TrellisLoadResult {
  available: boolean;
  loaded: number;
  failed: number;
}

const TRELLIS_BASE = "/assets/trellis/";

/** Veilige GLB-URL voor een TRELLIS-asset-id uit het manifest (bijv. "music_stand"). */
export function trellisAssetUrl(asset: string): string | null {
  if (!/^[a-z0-9_]+$/.test(asset)) return null;
  return `${TRELLIS_BASE}${asset}.glb`;
}

/** Laadt één TRELLIS-GLB voor een decorplek; geeft null bij een fout of buiten de browser. */
export async function loadTrellisModel(asset: string): Promise<THREE.Object3D | null> {
  const url = trellisAssetUrl(asset);
  if (!url || typeof window === "undefined") return null;
  try {
    const mod = (await import("three/examples/jsm/loaders/GLTFLoader.js")) as unknown as {
      GLTFLoader?: new () => { loadAsync(url: string): Promise<{ scene: THREE.Object3D }> };
    };
    if (!mod.GLTFLoader) return null;
    const gltf = await new mod.GLTFLoader().loadAsync(url);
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeRelativeFile(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!trimmed || trimmed.includes("..") || !/\.glb$/i.test(trimmed)) return null;
  return trimmed;
}

function safeScale(value: unknown): TrellisAssetEntry["scale"] {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (isRecord(value)) {
    const x = Number(value.x);
    const y = Number(value.y);
    const z = Number(value.z);
    if ([x, y, z].every((n) => Number.isFinite(n) && n > 0)) return { x, y, z };
  }
  return undefined;
}

/** Valideert een manifest en geeft alleen bruikbare GLB-entries terug. */
export function parseTrellisManifest(json: unknown): TrellisAssetEntry[] {
  const root = Array.isArray(json) ? { assets: json } : json;
  if (!isRecord(root) || !Array.isArray(root.assets)) return [];
  const entries: TrellisAssetEntry[] = [];
  const seenFiles = new Set<string>();
  for (const raw of root.assets) {
    if (!isRecord(raw)) continue;
    const file = safeRelativeFile(raw.file ?? raw.url);
    if (!file) continue;
    const idRaw = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : typeof raw.name === "string" ? raw.name.trim() : "";
    if (!idRaw) continue;
    if (seenFiles.has(file)) continue;
    seenFiles.add(file);
    const entry: TrellisAssetEntry = {
      id: idRaw.slice(0, 80),
      file,
      url: `${TRELLIS_BASE}${file}`,
    };
    if (typeof raw.location === "string" && raw.location.trim()) entry.location = raw.location.trim();
    if (typeof raw.prop_style === "string" && raw.prop_style.trim()) entry.prop_style = raw.prop_style.trim();
    if (isRecord(raw.position)) {
      const x = Number(raw.position.x);
      const y = Number(raw.position.y);
      const z = Number(raw.position.z);
      if ([x, y, z].every(Number.isFinite)) entry.position = { x, y, z };
    }
    if (typeof raw.rotation_y === "number" && Number.isFinite(raw.rotation_y)) entry.rotation_y = raw.rotation_y;
    const scale = safeScale(raw.scale);
    if (scale !== undefined) entry.scale = scale;
    if (typeof raw.origin === "string") entry.origin = raw.origin;
    if (typeof raw.up === "string") entry.up = raw.up;
    if (typeof raw.preview === "string" && !raw.preview.includes("..")) entry.preview = raw.preview;
    entries.push(entry);
  }
  return entries;
}

/** Zoekt de locatie waar een asset bij hoort (op location-id of prop_style). */
export function matchAssetLocation(town: TownLayout, entry: TrellisAssetEntry): string | null {
  if (entry.location && town.locations.some((loc) => loc.id === entry.location)) return entry.location;
  if (entry.prop_style) {
    const byStyle = town.locations.find((loc) => loc.prop_style === entry.prop_style);
    if (byStyle) return byStyle.id;
  }
  const byId = town.locations.find((loc) => loc.id === entry.id || loc.prop_style === entry.id);
  return byId ? byId.id : null;
}

type AssetCallback = (entry: TrellisAssetEntry, model: THREE.Object3D) => void;

/**
 * Laadt het TRELLIS-manifest en de GLB's. Faalt stil (geen console-fouten) als
 * het manifest of een los bestand ontbreekt; de placeholders blijven dan zichtbaar.
 */
export async function loadTrellisAssets(
  town: TownLayout,
  onAsset: AssetCallback,
  options: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<TrellisLoadResult> {
  const result: TrellisLoadResult = { available: false, loaded: 0, failed: 0 };
  if (typeof window === "undefined" && !options.fetchImpl) return result;
  const doFetch = options.fetchImpl ?? fetch;

  let entries: TrellisAssetEntry[];
  try {
    const response = await doFetch(`${TRELLIS_BASE}manifest.json`, { cache: "no-store", signal: options.signal });
    if (!response.ok) return result;
    entries = parseTrellisManifest(await response.json());
  } catch {
    return result;
  }
  if (entries.length === 0) return result;
  result.available = true;

  let GLTFLoaderCtor: (new () => { loadAsync(url: string): Promise<{ scene: THREE.Object3D }> }) | null = null;
  try {
    const mod = (await import("three/examples/jsm/loaders/GLTFLoader.js")) as unknown as {
      GLTFLoader?: new () => { loadAsync(url: string): Promise<{ scene: THREE.Object3D }> };
    };
    GLTFLoaderCtor = mod.GLTFLoader ?? null;
  } catch {
    GLTFLoaderCtor = null;
  }
  if (!GLTFLoaderCtor) {
    result.failed = entries.length;
    return result;
  }

  const loader = new GLTFLoaderCtor();
  for (const entry of entries) {
    if (options.signal?.aborted) break;
    const locationId = matchAssetLocation(town, entry);
    if (!locationId) continue;
    try {
      const gltf = await loader.loadAsync(entry.url);
      const model = gltf.scene;
      model.userData = { ...(model.userData ?? {}), trellisId: entry.id };
      if (entry.scale !== undefined) {
        if (typeof entry.scale === "number") model.scale.setScalar(entry.scale);
        else model.scale.set(entry.scale.x, entry.scale.y, entry.scale.z);
      }
      if (entry.position) model.position.set(entry.position.x, entry.position.y, entry.position.z);
      if (entry.rotation_y !== undefined) model.rotation.y = entry.rotation_y;
      model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        }
      });
      const remapped: TrellisAssetEntry = { ...entry, location: locationId };
      onAsset(remapped, model);
      result.loaded += 1;
    } catch {
      result.failed += 1;
    }
  }
  return result;
}
