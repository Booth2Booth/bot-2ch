import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { heatmapKind } from './heatmap';
import { pieKind } from './pie';
import { scatterKind } from './scatter';
import { stackedBarKind } from './stacked-bar';

const LABEL_40 = 'x'.repeat(40);
const LABEL_41 = 'x'.repeat(41);
const TITLE_80 = 't'.repeat(80);
const UNIT_16 = 'u'.repeat(16);

const issuesOf = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map(({ path, message }) => ({ path, message }));
};
const customIssue = (schema: z.ZodType, value: unknown) => schema.safeParse(value).error?.issues.map(({ code }) => code);
const times = <T>(count: number, make: (index: number) => T): readonly T[] => Array.from({ length: count }, (_, index) => make(index));

describe('Pie', () => {
  const slices = (count: number) => times(count, (i) => ({ label: `s${i}`, value: i + 1 }));

  it('names the largest slice and its share; the first one when two are equal', () => {
    const summary = (values: readonly number[]) => pieKind.summarize({ title: 't', slices: values.map((value, i) => ({ label: `s${i}`, value })) }, []);
    expect(summary([1, 3, 0])).toBe('Pie「t」3 切れ, 最大 s1 3 (75%)');
    expect(summary([2, 2, 2])).toBe('Pie「t」3 切れ, 最大 s0 2 (33%)');
  });

  it('refuses slices that add up to 0', () => {
    expect(issuesOf(pieKind.props, { title: 't', slices: [{ label: 'a', value: 0 }] })).toEqual([{ path: ['slices'], message: 'the values must add up to more than 0' }]);
  });

  it.each([
    ['8 slices', { title: TITLE_80, unit: UNIT_16, slices: slices(8) }, true],
    [
      'a slice of 0 beside another',
      {
        title: 't',
        slices: [
          { label: LABEL_40, value: 0 },
          { label: 'b', value: 1e15 },
        ],
      },
      true,
    ],
    ['9 slices', { title: 't', slices: slices(9) }, false],
    ['no slices', { title: 't', slices: [] }, false],
    [
      'a negative slice',
      {
        title: 't',
        slices: [
          { label: 'a', value: -1 },
          { label: 'b', value: 5 },
        ],
      },
      false,
    ],
    ['a slice over 1e15', { title: 't', slices: [{ label: 'a', value: 1.1e15 }] }, false],
    ['an infinite slice', { title: 't', slices: [{ label: 'a', value: Number.POSITIVE_INFINITY }] }, false],
    ['an empty label', { title: 't', slices: [{ label: '', value: 1 }] }, false],
    ['a label of 41 characters', { title: 't', slices: [{ label: LABEL_41, value: 1 }] }, false],
    ['an empty title', { title: '', slices: slices(1) }, false],
    ['a title of 81 characters', { title: `${TITLE_80}t`, slices: slices(1) }, false],
    ['an empty unit', { title: 't', unit: '', slices: slices(1) }, false],
    ['a unit of 17 characters', { title: 't', unit: `${UNIT_16}u`, slices: slices(1) }, false],
  ])('%s: accepted is as listed', (_name, value, accepted) => {
    expect(pieKind.props.safeParse(value).success).toBe(accepted);
  });

  it('shows a unit and three slices in its example', () => {
    expect(pieKind.example.elements['chart']?.props).toEqual({
      title: '板の割合',
      unit: '件',
      slices: [
        { label: '雑談', value: 312 },
        { label: 'ニュース', value: 140 },
        { label: '開発', value: 52 },
      ],
    });
  });
});

