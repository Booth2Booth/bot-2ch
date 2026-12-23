// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { LINE_LAYOUT, lineModel, lineTable } from './scale';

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

  it('draws values whose range is wider than the largest double without NaN', () => {
    const model = lineModel({
      timeZone: 'Asia/Tokyo',
      series: [
        {
          name: 'a',
          points: [
            { t: T0, v: -1.7e308 },
            { t: T0 + HOUR, v: 1.7e308 },
          ],
        },
      ],
    });
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
    expect(model.yTicks.map((tick) => tick.label)).toEqual(['−1e+308', '0', '1e+308']);
    const [low, high] = model.lines[0]?.dots ?? [];
    expect(low?.y).toBeCloseTo(LINE_LAYOUT.height - LINE_LAYOUT.bottom);
    expect(high?.y).toBeCloseTo(LINE_LAYOUT.top);
  });

  it('keeps a range near the largest double that still fits as it is', () => {
    const model = lineModel({
      timeZone: 'Asia/Tokyo',
      series: [
        {
          name: 'a',
          points: [
            { t: T0, v: 1e308 },
            { t: T0 + HOUR, v: 1.7e308 },
          ],
        },
      ],
    });
    expect(model.yTicks.map((tick) => tick.label)).toEqual(['1e+308', '1.2e+308', '1.4e+308', '1.6e+308']);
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
    const [negative, positive] = model.lines.flatMap((line) => line.dots);
    const zero = model.yTicks.find((tick) => tick.label === '0');
    expect(negative?.y).toBeGreaterThan(zero?.y ?? Infinity);
    expect(positive?.y).toBeLessThan(zero?.y ?? -Infinity);
    expect([negative, positive].every((dot) => (dot?.y ?? -1) >= 0 && (dot?.y ?? 1e9) <= model.layout.height)).toBe(true);
  });

  it('tolerates a series with no points and draws no x axis', () => {
    const model = lineModel({ timeZone: 'Asia/Tokyo', series: [{ name: 'a', points: [] }] });
    expect(model.xTicks).toEqual([]);
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
  });
});

