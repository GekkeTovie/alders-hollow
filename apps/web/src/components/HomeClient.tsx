"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { InventoryResponse, NowResponse } from "@alders-hollow/shared";
import { ApiError, fetchInventory, getVisitorId, postVisitorPoint } from "@/lib/api";
import { locationName, locationShortName } from "@/lib/config";
import { errorMessage } from "@/lib/format";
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
  DEFAULT_AMBIENT_VOLUME,
  WeatherAudio,
  readAmbientVolume,
  readWeatherSoundPreference,
  writeAmbientVolume,
  writeWeatherSoundPreference,
} from "@/lib/weatherAudio";
import {
  cameraModeForShortcut,
  cameraModeLabel,
  cycleCameraMode,
  nextFocusRequest,
  pointTarget,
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
import { HandsPanel } from "./HandsPanel";
import { LetterBoardPanel } from "./LetterBoardPanel";
import { WorkbenchPanel } from "./WorkbenchPanel";
import { NestPanel } from "./NestPanel";
import { NotebookPanel } from "./NotebookPanel";
import { CarePanel } from "./CarePanel";
import { CareHudAlert } from "./CareHudAlert";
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
import { AlderNowCard, CurrentVoice, HudToolButton, MobileNowCard, NeedsBoard, doingText } from "./WorldHud";
import { cn } from "./Ui";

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
    "world-tool group pointer-events-auto relative inline-flex h-11 w-11 items-center justify-center rounded-full",
    active && "border-hollow-lantern/60 bg-hollow-lantern/20 text-hollow-lantern",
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

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

const DESKTOP_HINTS = ["WASD to walk", "drag to look", "E to interact", "right-click panels", "C camera", "F fullscreen", "M map", "H hide UI"];

const ToolButton = HudToolButton;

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
    worldPropsTick,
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
  const [visitorId, setVisitorId] = useState("");
  const [handsOpen, setHandsOpen] = useState(false);
  const [letterOpen, setLetterOpen] = useState(false);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [nestOpen, setNestOpen] = useState(false);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [careOpen, setCareOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [joystick, setJoystick] = useState<JoystickVector | null>(null);
  const [pointCooldownUntil, setPointCooldownUntil] = useState(0);
  const [pointNote, setPointNote] = useState<string | null>(null);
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
  const [ambientVolume, setAmbientVolume] = useState(DEFAULT_AMBIENT_VOLUME);
  const audioRef = useRef<WeatherAudio | null>(null);

  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const lastViewerPushRef = useRef(-1);
  const lastJoystickPushRef = useRef(0);
  const isImmersive = isFullscreen || focusMode;

  useEffect(() => {
    setVisitorId(getVisitorId());
  }, []);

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

  const handleAmbientVolumeChange = useCallback((volume: number) => {
    setAmbientVolume(volume);
    writeAmbientVolume(volume);
  }, []);

  useEffect(() => {
    setWeatherSound(readWeatherSoundPreference());
    setAmbientVolume(readAmbientVolume());
  }, []);

  useEffect(() => {
    if (!weatherSound) {
      audioRef.current?.setEnabled(false);
      return;
    }
    if (!audioRef.current) audioRef.current = new WeatherAudio(ambientVolume);
    const audio = audioRef.current;
    audio.setVolume(ambientVolume);
    audio.setEnabled(true);
    const resume = () => audio.resume();
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
    return () => {
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    };
  }, [weatherSound, ambientVolume]);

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

  const pointCooldownSec = Math.max(0, Math.ceil((pointCooldownUntil - nowMs) / 1000));
  const handlePoint = useCallback(async () => {
    if (!viewerState || pointCooldownSec > 0) return;
    const target = pointTarget(viewerState, 4);
    try {
      const result = await postVisitorPoint({ x: target.x, z: target.z });
      setPointCooldownUntil(Date.now() + (result.cooldown_ms ?? 6000));
      setPointNote(result.place ? `Pointed near ${result.place}` : "Pointed at the ground");
      window.dispatchEvent(new CustomEvent("alder:visitor-point", { detail: { x: target.x, z: target.z } }));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.retryAfterSeconds) setPointCooldownUntil(Date.now() + err.retryAfterSeconds * 1000);
        setPointNote(err.code === "ZONE_LOCKED" ? "That place is still closed." : errorMessage(err));
      } else {
        setPointNote(errorMessage(err));
      }
    }
  }, [viewerState, pointCooldownSec]);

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
    setHandsOpen(false);
    setWorkbenchOpen(false);
    setNestOpen(false);
    setNotebookOpen(false);
    setCareOpen(false);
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
        className="pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(120%_95%_at_50%_48%,transparent_55%,rgba(5,8,14,0.5)_100%)]"
        aria-hidden="true"
      />

      {now ? (
        <>
          {/* Desktop left column: clock, what Alder is doing, needs, current thought and speech */}
          <div
            className={cn(
              "no-scrollbar pointer-events-none absolute bottom-4 left-4 top-4 z-30 hidden w-[312px] flex-col gap-2.5 overflow-y-auto p-0.5 lg:flex xl:w-[330px]",
              chromeHidden && "lg:hidden",
            )}
            aria-hidden={chromeHidden}
          >
            <DayNightClock now={now} connected={connected} transport={transport} className="!w-full shrink-0" />
            <AlderNowCard
              now={now}
              nowMs={nowMs}
              cameraMode={cameraMode}
              onCycleCamera={() => setCameraMode((mode) => cycleCameraMode(mode))}
              onOpenShrine={openShrine}
              className="shrink-0"
            />
            <NeedsBoard now={now} />
            <CurrentVoice now={now} liveSpeech={liveSpeech} nowMs={nowMs} />
            {visitorId ? (
              <WorkbenchPanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                className="shrink-0"
              />
            ) : null}
            {visitorId ? (
              <NestPanel
                visitorId={visitorId}
                viewerState={viewerState}
                worldPropsTick={worldPropsTick}
                className="shrink-0"
              />
            ) : null}
            {visitorId ? (
              <NotebookPanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                className="shrink-0"
              />
            ) : null}
            {visitorId ? (
              <CarePanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                className="shrink-0"
              />
            ) : null}
          </div>

          {/* Desktop right column: wordmark, tools and the log */}
          <div
            className={cn(
              "pointer-events-none absolute bottom-4 right-[58px] top-4 z-30 hidden w-[346px] flex-col gap-2.5 lg:flex",
              chromeHidden && "lg:hidden",
            )}
            aria-hidden={chromeHidden}
          >
            <div className="pointer-events-auto flex items-center justify-between gap-2">
              <p className="font-display text-[17px] leading-none text-hollow-parchment drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]">
                Alder&apos;s Hollow
              </p>
              <div className="flex items-center gap-1.5">
                <ToolButton
                  testId="world-point"
                  label={pointCooldownSec > 0 ? `Point again in ${pointCooldownSec}s` : "Point at the ground in front of you"}
                  onClick={() => {
                    void handlePoint();
                  }}
                  disabled={!viewerState || pointCooldownSec > 0}
                >
                  <Icon name="ring" />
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
                <ToolButton
                  testId="world-desktop-menu"
                  label={panelOpen ? "Close panels" : "Open panels"}
                  pressed={panelOpen}
                  onClick={() => openPanel(panel === "menu" ? null : "menu")}
                >
                  <Icon name="menu" />
                </ToolButton>
              </div>
            </div>

            {visitorId ? (
              <HandsPanel
                visitorId={visitorId}
                viewerState={viewerState}
                worldPropsTick={worldPropsTick}
                className="shrink-0"
              />
            ) : null}
            {visitorId ? (
              <LetterBoardPanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                className="shrink-0"
              />
            ) : null}

            <div className="world-card pointer-events-auto flex min-h-0 flex-1 flex-col rounded-[20px] p-3">
              <VoiceLog className="min-h-0 flex-1" now={now} feed={feed} liveSpeech={liveSpeech} nowMs={nowMs} showCurrent={false} />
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
              <RailButton
                testId="rail-crafting"
                label="Crafting & Trade"
                icon="hammer"
                active={panel === "crafting"}
                onClick={() => openPanel(panel === "crafting" ? null : "crafting")}
              />
            </nav>
          ) : null}

          {/* Mobile clock and Alder card */}
          {!chromeHidden ? (
            <>
              <div className="pointer-events-none absolute left-3 top-3 z-40 w-[178px] lg:hidden">
                <DayNightClock now={now} connected={connected} transport={transport} className="!w-full" />
              </div>
              <MobileNowCard
                now={now}
                nowMs={nowMs}
                liveSpeech={liveSpeech}
                onOpenBehavior={() => openPanel(panel === "behavior" ? null : "behavior")}
                onOpenLog={() => openPanel(panel === "log" ? null : "log")}
                className="pointer-events-auto absolute left-3 right-3 top-[122px] z-30 lg:hidden"
              />
            </>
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
              <div className="world-card pointer-events-auto grid grid-cols-10 gap-0.5 rounded-[18px] p-1.5">
                {[
                  { id: "behavior" as const, label: "Now", icon: "spark", testId: "mobile-drawer-behavior" },
                  { id: "stats" as const, label: "Needs", icon: "stats", testId: "mobile-drawer-needs" },
                  { id: "log" as const, label: "Log", icon: "log", testId: "mobile-drawer-log" },
                  { id: "menu" as const, label: "Menu", icon: "menu", testId: "mobile-menu-button" },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={item.testId}
                    aria-pressed={panel === item.id || (item.id === "menu" && panel !== null && panel !== "behavior" && panel !== "stats" && panel !== "log")}
                    onClick={() => openPanel(panel === item.id ? null : item.id)}
                    className={cn(
                      "inline-flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-[13px] text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                      panel === item.id
                        ? "bg-hollow-lantern/20 text-hollow-lantern"
                        : "text-white/65 hover:bg-white/[0.06]",
                    )}
                  >
                    <Icon name={item.icon} className="h-4 w-4" />
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="mobile-letter-button"
                  aria-pressed={letterOpen}
                  onClick={() => {
                    setPanel(null);
                    setMapOpen(false);
                    setHandsOpen(false);
                    setWorkbenchOpen(false);
                    setNestOpen(false);
                    setNotebookOpen(false);
                    setCareOpen(false);
                    setLetterOpen((value) => !value);
                  }}
                  className={cn(
                    "inline-flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-[13px] text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    letterOpen
                      ? "bg-hollow-lantern/20 text-hollow-lantern"
                      : "text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <Icon name="feather" className="h-4 w-4" />
                  Letters
                </button>
                <button
                  type="button"
                  data-testid="mobile-hands-button"
                  aria-pressed={handsOpen}
                  onClick={() => {
                    setPanel(null);
                    setMapOpen(false);
                    setLetterOpen(false);
                    setWorkbenchOpen(false);
                    setNestOpen(false);
                    setNotebookOpen(false);
                    setCareOpen(false);
                    setHandsOpen((value) => !value);
                  }}
                  className={cn(
                    "inline-flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-[13px] text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    handsOpen
                      ? "bg-hollow-lantern/20 text-hollow-lantern"
                      : "text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <Icon name="satchel" className="h-4 w-4" />
                  Hands
                </button>
                <button
                  type="button"
                  data-testid="mobile-workbench-button"
                  aria-pressed={workbenchOpen}
                  onClick={() => {
                    setPanel(null);
                    setMapOpen(false);
                    setLetterOpen(false);
                    setHandsOpen(false);
                    setNestOpen(false);
                    setNotebookOpen(false);
                    setCareOpen(false);
                    setWorkbenchOpen((value) => !value);
                  }}
                  className={cn(
                    "inline-flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-[13px] text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    workbenchOpen
                      ? "bg-hollow-lantern/20 text-hollow-lantern"
                      : "text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <Icon name="hammer" className="h-4 w-4" />
                  Bench
                </button>
                <button
                  type="button"
                  data-testid="mobile-nest-button"
                  aria-pressed={nestOpen}
                  onClick={() => {
                    setPanel(null);
                    setMapOpen(false);
                    setLetterOpen(false);
                    setHandsOpen(false);
                    setWorkbenchOpen(false);
                    setNotebookOpen(false);
                    setCareOpen(false);
                    setNestOpen((value) => !value);
                  }}
                  className={cn(
                    "inline-flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-[13px] text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    nestOpen
                      ? "bg-hollow-lantern/20 text-hollow-lantern"
                      : "text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <Icon name="gift" className="h-4 w-4" />
                  Nest
                </button>
                <button
                  type="button"
                  data-testid="mobile-notebook-button"
                  aria-pressed={notebookOpen}
                  onClick={() => {
                    setPanel(null);
                    setMapOpen(false);
                    setLetterOpen(false);
                    setHandsOpen(false);
                    setWorkbenchOpen(false);
                    setNestOpen(false);
                    setCareOpen(false);
                    setNotebookOpen((value) => !value);
                  }}
                  className={cn(
                    "inline-flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-[13px] text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    notebookOpen
                      ? "bg-hollow-lantern/20 text-hollow-lantern"
                      : "text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <Icon name="book" className="h-4 w-4" />
                  Notes
                </button>
                <button
                  type="button"
                  data-testid="mobile-care-button"
                  aria-pressed={careOpen}
                  onClick={() => {
                    setPanel(null);
                    setMapOpen(false);
                    setLetterOpen(false);
                    setHandsOpen(false);
                    setWorkbenchOpen(false);
                    setNestOpen(false);
                    setNotebookOpen(false);
                    setCareOpen((value) => !value);
                  }}
                  className={cn(
                    "inline-flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-[13px] text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    careOpen
                      ? "bg-hollow-lantern/20 text-hollow-lantern"
                      : "text-white/65 hover:bg-white/[0.06]",
                  )}
                >
                  <Icon name="cup" className="h-4 w-4" />
                  Care
                </button>
              </div>
            </div>
          ) : null}

          {handsOpen && visitorId && !chromeHidden ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-2 right-2 z-50 lg:hidden">
              <HandsPanel
                visitorId={visitorId}
                viewerState={viewerState}
                worldPropsTick={worldPropsTick}
                variant="mobile"
                onClose={() => setHandsOpen(false)}
                className="max-h-[62vh] overflow-y-auto"
              />
            </div>
          ) : null}

          {letterOpen && visitorId && !chromeHidden ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-2 right-2 z-50 lg:hidden">
              <LetterBoardPanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                variant="mobile"
                onClose={() => setLetterOpen(false)}
                className="max-h-[62vh] overflow-y-auto"
              />
            </div>
          ) : null}

          {workbenchOpen && visitorId && !chromeHidden ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-2 right-2 z-50 lg:hidden">
              <WorkbenchPanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                variant="mobile"
                onClose={() => setWorkbenchOpen(false)}
                className="max-h-[62vh] overflow-y-auto"
              />
            </div>
          ) : null}

          {nestOpen && visitorId && !chromeHidden ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-2 right-2 z-50 lg:hidden">
              <NestPanel
                visitorId={visitorId}
                viewerState={viewerState}
                worldPropsTick={worldPropsTick}
                variant="mobile"
                onClose={() => setNestOpen(false)}
                className="max-h-[62vh] overflow-y-auto"
              />
            </div>
          ) : null}

          {notebookOpen && visitorId && !chromeHidden ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-2 right-2 z-50 lg:hidden">
              <NotebookPanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                variant="mobile"
                onClose={() => setNotebookOpen(false)}
                className="max-h-[62vh] overflow-y-auto"
              />
            </div>
          ) : null}

          {careOpen && visitorId && !chromeHidden ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-2 right-2 z-50 lg:hidden">
              <CarePanel
                visitorId={visitorId}
                worldPropsTick={worldPropsTick}
                variant="mobile"
                onClose={() => setCareOpen(false)}
                className="max-h-[62vh] overflow-y-auto"
              />
            </div>
          ) : null}

          {/* Mobile camera and zoom controls */}
          {!chromeHidden && !mapOpen ? (
            <div className="pointer-events-auto absolute bottom-[5.6rem] right-2 z-30 flex flex-col items-center gap-1.5 lg:hidden">
              <span className="rounded-full bg-[#080d16]/75 px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-white/50 backdrop-blur-md">
                {cameraModeLabel(cameraMode)}
              </span>
              <ToolButton
                testId="world-point-mobile"
                label={pointCooldownSec > 0 ? `Point again in ${pointCooldownSec}s` : "Point at the ground in front of you"}
                onClick={() => {
                  void handlePoint();
                }}
                disabled={!viewerState || pointCooldownSec > 0}
              >
                <Icon name="ring" />
              </ToolButton>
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
            <div className="world-touch-only pointer-events-auto absolute bottom-[5.6rem] left-2 z-40">
              <TouchJoystick
                onChange={handleJoystick}
                hint={cameraMode === "first" ? "Drag to walk" : "Drag to move"}
              />
            </div>
          ) : null}

          {/* Contextual nearby actions */}
          {showNearbyAction && nearbyLocationId ? (
            <div className="pointer-events-none absolute bottom-[10.8rem] left-1/2 z-40 flex w-full max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 px-2 lg:bottom-[3.2rem]">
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

          {pointNote && !chromeHidden ? (
            <div className="pointer-events-none absolute left-1/2 top-4 z-50 -translate-x-1/2 rounded-full border border-hollow-lantern/35 bg-[#080d16]/90 px-3 py-1 text-[11px] text-hollow-lantern backdrop-blur-md">
              {pointNote}
            </div>
          ) : null}

          {/* Desktop bottom-center: active effects and key hints */}
          {!chromeHidden ? (
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 hidden max-w-[calc(100vw-760px)] -translate-x-1/2 flex-col items-center gap-1.5 lg:flex">
              {activeEffects.length > 0 ? (
                <div
                  aria-label="Active effects"
                  className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5"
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
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-[#e8d9b8]/10 bg-[#080c14]/55 px-3.5 py-1 text-[10px] text-white/45 backdrop-blur-md">
                {DESKTOP_HINTS.map((hint) => (
                  <span key={hint} className="whitespace-nowrap">
                    {hint}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {/* Mini-map */}
          {mapOpen && !chromeHidden ? (
            <div className="pointer-events-auto absolute right-2 top-[19.5rem] z-50 w-[min(320px,calc(100vw-1rem))] lg:right-[412px] lg:top-4 lg:w-[300px]">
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
            ambientVolume={ambientVolume}
            onAmbientVolumeChange={handleAmbientVolumeChange}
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

          {/* Short care HUD notice when thirst or hunger runs high */}
          <CareHudAlert worldPropsTick={worldPropsTick} />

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
          <p className="font-display text-2xl text-hollow-parchment">The Hollow is waking…</p>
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
