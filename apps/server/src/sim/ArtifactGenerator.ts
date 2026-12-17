import type {
  CodeContent,
  DrawingContent,
  DrawingShape,
  MusicPatchContent,
  MusicPatchNote,
  TownPalette,
} from "@alders-hollow/shared";
import { hashSeed, SeededRng } from "./rng";

export type CreativeArtifactKind = "drawing" | "code" | "music_patch";

export interface ArtifactDraft {
  kind: CreativeArtifactKind;
  title: string;
  content: string;
}

export interface ArtifactGenerationArgs {
  seed: number;
  palette: TownPalette;
  params?: Record<string, unknown>;
  thought?: string;
  speech?: string | null;
}

function safeText(value: unknown, maxLength = 48): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function pickMotif(seed: number, args: ArtifactGenerationArgs): string {
  const fromParams = safeText(args.params?.motif, 44);
  if (fromParams) return fromParams;
  const clue = `${args.thought ?? ""} ${args.speech ?? ""}`.toLowerCase();
  if (/(vijver|water|pond|plas)/.test(clue)) return "de vijver en de maan";
  if (/(maan|ster|nacht|lucht)/.test(clue)) return "de maan in een koperen ring";
  if (/(rand|leegte|uitkijk|horizon)/.test(clue)) return "de rand van de wereld";
  if (/(tik|kever|sleutel|veer)/.test(clue)) return "Tik met een opgewonden sleutel";
  if (/(brief|altaar|shrine|bezoeker)/.test(clue)) return "een briefje op het altaar";
  if (/(klank|piano|synth|toon)/.test(clue)) return "een toon die blijft hangen";
  const defaults = [
    "de maan boven de vijver",
    "het kompas van koper",
    "de rand van de wereld",
    "een kever met een sleutel",
    "het offer-altaar",
  ];
  return new SeededRng(seed ^ 0x51f15e).pick(defaults);
}

function circle(cx: number, cy: number, r: number, fill?: string, stroke?: string, strokeWidth?: number, opacity?: number): DrawingShape {
  return { kind: "circle", cx, cy, r, fill, stroke, strokeWidth, opacity };
}

function line(x1: number, y1: number, x2: number, y2: number, stroke: string, strokeWidth = 1.5, opacity = 0.7): DrawingShape {
  return { kind: "line", x1, y1, x2, y2, stroke, strokeWidth, opacity };
}

