// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { spacedTicks } from './spaced-ticks';

const ticksOf = (labels: readonly string[], gap: number) => labels.map((label, index) => ({ at: 60 + gap * index, label }));
const labelsOf = (labels: readonly string[], gap: number) => spacedTicks(ticksOf(labels, gap)).map(({ label }) => label);

describe('spacedTicks', () => {
  it('returns ticks that fit as they are', () => {
    const ticks = ticksOf(['0', '20', '40', '60'], 50);
    expect(spacedTicks(ticks)).toBe(ticks);
  });

  // "100,000" is 52.67 wide and "−100,000" 64.67; two of them need 3 between.
  it.each([
    [['100,000', '100,000', '100,000'], 55.68, 3],
    [['100,000', '100,000', '100,000'], 55.66, 2],
    [['−100,000', '−100,000', '−100,000'], 67.68, 3],
    [['−100,000', '−100,000', '−100,000'], 67.66, 2],
  ])('needs a gap between the labels: %j, %d apart, keeps %d', (labels, apart, kept) => {
    expect(labelsOf(labels, apart)).toHaveLength(kept);
  });

  it('keeps every 2nd tick, from the first, when neighbours collide', () => {
    expect(labelsOf(['100,000', '120,000', '140,000', '160,000', '180,000'], 42)).toEqual(['100,000', '140,000', '180,000']);
  });

  it('keeps every 3rd tick when every 2nd still collides', () => {
    expect(labelsOf(['100,000', '110,000', '120,000', '130,000', '140,000', '150,000', '160,000'], 25)).toEqual(['100,000', '130,000', '160,000']);
  });

  it('keeps 0 among the ticks', () => {
    expect(labelsOf(['−60,000', '−40,000', '−20,000', '0', '20,000', '40,000', '60,000'], 42)).toEqual(['−40,000', '0', '40,000']);
  });

  it('judges each pair by its own labels', () => {
    expect(labelsOf(['0', '1', '100,000'], 35)).toHaveLength(3);
    expect(labelsOf(['0', '100,000', '200,000'], 35)).toHaveLength(2);
  });

  it.each([
    ['a single tick', ticksOf(['100,000'], 0)],
    ['no ticks', []],
  ])('returns %s as it is', (_name, ticks) => {
    expect(spacedTicks(ticks)).toEqual(ticks);
  });
});
