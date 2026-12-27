"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ArtifactRecord,
  CodeContent,
  DrawingContent,
  DrawingShape,
  MusicPatchContent,
  MusicPatchLayer,
} from "@alders-hollow/shared";
import { clamp, parseJsonSafe } from "@/lib/format";
import DrawingPad from "./DrawingPad";

/* ------------------------------ Drawing (SVG) ------------------------------ */

function n(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function color(value: unknown, fallback = "none"): string {
  if (typeof value !== "string") return fallback;
  const clean = value.trim().slice(0, 48);
  if (!clean || clean.includes("url(") || clean.includes(";")) return fallback;
  return /^[#(),.%\sa-zA-Z0-9-]+$/.test(clean) ? clean : fallback;
}

function safePoints(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().slice(0, 2000);
  return /^[0-9eE.,\s-]+$/.test(clean) ? clean : null;
}

function safePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().slice(0, 6000);
  return /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(clean) ? clean : null;
}

function renderShape(shape: DrawingShape, index: number) {
  const shared = shape as { opacity?: number; stroke?: string; strokeWidth?: number; fill?: string };
  const opacity = shared.opacity === undefined ? 1 : clamp(n(shared.opacity, 1));
  const stroke = shared.stroke ? color(shared.stroke) : undefined;
  const strokeWidth = shared.strokeWidth === undefined ? undefined : Math.max(0, n(shared.strokeWidth, 1));
  const fill = shared.fill ? color(shared.fill) : undefined;

  switch (shape.kind) {
    case "circle":
      return (
        <circle
          key={index}
          cx={n(shape.cx, 320)}
          cy={n(shape.cy, 320)}
          r={Math.max(0, n(shape.r, 10))}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
        />
      );
    case "rect": {
      const x = n(shape.x, 0);
      const y = n(shape.y, 0);
      const width = Math.max(0, n(shape.width, 10));
      const height = Math.max(0, n(shape.height, 10));
      const rotate = shape.rotate === undefined ? 0 : n(shape.rotate, 0);
      return (
        <rect
          key={index}
          x={x}
          y={y}
          width={width}
          height={height}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          transform={rotate ? `rotate(${rotate} ${x + width / 2} ${y + height / 2})` : undefined}
        />
      );
    }
    case "line":
      return (
        <line
          key={index}
          x1={n(shape.x1, 0)}
          y1={n(shape.y1, 0)}
          x2={n(shape.x2, 0)}
          y2={n(shape.y2, 0)}
          stroke={color(shape.stroke, "#FFB84C")}
          strokeWidth={Math.max(0.2, n(shape.strokeWidth, 2))}
          opacity={opacity}
          strokeLinecap="round"
        />
      );
    case "polygon": {
      const points = safePoints(shape.points);
      if (!points) return null;
      return (
        <polygon
          key={index}
          points={points}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
        />
      );
    }
    case "path": {
      const d = safePath(shape.d);
      if (!d) return null;
      return (
        <path
          key={index}
          d={d}
          fill={fill ?? "none"}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }
    case "text":
      return (
        <text
          key={index}
          x={n(shape.x, 320)}
          y={n(shape.y, 320)}
          fill={color(shape.fill, "#E8D9B8")}
          fontSize={Math.max(6, Math.min(96, n(shape.size, 16)))}
          opacity={opacity}
          textAnchor="middle"
          style={{ fontFamily: "Georgia, Cambria, serif" }}
        >
          {String(shape.text ?? "").slice(0, 140)}
        </text>
      );
    default:
      return null;
  }
}

export function DrawingSvg({ data, className = "" }: { data: DrawingContent; className?: string }) {
  const width = Math.max(64, Math.min(2400, n(data.width, 640)));
  const height = Math.max(64, Math.min(2400, n(data.height, 640)));
  const shapes = Array.isArray(data.shapes) ? data.shapes.slice(0, 500) : [];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`h-auto w-full ${className}`}
      role="img"
      aria-label={`Procedural drawing: ${String(data.motif || "untitled").slice(0, 80)}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <rect x="0" y="0" width={width} height={height} fill={color(data.background, "#0E131F")} />
      {shapes.map((shape, index) => renderShape(shape, index))}
    </svg>
  );
}

/* --------------------------------- Code ---------------------------------- */

function CodeArtifactView({ data }: { data: CodeContent }) {
  const [showSource, setShowSource] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xl text-hollow-parchment">{data.title || "Code brew"}</p>
          {data.description ? <p className="mt-1.5 text-sm leading-relaxed text-white/55">{data.description}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => setShowSource((value) => !value)}
          className="btn-ghost !px-3 !py-1.5 !text-xs"
          aria-pressed={showSource}
        >
          {showSource ? "Show result" : "View source"}
        </button>
      </div>

      {showSource ? (
        <pre className="max-h-[420px] overflow-auto rounded-xl border border-white/10 bg-[#070b12] p-4 font-mono text-[11px] leading-relaxed text-teal-100/80">
          <code>{data.html}</code>
        </pre>
      ) : (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-black/50">
          <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2">
            <span className="h-2 w-2 rounded-full bg-rose-300/60" aria-hidden="true" />
            <span className="h-2 w-2 rounded-full bg-hollow-lantern/60" aria-hidden="true" />
            <span className="h-2 w-2 rounded-full bg-teal-300/60" aria-hidden="true" />
            <span className="ml-2 truncate font-mono text-[10px] uppercase tracking-[0.14em] text-white/35">
              sandbox · {data.language || "html"}
            </span>
          </div>
          <iframe
            title={data.title || "Code brew by Alder"}
            srcDoc={data.html}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            loading="lazy"
            className="h-[340px] w-full bg-[#070b12] sm:h-[400px]"
          />
        </div>
      )}
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
        Sandbox: scripts may run, but cannot access the Hollow.
      </p>
    </div>
  );
}

/* ------------------------------ Sound patch ------------------------------- */

function MusicArtifactView({ data }: { data: MusicPatchContent }) {
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);

  const closeAudio = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const ctx = ctxRef.current;
    ctxRef.current = null;
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
  }, []);

  const stop = useCallback(() => {
    closeAudio();
    setPlaying(false);
  }, [closeAudio]);

  useEffect(() => {
    return () => {
      closeAudio();
    };
  }, [closeAudio]);

  const play = () => {
    closeAudio();
    const Ctor =
      typeof window !== "undefined"
        ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!Ctor) {
      setAudioError("This browser does not support Web Audio.");
      return;
    }
    try {
      const ctx = new Ctor();
      ctxRef.current = ctx;
      void ctx.resume().catch(() => undefined);
      const bpm = Math.max(40, Math.min(220, n(data.bpm, 84)));
      const stepSec = 60 / bpm / 4;
      const master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(ctx.destination);
      const start = ctx.currentTime + 0.08;
      const layers: MusicPatchLayer[] =
        Array.isArray(data.layers) && data.layers.length > 0
          ? data.layers
          : [
              {
                instrument: data.instrument || "lead",
                wave: data.wave || "sine",
                filterHz: n(data.filterHz, 1800),
                notes: Array.isArray(data.notes) ? data.notes : [],
                role: "lead",
              },
            ];
      let endStep = 16;
      layers.forEach((layer, layerIndex) => {
        const voiceWave =
          layer.wave === "triangle" || layer.wave === "square" || layer.wave === "sawtooth" ? layer.wave : "sine";
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = Math.max(200, Math.min(12000, n(layer.filterHz, n(data.filterHz, 1800))));
        filter.Q.value = 1.1;
        filter.connect(master);
        const gainScale = layerIndex === 0 ? 0.15 : 0.11;
        const voiceNotes = Array.isArray(layer.notes) ? layer.notes.slice(0, 200) : [];
        for (const note of voiceNotes) {
          const freq = n(note.freq, 0);
          if (freq <= 0) continue;
          const step = Math.max(0, Math.min(128, Math.floor(n(note.step, 0))));
          const durationSteps = Math.max(0.25, Math.min(32, n(note.duration, 1)));
          endStep = Math.max(endStep, step + durationSteps);
          const when = start + step * stepSec;
          const dur = Math.max(0.06, durationSteps * stepSec);
          const osc = ctx.createOscillator();
          osc.type = voiceWave;
          osc.frequency.value = Math.max(35, Math.min(5000, freq));
          const gain = ctx.createGain();
          const velocity = clamp(n(note.velocity, 0.6), 0.05, 1);
          gain.gain.setValueAtTime(0.0001, when);
          gain.gain.exponentialRampToValueAtTime(velocity * gainScale, when + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
          osc.connect(gain);
          gain.connect(filter);
          osc.start(when);
          osc.stop(when + dur + 0.04);
        }
      });
      const totalMs = Math.min(30000, (endStep * stepSec + 0.5) * 1000);
      timerRef.current = window.setTimeout(() => {
        closeAudio();
        setPlaying(false);
      }, totalMs);
      setAudioError(null);
      setPlaying(true);
    } catch {
      closeAudio();
      setAudioError("Could not start the sound. Try again.");
      setPlaying(false);
    }
  };

  const notes = Array.isArray(data.notes) ? data.notes : [];
  const layered: Array<{ note: (typeof notes)[number]; layerIndex: number }> =
    Array.isArray(data.layers) && data.layers.length > 0
      ? data.layers.flatMap((layer, layerIndex) =>
          (Array.isArray(layer.notes) ? layer.notes : []).map((note) => ({ note, layerIndex })),
        )
      : notes.map((note) => ({ note, layerIndex: 0 }));
  const rollNotes = layered.map((entry) => entry.note);
  const totalSteps = Math.max(16, 32, ...rollNotes.map((note) => Math.max(0, Math.floor(n(note.step, 0))) + 1));
  const freqs = rollNotes.map((note) => n(note.freq, 0)).filter((freq) => freq > 0);
  const minFreq = freqs.length ? Math.min(...freqs) : 110;
  const maxFreq = freqs.length ? Math.max(...freqs) : 440;
  const logSpan = Math.max(0.2, Math.log(maxFreq / Math.max(20, minFreq)));
  const stepWidth = 320 / totalSteps;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xl text-hollow-parchment">{data.name || "Sound patch"}</p>
          {data.description ? <p className="mt-1.5 text-sm leading-relaxed text-white/55">{data.description}</p> : null}
        </div>
        <button type="button" onClick={playing ? stop : play} className={playing ? "btn-ghost" : "btn-primary"} aria-pressed={playing}>
          <span className="inline-block h-2 w-2 rounded-full bg-current" aria-hidden="true" />
          {playing ? "Stop" : "Play"}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-white/45">
        <span className="rounded-full border border-white/10 px-2.5 py-1">{n(data.bpm, 84)} bpm</span>
        <span className="rounded-full border border-white/10 px-2.5 py-1">
          {data.root || "C"} {data.scale || "minor"}
        </span>
        {data.instrument ? (
          <span className="rounded-full border border-hollow-lantern/30 px-2.5 py-1 text-hollow-lantern/80">
            {data.instrument.replace(/_/g, " ")}
          </span>
        ) : null}
        {data.with ? (
          <span className="rounded-full border border-sky-300/30 px-2.5 py-1 text-sky-200/80">
            + {data.with.replace(/_/g, " ")}
          </span>
        ) : null}
        <span className="rounded-full border border-white/10 px-2.5 py-1">{data.wave || "sine"}</span>
        <span className="rounded-full border border-white/10 px-2.5 py-1">filter {n(data.filterHz, 1800)} Hz</span>
        <span className="rounded-full border border-white/10 px-2.5 py-1">{rollNotes.length} notes</span>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#070b12] p-3">
        <svg viewBox="0 0 320 68" className="h-auto w-full" role="img" aria-label="Piano roll of the sound patch">
          <rect x="0" y="0" width="320" height="68" fill="#070b12" />
          {Array.from({ length: Math.ceil(totalSteps / 4) + 1 }, (_, i) => (
            <line key={`grid-${i}`} x1={i * 4 * stepWidth} y1="4" x2={i * 4 * stepWidth} y2="60" stroke="rgba(255,255,255,0.07)" strokeWidth="0.6" />
          ))}
          {layered.slice(0, 256).map(({ note, layerIndex }, index) => {
            const freq = n(note.freq, 0);
            if (freq <= 0) return null;
            const step = Math.max(0, Math.min(totalSteps - 1, Math.floor(n(note.step, 0))));
            const duration = Math.max(0.5, Math.min(totalSteps - step, n(note.duration, 1)));
            const y = 6 + (1 - Math.log(freq / Math.max(20, minFreq)) / logSpan) * 48;
            const velocity = clamp(n(note.velocity, 0.6), 0.15, 1);
            const layerColor = ["#FFB84C", "#7BD3EA", "#C9A7FF"][layerIndex % 3] ?? "#FFB84C";
            return (
              <rect
                key={index}
                x={step * stepWidth + 1}
                y={y}
                width={Math.max(2.5, duration * stepWidth - 2)}
                height={4.5}
                rx={2}
                fill={layerColor}
                opacity={0.35 + velocity * 0.65}
              />
            );
          })}
          <line x1="0" y1="60" x2="320" y2="60" stroke="rgba(255,255,255,0.14)" strokeWidth="0.7" />
        </svg>
      </div>

      {audioError ? (
        <p className="text-xs text-rose-200/85" role="alert">
          {audioError}
        </p>
      ) : null}
      {rollNotes.length === 0 ? <p className="text-xs text-white/45">This patch has no notes yet.</p> : null}
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
        The sound is generated locally in your browser. Nothing is sent.
      </p>
    </div>
  );
}

/* ------------------------------ Parser / main ------------------------------ */

type ViewModel =
  | { kind: "drawing"; data: DrawingContent }
  | { kind: "code"; data: CodeContent }
  | { kind: "music"; data: MusicPatchContent }
  | { kind: "text"; text: string }
  | { kind: "unknown"; text: string };

function parseArtifact(artifact: ArtifactRecord): ViewModel {
  const raw = artifact.content ?? "";
  if (artifact.kind === "diary" || artifact.kind === "compass") {
    const parsed = raw.trim().startsWith("{") ? parseJsonSafe<Record<string, unknown>>(raw) : null;
    if (parsed && typeof parsed.text === "string") return { kind: "text", text: parsed.text };
    if (parsed && typeof parsed.content === "string") return { kind: "text", text: parsed.content };
    return { kind: "text", text: raw };
  }

  const parsed = parseJsonSafe<Record<string, unknown>>(raw);
  if (!parsed) return { kind: "unknown", text: raw };

  if (parsed.type === "drawing" || artifact.kind === "drawing") {
    const shapes = Array.isArray(parsed.shapes) ? (parsed.shapes as DrawingShape[]) : [];
    if (shapes.length > 0 || parsed.type === "drawing") {
      return {
        kind: "drawing",
        data: {
          v: 1,
          type: "drawing",
          width: n(parsed.width, 640),
          height: n(parsed.height, 640),
          background: typeof parsed.background === "string" ? parsed.background : "#0E131F",
          motif: typeof parsed.motif === "string" ? parsed.motif : "untitled",
          seed: n(parsed.seed, 0),
          shapes,
          brushes: Array.isArray(parsed.brushes)
            ? (parsed.brushes.filter((value): value is string => typeof value === "string") as DrawingContent["brushes"])
            : undefined,
          palette: Array.isArray(parsed.palette)
            ? parsed.palette.filter((value): value is string => typeof value === "string").slice(0, 12)
            : undefined,
          style: typeof parsed.style === "string" ? parsed.style : undefined,
          planner:
            parsed.planner === "small_model" || parsed.planner === "pad_rules" || parsed.planner === "fallback"
              ? parsed.planner
              : undefined,
          tool: typeof parsed.tool === "string" ? parsed.tool : undefined,
          provenance:
            parsed.provenance && typeof parsed.provenance === "object"
              ? (parsed.provenance as DrawingContent["provenance"])
              : undefined,
        },
      };
    }
  }

  if (parsed.type === "code" || artifact.kind === "code") {
    if (typeof parsed.html === "string") {
      return {
        kind: "code",
        data: {
          v: 1,
          type: "code",
          language: "html",
          title: typeof parsed.title === "string" ? parsed.title : artifact.title,
          description: typeof parsed.description === "string" ? parsed.description : "",
          html: parsed.html,
        },
      };
    }
  }

  if (parsed.type === "music_patch" || artifact.kind === "music_patch") {
    const rawNotes = Array.isArray(parsed.notes) ? parsed.notes : [];
    const notes = rawNotes
      .filter((note): note is Record<string, unknown> => Boolean(note) && typeof note === "object")
      .map((note) => ({
        step: n(note.step, 0),
        freq: n(note.freq, 0),
        duration: n(note.duration, 1),
        velocity: n(note.velocity, 0.6),
      }))
      .filter((note) => note.freq > 0);
    const wave = parsed.wave === "triangle" || parsed.wave === "square" || parsed.wave === "sawtooth" ? parsed.wave : "sine";
    const rawLayers = Array.isArray(parsed.layers) ? parsed.layers : [];
    const layers = rawLayers
      .filter((layer): layer is Record<string, unknown> => Boolean(layer) && typeof layer === "object")
      .map((layer) => {
        const layerWave: "sine" | "triangle" | "square" | "sawtooth" =
          layer.wave === "triangle" || layer.wave === "square" || layer.wave === "sawtooth"
            ? layer.wave
            : wave;
        const layerNotes = Array.isArray(layer.notes) ? layer.notes : [];
        return {
          instrument: typeof layer.instrument === "string" ? layer.instrument : "lead",
          wave: layerWave,
          filterHz: n(layer.filterHz, n(parsed.filterHz, 1800)),
          notes: layerNotes
            .filter((note): note is Record<string, unknown> => Boolean(note) && typeof note === "object")
            .map((note) => ({
              step: n(note.step, 0),
              freq: n(note.freq, 0),
              duration: n(note.duration, 1),
              velocity: n(note.velocity, 0.6),
            }))
            .filter((note) => note.freq > 0),
          role: layer.role === "accompaniment" ? ("accompaniment" as const) : ("lead" as const),
        };
      });
    return {
      kind: "music",
      data: {
        v: 1,
        type: "music_patch",
        name: typeof parsed.name === "string" ? parsed.name : artifact.title,
        description: typeof parsed.description === "string" ? parsed.description : "",
        bpm: n(parsed.bpm, 84),
        root: typeof parsed.root === "string" ? parsed.root : "C",
        scale: typeof parsed.scale === "string" ? parsed.scale : "minor",
        wave,
        filterHz: n(parsed.filterHz, 1800),
        notes,
        ...(typeof parsed.instrument === "string" ? { instrument: parsed.instrument } : {}),
        ...(typeof parsed.with === "string" ? { with: parsed.with } : {}),
        ...(layers.length > 0 ? { layers } : {}),
      },
    };
  }

  const text = typeof parsed.text === "string" ? parsed.text : raw;
  return { kind: "unknown", text };
}

export function ArtifactViewer({ artifact }: { artifact: ArtifactRecord }) {
  const model = useMemo(() => parseArtifact(artifact), [artifact]);

  if (model.kind === "drawing") {
    return <DrawingPad data={model.data} artifactId={artifact.id} />;
  }

  if (model.kind === "code") return <CodeArtifactView data={model.data} />;
  if (model.kind === "music") return <MusicArtifactView data={model.data} />;

  if (model.kind === "text") {
    return (
      <div className="relative rounded-xl border border-white/10 bg-[#0a1019] px-5 py-6 sm:px-7 sm:py-8">
        <span className="absolute left-4 top-3 font-display text-4xl leading-none text-hollow-lantern/25" aria-hidden="true">
          &ldquo;
        </span>
        <p className="whitespace-pre-wrap break-words font-display text-[17px] leading-relaxed text-hollow-parchment/90 sm:text-lg">
          {model.text || "No content."}
        </p>
      </div>
    );
  }

  return (
    <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/10 bg-[#070b12] p-4 font-mono text-xs leading-relaxed text-white/65">
      {model.text.slice(0, 8000) || "No content."}
    </pre>
  );
}
