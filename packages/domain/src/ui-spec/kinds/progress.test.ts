import { describe, expect, it } from 'vitest';

import { progressKind, progressReading } from './progress';

describe('progressReading', () => {
  it('reads a value without a max as a percentage', () => {
    expect(progressReading({ label: 'a', value: 78 })).toEqual({ percent: 78, text: '78%' });
  });

  it('writes the value, the max and the unit before the percentage', () => {
    expect(progressReading({ label: 'a', value: 3, max: 4, unit: '件' })).toEqual({ percent: 75, text: '3/4件 (75%)' });
    expect(progressReading({ label: 'a', value: 3, max: 4 })).toEqual({ percent: 75, text: '3/4 (75%)' });
  });

  it('says 100% only when it is complete', () => {
    expect(progressReading({ label: 'a', value: 999, max: 1000 }).percent).toBe(99);
    expect(progressReading({ label: 'a', value: 1000, max: 1000 }).percent).toBe(100);
  });

  it('loses nothing to binary fractions', () => {
    expect(progressReading({ label: 'a', value: 29 }).percent).toBe(29);
    expect(progressReading({ label: 'a', value: 57 }).percent).toBe(57);
  });
});

describe('Progress', () => {
  const issuesOf = (value: unknown) => {
    const result = progressKind.props.safeParse(value);
    return result.success ? [] : result.error.issues.map(({ path, message }) => ({ path, message }));
  };

  it('summarises the label and the reading', () => {
    expect(progressKind.summarize({ label: '移行', value: 78 }, [])).toBe('Progress 移行: 78%');
  });

  it.each([
    ['0', { label: 'a', value: 0 }],
    ['the default max of 100', { label: 'a', value: 100 }],
    ['its own max', { label: 'x'.repeat(40), value: 400, max: 400, unit: 'u'.repeat(16) }],
    ['the largest max', { label: 'a', value: 1, max: 1e15 }],
  ])('takes %s', (_name, value) => {
    expect(issuesOf(value)).toEqual([]);
  });

  it('refuses a value over the max, at the value', () => {
    expect(issuesOf({ label: 'a', value: 101 })).toEqual([{ path: ['value'], message: 'must not be over max (100 when max is left out)' }]);
    expect(issuesOf({ label: 'a', value: 5, max: 4 })).toEqual([{ path: ['value'], message: 'must not be over max (100 when max is left out)' }]);
  });

  it.each([
    ['a negative value', { label: 'a', value: -1 }],
    ['a max of 0', { label: 'a', value: 0, max: 0 }],
    ['a max over 1e15', { label: 'a', value: 1, max: 1e16 }],
    ['an infinite max', { label: 'a', value: 1, max: Number.POSITIVE_INFINITY }],
    ['an empty label', { label: '', value: 1 }],
    ['a label of 41 characters', { label: 'x'.repeat(41), value: 1 }],
    ['an empty unit', { label: 'a', value: 1, max: 2, unit: '' }],
    ['a unit of 17 characters', { label: 'a', value: 1, max: 2, unit: 'u'.repeat(17) }],
  ])('refuses %s', (_name, value) => {
    expect(progressKind.props.safeParse(value).success).toBe(false);
  });
});

describe('progressReading with fractions', () => {
  it.each([
    [1.37, 1.37, 100],
    [0.29, 1, 29],
    [0.57, 1, 57],
    [1.1, 1.1, 100],
    [0.999_999, 1, 99],
    [999_999_999_999_999, 1e15, 99],
    [0.299, 1, 29],
    [0, 3, 0],
  ])('reads %d of %d as %d percent', (value, max, percent) => {
    expect(progressReading({ label: 'a', value, max }).percent).toBe(percent);
  });

  it('never reads 100 without being complete when max is left out', () => {
    expect([99.999_999_999_999, 100].map((value) => progressReading({ label: 'a', value }).percent)).toEqual([99, 100]);
  });
});
