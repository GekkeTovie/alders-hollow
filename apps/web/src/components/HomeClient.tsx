"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { InventoryResponse, NowResponse } from "@alders-hollow/shared";
import { fetchInventory } from "@/lib/api";
import { locationName, locationShortName } from "@/lib/config";
import { clamp, errorMessage } from "@/lib/format";
import { useNowMs } from "@/lib/hooks";
import { useWorldSocket } from "@/lib/useWorldSocket";
import {
  readQualityPreference,
  resolveQuality,
  writeQualityPreference,
  type QualityLevel,
  type QualityPreference,
} from "@/lib/quality";
import { effectRemainingMs, formatRemaining } from "@/lib/v21Ui";
import {
  WeatherAudio,
  readWeatherSoundPreference,
  writeWeatherSoundPreference,
} from "@/lib/weatherAudio";
import {
  cameraModeForShortcut,
  cameraModeLabel,
  cycleCameraMode,
  nextFocusRequest,
  resolveWorldShortcut,
  type CameraMode,
  type FocusRequest,
  type InteriorInteractInfo,
  type JoystickVector,
  type ViewerState,
  type WorldContextMenuInfo,
} from "@/lib/worldControls";
import { ActionToasts } from "./ActionToasts";
import { DayNightClock } from "./DayNightClock";
import { Icon } from "./Icon";
import { InventoryDrawer } from "./InventoryDrawer";
import { MiniMap } from "./MiniMap";
import { Modal } from "./Modal";
import { ShrineModal } from "./ShrineModal";
import { TouchJoystick } from "./TouchJoystick";
import { TownViewport } from "./TownViewport";
import { EffectBadge } from "./V21Bits";
import { VendingGiftModal } from "./VendingGiftModal";
import { VisitorPlaceAction } from "./VisitorPlaceAction";
import { VoiceLog } from "./VoiceLog";
import { WorldActionPanel } from "./WorldActionPanel";
import { WorldContextMenu, type PanelId, type PanelView } from "./WorldContextMenu";
import { WorldPanels } from "./WorldPanels";
import { Meter, cn } from "./Ui";

type ToolIconName =
  | "expand"
  | "collapse"
  | "map"
  | "eye"
  | "eyeOff"
  | "camera"
  | "menu"
  | "log"
  | "stats"
  | "zoomIn"
  | "zoomOut";

function ToolButton({
  testId,
  label,
  onClick,
  pressed,
  disabled,
  className,
  children,
}: {
  testId: string;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "pointer-events-auto inline-flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/55 disabled:cursor-not-allowed disabled:opacity-40",
        pressed
          ? "border-hollow-lantern/60 bg-hollow-lantern/20 text-hollow-lantern"
          : "border-white/12 bg-[#080d16]/80 text-white/70 hover:border-hollow-lantern/40 hover:text-hollow-parchment",
        className,
      )}
    >
      {children}
    </button>
  );
}

