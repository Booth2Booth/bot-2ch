import { scaleLinear } from 'd3-scale';
import { compactNumber } from '../_chart-svg/compact-number';
import { cellsOf, truncateLabel } from '../_chart-svg/truncate';

/** One value, 0 or more, per series. */
export type StackedBar = { readonly label: string; readonly values: readonly number[] };

const WIDTH = 340;
const ROW = 28;
const TOP = 8;
const LABEL_WIDTH = 92;
const LABEL_CELLS = 14;
const TOTAL_WIDTH = 56;
const CELL_WIDTH = 6.6;

/** The sum without the noise of binary fractions (0.1 + 0.2 is 0.3). */
const totalOf = (values: readonly number[]): number => Number(values.reduce((sum, value) => sum + value, 0).toPrecision(15));

type Segment = {
  readonly seriesIndex: number;
  readonly value: number;
  readonly x: number;
  readonly width: number;
  /** Left out when the segment is narrower than its value. */
  readonly valueLabel: string | undefined;
};

type StackedBarModel = {
  readonly layout: { readonly width: number; readonly height: number; readonly labelX: number };
  readonly rowHeight: number;
  readonly barHeight: number;
  readonly startX: number;
  readonly bars: readonly {
    readonly label: string;
    readonly fullLabel: string;
    readonly totalLabel: string;
    readonly y: number;
    readonly endX: number;
    readonly segments: readonly Segment[];
  }[];
};

const labelIfItFits = (value: number, width: number): string | undefined => {
  const label = compactNumber(value);
  return cellsOf(label) * CELL_WIDTH + 6 <= width ? label : undefined;
};

export const stackedBarModel = ({ bars }: { readonly bars: readonly StackedBar[] }): StackedBarModel => {
  const totals = bars.map(({ values }) => totalOf(values));
  const highest = Math.max(0, ...totals);
  const scale = scaleLinear()
    .domain([0, highest === 0 ? 1 : highest])
    .range([0, WIDTH - LABEL_WIDTH - TOTAL_WIDTH]);
  const segmentsOf = (values: readonly number[]): readonly Segment[] =>
    values
      .map((value, seriesIndex) => {
        const before = values.slice(0, seriesIndex).reduce((sum, one) => sum + one, 0);
        const width = scale(value);
        return { seriesIndex, value, x: LABEL_WIDTH + scale(before), width, valueLabel: labelIfItFits(value, width) };
      })
      .filter(({ value }) => value > 0);
  return {
    layout: { width: WIDTH, height: TOP * 2 + ROW * bars.length, labelX: LABEL_WIDTH - 6 },
    rowHeight: ROW,
    barHeight: ROW - 8,
    startX: LABEL_WIDTH,
    bars: bars.map(({ label, values }, position) => {
      const total = totalOf(values);
      return {
        label: truncateLabel(label, LABEL_CELLS),
        fullLabel: label,
        totalLabel: compactNumber(total),
        y: TOP + ROW * position,
        endX: LABEL_WIDTH + scale(total),
        segments: segmentsOf(values),
      };
    }),
  };
};

type TableInput = { readonly series: readonly string[]; readonly bars: readonly StackedBar[]; readonly unit?: string | undefined };

export const stackedBarTable = ({ series, bars, unit }: TableInput) => {
  const suffix = unit === undefined ? '' : ` (${unit})`;
  return {
    columns: ['項目', ...series.map((name) => `${name}${suffix}`), `合計${suffix}`],
    rows: bars.map(({ label, values }) => [label, ...values.map(String), String(totalOf(values))]),
  };
};

export const stackedBarLegend = (series: readonly string[]) => series.map((name, colorIndex) => ({ name, colorIndex }));
