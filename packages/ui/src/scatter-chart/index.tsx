import { ChartFrame, chartSeriesColor } from '../chart-frame';
import * as styles from '../_chart-svg/styles.css';
import { truncateLabel } from '../_chart-svg/truncate';
import { axisTitle, scatterLegend, scatterModel, scatterTable, type ScatterAxis, type ScatterSeries } from './scale';

export type ScatterChartProps = {
  readonly title: string;
  readonly x: ScatterAxis;
  readonly y: ScatterAxis;
  readonly series: readonly ScatterSeries[];
};

const AXIS_TITLE_CELLS = 48;

export const ScatterChart = ({ title, x, y, series }: ScatterChartProps): React.JSX.Element => {
  const { layout, xTicks, yTicks, series: drawn } = scatterModel({ series });
  const { width, height, left, right, top, bottom } = layout;
  const baseline = height - bottom;
  return (
    <ChartFrame title={title} legend={scatterLegend(series)} table={scatterTable({ series, x, y })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={styles.svg}>
        <text x={0} y={12} className={styles.tickText}>
          {`↑ ${truncateLabel(axisTitle(y), AXIS_TITLE_CELLS)}`}
        </text>
        <text x={width} y={height - 6} textAnchor="end" className={styles.tickText}>
          {`${truncateLabel(axisTitle(x), AXIS_TITLE_CELLS)} →`}
        </text>
        {yTicks.map(({ at, label }) => (
          <g key={at}>
            <line x1={left} x2={width - right} y1={at} y2={at} className={styles.gridLine} />
            <text x={left - 6} y={at} textAnchor="end" dominantBaseline="middle" className={styles.tickText}>
              {label}
            </text>
          </g>
        ))}
        {xTicks.map(({ at, label }) => (
          <g key={at}>
            <line x1={at} x2={at} y1={top} y2={baseline} className={styles.gridLine} />
            <text x={at} y={baseline + 16} textAnchor="middle" className={styles.tickText}>
              {label}
            </text>
          </g>
        ))}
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