function RailButton({
  testId,
  label,
  icon,
  onClick,
  href,
  active,
  badge,
}: {
  testId: string;
  label: string;
  icon: string;
  onClick?: () => void;
  href?: string;
  active?: boolean;
  badge?: number | string;
}) {
  const className = cn(
    "group pointer-events-auto relative inline-flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/55",
    active
      ? "border-hollow-lantern/60 bg-hollow-lantern/20 text-hollow-lantern"
      : "border-white/12 bg-[#080d16]/80 text-white/70 hover:border-hollow-lantern/40 hover:text-hollow-parchment",
  );
  const inner = (
    <>
      <Icon name={icon} className="h-4 w-4" />
      <span className="pointer-events-none absolute right-full top-1/2 z-10 mr-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#080d16]/95 px-2 py-1 text-[10px] font-medium text-hollow-parchment shadow-lg group-hover:block group-focus-visible:block">
        {label}
      </span>
      {badge !== undefined && badge !== 0 ? (
        <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-hollow-lantern px-1 font-mono text-[8px] font-bold text-hollow-ink">
          {badge}
        </span>
      ) : null}
    </>
  );
  if (href) {
    return (
      <Link href={href} aria-label={label} title={label} data-testid={testId} className={className}>
        {inner}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      data-testid={testId}
      className={className}
    >
      {inner}
    </button>
  );
}

function doingText(now: NowResponse): string {
  if (!now.doing.action) return now.world.sleeping ? "Alder is asleep in The Roost" : "Alder is thinking quietly";
  return now.doing.label || "Alder is busy";
}

function focusRemaining(now: NowResponse, nowMs: number): string {
  const end = now.focus?.ends_at ? Date.parse(now.focus.ends_at) : NaN;
  if (!Number.isFinite(end)) return "";
  const sec = Math.max(0, Math.ceil((end - nowMs) / 1000));
  const minutes = Math.floor(sec / 60);
  return `${minutes}:${String(sec % 60).padStart(2, "0")}`;
}

function doingProgress(now: NowResponse, nowMs: number): number | null {
  if (typeof now.doing.progress_percent === "number" && Number.isFinite(now.doing.progress_percent)) {
    return clamp(now.doing.progress_percent / 100);
  }
  if (typeof now.doing.progress === "number" && Number.isFinite(now.doing.progress)) {
    return clamp(now.doing.progress);
  }
  if (!now.doing.started_at || !now.doing.ends_at) return null;
  const start = Date.parse(now.doing.started_at);
  const end = Date.parse(now.doing.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return clamp((nowMs - start) / (end - start));
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function ActionCard({
  now,
  nowMs,
  cameraMode,
  onCycleCamera,
  onOpenShrine,
}: {
  now: NowResponse;
  nowMs: number;
  cameraMode: CameraMode;
  onCycleCamera: () => void;
  onOpenShrine: () => void;
}) {
  const progress = doingProgress(now, nowMs);
  return (
    <div data-testid="action-card" className="panel pointer-events-auto min-w-0 p-3.5">
      <div className="flex items-center gap-2">
        <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden="true">
          <span className="relative inline-flex h-2 w-2 rounded-full bg-hollow-lantern" />
        </span>
        <p className="eyebrow">{now.world.sleeping ? "Alder is resting" : "Alder is doing"}</p>
      </div>
      <p className="mt-1.5 break-words font-display text-lg leading-snug text-hollow-parchment">{doingText(now)}</p>
      {now.focus ? (
        <div data-testid="focus-session" className="mt-1.5">
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-hollow-lantern/80">
            Focus · {now.focus.label} · {focusRemaining(now, nowMs)} left
          </p>
          <p className="mt-0.5 break-words text-[11px] leading-snug text-white/55">
            {now.focus.goal} · {now.focus.actions_completed} steps done
          </p>
        </div>
      ) : null}
      {now.tempo ? (
        <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">
          {now.doing.mode === "pause" ? (now.doing.micro?.rest ? "Rest pause" : "Pause") : now.focus ? "Focus" : "Tempo"} · {now.tempo.label} · {now.tempo.actions_last_hour}/{now.tempo.hourly_action_budget} per hour
        </p>
      ) : null}
      {progress !== null ? (
        <div className="mt-2.5">
          <Meter value={progress} tone={now.world.sleeping ? "parchment" : "amber"} />
          <p className="mt-1 text-right font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
            {Math.round(progress * 100)}% complete
          </p>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="world-camera-cycle"
          onClick={onCycleCamera}
          aria-label={`Switch camera (now ${cameraModeLabel(cameraMode)})`}
          title={`Switch camera (now ${cameraModeLabel(cameraMode)})`}
          className="btn-ghost min-h-[36px] !px-3 !py-1.5 !text-[11px]"
        >
          <Icon name="camera" className="h-3.5 w-3.5" />
          {cameraModeLabel(cameraMode)}
        </button>
        <button
          type="button"
          data-testid="world-open-shrine"
          onClick={onOpenShrine}
          className="btn-primary min-h-[36px] !px-3 !py-1.5 !text-[11px]"
        >
          Leave a note at the altar
          {now.active_offering_count > 0 ? ` · ${now.active_offering_count}` : ""}
        </button>
      </div>
    </div>
  );
}

const DESKTOP_HINTS = ["WASD move", "drag to look", "E interact", "right-click panels", "C camera", "F fullscreen", "M map", "H hide UI"];

export default function HomeClient() {
  const {
    now,
    feed,
    connected,
    transport,
    error,
    eventTick,
    liveSpeech,
    inventoryTick,
    toasts,
    dismissToast,
    refreshFeed,
    refreshNow,
    retry,
  } = useWorldSocket();
  const nowMs = useNowMs(true);

  const [cameraMode, setCameraMode] = useState<CameraMode>("first");
  const [shrineOpen, setShrineOpen] = useState(false);
  const [shrineUpdated, setShrineUpdated] = useState(0);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [objectPanelOpen, setObjectPanelOpen] = useState(false);
  const [nearbyLocationId, setNearbyLocationId] = useState<string | null>(null);
  const [viewerState, setViewerState] = useState<ViewerState | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [joystick, setJoystick] = useState<JoystickVector | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [panel, setPanel] = useState<PanelView | null>(null);
  const [contextMenu, setContextMenu] = useState<WorldContextMenuInfo | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [interiorInteract, setInteriorInteract] = useState<InteriorInteractInfo | null>(null);
  const [qualityPreference, setQualityPreference] = useState<QualityPreference>("auto");
  const [quality, setQuality] = useState<QualityLevel>("high");
  const [weatherSound, setWeatherSound] = useState(false);
  const audioRef = useRef<WeatherAudio | null>(null);

  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const lastViewerPushRef = useRef(-1);
  const lastJoystickPushRef = useRef(0);
  const isImmersive = isFullscreen || focusMode;

  useEffect(() => {
    const stored = readQualityPreference();
    setQualityPreference(stored);
    setQuality(resolveQuality(stored));
  }, []);

  const handleQualityChange = useCallback((next: QualityPreference) => {
    setQualityPreference(next);
    writeQualityPreference(next);
    setQuality(resolveQuality(next));
  }, []);

  const handleWeatherSoundChange = useCallback((enabled: boolean) => {
    setWeatherSound(enabled);
    writeWeatherSoundPreference(enabled);
  }, []);

  useEffect(() => {
    setWeatherSound(readWeatherSoundPreference());
  }, []);

  useEffect(() => {
    if (!weatherSound) {
      audioRef.current?.setEnabled(false);
      return;
    }
    if (!audioRef.current) audioRef.current = new WeatherAudio();
    const audio = audioRef.current;
    audio.setEnabled(true);
    const resume = () => audio.resume();
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
    return () => {
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    };
  }, [weatherSound]);

  useEffect(() => {
    if (!weatherSound || !now) return;
    audioRef.current?.update(now.world);
  }, [weatherSound, now]);

  useEffect(
    () => () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    },
    [],
  );

  const loadInventory = useCallback(async () => {
    setInventoryLoading(true);
    try {
      const next = await fetchInventory();
      setInventory(next);
      setInventoryError(null);
    } catch (err) {
      setInventoryError(errorMessage(err));
    } finally {
      setInventoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventory();
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadInventory();
    }, 25000);
    return () => window.clearInterval(timer);
  }, [loadInventory]);

  // Refresh the satchel when inventory or TRELLIS asset events arrive (including hot-swaps).
  useEffect(() => {
    if (inventoryTick === 0) return;
    const timer = window.setTimeout(() => {
      void loadInventory();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [inventoryTick, loadInventory]);

  const activeEffects = useMemo(
    () => (inventory?.active_effects ?? []).filter((effect) => effectRemainingMs(effect.expires_at, nowMs) > 0),
    [inventory, nowMs],
  );

  const exitImmersive = useCallback(() => {
    if (typeof document !== "undefined" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setFocusMode(false);
  }, []);

  const openShrine = useCallback(() => {
    // ShrineModal portals to document.body; leave fullscreen so the window is visible.
    exitImmersive();
    setObjectPanelOpen(false);
    setPanel(null);
    setContextMenu(null);
    setDrawerOpen(false);
    setShrineOpen(true);
  }, [exitImmersive]);

  useEffect(() => {
    const checkHash = () => {
      if (/^#offering-\d+$/.test(window.location.hash)) openShrine();
    };
    checkHash();
    window.addEventListener("hashchange", checkHash);
    return () => window.removeEventListener("hashchange", checkHash);
  }, [openShrine]);

  const openInventory = useCallback(() => {
    exitImmersive();
    setPanel(null);
    setContextMenu(null);
    setShrineOpen(false);
    setObjectPanelOpen(false);
    setMapOpen(false);
    setDrawerOpen(true);
  }, [exitImmersive]);

  const openGift = useCallback(() => {
    exitImmersive();
    setPanel(null);
    setContextMenu(null);
    setShrineOpen(false);
    setDrawerOpen(false);
    setObjectPanelOpen(false);
    setGiftOpen(true);
  }, [exitImmersive]);

  const handleSelectLocation = useCallback(
    (locationId: string) => {
      setPanel(null);
      setContextMenu(null);
      setSelectedLocationId(locationId);
      if (locationId === "shrine") {
        openShrine();
      } else if (locationId === "vending_contraption") {
        setObjectPanelOpen(false);
        openGift();
      } else {
        setObjectPanelOpen(true);
      }
    },
    [openShrine, openGift],
  );

  const closeShrine = useCallback(() => {
    setShrineOpen(false);
    setSelectedLocationId(null);
  }, []);

  const closeObjectPanel = useCallback(() => {
    setObjectPanelOpen(false);
    setSelectedLocationId(null);
  }, []);

  const handleOffered = useCallback(() => {
    setShrineUpdated((value) => value + 1);
    refreshFeed();
    refreshNow();
  }, [refreshFeed, refreshNow]);

  const handleViewerState = useCallback((state: ViewerState) => {
    setNearbyLocationId((previous) => (previous === state.nearbyLocationId ? previous : state.nearbyLocationId));
    const stamp = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (lastViewerPushRef.current >= 0 && stamp - lastViewerPushRef.current < 140) return;
    lastViewerPushRef.current = stamp;
    setViewerState(state);
  }, []);

  const handleJoystick = useCallback((vector: JoystickVector | null) => {
    if (!vector) {
      lastJoystickPushRef.current = 0;
      setJoystick(null);
      return;
    }
    const stamp = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (stamp - lastJoystickPushRef.current < 45) return;
    lastJoystickPushRef.current = stamp;
    setJoystick({ x: vector.x, y: vector.y });
  }, []);

  const requestFocusLocation = useCallback((locationId: string) => {
    setFocusRequest((previous) => nextFocusRequest(previous, "location", locationId));
  }, []);

  const requestFocusAlder = useCallback(() => {
    setCameraMode("follow");
    setFocusRequest((previous) => nextFocusRequest(previous, "alder"));
  }, []);

  const requestOverview = useCallback(() => {
    setCameraMode("orbit");
    setFocusRequest((previous) => nextFocusRequest(previous, "orbit"));
  }, []);

  const handleZoom = useCallback(
    (direction: "in" | "out") => {
      if (cameraMode === "first") return;
      const canvas = shellRef.current?.querySelector<HTMLCanvasElement>('[data-testid="town-scene"] canvas');
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: direction === "in" ? -140 : 140,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    [cameraMode],
  );

  const toggleFullscreen = useCallback(() => {
    const stage = shellRef.current;
    if (!stage || typeof document === "undefined") return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (focusMode) {
      exitImmersive();
      return;
    }
    if (typeof stage.requestFullscreen === "function" && document.fullscreenEnabled !== false) {
      void stage
        .requestFullscreen()
        .then(() => setIsFullscreen(true))
        .catch(() => setFocusMode(true));
    } else {
      setFocusMode(true);
    }
  }, [focusMode, exitImmersive]);

  const toggleChrome = useCallback(() => setChromeHidden((value) => !value), []);

  const openPanel = useCallback((view: PanelView | null) => {
    setContextMenu(null);
    setObjectPanelOpen(false);
    setMapOpen(false);
    setDrawerOpen(false);
    setPanel(view);
  }, []);

  const handleContextMenu = useCallback((info: WorldContextMenuInfo) => {
    setPanel(null);
    setObjectPanelOpen(false);
    setMapOpen(false);
    setDrawerOpen(false);
    setContextMenu(info);
  }, []);

  const showArtifactsFromLocation = useCallback(() => {
    setObjectPanelOpen(false);
    setSelectedLocationId(null);
    setMapOpen(false);
    setPanel("creations");
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = document.fullscreenElement === shellRef.current;
      setIsFullscreen(active);
      if (!active) setFocusMode(false);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (isTypingTarget(event.target)) return;
      if (shrineOpen || giftOpen || interiorInteract) return;

      if (event.key === "Escape") {
        if (contextMenu) {
          setContextMenu(null);
          event.preventDefault();
          return;
        }
        if (drawerOpen) {
          setDrawerOpen(false);
          event.preventDefault();
          return;
        }
        if (panel) {
          setPanel(null);
          event.preventDefault();
          return;
        }
        if (objectPanelOpen || selectedLocationId) {
          closeObjectPanel();
          event.preventDefault();
          return;
        }
        if (mapOpen) {
          setMapOpen(false);
          event.preventDefault();
          return;
        }
        if (chromeHidden) {
          setChromeHidden(false);
          event.preventDefault();
          return;
        }
        if (focusMode) {
          setFocusMode(false);
          event.preventDefault();
          return;
        }
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
          event.preventDefault();
        }
        return;
      }

      if (panel || drawerOpen) return;
      const shortcut = resolveWorldShortcut(event);
      if (!shortcut) return;
      if (shortcut === "escape") return;
      if (shortcut === "fullscreen") {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
      if (shortcut === "toggle-ui") {
        event.preventDefault();
        toggleChrome();
        return;
      }
      if (shortcut === "map") {
        event.preventDefault();
        setMapOpen((value) => !value);
        return;
      }
      if (shortcut === "interact") {
        const targetId = nearbyLocationId ?? selectedLocationId;
        if (targetId) {
          event.preventDefault();
          handleSelectLocation(targetId);
        }
        return;
      }
      if (shortcut === "cycle-camera") {
        event.preventDefault();
        setCameraMode((mode) => cycleCameraMode(mode));
        return;
      }
      const mode = cameraModeForShortcut(shortcut);
      if (mode) {
        event.preventDefault();
        setCameraMode(mode);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    chromeHidden,
    closeObjectPanel,
    contextMenu,
    drawerOpen,
    focusMode,
    giftOpen,
    handleSelectLocation,
    interiorInteract,
    mapOpen,
    nearbyLocationId,
    objectPanelOpen,
    panel,
    selectedLocationId,
    shrineOpen,
    toggleChrome,
    toggleFullscreen,
  ]);

  const activeLocationName = now ? locationShortName(now.position.location) : "the Hollow";
  const showNearbyAction = Boolean(
    now && !chromeHidden && !objectPanelOpen && !shrineOpen && !giftOpen && !panel && !drawerOpen && nearbyLocationId,
  );
  const artifactReloadKey = eventTick + shrineUpdated;
  const panelOpen = panel !== null;
  const satchelCount = inventory?.satchel.length ?? 0;

  return (
    <div
      ref={shellRef}
      data-testid="world-stage"
      data-fullscreen={isImmersive ? "true" : "false"}
      className="world-stage relative isolate h-[100dvh] w-screen max-w-[100vw] select-none overflow-hidden bg-[#060a11] text-hollow-parchment"
    >
      <h1 className="sr-only">Alder&apos;s Hollow — live 3D world of an alchemy owl at the edge of the internet</h1>

      <div className="absolute inset-0">
        <TownViewport
          now={now}
          quality={quality}
          cameraMode={cameraMode}
          onCameraModeChange={setCameraMode}
          onSelectLocation={handleSelectLocation}
          joystick={joystick}
          focusRequest={focusRequest}
          selectedLocationId={selectedLocationId}
          onViewerState={handleViewerState}
          onContextMenu={handleContextMenu}
          onInteriorInteract={(info) => {
            exitImmersive();
            setObjectPanelOpen(false);
            setPanel(null);
            setContextMenu(null);
            setDrawerOpen(false);
            setInteriorInteract(info);
          }}
        />
      </div>
      <div
        className="pointer-events-none absolute inset-0 z-10 bg-[linear-gradient(180deg,rgba(6,10,17,0.72)_0%,rgba(6,10,17,0.06)_22%,rgba(6,10,17,0.02)_62%,rgba(6,10,17,0.78)_100%)]"
        aria-hidden="true"
      />

      {now ? (
        <>
          {/* Desktop right column */}
          <div
            className={cn(
              "pointer-events-none absolute bottom-4 right-[56px] top-4 z-30 hidden w-[330px] flex-col gap-2.5 lg:flex",
              chromeHidden && "lg:hidden",
            )}
            aria-hidden={chromeHidden}
          >
            <div className="pointer-events-auto flex items-center justify-end gap-1.5">
              <ToolButton
                testId="world-desktop-menu"
                label={panelOpen ? "Close panels" : "Open panels"}
                pressed={panelOpen}
                onClick={() => openPanel(panel === "menu" ? null : "menu")}
              >
                <Icon name="menu" />
              </ToolButton>
              <ToolButton
                testId="world-map-toggle"
                label={mapOpen ? "Close map" : "Open map"}
                pressed={mapOpen}
                onClick={() => setMapOpen((value) => !value)}
              >
                <Icon name="map" />
              </ToolButton>
              <ToolButton
                testId="world-fullscreen-toggle"
                label={isImmersive ? "Exit fullscreen" : "Enter fullscreen"}
                pressed={isImmersive}
                onClick={toggleFullscreen}
              >
                <Icon name={isImmersive ? "collapse" : "expand"} />
              </ToolButton>
              <ToolButton testId="world-ui-toggle" label="Hide UI" onClick={toggleChrome}>
                <Icon name="eyeOff" />
              </ToolButton>
            </div>

            <ActionCard
              now={now}
              nowMs={nowMs}
              cameraMode={cameraMode}
              onCycleCamera={() => setCameraMode((mode) => cycleCameraMode(mode))}
              onOpenShrine={openShrine}
            />

            <div className="pointer-events-auto flex min-h-0 flex-1 flex-col rounded-2xl border border-white/10 bg-[#0c131f]/85 p-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.28)] backdrop-blur-md">
              <VoiceLog className="min-h-0 flex-1" now={now} feed={feed} liveSpeech={liveSpeech} nowMs={nowMs} />
            </div>
          </div>

          {/* Desktop right icon rail */}
          {!chromeHidden ? (
            <nav
              aria-label="World tools"
              data-testid="world-rail"
              className="absolute right-2 top-1/2 z-40 hidden -translate-y-1/2 flex-col items-center gap-1.5 lg:flex"
            >
              <RailButton
                testId="rail-about"
                label="About & facts"
                icon="info"
                active={panel === "facts"}
                onClick={() => openPanel(panel === "facts" ? null : "facts")}
              />
              <RailButton
                testId="rail-journal"
                label="Drawings & creations"
                icon="book"
                active={panel === "creations"}
                onClick={() => openPanel(panel === "creations" ? null : "creations")}
              />
              <RailButton
                testId="rail-profile"
                label="Character sheet"
                icon="user"
                active={panel === "sheet"}
                onClick={() => openPanel(panel === "sheet" ? null : "sheet")}
              />
              <RailButton
                testId="rail-offerings"
                label="Offering altar"
                icon="feather"
                badge={now.active_offering_count}
                onClick={openShrine}
              />
              <RailButton
                testId="rail-calendar"
                label="Stats & needs"
                icon="stats"
                active={panel === "stats"}
                onClick={() => openPanel(panel === "stats" ? null : "stats")}
              />
              <RailButton testId="rail-wants" label="Wants" icon="list" href="/wants" />
              <RailButton testId="rail-brain" label="Brain MRI" icon="brain" href="/brain" />
              <RailButton
                testId="rail-inventory"
                label="Satchel & Grimoire"
                icon="satchel"
                active={drawerOpen}
                badge={satchelCount}
                onClick={() => (drawerOpen ? setDrawerOpen(false) : openInventory())}
              />
            </nav>
          ) : null}

          {/* World clock: one instance, compact top-left on mobile, full column on desktop */}
          {!chromeHidden ? (
            <div className="pointer-events-none absolute left-3 top-3 z-40 w-[162px] lg:left-4 lg:top-4 lg:z-30 lg:w-[318px]">
              <DayNightClock now={now} connected={connected} transport={transport} className="!w-full" />
            </div>
          ) : null}

          {/* Mobile toolbar top-right */}
          {!chromeHidden ? (
            <div className="pointer-events-auto absolute right-2 top-3 z-40 flex items-center gap-1 lg:hidden">
              <ToolButton
                testId="world-map-toggle-mobile"
                label={mapOpen ? "Close map" : "Open map"}
                pressed={mapOpen}
                onClick={() => {
                  setMapOpen((value) => !value);
                }}
              >
                <Icon name="map" />
              </ToolButton>
              <ToolButton
                testId="world-inventory-toggle-mobile"
                label="Open satchel and grimoire"
                pressed={drawerOpen}
                onClick={() => (drawerOpen ? setDrawerOpen(false) : openInventory())}
              >
                <span className="relative">
                  <Icon name="satchel" />
                  {satchelCount > 0 ? (
                    <span className="absolute -right-1.5 -top-1.5 inline-flex h-3.5 min-w-[0.875rem] items-center justify-center rounded-full bg-hollow-lantern px-0.5 font-mono text-[7px] font-bold text-hollow-ink">
                      {satchelCount}
                    </span>
                  ) : null}
                </span>
              </ToolButton>
              <ToolButton
                testId="world-fullscreen-toggle-mobile"
                label={isImmersive ? "Exit fullscreen" : "Enter fullscreen"}
                pressed={isImmersive}
                onClick={toggleFullscreen}
              >
                <Icon name={isImmersive ? "collapse" : "expand"} />
              </ToolButton>
              <ToolButton testId="world-ui-toggle-mobile" label="Hide UI" onClick={toggleChrome}>
                <Icon name="eyeOff" />
              </ToolButton>
            </div>
          ) : null}

          {/* Mobile bottom bar */}
          {!chromeHidden ? (
            <div className="absolute inset-x-0 bottom-0 z-40 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
              <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[#080d16]/88 px-2 py-1.5 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => openPanel("behavior")}
                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl px-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
                  aria-label={`What Alder is doing: ${doingText(now)}`}
                >
                  <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden="true">
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-hollow-lantern" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-hollow-parchment/90">{doingText(now)}</span>
                    <span className="block truncate text-[10px] text-white/45">{activeLocationName}</span>
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-0.5">
                  {(
                    [
                      { id: "stats" as const, label: "Stats", icon: "stats" as ToolIconName, testId: "mobile-drawer-needs" },
                      { id: "log" as const, label: "Log", icon: "log" as ToolIconName, testId: "mobile-drawer-log" },
                    ]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={item.testId}
                      aria-pressed={panel === item.id}
                      onClick={() => openPanel(panel === item.id ? null : item.id)}
                      className={cn(
                        "inline-flex min-h-[44px] w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border text-[8px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                        panel === item.id
                          ? "border-hollow-lantern/55 bg-hollow-lantern/15 text-hollow-lantern"
                          : "border-transparent text-white/65 hover:bg-white/[0.05]",
                      )}
                    >
                      <Icon name={item.icon} className="h-4 w-4" />
                      {item.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="mobile-menu-button"
                    aria-pressed={panel === "menu"}
                    onClick={() => openPanel(panel === "menu" ? null : "menu")}
                    className={cn(
                      "inline-flex min-h-[44px] w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border text-[8px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                      panel !== null
                        ? "border-hollow-lantern/55 bg-hollow-lantern/15 text-hollow-lantern"
                        : "border-transparent text-white/65 hover:bg-white/[0.05]",
                    )}
                  >
                    <Icon name="menu" className="h-4 w-4" />
                    Menu
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Mobile camera and zoom controls */}
          {!chromeHidden && !mapOpen ? (
            <div className="pointer-events-auto absolute bottom-[4.9rem] right-2 z-30 flex flex-col items-center gap-1.5 lg:hidden">
              <span className="rounded-full bg-[#080d16]/75 px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-white/50 backdrop-blur-md">
                {cameraModeLabel(cameraMode)}
              </span>
              <ToolButton
                testId="world-camera-cycle-mobile"
                label={`Switch camera mode (now ${cameraModeLabel(cameraMode)})`}
                onClick={() => setCameraMode((mode) => cycleCameraMode(mode))}
              >
                <Icon name="camera" />
              </ToolButton>
              <ToolButton
                testId="world-zoom-in-mobile"
                label="Zoom in"
                onClick={() => handleZoom("in")}
                disabled={cameraMode === "first"}
              >
                <Icon name="zoomIn" />
              </ToolButton>
              <ToolButton
                testId="world-zoom-out-mobile"
                label="Zoom out"
                onClick={() => handleZoom("out")}
                disabled={cameraMode === "first"}
              >
                <Icon name="zoomOut" />
              </ToolButton>
            </div>
          ) : null}

          {/* Touch joystick */}
          {!chromeHidden ? (
            <div className="world-touch-only pointer-events-auto absolute bottom-[4.9rem] left-2 z-40">
              <TouchJoystick
                onChange={handleJoystick}
                hint={cameraMode === "first" ? "Drag to walk" : "Drag to move"}
              />
            </div>
          ) : null}

          {/* Contextual nearby actions */}
          {showNearbyAction && nearbyLocationId ? (
            <div className="pointer-events-none absolute bottom-[14.6rem] left-1/2 z-40 flex w-full max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 px-2 lg:bottom-[5.6rem]">
              <button
                type="button"
                data-testid="world-action-nearby"
                onClick={() => handleSelectLocation(nearbyLocationId)}
                className="pointer-events-auto inline-flex min-h-[44px] max-w-[190px] items-center gap-2 rounded-full border border-hollow-lantern/45 bg-[#080d16]/90 px-3.5 text-xs font-semibold text-hollow-lantern shadow-[0_8px_30px_rgba(0,0,0,0.4)] backdrop-blur-md transition hover:bg-hollow-lantern hover:text-hollow-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60"
              >
                <span className="truncate">{locationShortName(nearbyLocationId)}</span>
                <span className="hidden rounded-full border border-current px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] lg:inline">E</span>
              </button>
            </div>
          ) : null}

          {/* Desktop bottom-center: active effects, status pill, hints */}
          {!chromeHidden ? (
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 hidden -translate-x-1/2 flex-col items-center gap-1.5 lg:flex">
              {activeEffects.length > 0 ? (
                <div
                  aria-label="Active effects"
                  className="pointer-events-auto flex max-w-[min(430px,calc(100vw-800px))] flex-wrap items-center justify-center gap-1.5"
                >
                  {activeEffects.map((effect) => (
                    <EffectBadge
                      key={effect.id}
                      label={effect.label}
                      visualFx={effect.visual_fx}
                      remaining={formatRemaining(effectRemainingMs(effect.expires_at, nowMs))}
                    />
                  ))}
                </div>
              ) : null}
              <div className="flex items-center gap-2 rounded-full border border-white/10 bg-[#080d16]/60 px-3 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-white/40 backdrop-blur-md">
                {DESKTOP_HINTS.map((hint, index) => (
                  <span key={hint} className="inline-flex items-center gap-2">
                    {index > 0 ? <span aria-hidden="true" className="text-white/20">·</span> : null}
                    {hint}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {/* Mini-map */}
          {mapOpen && !chromeHidden ? (
            <div className="pointer-events-auto absolute right-2 top-[6.4rem] z-50 w-[min(320px,calc(100vw-1rem))] lg:right-[404px] lg:top-4 lg:w-[300px]">
              <MiniMap
                alderX={now.position.x}
                alderZ={now.position.z}
                viewer={viewerState}
                cameraMode={cameraMode}
                selectedLocationId={selectedLocationId}
                nearbyLocationId={nearbyLocationId}
                onPickLocation={(locationId) => {
                  requestFocusLocation(locationId);
                }}
                onFocusAlder={requestFocusAlder}
                onOverview={requestOverview}
                onClose={() => setMapOpen(false)}
              />
            </div>
          ) : null}

          {/* Object panel */}
          {objectPanelOpen && selectedLocationId && !chromeHidden && !drawerOpen ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-1/2 z-50 w-[min(340px,calc(100vw-1rem))] -translate-x-1/2 lg:bottom-6 lg:left-[352px] lg:translate-x-0">
              <WorldActionPanel
                locationId={selectedLocationId}
                nearby={nearbyLocationId === selectedLocationId}
                onClose={closeObjectPanel}
                onShowArtifacts={showArtifactsFromLocation}
                onSubmitted={() => {
                  refreshNow();
                  refreshFeed();
                }}
                onFocusLocation={(locationId) => {
                  requestFocusLocation(locationId);
                  closeObjectPanel();
                }}
                onFollowAlder={() => {
                  requestFocusAlder();
                  closeObjectPanel();
                }}
              />
            </div>
          ) : null}

          {/* Right-click menu */}
          {contextMenu ? (
            <WorldContextMenu
              info={contextMenu}
              onSelectPanel={(next: PanelId) => {
                setContextMenu(null);
                openPanel(next);
              }}
              onSelectLocation={(locationId) => {
                setContextMenu(null);
                handleSelectLocation(locationId);
              }}
              onOpenShrine={openShrine}
              onOpenInventory={openInventory}
              onOpenGift={openGift}
              onFollowAlder={() => {
                setContextMenu(null);
                requestFocusAlder();
              }}
              onClose={() => setContextMenu(null)}
            />
          ) : null}

          {/* Game panels */}
          <WorldPanels
            onOpenShrine={openShrine}
            view={panel}
            onSelect={setPanel}
            onClose={() => setPanel(null)}
            now={now}
            feed={feed}
            liveSpeech={liveSpeech}
            eventTick={artifactReloadKey}
            nowMs={nowMs}
            qualityPreference={qualityPreference}
            quality={quality}
            onQualityChange={handleQualityChange}
            weatherSound={weatherSound}
            onWeatherSoundChange={handleWeatherSoundChange}
          />

          {chromeHidden ? (
            <button
              type="button"
              data-testid="world-ui-toggle-show"
              onClick={toggleChrome}
              className="pointer-events-auto absolute right-3 top-3 z-50 inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/12 bg-[#080d16]/85 px-3 text-[11px] font-medium text-white/75 backdrop-blur-md transition hover:border-hollow-lantern/45 hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/55"
            >
              <Icon name="eye" className="h-4 w-4" />
              Show UI
            </button>
          ) : null}

          {/* Stacked action toasts */}
          <ActionToasts toasts={toasts} onDismiss={dismissToast} />

          {error ? (
            <div
              role="alert"
              className="pointer-events-auto absolute left-1/2 top-3 z-[90] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-rose-300/25 bg-[#1a0f14]/92 px-3 py-1.5 text-[11px] text-rose-100/90 backdrop-blur-md lg:left-1/2 lg:top-auto lg:bottom-24"
            >
              <span className="truncate">Connection hiccup: {error}</span>
              <button type="button" onClick={retry} className="shrink-0 underline underline-offset-2 hover:text-white">
                Retry
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[#060a11]/70 p-6 text-center">
          <p className="eyebrow">The Hollow is waking…</p>
          {error ? (
            <>
              <p className="max-w-sm text-sm leading-relaxed text-rose-100/80">{error}</p>
              <button type="button" onClick={retry} className="btn-ghost">
                Try again
              </button>
            </>
          ) : (
            <p className="max-w-xs text-xs leading-relaxed text-white/45">Loading the world state. One moment.</p>
          )}
        </div>
      )}

      <Modal
        open={interiorInteract !== null}
        onClose={() => setInteriorInteract(null)}
        title={interiorInteract ? locationName(interiorInteract.buildingId) : "Inside"}
        eyebrow={interiorInteract ? `Inside · ${interiorInteract.propName}` : "Inside"}
        maxWidth="max-w-lg"
      >
        {interiorInteract ? (
          <VisitorPlaceAction
            placeId={interiorInteract.buildingId}
            onSubmitted={() => {
              refreshNow();
              refreshFeed();
            }}
          />
        ) : null}
      </Modal>
      <ShrineModal open={shrineOpen} onClose={closeShrine} onOffered={handleOffered} />
      <VendingGiftModal
        open={giftOpen}
        onClose={() => setGiftOpen(false)}
        catalog={inventory?.catalog}
        onGifted={() => {
          void loadInventory();
          refreshNow();
        }}
      />
      <InventoryDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        inventory={inventory}
        loading={inventoryLoading}
        error={inventoryError}
        onRefresh={() => void loadInventory()}
        onOpenGift={() => {
          setDrawerOpen(false);
          setGiftOpen(true);
        }}
      />
    </div>
  );
}
