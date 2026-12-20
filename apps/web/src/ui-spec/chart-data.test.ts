import { describe, expect, it } from 'vitest';
import { toLineSeries, toTimelineLanes } from './chart-data';

describe('toLineSeries', () => {
  it('reads each point time as epoch milliseconds, keeping names and values', () => {
    expect(
      toLineSeries([
        {
          name: '居間',
          points: [
            { t: '2026-12-20T00:00:00+09:00', v: 21.5 },
            { t: '2026-12-20T00:05:00Z', v: -1 },
          ],
        },
        { name: '寝室', points: [{ t: '1970-01-01T00:00:01+00:00', v: 0 }] },
      ]),
    ).toEqual([
      {
        name: '居間',
        points: [
          { t: Date.UTC(2026, 11, 19, 15, 0), v: 21.5 },
          { t: Date.UTC(2026, 11, 20, 0, 5), v: -1 },
        ],
      },
      { name: '寝室', points: [{ t: 1000, v: 0 }] },
    ]);
  });
});

describe('toTimelineLanes', () => {
  it('reads span start and end as epoch milliseconds, keeping names and labels', () => {
    expect(
      toTimelineLanes([
        {
          name: '父',
          spans: [
            { start: '2026-12-20T09:00:00+09:00', end: '2026-12-20T12:00:00+09:00', label: '仕事' },
            { start: '1970-01-01T00:00:01Z', end: '1970-01-01T00:00:02Z' },
          ],
        },
      ]),
    ).toEqual([
      {
        name: '父',
        spans: [
          { start: Date.UTC(2026, 11, 20, 0), end: Date.UTC(2026, 11, 20, 3), label: '仕事' },
          { start: 1000, end: 2000, label: undefined },
        ],
      },
    ]);
  });
});
