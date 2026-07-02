import assert from "node:assert/strict";
import { test } from "node:test";
import { BloomFilter, optimalParams } from "./bloomFilter";
import { probeIndices } from "./hashing";
import { FilterService } from "./filterService";

test("probe indices are deterministic and within range", () => {
  const a = probeIndices("slayde", 512, 4);
  const b = probeIndices("slayde", 512, 4);
  assert.deepEqual(a, b);
  assert.equal(a.length, 4);
  for (const i of a) assert.ok(i >= 0 && i < 512);
});

test("different values probe different positions (overwhelmingly)", () => {
  const a = probeIndices("alice", 4096, 4).join(",");
  const b = probeIndices("bob", 4096, 4).join(",");
  assert.notEqual(a, b);
});

test("no false negatives: everything added is found", () => {
  const f = new BloomFilter(512, 4);
  const names = Array.from({ length: 100 }, (_, i) => `user-${i}`);
  for (const n of names) f.add(n);
  for (const n of names) {
    assert.equal(f.check(n).maybePresent, true, `lost ${n}`);
  }
});

test("empty filter reports everything definitely absent", () => {
  const f = new BloomFilter(512, 4);
  const r = f.check("anyone");
  assert.equal(r.maybePresent, false);
  assert.ok(r.bitValues.some((b) => !b));
});

test("add reports which bits flipped; re-add flips none", () => {
  const f = new BloomFilter(512, 4);
  const first = f.add("carol");
  assert.ok(first.newlySet.length > 0);
  assert.equal(first.alreadyMaybePresent, false);
  const again = f.add("carol");
  assert.equal(again.newlySet.length, 0);
  assert.equal(again.alreadyMaybePresent, true);
});

test("stats track items, set bits, fill and estimated fpr", () => {
  const f = new BloomFilter(256, 3);
  assert.equal(f.stats().setBitCount, 0);
  f.add("dave");
  const s = f.stats();
  assert.equal(s.itemCount, 1);
  assert.ok(s.setBitCount >= 1 && s.setBitCount <= 3);
  assert.ok(Math.abs(s.fillRatio - s.setBitCount / 256) < 1e-12);
  assert.ok(Math.abs(s.estimatedFpr - Math.pow(s.fillRatio, 3)) < 1e-12);
});

test("false positive rate lands near the estimate on a loaded filter", () => {
  const f = new BloomFilter(1024, 4);
  for (let i = 0; i < 150; i++) f.add(`member-${i}`);
  const est = f.stats().estimatedFpr;

  let falsePositives = 0;
  const trials = 3000;
  for (let i = 0; i < trials; i++) {
    if (f.check(`stranger-${i}`).maybePresent) falsePositives++;
  }
  const observed = falsePositives / trials;
  // Loose sanity band — we're checking the math is wired up, not proving theory.
  assert.ok(observed < est * 3 + 0.02, `observed ${observed} vs est ${est}`);
});

test("base64 bitmap and set-bit indices agree", () => {
  const f = new BloomFilter(64, 3);
  f.add("erin");
  const bytes = Buffer.from(f.toBase64(), "base64");
  const fromBytes: number[] = [];
  for (let i = 0; i < 64; i++) {
    if (bytes[i >> 3] & (1 << (i & 7))) fromBytes.push(i);
  }
  assert.deepEqual(fromBytes, f.setBitIndices());
});

test("optimalParams matches textbook values", () => {
  // n=100, p=1%: m ≈ 958.5 -> 959, k ≈ 6.64 -> 7
  const { m, k } = optimalParams(100, 0.01);
  assert.equal(m, 959);
  assert.equal(k, 7);
  assert.throws(() => optimalParams(0, 0.01));
  assert.throws(() => optimalParams(100, 1));
});

test("filter geometry is validated", () => {
  assert.throws(() => new BloomFilter(4, 3));
  assert.throws(() => new BloomFilter(512, 0));
  assert.throws(() => new BloomFilter(512.5, 3));
});

test("service normalizes usernames and flags false positives", () => {
  const svc = new FilterService(512, 4);
  svc.add("  Slayde ");
  assert.equal(svc.check("slayde").maybePresent, true);
  assert.equal(svc.check("SLAYDE").actuallyAdded, true);
  assert.equal(svc.check("SLAYDE").falsePositive, false);

  // Force a false positive: tiny filter, lots of members.
  const tiny = new FilterService(8, 2);
  for (let i = 0; i < 20; i++) tiny.add(`u${i}`);
  const fp = tiny.check("never-added-name");
  assert.equal(fp.actuallyAdded, false);
  assert.equal(fp.maybePresent, true); // 8 bits after 20 adds: saturated
  assert.equal(fp.falsePositive, true);
});

test("service reset swaps in a fresh filter and clears the ledger", () => {
  const svc = new FilterService(512, 4);
  svc.add("frank");
  svc.reset(256, 3);
  const s = svc.stats();
  assert.equal(s.m, 256);
  assert.equal(s.k, 3);
  assert.equal(s.itemCount, 0);
  assert.equal(svc.check("frank").actuallyAdded, false);
  assert.equal(svc.items().total, 0);
});
