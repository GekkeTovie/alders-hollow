import { describe, expect, it } from "vitest";
import * as THREE from "three";
import townLayout from "../../server/config/town-layout.json";
import type { DoorwayPortal, ExteriorCollisionConfig, TownLayout } from "@alders-hollow/shared";
import { V21_PALETTE_HEXES, parseInteriorRoom } from "@alders-hollow/shared";
import {
  CAMERA_EYE_HEIGHT,
  WORLD_CAMERA_FOV,
  createColliderDebug,
  disposeColliderDebug,
} from "../src/scene";
import {
  EFFECT_FX_ENCODING,
  ITEM_CATEGORY_ENCODING,
  SCENE_PALETTE,
  categorySignal,
  effectFxPreset,
  hasFullV21Palette,
  synapseSignal,
} from "../src/scene/V21Palette";
import {
  ItemAssetRegistry,
  applyItemAssetReadyEvent,
  categoryEncodingTable,
  createItemPlaceholder,
  defaultItemAssetUrls,
  fitItemModel,
  itemAssetRegistry,
  loadItemModel,
  parseItemAssetReady,
  safeItemAssetUrl,
} from "../src/scene/ItemAssets";
import { createItemDisplay } from "../src/scene/ItemDisplay";
import { TownCameraController } from "../src/scene/CameraController";
import { V21_PORTALS, getV21Collision, v21PortalForBuilding, v21RoomForBuilding } from "../src/scene/roomsV21";
import { INTERIORS_BY_BUILDING, interiorColliders, interiorExitTrigger } from "../src/lib/interiorsConfig";
import townLayoutJson from "../../server/config/town-layout.json";
import collisionWorldJson from "../../server/config/collision-world.json";
import roostJson from "../../server/config/interiors/roost.json";
import atelierJson from "../../server/config/interiors/atelier.json";
import terminalJson from "../../server/config/interiors/terminal.json";
import archiveJson from "../../server/config/interiors/archive.json";
import watchtowerJson from "../../server/config/interiors/watchtower.json";
import soundCornerJson from "../../server/config/interiors/sound_corner.json";
import museumNewsstandJson from "../../server/config/interiors/museum_newsstand.json";
import smithyJson from "../../server/config/interiors/smithy.json";

const town = townLayout as unknown as TownLayout;
const collisionWorld = collisionWorldJson as unknown as ExteriorCollisionConfig;

describe("v2.1 kleurenblindveilig dubbelgecodeerd palet", () => {
  it("dekt alle verplichte palettekleuren en gebruikt ze in de scene", () => {
    expect(hasFullV21Palette()).toBe(true);
    const sceneHexes = Object.values(SCENE_PALETTE).map((value) => String(value).toUpperCase());
    for (const hex of V21_PALETTE_HEXES) expect(sceneHexes).toContain(hex.toUpperCase());
  });

  it("codeert elke itemcategorie met een eigen kleur én symbool", () => {
    const table = categoryEncodingTable();
    expect(table).toHaveLength(5);
    expect(new Set(table.map((row) => row.symbol)).size).toBe(5);
    expect(new Set(table.map((row) => row.pattern)).size).toBeGreaterThan(1);
    expect(Object.keys(ITEM_CATEGORY_ENCODING)).toEqual([
      "ingredient",
      "food_drink",
      "potion_concoction",
      "crafted_item",
      "trinket_gift",
    ]);
    expect(categorySignal("potion_concoction").symbol).toBe("flask");
    expect(categorySignal("onbekend").symbol).toBe("mote");
  });

  it("geeft elk effect en elke synapse-status een vorm/patroon naast kleur", () => {
    const motes = effectFxPreset("warm_amber_motes");
    const steam = effectFxPreset("sleepy_steam");
    const mist = effectFxPreset("hiccup_mist");
    expect(new Set([motes.symbol, steam.symbol, mist.symbol]).size).toBeGreaterThan(1);
    expect(new Set(Object.values(EFFECT_FX_ENCODING).map((preset) => preset.symbol)).size).toBeGreaterThan(2);
    expect(effectFxPreset("none").count).toBe(0);
    expect(synapseSignal("engine")).toMatchObject({ color: "#FFB84C", pattern: "solid", symbol: "gear" });
    expect(synapseSignal("ai")).toMatchObject({ color: "#38BDF8", pattern: "double", symbol: "star" });
    expect(synapseSignal("stopped")).toMatchObject({ color: "#A78BFA", pattern: "dashed", symbol: "ring" });
  });
});

