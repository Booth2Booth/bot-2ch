// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { markerPath } from './marker';

describe('markerPath', () => {
  it('has a different shape for each of the eight series, then starts again', () => {
    expect(new Set(Array.from({ length: 8 }, (_, i) => markerPath(i))).size).toBe(8);
    expect(markerPath(8)).toBe(markerPath(0));
  });

  it('draws every shape inside a 12 unit box', () => {
    for (const index of Array.from({ length: 8 }, (_, i) => i)) {
      for (const coordinate of markerPath(index).match(/-?\d+(\.\d+)?/g) ?? []) expect(Math.abs(Number(coordinate))).toBeLessThanOrEqual(7.5);
    }
  });
});
