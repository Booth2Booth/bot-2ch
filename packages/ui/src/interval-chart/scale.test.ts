// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { intervalLegend, intervalModel, intervalTable } from './scale';

const row = { label: 'a', value: 2, low: 1, high: 4 };

describe('intervalModel', () => {
  it('places low, value and high of each row along the row axis', () => {
    const { plot, rows, reference } = intervalModel({ rows: [row, { ...row, label: 'b', value: 3 }] });
    const at = plot.axis.at;
    expect(rows).toEqual([
      { middle: 22, low: at(1), value: at(2), high: at(4) },
      { middle: 50, low: at(1), value: at(3), high: at(4) },
    ]);
    expect(reference).toBeUndefined();
  });

  it.each([-500, 0, 500])('keeps a reference of %d, far from every row, inside the plot', (value) => {
    const { plot, reference } = intervalModel({ rows: [row], reference: value });
    expect(reference).toBe(plot.axis.at(value));
    expect(reference).toBeGreaterThanOrEqual(92);
    expect(reference).toBeLessThanOrEqual(310);
  });

  it.each([
    ['equal values', { value: 5, low: 5, high: 5 }],
    ['the widest range', { value: 0, low: -1.7e308, high: 1.7e308 }],
    ['from zero to the largest double', { value: 1, low: 0, high: 1.7e308 }],
    ['the smallest doubles', { value: 1e-310, low: 1e-310, high: 2e-310 }],
    ['Unix ms', { value: 1_766_493_000_100, low: 1_766_493_000_000, high: 1_766_493_300_000 }],
  ])('draws %s without NaN, inside the plot', (_name, values) => {
    const model = intervalModel({ rows: [{ label: 'a', ...values }] });
    expect(JSON.stringify(model)).not.toMatch(/NaN|null|Infinity/);
    for (const at of [model.rows[0]?.low, model.rows[0]?.value, model.rows[0]?.high]) {
      expect(at).toBeGreaterThanOrEqual(92);
      expect(at).toBeLessThanOrEqual(310);
    }
  });
});

describe('intervalTable', () => {
  it('lists value, low and high with the unit on each number column', () => {
    expect(intervalTable({ unit: '秒', rows: [row] })).toEqual({ columns: ['項目', '値 (秒)', '下限 (秒)', '上限 (秒)'], rows: [['a', '2', '1', '4']] });
    expect(intervalTable({ rows: [row] }).columns).toEqual(['項目', '値', '下限', '上限']);
  });
});

describe('intervalLegend', () => {
  it('is empty without a reference', () => {
    expect(intervalLegend(undefined)).toEqual([]);
  });

  it('writes the reference out, with a dashed line for its mark', () => {
    const [entry, ...rest] = intervalLegend(0);
    expect(rest).toEqual([]);
    expect(entry?.name).toBe('基準 0');
    expect(entry?.colorIndex).toBe(7);
    expect(entry?.marker?.match(/M/g)?.length).toBe(3);
  });
});
