import { ChartFrame, chartSeriesColor } from '../chart-frame';
import { RowPlotFrame } from '../_chart-svg/row-plot-frame';
import { BOX_PLOT_LEGEND, boxPlotModel, boxPlotTable, type Box } from './scale';
import * as styles from './styles.css';

export type BoxPlotChartProps = {
  readonly title: string;
  readonly unit?: string | undefined;
  readonly boxes: readonly Box[];
};

// Half heights about the middle of a row. The median reaches past the box, so that a box of no width still shows it.
const BOX = 8;
const CAP = 6;
const RIM = 10;

export const BoxPlotChart = ({ title, unit, boxes }: BoxPlotChartProps): React.JSX.Element => {
  const model = boxPlotModel({ boxes });
  const color = chartSeriesColor(0);
  return (
    <ChartFrame title={title} legend={BOX_PLOT_LEGEND} table={boxPlotTable({ boxes, unit })}>
      <RowPlotFrame title={title} unit={unit} model={model.plot}>
        {model.boxes.map(({ middle, min, q1, median, q3, max, boxWidth, outliers }) => (
          <g key={middle}>
            <g stroke={color} strokeWidth={1.5}>
              <line data-part="whisker" x1={min} x2={q1} y1={middle} y2={middle} />
              <line data-part="whisker" x1={q3} x2={max} y1={middle} y2={middle} />
              <line data-part="cap" x1={min} x2={min} y1={middle - CAP} y2={middle + CAP} />
              <line data-part="cap" x1={max} x2={max} y1={middle - CAP} y2={middle + CAP} />
            </g>
            <rect x={q1} y={middle - BOX} width={boxWidth} height={BOX * 2} fill={color} />
            <line data-part="median-rim" x1={median} x2={median} y1={middle - RIM} y2={middle + RIM} className={styles.medianRim} />
            <line data-part="median" x1={median} x2={median} y1={middle - BOX} y2={middle + BOX} className={styles.median} />
            {outliers.map((at, position) => (
              <circle
                // oxlint-disable-next-line react/no-array-index-key -- outliers may repeat; the order is the identity
                key={position}
                cx={at}
                cy={middle}
                r={3}
                fill="none"
                stroke={color}
                strokeWidth={1.5}
              />
            ))}
          </g>
        ))}
      </RowPlotFrame>
    </ChartFrame>
  );
};
