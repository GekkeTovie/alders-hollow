/** Deterministische PRNG (mulberry32) met serialiseerbare state. */
export class SeededRng {
  private stateValue: number;

  constructor(seed: number = 0x9e3779b9) {
    this.stateValue = seed >>> 0;
  }

  get state(): number {
    return this.stateValue >>> 0;
  }

  set state(value: number) {
    this.stateValue = value >>> 0;
  }

  next(): number {
    this.stateValue = (this.stateValue + 0x6d2b79f5) >>> 0;
    let t = this.stateValue;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error("pick: lege lijst");
    const index = Math.min(items.length - 1, Math.floor(this.next() * items.length));
    return items[index]!;
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }
}

/** Stabiele 32-bits hash voor seeds uit strings/objecten. */
export function hashSeed(input: unknown): number {
  const text = typeof input === "string" ? input : JSON.stringify(input);
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
