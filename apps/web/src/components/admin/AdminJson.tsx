"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { cn } from "@/components/Ui";

export interface RawResult {
  ok: boolean;
  status: number;
  data: unknown;
  fetchedAt: string;
}

export function pretty(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function localTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", { hour12: false });
}

/** Count matching lines without allocating a lowercased copy of the full JSON. */
export function countRawMatches(lowerText: string, query: string): number {
  if (!query) return 0;
  let count = 0;
  let index = 0;
  while (index < lowerText.length) {
    const newline = lowerText.indexOf("\n", index);
    const end = newline === -1 ? lowerText.length : newline;
    if (lowerText.slice(index, end).includes(query)) count += 1;
    if (newline === -1) break;
    index = newline + 1;
  }
  return count;
}

/** Return only the lines that match the query, capped so huge payloads stay light. */
export function matchingRawLines(text: string, query: string, limit = 60): { lines: string[]; total: number } {
  if (!query) return { lines: [], total: 0 };
  const lines: string[] = [];
  let total = 0;
  for (const line of text.split("\n")) {
    if (line.toLowerCase().includes(query)) {
      total += 1;
      if (lines.length < limit) lines.push(line);
    }
  }
  return { lines, total };
}

export function CopyButton({ text, label = "Copy JSON" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setFailed(false);
      setCopied(true);
    } catch {
      setCopied(false);
      setFailed(true);
    }
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setCopied(false);
      setFailed(false);
    }, 1600);
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-[rgba(232,217,184,0.18)] bg-[rgba(232,217,184,0.04)] px-3 text-[12px] font-medium text-[rgba(232,217,184,0.78)] transition hover:border-hollow-lantern/50 hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/60 sm:min-h-[36px]"
      aria-live="polite"
    >
      <Icon name={copied ? "check" : "log"} className="h-3.5 w-3.5" />
      {copied ? "Copied" : failed ? "Copy failed" : label}
    </button>
  );
}

function StatusPill({ result }: { result: RawResult | undefined }) {
  if (!result) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[rgba(255,184,76,0.35)] bg-[rgba(255,184,76,0.08)] px-2.5 py-1 font-mono text-[11px] text-hollow-lantern">
        <span className="h-1.5 w-1.5 rounded-full bg-hollow-lantern" aria-hidden="true" />
        loading…
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px]",
        result.ok
          ? "border-[rgba(56,189,248,0.35)] bg-[rgba(56,189,248,0.08)] text-[#7DD3FC]"
          : "border-[rgba(240,168,184,0.35)] bg-[rgba(240,168,184,0.08)] text-[#F0A8B8]",
      )}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: result.ok ? "#38BDF8" : "#F0A8B8" }}
        aria-hidden="true"
      />
      {result.status || "error"}
      <span className="text-[rgba(232,217,184,0.5)]">· {localTime(result.fetchedAt)}</span>
    </span>
  );
}

/**
 * One endpoint reading. The header stays readable; raw JSON is closed by default.
 * When a search query is active, only the matching raw lines are shown as an excerpt.
 */
export function RawBlock({
  title,
  endpoint,
  result,
  query,
}: {
  title: string;
  endpoint: string;
  result: RawResult | undefined;
  query: string;
}) {
  const text = useMemo(() => (result ? pretty(result.data) : ""), [result]);
  const matches = useMemo(() => (query && text ? matchingRawLines(text, query) : { lines: [], total: 0 }), [query, text]);
  const sizeLabel = text ? `${Math.max(1, Math.round(text.length / 1024))} kB` : "—";

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-[rgba(232,217,184,0.14)] bg-[rgba(8,11,17,0.72)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(232,217,184,0.1)] px-3 py-2.5 sm:px-4">
        <div className="min-w-0 flex-1 basis-[220px]">
          <p className="break-words text-[13px] font-medium text-hollow-parchment">{title}</p>
          <p className="mt-0.5 break-all font-mono text-[11px] text-[rgba(232,217,184,0.48)]">
            {endpoint} · {sizeLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill result={result} />
          {result ? <CopyButton text={text} /> : null}
        </div>
      </div>

      {!result ? (
        <div className="space-y-2 px-3 py-3 sm:px-4" aria-hidden="true">
          <div className="h-3 w-11/12 rounded bg-[rgba(232,217,184,0.07)]" />
          <div className="h-3 w-4/5 rounded bg-[rgba(232,217,184,0.07)]" />
        </div>
      ) : !result.ok ? (
        <p className="px-3 py-4 text-[13px] leading-relaxed text-[#F0A8B8] sm:px-4">
          This endpoint did not answer with success ({result.status || "network error"}). The raw body, if any, is kept below.
        </p>
      ) : null}

      {query && result ? (
        matches.total > 0 ? (
          <div className="border-b border-[rgba(232,217,184,0.1)] px-3 py-3 sm:px-4">
            <p className="text-[12px] font-medium text-hollow-lantern">
              {matches.total} matching {matches.total === 1 ? "line" : "lines"} in raw JSON
              {matches.total > matches.lines.length ? ` · first ${matches.lines.length} shown` : ""}
            </p>
            <pre className="mt-2 max-h-[260px] max-w-full overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[rgba(0,0,0,0.35)] p-2.5 font-mono text-[11px] leading-relaxed text-[#bfe9d8]">
              <code>{matches.lines.join("\n")}</code>
            </pre>
          </div>
        ) : (
          <p className="border-b border-[rgba(232,217,184,0.1)] px-3 py-2.5 text-[12px] text-[rgba(232,217,184,0.55)] sm:px-4">
            No matching lines in this raw JSON.
          </p>
        )
      ) : null}

      {result && !query ? (
        <details className="group">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[12px] font-medium text-[rgba(232,217,184,0.72)] transition hover:text-hollow-lantern focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-hollow-lantern/60 sm:px-4">
            <span className="inline-flex items-center gap-2">
              <Icon name="list" className="h-4 w-4 text-hollow-lantern/80" />
              Raw JSON
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[rgba(232,217,184,0.45)]">
              <span className="group-open:hidden">Show</span>
              <span className="hidden group-open:inline">Hide</span>
              <Icon name="expand" className="h-3.5 w-3.5 group-open:hidden" />
              <Icon name="collapse" className="hidden h-3.5 w-3.5 group-open:inline" />
            </span>
          </summary>
          <pre className="max-h-[440px] max-w-full overflow-auto whitespace-pre-wrap break-words border-t border-[rgba(232,217,184,0.1)] bg-[rgba(0,0,0,0.28)] p-3 font-mono text-[11px] leading-relaxed text-[#bfe9d8]/85 sm:p-4">
            <code>{text}</code>
          </pre>
        </details>
      ) : null}
    </div>
  );
}
