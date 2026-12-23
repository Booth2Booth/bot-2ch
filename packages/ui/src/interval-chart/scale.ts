import { rowPlot, type RowPlotModel } from '../_chart-svg/row-plot';

export type IntervalRow = { readonly label: string; readonly value: number; readonly low: number; readonly high: number };

type IntervalModel = {
  readonly plot: RowPlotModel;
  readonly rows: readonly { readonly middle: number; readonly low: number; readonly value: number; readonly high: number }[];
  readonly reference: number | undefined;
};

export const intervalModel = ({ rows, reference }: { readonly rows: readonly IntervalRow[]; readonly reference?: number | undefined }): IntervalModel => {
  const ends = rows.flatMap(({ low, high }) => [low, high]);
  const plot = rowPlot({ labels: rows.map((row) => row.label), values: reference === undefined ? ends : [...ends, reference] });
  const { at } = plot.axis;
  return {
    plot,
    rows: rows.map(({ low, value, high }, index) => ({ middle: plot.rows[index]?.middle ?? 0, low: at(low), value: at(value), high: at(high) })),
    reference: reference === undefined ? undefined : at(reference),
  };
};

export const intervalTable = ({ rows, unit }: { readonly rows: readonly IntervalRow[]; readonly unit?: string | undefined }) => ({
  columns: ['項目', ...['値', '下限', '上限'].map((column) => (unit === undefined ? column : `${column} (${unit})`))],
  rows: rows.map(({ label, value, low, high }) => [label, String(value), String(low), String(high)]),
});

/** The grey of chart.series.8, which both the reference line and its legend mark are drawn in. */
export const REFERENCE_COLOR_INDEX = 7;
const DASHED_LINE = 'M-1-7H1v4H-1ZM-1-2H1v4H-1ZM-1 3H1v4H-1Z';

/** The legend is where the reference is written out: in the drawing it would run into the ticks or the axis name. */
export const intervalLegend = (reference: number | undefined) => (reference === undefined ? [] : [{ name: `基準 ${reference}`, colorIndex: REFERENCE_COLOR_INDEX, marker: DASHED_LINE }]);
