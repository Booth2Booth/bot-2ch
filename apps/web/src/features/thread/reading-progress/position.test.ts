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
  it.each([
    { name: 'no items', tops: [], expected: -1 },
    { name: 'every item below the limit', tops: [900, 1200], expected: -1 },
    { name: 'every item above the limit', tops: [-500, 0, 300], expected: 2 },
    { name: 'some above, some below', tops: [-500, 100, 700, 899, 900, 1500], expected: 3 },
    { name: 'a top exactly at the limit is not above it', tops: [0, 900], expected: 0 },
    { name: 'only the first above', tops: [10, 2000, 3000, 4000], expected: 0 },
  ])('$name', ({ tops, expected }) => {
    expect(lastVisibleIndex(tops, 900)).toBe(expected);
  });
});

describe('postNoAt (the post at or before an index; gap markers are skipped)', () => {
  const nos = [5, undefined, 9, 10, undefined];

  it.each([
    { name: 'a post', index: 3, expected: 10 },
    { name: 'the first post', index: 0, expected: 5 },
    { name: 'a gap marker: the post before it', index: 1, expected: 5 },
    { name: 'a gap marker at the end: the post before it', index: 4, expected: 10 },
    { name: 'nothing visible', index: -1, expected: 0 },
  ])('$name', ({ index, expected }) => {
    expect(postNoAt(index, nos)).toBe(expected);
  });

  it('a gap marker first: none', () => {
    expect(postNoAt(0, [undefined, 3])).toBe(0);
  });
});
