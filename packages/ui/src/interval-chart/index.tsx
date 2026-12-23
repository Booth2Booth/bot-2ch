import { ChartFrame, chartSeriesColor } from '../chart-frame';
import { RowPlotFrame } from '../_chart-svg/row-plot-frame';
import { intervalLegend, intervalModel, intervalTable, REFERENCE_COLOR_INDEX, type IntervalRow } from './scale';
import * as styles from './styles.css';

export type IntervalChartProps = {
  readonly title: string;
  readonly unit?: string | undefined;
  readonly reference?: number | undefined;
  readonly rows: readonly IntervalRow[];
};

const CAP = 5;
const SQUARE = 8;

export const IntervalChart = ({ title, unit, reference, rows }: IntervalChartProps): React.JSX.Element => {
  const model = intervalModel({ rows, reference });
  const { top, baseline } = model.plot.layout;
  const color = chartSeriesColor(0);
  return (
    <ChartFrame title={title} legend={intervalLegend(reference)} table={intervalTable({ rows, unit })}>
      <RowPlotFrame title={title} unit={unit} model={model.plot}>
        {model.reference === undefined ? null : (
          <g>
            <line data-part="reference-gap" x1={model.reference} x2={model.reference} y1={top} y2={baseline} className={styles.referenceGap} />
            <line data-part="reference" x1={model.reference} x2={model.reference} y1={top} y2={baseline} stroke={chartSeriesColor(REFERENCE_COLOR_INDEX)} className={styles.reference} />
          </g>
        )}
        {model.rows.map(({ middle, low, value, high }) => (
          <g key={middle}>
            <g stroke={color} strokeWidth={1.5}>
              <line data-part="span" x1={low} x2={high} y1={middle} y2={middle} />
              <line data-part="cap" x1={low} x2={low} y1={middle - CAP} y2={middle + CAP} />
              <line data-part="cap" x1={high} x2={high} y1={middle - CAP} y2={middle + CAP} />
            </g>
            <rect x={value - SQUARE / 2} y={middle - SQUARE / 2} width={SQUARE} height={SQUARE} fill={color} />
          </g>
        ))}
      </RowPlotFrame>
    </ChartFrame>
  );
};
