// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { labelWidth } from './label-width';
import { PLOT_LAYOUT } from './plot-layout';
import { plotXAxis, rightMargin } from './plot-x-axis';

const noY = [] as const;

describe('rightMargin', () => {
  it.each([
    ['without a tick', undefined],
    ['for a label that fits', { at: 314, label: '1,000' }],
    // "100,000" is taken as 0.34 past the edge; it is drawn narrower than that
    ['for a label past the edge by less than half a unit', { at: 314, label: '100,000' }],
  ])('stays %s', (_name, last) => {
    expect(rightMargin(PLOT_LAYOUT, last)).toBe(26);
  });

  it('grows for a label past the edge by more than half a unit', () => {
    // 314 + 55 / 2 is 1.5 past 340
    expect(rightMargin(PLOT_LAYOUT, { at: 314, label: '340,000' })).toBeGreaterThan(26);
  });

  it('grows by what is missing and 1 to spare', () => {
    // 314 + 55.67 / 2 is 1.835 past 340
    expect(rightMargin(PLOT_LAYOUT, { at: 314, label: '400,000' })).toBeCloseTo(28.835, 3);
  });

  it('grows more for a tick short of the end, which moves less than the margin', () => {
    const last = { at: 300, label: '1,000,000,000' };
    const right = rightMargin(PLOT_LAYOUT, last);
    const moved = 60 + ((last.at - 60) / 254) * (340 - right - 60);
    expect(moved + labelWidth(last.label) / 2).toBeLessThan(340);
    expect(moved + labelWidth(last.label) / 2).toBeGreaterThan(338);
  });
});

describe('plotXAxis', () => {
  it.each([
    [0, 100],
    [0, 1000],
    [0, 100_000],
    [-200_000, 200_000],
    [0, 1_500_000],
  ])('keeps the margin of 26 for %d to %d', (low, high) => {
    expect(plotXAxis([low, high], noY).layout).toEqual(PLOT_LAYOUT);
  });

  it('thins the ticks whose labels would touch', () => {
    expect(plotXAxis([40_000, 160_000], noY).xAxis.ticks.map(({ label }) => label)).toEqual(['40,000', '80,000', '120,000', '160,000']);
  });

  it('ends the axis at the wider margin of a long last label', () => {
    const { layout, xAxis } = plotXAxis([0, 400_000], noY);
    expect(layout.right).toBeCloseTo(28.835, 3);
    expect(xAxis.at(400_000)).toBeCloseTo(340 - layout.right, 6);
    expect(xAxis.ticks.at(-1)).toEqual({ at: xAxis.at(400_000), label: '400,000' });
  });

  it('widens both margins', () => {
    const { layout, xAxis } = plotXAxis([0, 400_000], [{ at: 0, label: '−10.08M' }]);
    expect(layout.left).toBeCloseTo(65.72, 2);
    expect(layout.right).toBeCloseTo(28.835, 3);
    expect([xAxis.at(0), xAxis.at(400_000)]).toEqual([layout.left, 340 - layout.right]);
  });
});
