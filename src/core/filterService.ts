import { AddResult, BloomFilter, CheckResult, FilterStats } from "./bloomFilter";

export interface ServiceCheckResult extends CheckResult {
  /**
   * Demo-only ground truth: was this exact value ever add()ed? A real Bloom
   * filter deployment wouldn't keep this (it defeats the space savings) — we
   * do, so the frontend can catch the filter in a false positive live.
   */
  actuallyAdded: boolean;
  /** maybePresent && !actuallyAdded — the money shot of the demo. */
  falsePositive: boolean;
}

const LEDGER_CAP = 10_000;

/**
 * The single filter instance the service exposes, plus a side "ledger" of the
 * values actually added so the demo can verify the filter's answers. reset()
 * swaps in a fresh filter (Bloom filters can't delete individual items).
 */
export class FilterService {
  private filter: BloomFilter;
  private ledger = new Set<string>();

  constructor(m: number, k: number) {
    this.filter = new BloomFilter(m, k);
  }

  /** Usernames are case-insensitive; keep hashing consistent with that. */
  normalize(value: string): string {
    return value.trim().toLowerCase();
  }

  add(value: string): AddResult {
    const v = this.normalize(value);
    const result = this.filter.add(v);
    if (this.ledger.size < LEDGER_CAP) this.ledger.add(v);
    return result;
  }

  check(value: string): ServiceCheckResult {
    const v = this.normalize(value);
    const result = this.filter.check(v);
    const actuallyAdded = this.ledger.has(v);
    return {
      ...result,
      actuallyAdded,
      falsePositive: result.maybePresent && !actuallyAdded,
    };
  }

  reset(m: number, k: number): void {
    this.filter = new BloomFilter(m, k); // validates m/k
    this.ledger.clear();
  }

  stats(): FilterStats {
    return this.filter.stats();
  }

  /** Full snapshot for GET /v1/filter — everything the grid needs to render. */
  snapshot() {
    return {
      ...this.filter.stats(),
      bits: this.filter.toBase64(),
      setBitIndices: this.filter.setBitIndices(),
    };
  }

  items(limit = 500): { total: number; usernames: string[] } {
    return { total: this.ledger.size, usernames: [...this.ledger].slice(0, limit) };
  }
}