/** Procedurele alchemie-tekening: deterministisch, veilig als React-SVG te renderen. */
export function generateDrawingContent(args: ArtifactGenerationArgs): DrawingContent {
  const seed = args.seed >>> 0;
  const rng = new SeededRng(seed);
  const palette = args.palette;
  const background = palette.night_sky;
  const glow = palette.lantern_glow;
  const ink = palette.day_sky;
  const motif = pickMotif(seed, args);
  const shapes: DrawingShape[] = [];

  shapes.push({ kind: "rect", x: 0, y: 0, width: 640, height: 640, fill: background });
  // Fijne sterrenstof-achtergrond.
  for (let i = 0; i < 26; i += 1) {
    shapes.push(circle(24 + rng.next() * 592, 24 + rng.next() * 420, rng.range(0.8, 2.2), rng.chance(0.3) ? glow : ink, undefined, undefined, rng.range(0.25, 0.75)));
  }

  // Grote maan/ring linksboven.
  const moonX = rng.range(120, 200);
  const moonY = rng.range(110, 180);
  const moonR = rng.range(44, 64);
  shapes.push(circle(moonX, moonY, moonR, "#D49B54", glow, 2.5, 0.92));
  shapes.push(circle(moonX - moonR * 0.28, moonY - moonR * 0.2, moonR * 0.82, background, undefined, undefined, 0.92));
  shapes.push(circle(moonX, moonY, moonR + 12, undefined, glow, 1, 0.35));

  // Alchemistische ringen en driehoeken.
  const centerX = 320 + rng.range(-18, 18);
  const centerY = 350 + rng.range(-12, 12);
  const baseR = rng.range(112, 138);
  shapes.push(circle(centerX, centerY, baseR, undefined, ink, 2, 0.55));
  shapes.push(circle(centerX, centerY, baseR * 0.72, undefined, glow, 1.4, 0.45));
  for (let i = 0; i < 6; i += 1) {
    const a = (Math.PI * 2 * i) / 6 + rng.range(-0.08, 0.08);
    shapes.push(line(centerX + Math.cos(a) * baseR, centerY + Math.sin(a) * baseR, centerX + Math.cos(a + Math.PI / 3) * baseR, centerY + Math.sin(a + Math.PI / 3) * baseR, ink, 1.2, 0.38));
  }

  // Abstracte uil in het midden: rond lijf, puntmuts, monocle, tasje.
  shapes.push({ kind: "polygon", points: `${centerX - 18},${centerY - 52} ${centerX + 8},${centerY - 168} ${centerX + 38},${centerY - 52}`, fill: "#2C2E43", stroke: glow, strokeWidth: 1.5, opacity: 0.95 });
  shapes.push({ kind: "polygon", points: `${centerX - 18},${centerY - 52} ${centerX + 38},${centerY - 52} ${centerX + 58},${centerY - 36} ${centerX - 36},${centerY - 36}`, fill: "#2C2E43", stroke: "#D49B54", strokeWidth: 1, opacity: 0.95 });
  shapes.push(circle(centerX, centerY + 12, 62, "#4A3B32", "#D49B54", 2, 0.96));
  // Ogen + monocle.
  shapes.push(circle(centerX - 24, centerY - 4, 19, "#E8D9B8", undefined, undefined, 0.95));
  shapes.push(circle(centerX + 24, centerY - 4, 19, "#E8D9B8", undefined, undefined, 0.95));
  shapes.push(circle(centerX - 24, centerY - 4, 9, "#17130F"));
  shapes.push(circle(centerX + 24, centerY - 4, 9, "#17130F"));
  shapes.push(circle(centerX + 24, centerY - 4, 28, undefined, glow, 3, 0.95));
  shapes.push(line(centerX + 48, centerY - 10, centerX + 78, centerY + 16, glow, 1.4, 0.6));
  // Snavel.
  shapes.push({ kind: "polygon", points: `${centerX - 8},${centerY + 14} ${centerX + 8},${centerY + 14} ${centerX},${centerY + 32}`, fill: "#FFB84C", opacity: 0.95 });
  // Vleugelboog en schoudertas.
  shapes.push({ kind: "path", d: `M ${centerX - 56} ${centerY + 26} Q ${centerX} ${centerY + 84} ${centerX + 56} ${centerY + 26}`, fill: "none", stroke: ink, strokeWidth: 2, opacity: 0.5 });
  shapes.push({ kind: "rect", x: centerX + 46, y: centerY + 38, width: 34, height: 26, fill: "#C88A3B", stroke: "#17130F", strokeWidth: 1.5, opacity: 0.95, rotate: 12 });
  shapes.push(line(centerX + 22, centerY + 22, centerX + 50, centerY + 44, "#D49B54", 2, 0.8));
  shapes.push(line(centerX - 54, centerY + 46, centerX - 72, centerY + 78, "#D49B54", 2, 0.7));

  // Constellatie rechtsonder.
  const starCount = 5 + (seed % 4);
  let prevX = 420 + rng.range(-20, 20);
  let prevY = 450 + rng.range(-30, 30);
  for (let i = 0; i < starCount; i += 1) {
    const x = Math.min(600, Math.max(360, prevX + rng.range(12, 46)));
    const y = Math.min(570, Math.max(330, prevY + rng.range(-32, 30)));
    shapes.push(line(prevX, prevY, x, y, glow, 1, 0.42));
    shapes.push(circle(x, y, rng.range(2.5, 4.8), glow, undefined, undefined, 0.95));
    prevX = x;
    prevY = y;
  }

  // Golfpatronen onderin (water/klank).
  for (let i = 0; i < 3; i += 1) {
    const y = 570 + i * 12;
    shapes.push({ kind: "path", d: `M 40 ${y} Q 130 ${y - 14} 220 ${y} T 400 ${y} T 600 ${y}`, fill: "none", stroke: ink, strokeWidth: 1.4, opacity: 0.3 - i * 0.06 });
  }

  // Motieftekst en zegel.
  shapes.push({ kind: "text", x: 42, y: 606, text: motif.toUpperCase(), fill: "#E8D9B8", size: 17, opacity: 0.9 });
  shapes.push({ kind: "text", x: 42, y: 622, text: `Alder's Hollow · schets ${seed.toString(16).slice(0, 6)}`, fill: ink, size: 10, opacity: 0.55 });
  for (let i = 0; i < 4; i += 1) {
    shapes.push(circle(60 + i * 16, 36, 2, i === 0 ? glow : ink, undefined, undefined, 0.55));
  }

  return {
    v: 1,
    type: "drawing",
    width: 640,
    height: 640,
    background,
    motif,
    seed,
    shapes,
  };
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

/** Kleine, veilige HTML/JS-creatie voor de Oude Terminal. */
export function generateCodeContent(args: ArtifactGenerationArgs & { idea?: string }): CodeContent {
  const seed = args.seed >>> 0;
  const rng = new SeededRng(seed);
  const ideaFromParams = safeText(args.params?.idea ?? args.idea, 40);
  const idea = ideaFromParams || new SeededRng(seed ^ 0xc0de).pick(["sterrenkaart", "koperen klok", "tik-loop", "alchemie-brouwsel"]);
  const clue = `${idea} ${args.thought ?? ""}`.toLowerCase();
  const template = /ster|nacht|maan/.test(clue) ? 0 : /tik|kever|loop/.test(clue) ? 1 : /klok|tijd|uur/.test(clue) ? 2 : seed % 3;
  const accent = rng.chance(0.5) ? "#FFB84C" : "#D49B54";
  const title = `Klein brouwsel: ${idea}`;

  let body: string;
  if (template === 0) {
    body = `
  <canvas id="veld" width="640" height="320" aria-label="Sterrenkaart"></canvas>
  <button id="opnieuw" type="button">Nieuwe sterren</button>
  <p class="uitleg" id="uitleg"></p>
  <script>
    (function () {
      var c = document.getElementById('veld'), g = c.getContext('2d');
      var naam = ${safeJsonForScript(idea)};
      var seed = ${seed};
      function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
      function teken() {
        g.fillStyle = '#0E131F'; g.fillRect(0, 0, c.width, c.height);
        for (var i = 0; i < 120; i++) {
          var r = rnd() * 1.8 + 0.3;
          g.fillStyle = rnd() > 0.78 ? '${accent}' : '#7C8FA6';
          g.globalAlpha = 0.35 + rnd() * 0.6;
          g.beginPath(); g.arc(rnd() * c.width, rnd() * c.height, r, 0, 6.3); g.fill();
        }
        g.globalAlpha = 1; g.strokeStyle = '${accent}'; g.lineWidth = 1;
        g.beginPath();
        var x = rnd() * 140 + 40, y = rnd() * 100 + 40;
        g.moveTo(x, y);
        for (var j = 0; j < 6; j++) { x += rnd() * 70 + 22; y += rnd() * 70 - 35; y = Math.max(20, Math.min(290, y)); g.lineTo(x, y); }
        g.stroke();
        document.getElementById('uitleg').textContent = naam + ' — aldus Alder, in de stilte van de nacht.';
      }
      document.getElementById('opnieuw').addEventListener('click', teken);
      teken();
    })();
  </script>`;
  } else if (template === 1) {
    body = `
  <canvas id="veld" width="640" height="320" aria-label="Tik loop"></canvas>
  <button id="wissel" type="button">Wind Tik op</button>
  <p class="uitleg" id="uitleg"></p>
  <script>
    (function () {
      var c = document.getElementById('veld'), g = c.getContext('2d');
      var t = 0, richting = 1, vaart = 0.02 + ${rng.range(0.004, 0.016).toFixed(4)};
      var naam = ${safeJsonForScript(idea)};
      function rnd() { return (Math.sin(t * 12.9898) * 43758.5453) % 1; }
      function frame() {
        t += vaart;
        g.fillStyle = '#17130F'; g.fillRect(0, 0, c.width, c.height);
        g.strokeStyle = '#353B45'; g.lineWidth = 1;
        for (var i = 0; i < 16; i++) { g.beginPath(); g.moveTo(i * 42, 0); g.lineTo(i * 42, 320); g.stroke(); }
        var x = 320 + Math.sin(t * 2.2) * 210, y = 190 + Math.cos(t * 3.1) * 26;
        g.save(); g.translate(x, y); g.rotate(Math.sin(t * 3.1) * 0.16);
        g.fillStyle = '#C88A3B'; g.beginPath(); g.ellipse(0, 0, 34, 22, 0, 0, 6.3); g.fill();
        g.fillStyle = '#2C2E43'; g.beginPath(); g.arc(34, -4, 14, 0, 6.3); g.fill();
        g.strokeStyle = '#FFB84C'; g.lineWidth = 3;
        for (var l = -1; l <= 1; l++) { g.beginPath(); g.moveTo(l * 16 - 4, 16); g.lineTo(l * 16 + 4 + Math.sin(t * 9 + l) * 5, 34); g.stroke(); }
        g.beginPath(); g.arc(0, 0, 40 + Math.sin(t * 5) * 3, 0, 6.3); g.globalAlpha = 0.25; g.stroke(); g.globalAlpha = 1;
        g.restore();
        var vonk = Math.abs(rnd());
        g.fillStyle = '${accent}'; g.globalAlpha = 0.25 + vonk * 0.4;
        g.beginPath(); g.arc(x - richting * 48, y + 10, 3 + vonk * 3, 0, 6.3); g.fill(); g.globalAlpha = 1;
        document.getElementById('uitleg').textContent = naam + ' · Tik tikt vrolijk verder.';
        requestAnimationFrame(frame);
      }
      document.getElementById('wissel').addEventListener('click', function () { richting *= -1; vaart = 0.018 + Math.abs(rnd()) * 0.03; });
      frame();
    })();
  </script>`;
  } else {
    body = `
  <canvas id="veld" width="640" height="320" aria-label="Koperen klok"></canvas>
  <button id="tik" type="button">Tik het uur</button>
  <p class="uitleg" id="uitleg"></p>
  <script>
    (function () {
      var c = document.getElementById('veld'), g = c.getContext('2d');
      var naam = ${safeJsonForScript(idea)};
      var hoek = ${rng.range(0, 6.28).toFixed(3)};
      var kleur = '${accent}';
      function teken() {
        g.fillStyle = '#0E131F'; g.fillRect(0, 0, c.width, c.height);
        g.save(); g.translate(320, 160);
        for (var r = 120; r > 20; r -= 24) {
          g.strokeStyle = r % 48 === 0 ? kleur : '#353B45';
          g.lineWidth = r % 48 === 0 ? 2 : 1; g.globalAlpha = 0.7;
          g.beginPath(); g.arc(0, 0, r, 0, 6.3); g.stroke();
        }
        g.globalAlpha = 1;
        for (var i = 0; i < 12; i++) {
          var a = i * Math.PI / 6; g.strokeStyle = '#7C8FA6';
          g.beginPath(); g.moveTo(Math.cos(a) * 100, Math.sin(a) * 100); g.lineTo(Math.cos(a) * 114, Math.sin(a) * 114); g.stroke();
        }
        g.rotate(hoek); g.fillStyle = '#D49B54'; g.beginPath();
        g.moveTo(0, -82); g.lineTo(12, 16); g.lineTo(0, 8); g.lineTo(-12, 16); g.closePath(); g.fill();
        g.fillStyle = kleur; g.beginPath(); g.arc(0, 0, 9, 0, 6.3); g.fill();
        g.restore();
        g.fillStyle = '#E8D9B8'; g.font = '16px Georgia, serif'; g.textAlign = 'center';
        g.fillText(naam, 320, 304);
      }
      document.getElementById('tik').addEventListener('click', function () { hoek += 0.5236; teken(); });
      teken();
    })();
  </script>`;
  }

  const cleanIdea = idea.replace(/[<>&]/g, "");
  const html = `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${cleanIdea}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; background: #0b0f18; color: #e8d9b8; font-family: ui-monospace, Consolas, monospace; display: flex; flex-direction: column; align-items: center; gap: 10px; }
  canvas { width: 100%; max-width: 640px; height: auto; border: 1px solid #353b45; border-radius: 6px; display: block; background: #0e131f; }
  button { background: ${accent}; color: #17130f; border: 0; border-radius: 4px; padding: 7px 12px; font: inherit; font-weight: 700; cursor: pointer; }
  button:hover { filter: brightness(1.08); }
  .uitleg { margin: 0; font-size: 12px; color: #7c8fa6; text-align: center; max-width: 560px; }
</style>
</head>
<body>
  <h1 style="font: 18px Georgia, serif; margin: 0; letter-spacing: 0.02em;">${cleanIdea}</h1>${body}
</body>
</html>`;

  return {
    v: 1,
    type: "code",
    language: "html",
    title,
    description: `Een klein zelfstandig HTML/JS-brouwsel van Alder: ${idea}.`,
    html,
  };
}

const MUSIC_ROOTS: readonly { root: string; midi: number; scaleName: string; intervals: number[] }[] = [
  { root: "D", midi: 50, scaleName: "mineur pentatonisch", intervals: [0, 3, 5, 7, 10, 12, 15] },
  { root: "A", midi: 45, scaleName: "mineur pentatonisch", intervals: [0, 3, 5, 7, 10, 12, 15] },
  { root: "E", midi: 52, scaleName: "dorisch", intervals: [0, 2, 3, 5, 7, 9, 10, 12] },
];

function midiToFreq(midi: number): number {
  return Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(2));
}

