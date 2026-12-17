"use client";

import { useCallback, useEffect, useState } from "react";
import {
  MRI_RING_STAGES,
  type BrainMriResponse,
  type BrainMriTickData,
} from "@alders-hollow/shared";
import { fetchBrainMri, getWsUrl } from "./api";
import { errorMessage } from "./format";

export type BrainTransport = "connecting" | "websocket" | "poll" | "offline";

export interface BrainMriState {
  data: BrainMriResponse | null;
  liveMode: BrainMriTickData["mode"] | null;
  transport: BrainTransport;
  error: string | null;
  lastUpdated: number | null;
  refresh: () => void;
}

function isTickData(value: unknown): value is BrainMriTickData {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.ring_stage === "number" &&
    Array.isArray(record.active_nodes) &&
    Array.isArray(record.edges) &&
    typeof record.mode === "string"
  );
}

function stageLabel(stage: number): string {
  const index = Math.max(1, Math.min(10, Math.round(stage))) - 1;
  return MRI_RING_STAGES[index] ?? MRI_RING_STAGES[0];
}

/** Live MRI payload: initial REST fetch, 8s polling and `brain_mri_tick` WS patches. */
export function useBrainMri(): BrainMriState {
  const [data, setData] = useState<BrainMriResponse | null>(null);
  const [liveMode, setLiveMode] = useState<BrainMriTickData["mode"] | null>(null);
  const [transport, setTransport] = useState<BrainTransport>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let stopped = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const load = async () => {
      try {
        const response = await fetchBrainMri();
        if (stopped) return;
        setData(response);
        setError(null);
        setLastUpdated(Date.now());
        setTransport((current) => (current === "websocket" ? current : "poll"));
      } catch (err) {
        if (stopped) return;
        setError(errorMessage(err));
        setTransport((current) => (current === "websocket" ? current : "offline"));
      }
    };

    const connect = () => {
      if (stopped) return;
      const url = getWsUrl();
      if (!url || typeof WebSocket === "undefined") return;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        return;
      }
      ws = socket;
      socket.onopen = () => {
        if (stopped || ws !== socket) return;
        attempt = 0;
        setTransport("websocket");
      };
      socket.onmessage = (message) => {
        if (stopped) return;
        try {
          const parsed = JSON.parse(String(message.data)) as { type?: string; data?: unknown; at?: string };
          if (!parsed || parsed.type !== "brain_mri_tick") return;
          const tick = parsed.data;
          if (!isTickData(tick)) return;
          setLiveMode(tick.mode);
          setLastUpdated(Date.now());
          setData((previous) => {
            if (!previous) return previous;
            return {
              ...previous,
              ring_stage: tick.ring_stage,
              active_nodes: tick.active_nodes,
              edges: tick.edges,
              callout: {
                ...previous.callout,
                badge: tick.callout_badge,
                text: tick.callout_text,
                source: tick.mode,
                station: stageLabel(tick.ring_stage),
              },
              mind_fullness: tick.mind_fullness,
            };
          });
        } catch {
          // Ignore malformed live messages.
        }
      };
      socket.onerror = () => undefined;
      socket.onclose = () => {
        if (ws === socket) ws = null;
        if (stopped) return;
        setTransport((current) => (current === "websocket" ? "poll" : current));
        if (reconnectTimer) clearTimeout(reconnectTimer);
        const delay = Math.min(15000, 1500 * 2 ** Math.min(attempt, 4));
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    void load();
    connect();
    pollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void load();
    }, 8000);

    return () => {
      stopped = true;
      if (pollTimer) clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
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
  }, [refreshTick]);

  const refresh = useCallback(() => setRefreshTick((value) => value + 1), []);

  return { data, liveMode, transport, error, lastUpdated, refresh };
}
