import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { boxPlotKind } from './box-plot';
import { curveKind } from './curve';
import { intervalKind } from './interval';

const LABEL_40 = 'x'.repeat(40);
const LABEL_41 = 'x'.repeat(41);
const TITLE_80 = 't'.repeat(80);
const UNIT_16 = 'u'.repeat(16);

const issuesOf = (schema: z.ZodType, value: unknown) => schema.safeParse(value).error?.issues.map(({ path, message, code }) => ({ path, message, code })) ?? [];
const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));
const custom = (path: readonly (string | number)[], message: string) => ({ path, message, code: 'custom' });

describe('Curve', () => {
  const axes = { x: { label: 'a' }, y: { label: 'b' } };
  const points = (count: number) => times(count, (i) => ({ x: i, y: -i }));
  const series = (count: number, pointCount = 1) => times(count, (i) => ({ name: `s${i}`, points: points(pointCount) }));
  const one = (over: object) => ({ title: 't', ...axes, series: [{ name: 'a', points: points(1), ...over }] });
  const value = (list: readonly object[]) => ({ title: 't', ...axes, series: list });
  const good = { x: 0, y: 1, low: 0, high: 2 };

  it.each([
    ['8 series of 500 points', { title: TITLE_80, x: { label: LABEL_40, unit: UNIT_16 }, y: { label: LABEL_40, unit: UNIT_16 }, series: series(8, 500) }, true],
    ['9 series', value(series(9)), false],
    ['no series', value([]), false],
    ['501 points', value(series(1, 501)), false],
    ['no points', value(series(1, 0)), false],
    ['a NaN x', one({ points: [{ x: Number.NaN, y: 1 }] }), false],
    ['an infinite y', one({ points: [{ x: 1, y: Number.POSITIVE_INFINITY }] }), false],
    ['an infinite low', one({ points: [{ x: 1, y: 1, low: Number.NEGATIVE_INFINITY, high: 1 }] }), false],
    ['an infinite high', one({ points: [{ x: 1, y: 1, low: 1, high: Number.POSITIVE_INFINITY }] }), false],
    ['a linear line', one({ line: 'linear' }), true],
    ['a step line', one({ line: 'step' }), true],
    ['another line', one({ line: 'curve' }), false],
    ['a 40 character name', one({ name: LABEL_40 }), true],
    ['an empty name', one({ name: '' }), false],
    ['a name of 41 characters', one({ name: LABEL_41 }), false],
    ['an empty axis label', { ...one({}), x: { label: '' } }, false],
    ['an axis label of 41 characters', { ...one({}), y: { label: LABEL_41 } }, false],
    ['an empty axis unit', { ...one({}), x: { label: 'a', unit: '' } }, false],
    ['an axis unit of 17 characters', { ...one({}), x: { label: 'a', unit: `${UNIT_16}u` } }, false],
    ['no y axis', { ...one({}), y: undefined }, false],
    ['an empty title', { ...one({}), title: '' }, false],
    ['a title of 81 characters', { ...one({}), title: `${TITLE_80}t` }, false],
  ])('%s: accepted is as listed', (_name, input, accepted) => {
    expect(accepts(curveKind.props, input)).toBe(accepted);
  });

  it('keeps the points in the given order and leaves line unset', () => {
    const input = one({
      points: [
        { x: 3, y: 1 },
        { x: 1, y: 2 },
      ],
    });
    expect(curveKind.props.parse(input)).toEqual(input);
  });

  it('takes a band on one series and none on another', () => {
    expect(accepts(curveKind.props, value([...series(1, 2), { name: 'b', points: [good, good] }]))).toBe(true);
  });

  it.each([
    ['only low on every point', [{ x: 0, y: 1, low: 0 }]],
    ['only high on every point', [{ x: 0, y: 1, high: 2 }]],
    ['no band on the second point', [good, { x: 1, y: 1 }]],
    ['no band on the first point', [{ x: 1, y: 1 }, good]],
    ['only low on the second point', [good, { x: 1, y: 1, low: 0 }]],
  ])('refuses %s, at the points of that series', (_name, list) => {
    expect(issuesOf(curveKind.props, value([...series(1), { name: 'b', points: list }]))).toEqual([custom(['series', 1, 'points'], 'give low and high on every point of a series, or on none')]);
  });

  it.each([
    ['low equal to y', { x: 0, y: 1, low: 1, high: 2 }, true],
    ['high equal to y', { x: 0, y: 1, low: 0, high: 1 }, true],
    ['low above y', { x: 0, y: 1, low: 2, high: 3 }, false],
    ['high below y', { x: 0, y: 1, low: -1, high: 0 }, false],
  ])('%s: the band holds y is as listed, at that point', (_name, point, accepted) => {
    const expected = accepted ? [] : [custom(['series', 1, 'points', 1], 'must satisfy low <= y <= high')];
    expect(issuesOf(curveKind.props, value([...series(1), { name: 'b', points: [good, point] }]))).toEqual(expected);
  });

  it.each([
    ['only low, above y', { x: 0, y: 1, low: 2 }],
    ['only high, below y', { x: 0, y: 1, high: 0 }],
  ])('says nothing about the order of a band with %s', (_name, point) => {
    expect(issuesOf(curveKind.props, value([{ name: 'a', points: [point] }]))).toEqual([custom(['series', 0, 'points'], 'give low and high on every point of a series, or on none')]);
  });

  it('counts the series and all their points and names both axes', () => {
    expect(curveKind.summarize(curveKind.props.parse({ title: 't', ...axes, series: series(2, 3) }), [])).toBe('Curve「t」2 系列 / 6 点, a × b');
  });

  it('draws one value per point and no markdown', () => {
    const parsed = curveKind.props.parse(value([...series(1, 3), { name: 'b', points: [good] }]));
    expect(curveKind.drawnValues?.(parsed)).toBe(4);
    expect(curveKind.markdownOf(parsed)).toBe('');
  });

  it('tells bots what it is for', () => {
    expect(curveKind.description).toBe(
      'Line chart with a numeric x axis, for learning curves, ROC or PR curves, and any y against x. Points are joined in the given order. Give low and high on every point of a series to draw an error band. Set line to "step" for survival curves and ECDFs. Use Line for values over time.',
    );
  });

  it('shows two series with bands in its example', () => {
    const band = (x: number, y: number, low: number, high: number) => ({ x, y, low, high });
    expect(curveKind.example.elements['chart']?.props).toEqual({
      title: '学習曲線',
      x: { label: '学習データ', unit: '件' },
      y: { label: '正解率', unit: '%' },
      series: [
        { name: '学習', points: [band(100, 95, 93, 97), band(200, 92, 90, 94), band(400, 90, 89, 91)] },
        { name: '検証', points: [band(100, 60, 54, 66), band(200, 68, 64, 72), band(400, 74, 72, 76)] },
      ],
    });
  });
});

