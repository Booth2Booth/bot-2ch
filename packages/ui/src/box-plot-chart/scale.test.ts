// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { boxPlotModel, boxPlotTable, type Box } from './scale';

const box = (values: Partial<Box> = {}): Box => ({ label: 'a', min: 0, q1: 2, median: 5, q3: 8, max: 10, ...values });
const flat = (value: number): Box => box({ min: value, q1: value, median: value, q3: value, max: value });

describe('boxPlotModel', () => {
  it('places the five numbers of each box along the row axis', () => {
    const { plot, boxes } = boxPlotModel({ boxes: [box(), box({ label: 'b', median: 6 })] });
    const at = plot.axis.at;
    expect(boxes.map(({ middle }) => middle)).toEqual([22, 50]);
    expect(boxes[0]).toEqual({ middle: 22, min: at(0), q1: at(2), median: at(5), q3: at(8), max: at(10), boxWidth: at(8) - at(2), outliers: [] });
    expect(boxes[1]?.median).toBe(at(6));
  });

  it('gives a box no negative width when q3 is a hair above q1', () => {
    const q1 = 99.18442358958166;
    const [drawn] = boxPlotModel({ boxes: [box({ min: 0, q1, median: q1, q3: 99.18442358958167, max: 100, outliers: [517.4434392272996] })] }).boxes;
    expect(drawn?.boxWidth).toBe(0);
  });

  it('reaches outliers far outside the whiskers', () => {
    const { plot, boxes } = boxPlotModel({ boxes: [box({ outliers: [-900, 900] })] });
    expect(boxes[0]?.outliers).toEqual([plot.axis.at(-900), plot.axis.at(900)]);
    for (const at of boxes[0]?.outliers ?? []) {
      expect(at).toBeGreaterThanOrEqual(92);
      expect(at).toBeLessThanOrEqual(310);
    }
  });

  it.each([
    ['equal values', [flat(5)]],
    ['the widest range', [box({ min: -1.7e308, q1: -1, median: 0, q3: 1, max: 1.7e308 })]],
    ['from zero to the largest double', [box({ min: 0, q1: 1, median: 2, q3: 3, max: 1.7e308 })]],
    ['the smallest doubles', [box({ min: 1e-310, q1: 1e-310, median: 1e-310, q3: 2e-310, max: 2e-310 })]],
    ['one huge value', [flat(1.7e308)]],
    ['Unix ms', [box({ min: 1_766_493_000_000, q1: 1_766_493_000_100, median: 1_766_493_000_200, q3: 1_766_493_000_300, max: 1_766_493_000_400 })]],
  ])('draws %s without NaN, inside the plot', (_name, input) => {
    const model = boxPlotModel({ boxes: input });
    expect(JSON.stringify(model)).not.toMatch(/NaN|null|Infinity/);
    for (const { min, q1, median, q3, max } of model.boxes) {
      for (const at of [min, q1, median, q3, max]) {
        expect(at).toBeGreaterThanOrEqual(92);
        expect(at).toBeLessThanOrEqual(310);
      }
    }
  });
});

describe('boxPlotTable', () => {
  it('lists the five numbers and the outliers, with the unit on each number column', () => {
    expect(boxPlotTable({ unit: '行', boxes: [box({ outliers: [21, 34] }), box({ label: 'b' }), box({ label: 'c', outliers: [] })] })).toEqual({
      columns: ['項目', '最小 (行)', '第1四分位 (行)', '中央値 (行)', '第3四分位 (行)', '最大 (行)', '外れ値 (行)'],
      rows: [
        ['a', '0', '2', '5', '8', '10', '21, 34'],
        ['b', '0', '2', '5', '8', '10', '—'],
        ['c', '0', '2', '5', '8', '10', '—'],
      ],
    });
  });

  it('leaves the headings bare without a unit', () => {
    expect(boxPlotTable({ boxes: [box()] }).columns).toEqual(['項目', '最小', '第1四分位', '中央値', '第3四分位', '最大', '外れ値']);
  });
});
