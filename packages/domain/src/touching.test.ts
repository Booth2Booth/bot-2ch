import { describe, expect, it } from 'vitest';
import { touching } from './touching';

describe('touching', () => {
  const STRETCHES = [
    { start: 2, end: 4 },
    { start: 4, end: 5 },
    { start: 8, end: 12 },
  ];

  it('finds the stretches with a byte in the range, wherever the range lies', () => {
    for (let from = 0; from <= 14; from = from + 1) {
      for (let to = from + 1; to <= 15; to = to + 1) {
        expect([from, to, touching(STRETCHES, from, to)]).toEqual([from, to, STRETCHES.filter(({ start, end }) => start < to && end > from)]);
      }
    }
  });

  it('finds none in nothing', () => {
    expect(touching([], 0, 9)).toEqual([]);
  });
});
