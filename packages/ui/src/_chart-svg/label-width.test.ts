// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { labelWidth } from './label-width';

describe('labelWidth', () => {
  // as LINE Seed JP draws them at 12px
  it.each([
    ['100,000', 52.67],
    ['400,000', 55.67],
    ['−252.5K', 56.47],
    ['−10.08M', 58.72],
    ['1.5e300', 49.62],
    ['+', 7.82],
    ['B', 8.52],
    ['T', 8.29],
    ['9', 7.91],
  ])('takes %s as %d wide', (label, width) => {
    expect(labelWidth(label)).toBeCloseTo(width, 1);
  });

  it('takes a character it does not know as the widest', () => {
    expect(labelWidth('?')).toBe(12);
  });
});
