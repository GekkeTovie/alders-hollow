"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { HelpActionOption, HelpActionsResponse, HelpKind } from "@alders-hollow/shared";
import { HELP_KINDS } from "@alders-hollow/shared";
import { ApiError, createHelpAction, fetchHelpActions } from "@/lib/api";
import { errorMessage, formatDateTime } from "@/lib/format";
import { helpQueueLabel, helpStatusLabel, missingSummary } from "@/lib/hud";
import { Badge, cn } from "./Ui";

const KIND_LABELS: Record<HelpKind, string> = {
  food: "Eten brengen",
  gift: "Cadeau geven",
  message: "Boodschap",
  task: "Taakje",
  company: "Gezelschap",
  project: "Project",
};

const KIND_HINTS: Record<HelpKind, string> = {
  food: "Iets warms te eten naar de voedselhoek.",
  gift: "Een klein voorwerp of raadsel tegen verveling.",
  message: "Een briefje bij het altaar; Alder leest het.",
  task: "Een klusje in de wereld voor Alder.",
  company: "Blijf even in de buurt.",
  project: "Help aan het atelierproject.",
};

function makeKey(kind: HelpKind): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `help-${kind}-${random}`.replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 96);
}

function cooldownTone(status: string): "amber" | "teal" | "muted" | "rose" | "sky" {
  switch (status) {
    case "active":
      return "amber";
    case "completed":
      return "teal";
    case "queued":
      return "sky";
    case "expired":
    case "cancelled":
      return "rose";
    default:
      return "muted";
  }
}

