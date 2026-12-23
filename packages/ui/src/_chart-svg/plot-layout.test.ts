// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PLOT_LAYOUT, plotLayout } from './plot-layout';

const ticksOf = (...labels: readonly string[]) => labels.map((label, index) => ({ at: index, label }));

describe('plotLayout', () => {
  it.each(['100', '1,000', '10,000', '100,000', '0.0', '−40', '−1,000', '−200K'])('keeps the margin of 60 for %s', (label) => {
    expect(plotLayout(ticksOf('0', label))).toEqual(PLOT_LAYOUT);
  });

  it('keeps the margin without ticks', () => {
    expect(plotLayout([])).toEqual(PLOT_LAYOUT);
  });

  // the widest label, the 6 between it and the plot, and 1 to spare
  it.each([
    ['400,000', 62.67],
    ['−252.5K', 63.47],
    ['−10.08M', 65.72],
  ])('widens the margin for %s', (label, left) => {
    const layout = plotLayout(ticksOf('0', label, '1'));
    expect(layout.left).toBeCloseTo(left, 1);
    expect({ ...layout, left: PLOT_LAYOUT.left }).toEqual(PLOT_LAYOUT);
  });
});
