"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { town as staticTown } from "@/lib/config";
import { INTERIOR_ROOMS } from "@/lib/interiorsConfig";
import { Icon } from "./Icon";
import { CONTAINER, cn } from "./Ui";
import styles from "@/app/map/map.module.css";

interface PlaceLite {
  id: string;
  name_nl?: string;
  name?: string;
  description_nl?: string;
  description?: string;
  position: { x: number; z: number };
  zone?: string | null;
}

interface ZoneLite {
  id: string;
  name_nl?: string;
  name?: string;
}

interface BoundsLite {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface LayoutLite {
  bounds: BoundsLite;
  locations: PlaceLite[];
  zones?: ZoneLite[];
}

interface RoomLite {
  building_id: string;
  location_id?: string;
  name_nl?: string;
  room_bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  props?: unknown[];
}

interface AtlasData {
  layout: LayoutLite;
  interiors: RoomLite[];
}

type PlaceFilter = "all" | "interior" | "outdoor";

const FALLBACK_ROOMS = INTERIOR_ROOMS as unknown as RoomLite[];
const FALLBACK_LAYOUT = staticTown as unknown as LayoutLite;

const AVIF_SRC_SET = "/assets/map/hollow-map-800.avif 800w, /assets/map/hollow-map-1600.avif 1600w";
const WEBP_SRC_SET = "/assets/map/hollow-map-800.webp 800w, /assets/map/hollow-map-1600.webp 1600w";

function clampPercent(value: number): number {
  return Math.max(1.5, Math.min(98.5, value));
}

function cleanCoordinate(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : "—";
}

function placeName(place: PlaceLite): string {
  const name = place.name_nl ?? place.name;
  return typeof name === "string" && name.trim() ? name.trim() : place.id.replace(/[_-]+/g, " ");
}

function placeDescription(place: PlaceLite): string {
  return (place.description_nl ?? place.description ?? "").trim();
}

function zoneName(zones: ZoneLite[], zoneId: string | null | undefined): string {
  if (!zoneId) return "Uncharted ground";
  const zone = zones.find((item) => item.id === zoneId);
  const name = zone?.name_nl ?? zone?.name;
  if (typeof name === "string" && name.trim()) return name.trim();
  return zoneId.replace(/[_-]+/g, " ").replace(/^\w/, (char) => char.toUpperCase());
}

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
      zones: Array.isArray(layout.zones) ? (layout.zones as ZoneLite[]) : [],
    },
    interiors: Array.isArray(raw.interiors) ? (raw.interiors as RoomLite[]) : [],
  };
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

  const roomsByPlace = useMemo(() => {
    const map = new Map<string, RoomLite>();
    for (const room of data?.interiors ?? []) {
      if (room.building_id) map.set(room.building_id, room);
      if (room.location_id) map.set(room.location_id, room);
    }
    return map;
  }, [data]);

  const locations = data?.layout.locations ?? [];
  const zones = data?.layout.zones ?? [];

  useEffect(() => {
    if (selectedId && locations.some((place) => place.id === selectedId)) return;
    if (locations.length === 0) {
      if (selectedId) setSelectedId(null);
      return;
    }
    const firstWithRoom = locations.find((place) => roomsByPlace.has(place.id)) ?? locations[0];
    setSelectedId(firstWithRoom?.id ?? null);
  }, [locations, roomsByPlace, selectedId]);

  const bounds = data?.layout.bounds ?? FALLBACK_LAYOUT.bounds;
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);

  const markers = useMemo(
    () =>
      locations.map((place, index) => {
        const x = Number.isFinite(place.position?.x) ? place.position.x : bounds.minX;
        const z = Number.isFinite(place.position?.z) ? place.position.z : bounds.minZ;
        const room = roomsByPlace.get(place.id) ?? null;
        return {
          place,
          index,
          number: index + 1,
          room,
          left: clampPercent(((x - bounds.minX) / spanX) * 100),
          top: clampPercent(((z - bounds.minZ) / spanZ) * 100),
        };
      }),
    [locations, roomsByPlace, bounds, spanX, spanZ],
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
              stops to work or rest. Diamonds mark the rooms you can step into; circles mark open landmarks and
              outdoor places.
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
                <p className={styles.plateMeta}>
                  {locations.length} surveyed places
                  <span aria-hidden="true"> · </span>
                  {interiorCount} inner rooms
                  <span aria-hidden="true"> · </span>
                  bounds {cleanCoordinate(bounds.minX)}…{cleanCoordinate(bounds.maxX)} east,{" "}
                  {cleanCoordinate(bounds.minZ)}…{cleanCoordinate(bounds.maxZ)} north
                </p>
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

                  <div className={styles.markerLayer} role="group" aria-label="Places on the map">
                    {markers.map((marker) => {
                      const isSelected = marker.place.id === selectedId;
                      const name = placeName(marker.place);
                      const dimmed =
                        filter !== "all" && (filter === "interior") !== Boolean(marker.room);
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
                </div>
              </div>

              <div className={styles.legendRow} aria-label="Legend">
                <span className={styles.legendItem}>
                  <span className={styles.legendDot} aria-hidden="true">
                    <span>1</span>
                  </span>
                  Outdoor place or landmark
                </span>
                <span className={styles.legendItem}>
                  <span className={cn(styles.legendDot, styles.legendDiamond)} aria-hidden="true">
                    <span>2</span>
                  </span>
                  Enterable interior
                </span>
                <span className={styles.legendItem}>
                  <span
                    className={styles.legendDot}
                    aria-hidden="true"
                    style={{ background: "var(--atlas-amber)", borderColor: "#fff3d6", color: "#17130f" }}
                  >
                    ✓
                  </span>
                  Selected place
                </span>
              </div>
              <p className={styles.panHint}>Swipe the plate sideways to pan across all {locations.length} markers.</p>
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
                        <dd>{zoneName(zones, selected.place.zone)}</dd>
                      </div>
                      <div>
                        <dt>Room</dt>
                        <dd>
                          {selectedRoom
                            ? selectedRoom.name_nl ?? `${placeName(selected.place)} interior`
                            : "Open ground, no interior"}
                        </dd>
                      </div>
                      <div>
                        <dt>Furnishings</dt>
                        <dd>
                          {selectedRoom
                            ? `${Array.isArray(selectedRoom.props) ? selectedRoom.props.length : 0} props in the room`
                            : "—"}
                        </dd>
                      </div>
                    </dl>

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
                      Choose a numbered marker or a row in the index to read its field note, coordinates and room
                      details.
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
                    No places match this filter. Choose <button type="button" className="underline decoration-hollow-lantern/50 underline-offset-2" onClick={() => setFilter("all")}>All {locations.length}</button> to see the whole survey.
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
                            <span className={styles.indexTag}>{marker.room ? "Room" : "Open"}</span>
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
          </>
        ) : null}
      </div>
    </div>
  );
}
