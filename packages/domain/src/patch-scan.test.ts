import { describe, expect, it } from 'vitest';
import { zeros } from './byte-patch';
import type { Patch } from './byte-patch';
import { scanBytes } from './byte-scan.fixture';
import { cpuTime } from './cpu-time.fixture';
import { collectPatches } from './patch-scan';
import type { PatchScan } from './patch-scan';

const FILE = new Uint8Array(100);
const MOST = 3;
const lead = Uint8Array.of(1, 2);

const scanOf = function* (steps: readonly (Patch | number)[], understood = true): PatchScan {
  for (const step of steps) yield typeof step === 'number' ? { at: step, length: 1 } : step;
  return understood;
};

const collected = (...steps: readonly (Patch | number)[]) => scanBytes(collectPatches(scanOf(steps), FILE.length, MOST), FILE);

describe('collectPatches', () => {
  it('lists the patches of a scan in the order of the file', () => {
    expect(collected(zeros(10, 12), 5, zeros(1, 3))).toEqual([zeros(1, 3), zeros(10, 12)]);
  });

  it('joins zeros to the patch before them, but not a patch with bytes of its own', () => {
    expect(collected({ start: 2, end: 6, lead }, zeros(6, 9), zeros(9, 10), { start: 10, end: 14, lead })).toEqual([
      { start: 2, end: 10, lead },
      { start: 10, end: 14, lead },
    ]);
  });

  it('leaves out an empty patch', () => {
    expect(collected(zeros(4, 4), zeros(5, 6))).toEqual([zeros(5, 6)]);
  });

  it('takes patches in any order, and answers each question with its bytes', () => {
    const asking = function* (): PatchScan {
      const answer = yield { at: 7, length: 2 };
      yield zeros(50, 51);
      yield { start: 1, end: 9, lead: answer };
      return true;
    };
    const file = Uint8Array.from({ length: 100 }, (_, index) => index);

    expect(scanBytes(collectPatches(asking(), 100, MOST), file)).toEqual([{ start: 1, end: 9, lead: Uint8Array.of(7, 8) }, zeros(50, 51)]);
  });

  it('gives up past its limit', () => {
    const apart = (count: number) => Array.from({ length: count }, (_, index) => zeros(index * 2, index * 2 + 1));

    expect(collected(...apart(3), 1, 2, 3)).toHaveLength(3);
    expect(collected(...apart(4))).toBeUndefined();
  });

  it('is undefined for a file that was not understood, or whose patches lie over each other or past its end', () => {
    expect(scanBytes(collectPatches(scanOf([zeros(1, 2)], false), FILE.length, MOST), FILE)).toBeUndefined();
    expect(collected(zeros(1, 5), zeros(4, 6))).toBeUndefined();
    expect(collected(zeros(99, 101))).toBeUndefined();
    expect(collected(zeros(9, 8))).toBeUndefined();
    expect(collected(zeros(1, 5), zeros(5, 3))).toBeUndefined();
    expect(collected(zeros(10, 7), zeros(7, 20))).toBeUndefined();
  });

  it('takes a large number of patches in a moment', () => {
    const many = Array.from({ length: 200_000 }, (_, index) => zeros(index * 2, index * 2 + 1));
    expect(cpuTime(() => scanBytes(collectPatches(scanOf(many), many.length * 2, many.length), FILE))).toBeLessThan(2000);
  });
});
