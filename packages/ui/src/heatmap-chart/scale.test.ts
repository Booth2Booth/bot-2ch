// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { heatmapModel, heatmapTable } from './scale';

const rowsOf = (...values: readonly (readonly (number | null)[])[]) => values.map((row, i) => ({ label: `r${i}`, values: row }));
const names = (count: number) => Array.from({ length: count }, (_, i) => String(i));

describe('heatmapModel', () => {
  it('shades from level 1 at the lowest value to level 5 at the highest', () => {
    const { cells } = heatmapModel({ columns: names(5), rows: rowsOf([0, 25, 50, 75, 100]) });
    expect(cells.map(({ level }) => level)).toEqual([1, 2, 3, 4, 5]);
  });

  it('shades equal values in the middle and leaves an empty cell without a level', () => {
    const { cells } = heatmapModel({ columns: names(3), rows: rowsOf([7, null, 7]) });
    expect(cells.map(({ level }) => level)).toEqual([3, undefined, 3]);
  });

  it('writes the values when every one fits its cell, and none otherwise', () => {
    expect(heatmapModel({ columns: names(3), rows: rowsOf([4, null, 42]) }).cells.map(({ valueLabel }) => valueLabel)).toEqual(['4', '—', '42']);
    expect(heatmapModel({ columns: names(24), rows: rowsOf(Array.from({ length: 24 }, () => 1000)) }).cells.every(({ valueLabel }) => valueLabel === undefined)).toBe(true);
  });

  it('names a cell in full for its tooltip', () => {
    expect(heatmapModel({ columns: ['朝'], unit: '件', rows: rowsOf([4]) }).cells[0]?.name).toBe('r0 / 朝: 4件');
    expect(heatmapModel({ columns: ['朝', '昼'], unit: '件', rows: rowsOf([4, null]) }).cells[1]?.name).toBe('r0 / 昼: —');
  });

  it('labels every column with room, and only some of many', () => {
    const shown = (count: number) => heatmapModel({ columns: names(count), rows: rowsOf(Array.from({ length: count }, () => 1)) }).columnLabels.map(({ label }) => label);
    expect(shown(7)).toEqual(names(7));
    const hours = shown(24);
    expect(hours[0]).toBe('0');
    expect(hours.length).toBeLessThan(24);
    expect(hours.length).toBeGreaterThan(5);
  });

  it('keeps the cells inside the viewBox at the largest size and never draws NaN', () => {
    const model = heatmapModel({ columns: names(31), rows: Array.from({ length: 24 }, () => ({ label: 'r', values: Array.from({ length: 31 }, (_, i) => i) })) });
    expect(Math.max(...model.cells.map(({ x }) => x + model.cellWidth))).toBeLessThanOrEqual(model.layout.width);
    const wide = heatmapModel({ columns: names(2), rows: rowsOf([-1.7e308, 1.7e308]) });
    expect(wide.cells.map(({ level }) => level)).toEqual([1, 5]);
    expect(JSON.stringify([model, wide])).not.toMatch(/NaN|Infinity/);
  });

  it('gives the ends of the scale with the unit', () => {
    expect(heatmapModel({ columns: names(2), unit: '件', rows: rowsOf([4, 42]) }).scale).toMatchObject({ low: '4件', high: '42件' });
  });
});

describe('heatmapTable', () => {
  it('has the columns of the map and a dash for no data', () => {
    expect(heatmapTable({ columns: ['朝', '昼'], unit: '件', rows: rowsOf([4, null]) })).toEqual({ columns: ['項目 (件)', '朝', '昼'], rows: [['r0', '4', '—']] });
    expect(heatmapTable({ columns: ['朝'], rows: rowsOf([4]) }).columns).toEqual(['項目', '朝']);
  });
});

it('writes small values apart from each other and from 0, in the cells and on the scale', () => {
  const { cells, scale } = heatmapModel({ columns: ['a', 'b', 'c'], rows: [{ label: 'r', values: [0.001, 0.002, 0.004] }] });
  expect(cells.map(({ valueLabel }) => valueLabel)).toEqual(['0.001', '0.002', '0.004']);
  expect([scale.low, scale.high]).toEqual(['0.001', '0.004']);
});
