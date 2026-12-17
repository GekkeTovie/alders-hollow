"use client";

import { useCallback, useEffect, useState } from "react";
import {
  MAKER_CHANNEL_LABELS,
  MAKER_REQUEST_STATUS_LABELS,
  MAKER_REQUEST_TYPE_LABELS,
  type MakerRequestsResponse,
} from "@alders-hollow/shared";
import { fetchMakerRequests } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import { Badge } from "./Ui";

const STATUS_TONES: Record<string, "amber" | "teal" | "rose" | "muted"> = {
  pending: "amber",
  granted: "teal",
  declined: "rose",
};

export function MakerRequestsList({ refreshKey = 0 }: { refreshKey?: number }) {
  const [data, setData] = useState<MakerRequestsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchMakerRequests());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const requests = data?.requests ?? [];

  return (
    <section aria-label="Verzoeken aan de Maker" data-testid="maker-requests" className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Voor de Maker</p>
          <h3 className="mt-1 font-display text-2xl text-hollow-parchment">Verzoeken van Alder</h3>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="btn-ghost !px-3 !py-1.5 !text-xs"
        >
          {loading ? "Laden…" : "Ververs"}
        </button>
      </div>

      {data ? (
        <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-white/35">
          open {data.pending_count}/{data.meta.max_open_requests} · cooldown {data.cooldown_remaining_cycles} cycli
        </p>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-xl border border-rose-300/20 bg-rose-300/[0.05] px-3.5 py-2.5 text-xs leading-relaxed text-rose-100/80">
          De verzoeken konden niet worden opgehaald. {error}
        </p>
      ) : null}

      {!data && loading ? (
        <div className="mt-3 h-20 animate-pulse rounded-xl border border-white/10 bg-white/[0.025]" aria-label="Verzoeken worden geladen" />
      ) : null}

      {data && requests.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-sm leading-relaxed text-white/45">
          Alder heeft nog geen verzoek bij de Maker ingediend.
        </p>
      ) : null}

      {requests.length > 0 ? (
        <ul className="mt-3 space-y-3">
          {requests.map((request) => (
            <li key={request.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 break-words text-sm font-medium text-hollow-parchment">{request.title}</p>
                <Badge tone={STATUS_TONES[request.status] ?? "muted"}>{MAKER_REQUEST_STATUS_LABELS[request.status]}</Badge>
              </div>
              <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-white/35">
                {request.id} · {MAKER_REQUEST_TYPE_LABELS[request.type]} · via {MAKER_CHANNEL_LABELS[request.channel] ?? request.channel}
              </p>
              <dl className="mt-3 space-y-2 text-xs leading-relaxed text-white/65">
                <div>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">Waarom</dt>
                  <dd className="mt-0.5 break-words">{request.reason_boredom}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">Eerste experiment</dt>
                  <dd className="mt-0.5 break-words">{request.first_experiment}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/35">In het dorp</dt>
                  <dd className="mt-0.5 break-words">{request.world_fit}</dd>
                </div>
              </dl>
              {request.maker_note ? (
                <blockquote className="mt-3 border-l-2 border-hollow-lantern/60 pl-3">
                  <p className="break-words font-display text-sm italic leading-relaxed text-hollow-parchment/85">
                    “{request.maker_note}”
                  </p>
                  <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-hollow-lantern/55">de Maker</p>
                </blockquote>
              ) : null}
              <p className="mt-2.5 font-mono text-[10px] text-white/30">
                {formatDateTime(request.timestamp)}
                {request.acknowledged_by_alder ? " · door Alder gelezen" : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