describe('BoxPlot', () => {
  const box = (over: object = {}) => ({ label: 'a', min: 1, q1: 2, median: 3, q3: 4, max: 5, ...over });
  const value = (boxes: readonly object[], over: object = {}) => ({ title: 't', boxes, ...over });

  it.each([
    [
      '50 boxes',
      value(
        times(50, () => box({ label: LABEL_40 })),
        { title: TITLE_80, unit: UNIT_16 },
      ),
      true,
    ],
    ['51 boxes', value(times(51, () => box())), false],
    ['no boxes', value([]), false],
    ['all five equal', value([box({ min: 3, q1: 3, median: 3, q3: 3, max: 3 })]), true],
    ['an empty label', value([box({ label: '' })]), false],
    ['a label of 41 characters', value([box({ label: LABEL_41 })]), false],
    ['an empty title', value([box()], { title: '' }), false],
    ['a title of 81 characters', value([box()], { title: `${TITLE_80}t` }), false],
    ['an empty unit', value([box()], { unit: '' }), false],
    ['a unit of 17 characters', value([box()], { unit: `${UNIT_16}u` }), false],
    ['an infinite min', value([box({ min: Number.NEGATIVE_INFINITY })]), false],
    ['a NaN q1', value([box({ q1: Number.NaN })]), false],
    ['a NaN median', value([box({ median: Number.NaN })]), false],
    ['a NaN q3', value([box({ q3: Number.NaN })]), false],
    ['an infinite max', value([box({ max: Number.POSITIVE_INFINITY })]), false],
    ['an infinite outlier', value([box({ outliers: [Number.POSITIVE_INFINITY] })]), false],
    ['no outliers in the list', value([box({ outliers: [] })]), true],
    ['outliers on both sides', value([box({ outliers: [0, 6] })]), true],
    ['50 outliers', value([box({ outliers: times(50, (i) => i + 6) })]), true],
    ['51 outliers', value([box({ outliers: times(51, (i) => i + 6) })]), false],
  ])('%s: accepted is as listed', (_name, input, accepted) => {
    expect(accepts(boxPlotKind.props, input)).toBe(accepted);
  });

  it.each([
    ['min equal to q1', { min: 2 }, true],
    ['q1 equal to the median', { q1: 3 }, true],
    ['the median equal to q3', { median: 4 }, true],
    ['q3 equal to max', { q3: 5 }, true],
    ['min above q1', { min: 2.5 }, false],
    ['q1 above the median', { q1: 3.5 }, false],
    ['the median above q3', { median: 4.5 }, false],
    ['q3 above max', { q3: 5.5 }, false],
  ])('%s: the order of the five numbers is as listed, at that box', (_name, over, accepted) => {
    const expected = accepted ? [] : [custom(['boxes', 1], 'must satisfy min <= q1 <= median <= q3 <= max')];
    expect(issuesOf(boxPlotKind.props, value([box(), box(over)]))).toEqual(expected);
  });

  it.each([
    ['equal to min', [1]],
    ['equal to max', [5]],
    ['inside the whiskers', [3]],
    ['one of several', [0, 3, 6]],
    ['two inside', [2, 3]],
  ])('refuses outliers %s, once at that box', (_name, outliers) => {
    expect(issuesOf(boxPlotKind.props, value([box(), box({ outliers })]))).toEqual([custom(['boxes', 1, 'outliers'], 'must be below min or above max')]);
  });

  const summary = (medians: readonly number[]) =>
    boxPlotKind.summarize(boxPlotKind.props.parse(value(medians.map((median, i) => box({ label: `b${i}`, min: 0, q1: 0, median, q3: 10, max: 10 })))), []);

  it('names the box with the largest median; the first one when two are equal', () => {
    expect(summary([1, 5, 5])).toBe('BoxPlot「t」3 箱, 中央値の最大 b1 5');
    expect(summary([7, 5, 6])).toBe('BoxPlot「t」3 箱, 中央値の最大 b0 7');
  });

  it('draws 5 values per box and one per outlier, and no markdown', () => {
    const parsed = boxPlotKind.props.parse(value([box(), box({ outliers: [0, 6, 7] })]));
    expect(boxPlotKind.drawnValues?.(parsed)).toBe(13);
    expect(boxPlotKind.markdownOf(parsed)).toBe('');
  });

  it('tells bots what it is for', () => {
    expect(boxPlotKind.description).toBe(
      'Horizontal box plots of five-number summaries, one box per label. Use to compare distributions. Compute min, q1, median, q3 and max yourself; the whiskers end at min and max, so put values beyond them in outliers. If a whisker would end inside the box, use q1 or q3 for it.',
    );
  });

  it('shows outliers on one of two boxes in its example', () => {
    expect(boxPlotKind.example.elements['chart']?.props).toEqual({
      title: '追加した行数',
      unit: '行',
      boxes: [
        { label: 'feat', min: 3, q1: 124, median: 320, q3: 631, max: 1390, outliers: [2100, 3400] },
        { label: 'fix', min: 1, q1: 31, median: 66, q3: 130, max: 278 },
      ],
    });
  });
});

