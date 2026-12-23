// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { linearAxis } from './linear-axis';

const labelsOf = (values: readonly number[]) => linearAxis(values, [0, 100]).ticks.map(({ label }) => label);

describe('linearAxis', () => {
  it('rounds the domain outwards to ticks and places values on the range', () => {
    const axis = linearAxis([3, 97], [0, 100]);
    expect(labelsOf([3, 97])).toEqual(['0', '20', '40', '60', '80', '100']);
    expect(axis.at(50)).toBe(50);
    expect(axis.base).toBeUndefined();
  });

  it('runs towards a smaller range end, as a y axis does', () => {
    expect(linearAxis([0, 10], [100, 0]).at(10)).toBe(0);
  });

  it('asks for four ticks or so', () => {
    expect(labelsOf([0, 2.5])).toEqual(['0.0', '0.5', '1.0', '1.5', '2.0', '2.5']);
  });
});
