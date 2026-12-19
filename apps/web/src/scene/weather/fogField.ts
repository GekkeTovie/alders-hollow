/**
 * Lage-resolutie 2D-mistdichtheid voor de grondmist.
 *
 * De dichtheid wordt met een semi-Lagrangiaanse advectie met de wind
 * meegenomen, licht gediffundeerd en naar een doelveld (laagtes, vijver)
 * teruggetrokken. Cellen met een obstakel (gebouw/zuil) houden dichtheid nul,
 * waardoor de mist eromheen stroomt en achter gebouwen een luwte ontstaat.
 * Puur rekenwerk zonder DOM/Three, zodat het los te testen is.
 */
export interface FogFieldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FogFieldOptions {
  bounds: FogFieldBounds;
  cols: number;
  rows: number;
  initial: Float32Array;
  target: Float32Array;
  mask: Uint8Array;
  /** Terugtreksnelheid naar het doelveld per seconde (0 = alleen advectie/diffusie). */
  relax?: number;
  /** Diffusiecoëfficiënt per seconde. */
  diffusion?: number;
}

export class FogField {
  readonly bounds: FogFieldBounds;
  readonly cols: number;
  readonly rows: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly mask: Uint8Array;
  readonly target: Float32Array;
  readonly density: Float32Array;
  private readonly next: Float32Array;
  private readonly scratch: Float32Array;
  private readonly relax: number;
  private readonly diffusion: number;

  constructor(options: FogFieldOptions) {
    this.bounds = options.bounds;
    this.cols = options.cols;
    this.rows = options.rows;
    this.cellW = (options.bounds.maxX - options.bounds.minX) / Math.max(1, options.cols - 1);
    this.cellH = (options.bounds.maxZ - options.bounds.minZ) / Math.max(1, options.rows - 1);
    this.mask = options.mask;
    this.target = options.target;
    this.density = new Float32Array(options.initial);
    this.next = new Float32Array(this.density.length);
    this.scratch = new Float32Array(this.density.length);
    this.relax = options.relax ?? 0.22;
    this.diffusion = options.diffusion ?? 0.42;
  }

  cellX(i: number): number {
    return this.bounds.minX + i * this.cellW;
  }

  cellZ(j: number): number {
    return this.bounds.minZ + j * this.cellH;
  }

  /** Bilineair bemonsteren van de huidige dichtheid op rastercoördinaten. */
  private sampleGrid(fx: number, fz: number): number {
    const cx = Math.max(0, Math.min(this.cols - 1, fx));
    const cz = Math.max(0, Math.min(this.rows - 1, fz));
    const x0 = Math.floor(cx);
    const z0 = Math.floor(cz);
    const x1 = Math.min(this.cols - 1, x0 + 1);
    const z1 = Math.min(this.rows - 1, z0 + 1);
    const tx = cx - x0;
    const tz = cz - z0;
    const d = this.density;
    const a = d[z0 * this.cols + x0]!;
    const b = d[z0 * this.cols + x1]!;
    const c = d[z1 * this.cols + x0]!;
    const e = d[z1 * this.cols + x1]!;
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + e * tx) * tz;
  }

  /** Eén simulatietijdstap met mondiale wind (m/s). */
  step(dt: number, windX: number, windZ: number): void {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    if (safeDt <= 0) return;
    const { cols, rows, mask, target, diffusion, relax } = this;
    const gx = (windX * safeDt) / this.cellW;
    const gz = (windZ * safeDt) / this.cellH;

    // 1. Advectie: kijk waar het luchtpakje vandaan kwam.
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const idx = j * cols + i;
        if (mask[idx] || i === 0 || j === 0 || i === cols - 1 || j === rows - 1) {
          this.scratch[idx] = 0;
          continue;
        }
        this.scratch[idx] = this.sampleGrid(i - gx, j - gz);
      }
    }

    // 2. Diffusie + bron/afvoer naar het doelveld; obstakels blijven dicht.
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const idx = j * cols + i;
        if (mask[idx] || i === 0 || j === 0 || i === cols - 1 || j === rows - 1) {
          this.next[idx] = 0;
          continue;
        }
        const c = this.scratch[idx]!;
        const l = this.scratch[idx - 1]!;
        const r = this.scratch[idx + 1]!;
        const u = this.scratch[idx - cols]!;
        const d = this.scratch[idx + cols]!;
        const lap = l + r + u + d - 4 * c;
        let value = c + lap * diffusion * safeDt;
        value += (target[idx]! - value) * Math.min(0.5, relax * safeDt);
        this.next[idx] = value < 0 ? 0 : value > 1 ? 1 : value;
      }
    }
    this.density.set(this.next);
  }

  /** Schrijf dichtheid (R) en obstakelmasker (G) als RGBA-bytes voor een DataTexture. */
  paint(data: Uint8Array): void {
    for (let idx = 0; idx < this.density.length; idx += 1) {
      const o = idx * 4;
      data[o] = Math.round(Math.max(0, Math.min(1, this.density[idx]!)) * 255);
      data[o + 1] = this.mask[idx] ? 255 : 0;
      data[o + 2] = 0;
      data[o + 3] = 255;
    }
  }
}
