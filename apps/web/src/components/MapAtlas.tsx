"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { WorldPropRecord } from "@alders-hollow/shared";
import { town as staticTown } from "@/lib/config";
import { INTERIOR_ROOMS } from "@/lib/interiorsConfig";
import {
  buildBuildings,
  buildCallout,
  buildPois,
  buildPropMarkers,
  buildSummary,
  buildZoneOverlays,
  describePropState,
  cleanCoordinate,
  groupPoisByKind,
  placeDescription,
  placeName,
  projectToPercent,
  zoneName,
  type AtlasData,
  type LayoutLite,
  type RoomLite,
} from "@/lib/mapAtlas";
import { Icon } from "./Icon";
import { CONTAINER, cn } from "./Ui";
import styles from "@/app/map/map.module.css";

type PlaceFilter = "all" | "interior" | "outdoor";

const FALLBACK_ROOMS = INTERIOR_ROOMS as unknown as RoomLite[];
const FALLBACK_LAYOUT = staticTown as unknown as LayoutLite;

const AVIF_SRC_SET = "/assets/map/hollow-map-800.avif 800w, /assets/map/hollow-map-1600.avif 1600w";
const WEBP_SRC_SET = "/assets/map/hollow-map-800.webp 800w, /assets/map/hollow-map-1600.webp 1600w";

/** Reads the live layout from the API; throws when the response is unusable so the caller can fall back. */
async function fetchAtlasLayout(): Promise<AtlasData> {
  const response = await fetch("/api/v1/world/layout", {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`The layout service answered with status ${response.status}.`);
  }
  const raw = (await response.json()) as { layout?: unknown; interiors?: unknown };
  const layout = raw.layout as Partial<LayoutLite> | undefined;
  if (!layout || !Array.isArray(layout.locations) || !layout.bounds) {
    throw new Error("The layout response is missing its bounds or places.");
  }
  const bounds = layout.bounds;
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.minZ) ||
    !Number.isFinite(bounds.maxZ) ||
    bounds.maxX <= bounds.minX ||
    bounds.maxZ <= bounds.minZ
  ) {
    throw new Error("The layout response has invalid bounds.");
  }
  return {
    layout: {
      bounds,
      locations: layout.locations,
      zones: Array.isArray(layout.zones) ? layout.zones : [],
      waypoints: Array.isArray(layout.waypoints) ? layout.waypoints : [],
      bridges: Array.isArray(layout.bridges) ? layout.bridges : [],
      water: Array.isArray(layout.water) ? layout.water : [],
    },
    interiors: Array.isArray(raw.interiors) ? (raw.interiors as RoomLite[]) : [],
  };
}

async function fetchAtlasProps(): Promise<WorldPropRecord[]> {
  const response = await fetch("/api/v1/world/props", {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`The prop state answered with status ${response.status}.`);
  }
  const raw = (await response.json()) as { props?: unknown };
  return Array.isArray(raw.props) ? (raw.props as WorldPropRecord[]) : [];
}

function MapSkeleton() {
  return (
    <div className={cn(styles.plate, "p-4 sm:p-5")} role="status" aria-live="polite" aria-busy="true" data-testid="loading-skeleton">
      <div className="flex items-center justify-between gap-3">
        <div className={cn(styles.skeleton, "h-3 w-36")} />
        <div className={cn(styles.skeleton, "h-3 w-24")} />
      </div>
      <div className={cn(styles.skeleton, "mt-4 aspect-[3200/2320] w-full rounded-lg")} />
      <div className="mt-4 flex flex-wrap gap-3">
        <div className={cn(styles.skeleton, "h-3 w-24")} />
        <div className={cn(styles.skeleton, "h-3 w-32")} />
        <div className={cn(styles.skeleton, "h-3 w-20")} />
      </div>
      <p className="mt-4 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-[rgba(232,217,184,0.6)]">
        Surveying the Hollow…
      </p>
    </div>
  );
}