describe("v2.1 item-assets, placeholders en hot-swap", () => {
  it("valideert paden en payloads strikt", () => {
    expect(safeItemAssetUrl("/models/items/moon_dew.glb", "model")).toBe("/models/items/moon_dew.glb");
    expect(safeItemAssetUrl("/models/items/../secret.glb", "model")).toBeNull();
    expect(safeItemAssetUrl("https://evil.example/a.glb", "model")).toBeNull();
    expect(safeItemAssetUrl("/assets/trellis/a.glb", "model")).toBeNull();
    expect(safeItemAssetUrl("/images/items/moon_dew.webp", "photo")).toBe("/images/items/moon_dew.webp");
    expect(safeItemAssetUrl("/images/items/moon_dew.png", "photo")).toBe("/images/items/moon_dew.png");
    expect(safeItemAssetUrl("/images/items/moon_dew.jpg", "photo")).toBeNull();

    expect(
      parseItemAssetReady({
        type: "item_asset_ready",
        data: {
          item_slug: "moon_dew_tonic",
          target_type: "item",
          model_glb_url: "/models/items/moon_dew_tonic.glb",
          photo_url: "/images/items/moon_dew_tonic.webp",
          asset_status: "ready",
        },
      }),
    ).toEqual({
      item_slug: "moon_dew_tonic",
      target_type: "item",
      model_glb_url: "/models/items/moon_dew_tonic.glb",
      photo_url: "/images/items/moon_dew_tonic.webp",
      asset_status: "ready",
    });
    expect(parseItemAssetReady({ item_slug: "Bad Slug!", asset_status: "ready" })).toBeNull();
    expect(parseItemAssetReady({ item_slug: "ok_slug", target_type: "building", asset_status: "ready" })).toBeNull();
    expect(parseItemAssetReady({ item_slug: "ok_slug", target_type: "item", asset_status: "weird" })).toBeNull();
    expect(parseItemAssetReady(null)).toBeNull();
  });

  it("registreert catalogus-items als placeholder en hot-swapt naar ready", () => {
    const registry = new ItemAssetRegistry();
    const seen: Array<{ slug: string; hot: boolean }> = [];
    const unsubscribe = registry.subscribe((change) => seen.push({ slug: change.slug, hot: change.hot_swap }));
    registry.registerCatalog([
      { slug: "moon_dew_tonic", name: "Moon-Dew Tonic", category: "potion_concoction", asset_status: "placeholder" },
      { slug: "visitor_pastry", category: "food_drink" },
    ]);
    expect(registry.get("moon_dew_tonic")).toMatchObject({
      slug: "moon_dew_tonic",
      name: "Moon-Dew Tonic",
      category: "potion_concoction",
      asset_status: "placeholder",
      model_glb_url: null,
    });
    expect(registry.get("visitor_pastry")?.name).toBe("Visitor Pastry");

    const change = registry.applyItemAssetReady({
      item_slug: "moon_dew_tonic",
      target_type: "item",
      model_glb_url: "/models/items/moon_dew_tonic.glb",
      photo_url: "/images/items/moon_dew_tonic.webp",
      asset_status: "ready",
    });
    expect(change).not.toBeNull();
    expect(change?.hot_swap).toBe(true);
    expect(registry.get("moon_dew_tonic")).toMatchObject({
      asset_status: "ready",
      model_glb_url: "/models/items/moon_dew_tonic.glb",
      photo_url: "/images/items/moon_dew_tonic.webp",
    });
    expect(seen).toEqual([{ slug: "moon_dew_tonic", hot: true }]);

    // Tweede keer dezelfde ready-melding is geen nieuwe hot-swap.
    expect(registry.applyItemAssetReady({ item_slug: "moon_dew_tonic", asset_status: "ready" })?.hot_swap).toBe(false);
    // Gevaarlijke URL valt terug op het canonieke itempad.
    const fallback = registry.applyItemAssetReady({
      item_slug: "visitor_pastry",
      asset_status: "ready",
      model_glb_url: "../evil.glb",
    });
    expect(fallback?.asset.model_glb_url).toBe(defaultItemAssetUrls("visitor_pastry").model_glb_url);
    expect(applyItemAssetReadyEvent({ item_slug: "visitor_pastry", asset_status: "ready" })?.slug).toBe("visitor_pastry");
    expect(itemAssetRegistry).toBeInstanceOf(ItemAssetRegistry);
    unsubscribe();
  });

  it("bouwt per categorie een herkenbare placeholder met symboolring", () => {
    const slugs = Object.keys(ITEM_CATEGORY_ENCODING);
    const symbols = new Set<string>();
    for (const category of slugs) {
      const group = createItemPlaceholder(`item_${category}`, { category, size: 0.24 });
      expect(group.children.length).toBe(2);
      symbols.add(String(group.userData.symbol));
      group.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.computeBoundingBox();
          const size = mesh.geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(mesh.scale);
          expect(Math.max(size.x, size.y, size.z)).toBeLessThanOrEqual(0.26);
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
      });
    }
    expect(symbols.size).toBe(slugs.length);
    const bare = createItemPlaceholder("mystery_thing", { size: 0.2 });
    expect(bare.userData.placeholder).toBe(true);
    bare.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
  });

  it("laadt GLB's alleen vanaf het items-pad en past ze op maat aan", async () => {
    let requestedUrl = "";
    const fakeFactory = async () => ({
      loadAsync: async (url: string) => {
        requestedUrl = url;
        return { scene: new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), new THREE.MeshBasicMaterial()) };
      },
    });
    const model = await loadItemModel("/models/items/test_item.glb", fakeFactory);
    expect(model).not.toBeNull();
    expect(requestedUrl).toBe("/models/items/test_item.glb");
    fitItemModel(model!, 0.22);
    model!.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(model!).getSize(new THREE.Vector3());
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(0.22, 5);
    expect(await loadItemModel("/assets/trellis/a.glb", fakeFactory)).toBeNull();
    expect(await loadItemModel("/models/items/folder.png", fakeFactory)).toBeNull();
  });
});

