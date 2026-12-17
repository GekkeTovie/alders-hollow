"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type {
  CharacterCore,
  CompanionState,
  Needs,
  NeedsConfig,
  NowResponse,
  TownLayout,
} from "@alders-hollow/shared";
import { NEED_KEYS, buildNeedMeta, sortedMissingNeeds } from "@alders-hollow/shared";
import townLayoutJson from "../../../server/config/town-layout.json";
import characterCoreJson from "../../../server/config/character-core.json";
import needsConfigJson from "../../../server/config/needs.json";
import { createAlderMesh } from "./AlderMesh";
import { createTikMesh } from "./TikMesh";
import { TownCameraController, type CameraMode } from "./CameraController";
import { createTownWorld } from "./TownWorld";
import { loadTrellisAssets, matchAssetLocation } from "./TrellisAssets";
import { computeSky } from "./WorldProps";
import {
  ALDER_BUBBLE_HEIGHT,
  clampBubblePosition,
  findNearbyLocation,
  formatWorldClock,
  projectWorldToOverlay,
  worldPhase,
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
}

const TOWN = townLayoutJson as unknown as TownLayout;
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
    label: "Aan het peinzen",
    location: TOWN.spawn_location,
    started_at: null,
    ends_at: null,
    progress: null,
    progress_percent: null,
  },
  thought: "De schemering valt over de Hollow.",
  speech: null,
  speech_expires_at: null,
  feeling: { mood: 0.2, energy: 0.7, words: "kalm en wakker" },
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

