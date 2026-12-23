// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { markerPath } from '../_chart-svg/marker';
import { curveLegend, curveModel, curveTable, type CurveSeries } from './scale';

const numbersOf = (path: string): readonly number[] => (path.match(/-?\d+(\.\d+)?(e[+-]?\d+)?/g) ?? []).map(Number);

const verticesOf = (path: string): readonly (readonly [number, number])[] => {
  const numbers = numbersOf(path);
  return Array.from({ length: numbers.length / 2 }, (_, index) => [numbers[index * 2] ?? Number.NaN, numbers[index * 2 + 1] ?? Number.NaN] as const);
};

const plain = (count: number): CurveSeries => ({ name: 's', points: Array.from({ length: count }, (_, index) => ({ x: index, y: index % 7 })) });

const banded: CurveSeries = {
  name: 'b',
  points: [
    { x: 0, y: 5, low: -100, high: 10 },
    { x: 10, y: 6, low: 4, high: 200 },
  ],
};

describe('curveModel lines', () => {
  it('joins the points in the written order, not sorted by x', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 5 },
      { x: 5, y: 10 },
    ];
    const [drawn] = curveModel({ series: [{ name: 'pr', points }] }).series;
    const [first, second, third] = verticesOf(drawn?.line ?? '');
    expect(verticesOf(drawn?.line ?? '')).toHaveLength(3);
    expect(second?.[0]).toBeGreaterThan(third?.[0] ?? 0);
    expect(third?.[0]).toBeGreaterThan(first?.[0] ?? 0);
  });

  it('holds the value to the next point, then moves, when the line is a step', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ];
    const [drawn] = curveModel({ series: [{ name: 'km', line: 'step', points }] }).series;
    const [from, corner, to] = verticesOf(drawn?.line ?? '');
    expect(verticesOf(drawn?.line ?? '')).toHaveLength(3);
    expect(corner).toEqual([to?.[0], from?.[1]]);
    expect(to?.[1]).not.toBe(from?.[1]);
  });

  it.each([undefined, 'linear' as const])('goes straight to the next point when line is %s', (line) => {
    const [drawn] = curveModel({ series: [{ name: 'a', line, points: banded.points }] }).series;
    expect(verticesOf(drawn?.line ?? '')).toHaveLength(2);
  });
});

describe('curveModel bands', () => {
  it('keeps the whole band inside the plot', () => {
    const { series, layout, yAxis } = curveModel({ series: [banded] });
    const [drawn] = series;
    expect(drawn?.band?.kind).toBe('area');
    const ys = verticesOf(drawn?.band?.path ?? '').map(([, y]) => y);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(layout.top);
    expect(Math.max(...ys)).toBeLessThanOrEqual(layout.height - layout.bottom);
    expect(ys).toContain(Math.round(yAxis.at(200) * 1000) / 1000);
    expect(ys).toContain(Math.round(yAxis.at(-100) * 1000) / 1000);
  });

  const shaped = [
    { x: 0, y: 5, low: 0, high: 8 },
    { x: 10, y: 6, low: 2, high: 10 },
  ];

  it.each([
    ['linear', 'M60,62.4L314,26L314,171.6L60,208Z'],
    ['step', 'M60,62.4L314,62.4L314,26L314,171.6L314,208L60,208Z'],
  ] as const)('gives a %s series a band of the same shape', (line, path) => {
    const [drawn] = curveModel({ series: [{ name: 'a', line, points: shaped }] }).series;
    expect(drawn?.band).toEqual({ kind: 'area', path });
  });

  it.each([
    ['no low or high', [{ x: 0, y: 1 }]],
    [
      'low and high on only some points',
      [
        { x: 0, y: 1, low: 0, high: 2 },
        { x: 1, y: 1 },
      ],
    ],
    ['only low', [{ x: 0, y: 1, low: 0 }]],
    ['only high', [{ x: 0, y: 1, high: 2 }]],
  ])('draws no band for %s', (_name, points) => {
    const [drawn] = curveModel({ series: [{ name: 'a', points }] }).series;
    expect(drawn?.band).toBeUndefined();
  });

  it('draws the band of a single point as a vertical line from high to low', () => {
    const { series, xAxis, yAxis } = curveModel({ series: [{ name: 'a', points: [{ x: 3, y: 5, low: 1, high: 9 }] }] });
    const [drawn] = series;
    expect(drawn?.band?.kind).toBe('stem');
    const [top, bottom] = verticesOf(drawn?.band?.path ?? '');
    expect(top).toEqual([xAxis.at(3), yAxis.at(9)]);
    expect(bottom).toEqual([xAxis.at(3), yAxis.at(1)]);
    expect(drawn?.dots).toEqual([{ x: xAxis.at(3), y: yAxis.at(5) }]);
  });

  it.each(['linear', 'step'] as const)('draws the band of %s points that share one x as a vertical line from the greatest high to the least low', (line) => {
    const points = [
      { x: 1, y: 2, low: 1, high: 3 },
      { x: 1, y: 2, low: 0, high: 2 },
      { x: 1, y: 2, low: 1.5, high: 5 },
    ];
    const { series, xAxis, yAxis } = curveModel({ series: [{ name: 'a', line, points }] });
    expect(series[0]?.band?.kind).toBe('stem');
    expect(verticesOf(series[0]?.band?.path ?? '')).toEqual([
      [xAxis.at(1), yAxis.at(5)],
      [xAxis.at(1), yAxis.at(0)],
    ]);
  });
});

