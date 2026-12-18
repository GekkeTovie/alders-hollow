import * as THREE from "three";
import type { ActiveEffect, InteriorRoomDef, InventoryItem } from "@alders-hollow/shared";
import {
  itemAssetRegistry,
  createItemPlaceholder,
  loadItemModel,
  fitItemModel,
  type GltfLoaderFactory,
  type ItemAssetRegistry,
} from "./ItemAssets";
import { effectFxPreset, createV21Material, createSymbolGeometry } from "./V21Palette";

/**
 * Alder's Hollow v2.1 — 3D display for inventory items and active potion auras.
 *
 * - `roost_shelf` items sit on the Roost bookshelf, `atelier_bench` items on the
 *   Atelier workbench (room-local coordinates) and `world_placed` items at their
 *   stored world position.
 * - A ready item GLB hot-swaps over the procedural placeholder as soon as the
 *   TRELLIS item forge delivers `item_asset_ready`.
 * - Active effects render a 3D aura around Alder with a colorblind-safe
 *   double encoding: palette color plus a distinct symbol and motion.
 */

export type ItemStorageSlot = "satchel" | "roost_shelf" | "atelier_bench" | "world_placed";

export interface DisplayItemInput {
  item_slug: string;
  storage_slot: ItemStorageSlot | string;
  quantity?: number;
  placed_pos?: { x: number; y: number; z: number } | null;
  item?: Partial<InventoryItem["item"]> | null;
}

export interface DisplayEffectInput {
  effect_key: string;
  label?: string;
  visual_fx?: string | null;
  expires_at?: string;
}

export interface ItemDisplayOptions {
  registry?: ItemAssetRegistry;
  /** Injectable GLTF loader factory for tests/offline use. */
  loaderFactory?: GltfLoaderFactory;
  /** Height in metres of a displayed handheld prop (Bible 5.3). */
  itemSize?: number;
}