export function MapAtlas() {
  const [data, setData] = useState<AtlasData | null>(null);
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<PlaceFilter>("all");
  const [showPois, setShowPois] = useState(true);
  const [showCallout, setShowCallout] = useState(true);
  const [showProps, setShowProps] = useState(true);
  const [props, setProps] = useState<WorldPropRecord[]>([]);
  const [propsError, setPropsError] = useState<string | null>(null);
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchAtlasLayout()
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setStale(false);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        // Fall back to the saved survey so the plate never goes blank; say so clearly.
        setData({ layout: FALLBACK_LAYOUT, interiors: FALLBACK_ROOMS });
        setStale(true);
        setError(cause instanceof Error ? cause.message : "The live layout could not be read.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    let cancelled = false;
    fetchAtlasProps()
      .then((next) => {
        if (cancelled) return;
        setProps(next);
        setPropsError(null);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setProps([]);
        setPropsError(cause instanceof Error ? cause.message : "The live prop state could not be read.");
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const roomsByPlace = useMemo(() => {
    const map = new Map<string, RoomLite>();
    for (const room of data?.interiors ?? []) {
      if (room.building_id) map.set(room.building_id, room);
      if (room.location_id) map.set(room.location_id, room);
    }
    return map;
  }, [data]);

  const layout = data?.layout ?? FALLBACK_LAYOUT;
  const locations = layout.locations ?? [];
  const zones = layout.zones ?? [];
  const interiors = data?.interiors ?? FALLBACK_ROOMS;

  useEffect(() => {
    if (selectedId && locations.some((place) => place.id === selectedId)) return;
    if (locations.length === 0) {
      if (selectedId) setSelectedId(null);
      return;
    }
    const firstWithRoom = locations.find((place) => roomsByPlace.has(place.id)) ?? locations[0];
    setSelectedId(firstWithRoom?.id ?? null);
  }, [locations, roomsByPlace, selectedId]);

  const bounds = layout.bounds;
  const pois = useMemo(() => buildPois(layout), [layout]);
  const poiGroups = useMemo(() => groupPoisByKind(pois), [pois]);
  const buildings = useMemo(() => buildBuildings(layout, interiors), [layout, interiors]);
  const summary = useMemo(() => buildSummary(layout, interiors), [layout, interiors]);
  const callout = useMemo(() => buildCallout(layout, interiors, selectedId, zones), [layout, interiors, selectedId, zones]);
  const propMarkers = useMemo(() => buildPropMarkers(layout, interiors, props), [layout, interiors, props]);
  const zoneOverlays = useMemo(() => buildZoneOverlays(layout), [layout]);
  const selectedProp = useMemo(
    () => propMarkers.find((prop) => prop.id === selectedPropId) ?? null,
    [propMarkers, selectedPropId],
  );

  const markers = useMemo(
    () =>
      locations.map((place, index) => {
        const point = projectToPercent(bounds, place.position?.x ?? bounds.minX, place.position?.z ?? bounds.minZ);
        const room = roomsByPlace.get(place.id) ?? null;
        return {
          place,
          index,
          number: index + 1,
          room,
          left: point.left,
          top: point.top,
        };
      }),
    [locations, roomsByPlace, bounds],
  );

  const interiorCount = markers.filter((marker) => marker.room).length;
  const outdoorCount = markers.length - interiorCount;

  const filteredMarkers = markers.filter((marker) => {
    if (filter === "interior") return Boolean(marker.room);
    if (filter === "outdoor") return !marker.room;
    return true;
  });

  const selected = markers.find((marker) => marker.place.id === selectedId) ?? null;
  const selectedRoom = selected?.room ?? null;

  const retry = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  const choose = useCallback((id: string) => {
    setSelectedId(id);
  }, []);

  return (
    <div className="pb-24">
      <header className="relative overflow-hidden border-b border-[rgba(232,217,184,0.18)]">
        <div className="pointer-events-none absolute inset-0 hollow-grid opacity-25" aria-hidden="true" />
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(255,184,76,0.55)] to-transparent"
          aria-hidden="true"
        />
        <div className={cn(CONTAINER, "relative flex flex-col gap-6 pb-8 pt-7 sm:pb-10 sm:pt-9 lg:flex-row lg:items-end lg:justify-between lg:gap-10")}>
          <div className="min-w-0 max-w-2xl">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-hollow-lantern">
              Map / Field atlas plate I
            </p>
            <h1 className="mt-3 text-balance font-display text-4xl leading-[1.05] tracking-[-0.015em] text-hollow-parchment sm:text-5xl">
              The Hollow, surveyed
            </h1>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[rgba(232,217,184,0.78)] sm:text-base">
              One plate for the whole valley: the lantern paths, the water, the hills, and every place where Alder
              stops to work or rest. Circles mark open places, diamonds mark the rooms you can step into, and small
              brass marks follow the surveyed waypoints between them.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link href="/" className="btn-primary">
              <Icon name="walk" className="h-4 w-4" />
              Enter the Hollow
            </Link>
            <Link href="/brain" className="btn-ghost">
              <Icon name="brain" className="h-4 w-4" />
              Brain MRI
            </Link>
          </div>
        </div>
      </header>

      <div className={cn(CONTAINER, "space-y-6 pt-7")}>
        {loading && !data ? <MapSkeleton /> : null}

        {data && locations.length === 0 ? (
          <div className="panel flex min-h-[220px] flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <Icon name="map" className="h-8 w-8 text-hollow-lantern" />
            <h2 className="font-display text-2xl text-hollow-parchment">No places surveyed yet</h2>
            <p className="max-w-md text-sm leading-relaxed text-[rgba(232,217,184,0.72)]">
              The layout answer came back without any places. The valley is still there; reload the survey in a
              moment.
            </p>
            <button type="button" onClick={retry} className="btn-ghost">
              <Icon name="refresh" className="h-4 w-4" />
              Reload survey
            </button>
          </div>
        ) : null}

        {data && locations.length > 0 ? (
          <>
            {stale ? (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-[#D08770]/45 bg-[#D08770]/10 px-4 py-3 text-sm text-[#f2c8b8] sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="min-w-0 break-words">
                  The live layout is unreachable ({error}). Showing the saved survey instead.
                </span>
                <button type="button" onClick={retry} className="btn-ghost shrink-0 !min-h-[44px] !border-[#D08770]/50 !text-[#f2c8b8]">
                  <Icon name="refresh" className="h-4 w-4" />
                  Try again
                </button>
              </div>
            ) : null}

            <section className={styles.plate} aria-labelledby="map-plate-title">
              <div className={styles.plateHead}>
                <h2 id="map-plate-title" className={styles.plateLabel}>
                  <Icon name="map" className="h-4 w-4" />
                  Plate I: Alder&apos;s Hollow
                </h2>
                <div className={styles.plateHeadActions}>
                  <p className={styles.plateMeta}>
                    {summary.places} places
                    <span aria-hidden="true"> · </span>
                    {summary.interiors} rooms
                    <span aria-hidden="true"> · </span>
                    {summary.waypoints} waypoints
                    <span aria-hidden="true"> · </span>
                    {summary.zones} zones
                  </p>
                  <button
                    type="button"
                    onClick={retry}
                    disabled={loading}
                    className={styles.refreshBtn}
                    aria-label="Refresh survey data"
                  >
                    <Icon name="refresh" className={cn("h-4 w-4", loading && styles.spin)} />
                    {loading ? "Surveying…" : "Refresh"}
                  </button>
                </div>
              </div>

              <div className={styles.layerBar} role="group" aria-label="Map layers">
                <button
                  type="button"
                  onClick={() => setShowPois((value) => !value)}
                  aria-pressed={showPois}
                  className={cn(styles.chip, showPois && styles.chipActive)}
                  data-testid="map-toggle-pois"
                >
                  <span className={styles.legendDot} aria-hidden="true">
                    ·
                  </span>
                  POIs &amp; waypoints {summary.waypoints}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCallout((value) => !value)}
                  aria-pressed={showCallout}
                  className={cn(styles.chip, showCallout && styles.chipActive)}
                  data-testid="map-toggle-callout"
                >
                  <span className={cn(styles.legendDot, styles.legendDiamond)} aria-hidden="true">
                    <span>i</span>
                  </span>
                  Callout
                </button>
                <button
                  type="button"
                  onClick={() => setShowProps((value) => !value)}
                  aria-pressed={showProps}
                  className={cn(styles.chip, showProps && styles.chipActive)}
                  data-testid="map-toggle-props"
                >
                  <span className={styles.legendDot} aria-hidden="true">
                    ◆
                  </span>
                  Live props {propMarkers.length}
                </button>
                <span className={styles.layerHint}>
                  {summary.lanternPois} lantern waypoints · {summary.bridges} bridge ·{" "}
                  {summary.lockedZones === 1 ? "1 zone still locked" : `${summary.lockedZones} zones still locked`}
                </span>
              </div>

              <div className={styles.scrollArea}>
                <div className={styles.stage}>
                  <picture>
                    <source type="image/avif" srcSet={AVIF_SRC_SET} sizes="(min-width: 1280px) 1216px, 100vw" />
                    <source type="image/webp" srcSet={WEBP_SRC_SET} sizes="(min-width: 1280px) 1216px, 100vw" />
                    <img
                      src="/assets/map/hollow-map-1600.webp"
                      srcSet={WEBP_SRC_SET}
                      sizes="(min-width: 1280px) 1216px, 100vw"
                      width={1600}
                      height={1160}
                      alt="Surveyed map of Alder's Hollow with hills, paths, lantern marks and buildings."
                      className={styles.mapImage}
                      decoding="async"
                    />
                  </picture>

                  <div className={styles.zoneLayer} data-testid="map-zone-layer">
                    {zoneOverlays.map((zone) => (
                      <span
                        key={zone.id}
                        className={cn(styles.zoneOverlay, zone.unlocked ? styles.zoneOpen : styles.zoneLocked)}
                        data-testid={`map-zone-${zone.id}`}
                        title={`${zone.name} · ${zone.unlocked ? "unlocked" : "locked"}`}
                        style={{
                          left: `${zone.left}%`,
                          top: `${zone.top}%`,
                          width: `${zone.width}%`,
                          height: `${zone.height}%`,
                        }}
                      >
                        <span className={styles.zoneLabel}>{zone.name}</span>
                      </span>
                    ))}
                  </div>

                  {showPois ? (
                    <div className={styles.poiLayer} aria-hidden="true" data-testid="map-poi-layer">
                      {pois.map((poi) => (
                        <span
                          key={poi.id}
                          className={styles.poiDot}
                          data-kind={poi.kind}
                          data-lantern={poi.lantern ? "true" : "false"}
                          style={{ left: `${poi.left}%`, top: `${poi.top}%` }}
                          title={`${poi.name} · ${poi.kindLabel}${poi.lantern ? " · lantern" : ""}`}
                        />
                      ))}
                    </div>
                  ) : null}

                  {showProps ? (
                    <div className={styles.propLayer} role="group" aria-label="Live world props" data-testid="map-prop-layer">
                      {propMarkers.map((prop) => (
                        <button
                          key={prop.id}
                          type="button"
                          data-testid={`map-prop-${prop.id}`}
                          aria-label={`${prop.name}, ${prop.kindLabel}, ${prop.detail}`}
                          aria-pressed={selectedPropId === prop.id}
                          title={`${prop.name} · ${prop.kindLabel} · ${prop.detail}${prop.locked ? " · locked" : ""}`}
                          onClick={() => setSelectedPropId(prop.id)}
                          className={cn(
                            styles.propMarker,
                            prop.locked && styles.propMarkerLocked,
                            selectedPropId === prop.id && styles.propMarkerSelected,
                          )}
                          style={{ left: `${prop.left}%`, top: `${prop.top}%` }}
                        >
                          <span className={styles.propDot} data-kind={prop.kind} />
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <div
                    key={`markers-${attempt}`}
                    className={cn(styles.markerLayer, "atlas-ink-in")}
                    role="group"
                    aria-label="Places on the map"
                  >
                    {markers.map((marker) => {
                      const isSelected = marker.place.id === selectedId;
                      const name = placeName(marker.place);
                      const dimmed = filter !== "all" && (filter === "interior") !== Boolean(marker.room);
                      return (
                        <button
                          key={marker.place.id}
                          type="button"
                          data-testid={`map-marker-${marker.place.id}`}
                          aria-label={`${name}${marker.room ? ", enterable interior" : ", outdoor place"}`}
                          aria-pressed={isSelected}
                          title={name}
                          onClick={() => choose(marker.place.id)}
                          className={cn(
                            styles.marker,
                            marker.room && styles.markerInterior,
                            isSelected && styles.markerSelected,
                            dimmed && styles.markerDim,
                          )}
                          style={{ left: `${marker.left}%`, top: `${marker.top}%` }}
                        >
                          <span className={styles.markerInner}>
                            <span className={styles.markerNum}>{marker.number}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {showCallout && callout ? (
                    <>
                      <svg
                        className={styles.leaderSvg}
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                        data-testid="map-leader-line"
                      >
                        <path
                          key={callout.placeId}
                          className={styles.leaderPath}
                          pathLength={1}
                          d={`M ${callout.left} ${callout.top} L ${callout.anchorX} ${callout.anchorY}`}
                        />
                        <circle
                          key={`dot-${callout.placeId}`}
                          className={styles.leaderDot}
                          cx={callout.anchorX}
                          cy={callout.anchorY}
                          r="0.7"
                        />
                      </svg>
                      <div
                        key={callout.placeId}
                        className={styles.mapCallout}
                        style={{ left: `${callout.calloutLeft}%`, top: `${callout.calloutTop}%` }}
                        data-testid="map-callout"
                      >
                        <span className={styles.calloutKicker}>
                          {callout.isInterior
                            ? `Room ${String(selected?.number ?? "").padStart(2, "0")}`
                            : `Place ${String(selected?.number ?? "").padStart(2, "0")}`}
                        </span>
                        <strong className={styles.calloutName}>{callout.name}</strong>
                        <span className={styles.calloutMeta}>
                          {callout.zoneName}
                          {callout.isInterior
                            ? ` · ${callout.propCount} props`
                            : callout.zoneUnlocked === false
                              ? " · locked"
                              : ""}
                        </span>
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <div className={styles.legendRow} aria-label="Legend">
                <span className={styles.legendItem}>
                  <span className={styles.legendDot} aria-hidden="true">
                    <span>1</span>
                  </span>
                  Open place or landmark
                </span>
                <span className={styles.legendItem}>
                  <span className={cn(styles.legendDot, styles.legendDiamond)} aria-hidden="true">
                    <span>2</span>
                  </span>
                  Building · enterable room
                </span>
                <span className={styles.legendItem}>
                  <span className={styles.legendPoi} aria-hidden="true" />
                  Waypoint / POI (lantern, bridge, gate)
                </span>
                <span className={styles.legendItem}>
                  <span
                    className={styles.legendDot}
                    aria-hidden="true"
                    style={{ background: "var(--atlas-amber)", borderColor: "#fff3d6", color: "#17130f" }}
                  >
                    ✓
                  </span>
                  Selected place &amp; callout
                </span>
              </div>
              <p className={styles.panHint}>
                Swipe the plate sideways to pan across all {locations.length} markers and {summary.waypoints} waypoints.
              </p>
            </section>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
              <section className={cn(styles.sheet, "min-w-0 overflow-hidden")} aria-labelledby="selected-place-title" aria-live="polite">
                {selected ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
                          Selected place
                        </p>
                        <h2 id="selected-place-title" className="mt-2 break-words font-display text-2xl leading-tight text-hollow-parchment sm:text-3xl">
                          {placeName(selected.place)}
                        </h2>
                        <p className="mt-1.5 text-xs text-[rgba(232,217,184,0.65)]">
                          Marker {selected.number} of {locations.length} / {zoneName(zones, selected.place.zone)}
                        </p>
                      </div>
                      <span className={cn(styles.indexNum, selectedRoom && styles.indexNumInterior, "!h-9 !w-9 !text-xs")} aria-hidden="true">
                        {selected.number}
                      </span>
                    </div>

                    {placeDescription(selected.place) ? (
                      <p className="border-t border-[rgba(232,217,184,0.14)] px-4 py-4 text-sm leading-relaxed text-[rgba(232,217,184,0.82)] sm:px-5">
                        {placeDescription(selected.place)}
                      </p>
                    ) : (
                      <p className="border-t border-[rgba(232,217,184,0.14)] px-4 py-4 text-sm leading-relaxed text-[rgba(232,217,184,0.6)] sm:px-5">
                        The survey has no field note for this place yet, only its position.
                      </p>
                    )}

                    <dl className={styles.detailKv}>
                      <div>
                        <dt>Survey point</dt>
                        <dd>
                          E {cleanCoordinate(selected.place.position.x)} / N {cleanCoordinate(selected.place.position.z)}
                        </dd>
                      </div>
                      <div>
                        <dt>Region</dt>
                        <dd>
                          {zoneName(zones, selected.place.zone)}
                          {callout?.zoneUnlocked === false ? " (locked)" : callout?.zoneUnlocked === true ? " (open)" : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>Building / room</dt>
                        <dd>
                          {selectedRoom
                            ? selectedRoom.name_nl ?? `${placeName(selected.place)} interior`
                            : "Open ground, no interior"}
                        </dd>
                      </div>
                      <div>
                        <dt>Room size</dt>
                        <dd>
                          {callout?.roomSize
                            ? `${callout.roomSize}${callout.wallHeight ? ` · ${callout.wallHeight.toFixed(1)} m high` : ""}`
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>Furnishings</dt>
                        <dd>{selectedRoom ? `${callout?.propCount ?? 0} props in the room` : "—"}</dd>
                      </div>
                      <div>
                        <dt>Lights</dt>
                        <dd>{selectedRoom ? `${callout?.lightCount ?? 0} lamps` : "—"}</dd>
                      </div>
                    </dl>

                    {callout && callout.nearbyPois.length > 0 ? (
                      <div className="border-b border-[rgba(232,217,184,0.14)] px-4 py-4 sm:px-5">
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
                          Waypoints &amp; POIs here
                        </p>
                        <ul className={styles.detailPoiList}>
                          {callout.nearbyPois.map((poi) => (
                            <li key={poi.id} className={styles.detailPoiItem}>
                              <span className={styles.poiKindTag}>{poi.kindLabel}</span>
                              <span className="min-w-0 break-words">{poi.name}</span>
                              {poi.lantern ? <Icon name="spark" className="h-3.5 w-3.5 shrink-0 text-hollow-lantern" /> : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {callout && callout.actions.length > 0 ? (
                      <div className="border-b border-[rgba(232,217,184,0.14)] px-4 py-4 sm:px-5">
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
                          Alder&apos;s actions here
                        </p>
                        <ul className={styles.detailActionList}>
                          {callout.actions.map((action) => (
                            <li key={action}>{action}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2.5 px-4 py-4 sm:px-5">
                      <Link href="/" className="btn-primary !min-h-[44px]">
                        <Icon name="walk" className="h-4 w-4" />
                        Walk there in the world
                      </Link>
                      <Link href="/memories" className="btn-ghost !min-h-[44px]">
                        <Icon name="book" className="h-4 w-4" />
                        What Alder remembers here
                      </Link>
                    </div>
                  </>
                ) : (
                  <div className="p-5">
                    <h2 id="selected-place-title" className="font-display text-2xl text-hollow-parchment">
                      Pick a place on the plate
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[rgba(232,217,184,0.72)]">
                      Choose a numbered marker or a row in the index to read its field note, coordinates, room details
                      and nearby waypoints.
                    </p>
                  </div>
                )}
              </section>

              <section className={cn(styles.sheet, "min-w-0 p-4 sm:p-5")} aria-labelledby="place-index-title">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
                      Index of places
                    </p>
                    <h2 id="place-index-title" className="mt-1.5 font-display text-2xl text-hollow-parchment">
                      {filter === "all"
                        ? `All ${locations.length} places`
                        : filter === "interior"
                          ? `${interiorCount} enterable rooms`
                          : `${outdoorCount} open places`}
                    </h2>
                  </div>
                  <div className={styles.chipRow} role="group" aria-label="Filter places">
                    {(
                      [
                        { id: "all", label: `All ${locations.length}` },
                        { id: "interior", label: `Rooms ${interiorCount}` },
                        { id: "outdoor", label: `Open ${outdoorCount}` },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setFilter(option.id)}
                        aria-pressed={filter === option.id}
                        className={cn(styles.chip, filter === option.id && styles.chipActive)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredMarkers.length === 0 ? (
                  <p className="mt-4 rounded-lg border border-dashed border-[rgba(232,217,184,0.24)] px-4 py-6 text-center text-sm text-[rgba(232,217,184,0.66)]">
                    No places match this filter. Choose{" "}
                    <button type="button" className="underline decoration-hollow-lantern/50 underline-offset-2" onClick={() => setFilter("all")}>
                      All {locations.length}
                    </button>{" "}
                    to see the whole survey.
                  </p>
                ) : (
                  <ul className={cn(styles.indexList, "mt-3")}>
                    {filteredMarkers.map((marker) => {
                      const isSelected = marker.place.id === selectedId;
                      const name = placeName(marker.place);
                      const description = placeDescription(marker.place);
                      return (
                        <li key={marker.place.id} className="min-w-0">
                          <button
                            type="button"
                            data-testid={`map-index-${marker.place.id}`}
                            onClick={() => choose(marker.place.id)}
                            aria-pressed={isSelected}
                            className={cn(styles.indexItem, isSelected && styles.indexItemActive)}
                          >
                            <span className={cn(styles.indexNum, marker.room && styles.indexNumInterior)} aria-hidden="true">
                              {marker.number}
                            </span>
                            <span className="min-w-0">
                              <span className={styles.indexName}>{name}</span>
                              <span className={styles.indexSub}>
                                {zoneName(zones, marker.place.zone)} / E {cleanCoordinate(marker.place.position.x)}, N{" "}
                                {cleanCoordinate(marker.place.position.z)}
                                {description ? ` — ${description}` : ""}
                              </span>
                            </span>
                            <span className={styles.indexTag}>{marker.room ? "Building" : "Open"}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <p className="mt-4 border-t border-[rgba(232,217,184,0.14)] pt-3 text-[11px] leading-relaxed text-[rgba(232,217,184,0.6)]">
                  Positions come from the live layout of the valley. The plate is drawn from the surveyed terrain and
                  lantern paths; hills and water are illustrative, not a navigation grid.
                </p>
              </section>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
              <section className={cn(styles.sheet, "min-w-0 p-4 sm:p-5")} aria-labelledby="buildings-title">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
                      Buildings &amp; rooms
                    </p>
                    <h2 id="buildings-title" className="mt-1.5 font-display text-2xl text-hollow-parchment">
                      {buildings.length} rooms you can enter
                    </h2>
                  </div>
                  <span className="text-[11px] text-[rgba(232,217,184,0.62)]">From the interior layout</span>
                </div>
                {buildings.length === 0 ? (
                  <p className="mt-4 rounded-lg border border-dashed border-[rgba(232,217,184,0.24)] px-4 py-6 text-center text-sm text-[rgba(232,217,184,0.66)]">
                    The layout has no interior rooms yet.
                  </p>
                ) : (
                  <div className={styles.buildingGrid}>
                    {buildings.map((building) => {
                      const isSelected = building.placeId === selectedId;
                      return (
                        <button
                          key={building.id}
                          type="button"
                          data-testid={`map-building-${building.id}`}
                          onClick={() => choose(building.placeId)}
                          aria-pressed={isSelected}
                          className={cn(styles.buildingCard, isSelected && styles.buildingCardActive)}
                        >
                          <span className={styles.buildingName}>{building.name}</span>
                          <span className={styles.buildingMeta}>
                            {building.roomWidth && building.roomDepth
                              ? `${building.roomWidth} × ${building.roomDepth} m`
                              : "Room bounds unlisted"}
                            {building.wallHeight ? ` · ${building.wallHeight.toFixed(1)} m high` : ""}
                          </span>
                          <span className={styles.buildingMeta}>
                            {building.propCount} props · {building.lightCount} lamps
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={cn(styles.sheet, "min-w-0 p-4 sm:p-5")} aria-labelledby="pois-title">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
                      Waypoints &amp; POIs
                    </p>
                    <h2 id="pois-title" className="mt-1.5 font-display text-2xl text-hollow-parchment">
                      {summary.waypoints} surveyed waypoints
                    </h2>
                  </div>
                  <span className="text-[11px] text-[rgba(232,217,184,0.62)]">{summary.lanternPois} with a lantern</span>
                </div>
                <div className={styles.poiKindRow}>
                  {poiGroups.map((group) => (
                    <span key={group.kind} className={styles.poiKindTag}>
                      {group.label} {group.count}
                    </span>
                  ))}
                </div>
                <details className={styles.poiDetails} open>
                  <summary className={styles.poiSummary}>
                    <span>Show all {pois.length} waypoints</span>
                    <Icon name="map" className="h-4 w-4" />
                  </summary>
                  <ul className={styles.poiGrid} data-testid="map-poi-list">
                    {pois.map((poi) => (
                      <li key={poi.id} className={styles.poiItem}>
                        <span className={cn(styles.legendPoi, styles.legendPoiSmall)} aria-hidden="true" />
                        <span className="min-w-0">
                          <span className={styles.poiListName}>{poi.name}</span>
                          <span className={styles.poiListMeta}>
                            {poi.kindLabel}
                            {poi.lantern ? " · lantern" : ""} · E {cleanCoordinate(poi.x)}, N {cleanCoordinate(poi.z)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </section>

              <section
                className={cn(styles.sheet, "min-w-0 p-4 sm:p-5 lg:col-span-2")}
                aria-labelledby="props-title"
                data-testid="map-props-section"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-hollow-lantern">
                      Live world state
                    </p>
                    <h2 id="props-title" className="mt-1.5 font-display text-2xl text-hollow-parchment">
                      {propMarkers.length} props from world_props_state
                    </h2>
                  </div>
                  <span className="text-[11px] text-[rgba(232,217,184,0.62)]">
                    doors · cabinets · shards · pond water · storage · items · hats
                  </span>
                </div>
                {propsError ? (
                  <p role="alert" className="mt-3 rounded-lg border border-[#D08770]/45 bg-[#D08770]/10 px-3 py-2 text-sm text-[#f2c8b8]">
                    Live prop state unavailable: {propsError}. Zone overlays and the layout still come from the live layout.
                  </p>
                ) : null}
                {selectedProp ? (
                  <p className="mt-3 rounded-lg border border-[rgba(255,184,76,0.45)] bg-[rgba(255,184,76,0.08)] px-3 py-2 text-sm text-hollow-parchment">
                    <strong>{selectedProp.name}</strong> · {selectedProp.zoneName} · {selectedProp.detail}
                    {selectedProp.locked ? " · zone locked" : ""} · updated by {selectedProp.updated_by}
                  </p>
                ) : null}
                {propMarkers.length === 0 ? (
                  <p className="mt-4 rounded-lg border border-dashed border-[rgba(232,217,184,0.24)] px-4 py-6 text-center text-sm text-[rgba(232,217,184,0.66)]">
                    {propsError ? "No prop state could be read right now." : "No world props recorded yet."}
                  </p>
                ) : (
                  <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="map-prop-list">
                    {props.map((prop) => {
                      const marker = propMarkers.find((item) => item.id === prop.id);
                      return (
                        <li key={prop.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedPropId(prop.id)}
                            aria-pressed={selectedPropId === prop.id}
                            className={cn(styles.buildingCard, selectedPropId === prop.id && styles.buildingCardActive)}
                          >
                            <span className={styles.buildingName}>{prop.label?.trim() || prop.id}</span>
                            <span className={styles.buildingMeta}>
                              {marker?.kindLabel ?? prop.kind} · {zoneName(zones, prop.zone_id)} · {describePropState(prop)}
                            </span>
                            <span className={styles.buildingMeta}>
                              {prop.locked ? "Zone locked" : "Unlocked zone"} · updated by {prop.updated_by}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
