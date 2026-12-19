"use client";

import { useMemo } from "react";
import type { KeyboardEvent } from "react";
import { locations, locationShortName, town, waypoints } from "@/lib/config";
import { cameraModeLabel, minimapPoint, type CameraMode, type ViewerState } from "@/lib/worldControls";
import { cn } from "./Ui";

const WIDTH = 220;
const HEIGHT = 176;

/** Compact labels so all 15 places fit on the small map without overlap. */
const SHORT_LABELS: Record<string, string> = {
  roost: "Roost",
  atelier: "Atelier",
  terminal: "Terminal",
  shrine: "Altar",
  payphone: "Phone",
  sound_corner: "Sound",
  pond: "Pond",
  lookout: "Lookout",
  night_market: "Market",
  museum_newsstand: "Museum",
  old_bridge: "Bridge",
  kitchen_garden: "Garden",
  archive: "Ruins",
  watchtower: "Tower",
  dark_grove: "Grove",
};

const LABEL_FONT = 6.6;
const LABEL_HEIGHT = 9.2;
const LABEL_CHAR_WIDTH = 3.7;

interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function boxHitsCircle(box: LabelBox, cx: number, cy: number, radius: number): boolean {
  const nx = Math.max(box.x, Math.min(cx, box.x + box.w));
  const ny = Math.max(box.y, Math.min(cy, box.y + box.h));
  return Math.hypot(cx - nx, cy - ny) < radius;
}

interface MiniMapProps {
  alderX: number;
  alderZ: number;
  viewer?: ViewerState | null;
  cameraMode: CameraMode;
  selectedLocationId?: string | null;
  nearbyLocationId?: string | null;
  onPickLocation: (locationId: string) => void;
  onFocusAlder: () => void;
  onOverview: () => void;
  onClose?: () => void;
}

