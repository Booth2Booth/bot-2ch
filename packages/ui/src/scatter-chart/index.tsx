import { ChartFrame, chartSeriesColor } from '../chart-frame';
import * as styles from '../_chart-svg/styles.css';
import type { AxisLabel } from '../_chart-svg/axis-title';
import { PlotAxes } from '../_chart-svg/plot-axes';
import { scatterLegend, scatterModel, scatterTable, type ScatterSeries } from './scale';

export type ScatterChartProps = {
  readonly title: string;
  readonly x: AxisLabel;
  readonly y: AxisLabel;
  readonly series: readonly ScatterSeries[];
};

export const ScatterChart = ({ title, x, y, series }: ScatterChartProps): React.JSX.Element => {
  const { layout, xAxis, yAxis, series: drawn } = scatterModel({ series });
  const { width, height } = layout;
  return (
    <ChartFrame title={title} legend={scatterLegend(series)} table={scatterTable({ series, x, y })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={styles.numericAxisSvg}>
        <PlotAxes layout={layout} x={x} y={y} xAxis={xAxis} yAxis={yAxis} />
        {drawn.map(({ marker, dots }, seriesIndex) => (
          <g
            // oxlint-disable-next-line react/no-array-index-key -- series have no id; the order is the identity
            key={seriesIndex}
            fill={chartSeriesColor(seriesIndex)}
          >
            {dots.map((dot, position) => (
              <path
                // oxlint-disable-next-line react/no-array-index-key -- points may coincide; the order is the identity
                key={position}
                d={marker}
                transform={`translate(${dot.x} ${dot.y})`}
              />
            ))}
          </g>
        ))}
      </svg>
    </ChartFrame>
  );
};
