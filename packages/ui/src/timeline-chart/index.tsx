import { ChartFrame, chartSeriesColor } from '../chart-frame';
import * as styles from '../_chart-svg/styles.css';
import { timelineLegend, timelineModel, timelineTable, type Lane } from './scale';

export type TimelineChartProps = {
  readonly title: string;
  readonly lanes: readonly Lane[];
  readonly timeZone: string;
};

export const TimelineChart = ({ title, lanes, timeZone }: TimelineChartProps): React.JSX.Element => {
  const model = timelineModel({ lanes, timeZone });
  const { width, height, labelX, axisY } = model.layout;
  return (
    <ChartFrame title={title} legend={timelineLegend(lanes)} table={timelineTable({ lanes, timeZone })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={styles.svg}>
        {model.xTicks.map((tick) => (
          <g key={tick.at}>
            <line x1={tick.x} x2={tick.x} y1={0} y2={axisY} className={styles.gridLine} />
            <text x={tick.x} y={axisY + 16} textAnchor={tick.anchor} className={styles.tickText}>
              {tick.label}
            </text>
          </g>
        ))}
        {model.lanes.map((lane, colorIndex) => (
          <g
            // oxlint-disable-next-line react/no-array-index-key -- lane names may repeat; the order is the identity
            key={colorIndex}
          >
            <title>{lane.fullName}</title>
            <text x={labelX} y={lane.y + model.barHeight / 2 + 6} textAnchor="end" dominantBaseline="middle" className={styles.barText}>
              {lane.name}
            </text>
            {lane.spans.map((span, position) => (
              <rect
                // oxlint-disable-next-line react/no-array-index-key -- spans may coincide; the order is the identity
                key={position}
                x={span.x}
                y={lane.y + 6}
                width={span.width}
                height={model.barHeight}
                fill={chartSeriesColor(colorIndex)}
              >
                {span.label === '' ? null : <title>{span.label}</title>}
              </rect>
            ))}
          </g>
        ))}
      </svg>
    </ChartFrame>
  );
};