describe("v2.1 itemweergave in de scene", () => {
  it("plaatst items op shelf, bench, wereld en in de hand en wisselt context", () => {
    const registry = new ItemAssetRegistry();
    const display = createItemDisplay({ registry, loaderFactory: async () => null });
    display.setInventoryItems([
      { item_slug: "glow_powder", storage_slot: "roost_shelf", item: { category: "ingredient" } },
      { item_slug: "brass_button", storage_slot: "roost_shelf", item: { category: "trinket_gift" } },
      { item_slug: "ink_bottle", storage_slot: "atelier_bench", item: { category: "crafted_item" } },
      { item_slug: "old_ticket", storage_slot: "world_placed", placed_pos: { x: 4, y: 0.12, z: -2 }, item: { category: "trinket_gift" } },
      { item_slug: "moon_dew_tonic", storage_slot: "satchel", item: { category: "potion_concoction" } },
    ]);
    expect(display.getPlacedCount()).toBe(4);
    expect(display.shelfGroup.children.length).toBe(2);
    expect(display.benchGroup.children.length).toBe(1);
    expect(display.worldGroup.children.length).toBe(1);
    expect(display.handGroup.children.length).toBe(1);
    expect(display.worldGroup.children[0]!.position.toArray()).toEqual([4, 0.12, -2]);
    expect(display.shelfGroup.visible).toBe(false);

    display.setInteriorContext("roost", parseInteriorRoom(roostJson));
    expect(display.shelfGroup.visible).toBe(true);
    expect(display.benchGroup.visible).toBe(false);
    expect(display.worldGroup.visible).toBe(false);
    expect(display.handGroup.visible).toBe(false);
    display.setInteriorContext("atelier", parseInteriorRoom(atelierJson));
    expect(display.benchGroup.visible).toBe(true);
    expect(display.shelfGroup.visible).toBe(false);
    display.setInteriorContext(null, null);
    expect(display.worldGroup.visible).toBe(true);
    expect(display.handGroup.visible).toBe(true);
    display.dispose();
  });

  it("hot-swapt een placeholder voor het echte GLB bij item_asset_ready", async () => {
    const registry = new ItemAssetRegistry();
    registry.registerCatalog([
      { slug: "moon_dew_tonic", name: "Moon-Dew Tonic", category: "potion_concoction", asset_status: "placeholder" },
    ]);
    const display = createItemDisplay({
      registry,
      loaderFactory: async () => ({
        loadAsync: async () => ({ scene: new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial()) }),
      }),
    });
    display.setInventoryItems([
      { item_slug: "moon_dew_tonic", storage_slot: "roost_shelf", item: { category: "potion_concoction" } },
    ]);
    let holder = display.getMeshFor("moon_dew_tonic")!;
    expect(holder.children.some((child) => child.name.startsWith("item-fallback"))).toBe(true);

    registry.applyItemAssetReady({
      item_slug: "moon_dew_tonic",
      target_type: "item",
      model_glb_url: "/models/items/moon_dew_tonic.glb",
      photo_url: "/images/items/moon_dew_tonic.webp",
      asset_status: "ready",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    holder = display.getMeshFor("moon_dew_tonic")!;
    const model = holder.children.find((child) => child.name === "item-model:moon_dew_tonic");
    expect(model).toBeDefined();
    expect(model!.userData.placeholder).toBe(false);
    display.update(0.016, 1.2);
    display.dispose();
  });

  it("rendert actieve effect-aura's rond Alder en ruimt ze op", () => {
    const registry = new ItemAssetRegistry();
    const display = createItemDisplay({ registry, loaderFactory: async () => null });
    display.setAlderPosition({ x: 3, y: 0, z: -4 });
    display.setActiveEffects([
      { effect_key: "warm", visual_fx: "warm_amber_motes" },
      { effect_key: "soot", visual_fx: "soot_cloud" },
      { effect_key: "none", visual_fx: "none" },
    ]);
    expect(display.getActiveEffectCount()).toBe(2);
    expect(display.getAuraKeys()).toEqual(["warm", "soot"]);
    display.update(0.016, 0.8);
    const symbols = new Set<string>();
    display.group.traverse((child) => {
      if (typeof child.userData?.symbol === "string" && child.name.startsWith("item-aura-symbol")) {
        symbols.add(child.userData.symbol);
      }
    });
    expect(symbols.size).toBe(2);
    display.setActiveEffects([]);
    expect(display.getActiveEffectCount()).toBe(0);
    display.dispose();
  });
});

describe("v2.1 scene-collision, portalen en camera", () => {
  it("bouwt de v2.1 collision met portalen, nav-graaf en canonieke kamers", () => {
    const bundle = getV21Collision();
    expect(bundle.portals).toHaveLength(9);
    expect(Object.keys(bundle.interior_rooms).sort()).toEqual(
      [
        "atelier",
        "museum_newsstand",
        "pendulum_chamber",
        "roost",
        "ruins_archive",
        "smithy",
        "sound_corner",
        "terminal_cafe",
        "bank",
      ].sort(),
    );
    expect(bundle.nav_nodes.length).toBeGreaterThan(40);
    expect(v21PortalForBuilding("terminal")?.room_id).toBe("terminal_cafe");
    expect(v21RoomForBuilding("archive")?.building_id).toBe("archive");
    expect(bundle.exterior.length).toBeGreaterThan(10);
  });

  it("tekent colliders, triggers, portalen en de nav-graaf in ?debugColliders=1", () => {
    const bundle = getV21Collision();
    const extras = {
      portals: V21_PORTALS,
      portalSide: "exterior" as const,
      navNodes: bundle.nav_nodes,
      navEdges: bundle.nav_edges,
    };
    const debug = createColliderDebug(bundle.exterior, bundle.exterior_triggers, extras);
    const plain = createColliderDebug(bundle.exterior, bundle.exterior_triggers);
    expect(debug.children.length).toBeGreaterThan(plain.children.length + bundle.nav_nodes.length);
    const portalMarkers = debug.children.filter((child) => child.userData?.portalId);
    expect(portalMarkers.length).toBe(V21_PORTALS.length * 2);
    const navMarkers = debug.children.filter((child) => child.userData?.navNodeId);
    expect(navMarkers.length).toBe(bundle.nav_nodes.length);
    const navLines = debug.children.filter((child) => child.userData?.navEdge);
    expect(navLines.length).toBeGreaterThan(bundle.nav_edges.length);
    expect(navMarkers.some((marker) => marker.userData.navNodeKind === "prop_interact")).toBe(true);
    expect(navMarkers.some((marker) => marker.userData.navNodeKind === "building_entrance")).toBe(true);
    disposeColliderDebug(debug);
    disposeColliderDebug(plain);
  });

  it("gebruikt hogere ooghoogte, wijdere FoV en portaaltransities in de camera", () => {
    expect(CAMERA_EYE_HEIGHT).toBeGreaterThan(1.72);
    expect(WORLD_CAMERA_FOV).toBeGreaterThan(46);

    const roomInfos: Record<string, {
      entry: { x: number; z: number };
      outside: { x: number; z: number };
      colliders: ReturnType<typeof interiorColliders>;
      exit: ReturnType<typeof interiorExitTrigger> | null;
    }> = {};
    for (const room of Object.values(INTERIORS_BY_BUILDING)) {
      roomInfos[room.building_id] = {
        entry: { x: room.entry_point.x, z: room.entry_point.z },
        outside: { x: room.outside_door.x, z: room.outside_door.z },
        colliders: interiorColliders(room.building_id),
        exit: interiorExitTrigger(room),
      };
    }
    const camera = new THREE.PerspectiveCamera(WORLD_CAMERA_FOV, 1, 0.1, 520);
    const changed: Array<string | null> = [];
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, {
      bounds: town.bounds,
      water: town.water,
      bridges: town.bridges,
      colliders: getV21Collision().exterior,
      doors: [],
      rooms: roomInfos,
      portals: V21_PORTALS,
      onInteriorChange: (buildingId) => {
        changed.push(buildingId);
      },
    });
    const roostPortal = V21_PORTALS.find((portal: DoorwayPortal) => portal.room_id === "roost")!;
    controller.placeFirst(new THREE.Vector3(0, 0, -27));
    controller.setFirstPosition(roostPortal.exterior.x, roostPortal.exterior.z);
    controller.update(0.016, new THREE.Vector3(0, 0, -27));
    expect(controller.getActiveInterior()).toBe("roost");
    expect(controller.getActivePortalId()).toBe(roostPortal.id);
    expect(changed).toEqual(["roost"]);
    expect(camera.position.y).toBeCloseTo(CAMERA_EYE_HEIGHT, 2);

    // Binnen naar de deur lopen leidt weer naar het externe portaalpunt.
    const portalInterior = roostPortal.interior;
    controller.setFirstPosition(portalInterior.x, portalInterior.z + 3);
    controller.update(0.016, new THREE.Vector3(0, 0, -27));
    controller.setFirstPosition(portalInterior.x, portalInterior.z);
    controller.update(0.016, new THREE.Vector3(0, 0, -27));
    expect(controller.getActiveInterior()).toBeNull();
    const pos = controller.getFirstPosition();
    expect(pos.x).toBeCloseTo(roostPortal.exterior.x, 4);
    expect(pos.z).toBeCloseTo(roostPortal.exterior.z, 4);
    expect(changed).toEqual(["roost", null]);
    controller.dispose();
  });

  it("laat de camera lage vloer- en steencolliders negeren maar muren blokkeren", () => {
    const camera = new THREE.PerspectiveCamera(WORLD_CAMERA_FOV, 1, 0.1, 520);
    const controller = new TownCameraController(camera, {} as HTMLCanvasElement, {
      bounds: town.bounds,
      water: town.water,
      bridges: town.bridges,
      colliders: [
        { id: "rug", type: "box", x: 0, z: -30, halfW: 2, halfD: 2, height: 0.04, tag: "rug", walkable: true },
        { id: "floor", type: "box", x: 0, z: -30, halfW: 4, halfD: 4, height: 0.12, tag: "floor" },
        { id: "step", type: "box", x: 2.5, z: -30, halfW: 0.5, halfD: 0.5, height: 0.16, tag: "rock" },
        { id: "wall", type: "box", x: 0, z: -35, halfW: 4, halfD: 0.35, height: 2.6, tag: "wall" },
      ],
    });
    controller.placeFirst(new THREE.Vector3(0, 0, -30));
    controller.setFirstPosition(0, -30);
    controller.setJoystick(1, 0);
    for (let i = 0; i < 30; i += 1) controller.update(0.05, new THREE.Vector3(0, 0, -30));
    // Door de lage steen naar x ~ 6 gelopen (blokkeert niet), niet door de muur.
    expect(controller.getFirstPosition().x).toBeGreaterThan(3);
    controller.setFirstPosition(0, -33.5);
    controller.setJoystick(0, -1);
    for (let i = 0; i < 30; i += 1) controller.update(0.05, new THREE.Vector3(0, 0, -30));
    // De muur op z=-35 (met halve dikte 0.35 + radius 0.34) stopt de speler.
    expect(controller.getFirstPosition().z).toBeGreaterThan(-34.4);
    controller.dispose();
  });

  it("houdt v21 scene-collision gelijk aan de gedeelde config", () => {
    const bundle = getV21Collision();
    expect(bundle.exterior.length).toBeGreaterThan(20);
    expect(collisionWorld.buildings.roost?.door?.width).toBe(1.7);
    expect(V21_PORTALS.find((portal) => portal.room_id === "terminal_cafe")?.door.width).toBeCloseTo(1.8, 5);
    // Alle zeven interieurconfigs mappen op de canonieke kamers.
    const rooms = [
      roostJson,
      atelierJson,
      terminalJson,
      archiveJson,
      watchtowerJson,
      soundCornerJson,
      museumNewsstandJson,
      smithyJson,
    ].map(parseInteriorRoom);
    expect(rooms.every((room) => room.has_interior)).toBe(true);
    expect(townLayoutJson.locations.length).toBe(17);
  });
});
