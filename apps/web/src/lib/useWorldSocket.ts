"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedItem, NowResponse, RealtimeEvent } from "@alders-hollow/shared";
import { errorMessage } from "./format";
import { fetchFeed, fetchNow, getSseUrl, getWsUrl } from "./api";

export type Transport = "connecting" | "websocket" | "sse" | "poll" | "offline";

export interface LiveSpeech {
  text: string;
  expiresAt: string | null;
  worldDay: number;
  worldMinute: number;
  action: string | null;
  at: string;
}

export interface ToastEntry {
  id: string;
  icon: string;
  label: string;
  worldTime: string;
  kind: "action" | "gift" | "jam";
  receivedAt: number;
}

export interface WorldSocketState {
  now: NowResponse | null;
  feed: FeedItem[];
  connected: boolean;
  transport: Transport;
  error: string | null;
  eventTick: number;
  /** Increments on every `help` event so the help UI can refresh. */
  helpTick: number;
  /** Last live utterance from the `speech` event (with expiry). */
  liveSpeech: LiveSpeech | null;
  /** Increments on inventory_updated / effect_started events. */
  inventoryTick: number;
  /** Increments on world_props_updated events (doors, hands and movable props). */
  worldPropsTick: number;
  /** Stacked live action toasts (newest last). */
  toasts: ToastEntry[];
  dismissToast: (id: string) => void;
  refreshFeed: () => void;
  refreshNow: () => void;
  retry: () => void;
}

function isNowLike(value: unknown): value is NowResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.doing === "object" &&
    candidate.doing !== null &&
    typeof candidate.needs === "object" &&
    candidate.needs !== null &&
    typeof candidate.world === "object" &&
    candidate.world !== null &&
    typeof candidate.position === "object" &&
    candidate.position !== null
  );
}

function extractNow(value: unknown): NowResponse | null {
  if (isNowLike(value)) return value;
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  for (const key of ["now", "state", "snapshot", "data"]) {
    if (key in record) {
      const found = extractNow(record[key]);
      if (found) return found;
    }
  }
  return null;
}

function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function eventClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Europe/Amsterdam",
    }).format(date);
  } catch {
    return "—";
  }
}

function normalizeEvent(parsed: unknown): RealtimeEvent | null {
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.type === "string") {
    return {
      type: record.type as RealtimeEvent["type"],
      at: typeof record.at === "string" ? record.at : new Date().toISOString(),
      data: "data" in record ? record.data : record,
    };
  }
  const nowCandidate = extractNow(parsed);
  if (nowCandidate) {
    return { type: "state", at: new Date().toISOString(), data: nowCandidate };
  }
  return null;
}

function extractSpeech(event: RealtimeEvent): LiveSpeech | null {
  const data = toRecord(event.data);
  if (!data) return null;
  const text = typeof data.text === "string" ? data.text.trim() : "";
  if (!text) return null;
  return {
    text,
    expiresAt: typeof data.expires_at === "string" ? data.expires_at : null,
    worldDay: typeof data.world_day === "number" && Number.isFinite(data.world_day) ? data.world_day : 1,
    worldMinute: typeof data.world_minute === "number" && Number.isFinite(data.world_minute) ? data.world_minute : 0,
    action: typeof data.action === "string" ? data.action : null,
    at: event.at,
  };
}

const FEED_EVENTS = new Set([
  "action_completed",
  "action_started",
  "decision",
  "offering",
  "artifact",
  "sleep",
  "companion",
  "help",
]);

const SSE_EVENTS = [
  "hello",
  "state",
  "action_started",
  "action_completed",
  "decision",
  "speech",
  "offering",
  "sleep",
  "artifact",
  "companion",
  "help",
  "world_tick",
  "brain_mri_tick",
  "action_toast",
  "vending_jam",
  "companion_gift",
  "interior_transition",
  "wall_art_updated",
  "inventory_updated",
  "effect_started",
  "item_asset_ready",
  "bounty_board_updated",
  "world_space_updated",
  "world_props_updated",
];

