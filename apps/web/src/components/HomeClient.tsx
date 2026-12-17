"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { NowResponse } from "@alders-hollow/shared";
import { locationShortName } from "@/lib/config";
import { clamp, energyWord, moodWord, phaseLabel } from "@/lib/format";
import { energyPercent, moodPercent } from "@/lib/percent";
import { buildHudNeeds, missingSummary, speechVisible } from "@/lib/hud";
import { useNowMs } from "@/lib/hooks";
import { useWorldSocket } from "@/lib/useWorldSocket";
import {
  cameraModeForShortcut,
  cameraModeLabel,
  cycleCameraMode,
  nextFocusRequest,
  resolveWorldShortcut,
  type CameraMode,
  type FocusRequest,
  type JoystickVector,
  type ViewerState,
  type WorldContextMenuInfo,
} from "@/lib/worldControls";
import { DayNightClock } from "./DayNightClock";
import { HelpPanel } from "./HelpPanel";
import { MiniMap } from "./MiniMap";
import { ShrineModal } from "./ShrineModal";
import { TouchJoystick } from "./TouchJoystick";
import { TownViewport } from "./TownViewport";
import { VoiceLog } from "./VoiceLog";
import { WorldActionPanel } from "./WorldActionPanel";
import { WorldContextMenu, type PanelId, type PanelView } from "./WorldContextMenu";
import { WorldPanels } from "./WorldPanels";
import { Meter, cn } from "./Ui";

type IconName =
  | "expand"
  | "collapse"
  | "map"
  | "eye"
  | "eyeOff"
  | "camera"
  | "menu"
  | "help"
  | "log"
  | "stats"
  | "zoomIn"
  | "zoomOut";