export interface ItemDisplayRig {
  group: THREE.Group;
  shelfGroup: THREE.Group;
  benchGroup: THREE.Group;
  worldGroup: THREE.Group;
  handGroup: THREE.Group;
  setInventoryItems(items: DisplayItemInput[]): void;
  setActiveEffects(effects: DisplayEffectInput[]): void;
  setInteriorContext(buildingId: string | null, room?: InteriorRoomDef | null): void;
  setAlderPosition(position: { x: number; y: number; z: number }): void;
  refreshAsset(slug: string): void;
  getMeshFor(slug: string): THREE.Object3D | null;
  getPlacedCount(): number;
  getActiveEffectCount(): number;
  getAuraKeys(): string[];
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

interface PlacedEntry {
  slug: string;
  holder: THREE.Group;
  parent: THREE.Group;
  category: string;
  size: number;
  token: number;
  phase: number;
}

interface AuraEntry {
  key: string;
  preset: ReturnType<typeof effectFxPreset>;
  points: THREE.Points | null;
  marker: THREE.Mesh;
  phases: Float32Array;
  basePositions: Float32Array;
}

const SHELF_SLOTS: Array<{ x: number; y: number; z: number }> = [
  { x: 0.75, y: 1.18, z: -3.71 },
  { x: 1.05, y: 1.18, z: -3.71 },
  { x: 1.35, y: 1.18, z: -3.71 },
  { x: 1.65, y: 1.18, z: -3.71 },
  { x: 1.95, y: 1.18, z: -3.71 },
  { x: 0.75, y: 1.56, z: -3.71 },
  { x: 1.15, y: 1.56, z: -3.71 },
  { x: 1.55, y: 1.56, z: -3.71 },
];

const BENCH_FALLBACK = { x: 0, y: 1.0, z: -2.4 };
const ROOST_BUILDINGS = new Set(["roost"]);
const ATELIER_BUILDINGS = new Set(["atelier"]);

function propAnchor(room: InteriorRoomDef | null | undefined, ids: string[]): { x: number; y: number; z: number } | null {
  if (!room) return null;
  const prop = room.props.find((candidate) => ids.some((id) => candidate.id.toLowerCase().includes(id)));
  if (!prop) return null;
  const height = prop.collider?.height ?? 1.0;
  return { x: prop.position[0], y: prop.position[1] + height, z: prop.position[2] };
}

export function createItemDisplay(options: ItemDisplayOptions = {}): ItemDisplayRig {
  const registry = options.registry ?? itemAssetRegistry;
  const itemSize = Math.max(0.05, options.itemSize ?? 0.22);
  const group = new THREE.Group();
  group.name = "item-display";
  const shelfGroup = new THREE.Group();
  shelfGroup.name = "item-display:shelf";
  const benchGroup = new THREE.Group();
  benchGroup.name = "item-display:bench";
  const worldGroup = new THREE.Group();
  worldGroup.name = "item-display:world";
  const handGroup = new THREE.Group();
  handGroup.name = "item-display:hand";
  group.add(shelfGroup, benchGroup, worldGroup, handGroup);
  shelfGroup.visible = false;
  benchGroup.visible = false;

  let disposed = false;
  let tokenCounter = 0;
  let activeBuildingId: string | null = null;
  let activeRoom: InteriorRoomDef | null = null;
  let currentItems: DisplayItemInput[] = [];
  const placed = new Map<string, PlacedEntry>();
  const auras: AuraEntry[] = [];
  const auraGroup = new THREE.Group();
  auraGroup.name = "item-display:auras";
  group.add(auraGroup);
  const alderPosition = new THREE.Vector3();

  const geometryCache = new Map<string, THREE.BufferGeometry>();
  const materialCache = new Map<string, THREE.Material>();
  const sharedGeometry = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
    const existing = geometryCache.get(key);
    if (existing) return existing;
    const geometry = make();
    geometryCache.set(key, geometry);
    return geometry;
  };
  const sharedMaterial = (color: string, emissive = false): THREE.Material => {
    const key = `${color}|${emissive ? "e" : "m"}`;
    const existing = materialCache.get(key);
    if (existing) return existing;
    const material = createV21Material(color, {
      emissive: emissive ? color : undefined,
      emissiveIntensity: emissive ? 0.35 : undefined,
      roughness: 0.8,
    });
    materialCache.set(key, material);
    return material;
  };

