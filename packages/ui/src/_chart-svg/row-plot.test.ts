// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { rowPlot } from './row-plot';

const labels = ['a', 'b', 'c'];

describe('rowPlot', () => {
  it('stacks rows of 28 units between a top of 8 and a bottom of 44', () => {
    const { layout, rows } = rowPlot({ labels, values: [0, 10] });
    expect(layout).toEqual({ width: 340, height: 136, labelX: 86, top: 8, baseline: 92 });
    expect(rows.map(({ middle }) => middle)).toEqual([22, 50, 78]);
  });

  it('keeps a label that fits, and cuts a long one while keeping it whole in fullLabel', () => {
    const long = 'とても長い項目の名前です'.repeat(3);
    const { rows } = rowPlot({ labels: ['短い名前', long], values: [1] });
    expect(rows.map(({ label, fullLabel }) => ({ label, fullLabel }))).toEqual([
      { label: '短い名前', fullLabel: '短い名前' },
      { label: 'とても長い項…', fullLabel: long },
    ]);
  });

  it('puts the value axis between the labels and the right edge', () => {
    const { axis } = rowPlot({ labels, values: [0, 10] });
    expect(axis.at(0)).toBe(92);
    expect(axis.at(10)).toBe(310);
    expect(axis.base).toBeUndefined();
  });

  it.each([
    [
      [-80_000, 0],
      ['−80,000', '−40,000', '0'],
    ],
    [
      [-20_000, 20_000],
      ['−20,000', '0', '20,000'],
    ],
    [
      [-30_000, 30_000],
      ['−40,000', '0', '40,000'],
    ],
    [
      [0, 4],
      ['0', '1', '2', '3', '4'],
    ],
    [
      [0, 400],
      ['0', '100', '200', '300', '400'],
    ],
    [
      [0, 1],
      ['0.0', '0.2', '0.4', '0.6', '0.8', '1.0'],
    ],
    // these all but touch in the app font, whose digits are wider than 6.6 a cell
    [
      [400_000, 800_000],
      ['400,000', '600,000', '800,000'],
    ],
    [
      [0, 400_000],
      ['0', '200,000', '400,000'],
    ],
  ])('keeps the ticks of %j whose labels stay apart', (values, kept) => {
    expect(rowPlot({ labels, values }).axis.ticks.map(({ label }) => label)).toEqual(kept);
  });

  it.each([
    ['one value', [5]],
    ['equal values', [5, 5, 5]],
    ['the widest range', [-1.7e308, 1.7e308]],
    ['the smallest doubles', [1e-310, 2e-310]],
    ['one huge value', [1.7e308]],
    ['Unix ms', [1_766_493_000_000, 1_766_493_300_000]],
  ])('draws %s without NaN, with the values and ticks inside the plot', (_name, values) => {
    const model = rowPlot({ labels, values });
    expect(JSON.stringify(model)).not.toMatch(/NaN|null|Infinity/);
    expect(model.axis.ticks.length).toBeGreaterThan(0);
    for (const at of [...model.axis.ticks.map((tick) => tick.at), ...values.map(model.axis.at)]) {
      expect(at).toBeGreaterThanOrEqual(92);
      expect(at).toBeLessThanOrEqual(310);
    }
  });
});
