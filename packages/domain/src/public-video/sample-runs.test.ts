import { describe, expect, it } from 'vitest';
import { zeros } from '../byte-patch';
import { createSampleRuns, MAX_RUNS } from './sample-runs';

const runsOf = (...added: readonly (readonly [number, number])[]) => {
  const runs = createSampleRuns();
  for (const [start, end] of added) runs.add(start, end);
  return runs;
};

const gaps = (ranges: readonly (readonly [number, number])[], ...added: readonly (readonly [number, number])[]) =>
  [...runsOf(...added).gapsIn(ranges.map(([start, end]) => ({ start, end })))].map(({ start, end }) => [start, end]);

describe('sample runs', () => {
  it('leaves what no sample takes of each range', () => {
    expect(
      gaps(
        [
          [10, 20],
          [30, 40],
        ],
        [12, 14],
        [32, 34],
        [16, 18],
      ),
    ).toEqual([
      [10, 12],
      [14, 16],
      [18, 20],
      [30, 32],
      [34, 40],
    ]);
  });

  it('counts a byte once, however many samples take it', () => {
    expect(gaps([[0, 20]], [2, 10], [4, 6], [8, 12], [12, 13], [13, 20])).toEqual([[0, 2]]);
  });

  it('follows a sample over the end of a range into the next, and ignores what lies outside', () => {
    expect(
      gaps(
        [
          [10, 20],
          [25, 30],
        ],
        [0, 11],
        [18, 27],
        [50, 60],
      ),
    ).toEqual([
      [11, 18],
      [27, 30],
    ]);
    expect(gaps([[10, 20]], [0, 5], [5, 10], [20, 25])).toEqual([[10, 20]]);
    expect(
      gaps(
        [
          [10, 20],
          [21, 22],
        ],
        [0, 90],
      ),
    ).toEqual([]);
  });

  it('is the whole range without samples, and nothing for an empty range', () => {
    expect(
      gaps([
        [1, 3],
        [4, 4],
      ]),
    ).toEqual([[1, 3]]);
    expect(gaps([[1, 3]], [2, 2])).toEqual([[1, 3]]);
  });

  it('agrees with a count byte by byte', () => {
    for (let seed = 1; seed < 300; seed = seed + 1) {
      const pick = (index: number, below: number) => Math.floor(Math.abs(Math.sin(seed * 31 + index) * 10_000)) % below;
      const added = Array.from({ length: pick(0, 9) }, (_, index): readonly [number, number] => [pick(index * 2 + 1, 60), pick(index * 2 + 1, 60) + pick(index * 2 + 2, 9)]);
      const ranges = [
        [5, 25],
        [25, 31],
        [40, 55],
      ] as const;
      const expected = Array.from({ length: 70 }, (_, at) => ranges.some(([start, end]) => at >= start && at < end) && !added.some(([start, end]) => at >= start && at < end));
      const found = gaps(ranges, ...added);

      expect(Array.from({ length: 70 }, (_, at) => found.some(([start = 0, end = 0]) => at >= start && at < end))).toEqual(expected);
    }
  });

  it('takes samples that follow each other as one run, and gives up on too many runs', () => {
    const runs = createSampleRuns();
    expect(Array.from({ length: MAX_RUNS }, (_, index) => runs.add(index * 3, index * 3 + 1)).every(Boolean)).toBe(true);
    expect(runs.add(MAX_RUNS * 3 - 2, MAX_RUNS * 3)).toBe(true);
    expect(runs.add(1, 1)).toBe(true);
    expect(runs.add(0, 1)).toBe(false);
    expect([...runs.gapsIn([{ start: 0, end: 6 }])]).toEqual([zeros(1, 3), zeros(4, 6)]);
  });
});