export function HelpPanel({
  className,
  helpTick = 0,
  onRefreshNow,
}: {
  className?: string;
  helpTick?: number;
  onRefreshNow?: () => void;
}) {
  const [data, setData] = useState<HelpActionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number>(() => Date.now());
  const [clockMs, setClockMs] = useState<number>(() => Date.now());
  const [selectedKind, setSelectedKind] = useState<HelpKind>("food");
  const [note, setNote] = useState("");
  const [item, setItem] = useState("");
  const [message, setMessage] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [taskId, setTaskId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const keyRef = useRef<string>(makeKey("food"));
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    try {
      const response = await fetchHelpActions();
      if (!mountedRef.current) return;
      setData(response);
      setFetchedAt(Date.now());
      setError(null);
      setTaskId((current) => current || response.tasks[0]?.id || "");
      setProjectId((current) => current || response.projects[0]?.id || "");
    } catch (err) {
      if (!mountedRef.current) return;
      setError(errorMessage(err));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
    };
  }, [load]);

  useEffect(() => {
    if (helpTick > 0) void load();
  }, [helpTick, load]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void load();
    }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setClockMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const elapsedSec = Math.max(0, Math.floor((clockMs - fetchedAt) / 1000));
  const option: HelpActionOption | null = data?.actions.find((entry) => entry.kind === selectedKind) ?? null;
  const remaining = option ? Math.max(0, option.cooldown_remaining_sec - elapsedSec) : 0;
  const queueFull = data ? data.queue.active + data.queue.queued >= data.queue.limit : false;
  const canSubmit = Boolean(data) && !submitting && remaining === 0 && !queueFull;

  const selectKind = (kind: HelpKind) => {
    setSelectedKind(kind);
    keyRef.current = makeKey(kind);
    setFeedback(null);
    setError(null);
  };

  const resetFields = () => {
    setNote("");
    setItem("");
    setMessage("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!data || !canSubmit) return;
    setFeedback(null);

    let payload: Record<string, unknown> = {};
    let visitorId: string | undefined;
    switch (selectedKind) {
      case "food":
        payload = note.trim() ? { note: note.trim() } : {};
        break;
      case "gift":
        if (!item.trim()) {
          setFeedback({ tone: "error", text: "Geef een voorwerp mee (bijv. 'een koperen kompas')." });
          return;
        }
        payload = { item_nl: item.trim(), ...(note.trim() ? { note: note.trim() } : {}) };
        break;
      case "message":
        if (!message.trim()) {
          setFeedback({ tone: "error", text: "Schrijf eerst een korte boodschap voor Alder." });
          return;
        }
        payload = { message: message.trim() };
        if (visitorName.trim()) {
          payload.visitor_name = visitorName.trim();
          visitorId = visitorName.trim();
        }
        break;
      case "task":
        payload = { task_id: taskId || data.tasks[0]?.id || "", ...(note.trim() ? { note: note.trim() } : {}) };
        break;
      case "company":
        payload = note.trim() ? { note: note.trim() } : {};
        break;
      case "project":
        payload = {
          project_id: projectId || data.projects[0]?.id || "atelier_project",
          ...(note.trim() ? { note: note.trim() } : {}),
        };
        break;
    }

    setSubmitting(true);
    try {
      const response = await createHelpAction({
        kind: selectedKind,
        payload,
        idempotency_key: keyRef.current,
        ...(visitorId ? { visitor_id: visitorId } : {}),
      });
      const sleepingNow = data.sleeping;
      const text = response.created
        ? sleepingNow
          ? "Alder slaapt nog. Je hulp staat klaar voor 18:00."
          : "Alder pakt je hulp zo op."
        : "Deze hulp was al ontvangen.";
      setFeedback({ tone: "ok", text });
      resetFields();
      keyRef.current = makeKey(selectedKind);
      await load();
      onRefreshNow?.();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409 && err.code === "HELP_COOLDOWN" && err.retryAfterSeconds) {
          setFeedback({
            tone: "error",
            text: `${err.message} Nog ${err.retryAfterSeconds} s.`,
          });
        } else if (err.status === 429) {
          setFeedback({
            tone: "error",
            text: err.retryAfterSeconds
              ? `${err.message} Probeer het over ${err.retryAfterSeconds} seconden opnieuw.`
              : err.message,
          });
        } else {
          setFeedback({ tone: "error", text: err.message });
        }
        if (err.status === 409 || err.status === 400) void load();
      } else {
        setFeedback({ tone: "error", text: errorMessage(err) });
      }
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const recent = data?.recent.slice(0, 6) ?? [];

  return (
    <div className={cn("flex min-h-0 flex-col", className)} data-testid="help-panel">
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <div className="min-w-0">
          <p className="eyebrow">Help Alder</p>
          <p className="truncate text-[10px] text-white/40">{data ? helpQueueLabel(data.queue) : "wachtrij laden…"}</p>
        </div>
        {data?.sleeping ? (
          <Badge tone="sky" className="shrink-0">Slaapt</Badge>
        ) : data ? (
          <Badge tone="amber" className="shrink-0">Wakker</Badge>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1">
        {data?.sleeping ? (
          <p className="rounded-xl border border-sky-300/20 bg-sky-300/[0.06] px-3 py-2 text-[11px] leading-relaxed text-sky-100/80">
            Alder slaapt tot 18:00. Je hulp staat klaar voor de avond.
          </p>
        ) : null}
        {data && data.missing.length > 0 ? (
          <p className="rounded-xl border border-hollow-lantern/20 bg-hollow-lantern/[0.06] px-3 py-2 text-[11px] leading-relaxed text-hollow-parchment/80">
            {missingSummary(data.missing)}
          </p>
        ) : null}
        {error ? (
          <p className="rounded-xl border border-rose-300/20 bg-rose-300/[0.05] px-3 py-2 text-[11px] leading-relaxed text-rose-100/80">
            {error}{" "}
            <button type="button" onClick={() => void load()} className="underline underline-offset-2 hover:text-white">
              Opnieuw
            </button>
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-1.5" role="tablist" aria-label="Soort hulp">
          {HELP_KINDS.map((kind) => {
            const active = kind === selectedKind;
            return (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`help-kind-${kind}`}
                onClick={() => selectKind(kind)}
                className={cn(
                  "min-h-[38px] rounded-xl border px-2.5 py-1.5 text-left text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hollow-lantern/50",
                  active
                    ? "border-hollow-lantern/60 bg-hollow-lantern/15 text-hollow-parchment"
                    : "border-white/10 bg-white/[0.025] text-white/65 hover:border-hollow-lantern/35 hover:text-hollow-parchment",
                )}
              >
                {KIND_LABELS[kind]}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.025] p-3">
          {option ? (
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-hollow-parchment">{option.label}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/50">{option.description}</p>
              </div>
              <span className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-white/45">
                {option.duration_sec}s
              </span>
            </div>
          ) : (
            <p className="text-[11px] text-white/45">{KIND_HINTS[selectedKind]}</p>
          )}
          {option ? (
            <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-teal-200/70">{option.effect_summary}</p>
          ) : null}

          {selectedKind === "gift" ? (
            <div>
              <label htmlFor="help-gift-item" className="field-label">Voorwerp</label>
              <input
                id="help-gift-item"
                type="text"
                maxLength={80}
                value={item}
                onChange={(event) => setItem(event.target.value)}
                placeholder="Bijv. een koperen kompas"
                className="field !py-2 !text-xs"
                disabled={submitting}
              />
            </div>
          ) : null}

          {selectedKind === "message" ? (
            <>
              <div>
                <label htmlFor="help-message" className="field-label">Boodschap</label>
                <textarea
                  id="help-message"
                  rows={3}
                  maxLength={300}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  placeholder="Bijv. Ik heb een tekening van de brug voor je gemaakt."
                  className="field min-h-[76px] resize-y !py-2 !text-xs leading-relaxed"
                  disabled={submitting}
                />
              </div>
              <div>
                <label htmlFor="help-visitor" className="field-label">Je naam (optioneel)</label>
                <input
                  id="help-visitor"
                  type="text"
                  maxLength={40}
                  value={visitorName}
                  onChange={(event) => setVisitorName(event.target.value)}
                  placeholder="Bijv. Merlijn"
                  className="field !py-2 !text-xs"
                  disabled={submitting}
                />
              </div>
            </>
          ) : null}

          {selectedKind === "task" ? (
            <div>
              <label htmlFor="help-task" className="field-label">Kies een taakje</label>
              <select
                id="help-task"
                value={taskId || data?.tasks[0]?.id || ""}
                onChange={(event) => setTaskId(event.target.value)}
                className="field !py-2 !text-xs"
                disabled={submitting}
              >
                {(data?.tasks ?? []).map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.label} · {task.location}
                  </option>
                ))}
              </select>
              {data?.tasks.find((task) => task.id === (taskId || data.tasks[0]?.id)) ? (
                <p className="mt-1.5 text-[10px] leading-relaxed text-white/40">
                  {data.tasks.find((task) => task.id === (taskId || data.tasks[0]?.id))?.note}
                </p>
              ) : null}
            </div>
          ) : null}

          {selectedKind === "project" ? (
            <div>
              <label htmlFor="help-project" className="field-label">Project</label>
              <select
                id="help-project"
                value={projectId || data?.projects[0]?.id || ""}
                onChange={(event) => setProjectId(event.target.value)}
                className="field !py-2 !text-xs"
                disabled={submitting}
              >
                {(data?.projects ?? []).map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.label} ({Math.round(project.progress * 100)}%)
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {selectedKind === "food" || selectedKind === "company" ? (
            <div>
              <label htmlFor="help-note" className="field-label">
                {selectedKind === "company" ? "Korte noot (optioneel)" : "Notitie (optioneel)"}
              </label>
              <input
                id="help-note"
                type="text"
                maxLength={160}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={selectedKind === "food" ? "Bijv. warm brood" : "Bijv. ik blijf even"}
                className="field !py-2 !text-xs"
                disabled={submitting}
              />
            </div>
          ) : null}

          {selectedKind === "gift" || selectedKind === "task" || selectedKind === "project" ? (
            <div>
              <label htmlFor="help-extra-note" className="field-label">Korte noot (optioneel)</label>
              <input
                id="help-extra-note"
                type="text"
                maxLength={selectedKind === "gift" ? 160 : 120}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="field !py-2 !text-xs"
                disabled={submitting}
              />
            </div>
          ) : null}

          {feedback ? (
            <p
              role={feedback.tone === "error" ? "alert" : "status"}
              className={cn(
                "rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed",
                feedback.tone === "ok"
                  ? "border-teal-300/25 bg-teal-300/[0.07] text-teal-100/90"
                  : "border-rose-300/25 bg-rose-300/[0.07] text-rose-100/90",
              )}
            >
              {feedback.text}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              data-testid="help-submit"
              disabled={!canSubmit}
              className="btn-primary min-h-[38px] !px-3.5 !py-2 !text-xs"
            >
              {submitting ? "Versturen…" : selectedKind === "message" ? "Briefje sturen" : "Hulp sturen"}
            </button>
            {remaining > 0 ? (
              <span className="font-mono text-[10px] text-white/45">Nog {remaining}s</span>
            ) : queueFull ? (
              <span className="font-mono text-[10px] text-white/45">Wachtrij vol</span>
            ) : null}
          </div>
          {option && !option.available && option.reason && remaining === 0 && !queueFull ? (
            <p className="text-[10px] leading-relaxed text-white/40">{option.reason}</p>
          ) : null}
        </form>

        {recent.length > 0 ? (
          <div>
            <p className="px-1 pb-1 font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">Recente hulp</p>
            <ul className="space-y-1.5">
              {recent.map((action) => (
                <li key={action.id} className="rounded-xl border border-white/10 bg-white/[0.02] px-2.5 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-medium text-hollow-parchment/85">
                      {data?.actions.find((entry) => entry.kind === action.kind)?.label ?? KIND_LABELS[action.kind]}
                    </span>
                    <Badge tone={cooldownTone(action.status)}>{helpStatusLabel(action.status)}</Badge>
                  </div>
                  {action.result_text ? (
                    <p className="mt-1 border-l-2 border-hollow-lantern/40 pl-2 font-display italic text-hollow-parchment/70">
                      “{action.result_text}”
                    </p>
                  ) : null}
                  <p className="mt-1 font-mono text-[9px] text-white/30">{formatDateTime(action.created_at)}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {loading && !data ? <p className="px-1 text-[11px] text-white/40">Hulpmogelijkheden laden…</p> : null}
      </div>
    </div>
  );
}
