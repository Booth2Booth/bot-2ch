import { ChartFrame, chartSeriesColor } from '../chart-frame';
import * as styles from '../_chart-svg/styles.css';
import { stackedBarLegend, stackedBarModel, stackedBarTable, type StackedBar } from './scale';

export type StackedBarChartProps = {
  readonly title: string;
  readonly unit?: string | undefined;
  /** Series names, in stacking order. */
  readonly series: readonly string[];
  readonly bars: readonly StackedBar[];
};

export const StackedBarChart = ({ title, unit, series, bars }: StackedBarChartProps): React.JSX.Element => {
  const model = stackedBarModel({ bars });
  const { width, height, labelX } = model.layout;
  return (
    <ChartFrame title={title} legend={stackedBarLegend(series)} table={stackedBarTable({ series, bars, unit })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={styles.svg}>
        {model.bars.map((bar, position) => {
          const middle = bar.y + model.rowHeight / 2;
          return (
            <g
              // oxlint-disable-next-line react/no-array-index-key -- labels may repeat; the order is the identity
              key={position}
            >
              <text x={labelX} y={middle} textAnchor="end" dominantBaseline="middle" className={styles.barText}>
                <title>{bar.fullLabel}</title>
                {bar.label}
              </text>
              {bar.segments.map((segment) => (
                <g key={segment.seriesIndex}>
                  <title>{`${series[segment.seriesIndex] ?? ''}: ${segment.value}${unit ?? ''}`}</title>
                  <rect
                    x={segment.x}
                    y={bar.y + (model.rowHeight - model.barHeight) / 2}
                    width={segment.width}
                    height={model.barHeight}
                    fill={chartSeriesColor(segment.seriesIndex)}
                    className={styles.fillEdge}
                  />
                  {segment.valueLabel !== undefined && (
                    <text x={segment.x + segment.width / 2} y={middle} textAnchor="middle" dominantBaseline="middle" className={styles.fillText}>
                      {segment.valueLabel}
                    </text>
                  )}
                </g>
              ))}
              <text x={bar.endX + 4} y={middle} dominantBaseline="middle" className={styles.barText}>
                {bar.totalLabel}
              </text>
            </g>
          );
        })}
        <line x1={model.startX} x2={model.startX} y1={0} y2={height} className={styles.axisLine} />
      </svg>
    </ChartFrame>
  );
};
