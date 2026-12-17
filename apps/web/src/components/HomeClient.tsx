"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ArtifactKind, FeedItem, NowResponse } from "@alders-hollow/shared";
import { actionLabel, actionLocations, locationName, locationShortName } from "@/lib/config";
import {
  ARTIFACT_KIND_LABELS,
  clamp,
  companionLabel,
  energyWord,
  formatClock,
  formatPercent,
  formatSigned,
  moodWord,
  NEED_INFO,
  NEED_ORDER,
  phaseLabel,
  sourceMeta,
  worldClockFromMinute,
} from "@/lib/format";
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
} from "@/lib/worldControls";
import { ArtifactGallery } from "./ArtifactGallery";
import { DayNightBar, DayNightClock } from "./DayNightClock";
import { MiniMap } from "./MiniMap";
import { ShrineModal } from "./ShrineModal";
import { TouchJoystick } from "./TouchJoystick";
import { TownViewport } from "./TownViewport";
import { Badge, cn, CONTAINER, EmptyBlock, Meter, Panel, SectionHeading } from "./Ui";
import { WorldActionPanel } from "./WorldActionPanel";

const CAMERA_OPTIONS: { id: CameraMode; label: string }[] = [
  { id: "follow", label: "Volg Alder" },
  { id: "orbit", label: "Vrije orbit" },
  { id: "walk", label: "Wandel mee" },
];

const DESKTOP_HINTS = ["WASD lopen", "sleep kijken", "scroll zoom", "E interactie", "F scherm", "M kaart"];

type WorldIconName = "expand" | "collapse" | "map" | "eye" | "eyeOff" | "zoomIn" | "zoomOut" | "camera";

function WorldIcon({ name, className = "h-4 w-4" }: { name: WorldIconName; className?: string }) {
  const common = { viewBox: "0 0 16 16", className, fill: "none", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true } as const;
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
          <path d="M2 2l12 12M6.4 6.4a2.2 2.2 0 003.1 3.1M4.3 4.8C2.9 5.7 1.9 6.9 1.5 8c1.1 2.6 3.6 4.3 6.5 4.3 1 0 2-.2 2.8-.6M6.5 3.8c.5-.1 1-.1 1.5-.1 2.9 0 5.4 1.7 6.5 4.3-.3.8-.8 1.5-1.4 2.1" strokeLinecap="round" />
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
  }
}

