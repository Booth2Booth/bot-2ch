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

describe('tickLabels in one notation', () => {
  // d3's own labels: grouped, with "−"
  const scale = (value: number): string => plain(value).replace('-', '−');
  const long = (): string => 'too long to use';

  it.each([
    [
      [-200_000, -100_000, 0, 100_000, 200_000],
      ['−200K', '−100K', '0', '100K', '200K'],
    ],
    [
      [0, 500_000, 1_000_000, 1_500_000],
      ['0', '0.5M', '1M', '1.5M'],
    ],
    [
      [1_000_000, 1_500_000, 2_000_000],
      ['1M', '1.5M', '2M'],
    ],
    [
      [-3_000_000, -2_000_000, -1_000_000],
      ['−3M', '−2M', '−1M'],
    ],
    [
      [-1_000_000, 0, 1_000_000],
      ['−1M', '0', '1M'],
    ],
    [
      [0, 500_000_000, 1_000_000_000],
      ['0', '0.5B', '1B'],
    ],
    [
      [0, 2e12, 4e12],
      ['0', '2T', '4T'],
    ],
    [
      [-5e299, 0, 1e300, 1.5e300],
      ['−5e299', '0', '1e300', '1.5e300'],
    ],
    [
      [0, 5e15],
      ['0', '5e15'],
    ],
  ])('writes %j as %j when one label is too long', (values, labels) => {
    expect(tickLabels(values, scale)).toEqual(labels);
  });

  it.each([
    [
      [0, 0.000_001, 0.000_002],
      ['0', '1e-6', '2e-6'],
    ],
    [
      [-0.000_02, 0, 0.000_02],
      ['−2e-5', '0', '2e-5'],
    ],
    [
      [0, 0.000_05, 0.05],
      ['0', '0.00005', '0.05'],
    ],
    [
      [-0.5, 0, 0.25],
      ['−0.5', '0', '0.25'],
    ],
  ])('writes %j as %j, all plain or all with an exponent', (values, labels) => {
    expect(tickLabels(values, long)).toEqual(labels);
  });

  it('compacts without labels of the scale', () => {
    expect(tickLabels([-2e-12, 0, 2e-12])).toEqual(['−2e-12', '0', '2e-12']);
  });

  it('turns to exponents when one unit cannot write every tick', () => {
    expect(tickLabels([1_000, 1_000_000_000], scale)).toEqual(['1e3', '1e9']);
    expect(tickLabels([100_000, 10_000_000], scale)).toEqual(['0.1M', '10M']);
  });

  it.each([[[1_766_493_000_000, 1_766_493_100_000]], [[1e16, 1e16 + 2]], [[100.000_001, 100.000_002]]])('gives nothing for %j, which no notation tells apart', (values) => {
    expect(tickLabels(values, long)).toBeUndefined();
  });

  it('rounds an exponent label to stay within the budget, and gives nothing when that makes two the same', () => {
    expect(tickLabels([3.1e-311, 6.2e-311])).toEqual(['3e-311', '6e-311']);
    expect(tickLabels([2e-310, 2.2e-310])).toBeUndefined();
  });

  it('writes an exponent exactly, with as many digits as that takes', () => {
    expect(tickLabels([0.000_09, 0.000_095, 0.000_1, 0.000_105], () => 'too long to use')).toEqual(['9e-5', '9.5e-5', '1e-4', '1.05e-4']);
  });

  // "−1.5e100" has 8 characters
  it('rounds an exponent that has no exact form within the budget', () => {
    expect(tickLabels([-1.5e100, -5e99])).toEqual(['−1e100', '−5e99']);
  });

  it('keeps the digits that tell large ticks apart', () => {
    expect(tickLabels([650_550_000, 650_600_000])).toEqual(['650.55M', '650.6M']);
  });

  it('writes every tick with an exponent when one of them is too small to be plain', () => {
    expect(tickLabels([0, 5e-7, 1e-5])).toEqual(['0', '5e-7', '1e-5']);
  });

  it('gives nothing when the scale writes two ticks the same, though both fit', () => {
    expect(tickLabels([1, 2], () => '1')).toBeUndefined();
  });

  it('keeps labels that all fit, however they are written', () => {
    expect(tickLabels([-2_000, 0, 100_000], scale)).toEqual(['−2,000', '0', '100,000']);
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
