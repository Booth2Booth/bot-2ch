import * as styles from './styles.css';

export type StatTileProps = {
  readonly label: string;
  readonly value: string | number;
  readonly unit?: string;
  readonly delta?: number;
};

const MINUS = '−';

const formatDelta = (delta: number): string => {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `${MINUS}${Math.abs(delta)}`;
  return '0';
};

const directionOf = (delta: number): 'up' | 'down' | 'flat' => {
  if (delta > 0) return 'up';
  if (delta < 0) return 'down';
  return 'flat';
};

export const StatTile = ({ label, value, unit, delta }: StatTileProps): React.JSX.Element => (
  <dl className={styles.root}>
    <dt className={styles.label}>{label}</dt>
    <dd className={styles.valueRoot}>
      <span className={styles.value}>{value}</span>
      {unit !== undefined && <span className={styles.unit}>{unit}</span>}
      {delta !== undefined && <span className={styles.delta({ direction: directionOf(delta) })}>{formatDelta(delta)}</span>}
    </dd>
  </dl>
);
