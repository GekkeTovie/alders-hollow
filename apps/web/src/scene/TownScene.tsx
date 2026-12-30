"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type {
  CharacterCore,
  CompanionState,
  InteriorInteractionDef,
  InteriorPropDef,
  Needs,
  NeedsConfig,
  NowResponse,
  TownLayout,
} from "@alders-hollow/shared";
import {
  ALDER_TERRAIN_PROFILE,
  NEED_KEYS,
  TIK_TERRAIN_PROFILE,
  buildNeedMeta,
  sortedMissingNeeds,
  surfaceHeightAt,
} from "@alders-hollow/shared";
import townLayoutJson from "../../../server/config/town-layout.json";
import { applyBankOverlay } from "@/lib/townOverlay";
import characterCoreJson from "../../../server/config/character-core.json";
import needsConfigJson from "../../../server/config/needs.json";
import { createAlderMesh } from "./AlderMesh";
import { createTikMesh } from "./TikMesh";
import { createMicroNpcRig } from "./MicroNpcMesh";
import { TownCameraController, type CameraMode, type CameraRoomInfo } from "./CameraController";
import { createTownWorld } from "./TownWorld";
import { createInteriorRoom, type InteriorRig } from "./InteriorWorld";
import { createWallArtBoard, type WallArtBoard } from "./WallArtBoard";
import { parseWallArtResponse } from "@/lib/wallArt";
import { rippleFrame } from "@/lib/worldControls";
import { createColliderDebug, disposeColliderDebug } from "./ColliderDebug";
import { createWalkDebug, disposeWalkDebug } from "./WalkDebug";
import { setDitherQuality } from "./DitherMaterial";
import { ActorPositionBuffer } from "./ActorInterpolation";
import {
  COLLISION_WORLD,
  EXTERIOR_COLLIDERS,
  EXTERIOR_ENTRY_TRIGGERS,
  INTERIORS_BY_BUILDING,
  interiorColliders,
  interiorExitTrigger,
} from "../lib/interiorsConfig";
import { loadTrellisAssets, matchAssetLocation } from "./TrellisAssets";
import { computeSky } from "./WorldProps";
import { createGroundFog } from "./weather/GroundFog";
import type { QualityLevel } from "@/lib/quality";
import { createSkyDome } from "./weather/SkyDome";
import { createLightShafts } from "./weather/LightShafts";
import { createWeatherEffects } from "./weather/WeatherParticles";
import { createReflections } from "./weather/Reflections";
import { createPostFX } from "./weather/PostFX";
import { resolveWeatherVisual, type WeatherVisual } from "./weather/weatherVisual";
import { applyItemAssetReadyEvent, itemAssetRegistry } from "./ItemAssets";
import { createItemDisplay, type DisplayItemInput } from "./ItemDisplay";
import { V21_PORTALS, getV21Collision, roomDisplayName, v21PortalForBuilding, v21RoomForBuilding } from "./roomsV21";
import { createDoorMarkers } from "./DoorVisuals";
import { createMovablePropsRig, parseMovableProps } from "./MovableProps";
import { SCENE_PALETTE } from "./V21Palette";
import {
  ALDER_BUBBLE_HEIGHT,
  WORLD_CAMERA_FOV,
  clampBubblePosition,
  findNearbyLocation,
  projectWorldToOverlay,
} from "./worldMath";

export type { CameraMode };

export interface ViewerState {
  viewerX: number;
  viewerZ: number;
  viewerYaw: number;
  alderX: number;
  alderZ: number;
  mode: CameraMode;
  nearbyLocationId: string | null;
  hoveredLocationId?: string | null;
  interior?: { building_id: string; name_nl: string; prop_id: string | null } | null;
}

export interface FocusRequest {
  seq: number;
  target: "alder" | "orbit" | "location";
  locationId?: string;
}

export interface ContextMenuInfo {
  clientX: number;
  clientY: number;
  locationId: string | null;
  alder: boolean;
}

export interface TownSceneProps {
  now: NowResponse;
  /** Graphics quality: low turns shadows, bloom, reflections and some particles off. */
  quality?: QualityLevel;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  onSelectLocation: (locationId: string) => void;
  onReady?: () => void;
  /** Touch-joystick: x = rechts, y = vooruit (-1..1). */
  joystick?: { x: number; y: number } | null;
  /** Snel naar Alder, naar het overzicht of naar een locatie. */
  focusRequest?: FocusRequest | null;
  /** Geselecteerd object/locatie voor de highlight-ring. */
  selectedLocationId?: string | null;
  /** ~6 Hz stand van bezoeker/Alder voor mini-kaart en actie-knop. */
  onViewerState?: (state: ViewerState) => void;
  /** Rechtsklik in de wereld: contextmenu voor spelpanelen. */
  onContextMenu?: (info: ContextMenuInfo) => void;
  /** E op een interieur-prop: open de bezoekersactie voor die kamer. */
  onInteriorInteract?: (info: { buildingId: string; propId: string; propName: string; interactionLabel: string }) => void;
}

const TOWN = applyBankOverlay(townLayoutJson as unknown as TownLayout);
const CHARACTER = characterCoreJson as unknown as CharacterCore;
const NEEDS_CONFIG = needsConfigJson as unknown as NeedsConfig;
const PALETTE = TOWN.palette;

const FALLBACK_NEEDS: Needs = Object.fromEntries(
  NEED_KEYS.map((key) => [key, NEEDS_CONFIG.needs[key]?.initial ?? 0.5]),
) as Needs;

const FALLBACK_COMPANION: CompanionState = {
  id: CHARACTER.companion_npc?.id ?? "tik",
  name: CHARACTER.companion_npc?.name ?? "Tik",
  color: CHARACTER.companion_npc?.color ?? "#C88A3B",
  mode: "roaming",
  location: "roost",
  position: { x: 1.5, y: 0, z: -10.4 },
  target_location: null,
  flipped_since_minute: null,
};

const FALLBACK_NOW: NowResponse = {
  v: 1,
  at: "1970-01-01T18:00:00.000Z",
  doing: {
    action: null,
    label: "Pondering",
    location: TOWN.spawn_location,
    started_at: null,
    ends_at: null,
    progress: null,
    progress_percent: null,
  },
  thought: "Dusk settles over the Hollow.",
  speech: null,
  speech_expires_at: null,
  feeling: { mood: 0.2, energy: 0.7, words: "calm and awake" },
  needs: FALLBACK_NEEDS,
  need_meta: buildNeedMeta(FALLBACK_NEEDS, NEEDS_CONFIG),
  missing: sortedMissingNeeds(FALLBACK_NEEDS, NEEDS_CONFIG),
  help_actions: [],
  world: {
    day: 1,
    minute: 1080,
    clock: "18:00",
    phase: "active",
    weather: "schemer",
    sleeping: false,
    time_scale: 1,
  },
  position: { x: 0, y: 0, z: -12, location: "roost" },
  companion: FALLBACK_COMPANION,
  active_offering_count: 0,
};

function normalizeNow(now: NowResponse | null | undefined, fallbackCompanion: CompanionState): NowResponse {
  if (!now || !now.world || !now.position) return FALLBACK_NOW;
  return {
    ...FALLBACK_NOW,
    ...now,
    doing: { ...FALLBACK_NOW.doing, ...(now.doing ?? {}) },
    feeling: { ...FALLBACK_NOW.feeling, ...(now.feeling ?? {}) },
    needs: { ...FALLBACK_NOW.needs, ...(now.needs ?? {}) },
    need_meta: now.need_meta ?? FALLBACK_NOW.need_meta,
    missing: now.missing ?? FALLBACK_NOW.missing,
    help_actions: now.help_actions ?? [],
    speech_expires_at: now.speech_expires_at ?? null,
    world: { ...FALLBACK_NOW.world, ...now.world },
    position: { ...FALLBACK_NOW.position, ...now.position },
    companion: now.companion ?? fallbackCompanion,
  };
}

/** WebSocket URL for the scene's own lightweight live-event feed. */
function sceneWsUrl(): string {
  if (typeof window === "undefined") return "";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.hostname;
  const port = window.location.port;
  if ((host === "localhost" || host === "127.0.0.1") && port === "3000") {
    return `${protocol}//${host}:8787/ws/world`;
  }
  return `${protocol}//${window.location.host}/ws/world`;
}

/** HTTP API base derived from the WebSocket URL (same origin or local 8787). */
function sceneApiBase(): string {
  const ws = sceneWsUrl();
  if (!ws) return "";
  return ws.replace(/^ws/i, "http").replace(/\/ws\/world$/, "");
}