describe('Interval', () => {
  const row = (over: object = {}) => ({ label: 'a', value: 2, low: 1, high: 3, ...over });
  const value = (rows: readonly object[], over: object = {}) => ({ title: 't', rows, ...over });

  it.each([
    [
      '50 rows',
      value(
        times(50, () => row({ label: LABEL_40 })),
        { title: TITLE_80, unit: UNIT_16, reference: -1 },
      ),
      true,
    ],
    ['51 rows', value(times(51, () => row())), false],
    ['no rows', value([]), false],
    ['an empty label', value([row({ label: '' })]), false],
    ['a label of 41 characters', value([row({ label: LABEL_41 })]), false],
    ['an empty title', value([row()], { title: '' }), false],
    ['a title of 81 characters', value([row()], { title: `${TITLE_80}t` }), false],
    ['an empty unit', value([row()], { unit: '' }), false],
    ['a unit of 17 characters', value([row()], { unit: `${UNIT_16}u` }), false],
    ['an infinite reference', value([row()], { reference: Number.POSITIVE_INFINITY }), false],
    ['a NaN value', value([row({ value: Number.NaN })]), false],
    ['an infinite low', value([row({ low: Number.NEGATIVE_INFINITY })]), false],
    ['an infinite high', value([row({ high: Number.POSITIVE_INFINITY })]), false],
  ])('%s: accepted is as listed', (_name, input, accepted) => {
    expect(accepts(intervalKind.props, input)).toBe(accepted);
  });

  it.each([
    ['low equal to the value', { low: 2 }, true],
    ['high equal to the value', { high: 2 }, true],
    ['low above the value', { low: 2.5 }, false],
    ['high below the value', { high: 1.5 }, false],
  ])('%s: the interval holds the value is as listed, at that row', (_name, over, accepted) => {
    const expected = accepted ? [] : [custom(['rows', 1], 'must satisfy low <= value <= high')];
    expect(issuesOf(intervalKind.props, value([row(), row(over)]))).toEqual(expected);
  });

  const summary = (values: readonly number[]) => intervalKind.summarize(intervalKind.props.parse(value(values.map((n, i) => ({ label: `r${i}`, value: n, low: n - 1, high: n + 0.5 })))), []);

  it('names the row with the largest value and its interval; the first one when two are equal', () => {
    expect(summary([1, 5, 5])).toBe('Interval「t」3 区間, 最大 r1 5 [4, 5.5]');
    expect(summary([7, 5, 6])).toBe('Interval「t」3 区間, 最大 r0 7 [6, 7.5]');
  });

  it('draws 3 values per row and no markdown', () => {
    const parsed = intervalKind.props.parse(value([row(), row()]));
    expect(intervalKind.drawnValues?.(parsed)).toBe(6);
    expect(intervalKind.markdownOf(parsed)).toBe('');
  });

  it('tells bots what it is for', () => {
    expect(intervalKind.description).toBe(
      'A point with its interval on each row: means with error bars, or a forest plot of estimates with confidence intervals. Say in the title what the interval is, such as 95% CI. Optional reference draws a vertical line to compare with, such as 0 or 1.',
    );
  });

  it('shows a reference line in its example', () => {
    expect(intervalKind.example.elements['chart']?.props).toEqual({
      title: '効果の大きさ',
      unit: 'オッズ比',
      reference: 1,
      rows: [
        { label: 'A', value: 0.9, low: 0.7, high: 1.2 },
        { label: 'B', value: 1.6, low: 1.1, high: 2.3 },
        { label: '全体', value: 1.2, low: 1, high: 1.5 },
      ],
    });
  });
});
