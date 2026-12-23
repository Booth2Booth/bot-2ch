// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compactNumber, tickLabels } from './compact-number';

const plain = (value: number): string => value.toLocaleString('en-US');

describe('tickLabels', () => {
  it('keeps the labels of the scale when they all fit', () => {
    expect(tickLabels([0, 100_000], plain)).toEqual(['0', '100,000']);
  });

  it('compacts every label when one does not fit', () => {
    expect(tickLabels([0, 5_000_000], plain)).toEqual(['0', '5M']);
  });

  it('keeps the long labels when the compact ones would be the same', () => {
    expect(tickLabels([1_000_000, 1_000_001], plain)).toEqual(['1,000,000', '1,000,001']);
  });
});

it('writes a number in at most 7 characters', () => {
  expect(compactNumber(-123_456_789)).toBe('-123.5M');
});