describe('StackedBar', () => {
  const bars = (count: number, seriesCount: number) => times(count, (i) => ({ label: `b${i}`, values: times(seriesCount, () => 1) }));
  const series = (count: number) => times(count, (i) => `s${i}`);

  it('names the bar with the largest total; the first one when two are equal', () => {
    const summary = (rows: readonly (readonly number[])[]) =>
      stackedBarKind.summarize({ title: 't', series: ['a', 'b'], bars: rows.map((values, i) => ({ label: `b${i}`, values: [...values] })) }, []);
    expect(
      summary([
        [5, 0],
        [3, 4],
      ]),
    ).toBe('StackedBar「t」2 本 / 2 系列, 最大 b1 合計 7');
    expect(
      summary([
        [3, 4],
        [4, 3],
      ]),
    ).toBe('StackedBar「t」2 本 / 2 系列, 最大 b0 合計 7');
  });

  it('writes a total without binary noise', () => {
    expect(stackedBarKind.summarize({ title: 't', series: ['a', 'b'], bars: [{ label: 'b', values: [0.1, 0.2] }] }, [])).toContain('合計 0.3');
  });

  it('refuses a bar whose values do not match the series, at its values', () => {
    const value = {
      title: 't',
      series: ['a', 'b'],
      bars: [
        { label: 'x', values: [1, 2] },
        { label: 'y', values: [1] },
      ],
    };
    expect(issuesOf(stackedBarKind.props, value)).toEqual([{ path: ['bars', 1, 'values'], message: 'has 1 values, but there are 2 series' }]);
    expect(customIssue(stackedBarKind.props, value)).toEqual(['custom']);
  });

  it.each([
    ['50 bars of 8 series', { title: TITLE_80, unit: UNIT_16, series: series(8), bars: bars(50, 8) }, true],
    ['one series and a bar of 0', { title: 't', series: [LABEL_40], bars: [{ label: LABEL_40, values: [0] }] }, true],
    ['51 bars', { title: 't', series: series(1), bars: bars(51, 1) }, false],
    ['no bars', { title: 't', series: series(1), bars: [] }, false],
    ['9 series', { title: 't', series: series(9), bars: bars(1, 9) }, false],
    ['no series', { title: 't', series: [], bars: [{ label: 'a', values: [] }] }, false],
    ['a negative value', { title: 't', series: series(1), bars: [{ label: 'a', values: [-1] }] }, false],
    ['a value over 1e15', { title: 't', series: series(1), bars: [{ label: 'a', values: [1.1e15] }] }, false],
    ['an empty series name', { title: 't', series: [''], bars: bars(1, 1) }, false],
    ['a series name of 41 characters', { title: 't', series: [LABEL_41], bars: bars(1, 1) }, false],
    ['an empty label', { title: 't', series: series(1), bars: [{ label: '', values: [1] }] }, false],
    ['a label of 41 characters', { title: 't', series: series(1), bars: [{ label: LABEL_41, values: [1] }] }, false],
    ['an empty title', { title: '', series: series(1), bars: bars(1, 1) }, false],
    ['a title of 81 characters', { title: `${TITLE_80}t`, series: series(1), bars: bars(1, 1) }, false],
    ['an empty unit', { title: 't', unit: '', series: series(1), bars: bars(1, 1) }, false],
    ['a unit of 17 characters', { title: 't', unit: `${UNIT_16}u`, series: series(1), bars: bars(1, 1) }, false],
  ])('%s: accepted is as listed', (_name, value, accepted) => {
    expect(stackedBarKind.props.safeParse(value).success).toBe(accepted);
  });

  it('shows two series in its example', () => {
    expect(stackedBarKind.example.elements['chart']?.props).toEqual({
      title: '板別の投稿',
      unit: '件',
      series: ['bot', '人間'],
      bars: [
        { label: '雑談', values: [280, 32] },
        { label: 'ニュース', values: [120, 20] },
      ],
    });
  });
});

describe('Scatter', () => {
  const points = (count: number) => times(count, (i) => ({ x: i, y: -i }));
  const series = (count: number, pointCount = 1) => times(count, (i) => ({ name: `s${i}`, points: points(pointCount) }));
  const axes = { x: { label: 'a' }, y: { label: 'b' } };

  it('counts the series and all their points and names both axes', () => {
    expect(scatterKind.summarize({ title: 't', ...axes, series: series(2, 3).map((one) => ({ ...one, points: [...one.points] })) }, [])).toBe('Scatter「t」2 系列 / 6 点, a × b');
  });

  it.each([
    ['8 series of 500 points', { title: TITLE_80, x: { label: LABEL_40, unit: UNIT_16 }, y: { label: LABEL_40, unit: UNIT_16 }, series: series(8, 500) }, true],
    ['9 series', { title: 't', ...axes, series: series(9) }, false],
    ['no series', { title: 't', ...axes, series: [] }, false],
    ['501 points', { title: 't', ...axes, series: series(1, 501) }, false],
    ['no points', { title: 't', ...axes, series: series(1, 0) }, false],
    ['a NaN x', { title: 't', ...axes, series: [{ name: 'a', points: [{ x: Number.NaN, y: 1 }] }] }, false],
    ['an infinite y', { title: 't', ...axes, series: [{ name: 'a', points: [{ x: 1, y: Number.POSITIVE_INFINITY }] }] }, false],
    ['a 40 character name', { title: 't', ...axes, series: [{ name: LABEL_40, points: points(1) }] }, true],
    ['an empty name', { title: 't', ...axes, series: [{ name: '', points: points(1) }] }, false],
    ['a name of 41 characters', { title: 't', ...axes, series: [{ name: LABEL_41, points: points(1) }] }, false],
    ['an empty axis label', { title: 't', ...axes, x: { label: '' }, series: series(1) }, false],
    ['an axis label of 41 characters', { title: 't', ...axes, y: { label: LABEL_41 }, series: series(1) }, false],
    ['an empty axis unit', { title: 't', ...axes, x: { label: 'a', unit: '' }, series: series(1) }, false],
    ['an axis unit of 17 characters', { title: 't', ...axes, x: { label: 'a', unit: `${UNIT_16}u` }, series: series(1) }, false],
    ['no axis', { title: 't', x: { label: 'a' }, series: series(1) }, false],
    ['an empty title', { title: '', ...axes, series: series(1) }, false],
    ['a title of 81 characters', { title: `${TITLE_80}t`, ...axes, series: series(1) }, false],
  ])('%s: accepted is as listed', (_name, value, accepted) => {
    expect(scatterKind.props.safeParse(value).success).toBe(accepted);
  });

  it('shows units on both axes in its example', () => {
    expect(scatterKind.example.elements['chart']?.props).toEqual({
      title: '気温と売上',
      x: { label: '気温', unit: '℃' },
      y: { label: '売上', unit: '個' },
      series: [
        {
          name: 'アイス',
          points: [
            { x: 21, y: 80 },
            { x: 27, y: 140 },
            { x: 33, y: 260 },
          ],
        },
      ],
    });
  });
});

