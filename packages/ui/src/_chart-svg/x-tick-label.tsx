import * as styles from './styles.css';

type Props = {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly angle: number;
};

/** A time label under the x axis; a turned one (end-anchored by angledTimeAxis) hangs down-left from its tick. */
export const XTickLabel = ({ x, y, label, anchor, angle }: Props): React.JSX.Element =>
  angle === 0 ? (
    <text x={x} y={y} textAnchor={anchor} className={styles.tickText}>
      {label}
    </text>
  ) : (
    <text x={x} y={y} textAnchor={anchor} dominantBaseline="middle" transform={`rotate(-${angle} ${x} ${y})`} className={styles.tickText}>
      {label}
    </text>
  );
