// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { spanFactor } from './span-factor';

describe('spanFactor', () => {
  it('halves only a span past the largest double', () => {
    expect(spanFactor(-1, 1)).toBe(1);
    expect(spanFactor(1e308, 1.7e308)).toBe(1);
    expect(spanFactor(-1.7e308, 1.7e308)).toBe(0.5);
    expect(spanFactor(-Number.MAX_VALUE / 2, Number.MAX_VALUE / 2)).toBe(1);
  });
});