function clockLabel(snap: NowResponse): string {
  const raw = (snap.world.clock ?? "").trim();
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;
  return formatWorldClock(snap.world.minute);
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

const THOUGHT_BUBBLE_STYLE: React.CSSProperties = {
  ...BUBBLE_BASE_STYLE,
  background: "rgba(8, 13, 22, 0.84)",
  border: "1px solid rgba(232, 217, 184, 0.22)",
  fontStyle: "italic",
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

const CLOCK_STYLE: React.CSSProperties = {
  position: "absolute",
  top: 76,
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: 25,
  pointerEvents: "none",
  padding: "4px 10px",
  borderRadius: 999,
  background: "rgba(8, 13, 22, 0.72)",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  color: "rgba(246, 236, 215, 0.88)",
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  fontSize: 10,
  letterSpacing: "0.08em",
  whiteSpace: "nowrap",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
};

/**
 * Volledige 3D-scene van Alder's Hollow.
 * Krijgt de live snapshot via props en doet zelf geen API-calls.
 * Locaties komen rechtstreeks uit apps/server/config/town-layout.json.
 */
export default function TownScene({
  now,
  cameraMode,
  onCameraModeChange,
  onSelectLocation,
  onReady,
  joystick = null,
  focusRequest = null,
  selectedLocationId = null,
  onViewerState,
  onContextMenu,
}: TownSceneProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<TownCameraController | null>(null);
  const nowRef = useRef<NowResponse>(now);
  const modeRef = useRef<CameraMode>(cameraMode);
  const joystickRef = useRef(joystick);
  const selectedRef = useRef<string | null>(selectedLocationId);
  const focusRequestRef = useRef<FocusRequest | null>(focusRequest);
  const callbacksRef = useRef({ onSelectLocation, onReady, onCameraModeChange, onViewerState, onContextMenu });
  const bubbleWrapRef = useRef<HTMLDivElement | null>(null);
  const thoughtBoxRef = useRef<HTMLDivElement | null>(null);
  const speechBoxRef = useRef<HTMLDivElement | null>(null);
  const thoughtTextRef = useRef<HTMLSpanElement | null>(null);
  const speechTextRef = useRef<HTMLSpanElement | null>(null);
  const clockTextRef = useRef<HTMLSpanElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  nowRef.current = now;
  modeRef.current = cameraMode;
  joystickRef.current = joystick;
  selectedRef.current = selectedLocationId;
  focusRequestRef.current = focusRequest;
  callbacksRef.current.onSelectLocation = onSelectLocation;
  callbacksRef.current.onReady = onReady;
  callbacksRef.current.onCameraModeChange = onCameraModeChange;
  callbacksRef.current.onViewerState = onViewerState;
  callbacksRef.current.onContextMenu = onContextMenu;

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
        "De 3D-wereld kon niet worden gestart omdat WebGL ontbreekt of is uitgeschakeld. De rest van Alder's Hollow blijft werken.",
      );
      signalReady();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(PALETTE.night_sky, 1);

    const scene = new THREE.Scene();
    const skyColor = new THREE.Color(PALETTE.night_sky);
    scene.background = skyColor;
    const fog = new THREE.FogExp2(PALETTE.night_sky, 0.012);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 320);
    const initialSnap = normalizeNow(nowRef.current, FALLBACK_COMPANION);
    camera.position.set(8.1, 8.2, -0.7);
    camera.lookAt(initialSnap.position.x, 1.5, initialSnap.position.z);

    const hemisphere = new THREE.HemisphereLight(0x94a9cc, 0x1b1d24, 0.55);
    scene.add(hemisphere);
    const nightHemi = new THREE.Color("#8EA5CC");
    const dayHemi = new THREE.Color("#D6E4F2");

    const sunLight = new THREE.DirectionalLight(0xbfd4ff, 0.75);
    sunLight.position.set(-14, 24, 10);
    scene.add(sunLight);
    scene.add(sunLight.target);
    sunLight.target.position.set(0, 0, 1);

    const world = createTownWorld(TOWN, PALETTE.dither_color_levels || 6);
    scene.add(world.group);

    // GLB's van de TRELLIS-sessie (indien manifest aanwezig); anders blijven placeholders staan.
    void loadTrellisAssets(TOWN, (entry, model) => {
      if (disposed) return;
      const locationId = entry.location ?? matchAssetLocation(TOWN, entry);
      if (locationId) world.attachModel(locationId, model);
    }).catch(() => undefined);

    const alder = createAlderMesh(CHARACTER, PALETTE.dither_color_levels || 6);
    scene.add(alder.group);

    const tik = createTikMesh(CHARACTER, PALETTE.dither_color_levels || 6);
    scene.add(tik.group);

    const controller = new TownCameraController(camera, canvas, {
      bounds: TOWN.bounds,
      water: TOWN.water,
      bridges: TOWN.bridges,
    });
    controllerRef.current = controller;
    const initialAlder = new THREE.Vector3(initialSnap.position.x, initialSnap.position.y, initialSnap.position.z);
    if (modeRef.current === "first") {
      controller.placeFirst(initialAlder);
    } else {
      controller.setMode(modeRef.current, initialAlder);
      if (modeRef.current === "follow") {
        camera.position.set(8.1, 8.2, -0.7);
        camera.lookAt(initialSnap.position.x, 1.5, initialSnap.position.z);
      }
    }
    canvas.style.cursor = modeRef.current === "first" ? "crosshair" : "grab";

    alder.update(initialSnap, 0, 0);
    tik.update(initialSnap.companion, 0, 0);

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
      setWebglError("De 3D-weergave viel onverwacht weg. Herlaad de pagina om de Hollow opnieuw te openen.");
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
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    window.addEventListener("resize", resize);

    /* ------------------------------- Renderloop ------------------------------ */
    let raf = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let firstFrame = true;
    let lastFocusSeq = -1;
    let lastViewerEmit = 0;
    let lastThought = "\u0000";
    let lastSpeech = "\u0000";
    let lastClockText = "\u0000";
    let lastBubbleTransform = "";
    const alderVec = new THREE.Vector3(initialSnap.position.x, initialSnap.position.y, initialSnap.position.z);
    const bubbleAnchor = new THREE.Vector3();

    const frame = (time: number): void => {
      if (contextLost) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (time - lastTime) / 1000));
      lastTime = time;
      elapsed += dt;

      const snap = normalizeNow(nowRef.current, FALLBACK_COMPANION);
      const sky = computeSky(PALETTE, snap.world.minute);

      skyColor.copy(sky.skyColor);
      fog.color.copy(sky.fogColor);
      fog.density = sky.fogDensity;
      hemisphere.color.copy(nightHemi).lerp(dayHemi, sky.dayFactor);
      hemisphere.intensity = 0.44 + 0.46 * sky.dayFactor;
      sunLight.color.copy(sky.lightColor);
      sunLight.intensity = 0.55 + 0.68 * sky.dayFactor;
      sunLight.position.set(-14 + 28 * sky.dayFactor, 24, 10);

      alderVec.set(snap.position.x, snap.position.y, snap.position.z);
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

      world.update(dt, elapsed, snap.world.minute);
      alder.update(snap, dt, elapsed);
      tik.update(snap.companion ?? FALLBACK_COMPANION, dt, elapsed);
      controller.update(dt, alderVec);
      camera.updateMatrixWorld();
      applyHover();

      /* Gedachte- en praatbubbel boven Alder's hoofd. */
      const thought = (snap.thought ?? "").trim();
      const expiresAt = snap.speech_expires_at ? Date.parse(snap.speech_expires_at) : NaN;
      const speechExpired = Number.isFinite(expiresAt) && expiresAt <= Date.now();
      const speech = speechExpired ? "" : (snap.speech ?? "").trim();
      if (thought !== lastThought) {
        lastThought = thought;
        if (thoughtTextRef.current) thoughtTextRef.current.textContent = thought;
        if (thoughtBoxRef.current) thoughtBoxRef.current.style.display = thought ? "block" : "none";
      }
      if (speech !== lastSpeech) {
        lastSpeech = speech;
        if (speechTextRef.current) speechTextRef.current.textContent = speech;
        if (speechBoxRef.current) speechBoxRef.current.style.display = speech ? "block" : "none";
      }
      const bubbleWrap = bubbleWrapRef.current;
      if (bubbleWrap) {
        if (thought || speech) {
          bubbleAnchor.set(snap.position.x, snap.position.y + ALDER_BUBBLE_HEIGHT, snap.position.z);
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

      /* Leesbare wereldklok in de scène (blijft zichtbaar in fullscreen). */
      const phase = worldPhase(snap.world.minute);
      const clockText = `Dag ${snap.world.day} · ${clockLabel(snap)} · ${phase.icon} ${phase.label}`;
      if (clockText !== lastClockText) {
        lastClockText = clockText;
        if (clockTextRef.current) clockTextRef.current.textContent = clockText;
      }

      /* ~6 Hz stand voor mini-kaart en contextuele actieknop. */
      const viewerCb = callbacksRef.current.onViewerState;
      const nowTs = performance.now();
      if (viewerCb && nowTs - lastViewerEmit >= 140) {
        lastViewerEmit = nowTs;
        const view = controller.getViewPosition();
        const mode = controller.getMode();
        const refX = mode === "first" ? view.x : snap.position.x;
        const refZ = mode === "first" ? view.z : snap.position.z;
        const nearbyLocationId = findNearbyLocation(TOWN.locations, refX, refZ, mode === "first" ? 5.4 : 4.8);
        try {
          viewerCb({
            viewerX: view.x,
            viewerZ: view.z,
            viewerYaw: view.yaw,
            alderX: snap.position.x,
            alderZ: snap.position.z,
            mode,
            nearbyLocationId,
            hoveredLocationId: hoverId,
          });
        } catch {
          // Een fout in de HUD-callback mag de 3D-lus niet breken.
        }
      }

      renderer.render(scene, camera);
      if (firstFrame) {
        firstFrame = false;
        signalReady();
      }
    };
    raf = requestAnimationFrame(frame);

    /* ------------------------------- Cleanup ------------------------------- */
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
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

      world.dispose();
      alder.dispose();
      tik.dispose();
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
        aria-label="3D-wereld van Alder's Hollow: een low-poly wereld in de nacht"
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
        <div ref={thoughtBoxRef} style={{ display: "none", ...THOUGHT_BUBBLE_STYLE }}>
          <span style={BUBBLE_LABEL_STYLE}>Gedachte</span>
          <span ref={thoughtTextRef} data-testid="alder-bubble-thought" />
        </div>
        <div ref={speechBoxRef} style={{ display: "none", ...SPEECH_BUBBLE_STYLE }}>
          <span style={SPEECH_LABEL_STYLE}>Alder zegt</span>
          <span ref={speechTextRef} data-testid="alder-bubble-speech" />
        </div>
      </div>

      <div style={CLOCK_STYLE} aria-label="Wereldklok">
        <span ref={clockTextRef} data-testid="scene-world-clock">
          Dag 1 · 18:00 · ◐ Schemer
        </span>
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
          <strong style={{ fontFamily: "Georgia, serif", fontSize: 20, fontWeight: 500 }}>De Hollow blijft donker</strong>
          <p style={{ maxWidth: 420, margin: 0, fontSize: 14, lineHeight: 1.55, opacity: 0.82 }}>{webglError}</p>
        </div>
      ) : null}
    </div>
  );
}
