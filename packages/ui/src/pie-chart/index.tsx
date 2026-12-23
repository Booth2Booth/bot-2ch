import { ChartFrame, chartSeriesColor } from '../chart-frame';
import * as styles from '../_chart-svg/styles.css';
import { pieLegend, pieModel, pieTable, type Slice } from './scale';

export type PieChartProps = {
  readonly title: string;
  readonly unit?: string | undefined;
  /** Up to 8, each 0 or more, with a total over 0. */
  readonly slices: readonly Slice[];
};

export const PieChart = ({ title, unit, slices }: PieChartProps): React.JSX.Element => {
  const { layout, slices: drawn } = pieModel({ slices });
  const { width, height } = layout;
  return (
    <ChartFrame title={title} legend={pieLegend(slices)} table={pieTable({ slices, unit })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`} className={styles.svg}>
        {drawn.map(({ number, name, path, x, y, hasRoom }) => (
          <g key={number}>
            <title>{name}</title>
            <path d={path} fill={chartSeriesColor(number - 1)} className={styles.fillEdge} />
            {hasRoom && (
              <text x={x} y={y} textAnchor="middle" dominantBaseline="central" className={styles.fillText}>
                {number}
              </text>
            )}
          </g>
        ))}
      </svg>
    </ChartFrame>
  );
};
