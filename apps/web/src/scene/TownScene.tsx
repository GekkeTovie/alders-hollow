"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { CharacterCore, CompanionState, NowResponse, TownLayout } from "@alders-hollow/shared";
import townLayoutJson from "../../../server/config/town-layout.json";
import characterCoreJson from "../../../server/config/character-core.json";
import { createAlderMesh } from "./AlderMesh";
import { createTikMesh } from "./TikMesh";
import { TownCameraController, type CameraMode } from "./CameraController";
import { computeSky, createTownWorld } from "./WorldProps";

export type { CameraMode };

export interface TownSceneProps {
  now: NowResponse;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  onSelectLocation: (locationId: string) => void;
  onReady?: () => void;
}

const TOWN = townLayoutJson as unknown as TownLayout;
const CHARACTER = characterCoreJson as unknown as CharacterCore;
const PALETTE = TOWN.palette;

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
  },
  thought: "De schemering valt over de Hollow.",
  speech: null,
  feeling: { mood: 0.2, energy: 0.7, words: "kalm en wakker" },
  needs: { rest: 0.15, curiosity: 0.45, social: 0.3, expression: 0.35, quiet: 0.2 },
  world: {
    day: 1,
    minute: 1080,
    clock: "18:00",
    phase: "active",
    weather: "schemer",
    sleeping: false,
    time_scale: 4.7,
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
    world: { ...FALLBACK_NOW.world, ...now.world },
    position: { ...FALLBACK_NOW.position, ...now.position },
    companion: now.companion ?? fallbackCompanion,
  };
}

/**
 * Volledige 3D-scene van Alder's Hollow.
 * Krijgt de live snapshot via props en doet zelf geen API-calls.
 * Locaties komen rechtstreeks uit apps/server/config/town-layout.json.
 */