function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  const common = {
    viewBox: "0 0 16 16",
    className,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    "aria-hidden": true,
  } as const;
  switch (name) {
    case "expand":
      return (
        <svg {...common}>
          <path d="M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "collapse":
      return (
        <svg {...common}>
          <path d="M2 6h4V2M14 6h-4V2M2 10h4v4M14 10h-4v4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "map":
      return (
        <svg {...common}>
          <path d="M2 4l4-2 4 2 4-2v10l-4 2-4-2-4 2V4z" strokeLinejoin="round" />
          <path d="M6 2v10M10 4v10" opacity="0.65" />
        </svg>
      );
    case "eye":
      return (
        <svg {...common}>
          <path d="M1.5 8c1.1-2.6 3.6-4.3 6.5-4.3s5.4 1.7 6.5 4.3c-1.1 2.6-3.6 4.3-6.5 4.3S2.6 10.6 1.5 8z" strokeLinejoin="round" />
          <circle cx="8" cy="8" r="1.9" />
        </svg>
      );
    case "eyeOff":
      return (
        <svg {...common}>
          <path
            d="M2 2l12 12M6.4 6.4a2.2 2.2 0 003.1 3.1M4.3 4.8C2.9 5.7 1.9 6.9 1.5 8c1.1 2.6 3.6 4.3 6.5 4.3 1 0 2-.2 2.8-.6M6.5 3.8c.5-.1 1-.1 1.5-.1 2.9 0 5.4 1.7 6.5 4.3-.3.8-.8 1.5-1.4 2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case "zoomIn":
    case "zoomOut":
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="4.6" />
          <path d="M10.5 10.5L14 14" strokeLinecap="round" />
          <path d="M5 7h4" strokeLinecap="round" />
          {name === "zoomIn" ? <path d="M7 5v4" strokeLinecap="round" /> : null}
        </svg>
      );
    case "camera":
      return (
        <svg {...common}>
          <path d="M2 5h3l1-2h4l1 2h3v8H2V5z" strokeLinejoin="round" />
          <circle cx="8" cy="9" r="2.2" />
        </svg>
      );
    case "menu":
      return (
        <svg {...common}>
          <path d="M2.5 4h11M2.5 8h11M2.5 12h11" strokeLinecap="round" />
        </svg>
      );
    case "help":
      return (
        <svg {...common}>
          <path d="M8 13.5c2.9 0 5.2-2.2 5.2-5S10.9 3.5 8 3.5 2.8 5.7 2.8 8.5s2.3 5 5.2 5z" strokeLinejoin="round" />
          <path d="M6.3 6.6a1.8 1.8 0 013.5.5c0 1.1-1.6 1.3-1.6 2.4" strokeLinecap="round" />
          <circle cx="8" cy="11.4" r="0.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "log":
      return (
        <svg {...common}>
          <path d="M3 4h10M3 8h7M3 12h9" strokeLinecap="round" />
        </svg>
      );
    case "stats":
      return (
        <svg {...common}>
          <path d="M3 13V8M8 13V3M13 13V6" strokeLinecap="round" strokeWidth="2" />
        </svg>
      );
  }
}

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

function doingText(now: NowResponse): string {
  if (!now.doing.action) return now.world.sleeping ? "Alder slaapt in De Roost" : "Alder denkt even na";
  return now.doing.label || "Alder is bezig";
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

function NeedsCard({ now, className }: { now: NowResponse; className?: string }) {
  const needs = buildHudNeeds(now.needs, now.need_meta);
  const missing = now.missing ?? [];
  const mood = moodPercent(now.feeling.mood);
  const energy = energyPercent(now.feeling.energy);
  return (
    <div
      data-testid="needs-card"
      className={cn("panel min-h-0 overflow-y-auto overscroll-contain p-3.5", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Gestel</p>
        <p className="font-mono text-[8px] uppercase tracking-[0.1em] text-white/30">0% tekort · 100% vervuld</p>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/55">
        <span>
          Stemming <span className="font-mono text-hollow-parchment">{mood}%</span>{" "}
          <span className="text-white/35">({moodWord(now.feeling.mood)})</span>
        </span>
        <span>
          Energie <span className="font-mono text-hollow-parchment">{energy}%</span>{" "}
          <span className="text-white/35">({energyWord(now.feeling.energy)})</span>
        </span>
      </div>
      {now.feeling.words ? (
        <p className="mt-1.5 break-words font-display text-[13px] italic text-hollow-parchment/65">“{now.feeling.words}”</p>
      ) : null}

      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 lg:grid-cols-1">
        {needs.map((need) => {
          const tone = need.missing ? "rose" : need.percent < 60 ? "amber" : "teal";
          return (
            <div key={need.key} className="min-w-0" title={need.missing ? `${need.label}: tekort` : need.label}>
              <div className="mb-1 flex items-baseline justify-between gap-1.5">
                <span className="truncate text-[11px] text-white/65">{need.label}</span>
                <span className={cn("shrink-0 font-mono text-[10px]", need.missing ? "text-rose-200/85" : "text-white/45")}>
                  {need.percent}%
                </span>
              </div>
              <Meter value={need.percent / 100} tone={tone} />
            </div>
          );
        })}
      </div>

      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.025] p-2.5">
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Wat Alder mist</p>
        {missing.length > 0 ? (
          <>
            <p className="mt-1 break-words text-[11px] leading-relaxed text-hollow-parchment/80">{missingSummary(missing)}</p>
            <ul className="mt-1.5 space-y-1">
              {missing.slice(0, 3).map((item) => (
                <li key={item.key} className="break-words text-[10px] leading-relaxed text-white/50">
                  <span className="text-hollow-parchment/75">{item.label}</span> ({item.percent}%) — “{item.speech}”
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-1 text-[11px] leading-relaxed text-white/50">{missingSummary(missing)}</p>
        )}
      </div>
    </div>
  );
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
  const speechOk = speechVisible(now.speech, now.speech_expires_at, nowMs);
  return (
    <div data-testid="action-card" className="panel pointer-events-auto min-w-0 p-3.5">
      <div className="flex items-center gap-2">
        <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden="true">
          <span className="relative inline-flex h-2 w-2 rounded-full bg-hollow-lantern" />
        </span>
        <p className="eyebrow">{now.world.sleeping ? "Alder rust" : "Alder doet nu"}</p>
      </div>
      <p className="mt-1.5 break-words font-display text-lg leading-snug text-hollow-parchment">{doingText(now)}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-white/45">
        <span>{locationShortName(now.position.location)}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-white/35">{phaseLabel(now.world.sleeping)}</span>
      </p>
      {progress !== null ? (
        <div className="mt-2.5">
          <Meter value={progress} tone={now.world.sleeping ? "parchment" : "amber"} />
          <p className="mt-1 text-right font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
            {Math.round(progress * 100)}% voltooid
          </p>
        </div>
      ) : null}
      {now.thought ? (
        <div className="mt-3 border-t border-white/10 pt-2.5">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/35">Gedachte</p>
          <p className="mt-1 break-words font-display text-[13px] italic leading-relaxed text-hollow-parchment/90">
            “{now.thought}”
          </p>
        </div>
      ) : null}
      {now.speech && speechOk ? (
        <div className="mt-2.5 rounded-xl rounded-bl-sm border border-hollow-lantern/25 bg-hollow-lantern/[0.08] px-3 py-2">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-hollow-lantern/70">Hardop</p>
          <p className="mt-0.5 break-words text-[13px] leading-relaxed text-hollow-parchment/90">“{now.speech}”</p>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="world-camera-cycle"
          onClick={onCycleCamera}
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
          Briefje voor de Shrine
          {now.active_offering_count > 0 ? ` · ${now.active_offering_count}` : ""}
        </button>
      </div>
    </div>
  );
}

const DESKTOP_HINTS = ["WASD lopen", "sleep kijken", "E interactie", "rechtsklik panelen", "C camera", "F scherm", "M kaart"];

export default function HomeClient() {
  const {
    now,
    feed,
    connected,
    transport,
    error,
    eventTick,
    helpTick,
    liveSpeech,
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
  const [mobileDrawer, setMobileDrawer] = useState<"needs" | "help" | "log" | null>(null);
  const [rightTab, setRightTab] = useState<"help" | "log">("help");

  const shellRef = useRef<HTMLDivElement | null>(null);
  const lastViewerPushRef = useRef(-1);
  const lastJoystickPushRef = useRef(0);
  const isImmersive = isFullscreen || focusMode;

  const exitImmersive = useCallback(() => {
    if (typeof document !== "undefined" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setFocusMode(false);
  }, []);

  const openShrine = useCallback(() => {
    // ShrineModal portalt naar document.body; verlaat fullscreen zodat het venster zichtbaar is.
    exitImmersive();
    setObjectPanelOpen(false);
    setPanel(null);
    setContextMenu(null);
    setMobileDrawer(null);
    setShrineOpen(true);
  }, [exitImmersive]);

  const handleSelectLocation = useCallback(
    (locationId: string) => {
      setPanel(null);
      setContextMenu(null);
      setMobileDrawer(null);
      setSelectedLocationId(locationId);
      if (locationId === "shrine") {
        openShrine();
      } else {
        setObjectPanelOpen(true);
      }
    },
    [openShrine],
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
    setMobileDrawer(null);
    setObjectPanelOpen(false);
    setMapOpen(false);
    setPanel(view);
  }, []);

  const toggleMobileDrawer = useCallback((drawer: "needs" | "help" | "log") => {
    setPanel(null);
    setContextMenu(null);
    setObjectPanelOpen(false);
    setMobileDrawer((current) => (current === drawer ? null : drawer));
  }, []);

  const handleContextMenu = useCallback((info: WorldContextMenuInfo) => {
    setPanel(null);
    setMobileDrawer(null);
    setObjectPanelOpen(false);
    setMapOpen(false);
    setContextMenu(info);
  }, []);

  const showArtifactsFromLocation = useCallback(() => {
    setObjectPanelOpen(false);
    setSelectedLocationId(null);
    setMobileDrawer(null);
    setMapOpen(false);
    setPanel("creations");
  }, []);

  const showLogFromLocation = useCallback(() => {
    setObjectPanelOpen(false);
    setSelectedLocationId(null);
    setContextMenu(null);
    setMapOpen(false);
    setRightTab("log");
    setMobileDrawer("log");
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
      if (shrineOpen) return;

      if (event.key === "Escape") {
        if (contextMenu) {
          setContextMenu(null);
          event.preventDefault();
          return;
        }
        if (panel) {
          setPanel(null);
          event.preventDefault();
          return;
        }
        if (mobileDrawer) {
          setMobileDrawer(null);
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

      if (panel) return;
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
    focusMode,
    handleSelectLocation,
    mapOpen,
    mobileDrawer,
    nearbyLocationId,
    objectPanelOpen,
    panel,
    selectedLocationId,
    shrineOpen,
    toggleChrome,
    toggleFullscreen,
  ]);

  const activeLocationName = now ? locationShortName(now.position.location) : "de Hollow";
  const showNearbyAction = Boolean(now && !chromeHidden && !objectPanelOpen && !shrineOpen && !panel && !mobileDrawer && nearbyLocationId);
  const artifactReloadKey = eventTick + shrineUpdated;
  const panelOpen = panel !== null;

  return (
    <div
      ref={shellRef}
      data-testid="world-stage"
      data-fullscreen={isImmersive ? "true" : "false"}
      className="world-stage relative isolate h-[100dvh] w-screen max-w-[100vw] select-none overflow-hidden bg-[#060a11] text-hollow-parchment"
    >
      <h1 className="sr-only">Alder&apos;s Hollow — live 3D-wereld van een alchemie-uil aan de rand van het internet</h1>

      <div className="absolute inset-0">
        <TownViewport
          now={now}
          cameraMode={cameraMode}
          onCameraModeChange={setCameraMode}
          onSelectLocation={handleSelectLocation}
          joystick={joystick}
          focusRequest={focusRequest}
          selectedLocationId={selectedLocationId}
          onViewerState={handleViewerState}
          onContextMenu={handleContextMenu}
        />
      </div>
      <div
        className="pointer-events-none absolute inset-0 z-10 bg-[linear-gradient(180deg,rgba(6,10,17,0.72)_0%,rgba(6,10,17,0.06)_22%,rgba(6,10,17,0.02)_62%,rgba(6,10,17,0.78)_100%)]"
        aria-hidden="true"
      />

      {now ? (
        <>
          {/* Desktop linkerkolom */}
          <div
            className={cn(
              "pointer-events-none absolute bottom-4 left-4 top-4 z-30 hidden w-[318px] flex-col gap-3 lg:flex",
              chromeHidden && "lg:hidden",
            )}
            aria-hidden={chromeHidden}
          >
            <DayNightClock now={now} connected={connected} transport={transport} />
            <NeedsCard now={now} className="flex-1" />
            <div className="pointer-events-auto flex gap-2">
              <button
                type="button"
                data-testid="world-open-panels"
                onClick={() => openPanel(panel === "menu" ? null : "menu")}
                className="btn-ghost min-h-[40px] flex-1 !px-3 !py-2 !text-xs"
              >
                <Icon name="menu" className="h-3.5 w-3.5" />
                Panelen
              </button>
              <button
                type="button"
                onClick={() => {
                  setMapOpen((value) => !value);
                }}
                className="btn-ghost min-h-[40px] flex-1 !px-3 !py-2 !text-xs"
              >
                <Icon name="map" className="h-3.5 w-3.5" />
                Kaart
              </button>
            </div>
          </div>

          {/* Desktop rechterkolom */}
          <div
            className={cn(
              "pointer-events-none absolute bottom-4 right-4 top-4 z-30 hidden w-[336px] flex-col gap-2.5 lg:flex",
              chromeHidden && "lg:hidden",
            )}
            aria-hidden={chromeHidden}
          >
            <div className="pointer-events-auto flex items-center justify-end gap-1.5">
              <ToolButton
                testId="world-desktop-menu"
                label={panelOpen ? "Panelen sluiten" : "Panelen openen"}
                pressed={panelOpen}
                onClick={() => openPanel(panel ? null : "menu")}
              >
                <Icon name="menu" />
              </ToolButton>
              <ToolButton
                testId="world-map-toggle"
                label={mapOpen ? "Kaart sluiten" : "Kaart openen"}
                pressed={mapOpen}
                onClick={() => setMapOpen((value) => !value)}
              >
                <Icon name="map" />
              </ToolButton>
              <ToolButton
                testId="world-fullscreen-toggle"
                label={isImmersive ? "Volledig scherm sluiten" : "Volledig scherm openen"}
                pressed={isImmersive}
                onClick={toggleFullscreen}
              >
                <Icon name={isImmersive ? "collapse" : "expand"} />
              </ToolButton>
              <ToolButton testId="world-ui-toggle" label="UI verbergen" onClick={toggleChrome}>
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
              <div className="mb-2 flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.025] p-0.5" role="tablist" aria-label="Help of log">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "help"}
                  data-testid="hud-tab-help"
                  onClick={() => setRightTab("help")}
                  className={cn(
                    "inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    rightTab === "help" ? "bg-hollow-lantern text-hollow-ink" : "text-white/55 hover:text-hollow-parchment",
                  )}
                >
                  <Icon name="help" className="h-3.5 w-3.5" />
                  Help Alder
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "log"}
                  data-testid="hud-tab-log"
                  onClick={() => setRightTab("log")}
                  className={cn(
                    "inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                    rightTab === "log" ? "bg-hollow-lantern text-hollow-ink" : "text-white/55 hover:text-hollow-parchment",
                  )}
                >
                  <Icon name="log" className="h-3.5 w-3.5" />
                  Log
                </button>
              </div>
              {rightTab === "help" ? (
                <HelpPanel className="min-h-0 flex-1" helpTick={helpTick} onRefreshNow={refreshNow} />
              ) : (
                <VoiceLog
                  className="min-h-0 flex-1"
                  now={now}
                  feed={feed}
                  liveSpeech={liveSpeech}
                  nowMs={nowMs}
                />
              )}
            </div>
          </div>

          {/* Mobiele klok linksboven */}
          {!chromeHidden ? (
            <div className="absolute left-3 top-3 z-40 lg:hidden">
              <DayNightClock now={now} connected={connected} transport={transport} className="!w-[162px]" />
            </div>
          ) : null}

          {/* Mobiele toolbar rechtsboven */}
          {!chromeHidden ? (
            <div className="pointer-events-auto absolute right-2 top-3 z-40 flex items-center gap-1 lg:hidden">
              <ToolButton
                testId="world-map-toggle-mobile"
                label={mapOpen ? "Kaart sluiten" : "Kaart openen"}
                pressed={mapOpen}
                onClick={() => {
                  setMapOpen((value) => !value);
                  setMobileDrawer(null);
                }}
              >
                <Icon name="map" />
              </ToolButton>
              <ToolButton
                testId="world-fullscreen-toggle-mobile"
                label={isImmersive ? "Volledig scherm sluiten" : "Volledig scherm openen"}
                pressed={isImmersive}
                onClick={toggleFullscreen}
              >
                <Icon name={isImmersive ? "collapse" : "expand"} />
              </ToolButton>
              <ToolButton testId="world-ui-toggle-mobile" label="UI verbergen" onClick={toggleChrome}>
                <Icon name="eyeOff" />
              </ToolButton>
            </div>
          ) : null}

          {/* Mobiele onderbalk */}
          {!chromeHidden ? (
            <div className="absolute inset-x-0 bottom-0 z-40 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
              <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[#080d16]/88 px-2 py-1.5 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => openPanel("behavior")}
                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl px-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
                  aria-label={`Wat Alder nu doet: ${doingText(now)}`}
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
                  {[
                    { id: "needs" as const, label: "Stats", icon: "stats" as IconName },
                    { id: "help" as const, label: "Help", icon: "help" as IconName },
                    { id: "log" as const, label: "Log", icon: "log" as IconName },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`mobile-drawer-${item.id}`}
                      aria-pressed={mobileDrawer === item.id}
                      onClick={() => toggleMobileDrawer(item.id)}
                      className={cn(
                        "inline-flex min-h-[44px] w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border text-[8px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                        mobileDrawer === item.id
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
                    aria-pressed={panel !== null}
                    onClick={() => openPanel(panel ? null : "menu")}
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

          {/* Mobiele camera- en zoombediening */}
          {!chromeHidden && !mapOpen ? (
            <div className="pointer-events-auto absolute bottom-[4.9rem] right-2 z-30 flex flex-col items-center gap-1.5 lg:hidden">
              <span className="rounded-full bg-[#080d16]/75 px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-white/50 backdrop-blur-md">
                {cameraModeLabel(cameraMode)}
              </span>
              <ToolButton
                testId="world-camera-cycle-mobile"
                label={`Cameramodus wisselen (nu ${cameraModeLabel(cameraMode)})`}
                onClick={() => setCameraMode((mode) => cycleCameraMode(mode))}
              >
                <Icon name="camera" />
              </ToolButton>
              <ToolButton
                testId="world-zoom-in-mobile"
                label="Inzoomen"
                onClick={() => handleZoom("in")}
                disabled={cameraMode === "first"}
              >
                <Icon name="zoomIn" />
              </ToolButton>
              <ToolButton
                testId="world-zoom-out-mobile"
                label="Uitzoomen"
                onClick={() => handleZoom("out")}
                disabled={cameraMode === "first"}
              >
                <Icon name="zoomOut" />
              </ToolButton>
            </div>
          ) : null}

          {/* Touch-joystick */}
          {!chromeHidden ? (
            <div className="world-touch-only pointer-events-auto absolute bottom-[4.9rem] left-2 z-40">
              <TouchJoystick
                onChange={handleJoystick}
                hint={cameraMode === "first" ? "Sleep om te lopen" : "Sleep om te bewegen"}
              />
            </div>
          ) : null}

          {/* Dichtbij-actie */}
          {showNearbyAction && nearbyLocationId ? (
            <button
              type="button"
              data-testid="world-action-nearby"
              onClick={() => handleSelectLocation(nearbyLocationId)}
              className="pointer-events-auto absolute bottom-[9.2rem] left-1/2 z-40 inline-flex min-h-[44px] max-w-[190px] -translate-x-1/2 items-center gap-2 rounded-full border border-hollow-lantern/45 bg-[#080d16]/90 px-3.5 text-xs font-semibold text-hollow-lantern shadow-[0_8px_30px_rgba(0,0,0,0.4)] backdrop-blur-md transition hover:bg-hollow-lantern hover:text-hollow-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60 lg:bottom-16"
            >
              <span className="truncate">{locationShortName(nearbyLocationId)}</span>
              <span className="rounded-full border border-current px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em]">E</span>
            </button>
          ) : null}

          {/* Mobiele drawers */}
          {mobileDrawer && !chromeHidden ? (
            <div
              data-testid={`mobile-sheet-${mobileDrawer}`}
              className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] flex max-h-[80dvh] select-text flex-col rounded-t-2xl border-t border-white/12 bg-[#0b111c]/96 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-20px_60px_rgba(0,0,0,0.55)] backdrop-blur-md lg:hidden"
            >
              <div className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-white/15" aria-hidden="true" />
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="font-display text-lg text-hollow-parchment">
                  {mobileDrawer === "needs" ? "Behoeften & gevoel" : mobileDrawer === "help" ? "Help Alder" : "Log"}
                </p>
                <button
                  type="button"
                  onClick={() => setMobileDrawer(null)}
                  aria-label="Sluiten"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-white/65 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
                >
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {mobileDrawer === "needs" ? (
                  <NeedsCard now={now} className="border-0 bg-transparent shadow-none backdrop-blur-none" />
                ) : mobileDrawer === "help" ? (
                  <HelpPanel helpTick={helpTick} onRefreshNow={refreshNow} />
                ) : (
                  <VoiceLog now={now} feed={feed} liveSpeech={liveSpeech} nowMs={nowMs} />
                )}
              </div>
            </div>
          ) : null}

          {/* Mini-kaart */}
          {mapOpen && !chromeHidden ? (
            <div className="pointer-events-auto absolute right-2 top-[6.4rem] z-50 w-[204px] lg:right-[364px] lg:top-4 lg:w-[240px]">
              <MiniMap
                alderX={now.position.x}
                alderZ={now.position.z}
                viewer={viewerState}
                cameraMode={cameraMode}
                selectedLocationId={selectedLocationId}
                nearbyLocationId={nearbyLocationId}
                onPickLocation={(locationId) => {
                  requestFocusLocation(locationId);
                  setMobileDrawer(null);
                }}
                onFocusAlder={requestFocusAlder}
                onOverview={requestOverview}
                onClose={() => setMapOpen(false)}
              />
            </div>
          ) : null}

          {/* Voorwerppaneel */}
          {objectPanelOpen && selectedLocationId && !chromeHidden ? (
            <div className="pointer-events-auto absolute bottom-[4.8rem] left-1/2 z-50 w-[min(340px,calc(100vw-1rem))] -translate-x-1/2 lg:bottom-6 lg:left-[352px] lg:translate-x-0">
              <WorldActionPanel
                locationId={selectedLocationId}
                nearby={nearbyLocationId === selectedLocationId}
                onClose={closeObjectPanel}
                onOpenShrine={openShrine}
                onShowArtifacts={showArtifactsFromLocation}
                onShowFeed={showLogFromLocation}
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

          {/* Rechtsklik-menu */}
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
              onClose={() => setContextMenu(null)}
            />
          ) : null}

          {/* Spelpanelen */}
          <WorldPanels
            view={panel}
            onSelect={setPanel}
            onClose={() => setPanel(null)}
            now={now}
            feed={feed}
            eventTick={artifactReloadKey}
            nowMs={nowMs}
          />

          {chromeHidden ? (
            <button
              type="button"
              data-testid="world-ui-toggle-show"
              onClick={toggleChrome}
              className="pointer-events-auto absolute right-3 top-3 z-50 inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/12 bg-[#080d16]/85 px-3 text-[11px] font-medium text-white/75 backdrop-blur-md transition hover:border-hollow-lantern/45 hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/55"
            >
              <Icon name="eye" className="h-4 w-4" />
              UI tonen
            </button>
          ) : null}

          {!chromeHidden ? (
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 hidden -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-[#080d16]/70 px-3.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-white/45 backdrop-blur-md lg:flex xl:flex">
              {DESKTOP_HINTS.map((hint, index) => (
                <span key={hint} className="inline-flex items-center gap-2">
                  {index > 0 ? <span aria-hidden="true" className="text-white/20">·</span> : null}
                  {hint}
                </span>
              ))}
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="pointer-events-auto absolute left-1/2 top-3 z-[90] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-rose-300/25 bg-[#1a0f14]/92 px-3 py-1.5 text-[11px] text-rose-100/90 backdrop-blur-md lg:left-[calc(50%-160px)] lg:top-auto lg:bottom-3"
            >
              <span className="truncate">Verbinding hapert: {error}</span>
              <button type="button" onClick={retry} className="shrink-0 underline underline-offset-2 hover:text-white">
                Opnieuw
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[#060a11]/70 p-6 text-center">
          <p className="eyebrow">De Hollow wordt wakker…</p>
          {error ? (
            <>
              <p className="max-w-sm text-sm leading-relaxed text-rose-100/80">{error}</p>
              <button type="button" onClick={retry} className="btn-ghost">
                Opnieuw proberen
              </button>
            </>
          ) : (
            <p className="max-w-xs text-xs leading-relaxed text-white/45">De wereldstand wordt geladen. Een moment.</p>
          )}
        </div>
      )}

      <ShrineModal open={shrineOpen} onClose={closeShrine} onOffered={handleOffered} />
    </div>
  );
}
