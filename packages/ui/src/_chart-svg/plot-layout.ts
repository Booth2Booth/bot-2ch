import { labelWidth } from './label-width';
import type { AxisTick } from './linear-axis';

export type PlotLayout = { readonly width: number; readonly height: number; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

export const PLOT_LAYOUT: PlotLayout = { width: 340, height: 252, left: 60, right: 26, top: 26, bottom: 44 };

/** Between a y label and the plot. */
export const LABEL_GAP = 6;
const SPARE = 1;

/** The margin on the left widens only for y labels that would not fit in it. */
export const plotLayout = (yTicks: readonly AxisTick[]): PlotLayout => {
  const widest = Math.max(0, ...yTicks.map(({ label }) => labelWidth(label)));
  return widest <= PLOT_LAYOUT.left - LABEL_GAP ? PLOT_LAYOUT : { ...PLOT_LAYOUT, left: widest + LABEL_GAP + SPARE };
};
