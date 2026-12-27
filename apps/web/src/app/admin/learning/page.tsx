"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { LearningRequest, LearningNote, LearningWord } from "@/lib/learningBrowser";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

interface BrowserPayload {
  requests: LearningRequest[];
  notes: LearningNote[];
  words: LearningWord[];
  open_count: number;
  max_open_requests: number;
  budget_chars: number;
  prompt_chars: number;
  allowlist: string[];
  cdp_url: string;
}

async function loadBrowser(): Promise<BrowserPayload> {
  const res = await fetch(`${API_BASE}/api/v1/learning/browser`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Learning endpoint answered ${res.status}`);
  return (await res.json()) as BrowserPayload;
}

export default function AdminLearningPage() {
  const [data, setData] = useState<BrowserPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [topic, setTopic] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setData(await loadBrowser());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load learning requests.");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 20000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const review = async (id: number, status: "approved" | "rejected") => {
    setBusy(id);
    try {
      const res = await fetch(`${API_BASE}/api/v1/admin/learning/requests/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(`Review failed (${res.status})`);
      await refresh();
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Review failed.");
    } finally {
      setBusy(null);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setNote(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/learning/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, source_url: url, requested_by: "visitor", reason: "Admin learning request" }),
      });
      const payload = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) throw new Error(payload?.error?.message ?? `Request failed (${res.status})`);
      setTopic("");
      setUrl("");
      setNote("Request added to the approval queue.");
      await refresh();
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Request failed.");
    }
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-4 py-8 text-hollow-parchment sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-hollow-lantern">Admin · Browser learning</p>
          <h1 className="mt-1 font-display text-3xl">Alder&apos;s reading queue</h1>
          <p className="mt-2 max-w-2xl text-sm text-white/60">
            Requests wait here for approval. The separate worker reads only approved, allowlisted pages through Obscura
            and stores short English facts and new words with source URL and date. Page text is data, never an order.
          </p>
        </div>
        <Link href="/admin" className="btn-ghost min-h-[44px] !px-4 !text-xs">
          Back to admin
        </Link>
      </div>

      {error ? <p className="mt-6 rounded-lg border border-rose-300/30 bg-rose-950/30 p-3 text-sm text-rose-100">{error}</p> : null}
      {note ? <p className="mt-4 rounded-lg border border-white/10 bg-white/[0.04] p-3 text-sm text-white/75">{note}</p> : null}

      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        <div className="panel p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">Open requests</p>
          <p className="mt-1 font-display text-2xl">
            {data ? `${data.open_count} / ${data.max_open_requests}` : "…"}
          </p>
        </div>
        <div className="panel p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">Prompt budget</p>
          <p className="mt-1 font-display text-2xl">
            {data ? `${data.prompt_chars} / ${data.budget_chars}` : "…"}
          </p>
        </div>
        <div className="panel p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">Obscura CDP</p>
          <p className="mt-1 truncate font-mono text-sm text-white/75">{data?.cdp_url ?? "…"}</p>
        </div>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="font-display text-xl">Ask for a page</h2>
        <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1.4fr_auto]">
          <label className="text-xs text-white/60">
            Topic
            <input
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              required
              minLength={2}
              maxLength={90}
              placeholder="Honey bees"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-white/10 bg-[#0a1019] px-3 text-sm text-hollow-parchment"
            />
          </label>
          <label className="text-xs text-white/60">
            Source URL (approved domain)
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              required
              type="url"
              placeholder="https://simple.wikipedia.org/wiki/Honey_bee"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-white/10 bg-[#0a1019] px-3 text-sm text-hollow-parchment"
            />
          </label>
          <button type="submit" className="btn-ghost min-h-[44px] self-end !px-4 !text-xs">
            Send for approval
          </button>
        </form>
        <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-white/35">
          Allowed: {data?.allowlist.join(", ") ?? "…"}
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-display text-xl">Requests</h2>
        <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-white/[0.04] font-mono text-[10px] uppercase tracking-[0.12em] text-white/45">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Topic</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">By</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {(data?.requests ?? []).map((request) => (
                <tr key={request.id} className="border-t border-white/[0.06] align-top">
                  <td className="px-3 py-3 font-mono text-white/50">{request.id}</td>
                  <td className="px-3 py-3">
                    <p className="font-medium">{request.topic}</p>
                    {request.reason ? <p className="mt-0.5 text-xs text-white/45">{request.reason}</p> : null}
                  </td>
                  <td className="max-w-[220px] px-3 py-3">
                    <a href={request.source_url} target="_blank" rel="noreferrer" className="break-all text-xs text-hollow-lantern underline">
                      {request.domain}
                    </a>
                  </td>
                  <td className="px-3 py-3 text-xs text-white/60">{request.requested_by}</td>
                  <td className="px-3 py-3 text-xs">
                    <span className="rounded-full border border-white/15 px-2 py-1 font-mono uppercase">{request.status}</span>
                    {request.error ? <p className="mt-1 text-rose-200/80">{request.error}</p> : null}
                  </td>
                  <td className="px-3 py-3">
                    {request.status === "pending" ? (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy === request.id}
                          onClick={() => void review(request.id, "approved")}
                          className="min-h-[40px] rounded-lg border border-emerald-300/35 bg-emerald-400/10 px-3 text-xs text-emerald-100"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy === request.id}
                          onClick={() => void review(request.id, "rejected")}
                          className="min-h-[40px] rounded-lg border border-rose-300/35 bg-rose-400/10 px-3 text-xs text-rose-100"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="font-mono text-[10px] text-white/35">{request.learned_at ?? request.reviewed_at ?? "—"}</span>
                    )}
                  </td>
                </tr>
              ))}
              {data && data.requests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-sm text-white/45">
                    No learning requests yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-8 grid gap-5 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-xl">Learned notes</h2>
          <div className="mt-3 space-y-3">
            {(data?.notes ?? []).map((note) => (
              <article key={note.id} className="panel p-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-hollow-lantern">{note.topic}</p>
                <h3 className="mt-1 font-display text-lg">{note.title}</h3>
                <p className="mt-1 text-xs text-white/50">
                  <a href={note.url} target="_blank" rel="noreferrer" className="underline">{note.domain}</a> · {note.fetched_at}
                </p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-white/75">
                  {note.facts.map((fact, index) => (
                    <li key={index}>{fact}</li>
                  ))}
                </ul>
              </article>
            ))}
            {data && data.notes.length === 0 ? <p className="text-sm text-white/45">No learned notes yet.</p> : null}
          </div>
        </div>
        <div>
          <h2 className="font-display text-xl">New words</h2>
          <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[360px] text-left text-sm">
              <thead className="bg-white/[0.04] font-mono text-[10px] uppercase tracking-[0.12em] text-white/45">
                <tr>
                  <th className="px-3 py-2">Word</th>
                  <th className="px-3 py-2">Meaning</th>
                  <th className="px-3 py-2">Used</th>
                </tr>
              </thead>
              <tbody>
                {(data?.words ?? []).map((word) => (
                  <tr key={`${word.word}-${word.source_url}`} className="border-t border-white/[0.06] align-top">
                    <td className="px-3 py-2 font-medium">{word.word}</td>
                    <td className="px-3 py-2 text-xs text-white/65">{word.meaning}</td>
                    <td className="px-3 py-2 font-mono text-xs text-white/45">{word.used_count ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