const BUBBLE_BASE_STYLE: React.CSSProperties = {
  maxWidth: "min(280px, calc(100vw - 24px))",
  padding: "7px 11px",
  borderRadius: 14,
  color: "#F6ECD7",
  fontSize: 13,
  lineHeight: 1.38,
  textAlign: "left",
  wordBreak: "break-word",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.42)",
};

const SPEECH_BUBBLE_STYLE: React.CSSProperties = {
  ...BUBBLE_BASE_STYLE,
  background: "rgba(22, 16, 8, 0.92)",
  border: "1px solid rgba(255, 184, 76, 0.68)",
  color: "#FFF3DC",
  fontWeight: 600,
  boxShadow: "0 8px 28px rgba(255, 184, 76, 0.16), 0 8px 24px rgba(0, 0, 0, 0.45)",
};

const BUBBLE_LABEL_STYLE: React.CSSProperties = {
  display: "block",
  marginBottom: 2,
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  fontSize: 9,
  fontWeight: 700,
  letterSpacing: "0.14em",
  textTransform: "uppercase",
  color: "rgba(232, 217, 184, 0.58)",
  fontStyle: "normal",
};

const SPEECH_LABEL_STYLE: React.CSSProperties = {
  ...BUBBLE_LABEL_STYLE,
  color: "rgba(255, 184, 76, 0.85)",
};

const BUBBLE_WRAP_STYLE: React.CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  zIndex: 30,
  display: "none",
  flexDirection: "column",
  alignItems: "center",
  gap: 6,
  pointerEvents: "none",
  willChange: "transform",
  maxWidth: "min(280px, calc(100vw - 24px))",
};

/**
 * Volledige 3D-scene van Alder's Hollow.
 * Krijgt de live snapshot via props en doet zelf geen API-calls.
 * Locaties komen rechtstreeks uit apps/server/config/town-layout.json.
 */
