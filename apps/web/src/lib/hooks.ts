"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./format";

export interface PolledState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
  lastUpdated: number | null;
}

/** Laadt data client-side en optioneel met een interval. Stale antwoorden worden genegeerd. */
export function usePolled<T>(loader: () => Promise<T>, intervalMs = 0): PolledState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  const loaderRef = useRef(loader);
  const requestRef = useRef(0);
  const hasDataRef = useRef(false);

  useEffect(() => {
    loaderRef.current = loader;
  }, [loader]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const requestId = ++requestRef.current;
      if (!hasDataRef.current) setLoading(true);
      try {
        const result = await loaderRef.current();
        if (cancelled || requestId !== requestRef.current) return;
        hasDataRef.current = true;
        setData(result);
        setError(null);
        setLastUpdated(Date.now());
      } catch (err) {
        if (cancelled || requestId !== requestRef.current) return;
        setError(errorMessage(err));
      } finally {
        if (!cancelled && requestId === requestRef.current) setLoading(false);
      }
    };

    void run();
    let timer: ReturnType<typeof setInterval> | null = null;
    if (intervalMs > 0) {
      timer = setInterval(() => {
        void run();
      }, intervalMs);
    }
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [intervalMs, tick]);

  const refresh = useCallback(() => setTick((value) => value + 1), []);

  return { data, loading, error, refresh, lastUpdated };
}

/** Tikkende klok voor voortgangsbalken; alleen actief wanneer aangezet. */
export function useNowMs(active = true, intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);
  return nowMs;
}
