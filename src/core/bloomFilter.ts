import { probeIndices } from "./hashing";

/** What add() did to the filter. */
export interface AddResult {
  /** The k probed positions for this value. */
  indices: number[];
  /** Subset of `indices` that flipped 0 -> 1 on this add. */
  newlySet: number[];
  /** True when every probed bit was already 1 (value may have been added before). */
  alreadyMaybePresent: boolean;
}

/** What check() saw. */
export interface CheckResult {
  /** True when every probed bit is 1: "possibly present". */
  maybePresent: boolean;
  /** The k probed positions for this value. */
  indices: number[];
  /** Bit value at each probed position, same order as `indices`. */
  bitValues: boolean[];
}

export interface FilterStats {
  m: number;
  k: number;
  /** Number of add() calls (not distinct values — the filter can't know that). */
  itemCount: number;
  setBitCount: number;
  /** Fraction of bits set, 0..1. */
  fillRatio: number;
  /** Estimated probability a never-added value still reads "maybe present". */
  estimatedFpr: number;
}

/**
 * A plain Bloom filter over `m` bits with `k` probes per value.
 *
 * Guarantees: no false negatives — if a value was added, check() always says
 * "maybe present". False positives happen at a rate that grows with fill:
 * roughly (setBits / m)^k. Values can never be removed (clearing a bit could
 * erase other values that share it); to forget everything, build a new filter.
 */
export class BloomFilter {
  readonly m: number;
  readonly k: number;
  private readonly bits: Uint8Array;
  private itemCount = 0;
  private setBitCount = 0;

  constructor(m: number, k: number) {
    if (!Number.isInteger(m) || m < 8) {
      throw new Error("bloom: `m` (bits) must be an integer >= 8");
    }
    if (!Number.isInteger(k) || k < 1 || k > 32) {
      throw new Error("bloom: `k` (hashes) must be an integer in 1..32");
    }
    this.m = m;
    this.k = k;
    this.bits = new Uint8Array(Math.ceil(m / 8));
  }

  private getBit(i: number): boolean {
    return (this.bits[i >> 3] & (1 << (i & 7))) !== 0;
  }

  private setBit(i: number): void {
    this.bits[i >> 3] |= 1 << (i & 7);
  }

  add(value: string): AddResult {
    const indices = probeIndices(value, this.m, this.k);
    const newlySet: number[] = [];
    for (const i of indices) {
      if (!this.getBit(i)) {
        this.setBit(i);
        this.setBitCount++;
        newlySet.push(i);
      }
    }
    this.itemCount++;
    return { indices, newlySet, alreadyMaybePresent: newlySet.length === 0 };
  }

  check(value: string): CheckResult {
    const indices = probeIndices(value, this.m, this.k);
    const bitValues = indices.map((i) => this.getBit(i));
    return { maybePresent: bitValues.every(Boolean), indices, bitValues };
  }

  stats(): FilterStats {
    const fillRatio = this.setBitCount / this.m;
    return {
      m: this.m,
      k: this.k,
      itemCount: this.itemCount,
      setBitCount: this.setBitCount,
      fillRatio,
      estimatedFpr: Math.pow(fillRatio, this.k),
    };
  }

  /** All bit positions currently set. Fine for demo-sized filters. */
  setBitIndices(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.m; i++) if (this.getBit(i)) out.push(i);
    return out;
  }

  /** The raw bit array, base64-encoded (bit i = byte i>>3, mask 1<<(i&7)). */
  toBase64(): string {
    return Buffer.from(this.bits).toString("base64");
  }
}

/**
 * Textbook optimal sizing for an expected `n` items at target false-positive
 * rate `p`:  m = -n·ln(p) / ln(2)²   and   k = (m/n)·ln(2).
 */
export function optimalParams(n: number, p: number): { m: number; k: number } {
  if (!(n > 0)) throw new Error("bloom: `expectedItems` must be > 0");
  if (!(p > 0 && p < 1)) throw new Error("bloom: `targetFpr` must be in (0, 1)");
  const m = Math.ceil((-n * Math.log(p)) / (Math.LN2 * Math.LN2));
  const k = Math.max(1, Math.round((m / n) * Math.LN2));
  return { m, k: Math.min(k, 32) };
}