describe('curveModel markers', () => {
  it.each([1, 2, 12])('marks every one of %d points', (count) => {
    const [drawn] = curveModel({ series: [plain(count)] }).series;
    expect(drawn?.dots).toHaveLength(count);
  });

  it.each([13, 14, 23, 500])('marks 12 of %d points, evenly, with the first and the last', (count) => {
    const { series, xAxis } = curveModel({ series: [plain(count)] });
    const xs = series[0]?.dots.map((dot) => dot.x) ?? [];
    expect(xs).toHaveLength(12);
    expect(new Set(xs).size).toBe(12);
    expect(xs[0]).toBe(xAxis.at(0));
    expect(xs.at(-1)).toBe(xAxis.at(count - 1));
    const indices = xs.map((x) => Math.round((x - xAxis.at(0)) / (xAxis.at(1) - xAxis.at(0))));
    const gaps = indices.slice(1).map((index, position) => index - (indices[position] ?? 0));
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
  });

  it('draws the line through all 500 points of each of 8 series', () => {
    const { series } = curveModel({ series: Array.from({ length: 8 }, () => plain(500)) });
    expect(series).toHaveLength(8);
    for (const { line, dots } of series) {
      expect(verticesOf(line)).toHaveLength(500);
      expect(dots).toHaveLength(12);
    }
    expect(series.map(({ marker }) => marker)).toEqual(Array.from({ length: 8 }, (_, index) => markerPath(index)));
  });
});

describe('curveModel extremes', () => {
  it.each([
    ['one point', [{ x: 5, y: 5, low: 5, high: 5 }]],
    [
      'the widest range',
      [
        { x: -1.7e308, y: 0, low: -1.7e308, high: 1.7e308 },
        { x: 1.7e308, y: 0, low: -1.7e308, high: 1.7e308 },
      ],
    ],
    [
      'the smallest doubles',
      [
        { x: 1e-310, y: 1e-310, low: 1e-310, high: 2e-310 },
        { x: 2e-310, y: 2e-310, low: 1e-310, high: 2e-310 },
      ],
    ],
    [
      'Unix ms close to each other',
      [
        { x: 1_766_493_000_000, y: 1_766_493_000_000, low: 1_766_492_999_000, high: 1_766_493_001_000 },
        { x: 1_766_493_300_000, y: 1_766_493_000_500, low: 1_766_493_000_000, high: 1_766_493_002_000 },
      ],
    ],
  ])('draws %s without NaN, inside the plot', (_name, points) => {
    for (const line of ['linear', 'step'] as const) {
      const model = curveModel({ series: [{ name: 'a', line, points }] });
      expect(JSON.stringify(model)).not.toMatch(/NaN|null|Infinity/);
      const { left, right, top, bottom, width, height } = model.layout;
      const marks = model.series.flatMap((one) => [...one.dots.map((dot) => [dot.x, dot.y] as const), ...verticesOf(one.line), ...verticesOf(one.band?.path ?? '')]);
      for (const [x, y] of marks) {
        expect(x).toBeGreaterThanOrEqual(left);
        expect(x).toBeLessThanOrEqual(width - right);
        expect(y).toBeGreaterThanOrEqual(top);
        expect(y).toBeLessThanOrEqual(height - bottom);
      }
    }
  });

  it('labels x at every step of its own domain where the labels fit', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
    const { xAxis } = curveModel({ series: [{ name: 'a', points }] });
    expect(xAxis.ticks.map(({ label }) => label)).toEqual(['0.0', '0.2', '0.4', '0.6', '0.8', '1.0']);
  });
});

