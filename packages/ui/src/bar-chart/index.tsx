import { ChartFrame, chartSeriesColor } from '../chart-frame';
import * as styles from '../_chart-svg/styles.css';
import { BAR_LEGEND, barModel, barTable, type Bar } from './scale';

export type BarChartProps = {
  readonly title: string;
  readonly unit?: string | undefined;
  readonly bars: readonly Bar[];
};

export const BarChart = ({ title, unit, bars }: BarChartProps): React.JSX.Element => {
  const model = barModel({ bars });
  const { width, height, labelX } = model.layout;
  return (
    <ChartFrame title={title} legend={BAR_LEGEND} table={barTable({ bars, unit })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={styles.svg}>
        {model.bars.map((bar, position) => (
          <g
            // oxlint-disable-next-line react/no-array-index-key -- labels may repeat; the order is the identity
            key={position}
          >
            <title>{bar.fullLabel}</title>
            <text x={labelX} y={bar.y + model.rowHeight / 2} textAnchor="end" dominantBaseline="middle" className={styles.barText}>
              {bar.label}
            </text>
            <rect x={bar.x} y={bar.y + 2} width={bar.width} height={model.barHeight} fill={chartSeriesColor(0)} />
            <text
              x={bar.value < 0 ? bar.x - 4 : bar.x + bar.width + 4}
              y={bar.y + model.rowHeight / 2}
              textAnchor={bar.value < 0 ? 'end' : 'start'}
              dominantBaseline="middle"
              className={styles.barText}
            >
              {bar.valueLabel}
            </text>
          </g>
        ))}
        <line x1={model.zeroX} x2={model.zeroX} y1={0} y2={height} className={styles.axisLine} />
      </svg>
    </ChartFrame>
  );
};
