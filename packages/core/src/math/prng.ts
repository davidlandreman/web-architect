/**
 * Deterministic PRNG (Mulberry32) so any (seed, program, grammar) compiles bit-for-bit identically.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 0x9e3779b9;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    if (max <= min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Bernoulli trial with probability p. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Pick a deterministic item from a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRandom.pick called with empty array');
    }
    return items[Math.floor(this.next() * items.length)];
  }

  /** Derive a deterministic child stream from a string/number salt. */
  fork(salt: string | number): SeededRandom {
    const h = typeof salt === 'number' ? salt >>> 0 : hashString(salt);
    return new SeededRandom((this.state ^ Math.imul(h, 0x85ebca6b)) >>> 0);
  }
}

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
