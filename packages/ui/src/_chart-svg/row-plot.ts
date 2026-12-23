import { linearAxis, type LinearAxis } from './linear-axis';
import { spacedTicks } from './spaced-ticks';
import { truncateLabel } from './truncate';

export type RowPlotModel = {
  readonly layout: { readonly width: number; readonly height: number; readonly labelX: number; readonly top: number; readonly baseline: number };
  readonly rows: readonly { readonly label: string; readonly fullLabel: string; readonly middle: number }[];
  readonly axis: LinearAxis;
};

const WIDTH = 340;
const LABEL_WIDTH = 92;
const LABEL_CELLS = 14;
const ROW_HEIGHT = 28;
const TOP = 8;
const BOTTOM = 44;
// Half of the widest seven-character tick label, centred on the last tick, has to fit.
const RIGHT = 30;

/** Rows of names down the left and a value axis along the bottom; `values` is everything the axis has to reach. */
export const rowPlot = ({ labels, values }: { readonly labels: readonly string[]; readonly values: readonly number[] }): RowPlotModel => {
  const baseline = TOP + ROW_HEIGHT * labels.length;
  const axis = linearAxis(values, [LABEL_WIDTH, WIDTH - RIGHT]);
  return {
    layout: { width: WIDTH, height: baseline + BOTTOM, labelX: LABEL_WIDTH - 6, top: TOP, baseline },
    rows: labels.map((label, index) => ({ label: truncateLabel(label, LABEL_CELLS), fullLabel: label, middle: TOP + ROW_HEIGHT * (index + 0.5) })),
    axis: { ...axis, ticks: spacedTicks(axis.ticks) },
  };
};
