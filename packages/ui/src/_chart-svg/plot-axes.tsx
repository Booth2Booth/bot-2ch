import { drawnAxisTitle, type AxisLabel } from './axis-title';
import type { LinearAxis } from './linear-axis';
import { LABEL_GAP, type PlotLayout } from './plot-layout';
import * as styles from './styles.css';

type Props = { readonly layout: PlotLayout; readonly x: AxisLabel; readonly y: AxisLabel; readonly xAxis: LinearAxis; readonly yAxis: LinearAxis };

/** The axis names, ticks and grid lines of a plot with two numeric axes, inside an <svg> of `layout`. */
export const PlotAxes = ({ layout, x, y, xAxis, yAxis }: Props): React.JSX.Element => {
  const { width, height, left, right, top, bottom } = layout;
  const baseline = height - bottom;
  return (
    <>
      <text x={0} y={12} className={styles.tickText}>
        {`↑ ${drawnAxisTitle(y, yAxis.base)}`}
      </text>
      <text x={width} y={height - 6} textAnchor="end" className={styles.tickText}>
        {`${drawnAxisTitle(x, xAxis.base)} →`}
      </text>
      {yAxis.ticks.map(({ at, label }) => (
        <g key={at}>
          <line x1={left} x2={width - right} y1={at} y2={at} className={styles.gridLine} />
          <text x={left - LABEL_GAP} y={at} textAnchor="end" dominantBaseline="middle" className={styles.tickText}>
            {label}
          </text>
        </g>
      ))}
      {xAxis.ticks.map(({ at, label }) => (
        <g key={at}>
          <line x1={at} x2={at} y1={top} y2={baseline} className={styles.gridLine} />
          <text x={at} y={baseline + 19} textAnchor="middle" className={styles.tickText}>
            {label}
          </text>
        </g>
      ))}
    </>
  );
};