export default function TownScene({
  now,
  cameraMode,
  onCameraModeChange: _onCameraModeChange,
  onSelectLocation,
  onReady,
}: TownSceneProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<TownCameraController | null>(null);
  const nowRef = useRef<NowResponse>(now);
  const modeRef = useRef<CameraMode>(cameraMode);
  const callbacksRef = useRef({ onSelectLocation, onReady });
  const [webglError, setWebglError] = useState<string | null>(null);

  nowRef.current = now;
  modeRef.current = cameraMode;
  callbacksRef.current.onSelectLocation = onSelectLocation;
  callbacksRef.current.onReady = onReady;

  // Wisselen van camerastand zonder de scene opnieuw op te bouwen.
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    const snap = normalizeNow(nowRef.current, FALLBACK_COMPANION);
    controller.setMode(cameraMode, new THREE.Vector3(snap.position.x, snap.position.y, snap.position.z));
    const canvas = canvasRef.current;
    if (canvas && !controller.isDragging() && cameraMode === "walk") canvas.style.cursor = "crosshair";
    if (canvas && !controller.isDragging() && cameraMode !== "walk") canvas.style.cursor = "grab";
  }, [cameraMode]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    setWebglError(null);
    let readySignalled = false;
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

    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 190);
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

    const alder = createAlderMesh(CHARACTER, PALETTE.dither_color_levels || 6);
    scene.add(alder.group);

    const tik = createTikMesh(CHARACTER, PALETTE.dither_color_levels || 6);
    scene.add(tik.group);

    const controller = new TownCameraController(camera, canvas);
    controllerRef.current = controller;
    controller.setMode(modeRef.current, new THREE.Vector3(initialSnap.position.x, initialSnap.position.y, initialSnap.position.z));
    if (modeRef.current === "follow") {
      // SetMode doet niets als de stand al 'follow' is; zet de camera direct goed.
      camera.position.set(8.1, 8.2, -0.7);
      camera.lookAt(initialSnap.position.x, 1.5, initialSnap.position.z);
    }
    canvas.style.cursor = modeRef.current === "walk" ? "crosshair" : "grab";

    alder.update(initialSnap, 0, 0);
    tik.update(initialSnap.companion, 0, 0);

    /* ------------------------------ Raycasting ------------------------------ */
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoverId: string | null = null;
    let downX = 0;
    let downY = 0;
    let downTime = 0;
    let contextLost = false;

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

    const onPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      downX = event.clientX;
      downY = event.clientY;
      downTime = performance.now();
    };

    const onPointerUp = (event: PointerEvent): void => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const moved = Math.hypot(event.clientX - downX, event.clientY - downY);
      if (moved > 7 || performance.now() - downTime > 750) return;
      const id = pickLocation(event.clientX, event.clientY);
      if (id) callbacksRef.current.onSelectLocation(id);
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerType === "touch" || controller.isDragging()) return;
      const id = pickLocation(event.clientX, event.clientY);
      if (id !== hoverId) {
        hoverId = id;
        world.setHover(id);
        canvas.style.cursor = id ? "pointer" : modeRef.current === "walk" ? "crosshair" : "grab";
      }
    };

    const onPointerLeave = (): void => {
      if (hoverId !== null) {
        hoverId = null;
        world.setHover(null);
      }
      if (!controller.isDragging()) {
        canvas.style.cursor = modeRef.current === "walk" ? "crosshair" : "grab";
      }
    };

    const onContextLost = (event: Event): void => {
      event.preventDefault();
      contextLost = true;
      setWebglError("De 3D-weergave viel onverwacht weg. Herlaad de pagina om de Hollow opnieuw te openen.");
      signalReady();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("webglcontextlost", onContextLost);

    /*
     * Compatibiliteit met de HUD-laag van de homepagina: die legt op desktop
     * een transparante wrapper over het canvas. Events die precies op die lege
     * wrapper landen, geven we door aan de camera en raycast; knoppen en panels
     * (die zelf pointer-events krijgen) blijven gewoon van de HUD.
     */
    const isInertHudOverlay = (target: EventTarget | null): target is HTMLElement => {
      if (!(target instanceof HTMLElement)) return false;
      const cl = target.classList;
      return (
        cl.contains("pointer-events-auto") &&
        cl.contains("relative") &&
        cl.contains("h-full") &&
        cl.contains("w-full")
      );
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
    const setOverlayCursor = (el: HTMLElement, id: string | null): void => {
      el.style.cursor = id ? "pointer" : modeRef.current === "walk" ? "crosshair" : "grab";
    };

    const onWindowPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!isInertHudOverlay(event.target) || !pointInCanvas(event.clientX, event.clientY)) return;
      controller.handleExternalPointerDown(event);
      onPointerDown(event);
    };

    const onWindowPointerMove = (event: PointerEvent): void => {
      if (!pointInCanvas(event.clientX, event.clientY)) {
        if (hoverId !== null) {
          hoverId = null;
          world.setHover(null);
        }
        return;
      }
      if (!isInertHudOverlay(event.target)) return;
      if (event.pointerType !== "touch" && controller.isDragging()) {
        controller.handleExternalPointerMove(event);
        return;
      }
      if (event.pointerType === "touch") return;
      const id = pickLocation(event.clientX, event.clientY);
      setOverlayCursor(event.target, id);
      if (id !== hoverId) {
        hoverId = id;
        world.setHover(id);
      }
    };

    const onWindowPointerUp = (event: PointerEvent): void => {
      if (!isInertHudOverlay(event.target)) return;
      controller.handleExternalPointerUp(event);
      onPointerUp(event);
      if (event.pointerType !== "touch") {
        const id = pickLocation(event.clientX, event.clientY);
        setOverlayCursor(event.target, id);
      }
    };

    const onWindowWheel = (event: WheelEvent): void => {
      if (!isInertHudOverlay(event.target) || !pointInCanvas(event.clientX, event.clientY)) return;
      controller.handleExternalWheel(event);
    };

    window.addEventListener("pointerdown", onWindowPointerDown, true);
    window.addEventListener("pointermove", onWindowPointerMove, true);
    window.addEventListener("pointerup", onWindowPointerUp, true);
    window.addEventListener("pointercancel", onWindowPointerUp, true);
    window.addEventListener("wheel", onWindowWheel, { capture: true, passive: false });

    /* ------------------------------- Resize -------------------------------- */
    const resize = (): void => {
      const width = container.clientWidth || 0;
      const height = container.clientHeight || 0;
      if (width < 2 || height < 2) return;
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
    const alderVec = new THREE.Vector3(initialSnap.position.x, initialSnap.position.y, initialSnap.position.z);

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

      world.update(dt, elapsed, snap.world.minute);
      alder.update(snap, dt, elapsed);
      tik.update(snap.companion ?? FALLBACK_COMPANION, dt, elapsed);

      alderVec.set(snap.position.x, snap.position.y, snap.position.z);
      controller.update(dt, alderVec);

      renderer.render(scene, camera);
      if (firstFrame) {
        firstFrame = false;
        signalReady();
      }
    };
    raf = requestAnimationFrame(frame);

    /* ------------------------------- Cleanup ------------------------------- */
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      window.removeEventListener("pointerdown", onWindowPointerDown, true);
      window.removeEventListener("pointermove", onWindowPointerMove, true);
      window.removeEventListener("pointerup", onWindowPointerUp, true);
      window.removeEventListener("pointercancel", onWindowPointerUp, true);
      window.removeEventListener("wheel", onWindowWheel, true);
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
        aria-label="3D-wereld van Alder's Hollow: een low-poly stadje in de nacht"
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          touchAction: "pan-y",
          outline: "none",
          userSelect: "none",
        }}
      />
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
