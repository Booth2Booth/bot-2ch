import { describe, expect, it } from 'vitest';
import { isPassed } from './title-passed';

describe('isPassed', () => {
  it.each([
    [120, 97, false],
    [97, 97, false],
    [96.5, 97, true],
    [-400, 97, true],
  ])('a title ending at %d under a bar ending at %d: %s', (title, bar, passed) => {
    expect(isPassed(title, bar)).toBe(passed);
  });

  it.each([
    [undefined, 97],
    [40, undefined],
  ])('is not passed before both are on the page (%s, %s)', (title, bar) => {
    expect(isPassed(title, bar)).toBe(false);
  });
});
