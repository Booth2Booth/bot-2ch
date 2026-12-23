import { rowPlot, type RowPlotModel } from '../_chart-svg/row-plot';

export type Box = {
  readonly label: string;
  readonly min: number;
  readonly q1: number;
  readonly median: number;
  readonly q3: number;
  readonly max: number;
  readonly outliers?: readonly number[] | undefined;
};

/** Where each number of a box falls along the value axis. */
type DrawnBox = {
  readonly middle: number;
  readonly min: number;
  readonly q1: number;
  readonly median: number;
  readonly q3: number;
  readonly max: number;
  /** From q1 to q3, never below 0: the scale can place a q3 a hair above q1 a hair to its left. */
  readonly boxWidth: number;
  readonly outliers: readonly number[];
};

type BoxPlotModel = { readonly plot: RowPlotModel; readonly boxes: readonly DrawnBox[] };

export const boxPlotModel = ({ boxes }: { readonly boxes: readonly Box[] }): BoxPlotModel => {
  const plot = rowPlot({ labels: boxes.map((box) => box.label), values: boxes.flatMap(({ min, max, outliers = [] }) => [min, max, ...outliers]) });
  const { at } = plot.axis;
  return {
    plot,
    boxes: boxes.map(({ min, q1, median, q3, max, outliers = [] }, index) => ({
      middle: plot.rows[index]?.middle ?? 0,
      min: at(min),
      q1: at(q1),
      median: at(median),
      q3: at(q3),
      max: at(max),
      boxWidth: Math.max(0, at(q3) - at(q1)),
      outliers: outliers.map((value) => at(value)),
    })),
  };
};

const NUMBER_COLUMNS = ['最小', '第1四分位', '中央値', '第3四分位', '最大', '外れ値'];

export const boxPlotTable = ({ boxes, unit }: { readonly boxes: readonly Box[]; readonly unit?: string | undefined }) => ({
  columns: ['項目', ...NUMBER_COLUMNS.map((column) => (unit === undefined ? column : `${column} (${unit})`))],
  rows: boxes.map(({ label, min, q1, median, q3, max, outliers = [] }) => [label, ...[min, q1, median, q3, max].map(String), outliers.length === 0 ? '—' : outliers.join(', ')]),
});

export const BOX_PLOT_LEGEND: readonly { readonly name: string; readonly colorIndex: number }[] = [];