/** Compacte synth-patch met pianorol-noten voor de Klankhoek. */
export function generateMusicPatchContent(args: ArtifactGenerationArgs): MusicPatchContent {
  const seed = args.seed >>> 0;
  const rng = new SeededRng(seed ^ 0xa11ce);
  const idea = safeText(args.params?.idea ?? args.params?.name, 36);
  const nameFromSeed = rng.pick(["Koperen schemer", "Vijverwals", "Tik in dryol", "Alchemisten-trap", "Maanlicht-tril", "Roestige veer"]);
  const name = idea || nameFromSeed;
  const universe = rng.pick(MUSIC_ROOTS);
  const bpm = rng.int(68, 92);
  const wave = rng.pick(["triangle", "sine", "sine", "square"] as const);
  const filterHz = Math.round(rng.range(720, 1900));
  const noteCount = rng.int(10, 15);
  const notes: MusicPatchNote[] = [];
  let step = 0;
  let degree = rng.int(0, universe.intervals.length - 1);
  for (let i = 0; i < noteCount && step <= 30; i += 1) {
    const jump = rng.pick([-2, -1, 1, 1, 2, 0]);
    degree = Math.max(0, Math.min(universe.intervals.length - 1, degree + jump));
    const octave = rng.chance(0.22) ? 12 : 0;
    const midi = universe.midi + universe.intervals[degree]! + octave;
    notes.push({
      step,
      freq: midiToFreq(midi),
      duration: Number(rng.range(1, 2.6).toFixed(2)),
      velocity: Number(rng.range(0.42, 0.82).toFixed(2)),
    });
    step += rng.chance(0.3) ? 2 : 1;
  }
  if (notes.length === 0) {
    notes.push({ step: 0, freq: midiToFreq(universe.midi), duration: 2, velocity: 0.6 });
  }
  return {
    v: 1,
    type: "music_patch",
    name,
    description: `Een korte ${wave}-patch in ${universe.root} ${universe.scaleName}, ${bpm} bpm, gefilterd op ${filterHz} Hz.`,
    bpm,
    root: universe.root,
    scale: universe.scaleName,
    wave,
    filterHz,
    notes,
  };
}

export function createArtifactDraft(kind: CreativeArtifactKind, args: ArtifactGenerationArgs): ArtifactDraft {
  if (kind === "drawing") {
    const content = generateDrawingContent(args);
    return { kind, title: `Schets: ${content.motif}`, content: JSON.stringify(content) };
  }
  if (kind === "code") {
    const content = generateCodeContent(args);
    return { kind, title: content.title, content: JSON.stringify(content) };
  }
  const content = generateMusicPatchContent(args);
  return { kind, title: `Klankpatch: ${content.name}`, content: JSON.stringify(content) };
}

export function seedForArtifact(parts: Array<string | number>): number {
  return hashSeed(parts.join("|"));
}
