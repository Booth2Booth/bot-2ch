// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { markerPath, scatterLegend, scatterModel, scatterTable } from './scale';

const series = [
  {
    name: 's',
    points: [
      { x: 21, y: 80 },
      { x: 33, y: 260 },
    ],
  },
  { name: 't', points: [{ x: 25, y: 100 }] },
];

describe('markerPath', () => {
  it('has a different shape for each of the eight series, then starts again', () => {
    expect(new Set(Array.from({ length: 8 }, (_, i) => markerPath(i))).size).toBe(8);
    expect(markerPath(8)).toBe(markerPath(0));
  });

  it('draws every shape inside a 12 unit box', () => {
    for (const index of Array.from({ length: 8 }, (_, i) => i)) {
      for (const coordinate of markerPath(index).match(/-?\d+(\.\d+)?/g) ?? []) expect(Math.abs(Number(coordinate))).toBeLessThanOrEqual(7.5);
    }
  });
});

describe('scatterModel', () => {
  it('places larger x to the right and larger y higher, inside the plot', () => {
    const { series: drawn, layout } = scatterModel({ series });
    const [low, high] = drawn[0]?.dots ?? [];
    expect(high?.x).toBeGreaterThan(low?.x ?? 0);
    expect(high?.y).toBeLessThan(low?.y ?? 0);
    for (const { x, y } of drawn.flatMap(({ dots }) => dots)) {
      expect(x).toBeGreaterThanOrEqual(layout.left);
      expect(x).toBeLessThanOrEqual(layout.width - layout.right);
      expect(y).toBeGreaterThanOrEqual(layout.top);
      expect(y).toBeLessThanOrEqual(layout.height - layout.bottom);
    }
  });

  it.each([
    ['one point', [{ x: 5, y: 5 }]],
    [
      'the widest range',
      [
        { x: -1.7e308, y: -1.7e308 },
        { x: 1.7e308, y: 1.7e308 },
      ],
    ],
  ])('draws %s without NaN', (_name, points) => {
    const model = scatterModel({ series: [{ name: 'a', points }] });
    expect(JSON.stringify(model)).not.toMatch(/NaN|null|Infinity/);
    expect(model.xTicks.length).toBeGreaterThan(1);
  });

  it('keeps the tick labels to 7 characters', () => {
    const model = scatterModel({
      series: [
        {
          name: 'a',
          points: [
            { x: 0, y: 0 },
            { x: 123_456_789, y: 5e12 },
          ],
        },
      ],
    });
    for (const { label } of [...model.xTicks, ...model.yTicks]) expect(label.length).toBeLessThanOrEqual(7);
  });

  it('gives ticks of a narrow range different labels', () => {
    const labels = scatterModel({
      series: [
        {
          name: 'a',
          points: [
            { x: 0, y: 0.001 },
            { x: 1, y: 0.002 },
          ],
        },
      ],
    }).yTicks.map(({ label }) => label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe('scatterLegend and scatterTable', () => {
  it('carries the marker of each series into the legend', () => {
    expect(scatterLegend(series)).toEqual([
      { name: 's', colorIndex: 0, marker: markerPath(0) },
      { name: 't', colorIndex: 1, marker: markerPath(1) },
    ]);
  });

  it('lists every point with its series', () => {
    expect(scatterTable({ series, x: { label: '気温', unit: '℃' }, y: { label: '売上' } })).toEqual({
      columns: ['系列', '気温 (℃)', '売上'],
      rows: [
        ['s', '21', '80'],
        ['s', '33', '260'],
        ['t', '25', '100'],
      ],
    });
  });
});
