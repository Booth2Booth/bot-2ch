// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compactNumber, compactValue, tickLabels } from './compact-number';

const plain = (value: number): string => value.toLocaleString('en-US');

describe('tickLabels', () => {
  it('keeps the labels of the scale when they all fit', () => {
    expect(tickLabels([0, 100_000], plain)).toEqual(['0', '100,000']);
  });

  it('compacts every label when one does not fit', () => {
    expect(tickLabels([0, 5_000_000], plain)).toEqual(['0', '5M']);
  });

  it('gives nothing when the compact ones would be the same', () => {
    expect(tickLabels([1_766_493_000_000, 1_766_493_100_000, 1_766_493_200_000], plain)).toBeUndefined();
  });
});

it('writes a number in at most 7 characters', () => {
  expect(compactNumber(-123_456_789)).toBe('-123.5M');
});

describe('compactValue', () => {
  it.each([
    [0, '0'],
    [0.001, '0.001'],
    [-0.004, '-0.004'],
    [0.001_23, '0.0012'],
    [0.099, '0.099'],
    [0.1, '0.1'],
    [-0.123, '-0.12'],
    [-0.000_123, '-1.2e-4'],
    [1.26e-10, '1.3e-10'],
    [0.000_123, '0.00012'],
    [0.000_012_3, '1.2e-5'],
    [1e-310, '1e-310'],
    [0.25, '0.25'],
    [12.5, '12.5'],
    [1_234_567, '1.2M'],
  ])('writes %d as %s', (value, text) => {
    expect(compactValue(value)).toBe(text);
  });

  it('leaves compactNumber, which stored Bar charts use, as it is', () => {
    expect(compactNumber(0.001)).toBe('0');
  });
});
