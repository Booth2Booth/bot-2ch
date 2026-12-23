import type { ReactNode } from 'react';
import { drawnAxisTitle } from './axis-title';
import type { RowPlotModel } from './row-plot';
import * as styles from './styles.css';

type Props = { readonly title: string; readonly unit?: string | undefined; readonly model: RowPlotModel; readonly children: ReactNode };

/** The <svg> of a row plot: row names, grid lines, ticks and the value axis name, with `children` drawn over them. */
export const RowPlotFrame = ({ title, unit, model, children }: Props): React.JSX.Element => {
  const { layout, rows, axis } = model;
  const { width, height, labelX, top, baseline } = layout;
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role
    <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={styles.numericAxisSvg}>
      {rows.map(({ label, fullLabel, middle }) => (
        <text key={middle} x={labelX} y={middle} textAnchor="end" dominantBaseline="middle" className={styles.barText}>
          <title>{fullLabel}</title>
          {label}
        </text>
      ))}
      {axis.ticks.map(({ at, label }) => (
        <g key={at}>
          <line x1={at} x2={at} y1={top} y2={baseline} className={styles.gridLine} />
          <text x={at} y={baseline + 19} textAnchor="middle" className={styles.tickText}>
            {label}
          </text>
        </g>
      ))}
      <text x={width} y={height - 6} textAnchor="end" className={styles.tickText}>
        {`${drawnAxisTitle({ label: '値', unit }, axis.base)} →`}
      </text>
      {children}
    </svg>
  );
};
