import { describe, expect, it } from 'vitest';
import { lastVisibleIndex, postNoAt, readingValue } from './position';

describe('readingValue', () => {
  it.each([
    { name: 'inside the thread', no: 412, total: 1000, expected: 412 },
    { name: 'nothing seen yet', no: 0, total: 1000, expected: 0 },
    { name: 'the end', no: 1000, total: 1000, expected: 1000 },
    { name: 'a post past the count it opened with', no: 1003, total: 1000, expected: 1000 },
    { name: 'below zero', no: -1, total: 10, expected: 0 },
    { name: 'an empty thread', no: 0, total: 0, expected: 0 },
  ])('$name', ({ no, total, expected }) => {
    expect(readingValue(no, total)).toBe(expected);
  });
});

describe('lastVisibleIndex (the last item whose top is above the limit)', () => {
  const tops = (values: readonly number[]) => (index: number) => values[index] ?? Number.POSITIVE_INFINITY;

  it.each([
    { name: 'no items', values: [], expected: -1 },
    { name: 'every item below the limit', values: [900, 1200], expected: -1 },
    { name: 'every item above the limit', values: [-500, 0, 300], expected: 2 },
    { name: 'some above, some below', values: [-500, 100, 700, 899, 900, 1500], expected: 3 },
    { name: 'a top exactly at the limit is not above it', values: [0, 900], expected: 0 },
    { name: 'only the first above', values: [10, 2000, 3000, 4000], expected: 0 },
  ])('$name', ({ values, expected }) => {
    expect(lastVisibleIndex(values.length, tops(values), 900)).toBe(expected);
  });
});

describe('postNoAt (the post at or before an index; gap markers are skipped)', () => {
  const items = [5, undefined, 9, 10, undefined] as const;
  const noOf = (index: number) => items[index];

  it.each([
    { name: 'a post', index: 3, expected: 10 },
    { name: 'a gap marker: the post before it', index: 1, expected: 5 },
    { name: 'a gap marker at the end: the post before it', index: 4, expected: 10 },
    { name: 'nothing visible', index: -1, expected: 0 },
  ])('$name', ({ index, expected }) => {
    expect(postNoAt(index, noOf)).toBe(expected);
  });

  it('a gap marker first: none', () => {
    expect(postNoAt(0, (index) => [undefined, 3][index])).toBe(0);
  });
});