const MAX_TOASTS = 5;

/** Live world state via WebSocket, with SSE and polling fallback. */
export function useWorldSocket(): WorldSocketState {
  const [now, setNow] = useState<NowResponse | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [connected, setConnected] = useState(false);
  const [transport, setTransport] = useState<Transport>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [eventTick, setEventTick] = useState(0);
  const [helpTick, setHelpTick] = useState(0);
  const [inventoryTick, setInventoryTick] = useState(0);
  const [worldPropsTick, setWorldPropsTick] = useState(0);
  const [liveSpeech, setLiveSpeech] = useState<LiveSpeech | null>(null);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const [retryTick, setRetryTick] = useState(0);
  const toastSeqRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const refreshFeed = useCallback(() => {
    const run = async () => {
      try {
        const response = await fetchFeed(20);
        setFeed(response.items);
      } catch {
        // Silent fallback: the existing feed stays in place.
      }
    };
    void run();
  }, []);

  const refreshNow = useCallback(() => {
    void fetchNow()
      .then((nextNow) => setNow(nextNow))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let stopped = false;
    let ws: WebSocket | null = null;
    let es: EventSource | null = null;
    let connectTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let feedTimer: ReturnType<typeof setInterval> | null = null;
    let feedDebounce: ReturnType<typeof setTimeout> | null = null;
    let lastTickFetch = 0;
    let attempt = 0;
    let transportLocal: Transport = "connecting";

    const pushToast = (entry: Omit<ToastEntry, "id" | "receivedAt">) => {
      if (stopped) return;
      toastSeqRef.current += 1;
      const id = `toast-${toastSeqRef.current}`;
      setToasts((current) => [...current, { ...entry, id, receivedAt: Date.now() }].slice(-MAX_TOASTS));
    };

    const setTransportSafe = (next: Transport) => {
      transportLocal = next;
      if (!stopped) setTransport(next);
    };

    const refreshFeedSafe = async () => {
      try {
        const response = await fetchFeed(20);
        if (stopped) return;
        setFeed(response.items);
      } catch {
        // Feed errors are not fatal; the next tick tries again.
      }
    };

    const debounceFeed = () => {
      if (feedDebounce) clearTimeout(feedDebounce);
      feedDebounce = setTimeout(() => {
        void refreshFeedSafe();
      }, 700);
    };

    const fetchNowSafe = () => {
      void fetchNow()
        .then((nextNow) => {
          if (!stopped) setNow(nextNow);
        })
        .catch(() => undefined);
    };

    const handleEvent = (raw: unknown) => {
      const event = normalizeEvent(raw);
      if (!event) return;
      if (event.type === "state" || event.type === "hello") {
        const nextNow = extractNow(event.data) ?? extractNow(raw);
        if (nextNow) {
          setNow(nextNow);
          setConnected(true);
          setError(null);
          if (transportLocal === "connecting" || transportLocal === "offline") {
            setTransportSafe("poll");
          }
        }
        return;
      }
      if (FEED_EVENTS.has(event.type)) {
        setEventTick((value) => value + 1);
        debounceFeed();
      }
      if (event.type === "help") {
        setHelpTick((value) => value + 1);
        fetchNowSafe();
      }
      if (event.type === "speech") {
        const speech = extractSpeech(event);
        if (speech) {
          setLiveSpeech(speech);
          setNow((previous) =>
            previous ? { ...previous, speech: speech.text, speech_expires_at: speech.expiresAt } : previous,
          );
        }
        return;
      }
      if (event.type === "action_completed" || event.type === "offering" || event.type === "artifact" || event.type === "sleep") {
        fetchNowSafe();
      }

      /* --------------------------- v2.1 live events --------------------------- */

      if (event.type === "action_toast") {
        const data = toRecord(event.data);
        if (data) {
          const label = str(data.label);
          if (label) {
            pushToast({
              icon: str(data.icon, "star"),
              label,
              worldTime: str(data.world_time, eventClock(event.at)),
              kind: "action",
            });
          }
        }
        setEventTick((value) => value + 1);
        return;
      }
      if (event.type === "companion_gift") {
        const data = toRecord(event.data);
        const name = str(data?.item_name, "A small trinket");
        const found = str(data?.found_location, "the Hollow");
        pushToast({
          icon: "heart",
          label: `${name} — a gift from Tik (found at ${found})`,
          worldTime: eventClock(str(data?.gifted_at, event.at)),
          kind: "gift",
        });
        return;
      }
      if (event.type === "vending_jam") {
        const data = toRecord(event.data);
        const message = str(data?.message);
        const slug = str(data?.item_slug);
        pushToast({
          icon: "vending",
          label: message || `The vending contraption jammed${slug ? ` on ${slug.replace(/_/g, " ")}` : ""}`,
          worldTime: eventClock(event.at),
          kind: "jam",
        });
        return;
      }
      if (event.type === "item_asset_ready") {
        // Hand the payload to the scene through the v2.1 window event and refresh the HUD.
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("alder:item-asset-ready", { detail: event.data }));
        }
        setInventoryTick((value) => value + 1);
        return;
      }
      if (event.type === "inventory_updated" || event.type === "effect_started") {
        setInventoryTick((value) => value + 1);
        if (event.type === "effect_started") fetchNowSafe();
        return;
      }
      if (event.type === "wall_art_updated") {
        setEventTick((value) => value + 1);
        return;
      }
      if (event.type === "bounty_board_updated" || event.type === "world_space_updated") {
        setEventTick((value) => value + 1);
        return;
      }
      if (event.type === "world_props_updated") {
        setWorldPropsTick((value) => value + 1);
        return;
      }
      if (event.type === "interior_transition") {
        fetchNowSafe();
        return;
      }
      if (event.type === "world_tick") {
        const tick = toRecord(event.data);
        const weather = toRecord(tick?.weather);
        if (weather) {
          const nextWeather = str(weather.weather);
          const kind = str(weather.weather_kind);
          const prevRaw = weather.weather_prev;
          const prevKind = prevRaw === null ? null : str(prevRaw) || null;
          const blend = typeof weather.weather_blend === "number" ? weather.weather_blend : undefined;
          const temperature = typeof weather.temperature_c === "number" ? weather.temperature_c : undefined;
          setNow((previous) =>
            previous
              ? {
                  ...previous,
                  world: {
                    ...previous.world,
                    ...(nextWeather ? { weather: nextWeather } : {}),
                    ...(kind ? { weather_kind: kind as typeof previous.world.weather_kind } : {}),
                    ...(prevRaw !== undefined ? { weather_prev: prevKind as typeof previous.world.weather_prev } : {}),
                    ...(blend !== undefined ? { weather_blend: blend } : {}),
                    ...(temperature !== undefined ? { temperature_c: temperature } : {}),
                  },
                }
              : previous,
          );
        }
        const stamp = Date.now();
        if (stamp - lastTickFetch > 5000) {
          lastTickFetch = stamp;
          fetchNowSafe();
        }
        return;
      }
    };

    const stopSse = () => {
      if (es) {
        es.onopen = null;
        es.onmessage = null;
        es.onerror = null;
        es.close();
        es = null;
      }
    };

    const stopPolling = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const pollNow = async () => {
      if (stopped) return;
      if (ws && ws.readyState === WebSocket.OPEN) return;
      if (es && transportLocal === "sse") return;
      try {
        const nextNow = await fetchNow();
        if (stopped) return;
        setNow(nextNow);
        setConnected(true);
        setError(null);
        if (transportLocal !== "websocket" && transportLocal !== "sse") setTransportSafe("poll");
      } catch (err) {
        if (stopped) return;
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          setConnected(false);
          setError(errorMessage(err));
          if (transportLocal !== "websocket" && transportLocal !== "sse") setTransportSafe("offline");
        }
      }
    };

    const startPolling = () => {
      if (pollTimer) return;
      pollTimer = setInterval(() => {
        void pollNow();
      }, 6000);
    };

    const scheduleReconnect = () => {
      if (stopped) return;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const delay = Math.min(20000, 1500 * 2 ** Math.min(attempt, 4)) + Math.floor(Math.random() * 350);
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        connectWs();
      }, delay);
    };

    const startSse = () => {
      if (stopped || es || typeof EventSource === "undefined") return;
      try {
        const source = new EventSource(getSseUrl());
        es = source;
        const onOpen = () => {
          if (stopped) return;
          setConnected(true);
          setError(null);
          setTransportSafe("sse");
        };
        const onMessage = (message: MessageEvent<string>) => {
          try {
            handleEvent(JSON.parse(message.data));
          } catch {
            // Ignore invalid SSE message.
          }
        };
        const onError = () => {
          if (es === source) {
            stopSse();
          }
          if (!stopped && (!ws || ws.readyState !== WebSocket.OPEN)) {
            setConnected(false);
            setTransportSafe("poll");
            void pollNow();
          }
        };
        source.onopen = onOpen;
        source.onmessage = onMessage;
        source.onerror = onError;
        for (const name of SSE_EVENTS) {
          source.addEventListener(name, onMessage as EventListener);
        }
      } catch {
        // SSE unavailable; polling stays active.
      }
    };

    const connectWs = () => {
      if (stopped) return;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
      const url = getWsUrl();
      if (!url || typeof WebSocket === "undefined") {
        startSse();
        startPolling();
        return;
      }
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        startSse();
        startPolling();
        scheduleReconnect();
        return;
      }
      ws = socket;
      socket.onopen = () => {
        if (stopped || ws !== socket) return;
        attempt = 0;
        stopSse();
        stopPolling();
        setConnected(true);
        setError(null);
        setTransportSafe("websocket");
      };
      socket.onmessage = (message) => {
        if (stopped) return;
        try {
          handleEvent(JSON.parse(String(message.data)));
        } catch {
          // Ignore invalid WebSocket message.
        }
      };
      socket.onerror = () => {
        // The browser logs network errors itself; we wait for onclose.
      };
      socket.onclose = () => {
        if (ws === socket) ws = null;
        if (stopped) return;
        if (transportLocal === "websocket") setConnected(false);
        setTransportSafe("poll");
        startSse();
        startPolling();
        void pollNow();
        scheduleReconnect();
      };
    };

    const initial = async () => {
      const results = await Promise.allSettled([fetchNow(), fetchFeed(20)]);
      if (stopped) return;
      const [nowResult, feedResult] = results;
      if (nowResult.status === "fulfilled") {
        setNow(nowResult.value);
        setConnected(true);
        setError(null);
        if (transportLocal === "connecting") setTransportSafe("poll");
      } else {
        setError(errorMessage(nowResult.reason));
      }
      if (feedResult.status === "fulfilled") {
        setFeed(feedResult.value.items);
      }
    };

    void initial();
    // Small delay avoids an aborted connection caused by React StrictMode.
    connectTimer = setTimeout(() => connectWs(), 40);
    startPolling();

    feedTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refreshFeedSafe();
    }, 10000);

    return () => {
      stopped = true;
      if (connectTimer) clearTimeout(connectTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (feedDebounce) clearTimeout(feedDebounce);
      if (feedTimer) clearInterval(feedTimer);
      stopPolling();
      stopSse();
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
    };
  }, [retryTick]);

  const retry = useCallback(() => {
    setError(null);
    setRetryTick((value) => value + 1);
  }, []);

  return {
    now,
    feed,
    connected,
    transport,
    error,
    eventTick,
    helpTick,
    liveSpeech,
    inventoryTick,
    worldPropsTick,
    toasts,
    dismissToast,
    refreshFeed,
    refreshNow,
    retry,
  };
}
