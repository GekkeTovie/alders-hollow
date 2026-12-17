"use client";

import { useMemo } from "react";
import type { KeyboardEvent } from "react";
import { isZoneOpen } from "@alders-hollow/shared";
import { locations, locationShortName, town, waypoints, zones } from "@/lib/config";
import { cameraModeLabel, minimapPoint, type CameraMode, type ViewerState } from "@/lib/worldControls";
import { cn } from "./Ui";

const WIDTH = 220;
const HEIGHT = 176;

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

function nodeZone(id: string): string | null {
  return locations.find((loc) => loc.id === id)?.zone ?? waypoints.find((wp) => wp.id === id)?.zone ?? null;
}

function edgePairs(): Array<[string, string]> {
  const graph = town.waypoint_graph as Record<string, string[]>;
  const seen = new Set<string>();
  const pairs: Array<[string, string]> = [];
  for (const [from, neighbours] of Object.entries(graph)) {
    if (!isZoneOpen(town, nodeZone(from))) continue;
    for (const to of neighbours) {
      if (!isZoneOpen(town, nodeZone(to))) continue;
      const key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push([from, to]);
    }
  }
  return pairs;
}

const EDGES = edgePairs();
const LOCKED_ZONES = zones.filter((zone) => !zone.unlocked);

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

  const water = town.water?.[0];
  const waterCenter = water ? point(water.x, water.z) : null;
  const waterEdge = water ? point(water.x + water.rx, water.z + water.rz) : null;

  const handleKey = (event: KeyboardEvent<SVGGElement>, locationId: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPickLocation(locationId);
    }
  };

  return (
    <div
      data-testid="world-minimap"
      className="panel pointer-events-auto w-full rounded-2xl p-3"
      role="region"
      aria-label="Mini-kaart van Alder's Hollow"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow">Kaart</p>
          <p className="truncate text-[11px] text-white/50">{cameraModeLabel(cameraMode)}</p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Kaart sluiten"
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
        aria-label="Klik op een plek om erheen te gaan"
      >
        <rect x="1" y="1" width={WIDTH - 2} height={HEIGHT - 2} rx="14" fill="#080d16" stroke="rgba(255,255,255,0.1)" />
        <rect
          x={point(bounds.minX, bounds.minZ).x}
          y={point(bounds.minX, bounds.minZ).y}
          width={Math.max(4, point(bounds.maxX, bounds.maxZ).x - point(bounds.minX, bounds.minZ).x)}
          height={Math.max(4, point(bounds.maxX, bounds.maxZ).y - point(bounds.minX, bounds.minZ).y)}
          rx="4"
          fill="rgba(255,255,255,0.02)"
          stroke="rgba(232,217,184,0.08)"
          strokeDasharray="3 4"
          pointerEvents="none"
        />

        {waterCenter && waterEdge && water ? (
          <ellipse
            cx={waterCenter.x}
            cy={waterCenter.y}
            rx={Math.max(2, Math.abs(waterEdge.x - waterCenter.x))}
            ry={Math.max(1.5, Math.abs(waterEdge.y - waterCenter.y))}
            fill="rgba(94,180,220,0.22)"
            stroke="rgba(125,211,252,0.4)"
            strokeWidth="0.8"
            pointerEvents="none"
          />
        ) : null}

        {LOCKED_ZONES.map((zone) => {
          const center = point(zone.center.x, zone.center.z);
          const edge = point(zone.center.x + zone.radius, zone.center.z + zone.radius);
          const rx = Math.max(4, Math.abs(edge.x - center.x));
          const ry = Math.max(3, Math.abs(edge.y - center.y));
          return (
            <g key={zone.id} pointerEvents="none" aria-hidden="true">
              <ellipse
                cx={center.x}
                cy={center.y}
                rx={rx}
                ry={ry}
                fill="rgba(255,184,76,0.035)"
                stroke="rgba(232,217,184,0.22)"
                strokeWidth="0.7"
                strokeDasharray="3 3"
              />
              <text
                x={center.x}
                y={center.y + 2}
                textAnchor="middle"
                fontSize="5.4"
                fill="rgba(232,217,184,0.45)"
                style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
              >
                {zone.name_nl.length > 18 ? `${zone.name_nl.slice(0, 17)}…` : zone.name_nl}
              </text>
            </g>
          );
        })}

        {EDGES.map(([from, to]) => {
          const a = nodePositions.get(from);
          const b = nodePositions.get(to);
          if (!a || !b) return null;
          const p1 = point(a.x, a.z);
          const p2 = point(b.x, b.z);
          return (
            <line
              key={`${from}|${to}`}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke="rgba(232,217,184,0.14)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          );
        })}

        {locations.map((loc) => {
          const p = point(loc.position.x, loc.position.z);
          const selected = selectedLocationId === loc.id;
          const nearby = nearbyLocationId === loc.id;
          const labelLeft = p.x > WIDTH * 0.62;
          return (
            <g
              key={loc.id}
              data-testid={`minimap-location-${loc.id}`}
              role="button"
              tabIndex={0}
              aria-label={`Ga naar ${loc.name_nl}`}
              onClick={() => onPickLocation(loc.id)}
              onKeyDown={(event) => handleKey(event, loc.id)}
              style={{ cursor: "pointer", outline: "none" }}
            >
              <rect
                x={labelLeft ? p.x - 68 : p.x - 12}
                y={p.y - 10}
                width={80}
                height={20}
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
              <text
                x={labelLeft ? p.x - 7 : p.x + 7}
                y={p.y + 3}
                textAnchor={labelLeft ? "end" : "start"}
                fontSize="6.6"
                fill={selected ? "#FFE2AE" : "rgba(232,217,184,0.72)"}
                style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif", pointerEvents: "none" }}
              >
                {locationShortName(loc.id)}
              </text>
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

      <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[8px] uppercase tracking-[0.1em] text-white/35">
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" /> Alder
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-teal-300" aria-hidden="true" /> Jij
        </span>
        <span className="truncate">{cameraMode === "first" ? "loop in 1e persoon" : "tik om te kijken"}</span>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid="world-focus-alder"
          onClick={onFocusAlder}
          className={cn("btn-ghost min-h-[40px] !px-2 !py-1.5 !text-[11px]")}
        >
          Naar Alder
        </button>
        <button
          type="button"
          data-testid="world-overview"
          onClick={onOverview}
          className="btn-ghost min-h-[40px] !px-2 !py-1.5 !text-[11px]"
        >
          Overzicht
        </button>
      </div>
    </div>
  );
}
