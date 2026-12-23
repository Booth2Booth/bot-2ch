// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { stackedBarModel, stackedBarTable } from './scale';

const bars = [
  { label: 'a', values: [280, 32] },
  { label: 'b', values: [100, 0] },
];

describe('stackedBarModel', () => {
  it('puts the segments end to end from the start of the bar', () => {
    const [first] = stackedBarModel({ bars }).bars;
    const [bot, human] = first?.segments ?? [];
    expect(bot?.x).toBe(stackedBarModel({ bars }).startX);
    expect(human?.x).toBeCloseTo((bot?.x ?? 0) + (bot?.width ?? 0));
    expect((bot?.width ?? 0) / (human?.width ?? 1)).toBeCloseTo(280 / 32);
  });

  it('leaves out an empty segment and keeps the series of the others', () => {
    const drawn = stackedBarModel({ bars: [{ label: 'a', values: [0, 5, 0, 2] }] }).bars[0]?.segments;
    expect(drawn?.map(({ seriesIndex }) => seriesIndex)).toEqual([1, 3]);
  });

  it('writes a value only in a segment wide enough for it', () => {
    const [first] = stackedBarModel({ bars: [{ label: 'a', values: [1000, 1] }] }).bars;
    expect(first?.segments.map(({ valueLabel }) => valueLabel)).toEqual(['1,000', undefined]);
  });

  it('writes the total after the bar without binary noise', () => {
    expect(stackedBarModel({ bars: [{ label: 'a', values: [0.1, 0.2] }] }).bars[0]?.totalLabel).toBe('0.3');
  });

  it('draws bars of zeros and huge totals without NaN', () => {
    expect(JSON.stringify(stackedBarModel({ bars: [{ label: 'a', values: [0, 0] }] }))).not.toMatch(/NaN|null/);
    const huge = stackedBarModel({ bars: [{ label: 'a', values: Array.from({ length: 8 }, () => 1e15) }] });
    expect(JSON.stringify(huge)).not.toMatch(/NaN|null/);
    expect(huge.bars[0]?.endX).toBeLessThanOrEqual(huge.layout.width - 56);
  });
});

describe('stackedBarTable', () => {
  it('has a column per series and the total', () => {
    expect(stackedBarTable({ series: ['bot', '人間'], bars, unit: '件' })).toEqual({
      columns: ['項目', 'bot (件)', '人間 (件)', '合計 (件)'],
      rows: [
        ['a', '280', '32', '312'],
        ['b', '100', '0', '100'],
      ],
    });
  });
});

it('writes small values and totals apart from 0', () => {
  const { bars } = stackedBarModel({ bars: [{ label: 'a', values: [0.001, 0.002] }] });
  expect(bars[0]?.totalLabel).toBe('0.003');
  expect(bars[0]?.segments.map(({ valueLabel }) => valueLabel)).toEqual(['0.001', '0.002']);
});
