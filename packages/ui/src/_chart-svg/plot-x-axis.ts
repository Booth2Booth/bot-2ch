import { labelWidth } from './label-width';
import { linearAxis, type AxisTick, type LinearAxis } from './linear-axis';
import { plotLayout, type PlotLayout } from './plot-layout';
import { spacedTicks } from './spaced-ticks';

// The estimate rounds up and does not kern, so a label this far past the edge is still drawn inside.
const SLACK = 0.5;
const SPARE = 1;

/** The right margin that keeps the label of the last tick, drawn with the margin of `layout`, inside. */
export const rightMargin = ({ width, left, right }: PlotLayout, last: AxisTick | undefined): number => {
  if (last === undefined) return right;
  const past = last.at + labelWidth(last.label) / 2 - width;
  // a tick short of the end of the axis moves by its share of what the margin grows
  return past <= SLACK ? right : right + past / ((last.at - left) / (width - left - right)) + SPARE;
};

type PlotXAxis = { readonly layout: PlotLayout; readonly xAxis: LinearAxis };

const xAxisIn = (values: readonly number[], layout: PlotLayout): LinearAxis => {
  const axis = linearAxis(values, [layout.left, layout.width - layout.right]);
  return { ...axis, ticks: spacedTicks(axis.ticks) };
};

/** The x axis of a plot with these y ticks, and the margins that keep the labels of both inside. */
export const plotXAxis = (values: readonly number[], yTicks: readonly AxisTick[]): PlotXAxis => {
  const layout = plotLayout(yTicks);
  const xAxis = xAxisIn(values, layout);
  const right = rightMargin(layout, xAxis.ticks.at(-1));
  if (right === layout.right) return { layout, xAxis };
  const narrower = { ...layout, right };
  return { layout: narrower, xAxis: xAxisIn(values, narrower) };
};