export function MiniMap({
  alderX,
  alderZ,
  viewer,
  cameraMode,
  selectedLocationId,
  nearbyLocationId,
  onPickLocation,
  onFocusAlder,
  onOverview,
  onClose,
}: MiniMapProps) {
  const bounds = useMemo(
    () => ({
      minX: town.bounds.minX,
      maxX: town.bounds.maxX,
      minZ: town.bounds.minZ,
      maxZ: town.bounds.maxZ,
    }),
    [],
  );
  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; z: number }>();
    for (const wp of waypoints) map.set(wp.id, { x: wp.position.x, z: wp.position.z });
    for (const loc of locations) map.set(loc.id, { x: loc.position.x, z: loc.position.z });
    return map;
  }, []);
  const point = (x: number, z: number) => minimapPoint(x, z, bounds, WIDTH, HEIGHT, 12);
  const alderPoint = point(alderX, alderZ);
  const rawViewerPoint = viewer ? point(viewer.viewerX, viewer.viewerZ) : null;
  const viewerPoint = rawViewerPoint
    ? { x: Math.max(6, Math.min(WIDTH - 6, rawViewerPoint.x)), y: Math.max(6, Math.min(HEIGHT - 6, rawViewerPoint.y)) }
    : null;
  const viewerForward = viewer
    ? point(viewer.viewerX - Math.sin(viewer.viewerYaw) * 2.2, viewer.viewerZ - Math.cos(viewer.viewerYaw) * 2.2)
    : null;

  const labelLayout = useMemo(() => {
    const points = locations.map((loc) => ({
      id: loc.id,
      ...minimapPoint(loc.position.x, loc.position.z, bounds, WIDTH, HEIGHT, 12),
    }));
    const placed: LabelBox[] = [];
    const labels = new Map<string, { x: number; y: number; anchor: "start" | "middle" | "end" }>();
    for (const p of points) {
      const text = SHORT_LABELS[p.id] ?? locationShortName(p.id);
      const w = text.length * LABEL_CHAR_WIDTH + 2;
      const candidates: { x: number; y: number; anchor: "start" | "middle" | "end" }[] = [];
      const rows = [-4.2, -12.5, -21, 4, 12, 21];
      for (const dx of [6, 12, 18]) {
        for (const dy of rows) {
          candidates.push({ x: p.x + dx, y: p.y + dy, anchor: "start" });
          candidates.push({ x: p.x - dx - w, y: p.y + dy, anchor: "end" });
        }
      }
      for (const dy of [-12, -20, -28, 4, 12, 20]) {
        candidates.push({ x: p.x - w / 2, y: p.y + dy, anchor: "middle" });
      }
      let best: { x: number; y: number; anchor: "start" | "middle" | "end"; box: LabelBox } | null = null;
      let bestScore = Infinity;
      for (const candidate of candidates) {
        const box: LabelBox = { x: candidate.x, y: candidate.y, w, h: LABEL_HEIGHT };
        if (box.x < 2 || box.x + box.w > WIDTH - 2 || box.y < 2 || box.y + box.h > HEIGHT - 2) continue;
        let score = 0;
        for (const other of placed) {
          if (boxesOverlap(box, other)) score += 100;
          else if (boxHitsCircle(box, other.x + other.w / 2, other.y + other.h / 2, 6)) score += 4;
        }
        for (const other of points) {
          if (other.id === p.id) continue;
          if (boxHitsCircle(box, other.x, other.y, 5)) score += 20;
        }
        score += Math.hypot(box.x + box.w / 2 - p.x, box.y + box.h / 2 - p.y) * 0.04;
        if (score < bestScore) {
          bestScore = score;
          best = { ...candidate, box };
        }
      }
      if (best) {
        placed.push(best.box);
        labels.set(p.id, { x: best.x, y: best.y, anchor: best.anchor });
      }
    }
    return labels;
  }, [bounds]);

  const handleKey = (event: KeyboardEvent<SVGGElement>, locationId: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPickLocation(locationId);
    }
  };

  return (
    <div
      data-testid="world-minimap"
      className="world-card pointer-events-auto w-full rounded-[20px] p-3"
      role="region"
      aria-label="Mini-map of Alder's Hollow"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-[17px] leading-none text-hollow-parchment">Map</h2>
          <p className="mt-1 truncate text-[11px] text-white/50">{cameraModeLabel(cameraMode)}</p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-white/60 transition hover:border-hollow-lantern/45 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeLinecap="round" />
            </svg>
          </button>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="mt-2 h-auto w-full select-none"
        role="group"
        aria-label="Click a place to focus the camera on it"
      >
        <rect x="1" y="1" width={WIDTH - 2} height={HEIGHT - 2} rx="14" fill="#080d16" stroke="rgba(255,255,255,0.1)" />
        <image
          href="/assets/map/hollow-map.png"
          x={point(bounds.minX, bounds.minZ).x}
          y={point(bounds.minX, bounds.minZ).y}
          width={Math.max(4, point(bounds.maxX, bounds.maxZ).x - point(bounds.minX, bounds.minZ).x)}
          height={Math.max(4, point(bounds.maxX, bounds.maxZ).y - point(bounds.minX, bounds.minZ).y)}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
        <rect
          x={point(bounds.minX, bounds.minZ).x}
          y={point(bounds.minX, bounds.minZ).y}
          width={Math.max(4, point(bounds.maxX, bounds.maxZ).x - point(bounds.minX, bounds.minZ).x)}
          height={Math.max(4, point(bounds.maxX, bounds.maxZ).y - point(bounds.minX, bounds.minZ).y)}
          rx="4"
          fill="none"
          stroke="rgba(232,217,184,0.18)"
          pointerEvents="none"
        />




        {locations.map((loc) => {
          const p = point(loc.position.x, loc.position.z);
          const selected = selectedLocationId === loc.id;
          const nearby = nearbyLocationId === loc.id;
          const label = labelLayout.get(loc.id);
          return (
            <g
              key={loc.id}
              data-testid={`minimap-location-${loc.id}`}
              role="button"
              tabIndex={0}
              aria-label={`Focus camera on ${loc.name_nl}`}
              onClick={() => onPickLocation(loc.id)}
              onKeyDown={(event) => handleKey(event, loc.id)}
              style={{ cursor: "pointer", outline: "none" }}
            >
              <rect
                x={label ? label.x - 2 : p.x - 12}
                y={label ? label.y - 1 : p.y - 10}
                width={label ? (SHORT_LABELS[loc.id] ?? locationShortName(loc.id)).length * LABEL_CHAR_WIDTH + 6 : 24}
                height={label ? LABEL_HEIGHT + 2 : 20}
                fill="transparent"
              />
              <circle cx={p.x} cy={p.y} r="12" fill="transparent" />
              {nearby ? (
                <circle cx={p.x} cy={p.y} r="9" fill="none" stroke="#5eead4" strokeWidth="1.2" strokeDasharray="2 2" opacity="0.9" />
              ) : null}
              {selected ? (
                <circle cx={p.x} cy={p.y} r="8.5" fill="none" stroke="#FFB84C" strokeWidth="1.6" opacity="0.95" />
              ) : null}
              <circle cx={p.x} cy={p.y} r={selected ? 4.2 : 3.2} fill={selected ? "#FFB84C" : "#D49B54"} stroke="#080d16" strokeWidth="1" />
              {label ? (
                <text
                  x={label.x}
                  y={label.y + 6.3}
                  textAnchor={label.anchor}
                  fontSize={LABEL_FONT}
                  fill={selected ? "#FFE2AE" : "rgba(232,217,184,0.8)"}
                  stroke="#080d16"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif", pointerEvents: "none", paintOrder: "stroke" }}
                >
                  {SHORT_LABELS[loc.id] ?? locationShortName(loc.id)}
                </text>
              ) : null}
            </g>
          );
        })}

        {viewerPoint && viewerForward ? (
          <g pointerEvents="none" aria-hidden="true">
            <line
              x1={viewerPoint.x}
              y1={viewerPoint.y}
              x2={viewerForward.x}
              y2={viewerForward.y}
              stroke="#5eead4"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.85"
            />
            <circle cx={viewerPoint.x} cy={viewerPoint.y} r="3.4" fill="#5eead4" stroke="#080d16" strokeWidth="1" />
          </g>
        ) : null}

        <g pointerEvents="none" aria-hidden="true">
          <circle cx={alderPoint.x} cy={alderPoint.y} r="6.5" fill="none" stroke="#FFB84C" strokeWidth="1" opacity="0.55" />
          <circle cx={alderPoint.x} cy={alderPoint.y} r="2.6" fill="#FFB84C" stroke="#17130F" strokeWidth="0.8" />
        </g>
      </svg>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-white/40">
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" /> Alder
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-teal-300" aria-hidden="true" /> You
        </span>
        <span className="truncate">{cameraMode === "first" ? "walking in first person" : "click a place to focus"}</span>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid="world-focus-alder"
          onClick={onFocusAlder}
          className={cn("btn-ghost min-h-[40px] !px-2 !py-1.5 !text-[11px]")}
        >
          Go to Alder
        </button>
        <button
          type="button"
          data-testid="world-overview"
          onClick={onOverview}
          className="btn-ghost min-h-[40px] !px-2 !py-1.5 !text-[11px]"
        >
          Overview
        </button>
      </div>
    </div>
  );
}