export default function TownScene({
  now,
  quality = "high",
  cameraMode,
  onCameraModeChange,
  onSelectLocation,
  onReady,
  joystick = null,
  focusRequest = null,
  selectedLocationId = null,
  onViewerState,
  onContextMenu,
  onInteriorInteract,
}: TownSceneProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<TownCameraController | null>(null);
  const nowRef = useRef<NowResponse>(now);
  const qualityRef = useRef<QualityLevel>(quality);
  const modeRef = useRef<CameraMode>(cameraMode);
  const joystickRef = useRef(joystick);
  const selectedRef = useRef<string | null>(selectedLocationId);
  const focusRequestRef = useRef<FocusRequest | null>(focusRequest);
  const callbacksRef = useRef({ onSelectLocation, onReady, onCameraModeChange, onViewerState, onContextMenu, onInteriorInteract });
  const bubbleWrapRef = useRef<HTMLDivElement | null>(null);
  const speechBoxRef = useRef<HTMLDivElement | null>(null);
  const speechTextRef = useRef<HTMLSpanElement | null>(null);
  const interiorHudRef = useRef<HTMLDivElement | null>(null);
  const interiorTitleRef = useRef<HTMLSpanElement | null>(null);
  const interiorHintRef = useRef<HTMLSpanElement | null>(null);
  const interiorSpeechRef = useRef<HTMLSpanElement | null>(null);
  const doorHudRef = useRef<HTMLDivElement | null>(null);
  const doorHintRef = useRef<HTMLSpanElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  nowRef.current = now;
  qualityRef.current = quality;
  modeRef.current = cameraMode;
  joystickRef.current = joystick;
  selectedRef.current = selectedLocationId;
  focusRequestRef.current = focusRequest;
  callbacksRef.current.onSelectLocation = onSelectLocation;
  callbacksRef.current.onReady = onReady;
  callbacksRef.current.onCameraModeChange = onCameraModeChange;
  callbacksRef.current.onViewerState = onViewerState;
  callbacksRef.current.onContextMenu = onContextMenu;
  callbacksRef.current.onInteriorInteract = onInteriorInteract;

  // Wisselen van camerastand zonder de scene opnieuw op te bouwen.
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    const snap = normalizeNow(nowRef.current, FALLBACK_COMPANION);
    controller.setMode(cameraMode, new THREE.Vector3(snap.position.x, snap.position.y, snap.position.z));
    const canvas = canvasRef.current;
    if (canvas && !controller.isDragging()) {
      canvas.style.cursor = cameraMode === "first" ? "crosshair" : "grab";
    }
  }, [cameraMode]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    setWebglError(null);
    let readySignalled = false;
    let disposed = false;
    const signalReady = (): void => {
      if (readySignalled) return;
      readySignalled = true;
      callbacksRef.current.onReady?.();
    };

    const mobile =
      window.matchMedia("(max-width: 768px)").matches ||
      (navigator.maxTouchPoints > 1 && window.innerWidth < 1024);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: !mobile,
        alpha: false,
        powerPreference: "high-performance",
        stencil: false,
      });
    } catch {
      setWebglError(
        "The 3D world could not start because WebGL is missing or disabled. The rest of Alder's Hollow keeps working.",
      );
      signalReady();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = qualityRef.current !== "low";
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(PALETTE.night_sky, 1);

    const scene = new THREE.Scene();
    const skyColor = new THREE.Color(PALETTE.night_sky);
    scene.background = skyColor;
    const fog = new THREE.FogExp2(PALETTE.night_sky, 0.006);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(WORLD_CAMERA_FOV, 1, 0.1, 520);
    const initialSnap = normalizeNow(nowRef.current, FALLBACK_COMPANION);
    // v2.1: slightly higher starting camera above the Hollow.
    camera.position.set(8.1, 9.2, -0.7);
    camera.lookAt(initialSnap.position.x, 1.7, initialSnap.position.z);

    const hemisphere = new THREE.HemisphereLight(0x94a9cc, 0x2e3440, 0.8);
    scene.add(hemisphere);
    const nightHemi = new THREE.Color("#8EA5CC");
    const dayHemi = new THREE.Color("#D6E4F2");

    const sunLight = new THREE.DirectionalLight(0xbfd4ff, 0.75);
    sunLight.position.set(-14, 24, 10);
    sunLight.castShadow = qualityRef.current !== "low";
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -25;
    sunLight.shadow.camera.right = 25;
    sunLight.shadow.camera.top = 25;
    sunLight.shadow.camera.bottom = -25;
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = 120;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.04;
    sunLight.shadow.intensity = 0.72;
    scene.add(sunLight);
    scene.add(sunLight.target);
    sunLight.target.position.set(0, 0, 1);

    const ambientLight = new THREE.AmbientLight(0x9fb2d0, 0.24);
    scene.add(ambientLight);
    // Zachte vul- en randverlichting die Alder volgt en alleen 's nachts aangaat,
    // zodat veren, hoed en kleding leesbaar blijven tegen de donkere scène.
    const alderFillLight = new THREE.PointLight(0xffdfb0, 0, 11, 2);
    alderFillLight.name = "alder-night-fill";
    const alderRimLight = new THREE.PointLight(0x9fc4ff, 0, 9, 2);
    alderRimLight.name = "alder-night-rim";
    scene.add(alderFillLight);
    scene.add(alderRimLight);
    const postfx = createPostFX(renderer, scene, camera, qualityRef.current);

    const world = createTownWorld(TOWN, PALETTE.dither_color_levels || 6);
    world.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (mat && !(mat as THREE.Material).transparent) mesh.castShadow = true;
    });
    scene.add(world.group);

    // GLB's van de TRELLIS-sessie (indien manifest aanwezig); anders blijven placeholders staan.
    void loadTrellisAssets(TOWN, (entry, model) => {
      if (disposed) return;
      const locationId = entry.location ?? matchAssetLocation(TOWN, entry);
      if (locationId) world.attachModel(locationId, model);
    }).catch(() => undefined);

    const skyDome = createSkyDome({
      night_sky: PALETTE.night_sky,
      dusk_sky: PALETTE.dusk_sky,
      day_sky: PALETTE.day_sky,
    });
    scene.add(skyDome.group);
    const lightShafts = createLightShafts();
    scene.add(lightShafts.group);
    const weatherEffects = createWeatherEffects();
    scene.add(weatherEffects.group);
    const reflections = createReflections(TOWN.water);
    scene.add(reflections.group);

    // Terreinvolgende volumemist: gelaagde shader boven een 2D-windveld dat
    // om gebouwen heen stroomt en in laagtes/vijver blijft hangen.
    const groundFog = createGroundFog(TOWN, COLLISION_WORLD, qualityRef.current);
    groundFog.group.visible = false;
    scene.add(groundFog.group);

    const alder = createAlderMesh(CHARACTER, PALETTE.dither_color_levels || 6);
    alder.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    scene.add(alder.group);

    const tik = createTikMesh(CHARACTER, PALETTE.dither_color_levels || 6);
    tik.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    scene.add(tik.group);

    const microNpcs = createMicroNpcRig();
    scene.add(microNpcs.group);

    // Golf 3: visible cup, lantern and hat on world_props_state (ground, hands or Alder's head).
    const movableRig = createMovablePropsRig({ groundY: (x, z) => surfaceHeightAt(TOWN, x, z) });
    scene.add(movableRig.group);

    /* --------------------- v2.1 item display & hot-swap feed --------------------- */
    const itemDisplay = createItemDisplay({ itemSize: 0.22 });
    scene.add(itemDisplay.group);
    let inventoryTimer: ReturnType<typeof setTimeout> | null = null;
    let sceneSocket: WebSocket | null = null;
    let socketRetry: ReturnType<typeof setTimeout> | null = null;
    let socketStopped = false;
    const wsUrl = sceneWsUrl();
    const apiBase = sceneApiBase();

    const applyInventoryPayload = (payload: unknown): void => {
      if (disposed || !payload || typeof payload !== "object") return;
      const record = payload as Record<string, unknown>;
      if (Array.isArray(record.catalog)) {
        itemAssetRegistry.registerCatalog(
          record.catalog
            .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
            .filter((entry) => typeof entry.slug === "string") as Array<{ slug: string }>,
        );
      }
      const readItems = (key: string): DisplayItemInput[] => {
        const raw = Array.isArray(record[key]) ? (record[key] as unknown[]) : [];
        return raw
          .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
          .map((entry) => {
            const nested = entry.item && typeof entry.item === "object" ? (entry.item as Record<string, unknown>) : {};
            const placed = entry.placed_pos && typeof entry.placed_pos === "object" ? (entry.placed_pos as Record<string, unknown>) : null;
            const built: DisplayItemInput = {
              item_slug: String(entry.item_slug ?? nested.slug ?? ""),
              storage_slot: String(entry.storage_slot ?? "satchel"),
              quantity: typeof entry.quantity === "number" ? entry.quantity : 1,
              placed_pos:
                placed && typeof placed.x === "number" && typeof placed.z === "number"
                  ? { x: placed.x, y: typeof placed.y === "number" ? placed.y : 0, z: placed.z }
                  : null,
              item: {
                category: (typeof nested.category === "string" ? nested.category : undefined) as DisplayItemInput["item"] extends { category?: infer C } ? C : never,
                name: typeof nested.name === "string" ? nested.name : undefined,
                model_glb_url: typeof nested.model_glb_url === "string" ? nested.model_glb_url : null,
                photo_url: typeof nested.photo_url === "string" ? nested.photo_url : null,
                asset_status: (typeof nested.asset_status === "string" ? nested.asset_status : undefined) as DisplayItemInput["item"] extends { asset_status?: infer S } ? S : never,
              },
            };
            return built;
          })
          .filter((item) => item.item_slug.length > 0);
      };
      const items = [
        ...readItems("satchel"),
        ...readItems("roost_shelf"),
        ...readItems("atelier_bench"),
        ...readItems("world_placed"),
      ];
      itemDisplay.setInventoryItems(items);
      const effectsRaw = Array.isArray(record.active_effects) ? (record.active_effects as unknown[]) : [];
      itemDisplay.setActiveEffects(
        effectsRaw
          .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
          .map((entry) => ({
            effect_key: String(entry.effect_key ?? "effect"),
            label: typeof entry.label === "string" ? entry.label : undefined,
            visual_fx: typeof entry.visual_fx === "string" ? entry.visual_fx : null,
            expires_at: typeof entry.expires_at === "string" ? entry.expires_at : undefined,
          })),
      );
    };
    const refreshInventory = (): void => {
      if (disposed || !apiBase) return;
      void fetch(`${apiBase}/api/v1/inventory`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => applyInventoryPayload(payload))
        .catch(() => undefined);
    };
    const scheduleInventoryRefresh = (): void => {
      if (inventoryTimer) clearTimeout(inventoryTimer);
      inventoryTimer = setTimeout(() => {
        inventoryTimer = null;
        refreshInventory();
      }, 250);
    };
    const applyBountyBoardPayload = (payload: unknown): void => {
      if (disposed || !payload || typeof payload !== "object") return;
      const record = payload as Record<string, unknown>;
      const boardRaw = record.board && typeof record.board === "object" ? (record.board as Record<string, unknown>) : record;
      const rawCards = Array.isArray(boardRaw.cards) ? boardRaw.cards : [];
      const cards = rawCards
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
        .map((entry) => ({
          title: typeof entry.title === "string" ? entry.title : "Wish",
          color: typeof entry.color === "string" ? entry.color : "#C1762F",
          kind_label: typeof entry.kind_label === "string" ? entry.kind_label : "Wish",
          status: (entry.status === "granted" || entry.status === "declined" ? entry.status : "pending") as
            | "pending"
            | "granted"
            | "declined",
        }));
      world.setBountyBoardCards(cards);
    };
    const refreshBountyBoard = (): void => {
      if (disposed || !apiBase) return;
      void fetch(`${apiBase}/api/v1/bounty-board`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => applyBountyBoardPayload(payload))
        .catch(() => undefined);
    };
    let wallArtBoard: WallArtBoard | null = null;
    let wallArtRequest = 0;
    const refreshWallArt = (): void => {
      if (disposed || !apiBase || !wallArtBoard) return;
      const requestId = ++wallArtRequest;
      void fetch(`${apiBase}/api/v1/world/art-wall`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => {
          if (disposed || requestId !== wallArtRequest || !wallArtBoard) return;
          wallArtBoard.setArtifacts(parseWallArtResponse(payload));
        })
        .catch(() => undefined);
    };
    const onWindowItemAsset = (event: Event): void => {
      const detail = (event as CustomEvent).detail;
      applyItemAssetReadyEvent(detail);
      scheduleInventoryRefresh();
    };
    window.addEventListener("alder:item-asset-ready", onWindowItemAsset);
    const actorBuffer = new ActorPositionBuffer();
    const connectSceneSocket = (): void => {
      if (disposed || socketStopped || !wsUrl || typeof WebSocket === "undefined") return;
      if (sceneSocket && (sceneSocket.readyState === WebSocket.OPEN || sceneSocket.readyState === WebSocket.CONNECTING)) return;
      let socket: WebSocket;
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        return;
      }
      sceneSocket = socket;
      socket.onmessage = (message) => {
        try {
          const parsed = JSON.parse(String(message.data)) as { type?: string; data?: unknown };
          if (!parsed || typeof parsed.type !== "string") return;
          if (parsed.type === "actor_positions") {
            actorBuffer.push(parsed.data ?? parsed);
          } else if (parsed.type === "item_asset_ready") {
            applyItemAssetReadyEvent(parsed.data ?? parsed);
            scheduleInventoryRefresh();
          } else if (parsed.type === "inventory_updated" || parsed.type === "effect_started") {
            scheduleInventoryRefresh();
          } else if (parsed.type === "bounty_board_updated") {
            applyBountyBoardPayload(parsed.data ?? parsed);
          } else if (parsed.type === "wall_art_updated") {
            refreshWallArt();
          } else if (parsed.type === "visitor_point") {
            const data = (parsed.data ?? parsed) as { x?: unknown; z?: unknown };
            if (typeof data.x === "number" && typeof data.z === "number") spawnRipple(data.x, data.z);
          } else if (parsed.type === "world_props_updated") {
            refreshWorldProps();
          }
        } catch {
          // Ignore malformed live messages.
        }
      };
      socket.onclose = () => {
        if (sceneSocket === socket) sceneSocket = null;
        if (disposed || socketStopped) return;
        socketRetry = setTimeout(() => connectSceneSocket(), 5000);
      };
      socket.onerror = () => undefined;
    };
    refreshInventory();
    refreshBountyBoard();
    connectSceneSocket();

    /* --------------------------- Interieurs & colliders --------------------------- */
    const debugColliders = new URLSearchParams(window.location.search).get("debugColliders") === "1";
    const v21Debug = debugColliders ? getV21Collision() : null;
    const exteriorDebug = debugColliders
      ? createColliderDebug(EXTERIOR_COLLIDERS, EXTERIOR_ENTRY_TRIGGERS, {
          portals: V21_PORTALS,
          portalSide: "exterior",
          navNodes: v21Debug?.nav_nodes,
          navEdges: v21Debug?.nav_edges,
        })
      : null;
    if (exteriorDebug) scene.add(exteriorDebug);
    const debugWalkParam = new URLSearchParams(window.location.search).get("debugWalk");
    const walkDebug =
      debugWalkParam !== null
        ? createWalkDebug(TOWN, debugWalkParam === "tik" ? TIK_TERRAIN_PROFILE : ALDER_TERRAIN_PROFILE, 1)
        : null;
    if (walkDebug) scene.add(walkDebug);
    const interiorRigs = new Map<string, InteriorRig>();
    const roomInfos: Record<string, CameraRoomInfo> = {};
    for (const room of Object.values(INTERIORS_BY_BUILDING)) {
      roomInfos[room.building_id] = {
        entry: { x: room.entry_point.x, z: room.entry_point.z },
        outside: { x: room.outside_door.x, z: room.outside_door.z },
        colliders: interiorColliders(room.building_id),
        exit: interiorExitTrigger(room),
      };
    }
    let activeRoomId: string | null = null;
    let interiorRig: InteriorRig | null = null;
    let interiorDebug: THREE.Group | null = null;
    let nearestProp: { prop: InteriorPropDef; interaction: InteriorInteractionDef } | null = null;
    let interiorSpeechUntil = 0;
    let lastHintText = "\u0000";
    let lastTitleText = "\u0000";
    let lastInteriorSpeech = "\u0000";
    let lastDoorHint = "\u0000";

    const getRig = (buildingId: string): InteriorRig | null => {
      const existing = interiorRigs.get(buildingId);
      if (existing) return existing;
      const room = INTERIORS_BY_BUILDING[buildingId];
      if (!room) return null;
      const rig = createInteriorRoom(room);
      interiorRigs.set(buildingId, rig);
      return rig;
    };

    const showInterior = (buildingId: string): void => {
      const room = INTERIORS_BY_BUILDING[buildingId];
      if (!room) return;
      activeRoomId = buildingId;
      world.group.visible = false;
      alder.group.visible = false;
      tik.group.visible = false;
      doorMarkers.group.visible = false;
      itemDisplay.setInteriorContext(buildingId, room);
      if (exteriorDebug) exteriorDebug.visible = false;
      interiorRig = getRig(buildingId);
      if (interiorRig) {
        interiorRig.group.visible = true;
        if (interiorRig.group.parent !== scene) scene.add(interiorRig.group);
      }
      if (buildingId === "archive" && interiorRig) {
        if (!wallArtBoard) wallArtBoard = createWallArtBoard();
        if (wallArtBoard.group.parent !== interiorRig.group) interiorRig.group.add(wallArtBoard.group);
        refreshWallArt();
      }
      if (debugColliders) {
        if (interiorDebug) {
          scene.remove(interiorDebug);
          disposeColliderDebug(interiorDebug);
        }
        const activePortal = v21PortalForBuilding(buildingId);
        interiorDebug = createColliderDebug(
          interiorColliders(buildingId),
          [interiorExitTrigger(room)],
          activePortal ? { portals: [activePortal], portalSide: "interior" } : {},
        );
        scene.add(interiorDebug);
      }
      scene.background = new THREE.Color(room.ambience?.fog_color ?? SCENE_PALETTE.midnight);
      fog.color.set(room.ambience?.fog_color ?? "#120F18");
      fog.density = 0.006;
      hemisphere.intensity = 0.2;
      sunLight.intensity = 0.12;
      nearestProp = null;
      interiorSpeechUntil = 0;
      if (interiorHudRef.current) interiorHudRef.current.style.display = "block";
      if (interiorSpeechRef.current) interiorSpeechRef.current.style.display = "none";
    };

    const hideInterior = (): void => {
      activeRoomId = null;
      nearestProp = null;
      interiorSpeechUntil = 0;
      itemDisplay.setInteriorContext(null, null);
      world.group.visible = true;
      alder.group.visible = true;
      tik.group.visible = true;
      doorMarkers.group.visible = true;
      if (exteriorDebug) exteriorDebug.visible = true;
      if (interiorRig) interiorRig.group.visible = false;
      if (interiorDebug) {
        scene.remove(interiorDebug);
        disposeColliderDebug(interiorDebug);
        interiorDebug = null;
      }
      scene.background = skyColor;
      fog.color.set(PALETTE.night_sky);
      fog.density = 0.012;
      if (interiorHudRef.current) interiorHudRef.current.style.display = "none";
      if (interiorSpeechRef.current) interiorSpeechRef.current.style.display = "none";
    };

    const onInteriorKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== "KeyE") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return;
      }
      if (typeof document !== "undefined" && document.querySelector('[role="dialog"]')) return;
      if (!activeRoomId) {
        // Bij de deur: E stapelt naar binnen via het portaal.
        const portal = controllerRef.current?.getNearbyPortal(4.2) ?? null;
        if (portal) controllerRef.current?.enterPortal(portal.id);
        return;
      }
      if (!nearestProp) return;
      if (callbacksRef.current.onInteriorInteract) {
        interiorSpeechUntil = 0;
        if (interiorSpeechRef.current) interiorSpeechRef.current.style.display = "none";
        callbacksRef.current.onInteriorInteract({
          buildingId: activeRoomId,
          propId: nearestProp.prop.id,
          propName: nearestProp.prop.name ?? nearestProp.prop.name_nl ?? nearestProp.prop.id,
          interactionLabel: nearestProp.interaction.label,
        });
        return;
      }
      const lines = nearestProp.interaction.reactions_nl ?? [];
      const line = lines.length > 0 ? lines[Math.floor(Math.random() * lines.length)]! : nearestProp.interaction.label;
      interiorSpeechUntil = performance.now() + 4500;
      lastInteriorSpeech = line;
      if (interiorSpeechRef.current) {
        interiorSpeechRef.current.textContent = line;
        interiorSpeechRef.current.style.display = "block";
      }
      void lastInteriorSpeech;
    };
    window.addEventListener("keydown", onInteriorKeyDown);

    const doorMarkers = createDoorMarkers(V21_PORTALS, INTERIORS_BY_BUILDING);
    scene.add(doorMarkers.group);
    const refreshWorldProps = (): void => {
      if (disposed || !apiBase) return;
      void fetch(`${apiBase}/api/v1/world/props`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload: unknown) => {
          if (disposed || !payload || typeof payload !== "object") return;
          const raw = (payload as { props?: unknown }).props;
          if (!Array.isArray(raw)) return;
          const openByBuilding: Record<string, boolean> = {};
          for (const entry of raw) {
            if (!entry || typeof entry !== "object") continue;
            const prop = entry as { kind?: unknown; building_id?: unknown; state?: { open?: unknown } };
            if (prop.kind === "door" && typeof prop.building_id === "string" && prop.state?.open === true) {
              openByBuilding[prop.building_id] = true;
            }
          }
          doorMarkers.setOpenState(openByBuilding);
          movableRig.setProps(raw);
        })
        .catch(() => undefined);
    };
    refreshWorldProps();

    const controller = new TownCameraController(camera, canvas, {
      bounds: TOWN.bounds,
      water: TOWN.water,
      bridges: TOWN.bridges,
      terrain: TOWN.terrain,
      colliders: EXTERIOR_COLLIDERS,
      doors: EXTERIOR_ENTRY_TRIGGERS,
      rooms: roomInfos,
      portals: V21_PORTALS,
      onInteriorChange: (buildingId) => {
        if (buildingId) {
          showInterior(buildingId);
          // Auto-follow binnen houdt de HUD-camerastand op "Follow Alder";
          // wie zelf via deur/E naar binnen wandelt, krijgt "First person".
          if (!controllerRef.current?.isFollowingInterior() && modeRef.current !== "first") {
            callbacksRef.current.onCameraModeChange("first");
          }
        } else {
          hideInterior();
        }
      },
    });
    controllerRef.current = controller;
    const initialAlder = new THREE.Vector3(initialSnap.position.x, initialSnap.position.y, initialSnap.position.z);
    if (modeRef.current === "first") {
      controller.placeFirst(initialAlder);
    } else {
      controller.setMode(modeRef.current, initialAlder);
      if (modeRef.current === "follow") {
        camera.position.set(8.1, 9.2, -0.7);
        camera.lookAt(initialSnap.position.x, 1.7, initialSnap.position.z);
      }
    }
    const debugParams = new URLSearchParams(window.location.search);
    const debugInteriorParam = debugParams.get("debugInterior");
    if (debugInteriorParam && INTERIORS_BY_BUILDING[debugInteriorParam]) {
      controller.enterPortal(debugInteriorParam);
    } else {
      const debugLocationParam = debugParams.get("debugLocation");
      const debugLocation = debugLocationParam ? TOWN.locations.find((item) => item.id === debugLocationParam) : null;
      if (debugLocation) {
        controller.setMode("orbit", initialAlder);
        controller.focusLocation(debugLocation.position.x, debugLocation.position.z);
        callbacksRef.current.onCameraModeChange?.( "orbit");
      }
    }
    canvas.style.cursor = modeRef.current === "first" ? "crosshair" : "grab";

    alder.update(initialSnap, 0, 0);
    tik.update(initialSnap.companion, 0, 0);
    microNpcs.update(initialSnap.micro_npcs ?? [], 0, 0);

    /* --------------------------- Visitor point ripple --------------------------- */
    const visitorRipple = new THREE.Group();
    const rippleRingGeo = new THREE.RingGeometry(0.32, 0.5, 48);
    const rippleRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rippleRing = new THREE.Mesh(rippleRingGeo, rippleRingMat);
    rippleRing.rotation.x = -Math.PI / 2;
    rippleRing.position.y = 0.07;
    const rippleDotGeo = new THREE.CircleGeometry(0.14, 24);
    const rippleDotMat = new THREE.MeshBasicMaterial({
      color: 0xffe6b0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rippleDot = new THREE.Mesh(rippleDotGeo, rippleDotMat);
    rippleDot.rotation.x = -Math.PI / 2;
    rippleDot.position.y = 0.08;
    visitorRipple.add(rippleRing, rippleDot);
    visitorRipple.visible = false;
    scene.add(visitorRipple);
    let rippleStart = -1;
    const spawnRipple = (x: number, z: number): void => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      visitorRipple.position.set(x, 0, z);
      rippleStart = performance.now() / 1000;
      visitorRipple.visible = true;
    };
    const onWindowVisitorPoint = (event: Event): void => {
      const detail = (event as CustomEvent).detail as { x?: unknown; z?: unknown } | undefined;
      if (detail && typeof detail.x === "number" && typeof detail.z === "number") spawnRipple(detail.x, detail.z);
    };
    window.addEventListener("alder:visitor-point", onWindowVisitorPoint);

    /* ------------------------------ Raycasting ------------------------------ */
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoverId: string | null = null;
    let lastHoverShown: string | null = null;
    let contextLost = false;
    const pointerDownInfo = new Map<number, { x: number; y: number; time: number }>();

    const pickLocation = (clientX: number, clientY: number): string | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(world.hitTargets, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          const id = obj.userData?.locationId;
          if (typeof id === "string" && id.length > 0) return id;
          obj = obj.parent;
        }
      }
      return null;
    };

    const applyHover = (): void => {
      const shown = hoverId ?? selectedRef.current ?? null;
      if (shown !== lastHoverShown) {
        lastHoverShown = shown;
        world.setHover(shown);
      }
    };

    const setHover = (id: string | null): void => {
      if (id === hoverId) return;
      hoverId = id;
      applyHover();
    };

    /*
     * De homepagina legt op desktop een transparante HUD-wrapper over het canvas.
     * Events die op die lege wrapper of op het canvas zelf landen, geven we aan
     * de camera en raycast; knoppen en panels blijven gewoon van de HUD.
     */
    const isInertHudOverlay = (target: EventTarget | null): target is HTMLElement => {
      if (!(target instanceof HTMLElement)) return false;
      if (target.dataset.worldPassthrough === "true") return true;
      const cl = target.classList;
      return (
        cl.contains("pointer-events-auto") &&
        cl.contains("relative") &&
        cl.contains("h-full") &&
        cl.contains("w-full")
      );
    };
    const isInteractiveTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest("button, a, input, textarea, select, option, label, [role='button'], [role='dialog'], [data-world-interactive]"));
    };
    const pointInCanvas = (clientX: number, clientY: number): boolean => {
      const rect = canvas.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      );
    };
    const baseCursor = (): string => (modeRef.current === "first" ? "crosshair" : "grab");

    const onWindowPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (isInteractiveTarget(event.target)) return;
      const onCanvas = event.target === canvas;
      if (!onCanvas && !isInertHudOverlay(event.target)) return;
      if (!pointInCanvas(event.clientX, event.clientY)) return;
      controller.handleExternalPointerDown(event);
      pointerDownInfo.set(event.pointerId, { x: event.clientX, y: event.clientY, time: performance.now() });
    };

    const onWindowPointerMove = (event: PointerEvent): void => {
      if (controller.hasPointer(event.pointerId)) {
        controller.handleExternalPointerMove(event);
        if (event.pointerType === "mouse") canvas.style.cursor = "grabbing";
        return;
      }
      if (event.pointerType === "touch") return;
      if (!pointInCanvas(event.clientX, event.clientY)) {
        setHover(null);
        return;
      }
      const onCanvas = event.target === canvas;
      const inert = isInertHudOverlay(event.target);
      if (!onCanvas && !inert) return;
      const id = pickLocation(event.clientX, event.clientY);
      setHover(id);
      const cursor = id ? "pointer" : baseCursor();
      if (onCanvas) {
        canvas.style.cursor = cursor;
      } else if (event.target instanceof HTMLElement) {
        event.target.style.cursor = cursor;
      }
    };

    const finishPointer = (event: PointerEvent, allowClick: boolean): void => {
      if (!controller.hasPointer(event.pointerId)) return;
      controller.handleExternalPointerUp(event);
      const info = pointerDownInfo.get(event.pointerId);
      pointerDownInfo.delete(event.pointerId);
      if (allowClick && info) {
        const moved = Math.hypot(event.clientX - info.x, event.clientY - info.y);
        const elapsed = performance.now() - info.time;
        if (moved <= 7 && elapsed <= 750) {
          const id = pickLocation(event.clientX, event.clientY);
          if (id) callbacksRef.current.onSelectLocation(id);
        }
      }
      if (!controller.isDragging()) {
        canvas.style.cursor = baseCursor();
        if (isInertHudOverlay(event.target)) event.target.style.cursor = "";
      }
    };

    const onWindowPointerUp = (event: PointerEvent): void => finishPointer(event, true);
    const onWindowPointerCancel = (event: PointerEvent): void => finishPointer(event, false);

    const onWindowWheel = (event: WheelEvent): void => {
      if (isInteractiveTarget(event.target)) return;
      if (!pointInCanvas(event.clientX, event.clientY)) return;
      if (event.target !== canvas && !isInertHudOverlay(event.target)) return;
      controller.handleExternalWheel(event);
    };

    const alderHead = new THREE.Vector3();
    const onWindowContextMenu = (event: MouseEvent): void => {
      if (!callbacksRef.current.onContextMenu) return;
      if (isInteractiveTarget(event.target)) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const inside =
        event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) return;
      if (event.target !== canvas && !isInertHudOverlay(event.target)) return;
      event.preventDefault();
      const locationId = pickLocation(event.clientX, event.clientY);
      const snap = normalizeNow(nowRef.current, FALLBACK_COMPANION);
      const viewW = container.clientWidth || rect.width;
      const viewH = container.clientHeight || rect.height;
      alderHead.set(snap.position.x, snap.position.y + 2.0, snap.position.z);
      const proj = projectWorldToOverlay(alderHead, camera, viewW, viewH);
      const lx = event.clientX - rect.left;
      const ly = event.clientY - rect.top;
      const alderHit = proj.visible && Math.hypot(proj.x - lx, proj.y - ly) < 90;
      callbacksRef.current.onContextMenu({
        clientX: event.clientX,
        clientY: event.clientY,
        locationId,
        alder: alderHit,
      });
    };

    const onCanvasPointerLeave = (): void => {
      if (controller.isDragging()) return;
      setHover(null);
      canvas.style.cursor = baseCursor();
    };

    const onContextLost = (event: Event): void => {
      event.preventDefault();
      contextLost = true;
      setWebglError("The 3D view stopped unexpectedly. Reload the page to open the Hollow again.");
      signalReady();
    };

    canvas.addEventListener("pointerleave", onCanvasPointerLeave);
    canvas.addEventListener("webglcontextlost", onContextLost);
    window.addEventListener("pointerdown", onWindowPointerDown, true);
    window.addEventListener("pointermove", onWindowPointerMove, true);
    window.addEventListener("pointerup", onWindowPointerUp, true);
    window.addEventListener("pointercancel", onWindowPointerCancel, true);
    window.addEventListener("wheel", onWindowWheel, { capture: true, passive: false });
    window.addEventListener("contextmenu", onWindowContextMenu, true);

    /* ------------------------------- Resize -------------------------------- */
    let viewWidth = 1;
    let viewHeight = 1;
    const resize = (): void => {
      const width = container.clientWidth || 0;
      const height = container.clientHeight || 0;
      if (width < 2 || height < 2) return;
      viewWidth = width;
      viewHeight = height;
      renderer.setSize(width, height, false);
      postfx.setSize(width, height);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    window.addEventListener("resize", resize);

    let appliedQuality: QualityLevel | null = null;
    const applyQuality = (next: QualityLevel): void => {
      if (next === appliedQuality) return;
      const previous = appliedQuality;
      appliedQuality = next;
      const shadows = next !== "low";
      renderer.shadowMap.enabled = shadows;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      sunLight.castShadow = shadows;
      const mapSize = next === "high" ? 2048 : 1024;
      const extent = next === "high" ? 25 : 21;
      if (sunLight.shadow.mapSize.x !== mapSize) {
        sunLight.shadow.mapSize.set(mapSize, mapSize);
        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
        sunLight.shadow.camera.left = -extent;
        sunLight.shadow.camera.right = extent;
        sunLight.shadow.camera.top = extent;
        sunLight.shadow.camera.bottom = -extent;
        sunLight.shadow.camera.updateProjectionMatrix();
      }
      const ratioCap = next === "high" ? 2 : next === "medium" ? 1.5 : 1.25;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratioCap));
      sunLight.shadow.intensity = 0.72;
      setDitherQuality(scene, next);
      postfx.setQuality(next);
      reflections.setQuality(next);
      groundFog.setQuality(next);
      if (previous !== null) {
        scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
          for (const mat of mats) mat.needsUpdate = true;
        });
        resize();
      }
    };
    applyQuality(qualityRef.current);

    /* ------------------------------- Renderloop ------------------------------ */
    let raf = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let firstFrame = true;
    let lastFocusSeq = -1;
    let lastViewerEmit = 0;
    let followRoomId: string | null = null;
    let followManualExitRoom: string | null = null;
    let lastSpeech = "\u0000";
    let lastBubbleTransform = "";
    const alderVec = new THREE.Vector3(initialSnap.position.x, initialSnap.position.y, initialSnap.position.z);
    const bubbleAnchor = new THREE.Vector3();
    let weatherVisual: WeatherVisual = resolveWeatherVisual({ ...initialSnap.world, minute: initialSnap.world.minute });
    let weatherKey = "";
    const weatherTint = new THREE.Color();
    const sunWarm = new THREE.Color("#FFB27A");
    const sunHigh = new THREE.Color("#FFF1DC");
    const moonLight = new THREE.Color("#9FB7E0");
    const lightDir = new THREE.Vector3();
    const fogLift = new THREE.Color("#9BA8B8");
    const volFogColor = new THREE.Color();

    const frame = (time: number): void => {
      if (contextLost) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (time - lastTime) / 1000));
      lastTime = time;
      elapsed += dt;

      const snap = normalizeNow(nowRef.current, FALLBACK_COMPANION);
      const actorSample = actorBuffer.hasData() ? actorBuffer.sample(dt) : null;
      const baseCompanion = snap.companion ?? FALLBACK_COMPANION;
      const renderSnap = actorSample
        ? {
            ...snap,
            position: actorSample.alder
              ? { ...snap.position, x: actorSample.alder.x, y: actorSample.alder.y, z: actorSample.alder.z }
              : snap.position,
            companion:
              snap.companion && actorSample.tik
                ? {
                    ...baseCompanion,
                    position: { ...baseCompanion.position, x: actorSample.tik.x, y: actorSample.tik.y, z: actorSample.tik.z },
                  }
                : baseCompanion,
          }
        : snap;
      const alderFromSample = actorSample?.alder ?? null;
      const alderBuildingId = alderFromSample
        ? (alderFromSample.buildingId ?? null)
        : snap.interior
          ? (v21RoomForBuilding(snap.interior.building_id)?.building_id ?? snap.interior.building_id)
          : null;
      const alderRoomKey = alderBuildingId
        ? INTERIORS_BY_BUILDING[alderBuildingId]
          ? alderBuildingId
          : (v21RoomForBuilding(alderBuildingId)?.building_id ?? null)
        : null;
      // Follow Alder: ga mee de kamer in, wissel mee naar een andere kamer en
      // ga weer naar buiten als Alder het gebouw verlaat.
      if (modeRef.current === "follow") {
        if (followRoomId && activeRoomId === null && alderRoomKey === followRoomId) {
          // Bezoeker is zelf met WASD/E naar buiten gelopen: niet meteen terugduwen.
          followManualExitRoom = followRoomId;
          followRoomId = null;
        }
        if (!alderRoomKey) {
          followManualExitRoom = null;
          if (followRoomId) {
            followRoomId = null;
            controller.exitFollowInterior(alderVec);
          }
        } else if (alderRoomKey !== followManualExitRoom) {
          if (activeRoomId !== alderRoomKey || !controller.isFollowingInterior()) {
            if (controller.enterInteriorForFollow(alderRoomKey, alderVec)) followRoomId = alderRoomKey;
          } else {
            followRoomId = alderRoomKey;
          }
        }
      } else {
        followRoomId = null;
        followManualExitRoom = null;
      }
      const alderInActiveRoom =
        Boolean(activeRoomId) &&
        Boolean(alderBuildingId) &&
        (alderBuildingId === activeRoomId || v21RoomForBuilding(alderBuildingId)?.building_id === activeRoomId);
      if (activeRoomId) {
        alder.group.visible = alderInActiveRoom;
        tik.group.visible = false;
      } else {
        alder.group.visible = !alderBuildingId;
        tik.group.visible = true;
      }
      const sky = computeSky(PALETTE, snap.world.minute);
      const weatherStateKey = `${snap.world.weather_kind ?? ""}|${snap.world.weather_prev ?? ""}|${Math.round((snap.world.weather_blend ?? 1) * 200)}|${snap.world.temperature_c ?? ""}|${Math.round(snap.world.minute * 10)}`;
      if (weatherStateKey !== weatherKey) {
        weatherKey = weatherStateKey;
        weatherVisual = resolveWeatherVisual({ ...snap.world, minute: snap.world.minute });
      }
      const weather = weatherVisual;
      weatherTint.set(weather.skyTint);

      if (!activeRoomId) {
        const minute = snap.world.minute;
        const angle = ((minute - 360) / 720) * Math.PI;
        const sunElev = Math.sin(angle);
        const useSun = sunElev > -0.02;
        if (useSun) {
          lightDir.set(-Math.cos(angle) * 0.78, Math.max(sunElev, 0.2), -0.32 - 0.28 * Math.cos(angle));
        } else {
          const moonAngle = angle + Math.PI;
          lightDir.set(
            Math.cos(moonAngle) * 0.55,
            Math.max(Math.sin(moonAngle), 0.24),
            0.35 + 0.25 * Math.cos(moonAngle),
          );
        }
        lightDir.normalize();

        skyColor.copy(sky.skyColor).lerp(weatherTint, weather.skyTintStrength * 0.45);
        fog.color.copy(sky.fogColor).lerp(weatherTint, weather.skyTintStrength * 0.55);
        fog.density = sky.fogDensity * (0.5 + weather.fog * 1.55);
        hemisphere.color.copy(nightHemi).lerp(dayHemi, sky.dayFactor).lerp(weatherTint, weather.skyTintStrength * 0.35);
        const flash =
          weather.lightning > 0.55
            ? Math.pow(
                Math.max(0, Math.sin(elapsed * 1.31) * Math.sin(elapsed * 0.47 + 1.1) * Math.sin(elapsed * 2.9 + 0.3)),
                12,
              )
            : 0;
        // More sky/ground fill and a softer sun in storms keeps walls and roofs
        // readable without flattening the shadows in clear weather.
        hemisphere.intensity = (0.48 + 0.52 * sky.dayFactor) * (1 - weather.sunDim * 0.2) + flash * 0.65;
        ambientLight.intensity = 0.15 + 0.15 * sky.dayFactor + weather.sunDim * 0.05 + flash * 0.25;
        if (useSun) {
          sunLight.color.copy(sunWarm).lerp(sunHigh, THREE.MathUtils.smoothstep(sunElev, 0.02, 0.38));
          sunLight.intensity = (0.36 + 1.3 * sky.dayFactor) * (1 - weather.sunDim * 0.72) + flash * 1.3;
        } else {
          sunLight.color.copy(moonLight);
          sunLight.intensity = 0.62 * sky.nightFactor * (1 - weather.sunDim * 0.45) + flash * 1.3;
        }
        sunLight.target.position.set(renderSnap.position.x, 0, renderSnap.position.z);
        sunLight.position.set(
          renderSnap.position.x + lightDir.x * 46,
          lightDir.y * 46 + 4,
          renderSnap.position.z + lightDir.z * 46,
        );
        sunLight.target.updateMatrixWorld();

        skyDome.update({
          minute,
          day: renderSnap.world.day,
          weather,
          fogColor: fog.color,
          dayFactor: sky.dayFactor,
          nightFactor: sky.nightFactor,
          quality: qualityRef.current,
          time: elapsed,
        });
        lightShafts.update({
          minute,
          weather,
          cameraPosition: camera.position,
          quality: qualityRef.current,
          nightFactor: sky.nightFactor,
        });
        groundFog.group.visible = weather.fog > 0.05;
        if (groundFog.group.visible) groundFog.update(dt, elapsed, weather);
      } else {
        groundFog.group.visible = false;
        // Binnen: zoek het dichtstbijzijnde spul en werk de interieur-HUD bij.
        const room = INTERIORS_BY_BUILDING[activeRoomId];
        const pos = controller.getFirstPosition();
        let best: { prop: InteriorPropDef; interaction: InteriorInteractionDef } | null = null;
        let bestDist = 1.85;
        for (const prop of room.props) {
          const dist = Math.hypot(pos.x - prop.interact_point[0], pos.z - prop.interact_point[2]);
          if (dist < bestDist) {
            bestDist = dist;
            const interaction = prop.interactions[0] ?? null;
            if (interaction) best = { prop, interaction };
          }
        }
        nearestProp = best;
        const titleText = alderInActiveRoom ? `${roomDisplayName(room)} · Alder is here` : roomDisplayName(room);
        if (titleText !== lastTitleText && interiorTitleRef.current) {
          lastTitleText = titleText;
          interiorTitleRef.current.textContent = titleText;
        }
        const propName = best ? (best.prop.name ?? best.prop.name_nl ?? best.prop.id) : "";
        const hintText = best
          ? `${propName} — ${best.interaction.label} [E]`
          : "Walk to the door to go back outside.";
        if (hintText !== lastHintText && interiorHintRef.current) {
          lastHintText = hintText;
          interiorHintRef.current.textContent = hintText;
        }
        if (interiorSpeechUntil > 0 && performance.now() >= interiorSpeechUntil) {
          interiorSpeechUntil = 0;
          if (interiorSpeechRef.current) interiorSpeechRef.current.style.display = "none";
        }
      }

      // Depth-aware ground fog: density and height falloff follow the weather;
      // mist hugs the ground, rain/storm reaches higher, clear is a thin haze.
      const fogAmount = THREE.MathUtils.clamp(weather.fog, 0, 1);
      volFogColor
        .copy(fog.color)
        .lerp(fogLift, 0.24 + 0.22 * fogAmount * (0.35 + 0.65 * sky.dayFactor));
      postfx.setAtmosphere({
        density: activeRoomId ? 0 : 0.008 + fogAmount * 0.06,
        falloff: 2.6 + weather.rain * 1.4 + (1 - fogAmount) * 1.1,
        baseHeight: 0.2,
        color: volFogColor,
        time: elapsed,
        steps: qualityRef.current === "high" ? 16 : qualityRef.current === "medium" ? 12 : 8,
        maxDistance: 150,
        strength: activeRoomId ? 0 : 1,
      });

      alderVec.set(renderSnap.position.x, renderSnap.position.y, renderSnap.position.z);
      controller.setJoystick(joystickRef.current?.x ?? 0, joystickRef.current?.y ?? 0);

      const focus = focusRequestRef.current;
      if (focus && focus.seq !== lastFocusSeq) {
        lastFocusSeq = focus.seq;
        if (focus.target === "alder") {
          controller.focusAlder(alderVec);
          if (modeRef.current !== "follow") callbacksRef.current.onCameraModeChange("follow");
        } else if (focus.target === "orbit") {
          controller.focusOrbit();
          if (modeRef.current !== "orbit") callbacksRef.current.onCameraModeChange("orbit");
        } else if (focus.target === "location" && focus.locationId) {
          const loc = TOWN.locations.find((item) => item.id === focus.locationId);
          if (loc) {
            const wasFirst = controller.getMode() === "first";
            controller.focusLocation(loc.position.x, loc.position.z);
            if (!wasFirst && modeRef.current !== "orbit") callbacksRef.current.onCameraModeChange("orbit");
          }
        }
      }

      // Binnen krijgt Alder de echte interactie-actie (piano, atelierbank, zitten) mee voor de animatie.
      const alderAction = actorSample?.alder?.action ?? (snap.doing.interaction_action ?? snap.doing.action);
      const alderNow =
        alderAction && alderAction !== renderSnap.doing.action
          ? {
              ...renderSnap,
              doing: {
                ...renderSnap.doing,
                action: alderAction,
                location: activeRoomId ?? renderSnap.doing.location,
              },
            }
          : renderSnap;
      world.update(dt, elapsed, snap.world.minute, camera.position, weather.wind);
      // Nachtvulling op Alder (werkt ook in een kamer, op kamercoördinaten).
      alderFillLight.position.set(alderVec.x + 0.8, alderVec.y + 3.2, alderVec.z + 1.2);
      alderRimLight.position.set(alderVec.x - 1.1, alderVec.y + 4.0, alderVec.z - 1.4);
      alderFillLight.intensity = sky.nightFactor * 14;
      alderRimLight.intensity = sky.nightFactor * 14;
      alder.update(alderNow, dt, elapsed, actorSample?.alder?.yaw);
      movableRig.group.visible = !activeRoomId;
      microNpcs.group.visible = !activeRoomId;
      microNpcs.update(renderSnap.micro_npcs ?? [], dt, elapsed);
      movableRig.update(dt, elapsed, alder.group);
      tik.update(renderSnap.companion ?? FALLBACK_COMPANION, dt, elapsed, actorSample?.tik?.yaw);
      itemDisplay.setAlderPosition(alderVec);
      itemDisplay.update(dt, elapsed);
      weatherEffects.update(dt, elapsed, camera.position, alderVec, weather, qualityRef.current);
      reflections.update({
        wetness: weather.wetness,
        elapsed,
        quality: qualityRef.current,
        minute: snap.world.minute,
        nightFactor: sky.nightFactor,
      });
      reflections.group.visible = !activeRoomId;
      controller.update(dt, alderVec);
      camera.updateMatrixWorld();
      doorMarkers.group.visible = !activeRoomId;
      doorMarkers.update(elapsed, alderBuildingId);
      const nearbyPortal =
        !activeRoomId && controller.getMode() === "first" ? controller.getNearbyPortal(4.2) : null;
      let doorHint = "";
      if (nearbyPortal) {
        const doorRoom = INTERIORS_BY_BUILDING[nearbyPortal.building_id] ?? v21RoomForBuilding(nearbyPortal.room_id);
        const doorLabel = doorRoom ? roomDisplayName(doorRoom) : nearbyPortal.building_id;
        doorHint = `Enter ${doorLabel} — walk in or press E`;
      }
      if (doorHint !== lastDoorHint) {
        lastDoorHint = doorHint;
        if (doorHintRef.current) doorHintRef.current.textContent = doorHint;
        if (doorHudRef.current) doorHudRef.current.style.display = doorHint ? "block" : "none";
      }
      applyHover();

      if (rippleStart >= 0) {
        const ripple = rippleFrame(performance.now() / 1000 - rippleStart, 1.4);
        visitorRipple.visible = ripple.visible;
        if (ripple.visible) {
          visitorRipple.scale.setScalar(ripple.scale);
          rippleRingMat.opacity = ripple.opacity;
          rippleDotMat.opacity = Math.min(1, ripple.opacity * 1.5);
        } else {
          rippleStart = -1;
        }
      }

      /* Praatbubbel boven Alder's hoofd. */
      const expiresAt = snap.speech_expires_at ? Date.parse(snap.speech_expires_at) : NaN;
      const speechExpired = Number.isFinite(expiresAt) && expiresAt <= Date.now();
      const speech = speechExpired || !alder.group.visible ? "" : (snap.speech ?? "").trim();
      if (speech !== lastSpeech) {
        lastSpeech = speech;
        if (speechTextRef.current) speechTextRef.current.textContent = speech;
        if (speechBoxRef.current) speechBoxRef.current.style.display = speech ? "block" : "none";
      }
      const bubbleWrap = bubbleWrapRef.current;
      if (bubbleWrap) {
        if (speech) {
          bubbleAnchor.set(renderSnap.position.x, renderSnap.position.y + ALDER_BUBBLE_HEIGHT, renderSnap.position.z);
          const projection = projectWorldToOverlay(bubbleAnchor, camera, viewWidth, viewHeight);
          if (projection.visible) {
            const clamped = clampBubblePosition(projection.x, projection.y, viewWidth, viewHeight);
            const transform = `translate3d(${clamped.x.toFixed(1)}px, ${clamped.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
            if (transform !== lastBubbleTransform) {
              lastBubbleTransform = transform;
              bubbleWrap.style.transform = transform;
            }
            if (bubbleWrap.style.display === "none") bubbleWrap.style.display = "flex";
          } else if (bubbleWrap.style.display !== "none") {
            bubbleWrap.style.display = "none";
          }
        } else if (bubbleWrap.style.display !== "none") {
          bubbleWrap.style.display = "none";
        }
      }

      /* ~6 Hz stand voor mini-kaart en contextuele actieknop. */
      const viewerCb = callbacksRef.current.onViewerState;
      const nowTs = performance.now();
      if (viewerCb && nowTs - lastViewerEmit >= 140) {
        lastViewerEmit = nowTs;
        const view = controller.getViewPosition();
        const mode = controller.getMode();
        const refX = mode === "first" ? view.x : renderSnap.position.x;
        const refZ = mode === "first" ? view.z : renderSnap.position.z;
        const activeRoom = activeRoomId ? INTERIORS_BY_BUILDING[activeRoomId] : null;
        const nearbyLocationId = activeRoom
          ? null
          : findNearbyLocation(TOWN.locations, refX, refZ, mode === "first" ? 5.4 : 4.8);
        try {
          viewerCb({
            viewerX: view.x,
            viewerZ: view.z,
            viewerYaw: view.yaw,
            alderX: renderSnap.position.x,
            alderZ: renderSnap.position.z,
            mode,
            nearbyLocationId,
            hoveredLocationId: hoverId,
            interior:
              activeRoom && activeRoomId
                ? { building_id: activeRoomId, name_nl: roomDisplayName(activeRoom), prop_id: nearestProp?.prop.id ?? null }
                : null,
          });
        } catch {
          // Een fout in de HUD-callback mag de 3D-lus niet breken.
        }
      }

      applyQuality(qualityRef.current);
      postfx.render(dt);
      if (firstFrame) {
        firstFrame = false;
        signalReady();
      }
    };
    raf = requestAnimationFrame(frame);

    /* ------------------------------- Cleanup ------------------------------- */
    return () => {
      disposed = true;
      socketStopped = true;
      cancelAnimationFrame(raf);
      if (inventoryTimer) clearTimeout(inventoryTimer);
      if (socketRetry) clearTimeout(socketRetry);
      window.removeEventListener("alder:item-asset-ready", onWindowItemAsset);
      window.removeEventListener("alder:visitor-point", onWindowVisitorPoint);
      scene.remove(visitorRipple);
      rippleRingGeo.dispose();
      rippleRingMat.dispose();
      rippleDotGeo.dispose();
      rippleDotMat.dispose();
      if (sceneSocket) {
        sceneSocket.onmessage = null;
        sceneSocket.onclose = null;
        sceneSocket.onerror = null;
        try {
          sceneSocket.close();
        } catch {
          // ignore
        }
        sceneSocket = null;
      }
      window.removeEventListener("keydown", onInteriorKeyDown);
      if (exteriorDebug) {
        scene.remove(exteriorDebug);
        disposeColliderDebug(exteriorDebug);
      }
      if (walkDebug) {
        scene.remove(walkDebug);
        disposeWalkDebug(walkDebug);
      }
      if (interiorDebug) {
        scene.remove(interiorDebug);
        disposeColliderDebug(interiorDebug);
      }
      wallArtBoard?.dispose();
      wallArtBoard = null;
      for (const rig of interiorRigs.values()) {
        scene.remove(rig.group);
        rig.dispose();
      }
      interiorRigs.clear();
      scene.remove(doorMarkers.group);
      doorMarkers.dispose();
      scene.remove(movableRig.group);
      movableRig.dispose();
      resizeObserver.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerleave", onCanvasPointerLeave);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      window.removeEventListener("pointerdown", onWindowPointerDown, true);
      window.removeEventListener("pointermove", onWindowPointerMove, true);
      window.removeEventListener("pointerup", onWindowPointerUp, true);
      window.removeEventListener("pointercancel", onWindowPointerCancel, true);
      window.removeEventListener("wheel", onWindowWheel, true);
      window.removeEventListener("contextmenu", onWindowContextMenu, true);
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;

      scene.remove(skyDome.group, lightShafts.group, weatherEffects.group, reflections.group, groundFog.group);
      postfx.dispose();
      skyDome.dispose();
      lightShafts.dispose();
      weatherEffects.dispose();
      reflections.dispose();
      groundFog.dispose();
      world.dispose();
      alder.dispose();
      tik.dispose();
      microNpcs.dispose();
      itemDisplay.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const mat of materials) {
          for (const key of ["map", "emissiveMap", "alphaMap", "normalMap"] as const) {
            const tex = (mat as unknown as Record<string, THREE.Texture | null | undefined>)[key];
            if (tex && typeof tex.dispose === "function") tex.dispose();
          }
          mat.dispose();
        }
      });
      scene.clear();
      renderer.dispose();
      canvas.style.cursor = "";
    };
  }, []);

  return (
    <div
      ref={containerRef}
      data-testid="town-scene"
      data-quality={quality}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        minHeight: 300,
        overflow: "hidden",
        backgroundColor: PALETTE.night_sky,
      }}
    >
      <canvas
        ref={canvasRef}
        aria-label="3D world of Alder's Hollow: a low-poly world at night"
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          touchAction: "none",
          outline: "none",
          userSelect: "none",
        }}
      />

      <div ref={bubbleWrapRef} style={BUBBLE_WRAP_STYLE} aria-live="polite" aria-atomic="false">
        <div ref={speechBoxRef} style={{ display: "none", ...SPEECH_BUBBLE_STYLE }}>
          <span style={SPEECH_LABEL_STYLE}>Alder says</span>
          <span ref={speechTextRef} data-testid="alder-bubble-speech" />
        </div>
      </div>

      <div
        ref={interiorHudRef}
        aria-live="polite"
        style={{
          display: "none",
          position: "absolute",
          left: "50%",
          bottom: 96,
          transform: "translateX(-50%)",
          zIndex: 26,
          maxWidth: "min(420px, calc(100vw - 32px))",
          padding: "9px 14px",
          borderRadius: 14,
          background: "rgba(8, 13, 22, 0.82)",
          border: "1px solid rgba(232, 217, 184, 0.22)",
          color: "#F6ECD7",
          textAlign: "center",
          pointerEvents: "none",
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
        }}
      >
        <span
          ref={interiorTitleRef}
          style={{
            display: "block",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: 10,
            letterSpacing: "0.16em",
            textTransform: "uppercase",
            color: "rgba(255, 184, 76, 0.85)",
          }}
        />
        <span ref={interiorHintRef} style={{ display: "block", marginTop: 4, fontSize: 13, lineHeight: 1.4 }} />
        <span
          ref={interiorSpeechRef}
          style={{
            display: "none",
            marginTop: 6,
            fontStyle: "italic",
            color: "#FFF3DC",
            fontSize: 13,
            lineHeight: 1.4,
          }}
        />
      </div>

      <div
        ref={doorHudRef}
        data-testid="door-prompt"
        aria-live="polite"
        style={{
          display: "none",
          position: "absolute",
          left: "50%",
          bottom: 150,
          transform: "translateX(-50%)",
          zIndex: 26,
          maxWidth: "min(420px, calc(100vw - 32px))",
          padding: "9px 16px",
          borderRadius: 999,
          background: "rgba(18, 13, 9, 0.86)",
          border: "1px solid rgba(255, 184, 76, 0.55)",
          boxShadow: "0 8px 26px rgba(0, 0, 0, 0.45), 0 0 20px rgba(255, 184, 76, 0.14)",
          color: "#FFF3DC",
          textAlign: "center",
          fontFamily: "Georgia, 'Times New Roman', serif",
          fontSize: 14,
          letterSpacing: "0.01em",
          pointerEvents: "none",
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
        }}
      >
        <span ref={doorHintRef} />
      </div>

      {webglError ? (
        <div
          role="status"
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            padding: 24,
            textAlign: "center",
            background: `radial-gradient(circle at 50% 28%, ${PALETTE.dusk_sky} 0%, ${PALETTE.night_sky} 62%, #070A10 100%)`,
            color: "#E8D9B8",
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: 72,
              height: 72,
              borderRadius: "50%",
              border: `2px solid ${PALETTE.lantern_glow}`,
              boxShadow: `0 0 42px ${PALETTE.lantern_glow}66`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 30,
            }}
          >
            ◐
          </div>
          <strong style={{ fontFamily: "Georgia, serif", fontSize: 20, fontWeight: 500 }}>The Hollow stays dark</strong>
          <p style={{ maxWidth: 420, margin: 0, fontSize: 14, lineHeight: 1.55, opacity: 0.82 }}>{webglError}</p>
        </div>
      ) : null}
    </div>
  );
}
