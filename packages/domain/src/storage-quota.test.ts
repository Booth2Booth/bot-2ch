import { describe, expect, it } from 'vitest';
import { fitsQuota } from './storage-quota';

describe('fitsQuota (used + requested <= quota)', () => {
  it.each([
    { name: 'room left', used: 10, requested: 30, expected: true },
    { name: 'exactly full', used: 20, requested: 30, expected: true },
    { name: '1 B over', used: 21, requested: 30, expected: false },
    { name: 'nothing used, the whole quota', used: 0, requested: 50, expected: true },
    { name: 'already over, nothing asked', used: 51, requested: 0, expected: false },
  ])('$name', ({ used, requested, expected }) => {
    expect(fitsQuota(used, requested, 50)).toBe(expected);
  });
});