describe('curveLegend and curveTable', () => {
  const x = { label: '件数', unit: '件' };
  const y = { label: '正解率' };

  it('carries the marker of each series into the legend', () => {
    expect(curveLegend([banded, plain(1)])).toEqual([
      { name: 'b', colorIndex: 0, marker: markerPath(0) },
      { name: 's', colorIndex: 1, marker: markerPath(1) },
    ]);
  });

  it('lists every point, without bounds columns when no series has a band', () => {
    expect(curveTable({ series: [plain(2)], x, y })).toEqual({
      columns: ['系列', '件数 (件)', '正解率'],
      rows: [
        ['s', '0', '0'],
        ['s', '1', '1'],
      ],
    });
  });

  it('gives no bounds for a series whose points do not all have them, as it draws no band', () => {
    const partial = {
      name: 'p',
      points: [
        { x: 0, y: 1, low: 0, high: 2 },
        { x: 1, y: 1 },
      ],
    };
    expect(curveTable({ series: [partial, plain(1)], x, y }).columns).toHaveLength(3);
    expect(curveTable({ series: [banded, partial], x, y }).rows.slice(2)).toEqual([
      ['p', '0', '1', '—', '—'],
      ['p', '1', '1', '—', '—'],
    ]);
  });

  it('adds the bounds, and marks a series without a band, when some series has one', () => {
    expect(curveTable({ series: [banded, plain(1)], x, y })).toEqual({
      columns: ['系列', '件数 (件)', '正解率', '下限', '上限'],
      rows: [
        ['b', '0', '5', '-100', '10'],
        ['b', '10', '6', '4', '200'],
        ['s', '0', '0', '—', '—'],
      ],
    });
  });
});

describe('curveModel with long y labels', () => {
  const model = curveModel({
    series: [
      {
        name: 'a',
        points: [
          { x: 0, y: -10_100_000, low: -10_100_000, high: -10_000_000 },
          { x: 100, y: -10_000_000, low: -10_100_000, high: -10_000_000 },
        ],
      },
    ],
  });

  it('starts the x axis, the line, the band and the markers at the wider margin', () => {
    const { left } = model.layout;
    expect(left).toBeCloseTo(65.97, 1);
    expect(model.xAxis.ticks[0]?.at).toBe(left);
    expect(model.series[0]?.dots[0]?.x).toBe(left);
    for (const path of [model.series[0]?.line, model.series[0]?.band?.path]) expect(path?.startsWith(`M${left.toFixed(2)}`)).toBe(true);
  });
});

describe('curveModel with a long last x label', () => {
  const {
    layout,
    xAxis,
    series: drawn,
  } = curveModel({
    series: [
      {
        name: 'a',
        points: [
          { x: 0, y: 0, low: 0, high: 1 },
          { x: 400_000, y: 1, low: 0, high: 1 },
        ],
      },
    ],
  });

  it('ends the line, the band and the markers at the wider right margin', () => {
    const end = 340 - layout.right;
    expect(layout.right).toBeCloseTo(28.835, 3);
    expect(xAxis.ticks.at(-1)?.at).toBeCloseTo(end, 6);
    expect(drawn[0]?.dots[1]?.x).toBeCloseTo(end, 6);
    for (const path of [drawn[0]?.line, drawn[0]?.band?.path]) expect(path).toContain(`L${end.toFixed(3)},`);
  });
});
