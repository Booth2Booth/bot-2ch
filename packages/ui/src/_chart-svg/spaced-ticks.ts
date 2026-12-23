import { labelWidth } from './label-width';
import type { AxisTick } from './linear-axis';

const GAP = 3;

const fits = (ticks: readonly AxisTick[]): boolean =>
  ticks.slice(1).every((tick, index) => {
    const before = ticks[index] ?? tick;
    return tick.at - before.at >= (labelWidth(before.label) + labelWidth(tick.label)) / 2 + GAP;
  });

/** Every tick of a horizontal axis when the labels, centred on them, stay apart; else every second, third… keeping 0 when it is one. */
export const spacedTicks = (ticks: readonly AxisTick[]): readonly AxisTick[] => {
  const zero = Math.max(
    0,
    ticks.findIndex(({ label }) => Number(label) === 0),
  );
  const every = (step: number): readonly AxisTick[] => {
    const kept = ticks.filter((_, index) => index % step === zero % step);
    return fits(kept) ? kept : every(step + 1);
  };
  return fits(ticks) ? ticks : every(2);
};