  const disposeObject = (root: THREE.Object3D): void => {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && ![...geometryCache.values()].includes(mesh.geometry)) mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        if (![...materialCache.values()].includes(material)) material.dispose();
      }
    });
  };

  const createPlaceholderFor = (slug: string, category: string, size: number): THREE.Object3D => {
    const placeholder = createItemPlaceholder(slug, { category, size });
    placeholder.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const params = (mesh.geometry as THREE.BufferGeometry & { parameters?: unknown }).parameters;
      const key = `${mesh.geometry.type}:${JSON.stringify(params ?? {})}`;
      const cached = sharedGeometry(key, () => mesh.geometry);
      if (cached !== mesh.geometry) mesh.geometry.dispose();
      mesh.geometry = cached;
    });
    return placeholder;
  };

  const replaceHolderContent = (entry: PlacedEntry): void => {
    if (disposed) return;
    const token = ++entry.token;
    const state = registry.get(entry.slug);
    const asset = currentItems.find((item) => item.item_slug === entry.slug)?.item;
    const category = state?.category ?? (typeof asset?.category === "string" ? asset.category : entry.category);
    entry.category = category;
    const readyUrl =
      state?.asset_status === "ready" && state.model_glb_url
        ? state.model_glb_url
        : typeof asset?.asset_status === "string" && asset.asset_status === "ready" && typeof asset.model_glb_url === "string"
          ? asset.model_glb_url
          : null;
    for (const child of [...entry.holder.children]) {
      entry.holder.remove(child);
      disposeObject(child);
    }
    // Always add the placeholder immediately; the GLB swaps it when it arrives.
    const placeholder = createPlaceholderFor(entry.slug, category, entry.size);
    placeholder.name = `item-fallback:${entry.slug}`;
    entry.holder.add(placeholder);
    if (readyUrl) {
      void loadItemModel(readyUrl, options.loaderFactory).then((model) => {
        if (disposed || token !== entry.token || !model) return;
        fitItemModel(model, entry.size);
        for (const child of [...entry.holder.children]) {
          entry.holder.remove(child);
          disposeObject(child);
        }
        model.name = `item-model:${entry.slug}`;
        model.userData = { itemSlug: entry.slug, placeholder: false, category: entry.category };
        entry.holder.add(model);
      });
    }
  };

  const slotPosition = (
    slot: string,
    index: number,
    placedPos: DisplayItemInput["placed_pos"],
  ): { group: THREE.Group; x: number; y: number; z: number } | null => {
    if (slot === "roost_shelf") {
      const anchor = propAnchor(activeRoom, ["bookshelf", "shelf"]) ?? { x: 1.4, y: 1.0, z: -3.71 };
      const slotPos = SHELF_SLOTS[index % SHELF_SLOTS.length]!;
      const rowOffset = Math.floor(index / SHELF_SLOTS.length) * 0.38;
      const dx = anchor.x - 1.4;
      const dz = anchor.z + 0.3;
      return { group: shelfGroup, x: slotPos.x + dx, y: anchor.y + 0.12 + (slotPos.y - 1.0) + rowOffset, z: dz };
    }
    if (slot === "atelier_bench") {
      const anchor = propAnchor(activeRoom, ["workbench", "bench", "table"]) ?? BENCH_FALLBACK;
      // 10 columns x 3 rows = 30 visible spots, well above the old five-item cap.
      const benchCols = 10;
      const benchRows = 3;
      const col = index % benchCols;
      const row = Math.floor(index / benchCols) % benchRows;
      const layer = Math.floor(index / (benchCols * benchRows));
      return {
        group: benchGroup,
        x: anchor.x + (col - (benchCols - 1) / 2) * 0.24,
        y: anchor.y + 0.04 + layer * 0.06,
        z: anchor.z + 0.08 - row * 0.2,
      };
    }
    if (slot === "world_placed" && placedPos) {
      return { group: worldGroup, x: placedPos.x, y: placedPos.y ?? 0.12, z: placedPos.z };
    }
    return null;
  };

  const applyContextVisibility = (): void => {
    const building = activeBuildingId?.toLowerCase() ?? null;
    shelfGroup.visible = building !== null && ROOST_BUILDINGS.has(building);
    benchGroup.visible = building !== null && ATELIER_BUILDINGS.has(building);
    worldGroup.visible = building === null;
    handGroup.visible = building === null;
  };

  const rebuildInventoryHandForSlug = (slug: string): void => {
    const handItem = currentItems.find((item) => item.storage_slot === "satchel");
    if (!handItem || handItem.item_slug !== slug) return;
    const holder = handGroup.children[0];
    if (!holder) return;
    const state = registry.get(slug);
    if (state?.asset_status !== "ready" || !state.model_glb_url) return;
    const url = state.model_glb_url;
    void loadItemModel(url, options.loaderFactory).then((model) => {
      if (disposed || !model || holder.parent !== handGroup) return;
      fitItemModel(model, itemSize * 0.8);
      for (const child of [...holder.children]) {
        holder.remove(child);
        disposeObject(child);
      }
      holder.add(model);
    });
  };

  const rebuildInventory = (): void => {
    const token = ++tokenCounter;
    placed.clear();
    for (const parent of [shelfGroup, benchGroup, worldGroup, handGroup]) {
      for (const child of [...parent.children]) {
        parent.remove(child);
        disposeObject(child);
      }
    }
    const slotCounts = new Map<string, number>();
    for (const item of currentItems) {
      if (disposed || token !== tokenCounter) return;
      const slot = String(item.storage_slot);
      const state = registry.get(item.item_slug);
      const category =
        state?.category ?? (typeof item.item?.category === "string" ? item.item.category : "ingredient");
      const index = slotCounts.get(slot) ?? 0;
      slotCounts.set(slot, index + 1);
      const spot = slotPosition(slot, index, item.placed_pos);
      if (!spot) continue;
      const holder = new THREE.Group();
      holder.name = `item-display:${item.item_slug}`;
      holder.position.set(spot.x, spot.y, spot.z);
      spot.group.add(holder);
      const entry: PlacedEntry = {
        slug: item.item_slug,
        holder,
        parent: spot.group,
        category,
        size: slot === "world_placed" ? itemSize * 1.25 : itemSize * 0.85,
        token: 0,
        phase: (index + 1) * 0.7,
      };
      placed.set(item.item_slug, entry);
      replaceHolderContent(entry);
    }
    // First carried satchel item is shown in Alder's hand when outside.
    const handItem = currentItems.find((item) => item.storage_slot === "satchel");
    if (handItem) {
      const holder = new THREE.Group();
      holder.name = `item-display:hand:${handItem.item_slug}`;
      holder.position.set(0.34, 0.98, 0.28);
      holder.rotation.set(0.15, -0.5, 0.1);
      handGroup.add(holder);
      const category =
        registry.get(handItem.item_slug)?.category ??
        (typeof handItem.item?.category === "string" ? handItem.item.category : "ingredient");
      holder.add(createPlaceholderFor(handItem.item_slug, category, itemSize * 0.8));
      rebuildInventoryHandForSlug(handItem.item_slug);
    }
    applyContextVisibility();
  };

  const clearAuras = (): void => {
    for (const aura of auras) {
      if (aura.points) {
        auraGroup.remove(aura.points);
        aura.points.geometry.dispose();
        const mat = aura.points.material as THREE.Material | THREE.Material[];
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
      auraGroup.remove(aura.marker);
    }
    auras.length = 0;
  };

  const rebuildAuras = (effects: DisplayEffectInput[]): void => {
    clearAuras();
    effects.slice(0, 4).forEach((effect, effectIndex) => {
      const preset = effectFxPreset(effect.visual_fx);
      if (preset.count <= 0 || preset.symbol === "ring") return;
      const phases = new Float32Array(preset.count);
      const basePositions = new Float32Array(preset.count * 3);
      for (let i = 0; i < preset.count; i += 1) {
        const angle = (i / preset.count) * Math.PI * 2 + effectIndex * 0.6;
        const radius = 0.42 + ((i * 37) % 17) / 40;
        basePositions[i * 3] = Math.cos(angle) * radius;
        basePositions[i * 3 + 1] = 0.35 + ((i * 13) % 10) / 10;
        basePositions[i * 3 + 2] = Math.sin(angle) * radius;
        phases[i] = (i / preset.count) * Math.PI * 2 + effectIndex;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(basePositions.slice(), 3));
      const additive = !(preset.symbol === "cloud" && preset.pattern === "solid");
      const material = new THREE.PointsMaterial({
        color: new THREE.Color(preset.color),
        size: preset.size,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(geometry, material);
      points.name = `item-aura:${effect.effect_key}`;
      points.userData = { visualFx: effect.visual_fx ?? null, symbol: preset.symbol, pattern: preset.pattern, label: preset.label };
      auraGroup.add(points);
      // Secondary encoding: a distinct symbol badge above the particle cloud.
      const markerMaterial = sharedMaterial(preset.color, true);
      const marker = new THREE.Mesh(createSymbolGeometry(preset.symbol), markerMaterial);
      marker.scale.setScalar(0.11);
      const markerAngle = (effectIndex / Math.max(1, effects.length)) * Math.PI * 2;
      marker.position.set(Math.cos(markerAngle) * 0.55, 1.55 + effectIndex * 0.14, Math.sin(markerAngle) * 0.55);
      marker.name = `item-aura-symbol:${effect.effect_key}`;
      marker.userData = { symbol: preset.symbol, pattern: preset.pattern, visualFx: effect.visual_fx ?? null };
      auraGroup.add(marker);
      auras.push({ key: effect.effect_key, preset, points, marker, phases, basePositions });
    });
  };

  const unsubscribe = registry.subscribe((change) => {
    if (disposed) return;
    if (change.hot_swap || change.asset.asset_status === "ready") {
      const entry = placed.get(change.slug);
      if (entry) replaceHolderContent(entry);
      rebuildInventoryHandForSlug(change.slug);
    }
  });

  const setInventoryItems = (items: DisplayItemInput[]): void => {
    currentItems = items.filter(
      (item) => typeof item?.item_slug === "string" && typeof item?.storage_slot === "string",
    );
    rebuildInventory();
  };

  const setInteriorContext = (buildingId: string | null, room?: InteriorRoomDef | null): void => {
    activeBuildingId = buildingId;
    activeRoom = room ?? null;
    if (currentItems.some((item) => item.storage_slot === "roost_shelf" || item.storage_slot === "atelier_bench")) {
      rebuildInventory();
    } else {
      applyContextVisibility();
    }
  };

  const refreshAsset = (slug: string): void => {
    const entry = placed.get(slug);
    if (entry) replaceHolderContent(entry);
    rebuildInventoryHandForSlug(slug);
  };

  const update = (dt: number, elapsed: number): void => {
    for (const entry of placed.values()) {
      if (entry.holder.parent === worldGroup) {
        entry.holder.rotation.y += dt * 0.45;
      } else {
        entry.holder.rotation.y = Math.sin(elapsed * 0.6 + entry.phase) * 0.12;
      }
    }
    auraGroup.position.copy(alderPosition);
    for (const aura of auras) {
      const { points, phases, basePositions, preset } = aura;
      if (points) {
        const attr = points.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < phases.length; i += 1) {
          const phase = phases[i]!;
          const rise = ((elapsed * (0.35 + preset.rise) + phase) % 1) * (preset.symbol === "cloud" ? 0.9 : 1.5);
          const wobble = Math.sin(elapsed * 1.6 + phase) * 0.08;
          attr.setXYZ(
            i,
            (basePositions[i * 3] ?? 0) + wobble,
            (basePositions[i * 3 + 1] ?? 0.4) + rise,
            (basePositions[i * 3 + 2] ?? 0) + Math.cos(elapsed * 1.2 + phase) * 0.08,
          );
        }
        attr.needsUpdate = true;
        const material = points.material as THREE.PointsMaterial;
        material.opacity = 0.55 + 0.3 * Math.sin(elapsed * 2.2 + preset.count);
      }
      aura.marker.rotation.y += dt * 0.8;
    }
  };

  const dispose = (): void => {
    disposed = true;
    unsubscribe();
    for (const parent of [shelfGroup, benchGroup, worldGroup, handGroup]) {
      for (const child of [...parent.children]) {
        parent.remove(child);
        disposeObject(child);
      }
    }
    clearAuras();
    for (const geometry of geometryCache.values()) geometry.dispose();
    for (const material of materialCache.values()) material.dispose();
    geometryCache.clear();
    materialCache.clear();
    placed.clear();
    auraGroup.clear();
    group.clear();
  };

  return {
    group,
    shelfGroup,
    benchGroup,
    worldGroup,
    handGroup,
    setInventoryItems,
    setActiveEffects: rebuildAuras,
    setInteriorContext,
    setAlderPosition(position) {
      alderPosition.set(position.x, position.y, position.z);
      handGroup.position.set(position.x, position.y, position.z);
    },
    refreshAsset,
    getMeshFor(slug) {
      return placed.get(slug)?.holder ?? null;
    },
    getPlacedCount: () => placed.size,
    getActiveEffectCount: () => auras.length,
    getAuraKeys: () => auras.map((aura) => aura.key),
    update,
    dispose,
  };
}

/** Map an inventory item DTO to the minimal display input. */
export function toDisplayItem(item: InventoryItem): DisplayItemInput {
  return {
    item_slug: item.item_slug,
    storage_slot: item.storage_slot,
    quantity: item.quantity,
    placed_pos: item.placed_pos,
    item: item.item,
  };
}

export function toDisplayEffect(effect: ActiveEffect): DisplayEffectInput {
  return {
    effect_key: effect.effect_key,
    label: effect.label,
    visual_fx: effect.visual_fx,
    expires_at: effect.expires_at,
  };
}
