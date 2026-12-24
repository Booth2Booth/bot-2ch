import { describe, expect, it } from 'vitest';
import { limited } from './byte-scan';
import type { Scan } from './byte-scan';
import { scanBytes } from './byte-scan.fixture';

const sumOf = function* (count: number): Scan<number> {
  let sum = 0;
  for (let at = 0; at < count; at = at + 1) sum = sum + ((yield { at, length: 1 })[0] ?? 0);
  return sum;
};

describe('limited', () => {
  it('passes the questions and answers through', () => {
    expect(scanBytes(limited(sumOf(3), 3), Uint8Array.from([1, 2, 4, 8]))).toBe(7);
  });

  it('gives up on a scan that asks once more', () => {
    expect(scanBytes(limited(sumOf(4), 3), Uint8Array.from([1, 2, 4, 8]))).toBeUndefined();
  });
});