describe('cost', () => {
  const big = Array.from({ length: 8 }, (_, index) => ({
    name: `s${index}`,
    points: Array.from({ length: 500 }, (_, at) => ({ t: T0 + at * 60_000, v: at + index })),
  }));

  it('builds one Intl formatter for a whole 8 x 500 chart', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    lineModel({ series: big, timeZone: 'Pacific/Auckland' });
    lineTable({ series: big, timeZone: 'Pacific/Auckland' });
    const built = spy.mock.calls.length;
    spy.mockRestore();
    expect(built).toBeLessThanOrEqual(1);
  });

  it('builds 8 x 500 within a generous budget', () => {
    const started = performance.now();
    lineModel({ series: big, timeZone: 'Asia/Tokyo' });
    lineTable({ series: big, timeZone: 'Asia/Tokyo' });
    expect(performance.now() - started).toBeLessThan(500);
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

  it('lists one point per row, in series order, when the series share too few times', () => {
    const apart = ['a', 'b', 'c'].map((name, index) => ({ name, points: [{ t: T0 + index * HOUR, v: index }] }));
    expect(lineTable({ timeZone: 'Asia/Tokyo', unit: '件', series: apart })).toEqual({
      columns: ['系列', '時刻', '値 (件)'],
      rows: [
        ['a', '2026-12-20 09:00', '0'],
        ['b', '2026-12-20 10:00', '1'],
        ['c', '2026-12-20 11:00', '2'],
      ],
    });
    expect(lineTable({ timeZone: 'Asia/Tokyo', series: apart }).columns).toEqual(['系列', '時刻', '値']);
  });

  it('keeps time x series when one point per row would take as many cells', () => {
    const apart = ['a', 'b'].map((name, index) => ({ name, points: [{ t: T0 + index * HOUR, v: index }] }));
    expect(lineTable({ timeZone: 'Asia/Tokyo', series: apart }).columns).toEqual(['時刻', 'a', 'b']);
  });

  it('lists the points of a series in time order, whichever way the table is laid out', () => {
    const late = ['a', 'b', 'c'].map((name, index) => ({
      name,
      points: [
        { t: T0 + (index + 3) * HOUR, v: 1 },
        { t: T0 + index * HOUR, v: 0 },
      ],
    }));
    expect(
      lineTable({ timeZone: 'Asia/Tokyo', series: late.map((one, index) => ({ ...one, points: one.points.map(({ t, v }) => ({ t: t + index * 60_000, v })) })) }).rows.map((row) => row[2]),
    ).toEqual(['0', '1', '0', '1', '0', '1']);
  });

  it('lists every value when a series has two points at the same time', () => {
    const twice = [
      {
        name: 'a',
        points: [
          { t: T0, v: 1 },
          { t: T0, v: 2 },
        ],
      },
    ];
    expect(lineTable({ timeZone: 'Asia/Tokyo', series: twice }).rows).toEqual([
      ['a', '2026-12-20 09:00', '1'],
      ['a', '2026-12-20 09:00', '2'],
    ]);
  });

  it('draws at most three cells per point, however the times of the series fall', () => {
    const apart = Array.from({ length: 8 }, (_, index) => ({ name: `s${index}`, points: Array.from({ length: 500 }, (__, at) => ({ t: T0 + (at * 8 + index) * 60_000, v: at })) }));
    expect(lineTable({ timeZone: 'Asia/Tokyo', series: apart }).rows.flat()).toHaveLength(8 * 500 * 3);
  });

  it('omits the unit when there is none', () => {
    expect(lineTable({ timeZone: 'UTC', series: [{ name: 'a', points: [] }] }).columns).toEqual(['時刻', 'a']);
  });
});

describe('lineModel x label angle', () => {
  const H = 3_600_000;
  const days = (count: number) => ({ name: 'a', points: Array.from({ length: count }, (_, i) => ({ t: Date.UTC(2026, 11, 18) + i * 24 * H, v: i })) });
  const inside = (model: ReturnType<typeof lineModel>) =>
    model.xTicks.every((tick) => {
      const radians = (model.xLabelAngle * Math.PI) / 180;
      return tick.x - tick.label.length * 7 * Math.cos(radians) >= 0 && model.xLabelY + tick.label.length * 7 * Math.sin(radians) <= model.layout.height;
    });

  it('keeps the flat layout when labels fit (auto)', () => {
    const model = lineModel({
      timeZone: 'Asia/Tokyo',
      series: [
        {
          name: 'a',
          points: [
            { t: Date.UTC(2026, 11, 20, 0), v: 1 },
            { t: Date.UTC(2026, 11, 20, 6), v: 2 },
          ],
        },
      ],
    });
    expect(model.xLabelAngle).toBe(0);
    expect(model.layout).toEqual(LINE_LAYOUT);
  });

  it('rotates as asked, grows the bottom margin and keeps the plot height', () => {
    const model = lineModel({ timeZone: 'Asia/Tokyo', series: [days(4)], xLabelAngle: 45 });
    expect(model.xLabelAngle).toBe(45);
    expect(model.layout.bottom).toBeGreaterThan(LINE_LAYOUT.bottom);
    expect(model.layout.height - model.layout.top - model.layout.bottom).toBe(LINE_LAYOUT.height - LINE_LAYOUT.top - LINE_LAYOUT.bottom);
    expect(inside(model)).toBe(true);
  });

  it('moves the plot right when a rotated first label would leave the viewBox', () => {
    // Starts at JST midnight, so the first day tick sits on the plot's left edge.
    const atMidnight = { name: 'a', points: Array.from({ length: 4 }, (_, i) => ({ t: Date.UTC(2026, 11, 17, 15) + i * 24 * H, v: i })) };
    const model = lineModel({ timeZone: 'Asia/Tokyo', series: [atMidnight], xLabelAngle: 30 });
    expect(model.layout.left).toBeGreaterThan(LINE_LAYOUT.left);
    expect(inside(model)).toBe(true);
  });

  it('keeps 90° labels inside too', () => {
    expect(inside(lineModel({ timeZone: 'Asia/Tokyo', series: [days(7)], xLabelAngle: 90 }))).toBe(true);
  });
});
