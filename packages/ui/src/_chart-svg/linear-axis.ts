import { scaleLinear } from 'd3-scale';
import { tickLabels } from './compact-number';
import { spanFactor } from './span-factor';

export type AxisTick = { readonly at: number; readonly label: string };
/** `base` is what to add to the tick labels to read a value, when they are distances. */
export type LinearAxis = { readonly at: (value: number) => number; readonly ticks: readonly AxisTick[]; readonly base: number | undefined };

type Span = readonly [low: number, high: number];

const TICKS = 4;
const TINY_SPAN = 1e-290;
const ENLARGE = 2 ** 200;
/** What to multiply a span by so that d3 can divide it into ticks: one near the smallest double has infinitely many steps to it. */
const axisFactor = ([low, high]: Span): number => (high > low && high - low < TINY_SPAN ? ENLARGE : spanFactor(low, high));

/** The axis over `span`, for values measured from `base`. No labels when two ticks would read the same. */
const axisFrom = (base: number, span: Span, range: Span) => {
  const factor = axisFactor(span);
  const exact = scaleLinear()
    .domain(span.map((end) => end * factor))
    .range(range);
  // Rounding a range wider than the largest double outwards would pass it.
  const scale = factor < 1 ? exact : exact.nice(TICKS);
  const ticks = scale.ticks(TICKS);
  const labels = tickLabels(
    ticks.map((tick) => tick / factor),
    // the scale's labels would be those of the multiplied values
    factor === 1 ? scale.tickFormat(TICKS) : undefined,
  );
  return { at: (value: number) => scale((value - base) * factor), positions: ticks.map((tick) => scale(tick)), labels };
};

const padded = ([least, most]: Span): Span => (least === most ? [least - 1, most + 1] : [least, most]);

/** Large values close to each other (Unix ms over minutes) are labelled by their distance from the least one, the `base`. */
export const linearAxis = (values: readonly number[], range: Span): LinearAxis => {
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const whole = axisFrom(0, padded([least, most]), range);
  const base = whole.labels === undefined ? least : undefined;
  const { at, positions, labels = [] } = base === undefined ? whole : axisFrom(base, padded([0, most - base]), range);
  return { at, base, ticks: positions.map((position, index) => ({ at: position, label: labels[index] ?? '' })) };
};
