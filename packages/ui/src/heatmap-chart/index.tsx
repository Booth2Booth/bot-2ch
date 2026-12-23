import { ChartFrame } from '../chart-frame';
import * as chartStyles from '../_chart-svg/styles.css';
import { heatmapModel, heatmapTable, LEVELS, type HeatmapRow } from './scale';
import * as styles from './styles.css';

export type HeatmapChartProps = {
  readonly title: string;
  readonly unit?: string | undefined;
  readonly columns: readonly string[];
  /** One value per column; null for no data. */
  readonly rows: readonly HeatmapRow[];
};

const NO_LEGEND = [] as const;
const SCALE_START = 150;
const SCALE_STEP = 20;

const ScaleBar = ({ y, low, high }: { readonly y: number; readonly low: string; readonly high: string }): React.JSX.Element => (
  <g>
    <text x={SCALE_START - 6} y={y + 6} textAnchor="end" dominantBaseline="middle" className={chartStyles.tickText}>
      {low}
    </text>
    {LEVELS.map((level, index) => (
      <rect key={level} x={SCALE_START + SCALE_STEP * index} y={y} width={SCALE_STEP} height={12} data-level={level} className={styles.cell} />
    ))}
    <text x={SCALE_START + SCALE_STEP * LEVELS.length + 6} y={y + 6} dominantBaseline="middle" className={chartStyles.tickText}>
      {high}
    </text>
  </g>
);

export const HeatmapChart = ({ title, unit, columns, rows }: HeatmapChartProps): React.JSX.Element => {
  const model = heatmapModel({ columns, rows, unit });
  const { width, height, labelX, headerY } = model.layout;
  return (
    <ChartFrame title={title} legend={NO_LEGEND} table={heatmapTable({ columns, rows, unit })}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an inline <svg> has no native img role */}
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className={chartStyles.svg}>
        {model.columnLabels.map(({ x, label, anchor }) => (
          <text key={x} x={x} y={headerY} textAnchor={anchor} className={chartStyles.tickText}>
            {label}
          </text>
        ))}
        {model.rowLabels.map(({ y, label, fullLabel }) => (
          <text key={y} x={labelX} y={y} textAnchor="end" dominantBaseline="middle" className={chartStyles.barText}>
            <title>{fullLabel}</title>
            {label}
          </text>
        ))}
        {model.cells.map(({ x, y, name, level, valueLabel }) => (
          <g key={`${x} ${y}`}>
            <title>{name}</title>
            <rect x={x} y={y} width={model.cellWidth} height={model.rowHeight} data-level={level} className={styles.cell} />
            {valueLabel !== undefined && (
              <text x={x + model.cellWidth / 2} y={y + model.rowHeight / 2} textAnchor="middle" dominantBaseline="middle" data-level={level} className={styles.cellText}>
                {valueLabel}
              </text>
            )}
          </g>
        ))}
        <ScaleBar {...model.scale} />
      </svg>
    </ChartFrame>
  );
};