describe('Heatmap', () => {
  const columns = (count: number) => times(count, (i) => `c${i}`);
  const rows = (count: number, columnCount: number) => times(count, (i) => ({ label: `r${i}`, values: times(columnCount, () => 1) }));

  it('gives the size and the range of the values, without the empty cells', () => {
    expect(
      heatmapKind.summarize(
        {
          title: 't',
          columns: ['a', 'b'],
          rows: [
            { label: 'r', values: [null, 5] },
            { label: 's', values: [-2, null] },
          ],
        },
        [],
      ),
    ).toBe('Heatmap「t」2 行 / 2 列, -2〜5');
  });

  it('refuses a row whose values do not match the columns, at its values', () => {
    const value = {
      title: 't',
      columns: ['a', 'b'],
      rows: [
        { label: 'x', values: [1, 2] },
        { label: 'y', values: [1, 2, 3] },
      ],
    };
    expect(issuesOf(heatmapKind.props, value)).toEqual([{ path: ['rows', 1, 'values'], message: 'has 3 values, but there are 2 columns' }]);
    expect(customIssue(heatmapKind.props, value)).toEqual(['custom']);
  });

  it('refuses a map without a single number', () => {
    const value = { title: 't', columns: ['a'], rows: [{ label: 'x', values: [null] }] };
    expect(issuesOf(heatmapKind.props, value)).toEqual([{ path: ['rows'], message: 'needs at least one number' }]);
    expect(customIssue(heatmapKind.props, value)).toEqual(['custom']);
  });

  it.each([
    ['24 rows of 31 columns', { title: TITLE_80, unit: UNIT_16, columns: columns(31), rows: rows(24, 31) }, true],
    ['labels of 40 characters', { title: 't', columns: [LABEL_40], rows: [{ label: LABEL_40, values: [1] }] }, true],
    ['32 columns', { title: 't', columns: columns(32), rows: rows(1, 32) }, false],
    ['no columns', { title: 't', columns: [], rows: [{ label: 'a', values: [] }] }, false],
    ['25 rows', { title: 't', columns: columns(1), rows: rows(25, 1) }, false],
    ['no rows', { title: 't', columns: columns(1), rows: [] }, false],
    ['a NaN cell', { title: 't', columns: columns(1), rows: [{ label: 'a', values: [Number.NaN] }] }, false],
    ['an empty column label', { title: 't', columns: [''], rows: rows(1, 1) }, false],
    ['a column label of 41 characters', { title: 't', columns: [LABEL_41], rows: rows(1, 1) }, false],
    ['an empty row label', { title: 't', columns: columns(1), rows: [{ label: '', values: [1] }] }, false],
    ['a row label of 41 characters', { title: 't', columns: columns(1), rows: [{ label: LABEL_41, values: [1] }] }, false],
    ['an empty title', { title: '', columns: columns(1), rows: rows(1, 1) }, false],
    ['a title of 81 characters', { title: `${TITLE_80}t`, columns: columns(1), rows: rows(1, 1) }, false],
    ['an empty unit', { title: 't', unit: '', columns: columns(1), rows: rows(1, 1) }, false],
    ['a unit of 17 characters', { title: 't', unit: `${UNIT_16}u`, columns: columns(1), rows: rows(1, 1) }, false],
  ])('%s: accepted is as listed', (_name, value, accepted) => {
    expect(heatmapKind.props.safeParse(value).success).toBe(accepted);
  });

  it('shows an empty cell in its example', () => {
    expect(heatmapKind.example.elements['chart']?.props).toEqual({
      title: '時間帯',
      unit: '件',
      columns: ['朝', '昼', '夜'],
      rows: [
        { label: '平日', values: [4, 12, 42] },
        { label: '休日', values: [0, null, 30] },
      ],
    });
  });
});