function WordButton({
  testId,
  ariaLabel,
  onClick,
  pressed,
  disabled,
  className,
  children,
}: {
  testId: string;
  ariaLabel: string;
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
      aria-label={ariaLabel}
      aria-pressed={pressed}
      title={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "pointer-events-auto inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium backdrop-blur-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/55 disabled:cursor-not-allowed disabled:opacity-40",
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

function actionProgress(now: NowResponse, nowMs: number): number | null {
  if (typeof now.doing.progress === "number" && Number.isFinite(now.doing.progress)) {
    return clamp(now.doing.progress);
  }
  if (!now.doing.started_at || !now.doing.ends_at) return null;
  const start = Date.parse(now.doing.started_at);
  const end = Date.parse(now.doing.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return clamp((nowMs - start) / (end - start));
}

function doingText(now: NowResponse): string {
  if (!now.doing.action) return now.world.sleeping ? "Alder slaapt in De Roost" : "Alder denkt even na";
  return now.doing.label || actionLabel(now.doing.action);
}

function LiveDot({ connected }: { connected: boolean }) {
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden="true">
      {connected ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-hollow-lantern/50" /> : null}
      <span className={cn("relative inline-flex h-2 w-2 rounded-full", connected ? "bg-hollow-lantern" : "bg-white/30")} />
    </span>
  );
}

function ActionCard({ now, nowMs, compact = false }: { now: NowResponse; nowMs: number; compact?: boolean }) {
  const progress = actionProgress(now, nowMs);
  const currentLabel = doingText(now);
  return (
    <div className={cn("min-w-0", !compact && "panel p-4 sm:p-5")}>
      <div className="flex items-center gap-2">
        <LiveDot connected />
        <p className="eyebrow">{now.world.sleeping ? "Alder rust" : "Alder doet nu"}</p>
      </div>
      <p className="mt-2 break-words font-display text-xl leading-snug text-hollow-parchment sm:text-2xl">{currentLabel}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/45">
        <span>{locationName(now.position.location)}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/35">{phaseLabel(now.world.sleeping)}</span>
      </p>
      {progress !== null ? (
        <div className="mt-3">
          <Meter value={progress} tone={now.world.sleeping ? "parchment" : "amber"} />
          <p className="mt-1.5 text-right font-mono text-[9px] uppercase tracking-[0.16em] text-white/30">{formatPercent(progress)} voltooid</p>
        </div>
      ) : null}

      {now.thought ? (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">Gedachte</p>
          <p className="mt-1.5 break-words font-display text-[15px] italic leading-relaxed text-hollow-parchment/90 sm:text-base">
            “{now.thought}”
          </p>
        </div>
      ) : null}
      {now.speech ? (
        <div className="mt-3 rounded-xl rounded-bl-sm border border-hollow-lantern/25 bg-hollow-lantern/[0.08] px-3.5 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-hollow-lantern/70">Hardop</p>
          <p className="mt-1 break-words text-sm leading-relaxed text-hollow-parchment/90">“{now.speech}”</p>
        </div>
      ) : null}
    </div>
  );
}

function NeedsPanel({ now }: { now: NowResponse }) {
  return (
    <div className="panel min-w-0 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">Gestel</p>
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/30">0 = voldaan · 1 = trek</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/55">
        <span>
          Stemming <span className="font-mono text-hollow-parchment">{formatSigned(now.feeling.mood)}</span>{" "}
          <span className="text-white/35">({moodWord(now.feeling.mood)})</span>
        </span>
        <span>
          Energie <span className="font-mono text-hollow-parchment">{formatSigned(now.feeling.energy)}</span>{" "}
          <span className="text-white/35">({energyWord(now.feeling.energy)})</span>
        </span>
      </div>
      {now.feeling.words ? (
        <p className="mt-2 break-words font-display text-sm italic text-hollow-parchment/65">“{now.feeling.words}”</p>
      ) : null}
      <div className="mt-4 space-y-2.5">
        {NEED_ORDER.map((key) => {
          const value = clamp(now.needs[key] ?? 0);
          const tone = value > 0.72 ? "rose" : value > 0.45 ? "amber" : "teal";
          return (
            <div key={key}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="text-xs text-white/65" title={NEED_INFO[key].hint}>{NEED_INFO[key].label}</span>
                <span className="font-mono text-[11px] text-white/45">{value.toFixed(2).replace(".", ",")}</span>
              </div>
              <Meter value={value} tone={tone} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CameraSwitch({
  mode,
  onChange,
  className,
}: {
  mode: CameraMode;
  onChange: (mode: CameraMode) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex rounded-full border border-white/10 bg-[#080d16]/80 p-1 backdrop-blur-md", className)} role="group" aria-label="Cameramodus">
      {CAMERA_OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          data-testid={`world-camera-${option.id}`}
          aria-pressed={mode === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            "min-h-[34px] rounded-full px-2.5 py-1.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50 sm:px-3",
            mode === option.id ? "bg-hollow-lantern text-hollow-ink shadow-sm" : "text-white/55 hover:text-hollow-parchment",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function WorldStatus({
  now,
  connected,
  transport,
  cameraMode,
  onCameraModeChange,
}: {
  now: NowResponse;
  connected: boolean;
  transport: string;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
}) {
  return (
    <div className="panel min-w-0 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Dag {now.world.day}</p>
          <p data-testid="world-clock" className="mt-1 font-display text-4xl leading-none tracking-tight text-hollow-parchment">
            {formatClock(now.world.clock || worldClockFromMinute(now.world.minute))}
          </p>
          <DayNightBar minute={now.world.minute} className="mt-2.5 w-[150px]" />
        </div>
        <div className="shrink-0 text-right">
          <Badge tone={now.world.sleeping ? "sky" : "amber"}>{phaseLabel(now.world.sleeping)}</Badge>
          <p className="mt-2 inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
            <LiveDot connected={connected} />
            {connected ? (transport === "websocket" ? "live" : transport === "sse" ? "live · sse" : "live · poll") : "verbinden"}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/45">
        <span>Weer: {now.world.weather || "stil"}</span>
        <span aria-hidden="true">·</span>
        <span>
          {Math.abs(now.world.time_scale - 1) < 0.011
            ? "Tempo 1:1 · 24 u per dag"
            : `Tijd ×${String(now.world.time_scale).replace(".", ",")}`}
        </span>
      </div>
      <div className="mt-4">
        <CameraSwitch mode={cameraMode} onChange={onCameraModeChange} className="w-full justify-between sm:w-auto" />
      </div>
    </div>
  );
}

function CompanionCard({ now }: { now: NowResponse }) {
  const flipped = now.companion.mode === "flipped";
  return (
    <div className={cn("panel min-w-0 px-4 py-3", flipped && "border-hollow-lantern/35 shadow-[0_0_35px_rgba(255,184,76,0.12)]")}>
      <div className="flex items-center gap-2.5">
        <span className="relative inline-flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
          {flipped ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-hollow-lantern/50" /> : null}
          <span className={cn("relative inline-flex h-2.5 w-2.5 rounded-full", flipped ? "bg-hollow-lantern" : "bg-hollow-copper")} />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">Metgezel</p>
          <p className={cn("truncate text-sm", flipped ? "text-hollow-lantern" : "text-hollow-parchment/80")}>
            {companionLabel(now.companion.mode, now.companion.name || "Tik")}
          </p>
        </div>
      </div>
    </div>
  );
}

function FeedRow({ item }: { item: FeedItem }) {
  const source = sourceMeta(item.source);
  const where = item.target_location || actionLocations[item.action_type] || null;
  const clock = formatClock(worldClockFromMinute(item.world_minute));
  const title = item.text || actionLabel(item.action_type);
  return (
    <li className="grid grid-cols-[62px_1fr] gap-3 border-b border-white/10 py-4 last:border-b-0 sm:grid-cols-[88px_1fr] sm:gap-5">
      <div className="pt-0.5 font-mono text-[10px] uppercase leading-relaxed tracking-[0.1em] text-white/35">
        <span className="block text-hollow-parchment/55">{clock}</span>
        <span className="block">dag {item.world_day}</span>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <p className="min-w-0 break-words font-display text-lg leading-snug text-hollow-parchment">{title}</p>
          <Badge tone={source.tone} title={source.hint}>{source.label}</Badge>
        </div>
        {where ? <p className="mt-1 text-xs text-white/40">{locationName(where)}</p> : null}
        {item.why ? <p className="mt-2 break-words text-sm leading-relaxed text-white/60">{item.why}</p> : null}
        {item.speech ? (
          <p className="mt-2 break-words border-l-2 border-hollow-lantern/45 pl-3 font-display text-sm italic leading-relaxed text-hollow-parchment/70">
            “{item.speech}”
          </p>
        ) : null}
      </div>
    </li>
  );
}

function FeedList({
  now,
  feed,
  onRefresh,
}: {
  now: NowResponse | null;
  feed: FeedItem[];
  onRefresh: () => void;
}) {
  if (feed.length === 0 && !now?.doing.action) {
    return (
      <EmptyBlock title="Nog geen stappen gezet">
        Alder oriënteert zich. Zodra hij iets onderneemt, verschijnt zijn eerste stap hier.
      </EmptyBlock>
    );
  }
  return (
    <div className="min-w-0">
      {now?.doing.action ? (
        <div className="mb-2 flex items-start gap-3 rounded-xl border border-hollow-lantern/25 bg-hollow-lantern/[0.06] px-4 py-3">
          <span className="mt-1.5"><LiveDot connected /></span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-hollow-lantern/75">Nu bezig</p>
            <p className="mt-0.5 break-words text-sm leading-relaxed text-hollow-parchment/90">
              {doingText(now)} <span className="text-white/40">· {locationShortName(now.position.location)}</span>
            </p>
          </div>
        </div>
      ) : null}
      <ul className="list-none">
        {feed.map((item) => (
          <FeedRow key={item.id} item={item} />
        ))}
      </ul>
      <div className="mt-4">
        <button type="button" onClick={onRefresh} className="btn-ghost !px-3.5 !py-2 !text-xs">
          Ververs de kroniek
        </button>
      </div>
    </div>
  );
}

function HowItWorks() {
  const items = [
    {
      index: "01",
      title: "1 Hz · deterministische wereld",
      text: "Tijd, behoeften, wegen en Tik lopen elke seconde zonder LLM. De wereld is berekenbaar en herhaalbaar.",
    },
    {
      index: "02",
      title: "Event-driven brein",
      text: "Alleen als er iets verandert, kiest een lokaal model op de Raspberry Pi één tot drie vervolgstappen.",
    },
    {
      index: "03",
      title: "Slaap als spiegel",
      text: "Overdag consolideert Alder zijn dag: dagboek, kompas, overtuigingen, causaliteit en blijvende herinneringen.",
    },
  ];
  return (
    <section aria-label="Hoe de Hollow werkt">
      <SectionHeading index="03" title="Hoe de Hollow werkt" note="onder de motorkap" />
      <div className="grid gap-4 md:grid-cols-3">
        {items.map((item) => (
          <Panel key={item.index} className="p-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-hollow-lantern/75">{item.index}</p>
            <h3 className="mt-3 font-display text-xl leading-snug text-hollow-parchment">{item.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-white/55">{item.text}</p>
          </Panel>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <Link href="/brain" className="text-hollow-lantern/85 underline decoration-hollow-lantern/25 underline-offset-4 transition hover:text-hollow-lantern">Lees zijn karakterblad en overtuigingen →</Link>
        <Link href="/developers" className="text-white/45 underline decoration-white/15 underline-offset-4 transition hover:text-hollow-parchment">Bekijk de API →</Link>
      </div>
    </section>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export default function HomeClient() {
  const { now, feed, connected, transport, error, eventTick, refreshFeed, retry } = useWorldSocket();
  const nowMs = useNowMs(Boolean(now?.doing.ends_at && !now?.doing.progress));
  const [cameraMode, setCameraMode] = useState<CameraMode>("follow");
  const [shrineOpen, setShrineOpen] = useState(false);
  const [onShrineUpdated, setOnShrineUpdated] = useState(0);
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
  const [artifactFilter, setArtifactFilter] = useState<ArtifactKind[] | null>(null);

  const worldStageRef = useRef<HTMLElement | null>(null);
  const lastViewerPushRef = useRef(-1);
  const lastJoystickPushRef = useRef(0);
  const isImmersive = isFullscreen || focusMode;

  const exitImmersive = useCallback(() => {
    if (typeof document !== "undefined" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setFocusMode(false);
    setChromeHidden(false);
  }, []);

  const openShrine = useCallback(() => {
    exitImmersive();
    setObjectPanelOpen(false);
    setShrineOpen(true);
  }, [exitImmersive]);

  const handleSelectLocation = useCallback((locationId: string) => {
    setSelectedLocationId(locationId);
    if (locationId === "shrine") {
      openShrine();
    } else {
      setObjectPanelOpen(true);
    }
  }, [openShrine]);

  const closeShrine = useCallback(() => {
    setShrineOpen(false);
    setSelectedLocationId(null);
  }, []);

  const closeObjectPanel = useCallback(() => {
    setObjectPanelOpen(false);
    setSelectedLocationId(null);
  }, []);

  const handleOffered = useCallback(() => {
    setOnShrineUpdated((value) => value + 1);
    refreshFeed();
  }, [refreshFeed]);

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
      if (cameraMode === "walk") return;
      const canvas = worldStageRef.current?.querySelector<HTMLCanvasElement>('[data-testid="town-scene"] canvas');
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
    const stage = worldStageRef.current;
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
      setChromeHidden(false);
      void stage
        .requestFullscreen()
        .then(() => {
          setIsFullscreen(true);
        })
        .catch(() => {
          // Fullscreen API niet toegestaan (bijv. iOS of iframe): gebruik de CSS-focusmodus.
          setFocusMode(true);
        });
    } else {
      setFocusMode(true);
      setChromeHidden(false);
    }
  }, [focusMode, exitImmersive]);

  const toggleChrome = useCallback(() => setChromeHidden((value) => !value), []);

  const showArtifactsFromLocation = useCallback((kinds: ArtifactKind[] | null) => {
    exitImmersive();
    setArtifactFilter(kinds);
    setObjectPanelOpen(false);
    setSelectedLocationId(null);
    window.setTimeout(() => document.getElementById("atelier")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }, [exitImmersive]);

  const showFeedFromLocation = useCallback(() => {
    exitImmersive();
    setObjectPanelOpen(false);
    setSelectedLocationId(null);
    window.setTimeout(() => document.getElementById("kroniek")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }, [exitImmersive]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = document.fullscreenElement === worldStageRef.current;
      setIsFullscreen(active);
      if (!active) {
        setFocusMode(false);
        setChromeHidden(false);
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isImmersive) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isImmersive]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const shortcut = resolveWorldShortcut(event);
      if (!shortcut) return;

      if (shortcut === "escape") {
        if (chromeHidden) {
          setChromeHidden(false);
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
        if (focusMode) {
          setFocusMode(false);
          setChromeHidden(false);
          event.preventDefault();
          return;
        }
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
          event.preventDefault();
        }
        return;
      }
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
    focusMode,
    handleSelectLocation,
    mapOpen,
    nearbyLocationId,
    objectPanelOpen,
    selectedLocationId,
    toggleChrome,
    toggleFullscreen,
  ]);

  const activeLocationName = now ? locationShortName(now.position.location) : "de Hollow";
  const showNearbyAction = Boolean(now && !chromeHidden && !objectPanelOpen && !shrineOpen && nearbyLocationId);
  const artifactFilterLabel = artifactFilter ? artifactFilter.map((kind) => ARTIFACT_KIND_LABELS[kind]).join(" · ") : null;

  return (
    <div className="pb-20">
      <h1 className="sr-only">Alder&apos;s Hollow — live 3D-simulatie van een alchemie-uil aan de rand van het internet</h1>
      <section
        ref={worldStageRef}
        data-testid="world-stage"
        data-fullscreen={isImmersive ? "true" : "false"}
        className="world-stage relative isolate overflow-hidden border-b border-white/10 bg-[#060a11]"
      >
        <div className="world-frame relative h-[56svh] min-h-[390px] w-full sm:h-[62svh] lg:h-[78vh] lg:min-h-[700px] lg:max-h-[880px]">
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
            />
          </div>
          <div className="pointer-events-none absolute inset-0 z-10 bg-[linear-gradient(180deg,rgba(6,10,17,0.78)_0%,rgba(6,10,17,0.08)_28%,rgba(6,10,17,0.02)_62%,rgba(6,10,17,0.86)_100%)]" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(6,10,17,0.5)_100%)]" aria-hidden="true" />

          {now ? (
            <>
              <div className={cn("pointer-events-none absolute inset-0 z-20 p-6 xl:p-8", chromeHidden ? "hidden" : "hidden lg:block")} aria-hidden={chromeHidden}>
                <div className="pointer-events-none relative h-full w-full">
                  <div className="pointer-events-auto absolute left-0 top-0 w-[min(370px,30vw)]">
                    <ActionCard now={now} nowMs={nowMs} />
                  </div>
                  <div className="pointer-events-auto absolute right-0 top-0 w-[300px]">
                    <WorldStatus
                      now={now}
                      connected={connected}
                      transport={transport}
                      cameraMode={cameraMode}
                      onCameraModeChange={setCameraMode}
                    />
                  </div>
                  <div className="pointer-events-auto absolute bottom-0 left-0 w-[330px]">
                    <NeedsPanel now={now} />
                  </div>
                  <div className="pointer-events-auto absolute bottom-0 right-0 flex w-[290px] flex-col items-stretch gap-3">
                    <CompanionCard now={now} />
                    <button type="button" onClick={openShrine} className="btn-primary w-full !justify-between !px-4 !py-3">
                      <span>Briefje achterlaten</span>
                      <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-hollow-ink/70">
                        {now.active_offering_count > 0 ? `${now.active_offering_count} op het altaar` : "bij de Shrine"}
                        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                          <path d="M2.5 8h10M8.5 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              <div className={cn("absolute inset-x-0 bottom-0 z-20 p-3 lg:hidden", chromeHidden && "hidden")} aria-hidden={chromeHidden}>
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#080d16]/80 px-4 py-3 backdrop-blur-md">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <LiveDot connected={connected} />
                    <div className="min-w-0">
                      <p className="truncate text-sm text-hollow-parchment/90">{doingText(now)}</p>
                      <p className="truncate text-[11px] text-white/45">{activeLocationName} · dag {now.world.day} · {formatClock(now.world.clock)}</p>
                    </div>
                  </div>
                  <Badge tone={now.world.sleeping ? "sky" : "amber"} className="shrink-0">{phaseLabel(now.world.sleeping)}</Badge>
                </div>
              </div>

              {!chromeHidden ? (
                <div className="pointer-events-none absolute left-3 top-3 z-40 lg:hidden">
                  <DayNightClock now={now} />
                </div>
              ) : null}

              {chromeHidden ? (
                <button
                  type="button"
                  data-testid="world-ui-toggle"
                  onClick={toggleChrome}
                  aria-label="UI tonen"
                  className="pointer-events-auto absolute right-3 top-3 z-50 inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/12 bg-[#080d16]/85 px-3 text-[11px] font-medium text-white/75 backdrop-blur-md transition hover:border-hollow-lantern/45 hover:text-hollow-parchment focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/55 lg:right-6 lg:top-6"
                >
                  <WorldIcon name="eye" />
                  UI tonen
                </button>
              ) : (
                <div
                  role="toolbar"
                  aria-label="Wereldbesturing"
                  className="pointer-events-auto absolute right-3 top-3 z-40 flex items-center gap-1.5 lg:left-1/2 lg:right-auto lg:top-6 lg:-translate-x-1/2"
                >
                  <WordButton
                    testId="world-fullscreen-toggle"
                    ariaLabel={isImmersive ? "Volledig scherm sluiten" : "Volledig scherm openen"}
                    pressed={isImmersive}
                    onClick={toggleFullscreen}
                  >
                    <WorldIcon name={isImmersive ? "collapse" : "expand"} />
                    <span className="hidden min-[380px]:inline">Scherm</span>
                  </WordButton>
                  <WordButton
                    testId="world-map-toggle"
                    ariaLabel={mapOpen ? "Kaart sluiten" : "Kaart openen"}
                    pressed={mapOpen}
                    onClick={() => setMapOpen((value) => !value)}
                  >
                    <WorldIcon name="map" />
                    <span className="hidden min-[380px]:inline">Kaart</span>
                  </WordButton>
                  <WordButton testId="world-ui-toggle" ariaLabel="UI verbergen" onClick={toggleChrome}>
                    <WorldIcon name="eyeOff" />
                    <span className="hidden min-[380px]:inline">UI</span>
                  </WordButton>
                  <span className="mx-0.5 hidden h-6 w-px bg-white/10 lg:block" aria-hidden="true" />
                  <div className="hidden items-center gap-1.5 lg:flex">
                    <WordButton
                      testId="world-zoom-in"
                      ariaLabel="Inzoomen"
                      onClick={() => handleZoom("in")}
                      disabled={cameraMode === "walk"}
                      className="!px-0"
                    >
                      <WorldIcon name="zoomIn" />
                    </WordButton>
                    <WordButton
                      testId="world-zoom-out"
                      ariaLabel="Uitzoomen"
                      onClick={() => handleZoom("out")}
                      disabled={cameraMode === "walk"}
                      className="!px-0"
                    >
                      <WorldIcon name="zoomOut" />
                    </WordButton>
                  </div>
                </div>
              )}

              {!chromeHidden && !mapOpen ? (
                <div
                  role="group"
                  aria-label="Camera en zoom"
                  className="pointer-events-auto absolute right-3 bottom-16 z-30 flex flex-col items-center gap-1.5 lg:hidden"
                >
                  <span className="rounded-full bg-[#080d16]/75 px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em] text-white/50 backdrop-blur-md">
                    {cameraModeLabel(cameraMode)}
                  </span>
                  <WordButton
                    testId="world-camera-cycle"
                    ariaLabel={`Cameramodus wisselen (nu ${cameraModeLabel(cameraMode)})`}
                    onClick={() => setCameraMode((mode) => cycleCameraMode(mode))}
                    className="!px-0"
                  >
                    <WorldIcon name="camera" />
                  </WordButton>
                  <WordButton
                    testId="world-zoom-in-mobile"
                    ariaLabel="Inzoomen"
                    onClick={() => handleZoom("in")}
                    disabled={cameraMode === "walk"}
                    className="!px-0"
                  >
                    <WorldIcon name="zoomIn" />
                  </WordButton>
                  <WordButton
                    testId="world-zoom-out-mobile"
                    ariaLabel="Uitzoomen"
                    onClick={() => handleZoom("out")}
                    disabled={cameraMode === "walk"}
                    className="!px-0"
                  >
                    <WorldIcon name="zoomOut" />
                  </WordButton>
                </div>
              ) : null}

              {!chromeHidden ? (
                <div className="world-touch-only pointer-events-auto absolute bottom-16 left-3 z-40">
                  <TouchJoystick onChange={handleJoystick} hint={cameraMode === "walk" ? "Sleep om te lopen" : "Sleep om te bewegen"} />
                </div>
              ) : null}

              {showNearbyAction && nearbyLocationId ? (
                <button
                  type="button"
                  data-testid="world-action-nearby"
                  onClick={() => handleSelectLocation(nearbyLocationId)}
                  className="pointer-events-auto absolute bottom-[4.5rem] left-1/2 z-40 inline-flex min-h-[44px] max-w-[168px] -translate-x-1/2 items-center gap-2 rounded-full border border-hollow-lantern/45 bg-[#080d16]/90 px-3.5 text-xs font-semibold text-hollow-lantern shadow-[0_8px_30px_rgba(0,0,0,0.4)] backdrop-blur-md transition hover:bg-hollow-lantern hover:text-hollow-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60 lg:bottom-16"
                >
                  <span className="truncate">{locationShortName(nearbyLocationId)}</span>
                  <span className="rounded-full border border-current px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em]">E</span>
                </button>
              ) : null}

              {mapOpen && !chromeHidden ? (
                <div className="pointer-events-auto absolute right-3 top-16 z-40 w-[196px] sm:w-[220px] lg:right-6 lg:top-[276px]">
                  <MiniMap
                    alderX={now.position.x}
                    alderZ={now.position.z}
                    viewer={viewerState}
                    cameraMode={cameraMode}
                    selectedLocationId={selectedLocationId}
                    nearbyLocationId={nearbyLocationId}
                    onPickLocation={requestFocusLocation}
                    onFocusAlder={requestFocusAlder}
                    onOverview={requestOverview}
                    onClose={() => setMapOpen(false)}
                  />
                </div>
              ) : null}

              {objectPanelOpen && selectedLocationId && !chromeHidden ? (
                <div className="pointer-events-auto absolute bottom-[5.5rem] left-1/2 z-50 w-[min(330px,calc(100%-1.5rem))] -translate-x-1/2 lg:bottom-6 lg:w-[340px]">
                  <WorldActionPanel
                    locationId={selectedLocationId}
                    nearby={nearbyLocationId === selectedLocationId}
                    onClose={closeObjectPanel}
                    onOpenShrine={openShrine}
                    onShowArtifacts={showArtifactsFromLocation}
                    onShowFeed={showFeedFromLocation}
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

              {!chromeHidden ? (
                <div className="pointer-events-none absolute bottom-5 left-1/2 z-30 hidden -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-[#080d16]/70 px-3.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-white/45 backdrop-blur-md xl:flex">
                  {DESKTOP_HINTS.map((hint, index) => (
                    <span key={hint} className="inline-flex items-center gap-2">
                      {index > 0 ? <span aria-hidden="true" className="text-white/20">·</span> : null}
                      {hint}
                    </span>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-4 p-5">
              <div>
                <p className="eyebrow flex items-center gap-2"><LiveDot connected={false} /> {error ? "geen verbinding" : "verbinden"}</p>
                <p className="mt-2 font-display text-2xl text-hollow-parchment/85">De Hollow wordt wakker…</p>
              </div>
              {error ? (
                <button type="button" onClick={retry} className="btn-ghost pointer-events-auto">Opnieuw proberen</button>
              ) : null}
            </div>
          )}
        </div>
      </section>

      <div className={cn(CONTAINER, "space-y-12 py-8 sm:space-y-16 sm:py-12")}>
        {error && now ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300/20 bg-rose-300/[0.05] px-4 py-3 text-sm text-rose-100/85">
            <span>De live verbinding hapert: {error} De laatste stand blijft zichtbaar.</span>
            <button type="button" onClick={retry} className="btn-ghost !px-3 !py-1.5 !text-xs">Opnieuw verbinden</button>
          </div>
        ) : null}

        {now ? (
          <section className="space-y-4 lg:hidden" aria-label="Overzicht van Alder">
            <Panel className="p-4">
              <ActionCard now={now} nowMs={nowMs} compact />
            </Panel>
            <WorldStatus
              now={now}
              connected={connected}
              transport={transport}
              cameraMode={cameraMode}
              onCameraModeChange={setCameraMode}
            />
            <NeedsPanel now={now} />
            <div className="grid gap-3 sm:grid-cols-2">
              <CompanionCard now={now} />
              <button type="button" onClick={openShrine} className="btn-primary w-full !justify-center !py-3">
                Briefje achterlaten {now.active_offering_count > 0 ? `· ${now.active_offering_count}` : ""}
              </button>
            </div>
          </section>
        ) : null}

        <section className="grid gap-10 lg:grid-cols-12 lg:gap-12" aria-label="Kroniek en atelier">
          <div id="kroniek" className="min-w-0 scroll-mt-24 lg:col-span-7">
            <SectionHeading
              index="01"
              title="Wat er gebeurde"
              note="laatste acties"
              action={
                <span className="hidden font-mono text-[10px] uppercase tracking-[0.14em] text-white/30 sm:inline">
                  {feed.length > 0 ? `${feed.length} regels` : "kroniek"}
                </span>
              }
            />
            <FeedList now={now} feed={feed} onRefresh={refreshFeed} />
          </div>
          <aside id="atelier" className="min-w-0 scroll-mt-24 lg:col-span-5">
            <SectionHeading
              index="02"
              title="Uit het atelier"
              note={artifactFilterLabel ? `filter: ${artifactFilterLabel}` : "tekeningen, code & klank"}
              action={
                artifactFilter ? (
                  <button
                    type="button"
                    data-testid="artifact-filter-clear"
                    onClick={() => setArtifactFilter(null)}
                    className="btn-ghost !px-3 !py-1.5 !text-xs"
                  >
                    Toon alles
                  </button>
                ) : null
              }
            />
            <ArtifactGallery
              reloadKey={eventTick + onShrineUpdated}
              limit={6}
              kinds={artifactFilter ?? undefined}
              gridClassName="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
            />
          </aside>
        </section>

        <section aria-label="Offer-Altaar">
          <Panel className="relative overflow-hidden border-hollow-lantern/20 p-6 sm:p-8">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_90%_10%,rgba(255,184,76,0.16),transparent_48%)]" aria-hidden="true" />
            <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div className="max-w-2xl min-w-0">
                <p className="eyebrow flex items-center gap-2"><span className="inline-block h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" /> Offer-Altaar</p>
                <h2 className="mt-3 text-balance font-display text-3xl leading-tight text-hollow-parchment sm:text-4xl">
                  Laat een briefje achter bij de Shrine.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-white/60 sm:text-base">
                  Een vraag, een raadsel of een klein verzoek. Alder leest het bij het altaar, bewaart wat hem raakt en schrijft een antwoord in zijn eigen woorden.
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-stretch gap-2.5 sm:flex-row md:flex-col">
                <button type="button" onClick={openShrine} className="btn-primary !px-5 !py-3">
                  Briefje achterlaten
                </button>
                {now ? (
                  <p className="text-center font-mono text-[10px] uppercase tracking-[0.14em] text-white/35 md:text-right">
                    {now.active_offering_count > 0 ? `${now.active_offering_count} wachten op antwoord` : "het altaar is rustig"}
                  </p>
                ) : null}
              </div>
            </div>
          </Panel>
        </section>

        <HowItWorks />
      </div>

      <ShrineModal open={shrineOpen} onClose={closeShrine} onOffered={handleOffered} />
    </div>
  );
}
