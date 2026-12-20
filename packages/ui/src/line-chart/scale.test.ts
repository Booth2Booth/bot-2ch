// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { lineModel, lineTable } from './scale';

const T0 = Date.UTC(2026, 11, 20, 0, 0, 0);
const HOUR = 3_600_000;

const BROKEN = /NaN|undefined|Infinity/;

describe('lineModel', () => {
  it('draws one path per series with a dot per point', () => {
    const model = lineModel({
      timeZone: 'Asia/Tokyo',
      series: [
        {
          name: 'a',
          points: [
            { t: T0, v: 1 },
            { t: T0 + HOUR, v: 3 },
          ],
        },
        {
          name: 'b',
          points: [
            { t: T0, v: 2 },
            { t: T0 + HOUR, v: 2 },
            { t: T0 + 2 * HOUR, v: 5 },
          ],
        },
      ],
    });
    expect(model.lines.map((line) => line.dots.length)).toEqual([2, 3]);
    expect(model.lines.every((line) => line.path.startsWith('M'))).toBe(true);
  });

  it('renders a single point without NaN', () => {
    const model = lineModel({ timeZone: 'Asia/Tokyo', series: [{ name: 'a', points: [{ t: T0, v: 7 }] }] });
    expect(model.lines[0]?.dots).toHaveLength(1);
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
  });

  it('renders all-equal values without NaN', () => {
    const model = lineModel({
      timeZone: 'Asia/Tokyo',
      series: [
        {
          name: 'a',
          points: [
            { t: T0, v: 0 },
            { t: T0 + HOUR, v: 0 },
          ],
        },
      ],
    });
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
  });

  it('renders negative values inside the plot', () => {
    const model = lineModel({
      timeZone: 'Asia/Tokyo',
      series: [
        {
          name: 'a',
          points: [
            { t: T0, v: -5 },
            { t: T0 + HOUR, v: 5 },
          ],
        },
      ],
    });
    const ys = model.lines.flatMap((line) => line.dots.map((dot) => dot.y));
    expect(ys.every((y) => y >= 0 && y <= model.layout.height)).toBe(true);
  });

  it('tolerates a series with no points', () => {
    const model = lineModel({ timeZone: 'Asia/Tokyo', series: [{ name: 'a', points: [] }] });
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
  });
});

describe('lineTable', () => {
  it('lists time x series with blanks where a series has no point', () => {
    const table = lineTable({
      timeZone: 'Asia/Tokyo',
      unit: '件',
      series: [
        {
          name: 'a',
          points: [
            { t: T0, v: 1 },
            { t: T0 + HOUR, v: 3 },
          ],
        },
        { name: 'b', points: [{ t: T0 + HOUR, v: 2 }] },
      ],
    });
    expect(table).toEqual({
      columns: ['時刻', 'a (件)', 'b (件)'],
      rows: [
        ['2026-12-20 09:00', '1', '—'],
        ['2026-12-20 10:00', '3', '2'],
      ],
    });
  });

  it('omits the unit when there is none', () => {
    expect(lineTable({ timeZone: 'UTC', series: [{ name: 'a', points: [] }] }).columns).toEqual(['時刻', 'a']);
  });
});
